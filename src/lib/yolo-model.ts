import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import type { BoundingBox, PredictionDetection, PredictionObject, PredictionResponse } from "@/lib/types";
import { getOnnxModelPath, inferWasteWithOnnx } from "@/lib/onnx-yolo";
import { WASTE_CLASS_DISPLAY_NAMES as DISPLAY_NAMES, WASTE_CLASS_ORDER as CLASS_ORDER, type WasteClass } from "@/lib/waste-classes";

export type RawBox = {
  class_id: number;
  class_name: WasteClass;
  display_name: string;
  confidence: number;
  xyxy: [number, number, number, number];
};

export type RawImageResult = {
  image: string;
  orig_shape?: [number, number];
  detections: RawBox[];
  model_info?: {
    path: string;
    filename: string;
    type: string;
    names: Record<string, string>;
    num_classes: number;
    conf_threshold: number;
    iou_threshold: number;
  };
  raw_predictions?: {
    boxes: Array<{
      class_id: number;
      class_name: string;
      confidence_raw: number;
      xyxy_raw: [number, number, number, number];
      xywh_raw?: [number, number, number, number];
    }>;
    speed?: Record<string, number>;
  };
};

export type InferenceOptions = {
  conf?: number;
  iou?: number;
  device?: string;
  raw?: boolean;
  imgsz?: number;
  augment?: boolean;
};

export const DEFAULT_CONFIDENCE_THRESHOLD = Number(process.env.YOLO_CONFIDENCE_THRESHOLD || 0.40);
export const DEFAULT_IOU_THRESHOLD = Number(process.env.YOLO_IOU_THRESHOLD || 0.50);
export const DEFAULT_IMAGE_SIZE = Number(process.env.YOLO_IMAGE_SIZE || 960);
export const DEFAULT_AUGMENT = process.env.YOLO_AUGMENT !== "false";

function isServerlessRuntime(): boolean {
  return Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
}

function getPythonBin(): string {
  if (process.env.PYTHON_BIN) return process.env.PYTHON_BIN;
  const venvPython = path.resolve(process.cwd(), ".venv", "Scripts", "python.exe");
  return existsSync(venvPython) ? venvPython : "python";
}

const EXPLICIT_PRODUCTION_MODEL_PATH = path.resolve(process.cwd(), "models", "smartrecycle_yolo_9class_50epoch_best.pt");

export function getProductionModelPath(): string {
  const configuredPath = process.env.WASTE_MODEL_PATH || process.env.PRODUCTION_MODEL_PATH || "";
  const resolvedPt = configuredPath.trim()
    ? path.isAbsolute(configuredPath)
      ? configuredPath
      : path.resolve(process.cwd(), configuredPath)
    : EXPLICIT_PRODUCTION_MODEL_PATH;

  if (isServerlessRuntime() || process.env.YOLO_RUNTIME === "onnx" || !existsSync(resolvedPt)) {
    const onnxPath = getOnnxModelPath(resolvedPt);
    if (existsSync(onnxPath)) {
      return onnxPath;
    }
  }
  return resolvedPt;
}

export function getModelMetadata() {
  const modelPath = getProductionModelPath();
  const isOnnx = modelPath.toLowerCase().endsWith(".onnx");
  const exists = existsSync(modelPath);
  const fileSize = exists ? statSync(modelPath).size : 0;
  const modifiedAt = exists ? new Date(statSync(modelPath).mtimeMs).toISOString() : "missing";
  const runtime = {
    path: modelPath,
    file_size: fileSize,
    modified_time: modifiedAt,
    task: "detect",
    num_classes: CLASS_ORDER.length,
    class_names: [...CLASS_ORDER],
  };

  console.log(
    `[MODEL] path=${runtime.path} file_size=${runtime.file_size} modified_time=${runtime.modified_time} task=${runtime.task} num_classes=${runtime.num_classes} class_names=${JSON.stringify(runtime.class_names)}`
  );

  return {
    exactPath: modelPath,
    filename: path.basename(modelPath),
    exists,
    modelType: isOnnx ? "YOLO11 DetectionModel (ONNX Runtime)" : "YOLO11 DetectionModel (ultralytics)",
    trainedClasses: {
      0: "Plastic",
      1: "Glass",
      2: "Paper",
      3: "Cardboard",
      4: "Food_Organic",
      5: "Textile",
      6: "Metal",
      7: "E_Waste",
      8: "Others",
    },
    numberOfClasses: 9,
    defaultConfidenceThreshold: DEFAULT_CONFIDENCE_THRESHOLD,
    defaultIouThreshold: DEFAULT_IOU_THRESHOLD,
    runtime,
  };
}

function getMetadata(className: WasteClass) {
  switch (className) {
    case "Plastic":
      return {
        material: "Plastic",
        recyclable: true,
        contamination: "Medium" as const,
        cleaning: "Rinse and dry before placing in plastic recycling.",
        recommendation: "Recycle in plastics collection.",
        explanation: ["Localized by the SmartRecycle nine-class YOLO detector."],
      };
    case "Glass":
      return {
        material: "Glass",
        recyclable: true,
        contamination: "Low" as const,
        cleaning: "Rinse clean and remove caps or lids.",
        recommendation: "Recycle in glass collection.",
        explanation: ["Localized by the SmartRecycle nine-class YOLO detector."],
      };
    case "Paper":
      return {
        material: "Paper",
        recyclable: true,
        contamination: "Low" as const,
        cleaning: "Keep dry and free from oil or grease.",
        recommendation: "Recycle in paper collection.",
        explanation: ["Localized by the SmartRecycle nine-class YOLO detector."],
      };
    case "Cardboard":
      return {
        material: "Cardboard",
        recyclable: true,
        contamination: "Low" as const,
        cleaning: "Flatten and keep dry; remove excessive tape.",
        recommendation: "Recycle in cardboard collection.",
        explanation: ["Localized by the SmartRecycle nine-class YOLO detector."],
      };
    case "Food_Organic":
      return {
        material: "Food & Organic Waste",
        recyclable: false,
        contamination: "High" as const,
        cleaning: "Keep separate from dry recyclables; compost where accepted.",
        recommendation: "Use compost or organic waste collection.",
        explanation: ["Food and plant matter share one detector category."],
      };
    case "Textile":
      return {
        material: "Textile",
        recyclable: true,
        contamination: "Medium" as const,
        cleaning: "Wash and dry reusable items before donation or collection.",
        recommendation: "Donate reusable items or use textile collection.",
        explanation: ["Localized by the SmartRecycle nine-class YOLO detector."],
      };
    case "Metal":
      return {
        material: "Metal",
        recyclable: true,
        contamination: "Medium" as const,
        cleaning: "Rinse accepted containers before recycling.",
        recommendation: "Recycle in metal collection.",
        explanation: ["Localized by the SmartRecycle nine-class YOLO detector."],
      };
    case "E_Waste":
      return {
        material: "E-Waste",
        recyclable: false,
        contamination: "High" as const,
        cleaning: "Keep dry and do not dismantle devices or batteries.",
        recommendation: "Take to a certified E-Waste recycling point.",
        explanation: ["Localized by the SmartRecycle nine-class YOLO detector."],
      };
    case "Others":
      return {
        material: "Others",
        recyclable: false,
        contamination: "Medium" as const,
        cleaning: "Check local guidance before disposal.",
        recommendation: "Manual review is recommended.",
        explanation: ["Localized by the SmartRecycle nine-class YOLO detector."],
      };
  }
}

function toBoundingBox(xyxy: RawBox["xyxy"]): BoundingBox {
  const [x1, y1, x2, y2] = xyxy;
  return {
    x: x1,
    y: y1,
    width: Math.max(0, x2 - x1),
    height: Math.max(0, y2 - y1),
  };
}

async function executeYoloScript(file: File, options?: InferenceOptions): Promise<RawImageResult> {
  const imageBuffer = Buffer.from(await file.arrayBuffer());
  const confThresholdNum = options?.conf ?? DEFAULT_CONFIDENCE_THRESHOLD;
  const iouThresholdNum = options?.iou ?? DEFAULT_IOU_THRESHOLD;
  const onnxPath = getOnnxModelPath(EXPLICIT_PRODUCTION_MODEL_PATH);
  const forceOnnx = isServerlessRuntime() || process.env.YOLO_RUNTIME === "onnx";

  if (forceOnnx) {
    return inferWasteWithOnnx(imageBuffer, file.name, {
      conf: confThresholdNum,
      iou: iouThresholdNum,
      raw: options?.raw,
      ptModelPath: EXPLICIT_PRODUCTION_MODEL_PATH,
    });
  }

  const configuredPath = process.env.WASTE_MODEL_PATH || process.env.PRODUCTION_MODEL_PATH || "";
  const ptModelPath = configuredPath.trim()
    ? path.isAbsolute(configuredPath)
      ? configuredPath
      : path.resolve(process.cwd(), configuredPath)
    : EXPLICIT_PRODUCTION_MODEL_PATH;

  if (!existsSync(ptModelPath)) {
    if (existsSync(onnxPath)) {
      return inferWasteWithOnnx(imageBuffer, file.name, {
        conf: confThresholdNum,
        iou: iouThresholdNum,
        raw: options?.raw,
        ptModelPath,
      });
    }
    throw new Error(`Nine-class detector weights were not found at: ${ptModelPath}`);
  }

  const modelStats = statSync(ptModelPath);
  console.log(
    `[MODEL] path=${ptModelPath} file_size=${modelStats.size} modified_time=${new Date(modelStats.mtimeMs).toISOString()} task=detect num_classes=${CLASS_ORDER.length} class_names=${JSON.stringify(CLASS_ORDER)}`
  );

  const extension = path.extname(file.name).toLowerCase();
  const safeExtension = [".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"].includes(extension)
    ? extension
    : ".jpg";
  const imagePath = path.join(tmpdir(), `smartrecycle-${randomUUID()}${safeExtension}`);
  await writeFile(imagePath, imageBuffer);

  const confThreshold = String(confThresholdNum);
  const iouThreshold = String(iouThresholdNum);
  const device = options?.device ?? "cpu";
  const imageSize = String(options?.imgsz ?? DEFAULT_IMAGE_SIZE);
  const augment = options?.augment ?? DEFAULT_AUGMENT;

  const scriptArgs = [
    path.resolve(process.cwd(), "training", "predict_9class_detection.py"),
    "--weights",
    ptModelPath,
    "--source",
    imagePath,
    "--imgsz",
    imageSize,
    "--conf",
    confThreshold,
    "--iou",
    iouThreshold,
    "--device",
    device,
  ];

  if (augment) {
    scriptArgs.push("--augment");
  }

  if (options?.raw) {
    scriptArgs.push("--raw");
  }

  try {
    const pythonResult = spawnSync(getPythonBin(), scriptArgs, {
      cwd: process.cwd(),
      encoding: "utf8",
      maxBuffer: 4 * 1024 * 1024,
    });

    if (pythonResult.stderr) {
      console.log(pythonResult.stderr);
    }

    if (pythonResult.error || pythonResult.status !== 0 || !pythonResult.stdout) {
      if (existsSync(onnxPath) && process.env.YOLO_RUNTIME !== "python") {
        console.warn("[yolo-model] Python detector unavailable or failed; falling back to ONNX Runtime.");
        return inferWasteWithOnnx(imageBuffer, file.name, {
          conf: confThresholdNum,
          iou: iouThresholdNum,
          raw: options?.raw,
          ptModelPath,
        });
      }
      if (pythonResult.error) throw pythonResult.error;
      throw new Error(pythonResult.stderr || "Detector inference process failed.");
    }

    const results = JSON.parse(pythonResult.stdout.trim()) as RawImageResult[];
    return results[0] ?? { image: file.name, detections: [] };
  } finally {
    await unlink(imagePath).catch(() => undefined);
  }
}

export async function inferWasteWithDetector(
  file: File,
  options?: InferenceOptions
): Promise<PredictionResponse> {
  const rawResult = await executeYoloScript(file, options);
  const rawDetections = rawResult.detections ?? [];

  // Critical Check 4 & 9: Strict handling when no detection passes confidence threshold
  if (!rawDetections.length) {
    console.log(`\n--- YOLO INFERENCE DEBUG ---`);
    console.log(`Model: ${getProductionModelPath()}`);
    console.log(`Image: ${file.name}`);
    console.log(`Detected class ID: None`);
    console.log(`Detected class: None`);
    console.log(`Confidence: 0.000`);
    console.log(`Bounding box: None`);
    console.log(`Number of detections: 0`);
    console.log(`----------------------------\n`);

    throw new Error("No supported waste object detected");
  }

  const detections: PredictionDetection[] = rawDetections.map((raw) => {
    if (
      !Number.isInteger(raw.class_id) ||
      raw.class_id < 0 ||
      raw.class_id >= CLASS_ORDER.length ||
      CLASS_ORDER[raw.class_id] !== raw.class_name
    ) {
      throw new Error(`Detector returned invalid class index [${raw.class_id}] / name [${raw.class_name}]`);
    }

    const displayName = DISPLAY_NAMES[raw.class_name] || raw.class_name;
    const confidence = Number((raw.confidence * 100).toFixed(1));
    const metadata = getMetadata(raw.class_name);
    const boundingBox = toBoundingBox(raw.xyxy);

    return {
      type: displayName,
      label: displayName,
      material: metadata.material,
      confidence,
      recyclable: metadata.recyclable,
      contamination: metadata.contamination,
      cleaning: metadata.cleaning,
      recommendation: metadata.recommendation,
      explanation: metadata.explanation,
      alternatives: [],
      boundingBox,
    };
  });

  const objects: PredictionObject[] = detections.map((detection) => ({
    label: detection.label ?? detection.type,
    confidence: detection.confidence,
    boundingBox: detection.boundingBox,
    material: detection.material,
    recyclable: detection.recyclable,
    contamination: detection.contamination,
    recommendation: detection.recommendation,
    explanation: detection.explanation,
  }));

  const primary = detections[0];
  const primaryRaw = rawDetections[0];
  const primaryClass = CLASS_ORDER[primaryRaw.class_id];
  const primaryMetadata = getMetadata(primaryClass);

  // Debug log verification as per Critical Check 9
  console.log(`\n--- YOLO INFERENCE DEBUG ---`);
  console.log(`Model: ${getProductionModelPath()}`);
  console.log(`Image: ${file.name}`);
  console.log(`Detected class ID: ${primaryRaw.class_id}`);
  console.log(`Detected class: ${primaryRaw.class_name}`);
  console.log(`Confidence: ${(primaryRaw.confidence).toFixed(3)}`);
  console.log(`Box: ${primaryRaw.xyxy.join(",")}`);
  console.log(`Number of detections: ${rawDetections.length}`);
  console.log(`----------------------------\n`);

  // Secondary detected alternatives
  const bestConfidenceByClass = new Map<string, number>();
  for (const detection of detections.slice(1)) {
    const current = bestConfidenceByClass.get(detection.type) ?? 0;
    bestConfidenceByClass.set(detection.type, Math.max(current, detection.confidence));
  }

  return {
    id: randomUUID(),
    prediction: primary.type,
    confidence: primary.confidence,
    material: primary.material,
    recyclable: primary.recyclable,
    contamination: primary.contamination,
    cleaning: primaryMetadata.cleaning,
    recommendation: primary.recommendation,
    explanation: primary.explanation,
    alternatives: [...bestConfidenceByClass.entries()]
      .sort((left, right) => right[1] - left[1])
      .slice(0, 4)
      .map(([label, confidence]) => ({ label, confidence })),
    status: "completed",
    detections,
    objects,
  };
}

export async function inferWasteRawForDiagnostics(file: File, options?: InferenceOptions): Promise<RawImageResult> {
  return executeYoloScript(file, { ...options, raw: true, conf: options?.conf ?? 0.05 });
}

export async function getLatestInferenceModelPath() {
  const modelPath = getProductionModelPath();
  return existsSync(modelPath) ? modelPath : null;
}
