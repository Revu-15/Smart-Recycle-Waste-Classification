import { NextResponse } from "next/server";
import { addPredictionToLog } from "@/lib/server-store";
import type { PredictionResponse } from "@/lib/types";
import { inferWasteWithDetector } from "@/lib/yolo-model";

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const image = form.get("image") as File | null;
    const imageDataUrl = form.get("imageDataUrl") as string | null;
    const confParam = form.get("conf") as string | null;
    const iouParam = form.get("iou") as string | null;

    if (!image || !(image instanceof File)) {
      return NextResponse.json({ error: "Image upload failed. Please provide a valid image file." }, { status: 400 });
    }

    const conf = confParam ? parseFloat(confParam) : undefined;
    const iou = iouParam ? parseFloat(iouParam) : undefined;

    const prediction = await inferWasteWithDetector(image, { conf, iou });
    const response: PredictionResponse = {
      ...prediction,
      detections: prediction.detections ?? [
        {
          type: prediction.prediction,
          label: prediction.prediction,
          material: prediction.material,
          confidence: prediction.confidence,
          recyclable: prediction.recyclable,
          contamination: prediction.contamination,
          cleaning: prediction.cleaning,
          recommendation: prediction.recommendation,
          explanation: prediction.explanation,
          alternatives: prediction.alternatives,
          boundingBox: prediction.objects?.[0]?.boundingBox,
        },
      ],
    };

    // Log prediction to database if valid
    await addPredictionToLog(response, imageDataUrl ?? image.name ?? "unknown-image").catch((logErr) => {
      console.warn("[predict] Failed to save prediction log:", logErr);
    });

    return NextResponse.json(response, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to classify image.";
    console.error("[predict] prediction error:", message);

    if (message === "No supported waste object detected") {
      return NextResponse.json({ error: "No supported waste object detected" }, { status: 422 });
    }

    return NextResponse.json({ error: message }, { status: 500 });
  }
}
