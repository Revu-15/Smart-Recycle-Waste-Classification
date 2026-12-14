/* eslint-disable @next/next/no-img-element */
"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Camera,
  Image as ImageIcon,
  Loader2,
  UploadCloud,
  HelpCircle,
  Info,
  Sparkles,
  Recycle,
  ShieldCheck,
  CheckCircle2,
  X,
  ArrowRight,
  RefreshCcw,
  BookOpen,
  Bot,
  Cpu,
  Scale,
} from "lucide-react";
import { useWasteClassifier } from "@/hooks/useWasteClassifier";
import { isAuthenticated } from "@/lib/auth";
import { wasteCategories } from "@/lib/waste-data";

const PredictionResultCard = dynamic(
  () => import("@/components/waste-analyzer/PredictionResultCard").then((mod) => mod.PredictionResultCard),
  { ssr: false }
);

const OpenAIResultCard = dynamic(
  () => import("@/components/waste-analyzer/OpenAIResultCard").then((mod) => mod.OpenAIResultCard),
  { ssr: false }
);

const ComparisonResultCard = dynamic(
  () => import("@/components/waste-analyzer/ComparisonResultCard").then((mod) => mod.ComparisonResultCard),
  { ssr: false }
);

const supportedFormats = ["JPEG", "PNG", "WebP"];

function WasteImageOverlay({
  preview,
  prediction,
  imageSize,
  setImageSize,
  maxHeight = "420px",
}: {
  preview: string;
  prediction: any;
  imageSize: { width: number; height: number };
  setImageSize: (size: { width: number; height: number }) => void;
  maxHeight?: string;
}) {
  const objects = prediction?.objects?.filter((o: any) => o.boundingBox) ?? [];

  return (
    <div className="relative flex items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-slate-950/5 p-1">
      <div className="relative inline-block max-w-full">
        <img
          src={preview}
          alt="Waste preview"
          style={{ maxHeight }}
          className="w-auto max-w-full rounded-xl object-contain block mx-auto"
          onLoad={(e) => {
            const target = e.currentTarget;
            setImageSize({ width: target.naturalWidth, height: target.naturalHeight });
          }}
        />

        {imageSize.width > 0 && imageSize.height > 0 && objects.length > 0 && (
          <svg
            viewBox={`0 0 ${imageSize.width} ${imageSize.height}`}
            className="absolute inset-0 h-full w-full pointer-events-none"
            preserveAspectRatio="none"
          >
            {objects.map((object: any, index: number) => {
              const { x, y, width, height } = object.boundingBox!;
              const strokeW = Math.max(2, Math.round(imageSize.width / 220));
              const fontSz = Math.max(12, Math.round(imageSize.width / 38));
              const badgeH = Math.max(22, Math.round(fontSz * 1.5));
              const badgeW = Math.max(90, (object.label.length + 7) * Math.round(fontSz * 0.65));
              const badgeY = Math.max(badgeH, y);

              return (
                <g key={`svg-box-${index}`}>
                  <rect
                    x={x}
                    y={y}
                    width={width}
                    height={height}
                    fill="rgba(16, 185, 129, 0.16)"
                    stroke="#10b981"
                    strokeWidth={strokeW}
                    rx={4}
                  />
                  <rect
                    x={x}
                    y={badgeY - badgeH}
                    width={badgeW}
                    height={badgeH}
                    fill="#047857"
                    rx={3}
                  />
                  <text
                    x={x + 6}
                    y={badgeY - badgeH * 0.28}
                    fill="#ffffff"
                    fontSize={fontSz}
                    fontWeight="bold"
                    fontFamily="sans-serif"
                  >
                    {object.label} ({object.confidence.toFixed(0)}%)
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>
    </div>
  );
}

export default function WasteAnalyzerPage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [activeTab, setActiveTab] = useState<"upload" | "results" | "help" | "how-it-works">("upload");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStatus, setCameraStatus] = useState("Ready to capture");
  const [dragActive, setDragActive] = useState(false);
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 });
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [showHowItWorksModal, setShowHowItWorksModal] = useState(false);

  const {
    preview,
    inferenceMode,
    setInferenceMode,
    groundTruthLabel,
    setGroundTruthLabel,
    prediction,
    openAIResult,
    comparisonResult,
    openAIStatus,
    isAnalyzing,
    error,
    imageInfo,
    setSelectedFile,
    analyzeImage,
    submitUserFeedback,
  } = useWasteClassifier();

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  async function handleAnalyze() {
    const success = await analyzeImage();
    if (success) {
      setActiveTab("results");
    }
  }

  async function startCamera() {
    setCameraStatus("Requesting camera access...");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraOpen(true);
      setCameraStatus("Camera live");
    } catch {
      setCameraStatus("Unable to access camera. Please check permissions or upload a file.");
    }
  }

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
    setCameraStatus("Camera stopped");
  }

  function captureFromCamera() {
    if (!videoRef.current || !streamRef.current) return;
    const canvas = document.createElement("canvas");
    canvas.width = videoRef.current.videoWidth || 640;
    canvas.height = videoRef.current.videoHeight || 480;
    const context = canvas.getContext("2d");
    if (!context) return;

    context.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const file = new File([blob], "camera-waste-capture.jpg", { type: "image/jpeg" });
      setSelectedFile(file);
      stopCamera();
    }, "image/jpeg", 0.92);
  }

  function onFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const nextFile = event.target.files?.[0] ?? null;
    setSelectedFile(nextFile);
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);
    const nextFile = event.dataTransfer.files?.[0] ?? null;
    setSelectedFile(nextFile);
  }

  const hasAnyResult = Boolean(prediction || openAIResult || comparisonResult);

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(16,185,129,0.18),rgba(255,255,255,0))] bg-slate-50 text-slate-900">
      {/* Top Brand Navigation Bar */}
      <header className="sticky top-0 z-40 border-b border-emerald-100 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 transition-transform hover:scale-105">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-400 text-white shadow-md shadow-emerald-500/20">
              <Recycle className="h-6 w-6" />
            </div>
            <div>
              <span className="text-xl font-extrabold tracking-tight text-slate-900">
                Smart<span className="text-emerald-600">Recycle</span>
              </span>
              <span className="hidden text-xs font-semibold text-emerald-700 sm:inline-block ml-2 rounded-full bg-emerald-50 px-2 py-0.5 border border-emerald-200">
                YOLOv11 & OpenAI Vision
              </span>
            </div>
          </Link>

          <nav className="flex items-center gap-2 sm:gap-4">
            <button
              onClick={() => setShowHowItWorksModal(true)}
              className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:text-sm"
            >
              <Info className="h-4 w-4 text-emerald-600" />
              <span className="hidden sm:inline">How It Works</span>
            </button>
            <button
              onClick={() => setShowHelpModal(true)}
              className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:text-sm"
            >
              <HelpCircle className="h-4 w-4 text-teal-600" />
              <span>Need Help?</span>
            </button>
            <button
              onClick={() => router.push(isAuthenticated() ? "/dashboard" : "/login")}
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-800 shadow-sm transition hover:bg-emerald-100 sm:text-sm"
            >
              Dashboard <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-8">
        {/* Hero Section */}
        <section className="relative overflow-hidden rounded-3xl border border-emerald-100 bg-gradient-to-br from-white via-emerald-50/40 to-teal-50/20 p-6 shadow-xl shadow-emerald-50/40 sm:p-10">
          <div className="max-w-3xl space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-white/90 px-3.5 py-1 text-xs font-bold text-emerald-800 shadow-sm backdrop-blur">
              <Sparkles className="h-3.5 w-3.5 text-emerald-600 animate-spin" style={{ animationDuration: "6s" }} />
              Dual-Engine AI for Precision Waste Sorting
            </div>

            <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
              Turn visual waste into an <span className="bg-gradient-to-r from-emerald-600 to-teal-500 bg-clip-text text-transparent">explainable recycling decision</span>
            </h1>

            <p className="text-base leading-relaxed text-slate-600 sm:text-lg">
              Upload an image or take a photo to detect recyclable materials using our local YOLO11 neural detector, OpenAI multimodal Vision, or compare both side-by-side.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                onClick={() => setShowHowItWorksModal(true)}
                className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <Info className="h-4 w-4 text-teal-600" />
                How It Works
              </button>

              <button
                onClick={() => setShowHelpModal(true)}
                className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <HelpCircle className="h-4 w-4 text-emerald-600" />
                Need Help?
              </button>
            </div>
          </div>

          {/* Waste Categories Mini Grid in Header */}
          <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {wasteCategories.slice(0, 6).map((cat) => (
              <div
                key={`hero-cat-${cat.id}`}
                className="rounded-2xl border border-slate-100 bg-white/80 p-3 shadow-sm backdrop-blur transition hover:scale-105 hover:shadow-md"
              >
                <div className="flex items-center justify-between">
                  <span className="text-2xl">{cat.icon}</span>
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: cat.color }} />
                </div>
                <p className="mt-2 text-xs font-bold text-slate-900">{cat.name}</p>
                <p className="line-clamp-1 text-[11px] text-slate-500">{cat.materialInfo}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Workflow Tabs Navigation */}
        <div className="flex items-center justify-between border-b border-slate-200">
          <div className="flex gap-2 sm:gap-4">
            <button
              onClick={() => setActiveTab("upload")}
              className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-bold transition-all ${
                activeTab === "upload"
                  ? "border-emerald-600 text-emerald-700"
                  : "border-transparent text-slate-500 hover:text-slate-900"
              }`}
            >
              <UploadCloud className="h-4 w-4" />
              1. Scan & Upload
            </button>

            <button
              onClick={() => setActiveTab("results")}
              className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-bold transition-all ${
                activeTab === "results"
                  ? "border-emerald-600 text-emerald-700"
                  : "border-transparent text-slate-500 hover:text-slate-900"
              }`}
            >
              <Sparkles className="h-4 w-4" />
              2. Analysis Results
              {hasAnyResult && (
                <span className="ml-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">
                  Ready
                </span>
              )}
            </button>

            <button
              onClick={() => setShowHelpModal(true)}
              className="hidden sm:flex items-center gap-2 border-b-2 border-transparent px-4 py-3 text-sm font-medium text-slate-500 hover:text-slate-900"
            >
              <HelpCircle className="h-4 w-4" />
              Need Help?
            </button>
          </div>

          {preview && (
            <button
              onClick={() => {
                setSelectedFile(null);
                setActiveTab("upload");
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-rose-600"
            >
              <RefreshCcw className="h-3.5 w-3.5" />
              Clear Selection
            </button>
          )}
        </div>

        {/* Dynamic Workflow Views */}
        {activeTab === "upload" && (
          <section className="grid gap-8 lg:grid-cols-[1fr_1fr] items-start">
            {/* Left Upload & Inference Controls */}
            <div className="space-y-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <UploadCloud className="h-5 w-5 text-emerald-600" />
                  Image Upload & Camera Scan
                </div>
                <span className="text-xs font-medium text-slate-500">Formats: {supportedFormats.join(", ")}</span>
              </div>

              {/* Inference Engine Mode Selector */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-600">Inference Engine</span>
                  {inferenceMode === "openai" && (
                    <span
                      className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                        openAIStatus.is_configured
                          ? "bg-sky-50 text-sky-800 border-sky-200"
                          : "bg-emerald-50 text-emerald-800 border-emerald-200"
                      }`}
                    >
                      {openAIStatus.is_configured ? `Model: ${openAIStatus.model}` : "Vision Simulation (Zero-Config)"}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setInferenceMode("yolo")}
                    className={`flex flex-col items-center justify-center rounded-xl p-3 text-xs font-bold transition-all ${
                      inferenceMode === "yolo"
                        ? "bg-emerald-600 text-white shadow-md shadow-emerald-500/20"
                        : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <Cpu className="h-4 w-4 mb-1" />
                    YOLO11
                  </button>
                  <button
                    type="button"
                    onClick={() => setInferenceMode("openai")}
                    className={`flex flex-col items-center justify-center rounded-xl p-3 text-xs font-bold transition-all ${
                      inferenceMode === "openai"
                        ? "bg-sky-600 text-white shadow-md shadow-sky-500/20"
                        : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <Bot className="h-4 w-4 mb-1" />
                    OpenAI Vision
                  </button>
                  <button
                    type="button"
                    onClick={() => setInferenceMode("comparison")}
                    className={`flex flex-col items-center justify-center rounded-xl p-3 text-xs font-bold transition-all ${
                      inferenceMode === "comparison"
                        ? "bg-purple-600 text-white shadow-md shadow-purple-500/20"
                        : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <Scale className="h-4 w-4 mb-1" />
                    Comparison
                  </button>
                </div>

                {inferenceMode === "comparison" && (
                  <div className="pt-2 border-t border-slate-200 space-y-1">
                    <label className="block text-[11px] font-semibold text-slate-600">
                      Target / Ground Truth Label (Optional for benchmark):
                    </label>
                    <input
                      type="text"
                      value={groundTruthLabel}
                      onChange={(e) => setGroundTruthLabel(e.target.value)}
                      placeholder="e.g. plastic bottle, cardboard box, glass jar"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 placeholder-slate-400 focus:border-purple-500 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              {/* Drag and Drop Zone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                }}
                onDrop={handleDrop}
                className={`relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition-all ${
                  dragActive
                    ? "border-emerald-500 bg-emerald-50"
                    : "border-slate-300 bg-slate-50/70 hover:border-emerald-400 hover:bg-emerald-50/30"
                }`}
              >
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 shadow-sm">
                  <UploadCloud className="h-7 w-7" />
                </div>
                <h3 className="mt-4 text-base font-bold text-slate-900">
                  Drag and drop your waste photo here
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  or select an option to choose from gallery or use camera
                </p>

                <div className="mt-5 flex flex-wrap justify-center gap-3">
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow transition hover:bg-slate-800"
                  >
                    <ImageIcon className="h-4 w-4" />
                    Choose File
                  </button>

                  <button
                    onClick={startCamera}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 shadow-sm transition hover:bg-slate-50"
                  >
                    <Camera className="h-4 w-4 text-emerald-600" />
                    Live Camera
                  </button>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={onFileChange}
                />

                {imageInfo && imageInfo !== "No file selected" && (
                  <div className="mt-4 rounded-lg bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 border border-emerald-200">
                    Selected: {imageInfo}
                  </div>
                )}
              </div>

              {/* Camera Stream Drawer */}
              {cameraOpen && (
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 p-4 text-white shadow-lg">
                  <video ref={videoRef} className="max-h-72 w-full rounded-xl object-contain bg-black" autoPlay muted playsInline />
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <span className="text-xs text-slate-400">{cameraStatus}</span>
                    <div className="flex gap-2">
                      <button
                        onClick={captureFromCamera}
                        className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-white shadow hover:bg-emerald-600"
                      >
                        Capture Photo
                      </button>
                      <button
                        onClick={stopCamera}
                        className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-700"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Analyze CTA */}
              <button
                onClick={handleAnalyze}
                disabled={isAnalyzing || !preview}
                className={`flex w-full items-center justify-center gap-2.5 rounded-2xl px-5 py-3.5 text-base font-bold text-white shadow-lg transition-all disabled:cursor-not-allowed disabled:opacity-50 ${
                  inferenceMode === "yolo"
                    ? "bg-emerald-600 shadow-emerald-600/20 hover:bg-emerald-700"
                    : inferenceMode === "openai"
                    ? "bg-sky-600 shadow-sky-600/20 hover:bg-sky-700"
                    : "bg-purple-600 shadow-purple-600/20 hover:bg-purple-700"
                }`}
              >
                {isAnalyzing ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    {inferenceMode === "yolo"
                      ? "Running YOLO Inference..."
                      : inferenceMode === "openai"
                      ? "Running OpenAI Vision Classification..."
                      : "Running Dual Model Comparison..."}
                  </>
                ) : (
                  <>
                    {inferenceMode === "yolo" ? (
                      <>
                        <Cpu className="h-5 w-5" />
                        Classify with YOLO11
                      </>
                    ) : inferenceMode === "openai" ? (
                      <>
                        <Bot className="h-5 w-5" />
                        Classify with OpenAI Vision
                      </>
                    ) : (
                      <>
                        <Scale className="h-5 w-5" />
                        Run Side-by-Side Model Comparison
                      </>
                    )}
                  </>
                )}
              </button>

              {error && (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-medium text-rose-800">
                  {error}
                </div>
              )}
            </div>

            {/* Right Image Preview Section */}
            <div className="space-y-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <ImageIcon className="h-5 w-5 text-emerald-600" />
                  Image Preview & Detection Overlay
                </div>
                {hasAnyResult && (
                  <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                    Analysis Ready
                  </span>
                )}
              </div>

              {preview ? (
                <WasteImageOverlay
                  preview={preview}
                  prediction={prediction}
                  imageSize={imageSize}
                  setImageSize={setImageSize}
                  maxHeight="420px"
                />
              ) : (
                <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/50 p-12 text-center text-slate-400">
                  <ImageIcon className="h-12 w-12 text-slate-300" />
                  <p className="mt-3 text-sm font-semibold text-slate-600">No Image Selected</p>
                  <p className="mt-1 text-xs text-slate-400">Upload a photo or capture one to preview here</p>
                </div>
              )}

              {hasAnyResult && (
                <div className="rounded-2xl border border-emerald-100 bg-emerald-50/60 p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-semibold text-emerald-800">Active Result</p>
                      <p className="text-base font-bold text-slate-900">
                        {prediction?.prediction || openAIResult?.display_name || "Comparison Complete"}
                      </p>
                    </div>
                    <button
                      onClick={() => setActiveTab("results")}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow hover:bg-emerald-700"
                    >
                      View Full Analysis <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Tab 2: Full Analysis & Results View */}
        {activeTab === "results" && (
          <section className="space-y-6">
            {hasAnyResult ? (
              <div className="grid gap-8 lg:grid-cols-[1fr_1.4fr] items-start">
                {/* Left Side: Sticky image preview with detection boxes */}
                <div className="sticky top-20 space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <span className="text-sm font-bold text-slate-900">Analyzed Image</span>
                    <button
                      onClick={() => setActiveTab("upload")}
                      className="text-xs font-semibold text-emerald-600 hover:text-emerald-700"
                    >
                      Upload Another Photo
                    </button>
                  </div>

                  {preview && (
                    <WasteImageOverlay
                      preview={preview}
                      prediction={prediction}
                      imageSize={imageSize}
                      setImageSize={setImageSize}
                      maxHeight="380px"
                    />
                  )}

                  <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4 text-xs text-slate-600 space-y-1">
                    <p><strong>Item Name:</strong> {imageInfo}</p>
                    <p>
                      <strong>Active Engine:</strong>{" "}
                      {inferenceMode === "yolo"
                        ? "YOLO11 Local Detector"
                        : inferenceMode === "openai"
                        ? `OpenAI Vision (${openAIResult?.model || openAIStatus.model})`
                        : "Dual Model Comparison"}
                    </p>
                    <p>
                      <strong>Inference Time:</strong>{" "}
                      {inferenceMode === "openai" && openAIResult
                        ? `${openAIResult.latency_ms}ms`
                        : "~180ms"}
                    </p>
                  </div>
                </div>

                {/* Right Side: Render active result card based on mode */}
                <div>
                  {inferenceMode === "comparison" && comparisonResult ? (
                    <ComparisonResultCard comparison={comparisonResult} onFeedback={submitUserFeedback} />
                  ) : inferenceMode === "openai" && openAIResult ? (
                    <OpenAIResultCard result={openAIResult} onFeedback={submitUserFeedback} />
                  ) : prediction ? (
                    <PredictionResultCard prediction={prediction} onFeedback={submitUserFeedback} />
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-12 text-center text-slate-600 shadow-sm">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
                  <Camera className="h-6 w-6" />
                </div>
                <h3 className="mt-4 text-lg font-bold text-slate-900">No active analysis</h3>
                <p className="mt-1 text-sm text-slate-500">Please upload or capture an image in the Scan tab first.</p>
                <button
                  onClick={() => setActiveTab("upload")}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow hover:bg-emerald-700"
                >
                  <UploadCloud className="h-4 w-4" /> Go to Scan & Upload
                </button>
              </div>
            )}
          </section>
        )}

        {/* Bottom Feature Grid */}
        <section className="grid gap-6 md:grid-cols-3">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Cpu className="h-5 w-5" />
            </div>
            <h3 className="mt-3 text-base font-bold text-slate-900">YOLO11 Edge Intelligence</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Localized bounding-box object detection runs rapidly on local CPU/GPU hardware without cloud dependencies.
            </p>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <Bot className="h-5 w-5" />
            </div>
            <h3 className="mt-3 text-base font-bold text-slate-900">OpenAI Multimodal Vision</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Advanced reasoning analyzes surface texture, material composition, transparency, and packaging semantics.
            </p>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-50 text-purple-700">
              <Scale className="h-5 w-5" />
            </div>
            <h3 className="mt-3 text-base font-bold text-slate-900">Model Verification Benchmark</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Side-by-side comparison mode cross-checks predictions to evaluate model confidence and agreement.
            </p>
          </div>
        </section>
      </main>

      {/* Modals */}
      {showHowItWorksModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-2xl rounded-3xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 font-bold text-slate-900">
                <Info className="h-5 w-5 text-emerald-600" />
                How SmartRecycle AI Classification Works
              </div>
              <button
                onClick={() => setShowHowItWorksModal(false)}
                className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3 text-sm text-slate-600 leading-relaxed max-h-[70vh] overflow-y-auto pr-2">
              <p>
                <strong>1. Image Capture:</strong> Upload or snap a photo of discarded waste packaging, materials, or containers.
              </p>
              <p>
                <strong>2. Inference Engine Selection:</strong> Choose between local <strong>YOLO11</strong> for fast edge bounding-box localization, <strong>OpenAI Vision</strong> for semantic material reasoning, or <strong>Comparison</strong> mode to benchmark both.
              </p>
              <p>
                <strong>3. 9 Core Waste Classes:</strong> The models classify waste into exactly 9 standardized streams: Plastic, Glass, Cardboard, Paper, Metal, Food Waste, E-Waste, Textile Waste, and Others.
              </p>
              <p>
                <strong>4. Actionable Guidance:</strong> Receive immediate contamination risk assessment, cleaning advice, and municipal recycling instructions.
              </p>
            </div>
            <div className="border-t border-slate-100 pt-3 text-right">
              <button
                onClick={() => setShowHowItWorksModal(false)}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      )}

      {showHelpModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-xl rounded-3xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 font-bold text-slate-900">
                <HelpCircle className="h-5 w-5 text-teal-600" />
                Tips for Accurate Waste Classification
              </div>
              <button
                onClick={() => setShowHelpModal(false)}
                className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-2.5 text-sm text-slate-600 leading-relaxed">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
                <span>Ensure good lighting so surface textures and transparency are clearly visible.</span>
              </div>
              <div className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
                <span>Center the waste item in the frame with minimal background clutter.</span>
              </div>
              <div className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
                <span>To test cloud vision reasoning, configure OpenAI API credentials in <code>.env.local</code>.</span>
              </div>
            </div>
            <div className="border-t border-slate-100 pt-3 text-right">
              <button
                onClick={() => setShowHelpModal(false)}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
