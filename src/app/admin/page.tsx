"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import {
  BarChart3,
  Bot,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Cpu,
  Database,
  Edit3,
  Eye,
  Flame,
  HelpCircle,
  History,
  Layers,
  Loader2,
  RefreshCw,
  Scale,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  UploadCloud,
  X,
  XCircle,
} from "lucide-react";
import { Sidebar } from "@/components/dashboard/Sidebar";
import { Topbar } from "@/components/dashboard/Topbar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type {
  FeedbackRecord,
  FeedbackStats,
  ModelVersionRecord,
  OpenAIWasteClass,
  RetrainingStatusResponse,
  ReviewStatus,
} from "@/lib/types";

const EXACT_9_CLASSES: Array<{ id: OpenAIWasteClass; label: string; icon: string }> = [
  { id: "plastic", label: "Plastic", icon: "🧴" },
  { id: "glass", label: "Glass", icon: "🍾" },
  { id: "cardboard", label: "Cardboard", icon: "📦" },
  { id: "paper", label: "Paper", icon: "📄" },
  { id: "metal", label: "Metal", icon: "🥫" },
  { id: "food_waste", label: "Food & Organics", icon: "🍎" },
  { id: "e_waste", label: "E-Waste", icon: "🔌" },
  { id: "textile_waste", label: "Textile", icon: "👕" },
  { id: "others", label: "Others", icon: "🗑️" },
];

export default function AdminReviewPage() {
  const [stats, setStats] = useState<FeedbackStats | null>(null);
  const [feedback, setFeedback] = useState<FeedbackRecord[]>([]);
  const [retrainingStatus, setRetrainingStatus] = useState<RetrainingStatusResponse | null>(null);

  const [filterTab, setFilterTab] = useState<"pending" | "approved" | "rejected" | "hard_examples" | "all">("pending");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  const [classChangeModalId, setClassChangeModalId] = useState<string | null>(null);
  const [selectedChangeClass, setSelectedChangeClass] = useState<string>("Plastic");

  const [isActing, setIsActing] = useState<string | null>(null);
  const [isRetraining, setIsRetraining] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  async function loadData() {
    try {
      const [statsRes, feedbackRes, retrainRes] = await Promise.all([
        fetch("/api/statistics"),
        fetch("/api/feedback"),
        fetch("/api/admin/retraining"),
      ]);

      const [nextStats, nextFeedback, nextRetrain] = await Promise.all([
        statsRes.json().catch(() => null),
        feedbackRes.json().catch(() => []),
        retrainRes.json().catch(() => null),
      ]);

      setStats(nextStats);
      setFeedback(Array.isArray(nextFeedback) ? nextFeedback : []);
      setRetrainingStatus(nextRetrain);
    } catch (e) {
      console.error("Failed to load admin data:", e);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  const filteredFeedback = useMemo(() => {
    if (filterTab === "pending") {
      return feedback.filter((f) => f.reviewStatus === "pending" || !f.reviewStatus);
    }
    if (filterTab === "approved") {
      return feedback.filter((f) => f.reviewStatus === "approved");
    }
    if (filterTab === "rejected") {
      return feedback.filter((f) => f.reviewStatus === "rejected");
    }
    if (filterTab === "hard_examples") {
      return feedback.filter((f) => f.isHardExample);
    }
    return feedback;
  }, [feedback, filterTab]);

  async function handleReviewAction(id: string, action: "approve" | "reject" | "change_class", targetClass?: string) {
    setIsActing(id);
    setActionNotice(null);

    try {
      const res = await fetch("/api/feedback", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          action,
          verifiedClass: targetClass,
          reviewer: "admin",
        }),
      });

      if (!res.ok) {
        throw new Error("Failed to update feedback review status.");
      }

      setActionNotice(
        action === "approve"
          ? "Feedback verified & added to training dataset queue."
          : action === "reject"
          ? "Feedback entry rejected."
          : `Feedback corrected to "${targetClass}" and approved.`
      );

      setClassChangeModalId(null);
      await loadData();
    } catch (error) {
      setActionNotice(error instanceof Error ? error.message : "Action failed.");
    } finally {
      setIsActing(null);
    }
  }

  async function handleStartRetraining() {
    setIsRetraining(true);
    setActionNotice(null);

    try {
      const res = await fetch("/api/admin/retraining", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ epochs: 30 }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Retraining failed to start.");

      setActionNotice(data.message || "Controlled retraining pipeline started.");
      await loadData();
    } catch (e) {
      setActionNotice(e instanceof Error ? e.message : "Retraining error.");
    } finally {
      setIsRetraining(false);
    }
  }

  async function handleDeployCandidate(versionName: string) {
    setIsActing(versionName);
    setActionNotice(null);

    try {
      const res = await fetch("/api/admin/deploy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ versionName }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Deployment failed.");

      setActionNotice(`Model ${versionName} has been approved and deployed to production!`);
      await loadData();
    } catch (e) {
      setActionNotice(e instanceof Error ? e.message : "Deployment error.");
    } finally {
      setIsActing(null);
    }
  }

  function formatDate(ts: string): string {
    try {
      const d = new Date(ts);
      return d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return ts;
    }
  }

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <Sidebar />
      <main className="flex-1 overflow-x-hidden">
        <Topbar />

        <div className="space-y-6 p-4 pt-16 lg:p-8 lg:pt-6 max-w-7xl mx-auto">
          {/* Top Title Banner */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                Continuous Learning & Quality Assurance
              </div>
              <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                User Feedback Review & Model Lifecycle
              </h1>
              <p className="text-xs text-slate-500 sm:text-sm">
                Inspect, verify, and curate user feedback corrections to build controlled training datasets without modifying the live production model.
              </p>
            </div>

            <button
              onClick={loadData}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5 text-slate-500" />
              Refresh
            </button>
          </div>

          {/* Action Notification Banner */}
          {actionNotice && (
            <div className="flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 shadow-sm animate-in fade-in">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>{actionNotice}</span>
              </div>
              <button onClick={() => setActionNotice(null)} className="text-emerald-700 hover:text-emerald-900">
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* KPI Analytics Cards (Section 28) */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="rounded-3xl border-slate-200 shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Feedback Queue
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-1">
                <div className="text-2xl font-extrabold text-slate-900">
                  {stats?.totalFeedbackCount ?? feedback.length}
                </div>
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Pending Review:</span>
                  <span className="font-bold text-amber-600">
                    {stats?.pendingReviewCount ?? feedback.filter((f) => f.reviewStatus === "pending" || !f.reviewStatus).length}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Approved Corrections:</span>
                  <span className="font-bold text-emerald-600">
                    {stats?.approvedCorrectionCount ?? feedback.filter((f) => f.reviewStatus === "approved").length}
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card className="rounded-3xl border-slate-200 shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Hard Examples Identified
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-1">
                <div className="text-2xl font-extrabold text-purple-700 flex items-center gap-2">
                  <Flame className="h-6 w-6 text-purple-600" />
                  {stats?.hardExamplesCount ?? feedback.filter((f) => f.isHardExample).length}
                </div>
                <p className="text-[11px] text-slate-500 leading-tight">
                  High-confidence mistakes & low-confidence corrections flagged for retraining priority.
                </p>
              </CardContent>
            </Card>

            <Card className="rounded-3xl border-slate-200 shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Frequent Confusion Pairs
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5 text-xs">
                {stats?.confusionMatrixPairs && stats.confusionMatrixPairs.length > 0 ? (
                  stats.confusionMatrixPairs.slice(0, 2).map((item) => (
                    <div key={item.pair} className="flex items-center justify-between rounded-lg bg-slate-50 px-2 py-1 font-medium">
                      <span className="text-slate-800">{item.pair}</span>
                      <span className="rounded-full bg-rose-100 px-1.5 text-[10px] font-bold text-rose-700">
                        {item.count}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-slate-400 text-xs">No confusion trends yet.</p>
                )}
              </CardContent>
            </Card>

            <Card className="rounded-3xl border-slate-200 shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Active Production Model
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-1">
                <div className="text-base font-extrabold text-emerald-800 flex items-center gap-1.5">
                  <Cpu className="h-4 w-4 text-emerald-600" />
                  {retrainingStatus?.activeProductionModel?.versionName || "waste-model-v1"}
                </div>
                <p className="text-xs text-slate-500">
                  mAP50: <strong className="text-slate-800">89.5%</strong> • Precision:{" "}
                  <strong className="text-slate-800">88.4%</strong>
                </p>
                <p className="text-[10px] text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded-full inline-block">
                  Live in Production
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Continuous Retraining & Model Versioning Section (Section 24, 25, 32) */}
          <Card className="rounded-3xl border-slate-200 shadow-sm bg-gradient-to-r from-white via-emerald-50/20 to-teal-50/20">
            <CardHeader className="pb-3 border-b border-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Database className="h-5 w-5 text-emerald-600" />
                  <div>
                    <CardTitle className="text-base font-bold text-slate-900">
                      Feedback Retraining & Model Deployment Pipeline
                    </CardTitle>
                    <p className="text-xs text-slate-500">
                      Curated feedback is staged in <code>feedback_dataset/</code> and <code>hard_examples/</code> for isolated retraining.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={handleStartRetraining}
                    disabled={isRetraining || (retrainingStatus?.approvedFeedbackAvailable ?? 0) < 1}
                    className="inline-flex items-center gap-2 rounded-2xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white shadow transition hover:bg-slate-800 disabled:opacity-50"
                  >
                    {isRetraining ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Running Retraining Pipeline...
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4 text-emerald-400" />
                        Prepare & Run Controlled Retraining
                      </>
                    )}
                  </button>
                </div>
              </div>
            </CardHeader>

            <CardContent className="pt-4 space-y-4">
              <div className="grid gap-4 md:grid-cols-3 text-xs">
                <div className="rounded-2xl border border-slate-100 bg-white p-3.5 shadow-sm">
                  <span className="text-slate-400 block mb-1">Approved Feedback Available:</span>
                  <span className="text-lg font-extrabold text-slate-900">
                    {retrainingStatus?.approvedFeedbackAvailable ?? 0} samples
                  </span>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Threshold: {retrainingStatus?.minApprovedThreshold ?? 10} verified corrections
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-100 bg-white p-3.5 shadow-sm">
                  <span className="text-slate-400 block mb-1">Hard Examples in Queue:</span>
                  <span className="text-lg font-extrabold text-purple-700">
                    {retrainingStatus?.hardExamplesAvailable ?? 0} samples
                  </span>
                  <p className="text-[11px] text-slate-500 mt-0.5">Prioritized during candidate training</p>
                </div>

                <div className="rounded-2xl border border-slate-100 bg-white p-3.5 shadow-sm">
                  <span className="text-slate-400 block mb-1">Production Isolation:</span>
                  <span className="text-sm font-bold text-emerald-700 block mt-1">
                    ✓ Production Model Unchanged
                  </span>
                  <p className="text-[11px] text-slate-500 mt-0.5">Requires manual admin approval to deploy</p>
                </div>
              </div>

              {/* Candidate Models vs Production Model Comparison (Section 27, 32) */}
              {retrainingStatus?.candidateModels && retrainingStatus.candidateModels.length > 0 && (
                <div className="mt-4 rounded-2xl border border-purple-200 bg-purple-50/40 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-purple-900 flex items-center gap-1.5">
                      <Sparkles className="h-4 w-4 text-purple-600" /> Candidate Models Ready for Evaluation
                    </span>
                    <span className="text-xs text-purple-700 font-semibold">
                      {retrainingStatus.candidateModels.length} candidate(s)
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {retrainingStatus.candidateModels.map((cand) => (
                      <div
                        key={cand.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-purple-200 bg-white p-3.5 shadow-sm"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900 text-sm">{cand.versionName}</span>
                            <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-800">
                              Candidate
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Trained with <strong>{cand.approvedFeedbackCount}</strong> verified feedback samples •{" "}
                            {formatDate(cand.trainingDate)}
                          </p>
                          <div className="mt-1 flex flex-wrap gap-3 text-xs font-semibold text-slate-700">
                            <span>mAP50: <strong className="text-emerald-700">{(cand.map50 * 100).toFixed(1)}%</strong></span>
                            <span>Precision: <strong className="text-emerald-700">{(cand.precision * 100).toFixed(1)}%</strong></span>
                            <span>Recall: <strong className="text-emerald-700">{(cand.recall * 100).toFixed(1)}%</strong></span>
                            <span>F1-Score: <strong className="text-emerald-700">{(cand.f1Score * 100).toFixed(1)}%</strong></span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleDeployCandidate(cand.versionName)}
                            disabled={isActing === cand.versionName}
                            className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow hover:bg-emerald-700 disabled:opacity-50"
                          >
                            <Check className="h-3.5 w-3.5" /> Approve & Deploy
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* User Feedback Review Table (Section 19, 20) */}
          <Card className="rounded-3xl border-slate-200 shadow-sm">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-emerald-600" />
                <CardTitle className="text-base font-bold text-slate-900">
                  User Feedback Review Queue
                </CardTitle>
              </div>

              {/* Filter Tabs */}
              <div className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs">
                {(
                  [
                    { value: "pending", label: "Pending Reviews" },
                    { value: "approved", label: "Approved Corrections" },
                    { value: "rejected", label: "Rejected" },
                    { value: "hard_examples", label: "Hard Examples" },
                    { value: "all", label: "All Feedback" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.value}
                    onClick={() => setFilterTab(tab.value)}
                    className={`rounded-lg px-3 py-1.5 font-semibold transition-all ${
                      filterTab === tab.value
                        ? "bg-slate-900 text-white shadow-sm"
                        : "text-slate-600 hover:bg-slate-200/60"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </CardHeader>

            <CardContent className="pt-4">
              {filteredFeedback.length === 0 ? (
                <div className="py-12 text-center text-slate-500">
                  <p className="text-3xl">✅</p>
                  <p className="mt-2 text-sm font-semibold text-slate-700">No feedback in this queue</p>
                  <p className="text-xs text-slate-400">All submissions in this category have been processed.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-400 uppercase tracking-wider font-semibold">
                        <th className="pb-3 pr-3">Sample</th>
                        <th className="pb-3 pr-3">AI Prediction</th>
                        <th className="pb-3 pr-3">Confidence</th>
                        <th className="pb-3 pr-3">User Feedback</th>
                        <th className="pb-3 pr-3">User Suggested / Verified Class</th>
                        <th className="pb-3 pr-3">Comment & Reasoning</th>
                        <th className="pb-3 pr-3">Status</th>
                        <th className="pb-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredFeedback.map((entry) => {
                        const isPending = entry.reviewStatus === "pending" || !entry.reviewStatus;
                        const isApproved = entry.reviewStatus === "approved";
                        const isRejected = entry.reviewStatus === "rejected";

                        return (
                          <tr key={entry.id} className="hover:bg-slate-50/80 transition-colors">
                            {/* Image Thumbnail */}
                            <td className="py-3 pr-3">
                              {entry.imageReference || entry.image ? (
                                <button
                                  onClick={() => setPreviewImage(entry.imageReference || entry.image)}
                                  className="group relative h-10 w-10 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 shadow-sm transition hover:scale-105"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={entry.imageReference || entry.image}
                                    alt="Waste sample"
                                    className="h-full w-full object-cover"
                                  />
                                  <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white">
                                    <Eye className="h-3.5 w-3.5" />
                                  </div>
                                </button>
                              ) : (
                                <div className="h-10 w-10 rounded-xl bg-slate-100 border flex items-center justify-center text-slate-400">
                                  <UploadCloud className="h-4 w-4" />
                                </div>
                              )}
                            </td>

                            {/* Prediction */}
                            <td className="py-3 pr-3">
                              <div className="font-bold text-slate-900">
                                {entry.predictedClass || entry.predictedLabel}
                              </div>
                              <span className="text-[10px] text-slate-400">{entry.modelVersion || "waste-model-v1"}</span>
                            </td>

                            {/* Confidence */}
                            <td className="py-3 pr-3">
                              <span
                                className={`font-bold ${
                                  entry.confidence < 60
                                    ? "text-rose-600"
                                    : entry.confidence < 80
                                    ? "text-amber-600"
                                    : "text-emerald-600"
                                }`}
                              >
                                {entry.confidence.toFixed(1)}%
                              </span>
                              {entry.isHardExample && (
                                <span className="ml-1.5 inline-flex items-center gap-0.5 rounded-full bg-purple-100 px-1.5 py-0.5 text-[9px] font-bold text-purple-700">
                                  <Flame className="h-2.5 w-2.5" /> HARD
                                </span>
                              )}
                            </td>

                            {/* User Feedback */}
                            <td className="py-3 pr-3">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                  entry.userFeedback === "correct"
                                    ? "bg-emerald-100 text-emerald-800"
                                    : "bg-rose-100 text-rose-800"
                                }`}
                              >
                                {entry.userFeedback === "correct" ? "👍 Correct" : "👎 Incorrect"}
                              </span>
                            </td>

                            {/* Suggested / Verified Class */}
                            <td className="py-3 pr-3">
                              <div className="font-semibold text-slate-800">
                                {entry.verifiedClass ? (
                                  <span className="text-emerald-700 font-bold">
                                    ✓ {entry.verifiedClass} (Verified)
                                  </span>
                                ) : (
                                  entry.userSelectedClass || entry.correctLabel || "—"
                                )}
                              </div>
                            </td>

                            {/* Comment & Reasoning */}
                            <td className="py-3 pr-3 max-w-[220px]">
                              {entry.userComment ? (
                                <p className="italic text-slate-700 line-clamp-2">
                                  &ldquo;{entry.userComment}&rdquo;
                                </p>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>

                            {/* Status */}
                            <td className="py-3 pr-3">
                              {isPending && (
                                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
                                  Pending Review
                                </span>
                              )}
                              {isApproved && (
                                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                                  Approved for Training
                                </span>
                              )}
                              {isRejected && (
                                <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-[10px] font-bold text-slate-600">
                                  Rejected
                                </span>
                              )}
                            </td>

                            {/* Admin Actions (Section 19, 20) */}
                            <td className="py-3 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                {isPending ? (
                                  <>
                                    <button
                                      onClick={() => handleReviewAction(entry.id, "approve")}
                                      disabled={isActing === entry.id}
                                      title="Approve feedback"
                                      className="rounded-lg bg-emerald-600 p-1.5 text-white hover:bg-emerald-700 transition disabled:opacity-50"
                                    >
                                      <Check className="h-3.5 w-3.5" />
                                    </button>

                                    <button
                                      onClick={() => {
                                        setClassChangeModalId(entry.id);
                                        setSelectedChangeClass(entry.userSelectedClass || entry.correctLabel || "Plastic");
                                      }}
                                      disabled={isActing === entry.id}
                                      title="Change correct class & approve"
                                      className="rounded-lg bg-slate-100 p-1.5 text-slate-700 hover:bg-slate-200 transition"
                                    >
                                      <Edit3 className="h-3.5 w-3.5" />
                                    </button>

                                    <button
                                      onClick={() => handleReviewAction(entry.id, "reject")}
                                      disabled={isActing === entry.id}
                                      title="Reject feedback"
                                      className="rounded-lg bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100 transition"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    onClick={() => {
                                      setClassChangeModalId(entry.id);
                                      setSelectedChangeClass(entry.verifiedClass || entry.userSelectedClass || "Plastic");
                                    }}
                                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                                  >
                                    Re-classify
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </main>

      {/* Class Change & Approval Modal */}
      {classChangeModalId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                <Edit3 className="h-4 w-4 text-emerald-600" />
                Change & Verify Waste Class
              </div>
              <button onClick={() => setClassChangeModalId(null)} className="rounded-full p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                Select the Verified Ground-Truth Class:
              </label>
              <div className="grid grid-cols-2 gap-2">
                {EXACT_9_CLASSES.map((cls) => (
                  <button
                    key={`modal-cls-${cls.id}`}
                    type="button"
                    onClick={() => setSelectedChangeClass(cls.label)}
                    className={`flex items-center gap-2 rounded-xl border p-2.5 text-xs font-semibold transition-all ${
                      selectedChangeClass.toLowerCase().includes(cls.id)
                        ? "border-emerald-600 bg-emerald-50 text-emerald-950 font-bold"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <span>{cls.icon}</span>
                    <span>{cls.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                onClick={() => setClassChangeModalId(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                onClick={() => handleReviewAction(classChangeModalId, "change_class", selectedChangeClass)}
                disabled={Boolean(isActing)}
                className="rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white shadow hover:bg-emerald-700 disabled:opacity-50"
              >
                Approve as {selectedChangeClass}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Image Preview Modal */}
      {previewImage && (
        <div
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm animate-in fade-in"
        >
          <div className="relative max-w-2xl max-h-[85vh] overflow-hidden rounded-3xl bg-slate-950 p-2 shadow-2xl">
            <button
              onClick={() => setPreviewImage(null)}
              className="absolute top-4 right-4 z-10 rounded-full bg-black/60 p-2 text-white hover:bg-black/80"
            >
              <X className="h-5 w-5" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={previewImage} alt="Feedback preview" className="max-h-[80vh] w-auto rounded-2xl object-contain" />
          </div>
        </div>
      )}
    </div>
  );
}
