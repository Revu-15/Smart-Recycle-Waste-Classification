"use client";

import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Cpu,
  HelpCircle,
  Layers,
  Scale,
  Sparkles,
  XCircle,
} from "lucide-react";
import type { ComparisonResult } from "@/lib/types";

import { FeedbackSection } from "./FeedbackSection";

export function ComparisonResultCard({
  comparison,
  onFeedback,
}: {
  comparison: ComparisonResult;
  onFeedback?: (payload: {
    userFeedback: "correct" | "incorrect";
    correctLabel: string;
    userComment?: string;
  }) => Promise<void>;
}) {
  const { yolo, yoloError, openai, openaiError, agreement, groundTruthLabel } = comparison;
  const primaryPrediction = yolo?.prediction || openai?.display_name || "Comparison";
  const primaryConfidence = yolo?.confidence || openai?.confidence_percentage || 50;

  return (
    <div className="space-y-6">
      {/* Agreement Status Banner */}
      <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white p-6 shadow-xl shadow-slate-100/50">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-purple-200 bg-purple-50 px-3 py-1 text-xs font-bold uppercase tracking-wider text-purple-800">
              <Scale className="h-3.5 w-3.5 text-purple-600" />
              Model Agreement & Verification Benchmark
            </div>
            <h2 className="mt-2 text-2xl font-extrabold text-slate-900 sm:text-3xl">
              YOLO11 vs OpenAI Vision
            </h2>
            {groundTruthLabel && (
              <p className="mt-1 text-xs font-semibold text-slate-500">
                Ground Truth / Target Label: <span className="text-slate-800 font-bold bg-slate-100 px-2 py-0.5 rounded-md">{groundTruthLabel}</span>
              </p>
            )}
          </div>

          <div className="flex flex-col items-end gap-1">
            <div
              className={`inline-flex items-center gap-2 rounded-2xl px-5 py-2.5 text-sm font-extrabold shadow-sm ${
                agreement
                  ? "bg-emerald-500 text-white"
                  : "bg-amber-500 text-white"
              }`}
            >
              {agreement ? (
                <>
                  <CheckCircle2 className="h-5 w-5" /> Models Agree (YES)
                </>
              ) : (
                <>
                  <XCircle className="h-5 w-5" /> Classification Divergence (NO)
                </>
              )}
            </div>
            <span className="text-[11px] font-semibold text-slate-400">
              {agreement
                ? "Both YOLO and OpenAI identified the same waste category."
                : "Models predicted different classes for this image."}
            </span>
          </div>
        </div>

        {/* Side by side comparison cards */}
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          {/* YOLO11 Result Box */}
          <div className="rounded-2xl border-2 border-emerald-200 bg-emerald-50/30 p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-emerald-100 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
                  <Cpu className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">YOLO11 (Object Detector)</h3>
                  <p className="text-[11px] text-slate-500">Local Neural Network</p>
                </div>
              </div>
              {yolo && (
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                  {yolo.confidence.toFixed(1)}% Conf
                </span>
              )}
            </div>

            {yolo ? (
              <div className="space-y-2">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-semibold text-slate-500">Predicted Class:</span>
                  <span className="text-xl font-extrabold text-emerald-800">{yolo.prediction}</span>
                </div>
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>Material:</span>
                  <span className="font-semibold text-slate-800">{yolo.material}</span>
                </div>
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>Recyclable:</span>
                  <span className={`font-bold ${yolo.recyclable ? "text-emerald-700" : "text-amber-700"}`}>
                    {yolo.recyclable ? "Yes" : "No / Special"}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>Localized Objects:</span>
                  <span className="font-semibold text-slate-800">{yolo.objects?.length ?? 1} item(s)</span>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                {yoloError || "No YOLO detection returned"}
              </div>
            )}
          </div>

          {/* OpenAI Vision Result Box */}
          <div className="rounded-2xl border-2 border-sky-200 bg-sky-50/30 p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-sky-100 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-600 text-white shadow-sm">
                  <Bot className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">OpenAI Vision ({openai?.model || "GPT-4o"})</h3>
                  <p className="text-[11px] text-slate-500">Cloud Vision Model</p>
                </div>
              </div>
              {openai && (
                <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-bold text-sky-800">
                  {openai.confidence_percentage}% Conf
                </span>
              )}
            </div>

            {openai ? (
              <div className="space-y-2">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-semibold text-slate-500">Predicted Class:</span>
                  <span className="text-xl font-extrabold text-sky-800">{openai.display_name}</span>
                </div>
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>Material:</span>
                  <span className="font-semibold text-slate-800">{openai.material}</span>
                </div>
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>Recyclable:</span>
                  <span className={`font-bold ${openai.recyclable ? "text-emerald-700" : "text-amber-700"}`}>
                    {openai.recyclable ? "Yes" : "No / Special"}
                  </span>
                </div>
                <div className="text-xs text-slate-600 pt-1 border-t border-sky-100">
                  <span className="font-semibold text-slate-700">Reasoning: </span>
                  <span className="line-clamp-2 text-slate-600">{openai.reason}</span>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                {openaiError || "OpenAI Vision request failed"}
              </div>
            )}
          </div>
        </div>

        {/* Evaluation Insight Footer */}
        <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50/60 p-4 text-xs text-slate-600 space-y-1">
          <p className="font-semibold text-slate-800">Benchmark Evaluation Note:</p>
          <p className="leading-relaxed">
            This comparison benchmark allows evaluating the local YOLO11 edge detector against a multimodal cloud vision model on identical images without assuming either model is always correct.
          </p>
        </div>
      </div>

      {/* Continuous Learning Feedback Section */}
      {onFeedback && (
        <FeedbackSection
          predictedClass={primaryPrediction}
          confidence={primaryConfidence}
          inferenceMode="Dual Comparison"
          modelVersion="waste-model-v1"
          onSubmitFeedback={onFeedback}
        />
      )}
    </div>
  );
}
