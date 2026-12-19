import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ensureDatabaseTables, prisma } from "@/lib/prisma";
import type {
  FeedbackRecord,
  FeedbackStats,
  FeedbackSubmissionPayload,
  ModelVersionRecord,
  PredictionResponse,
  ReviewStatus,
} from "@/lib/types";
import { normalizeWasteDisplayName } from "@/lib/waste-classes";

const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const FEEDBACK_UPLOAD_DIR = IS_SERVERLESS
  ? path.join(tmpdir(), "smartrecycle", "uploads", "feedback")
  : path.resolve(process.cwd(), "public", "uploads", "feedback");
const FEEDBACK_DATASET_DIR = IS_SERVERLESS
  ? path.join(tmpdir(), "smartrecycle", "feedback_dataset")
  : path.resolve(process.cwd(), "feedback_dataset");
const HARD_EXAMPLES_DIR = IS_SERVERLESS
  ? path.join(tmpdir(), "smartrecycle", "hard_examples")
  : path.resolve(process.cwd(), "hard_examples");

function sanitizeClassNameForFolder(rawName: string): string {
  const lower = (rawName || "").toLowerCase().trim();
  if (lower.includes("plastic")) return "plastic";
  if (lower.includes("glass")) return "glass";
  if (lower.includes("cardboard")) return "cardboard";
  if (lower.includes("paper")) return "paper";
  if (lower.includes("metal")) return "metal";
  if (lower.includes("food") || lower.includes("organic")) return "food_waste";
  if (lower.includes("textile") || lower.includes("cloth")) return "textile_waste";
  if (lower.includes("e_waste") || lower.includes("electronic")) return "e_waste";
  return "others";
}

async function saveImageToDisk(imageId: string, imageDataOrPath?: string | null): Promise<string> {
  const fallbackPath = `/uploads/feedback/${imageId}.jpg`;

  if (!imageDataOrPath) {
    return fallbackPath;
  }

  try {
    await fs.mkdir(FEEDBACK_UPLOAD_DIR, { recursive: true });

    if (imageDataOrPath.startsWith("data:image/")) {
      const base64Content = imageDataOrPath.split(";base64,").pop();
      if (base64Content) {
        const buffer = Buffer.from(base64Content, "base64");
        const fullPath = path.join(FEEDBACK_UPLOAD_DIR, `${imageId}.jpg`);
        await fs.writeFile(fullPath, buffer);
        return fallbackPath;
      }
    }
  } catch (err) {
    console.error("[saveImageToDisk] Failed to save image:", err);
  }

  return imageDataOrPath || fallbackPath;
}

export async function addPredictionToLog(prediction: PredictionResponse, image: string) {
  await ensureDatabaseTables();
  await prisma.predictionLog.create({
    data: {
      ...(prediction.id ? { id: prediction.id } : {}),
      image,
      predictedLabel: prediction.prediction,
      confidence: prediction.confidence,
      material: prediction.material,
      recyclable: prediction.recyclable,
      contamination: prediction.contamination,
      cleaning: prediction.cleaning,
      recommendation: prediction.recommendation,
      explanation: prediction.explanation,
      alternatives: prediction.alternatives,
    },
  });
}

export async function getPredictionLog() {
  await ensureDatabaseTables();
  const records = await prisma.predictionLog.findMany({
    orderBy: { createdAt: "desc" },
  });

  return records.map((record) => ({
    ...record,
    id: record.id,
    image: record.image,
    predictedLabel: normalizeWasteDisplayName(record.predictedLabel),
    confidence: Number(record.confidence ?? 0),
    material: record.material ?? "",
    recyclable: Boolean(record.recyclable),
    contamination: record.contamination as "Low" | "Medium" | "High",
    cleaning: record.cleaning ?? "",
    recommendation: record.recommendation ?? "",
    explanation: Array.isArray(record.explanation) ? (record.explanation as string[]) : [],
    alternatives: Array.isArray(record.alternatives) ? record.alternatives : [],
    timestamp: record.createdAt?.toISOString() ?? new Date().toISOString(),
    createdAt: record.createdAt,
  }));
}

export async function addFeedbackRecord(payload: FeedbackSubmissionPayload) {
  await ensureDatabaseTables();
  const id = payload.id ?? crypto.randomUUID();
  const imageRef = await saveImageToDisk(id, payload.image);

  const predictedClass = normalizeWasteDisplayName(payload.predictedLabel || "Others");
  const userFeedback = payload.userFeedback ?? payload.feedbackType ?? "incorrect";
  const userSelectedClass = payload.correctLabel ?? payload.userSelectedClass ?? (userFeedback === "correct" ? predictedClass : "Others");
  const confidence = Number(payload.confidence || 0);

  // Automatically flag hard examples (Section 29)
  // 1. High confidence (> 75%) but prediction marked wrong by user
  // 2. Low confidence (< 60%) where user provided a correction
  const isHighConfidenceMistake = userFeedback === "incorrect" && confidence >= 75;
  const isLowConfidenceCorrected = userFeedback === "incorrect" && confidence < 60;
  const isHardExample = isHighConfidenceMistake || isLowConfidenceCorrected;

  try {
    const record = await prisma.feedback.create({
      data: {
        id,
        imageReference: imageRef || `/uploads/feedback/${id}.jpg`,
        predictedClass,
        predictedConfidence: confidence,
        reasoning: payload.reasoning ?? null,
        userSelectedClass: userFeedback === "correct" ? predictedClass : normalizeWasteDisplayName(userSelectedClass),
        userFeedback,
        userComment: payload.userComment ?? null,
        modelVersion: payload.modelVersion ?? "waste-model-v1",
        inferenceMode: payload.inferenceMode ?? "yolo",
        isHardExample,
        reviewStatus: "pending",
        verifiedClass: null,
        trainingStatus: "not_used",
      },
    });

    return {
      ...record,
      predictedLabel: record.predictedClass,
      correctLabel: record.userSelectedClass ?? record.predictedClass,
      confidence: record.predictedConfidence,
      timestamp: record.createdAt instanceof Date ? record.createdAt.toISOString() : new Date().toISOString(),
      image: record.imageReference,
      status: "stored" as const,
    };
  } catch (dbErr) {
    console.error("[addFeedbackRecord] Database error:", dbErr);
    throw dbErr;
  }
}

export async function updateFeedbackReview(
  id: string,
  action: "approve" | "reject" | "change_class",
  verifiedClass?: string,
  reviewer = "admin"
) {
  await ensureDatabaseTables();
  const existing = await prisma.feedback.findUnique({ where: { id } });
  if (!existing) {
    throw new Error(`Feedback record with ID ${id} not found.`);
  }

  let nextStatus: ReviewStatus = existing.reviewStatus as ReviewStatus;
  let nextVerifiedClass = existing.verifiedClass;

  if (action === "approve") {
    nextStatus = "approved";
    nextVerifiedClass = verifiedClass || existing.userSelectedClass || existing.predictedClass;
  } else if (action === "reject") {
    nextStatus = "rejected";
  } else if (action === "change_class") {
    nextStatus = "approved";
    nextVerifiedClass = verifiedClass ? normalizeWasteDisplayName(verifiedClass) : existing.userSelectedClass;
  }

  const updated = await prisma.feedback.update({
    where: { id },
    data: {
      reviewStatus: nextStatus,
      verifiedClass: nextVerifiedClass,
      reviewedBy: reviewer,
      reviewedAt: new Date(),
    },
  });

  // Section 21 & 22: If approved, copy the image into feedback_dataset and hard_examples safely
  if (nextStatus === "approved" && nextVerifiedClass) {
    const classFolder = sanitizeClassNameForFolder(nextVerifiedClass);
    const sourceFilePath = path.join(FEEDBACK_UPLOAD_DIR, `${id}.jpg`);

    try {
      const fileExists = await fs.stat(sourceFilePath).then(() => true).catch(() => false);
      if (fileExists) {
        // Copy to feedback_dataset/{class}/
        const targetFeedbackDir = path.join(FEEDBACK_DATASET_DIR, classFolder);
        await fs.mkdir(targetFeedbackDir, { recursive: true });
        await fs.copyFile(sourceFilePath, path.join(targetFeedbackDir, `${id}.jpg`));

        // If marked as hard example, also copy to hard_examples/{class}/
        if (existing.isHardExample) {
          const targetHardDir = path.join(HARD_EXAMPLES_DIR, classFolder);
          await fs.mkdir(targetHardDir, { recursive: true });
          await fs.copyFile(sourceFilePath, path.join(targetHardDir, `${id}.jpg`));
        }
      }
    } catch (copyErr) {
      console.error(`[Feedback-Dataset] Failed to copy verified image:`, copyErr);
    }
  }

  return {
    ...updated,
    predictedLabel: updated.predictedClass,
    correctLabel: updated.verifiedClass || updated.userSelectedClass || updated.predictedClass,
    confidence: updated.predictedConfidence,
    timestamp: updated.createdAt?.toISOString() ?? new Date().toISOString(),
    image: updated.imageReference,
    status: "stored" as const,
  };
}

export async function getFeedbackRecords(filter?: { status?: string; isHardExample?: boolean }) {
  await ensureDatabaseTables();
  const where: any = {};
  if (filter?.status && filter.status !== "all") {
    where.reviewStatus = filter.status;
  }
  if (typeof filter?.isHardExample === "boolean") {
    where.isHardExample = filter.isHardExample;
  }

  const records = await prisma.feedback.findMany({
    where,
    orderBy: { createdAt: "desc" },
  });

  return records.map((record) => ({
    ...record,
    id: record.id,
    image: record.imageReference,
    imageReference: record.imageReference,
    predictedLabel: normalizeWasteDisplayName(record.predictedClass),
    predictedClass: normalizeWasteDisplayName(record.predictedClass),
    correctLabel: normalizeWasteDisplayName(record.verifiedClass || record.userSelectedClass || record.predictedClass),
    userSelectedClass: record.userSelectedClass ? normalizeWasteDisplayName(record.userSelectedClass) : undefined,
    confidence: record.predictedConfidence,
    predictedConfidence: record.predictedConfidence,
    reasoning: record.reasoning ?? undefined,
    userComment: record.userComment ?? undefined,
    modelVersion: record.modelVersion,
    inferenceMode: record.inferenceMode,
    isHardExample: record.isHardExample,
    reviewStatus: record.reviewStatus as ReviewStatus,
    verifiedClass: record.verifiedClass ? normalizeWasteDisplayName(record.verifiedClass) : undefined,
    reviewedBy: record.reviewedBy ?? undefined,
    reviewedAt: record.reviewedAt?.toISOString(),
    trainingStatus: record.trainingStatus as any,
    userFeedback: record.userFeedback as "correct" | "incorrect",
    timestamp: record.createdAt?.toISOString() ?? new Date().toISOString(),
    status: "stored" as const,
  }));
}

export async function getContinuousLearningStats(): Promise<FeedbackStats> {
  await ensureDatabaseTables();
  const allFeedback = await prisma.feedback.findMany();
  const allPredictions = await prisma.predictionLog.findMany();

  const totalFeedbackCount = allFeedback.length;
  const correctCount = allFeedback.filter((f) => f.userFeedback === "correct").length;
  const incorrectCount = allFeedback.filter((f) => f.userFeedback === "incorrect").length;
  const pendingReviewCount = allFeedback.filter((f) => f.reviewStatus === "pending").length;
  const approvedCorrectionCount = allFeedback.filter((f) => f.reviewStatus === "approved").length;
  const rejectedCount = allFeedback.filter((f) => f.reviewStatus === "rejected").length;
  const hardExamplesCount = allFeedback.filter((f) => f.isHardExample).length;
  const usedForTrainingCount = allFeedback.filter((f) => f.trainingStatus?.startsWith("used_in")).length;

  const feedbackAccuracy = totalFeedbackCount > 0 ? (correctCount / totalFeedbackCount) * 100 : 100;

  // Compute confusion matrix pairs
  const pairCounts: Record<string, number> = {};
  for (const f of allFeedback) {
    if (f.userFeedback === "incorrect" && f.userSelectedClass) {
      const pred = normalizeWasteDisplayName(f.predictedClass);
      const target = normalizeWasteDisplayName(f.verifiedClass || f.userSelectedClass);
      const pairKey = `${pred} → ${target}`;
      pairCounts[pairKey] = (pairCounts[pairKey] ?? 0) + 1;
    }
  }

  const confusionMatrixPairs = Object.entries(pairCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([pair, count]) => ({ pair, count }));

  // General prediction stats
  const totalPredictions = allPredictions.length;
  const recyclableItems = allPredictions.filter((p) => p.recyclable).length;
  const nonRecyclableItems = totalPredictions - recyclableItems;
  const avgConfidence = totalPredictions > 0
    ? allPredictions.reduce((acc, p) => acc + p.confidence, 0) / totalPredictions
    : 85.0;

  const distributionMap: Record<string, number> = {};
  for (const p of allPredictions) {
    const label = normalizeWasteDisplayName(p.predictedLabel);
    distributionMap[label] = (distributionMap[label] ?? 0) + 1;
  }
  const wasteDistribution = Object.entries(distributionMap).map(([name, value]) => ({ name, value }));

  const mostCommonWaste = wasteDistribution.sort((a, b) => b.value - a.value)[0]?.name || "Plastic";

  return {
    totalPredictions,
    averageConfidence: avgConfidence,
    recyclableItems,
    nonRecyclableItems,
    feedbackAccuracy,
    mostCommonWaste,
    wasteDistribution,
    contaminationLevels: [
      { name: "Low", value: allPredictions.filter((p) => p.contamination === "Low").length },
      { name: "Medium", value: allPredictions.filter((p) => p.contamination === "Medium").length },
      { name: "High", value: allPredictions.filter((p) => p.contamination === "High").length },
    ],
    feedbackTrends: [],
    predictionAccuracy: feedbackAccuracy,
    totalFeedbackCount,
    pendingReviewCount,
    approvedCorrectionCount,
    rejectedCount,
    hardExamplesCount,
    usedForTrainingCount,
    confusionMatrixPairs,
  };
}

export async function getModelVersions(): Promise<ModelVersionRecord[]> {
  await ensureDatabaseTables();
  const versions = await prisma.modelVersion.findMany({
    orderBy: { createdAt: "desc" },
  });

  return versions.map((v) => ({
    id: v.id,
    versionName: v.versionName,
    modelPath: v.modelPath,
    isProduction: v.isProduction,
    trainingDate: v.trainingDate.toISOString(),
    datasetVersion: v.datasetVersion,
    numberOfImages: v.numberOfImages,
    approvedFeedbackCount: v.approvedFeedbackCount,
    epochs: v.epochs,
    precision: v.precision,
    recall: v.recall,
    f1Score: v.f1Score,
    map50: v.map50,
    map50_95: v.map50_95,
    evaluationMetrics: v.evaluationMetrics,
    status: v.status as any,
    deployedAt: v.deployedAt?.toISOString() ?? null,
  }));
}

export async function deployCandidateModel(versionName: string) {
  await ensureDatabaseTables();
  const targetModel = await prisma.modelVersion.findUnique({
    where: { versionName },
  });

  if (!targetModel) {
    throw new Error(`Model version ${versionName} not found.`);
  }

  // Deactivate existing production models
  await prisma.modelVersion.updateMany({
    where: { isProduction: true },
    data: { isProduction: false, status: "archived" },
  });

  // Activate target candidate model
  const updated = await prisma.modelVersion.update({
    where: { versionName },
    data: {
      isProduction: true,
      status: "production",
      deployedAt: new Date(),
    },
  });

  // Update models_registry.json
  const registryPath = path.resolve(process.cwd(), "models", "models_registry.json");
  try {
    const raw = await fs.readFile(registryPath, "utf-8");
    const parsed = JSON.parse(raw);
    parsed.active_production_version = versionName;
    parsed.active_production_path = targetModel.modelPath;
    await fs.writeFile(registryPath, JSON.stringify(parsed, null, 2), "utf-8");
  } catch (err) {
    console.error("[Deploy] Failed to update models_registry.json:", err);
  }

  return updated;
}

