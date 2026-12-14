"use client";

import { useState } from "react";
import { CheckCircle2, CircleAlert, HelpCircle, Loader2, Send, ThumbsDown, ThumbsUp } from "lucide-react";
import type { OpenAIWasteClass } from "@/lib/types";

const EXACT_9_CLASSES: Array<{ id: OpenAIWasteClass; label: string; icon: string }> = [
  { id: "plastic", label: "plastic", icon: "🧴" },
  { id: "glass", label: "glass", icon: "🍾" },
  { id: "cardboard", label: "cardboard", icon: "📦" },
  { id: "paper", label: "paper", icon: "📄" },
  { id: "metal", label: "metal", icon: "🥫" },
  { id: "food_waste", label: "food_waste", icon: "🍎" },
  { id: "e_waste", label: "e_waste", icon: "🔌" },
  { id: "textile_waste", label: "textile_waste", icon: "👕" },
  { id: "others", label: "others", icon: "🗑️" },
];

export function FeedbackSection({
  predictedClass,
  confidence,
  inferenceMode,
  modelVersion = "waste-model-v1",
  onSubmitFeedback,
}: {
  predictedClass: string;
  confidence: number;
  inferenceMode: string;
  modelVersion?: string;
  onSubmitFeedback: (payload: {
    userFeedback: "correct" | "incorrect";
    correctLabel: string;
    userComment?: string;
  }) => Promise<void>;
}) {
  const [userChoice, setUserChoice] = useState<"correct" | "incorrect" | null>(null);
  const [selectedCorrectClass, setSelectedCorrectClass] = useState<OpenAIWasteClass>("plastic");
  const [userComment, setUserComment] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSelectCorrect() {
    setUserChoice("correct");
    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      await onSubmitFeedback({
        userFeedback: "correct",
        correctLabel: predictedClass,
      });
      setSubmittedMessage(
        "Thank you. Your feedback has been recorded and will be reviewed before being used to improve the model."
      );
    } catch {
      setErrorMsg("Unable to save feedback. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleSelectIncorrect() {
    setUserChoice("incorrect");
    setSubmittedMessage(null);
    setErrorMsg(null);
  }

  async function handleSubmitCorrection(e: React.FormEvent) {
    e.preventDefault();
    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      await onSubmitFeedback({
        userFeedback: "incorrect",
        correctLabel: selectedCorrectClass,
        userComment: userComment.trim() || undefined,
      });
      setSubmittedMessage(
        "Thank you. Your feedback has been recorded and will be reviewed before being used to improve the model."
      );
    } catch {
      setErrorMsg("Unable to save feedback. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="rounded-3xl border border-slate-200/90 bg-gradient-to-b from-white to-slate-50/70 p-6 shadow-md transition-all">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h3 className="text-base font-bold text-slate-900 sm:text-lg">
            Was this classification correct?
          </h3>
          <p className="text-xs text-slate-500">
            Model: <span className="font-semibold text-slate-700">{modelVersion}</span> • Engine:{" "}
            <span className="font-semibold text-slate-700">{inferenceMode}</span> • Predicted:{" "}
            <span className="font-bold text-emerald-700">{predictedClass}</span> ({confidence.toFixed(1)}%)
          </p>
        </div>

        {!submittedMessage && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSelectCorrect}
              disabled={isSubmitting}
              className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold transition-all shadow-sm ${
                userChoice === "correct"
                  ? "bg-emerald-600 text-white shadow-emerald-500/20"
                  : "border border-slate-200 bg-white text-slate-700 hover:border-emerald-300 hover:bg-emerald-50/50 hover:text-emerald-800"
              }`}
            >
              <ThumbsUp className="h-4 w-4 text-emerald-600" />
              👍 Correct
            </button>

            <button
              type="button"
              onClick={handleSelectIncorrect}
              disabled={isSubmitting}
              className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold transition-all shadow-sm ${
                userChoice === "incorrect"
                  ? "bg-rose-600 text-white shadow-rose-500/20"
                  : "border border-slate-200 bg-white text-slate-700 hover:border-rose-300 hover:bg-rose-50/50 hover:text-rose-800"
              }`}
            >
              <ThumbsDown className="h-4 w-4 text-rose-500" />
              👎 Incorrect
            </button>
          </div>
        )}
      </div>

      {/* When user clicks "Incorrect", show correction form with exact 9 classes + optional comment */}
      {userChoice === "incorrect" && !submittedMessage && (
        <form onSubmit={handleSubmitCorrection} className="mt-5 space-y-4 animate-in fade-in">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
              What should the correct classification be?
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {EXACT_9_CLASSES.map((cls) => (
                <button
                  key={`corr-choice-${cls.id}`}
                  type="button"
                  onClick={() => setSelectedCorrectClass(cls.id)}
                  className={`flex items-center gap-2 rounded-xl border p-2.5 text-xs font-semibold transition-all ${
                    selectedCorrectClass === cls.id
                      ? "border-emerald-600 bg-emerald-50 text-emerald-950 font-bold shadow-sm"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <span className="text-base">{cls.icon}</span>
                  <span>{cls.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Tell us what was wrong (optional)
            </label>
            <input
              type="text"
              value={userComment}
              onChange={(e) => setUserComment(e.target.value)}
              placeholder="e.g. This is a plastic bottle with label, not glass"
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setUserChoice(null)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2 text-xs font-bold text-white shadow hover:bg-slate-800 disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Submitting...
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  Submit Feedback
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {/* Confirmation Banner */}
      {submittedMessage && (
        <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-medium text-emerald-900 animate-in fade-in">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>{submittedMessage}</span>
        </div>
      )}

      {errorMsg && (
        <div className="mt-4 flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
          <CircleAlert className="h-4 w-4 text-rose-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
}
