import { NextResponse } from "next/server";
import { classifyWasteWithOpenAIVision, getOpenAIConfig } from "@/lib/openai-vision";
import { addPredictionToLog } from "@/lib/server-store";

export async function GET() {
  const config = getOpenAIConfig();
  return NextResponse.json({
    status: "ok",
    service: "OpenAI Vision Waste Classifier",
    is_configured: config.isConfigured,
    model: config.model,
    min_confidence: config.minConfidence,
    fallback_enabled: config.fallbackEnabled,
    supported_classes: [
      "plastic",
      "glass",
      "cardboard",
      "paper",
      "metal",
      "food_waste",
      "e_waste",
      "textile_waste",
      "others",
    ],
  });
}

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const image = form.get("image") as File | null;

    if (!image || !(image instanceof File)) {
      return NextResponse.json(
        { error: "Image file is required. Please upload a JPEG, PNG, or WebP image." },
        { status: 400 }
      );
    }

    const result = await classifyWasteWithOpenAIVision(image);
    const predictionId = crypto.randomUUID();
    await addPredictionToLog(
      {
        id: predictionId,
        prediction: result.display_name,
        confidence: result.confidence_percentage,
        material: result.material,
        recyclable: result.recyclable,
        contamination: result.contamination,
        cleaning: result.cleaning,
        recommendation: result.recommendation,
        explanation: [result.reason],
        alternatives: [],
        status: "completed",
      },
      image.name || "openai-vision-upload"
    ).catch((logErr) => {
      console.warn("[openai-classify] Failed to save prediction log:", logErr);
    });

    return NextResponse.json({ ...result, id: predictionId }, { status: 200 });
  } catch (error: any) {
    const message = error instanceof Error ? error.message : "Classification failed.";
    const status = message.includes("not configured")
      ? 503
      : message.includes("Invalid image") || message.includes("Unsupported image") || message.includes("exceeds maximum")
      ? 400
      : message.includes("rate limit")
      ? 429
      : 500;

    return NextResponse.json({ error: message }, { status });
  }
}
