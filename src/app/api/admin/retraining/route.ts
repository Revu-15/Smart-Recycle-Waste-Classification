import { NextResponse } from "next/server";
import { spawn } from "node:child_process";
import path from "node:path";
import { ensureDatabaseTables, prisma } from "@/lib/prisma";
import { getModelVersions } from "@/lib/server-store";

const MIN_APPROVED_FEEDBACK_FOR_RETRAINING = Number(process.env.MIN_APPROVED_FEEDBACK_FOR_RETRAINING ?? "100");

export async function GET() {
  try {
    await ensureDatabaseTables();
    const approvedFeedbackCount = await prisma.feedback.count({
      where: { reviewStatus: "approved", trainingStatus: "not_used" },
    });

    const hardExamplesCount = await prisma.feedback.count({
      where: { reviewStatus: "approved", isHardExample: true, trainingStatus: "not_used" },
    });

    const allModels = await getModelVersions();
    const activeProd = allModels.find((m) => m.isProduction) || allModels[0];
    const candidateModels = allModels.filter((m) => !m.isProduction);

    return NextResponse.json({
      minApprovedThreshold: MIN_APPROVED_FEEDBACK_FOR_RETRAINING,
      approvedFeedbackAvailable: approvedFeedbackCount,
      hardExamplesAvailable: hardExamplesCount,
      canRetrain: approvedFeedbackCount >= MIN_APPROVED_FEEDBACK_FOR_RETRAINING,
      activeProductionModel: activeProd,
      candidateModels,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to load retraining status." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
      return NextResponse.json(
        {
          error: "Model retraining requires a local Python/PyTorch environment and cannot execute inside Vercel serverless functions.",
        },
        { status: 501 }
      );
    }

    await ensureDatabaseTables();
    const body = await request.json().catch(() => ({}));
    const epochs = body.epochs || 30;
    const force = Boolean(body.force);

    const approvedFeedbackCount = await prisma.feedback.count({
      where: { reviewStatus: "approved", trainingStatus: "not_used" },
    });

    if (approvedFeedbackCount < MIN_APPROVED_FEEDBACK_FOR_RETRAINING && !force) {
      return NextResponse.json(
        {
          error: `At least ${MIN_APPROVED_FEEDBACK_FOR_RETRAINING} approved feedback examples are required before retraining can begin.`,
        },
        { status: 400 }
      );
    }

    const pythonBin = path.resolve(process.cwd(), ".venv", "Scripts", "python.exe");
    const scriptPath = path.resolve(process.cwd(), "scripts", "retrain_feedback_pipeline.py");

    const retrainProcess = spawn(pythonBin, [scriptPath, "--epochs", String(epochs)], {
      cwd: process.cwd(),
      detached: true,
      stdio: "ignore",
    });

    retrainProcess.unref();

    return NextResponse.json({
      status: "started",
      message: `Controlled retraining initiated with ${approvedFeedbackCount} approved feedback samples. Model evaluation candidate will be generated.`,
      approvedCount: approvedFeedbackCount,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to initiate retraining pipeline." },
      { status: 500 }
    );
  }
}
