import type { FeedbackStats, OpenAIClassificationResult, PredictionResponse } from "@/lib/types";

const HISTORY_STORAGE_KEY = "smartrecycle-prediction-history";
const MAX_STORED_RECORDS = 200;

export interface StoredPredictionRecord {
  id: string;
  image: string;
  predictedLabel: string;
  confidence: number;
  material: string;
  recyclable: boolean;
  contamination: "Low" | "Medium" | "High";
  cleaning: string;
  recommendation: string;
  explanation: string[];
  alternatives: Array<{ label: string; confidence: number }>;
  createdAt: string;
  timestamp: string;
}

export function readLocalPredictions(): StoredPredictionRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalPredictions(records: StoredPredictionRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      HISTORY_STORAGE_KEY,
      JSON.stringify(records.slice(0, MAX_STORED_RECORDS))
    );
  } catch {
    // If localStorage is full, drop image thumbnails from older records and retry
    try {
      const compact = records.slice(0, MAX_STORED_RECORDS).map((r) => ({
        ...r,
        image: r.image.startsWith("data:") ? "uploaded-image" : r.image,
      }));
      window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // Ignore storage quota errors
    }
  }
}

/** Persist a YOLO or OpenAI prediction locally so history/analytics survive Vercel cold starts. */
export function saveLocalPredictionFromYolo(prediction: PredictionResponse, imageName: string): void {
  const now = new Date().toISOString();
  const entry: StoredPredictionRecord = {
    id: prediction.id || crypto.randomUUID(),
    image: imageName || "waste-image",
    predictedLabel: prediction.prediction,
    confidence: Number(prediction.confidence ?? 0),
    material: prediction.material || prediction.prediction,
    recyclable: Boolean(prediction.recyclable),
    contamination: prediction.contamination || "Medium",
    cleaning: prediction.cleaning || "",
    recommendation: prediction.recommendation || "",
    explanation: Array.isArray(prediction.explanation) ? prediction.explanation : [],
    alternatives: Array.isArray(prediction.alternatives) ? prediction.alternatives : [],
    createdAt: now,
    timestamp: now,
  };
  prependLocalPrediction(entry);
}

export function saveLocalPredictionFromOpenAI(
  result: OpenAIClassificationResult & { id?: string },
  imageName: string
): void {
  const now = new Date().toISOString();
  const entry: StoredPredictionRecord = {
    id: result.id || crypto.randomUUID(),
    image: imageName || "openai-vision-upload",
    predictedLabel: result.display_name,
    confidence: Number(result.confidence_percentage ?? 0),
    material: result.material || result.display_name,
    recyclable: Boolean(result.recyclable),
    contamination: result.contamination || "Medium",
    cleaning: result.cleaning || "",
    recommendation: result.recommendation || "",
    explanation: result.reason ? [result.reason] : [],
    alternatives: [],
    createdAt: now,
    timestamp: now,
  };
  prependLocalPrediction(entry);
}

function prependLocalPrediction(entry: StoredPredictionRecord): void {
  const existing = readLocalPredictions().filter((item) => item.id !== entry.id);
  writeLocalPredictions([entry, ...existing]);
}

function mergeRecords(
  serverRecords: StoredPredictionRecord[],
  localRecords: StoredPredictionRecord[]
): StoredPredictionRecord[] {
  const byId = new Map<string, StoredPredictionRecord>();
  for (const rec of serverRecords) {
    if (rec?.id) byId.set(rec.id, rec);
  }
  for (const rec of localRecords) {
    if (rec?.id && !byId.has(rec.id)) {
      byId.set(rec.id, rec);
    }
  }
  return [...byId.values()].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export async function loadMergedHistory(options?: {
  limit?: number;
  filter?: string;
  sort?: string;
  search?: string;
}): Promise<StoredPredictionRecord[]> {
  let serverRecords: StoredPredictionRecord[] = [];
  try {
    const res = await fetch("/api/history");
    const json = await res.json();
    if (Array.isArray(json)) serverRecords = json;
  } catch {
    serverRecords = [];
  }

  let records = mergeRecords(serverRecords, readLocalPredictions());

  if (options?.search) {
    const needle = options.search.toLowerCase();
    records = records.filter((r) => r.predictedLabel.toLowerCase().includes(needle));
  }
  if (options?.filter === "recyclable") {
    records = records.filter((r) => r.recyclable);
  } else if (options?.filter === "non-recyclable") {
    records = records.filter((r) => !r.recyclable);
  } else if (options?.filter === "low-confidence") {
    records = records.filter((r) => r.confidence < 70);
  }

  if (options?.sort === "oldest") {
    records = [...records].reverse();
  } else if (options?.sort === "highest-confidence") {
    records = [...records].sort((a, b) => b.confidence - a.confidence);
  } else if (options?.sort === "lowest-confidence") {
    records = [...records].sort((a, b) => a.confidence - b.confidence);
  }

  if (options?.limit) {
    records = records.slice(0, options.limit);
  }
  return records;
}

export async function loadMergedStatistics(): Promise<FeedbackStats> {
  const [statsResult, mergedHistory] = await Promise.all([
    fetch("/api/statistics")
      .then((r) => r.json())
      .catch(() => null),
    loadMergedHistory(),
  ]);

  const base: FeedbackStats = statsResult && typeof statsResult === "object"
    ? statsResult
    : {
        totalPredictions: 0,
        averageConfidence: 0,
        recyclableItems: 0,
        nonRecyclableItems: 0,
        feedbackAccuracy: 76,
        mostCommonWaste: "Plastic",
        wasteDistribution: [],
        contaminationLevels: [],
        feedbackTrends: [],
        predictionAccuracy: 76,
      };

  const totalPredictions = mergedHistory.length;
  if (totalPredictions === 0) {
    return {
      ...base,
      totalPredictions: base.totalPredictions || 0,
      averageConfidence: base.averageConfidence || 0,
      recyclableItems: base.recyclableItems || 0,
      nonRecyclableItems: base.nonRecyclableItems || 0,
      wasteDistribution: Array.isArray(base.wasteDistribution) ? base.wasteDistribution : [],
    };
  }

  const averageConfidence = Number(
    (
      mergedHistory.reduce((sum, item) => sum + Number(item.confidence || 0), 0) /
      totalPredictions
    ).toFixed(1)
  );
  const recyclableItems = mergedHistory.filter((item) => item.recyclable).length;
  const nonRecyclableItems = totalPredictions - recyclableItems;

  const distribution = mergedHistory.reduce<Record<string, number>>((acc, item) => {
    const label = item.predictedLabel || "Others";
    acc[label] = (acc[label] ?? 0) + 1;
    return acc;
  }, {});
  const wasteDistribution = Object.entries(distribution)
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);

  return {
    ...base,
    totalPredictions,
    averageConfidence,
    recyclableItems,
    nonRecyclableItems,
    mostCommonWaste: wasteDistribution[0]?.name ?? base.mostCommonWaste ?? "Plastic",
    wasteDistribution,
    contaminationLevels: [
      { name: "Low", value: mergedHistory.filter((item) => item.contamination === "Low").length },
      { name: "Medium", value: mergedHistory.filter((item) => item.contamination === "Medium").length },
      { name: "High", value: mergedHistory.filter((item) => item.contamination === "High").length },
    ],
  };
}
