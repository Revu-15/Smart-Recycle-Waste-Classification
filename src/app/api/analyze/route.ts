import { NextResponse } from "next/server";
import { inferWasteWithDetector } from "@/lib/yolo-model";

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const image = form.get("image");
    const confParam = form.get("conf") as string | null;
    const iouParam = form.get("iou") as string | null;

    if (!(image instanceof File)) {
      return NextResponse.json({ error: "Image upload failed. Please provide a valid file." }, { status: 400 });
    }

    const conf = confParam ? parseFloat(confParam) : undefined;
    const iou = iouParam ? parseFloat(iouParam) : undefined;

    const prediction = await inferWasteWithDetector(image, { conf, iou });
    return NextResponse.json({ detections: prediction.detections ?? [] }, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "No supported waste object detected") {
      return NextResponse.json({ error: "No supported waste object detected", detections: [] }, { status: 422 });
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
