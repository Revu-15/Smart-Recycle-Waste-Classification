import { NextResponse } from "next/server";
import { deployCandidateModel } from "@/lib/server-store";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { versionName } = body;

    if (!versionName) {
      return NextResponse.json({ error: "Missing versionName parameter." }, { status: 400 });
    }

    const deployed = await deployCandidateModel(versionName);
    return NextResponse.json({
      status: "deployed",
      message: `Model version ${versionName} has been approved and deployed to production.`,
      model: deployed,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Model deployment failed." },
      { status: 500 }
    );
  }
}
