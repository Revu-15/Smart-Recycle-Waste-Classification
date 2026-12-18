import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Jimp, ResizeStrategy } from "jimp";
import * as ort from "onnxruntime-web";
import {
  WASTE_CLASS_DISPLAY_NAMES as DISPLAY_NAMES,
  WASTE_CLASS_ORDER as CLASS_ORDER,
  type WasteClass,
} from "@/lib/waste-classes";

const ONNX_INPUT_SIZE = 640;
const ONNX_MAX_DETECTIONS = 100;
const ONNX_NMS_CLASS_OFFSET = 7680;
const LETTERBOX_PAD_NORM = 114 / 255.0;

export interface OnnxBoxDetection {
  class_id: number;
  class_name: WasteClass;
  display_name: string;
  confidence: number;
  xyxy: [number, number, number, number];
}

export interface OnnxInferenceResult {
  image: string;
  orig_shape: [number, number];
  detections: OnnxBoxDetection[];
  model_info: {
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
}

interface CandidateBox {
  classId: number;
  confidence: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
}

const globalForOnnx = globalThis as unknown as {
  __smartRecycleOnnx?: {
    modelPath: string;
    sessionPromise: Promise<ort.InferenceSession>;
  };
  __smartRecycleWebpInit?: Promise<void>;
};

/** Resolve the canonical 9-class ONNX detector path. */
export function getOnnxModelPath(ptModelPath?: string): string {
  const configuredOnnx = process.env.ONNX_MODEL_PATH?.trim();
  if (configuredOnnx) {
    return path.isAbsolute(configuredOnnx)
      ? configuredOnnx
      : path.resolve(process.cwd(), configuredOnnx);
  }

  if (ptModelPath) {
    const siblingOnnx = ptModelPath.replace(/\.pt$/i, ".onnx");
    if (existsSync(siblingOnnx)) {
      return siblingOnnx;
    }
  }

  return path.resolve(process.cwd(), "models", "smartrecycle_yolo_9class_50epoch_best.onnx");
}

function getOrCreateSession(modelPath: string): Promise<ort.InferenceSession> {
  if (
    globalForOnnx.__smartRecycleOnnx &&
    globalForOnnx.__smartRecycleOnnx.modelPath === modelPath
  ) {
    return globalForOnnx.__smartRecycleOnnx.sessionPromise;
  }

  const distDir = path.resolve(process.cwd(), "node_modules", "onnxruntime-web", "dist");
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.simd = true;
  if (existsSync(distDir)) {
    ort.env.wasm.wasmPaths = `${pathToFileURL(distDir).href}/`;
  }

  const modelBytes = readFileSync(modelPath);
  const sessionPromise = ort.InferenceSession.create(modelBytes, {
    executionProviders: ["wasm"],
  });

  globalForOnnx.__smartRecycleOnnx = { modelPath, sessionPromise };
  return sessionPromise;
}

function isWebpBuffer(buffer: Buffer): boolean {
  return (
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  );
}

async function decodeImageBuffer(imageBuffer: Buffer) {
  if (isWebpBuffer(imageBuffer)) {
    const webpMod = await import("@jsquash/webp/decode.js");
    if (!globalForOnnx.__smartRecycleWebpInit) {
      const wasmPath = path.resolve(
        process.cwd(),
        "node_modules",
        "@jsquash",
        "webp",
        "codec",
        "dec",
        "webp_dec.wasm"
      );
      const wasmBytes = readFileSync(wasmPath);
      globalForOnnx.__smartRecycleWebpInit = WebAssembly.compile(wasmBytes).then((mod) =>
        webpMod.init(mod)
      );
    }
    await globalForOnnx.__smartRecycleWebpInit;
    const arrayBuffer = imageBuffer.buffer.slice(
      imageBuffer.byteOffset,
      imageBuffer.byteOffset + imageBuffer.byteLength
    ) as ArrayBuffer;
    const decoded = await webpMod.default(arrayBuffer);
    return Jimp.fromBitmap({
      data: Buffer.from(decoded.data.buffer, decoded.data.byteOffset, decoded.data.byteLength),
      width: decoded.width,
      height: decoded.height,
    });
  }

  return Jimp.read(imageBuffer);
}

function computeIoU(a: CandidateBox, b: CandidateBox): number {
  const interX1 = Math.max(a.x1, b.x1);
  const interY1 = Math.max(a.y1, b.y1);
  const interX2 = Math.min(a.x2, b.x2);
  const interY2 = Math.min(a.y2, b.y2);
  const interW = Math.max(0, interX2 - interX1);
  const interH = Math.max(0, interY2 - interY1);
  const interArea = interW * interH;
  if (interArea <= 0) return 0;
  const areaA = Math.max(0, a.x2 - a.x1) * Math.max(0, a.y2 - a.y1);
  const areaB = Math.max(0, b.x2 - b.x1) * Math.max(0, b.y2 - b.y1);
  const unionArea = areaA + areaB - interArea;
  return unionArea > 0 ? interArea / unionArea : 0;
}

function nonMaxSuppression(candidates: CandidateBox[], iouThreshold: number): CandidateBox[] {
  const sorted = [...candidates].sort((a, b) => b.confidence - a.confidence);
  const selected: CandidateBox[] = [];

  for (const candidate of sorted) {
    let suppressed = false;
    const cOff = candidate.classId * ONNX_NMS_CLASS_OFFSET;
    const shiftedCandidate: CandidateBox = {
      ...candidate,
      x1: candidate.x1 + cOff,
      y1: candidate.y1 + cOff,
      x2: candidate.x2 + cOff,
      y2: candidate.y2 + cOff,
    };

    for (const kept of selected) {
      if (kept.classId !== candidate.classId) continue;
      const kOff = kept.classId * ONNX_NMS_CLASS_OFFSET;
      const shiftedKept: CandidateBox = {
        ...kept,
        x1: kept.x1 + kOff,
        y1: kept.y1 + kOff,
        x2: kept.x2 + kOff,
        y2: kept.y2 + kOff,
      };
      if (computeIoU(shiftedCandidate, shiftedKept) > iouThreshold) {
        suppressed = true;
        break;
      }
    }

    if (!suppressed) {
      selected.push(candidate);
      if (selected.length >= ONNX_MAX_DETECTIONS) break;
    }
  }

  return selected;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/** Run 9-class YOLO11 ONNX object detection in pure Node.js (WASM backend). */
export async function inferWasteWithOnnx(
  imageBuffer: Buffer,
  fileName: string,
  options?: { conf?: number; iou?: number; raw?: boolean; ptModelPath?: string }
): Promise<OnnxInferenceResult> {
  const modelPath = getOnnxModelPath(options?.ptModelPath);
  if (!existsSync(modelPath)) {
    throw new Error(`Nine-class ONNX detector weights were not found at: ${modelPath}`);
  }

  const modelStats = statSync(modelPath);
  console.log(
    `[MODEL-ONNX] path=${modelPath} file_size=${modelStats.size} task=detect num_classes=${CLASS_ORDER.length}`
  );

  const tPre0 = performance.now();
  const image = await decodeImageBuffer(imageBuffer);
  const origW = image.width;
  const origH = image.height;

  const scale = Math.min(ONNX_INPUT_SIZE / origW, ONNX_INPUT_SIZE / origH);
  const newW = Math.max(1, Math.round(origW * scale));
  const newH = Math.max(1, Math.round(origH * scale));
  const padW = (ONNX_INPUT_SIZE - newW) / 2;
  const padH = (ONNX_INPUT_SIZE - newH) / 2;
  const padLeft = Math.max(0, Math.round(padW - 0.1));
  const padTop = Math.max(0, Math.round(padH - 0.1));

  image.resize({ w: newW, h: newH, mode: ResizeStrategy.BILINEAR });

  const area = ONNX_INPUT_SIZE * ONNX_INPUT_SIZE;
  const chw = new Float32Array(3 * area);
  chw.fill(LETTERBOX_PAD_NORM);

  const resizedData = image.bitmap.data;
  for (let y = 0; y < newH; y++) {
    const dstY = padTop + y;
    for (let x = 0; x < newW; x++) {
      const srcIdx = (y * newW + x) * 4;
      const dstIdx = dstY * ONNX_INPUT_SIZE + (padLeft + x);
      chw[dstIdx] = resizedData[srcIdx] / 255.0;
      chw[area + dstIdx] = resizedData[srcIdx + 1] / 255.0;
      chw[2 * area + dstIdx] = resizedData[srcIdx + 2] / 255.0;
    }
  }
  const preprocessMs = performance.now() - tPre0;

  const tInf0 = performance.now();
  const session = await getOrCreateSession(modelPath);
  const inputName = session.inputNames[0] ?? "images";
  const outputName = session.outputNames[0] ?? "output0";
  const inputTensor = new ort.Tensor("float32", chw, [1, 3, ONNX_INPUT_SIZE, ONNX_INPUT_SIZE]);
  const outputs = await session.run({ [inputName]: inputTensor });
  const outputTensor = outputs[outputName];
  const inferenceMs = performance.now() - tInf0;

  const tPost0 = performance.now();
  const confThreshold = options?.conf ?? 0.40;
  const iouThreshold = options?.iou ?? 0.50;
  const dims = outputTensor.dims;
  const rawOut = outputTensor.data as Float32Array;
  const numClasses = CLASS_ORDER.length;
  const expectedChannels = 4 + numClasses;

  const isChannelsFirst = dims.length === 3 && dims[1] === expectedChannels;
  const numBoxes = isChannelsFirst ? dims[2] : dims[1];
  const stride = isChannelsFirst ? numBoxes : dims[2];

  const candidates: CandidateBox[] = [];
  for (let i = 0; i < numBoxes; i++) {
    let bestClass = -1;
    let bestScore = -1;

    for (let c = 0; c < numClasses; c++) {
      const score = isChannelsFirst
        ? rawOut[(4 + c) * stride + i]
        : rawOut[i * stride + (4 + c)];
      if (score > bestScore) {
        bestScore = score;
        bestClass = c;
      }
    }

    if (bestScore < confThreshold || bestClass < 0) continue;

    const cx = isChannelsFirst ? rawOut[0 * stride + i] : rawOut[i * stride + 0];
    const cy = isChannelsFirst ? rawOut[1 * stride + i] : rawOut[i * stride + 1];
    const bw = isChannelsFirst ? rawOut[2 * stride + i] : rawOut[i * stride + 2];
    const bh = isChannelsFirst ? rawOut[3 * stride + i] : rawOut[i * stride + 3];

    const x1 = clamp((cx - bw / 2 - padLeft) / scale, 0, origW);
    const y1 = clamp((cy - bh / 2 - padTop) / scale, 0, origH);
    const x2 = clamp((cx + bw / 2 - padLeft) / scale, 0, origW);
    const y2 = clamp((cy + bh / 2 - padTop) / scale, 0, origH);

    if (x2 <= x1 || y2 <= y1) continue;

    candidates.push({
      classId: bestClass,
      confidence: bestScore,
      x1,
      y1,
      x2,
      y2,
      cx: (x1 + x2) / 2,
      cy: (y1 + y2) / 2,
      w: x2 - x1,
      h: y2 - y1,
    });
  }

  const kept = nonMaxSuppression(candidates, iouThreshold);
  const postprocessMs = performance.now() - tPost0;

  const namesRecord: Record<string, string> = {};
  CLASS_ORDER.forEach((cls, idx) => {
    namesRecord[String(idx)] = cls;
  });

  const detections: OnnxBoxDetection[] = kept.map((box) => {
    const className = CLASS_ORDER[box.classId];
    return {
      class_id: box.classId,
      class_name: className,
      display_name: DISPLAY_NAMES[className] || className,
      confidence: box.confidence,
      xyxy: [
        Math.round(box.x1 * 100) / 100,
        Math.round(box.y1 * 100) / 100,
        Math.round(box.x2 * 100) / 100,
        Math.round(box.y2 * 100) / 100,
      ],
    };
  });

  const result: OnnxInferenceResult = {
    image: fileName,
    orig_shape: [origH, origW],
    detections,
    model_info: {
      path: modelPath,
      filename: path.basename(modelPath),
      type: "YOLO11 DetectionModel (ONNX Runtime)",
      names: namesRecord,
      num_classes: numClasses,
      conf_threshold: confThreshold,
      iou_threshold: iouThreshold,
    },
  };

  if (options?.raw) {
    result.raw_predictions = {
      boxes: kept.map((box) => ({
        class_id: box.classId,
        class_name: CLASS_ORDER[box.classId],
        confidence_raw: box.confidence,
        xyxy_raw: [box.x1, box.y1, box.x2, box.y2],
        xywh_raw: [box.cx, box.cy, box.w, box.h],
      })),
      speed: {
        preprocess: Number(preprocessMs.toFixed(2)),
        inference: Number(inferenceMs.toFixed(2)),
        postprocess: Number(postprocessMs.toFixed(2)),
      },
    };
  }

  return result;
}
