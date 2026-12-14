import { NextResponse } from "next/server";
import { getModelMetadata, inferWasteRawForDiagnostics, inferWasteWithDetector } from "@/lib/yolo-model";

const USER_EXPECTED_MAPPING: Record<number, string> = {
  0: "plastic",
  1: "glass",
  2: "cardboard",
  3: "paper",
  4: "metal",
  5: "food_waste",
  6: "e_waste",
  7: "textile_waste",
  8: "others",
};

export async function GET() {
  const metadata = getModelMetadata();

  const mappingAudit = Object.entries(metadata.trainedClasses).map(([indexStr, actualName]) => {
    const id = Number(indexStr);
    const expectedName = USER_EXPECTED_MAPPING[id];
    const isDirectMatch = actualName.toLowerCase().replace(/[^a-z0-9]/g, "") === expectedName.toLowerCase().replace(/[^a-z0-9]/g, "");
    return {
      class_id: id,
      actual_model_name: actualName,
      user_expected_name: expectedName,
      status: isDirectMatch ? "MATCH" : "MISMATCH",
      note: isDirectMatch
        ? "Class ID corresponds to expected category"
        : `Trained model has class ID ${id}='${actualName}', whereas user expected ID ${id}='${expectedName}'`,
    };
  });

  return NextResponse.json({
    status: "ok",
    model: {
      exact_path: metadata.exactPath,
      filename: metadata.filename,
      exists: metadata.exists,
      model_type: metadata.modelType,
      number_of_classes: metadata.numberOfClasses,
      trained_classes: metadata.trainedClasses,
      default_confidence_threshold: metadata.defaultConfidenceThreshold,
      default_iou_threshold: metadata.defaultIouThreshold,
    },
    class_mapping_audit: {
      user_expected_mapping: USER_EXPECTED_MAPPING,
      actual_trained_mapping: metadata.trainedClasses,
      audit: mappingAudit,
      policy: "DO NOT silently remap predictions. All inferences use genuine model class IDs and names.",
    },
    diagnostics_instructions: {
      test_image_inference: "Send a POST request with multipart/form-data containing 'image' and optional 'conf' (e.g. 0.05) to inspect raw detections.",
    },
  });
}

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const image = form.get("image") as File | null;
    const confParam = form.get("conf") as string | null;
    const conf = confParam ? parseFloat(confParam) : 0.05; // low confidence to inspect all raw boxes

    if (!image || !(image instanceof File)) {
      return NextResponse.json({ error: "Image file is required for diagnostic inference." }, { status: 400 });
    }

    // 1. Raw YOLO prediction directly from ultralytics (unthresholded / low threshold)
    const rawResult = await inferWasteRawForDiagnostics(image, { conf });

    // 2. Standard pipeline prediction (if valid above standard threshold)
    let standardPrediction = null;
    let standardError = null;
    try {
      standardPrediction = await inferWasteWithDetector(image);
    } catch (err) {
      standardError = err instanceof Error ? err.message : String(err);
    }

    return NextResponse.json({
      stage: "raw_diagnostic_inspection",
      image_name: image.name,
      image_size_bytes: image.size,
      raw_yolo_output: rawResult,
      standard_pipeline_response: standardPrediction,
      standard_pipeline_error: standardError,
      evaluation_summary: {
        raw_detections_count: rawResult.detections?.length ?? 0,
        raw_boxes_unfiltered_count: rawResult.raw_predictions?.boxes?.length ?? 0,
        passed_standard_threshold: standardPrediction !== null,
        inference_speed_ms: rawResult.raw_predictions?.speed,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Diagnostic inference failed" },
      { status: 500 }
    );
  }
}
