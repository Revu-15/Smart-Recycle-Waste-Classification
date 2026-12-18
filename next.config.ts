import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["onnxruntime-web", "sharp", "@libsql/client", "@prisma/adapter-libsql"],
  outputFileTracingIncludes: {
    "/api/predict": [
      "./models/smartrecycle_yolo_9class_50epoch_best.onnx",
      "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm",
      "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs",
    ],
    "/api/analyze": [
      "./models/smartrecycle_yolo_9class_50epoch_best.onnx",
      "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm",
      "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs",
    ],
    "/api/diagnostics": [
      "./models/smartrecycle_yolo_9class_50epoch_best.onnx",
      "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm",
      "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs",
    ],
    "/api/openai-classify": [
      "./models/smartrecycle_yolo_9class_50epoch_best.onnx",
      "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm",
      "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs",
    ],
    "/api/admin/deploy": ["./models/models_registry.json"],
  },
  outputFileTracingExcludes: {
    "/api/**": [
      "./models/**/*.pt",
      "./dataset/**/*",
      "./docs/**/*",
      "./report/**/*",
      "./training/**/*",
      "./scripts/**/*",
      "./public/uploads/**/*",
      "./node_modules/onnxruntime-web/dist/*.map",
      "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.*",
      "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.*",
      "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jspi.*",
      "./node_modules/onnxruntime-web/dist/ort.all.*",
      "./node_modules/onnxruntime-web/dist/ort.webgl.*",
      "./node_modules/onnxruntime-web/dist/ort.webgpu.*",
      "./node_modules/onnxruntime-web/dist/ort.jspi.*",
    ],
  },
};

export default nextConfig;
