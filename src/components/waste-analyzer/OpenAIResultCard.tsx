"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  CircleAlert,
  HelpCircle,
  Info,
  Recycle,
  ShieldCheck,
  Sparkle,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Timer,
} from "lucide-react";
import type { OpenAIClassificationResult } from "@/lib/types";
import { wasteCategories } from "@/lib/waste-data";
import { FeedbackSection } from "./FeedbackSection";

export function OpenAIResultCard({
  result,
  onFeedback,
}: {
  result: OpenAIClassificationResult;
  onFeedback: (payload: {
    userFeedback: "correct" | "incorrect";
    correctLabel: string;
    userComment?: string;
  }) => Promise<void>;
}) {
  const [selectedCorrectLabel, setSelectedCorrectLabel] = useState("Plastic");
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [helpfulStatus, setHelpfulStatus] = useState<"helpful" | "not_helpful" | null>(null);
  const [showCorrectionForm, setShowCorrectionForm] = useState(false);

  async function handleFeedback(feedbackType: "correct" | "incorrect", customLabel?: string) {
    setIsSubmitting(true);
    setFeedbackMessage(null);

    try {
      const correctLabel = feedbackType === "correct" ? result.display_name : (customLabel ?? selectedCorrectLabel);
      await onFeedback({
        userFeedback: feedbackType,
        correctLabel,
      });
      setHelpfulStatus(feedbackType === "correct" ? "helpful" : "not_helpful");
      setFeedbackMessage(
        feedbackType === "correct"
          ? "Thank you! Your feedback helps evaluate model classifications."
          : `Correction recorded for "${correctLabel}". Thank you!`
      );
      if (feedbackType === "correct") {
        setShowCorrectionForm(false);
      }
    } catch {
      setFeedbackMessage("Unable to save feedback. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const isRecyclable = result.recyclable;
  const contaminationColor =
    result.contamination === "Low"
      ? "text-emerald-700 bg-emerald-50 border-emerald-200"
      : result.contamination === "Medium"
      ? "text-amber-700 bg-amber-50 border-amber-200"
      : "text-rose-700 bg-rose-50 border-rose-200";

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="overflow-hidden rounded-3xl border border-sky-100 bg-white shadow-xl shadow-sky-50/50 backdrop-blur transition-all">
        <div className="border-b border-slate-100 bg-gradient-to-r from-sky-500/10 via-teal-500/5 to-transparent p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-sky-800">
                <Bot className="h-3.5 w-3.5 text-sky-600" />
                OpenAI Vision Classification • {result.model}
              </div>
              <h2 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
                {result.display_name}
              </h2>
              <p className="text-sm font-medium text-slate-500">
                Material Classification: <span className="font-semibold text-slate-800">{result.material}</span>
              </p>
            </div>

            <div className="flex flex-col items-end gap-2">
              <div
                className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-sm font-bold shadow-sm ${
                  isRecyclable
                    ? "border-emerald-200 bg-emerald-500 text-white"
                    : "border-amber-200 bg-amber-500 text-white"
                }`}
              >
                {isRecyclable ? (
                  <>
                    <Recycle className="h-4 w-4" /> Recyclable
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-4 w-4" /> Non-Recyclable / Special
                  </>
                )}
              </div>

              <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                <span>
                  Confidence:{" "}
                  <strong className={result.is_uncertain ? "text-amber-600" : "text-sky-700"}>
                    {result.confidence_percentage}%
                  </strong>
                </span>
                <span>•</span>
                <span className="inline-flex items-center gap-1 text-slate-400">
                  <Timer className="h-3 w-3" /> {result.latency_ms}ms
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Uncertainty Alert Banner if applicable */}
        {result.is_uncertain && (
          <div className="border-b border-amber-200 bg-amber-50/80 px-6 py-3 text-xs font-semibold text-amber-900 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            <span>
              Low confidence or ambiguous image texture detected. Classification marked as tentative.
            </span>
          </div>
        )}

        {/* Quick Stats Grid */}
        <div className="grid grid-cols-2 gap-4 p-6 sm:grid-cols-4">
          <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-4 transition-all hover:bg-white hover:shadow-md">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Material</p>
            <p className="mt-1 text-base font-bold text-slate-900">{result.material}</p>
          </div>
          <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-4 transition-all hover:bg-white hover:shadow-md">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Recyclability</p>
            <p className={`mt-1 text-base font-bold ${isRecyclable ? "text-emerald-600" : "text-amber-600"}`}>
              {isRecyclable ? "Accepted in Recycling" : "Special Handling"}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-4 transition-all hover:bg-white hover:shadow-md">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Contamination Risk</p>
            <span className={`mt-1 inline-flex items-center rounded-lg border px-2.5 py-0.5 text-xs font-bold ${contaminationColor}`}>
              {result.contamination} Risk
            </span>
          </div>
          <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-4 transition-all hover:bg-white hover:shadow-md">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Model Engine</p>
            <p className="mt-1 text-base font-bold text-sky-700">{result.model}</p>
          </div>
        </div>

        {/* Reason / Explanation Section */}
        <div className="border-t border-slate-100 bg-slate-50/40 p-6 space-y-4">
          <div className="rounded-2xl border border-sky-200/80 bg-sky-50/70 p-4 text-sky-950 shadow-sm">
            <div className="flex items-center gap-2 font-semibold text-sky-900">
              <Bot className="h-5 w-5 text-sky-600" />
              Vision Classification Reasoning
            </div>
            <p className="mt-1.5 text-sm font-medium leading-relaxed text-slate-800">
              {result.reason}
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/80 p-4 text-emerald-950 shadow-sm">
            <div className="flex items-center gap-2 font-semibold text-emerald-800">
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
              Disposal & Sorting Recommendation
            </div>
            <p className="mt-1.5 text-sm font-medium leading-relaxed text-emerald-900">
              {result.recommendation}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-sm">
            <div className="flex items-center gap-2 font-semibold text-slate-800">
              <Sparkle className="h-4 w-4 text-teal-600" />
              Cleaning & Preparation Instructions
            </div>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              {result.cleaning}
            </p>
          </div>
        </div>
      </div>

      {/* Continuous Learning Feedback Section */}
      <FeedbackSection
        predictedClass={result.display_name}
        confidence={result.confidence_percentage}
        inferenceMode="OpenAI Vision"
        modelVersion={result.model}
        onSubmitFeedback={onFeedback}
      />
    </div>
  );
}
