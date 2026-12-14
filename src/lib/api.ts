import type {
  FeedbackRecord,
  FeedbackStats,
  FeedbackSubmissionPayload,
  OpenAIClassificationResult,
  PredictionResponse,
  WasteCategory,
} from "@/lib/types";

const jsonHeaders = {
  "Content-Type": "application/json",
};

export async function classifyWaste(file: File, imageDataUrl?: string) {
  const formData = new FormData();
  formData.append("image", file);
  if (imageDataUrl) {
    formData.append("imageDataUrl", imageDataUrl);
  }

  const response = await fetch("/api/predict", {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    const message = await response.json().catch(() => null);
    throw new Error((message as { error?: string } | null)?.error || "Unable to classify image.");
  }

  return response.json() as Promise<PredictionResponse>;
}

export async function classifyWasteWithOpenAI(file: File) {
  const formData = new FormData();
  formData.append("image", file);

  const response = await fetch("/api/openai-classify", {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    const message = await response.json().catch(() => null);
    throw new Error((message as { error?: string } | null)?.error || "OpenAI Vision classification failed.");
  }

  return response.json() as Promise<OpenAIClassificationResult>;
}

export async function getOpenAIStatus() {
  const response = await fetch("/api/openai-classify");
  if (!response.ok) {
    return { is_configured: false, model: "gpt-4o-mini" };
  }
  return response.json() as Promise<{
    is_configured: boolean;
    model: string;
    min_confidence: number;
    fallback_enabled: boolean;
  }>;
}

export async function submitFeedback(payload: FeedbackSubmissionPayload) {
  const response = await fetch("/api/feedback", {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const message = await response.json().catch(() => null);
    throw new Error((message as { error?: string } | null)?.error || "Unable to save feedback.");
  }

  return response.json() as Promise<FeedbackRecord>;
}

export async function getCategories() {
  const response = await fetch("/api/categories");
  if (!response.ok) {
    throw new Error("Unable to load categories.");
  }
  return response.json() as Promise<WasteCategory[]>;
}

export async function getStatistics() {
  const response = await fetch("/api/statistics");
  if (!response.ok) {
    throw new Error("Unable to load statistics.");
  }
  return response.json() as Promise<FeedbackStats>;
}
