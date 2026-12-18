import type { NextConfig } from "next";

const ONNX_TRACE_ASSETS = [
  "./models/smartrecycle_yolo_9class_50epoch_best.onnx",
  "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm",
  "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs",
  "./node_modules/@jsquash/webp/codec/dec/webp_dec.wasm",
];

const nextConfig: NextConfig = {
  serverExternalPackages: ["onnxruntime-web", "@jsquash/webp", "jimp", "@libsql/client", "@prisma/adapter-libsql"],
  outputFileTracingIncludes: {
    "/api/predict": ONNX_TRACE_ASSETS,
    "/api/analyze": ONNX_TRACE_ASSETS,
    "/api/diagnostics": ONNX_TRACE_ASSETS,
    "/api/openai-classify": ONNX_TRACE_ASSETS,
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
