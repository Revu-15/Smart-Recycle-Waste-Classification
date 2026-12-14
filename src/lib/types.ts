export type WasteCategory = {
  id: string;
  name: string;
  color: string;
  icon: string;
  description: string;
  recyclingMethod: string;
  materialInfo: string;
};

export type Alternative = {
  label: string;
  confidence: number;
};

export type BoundingBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type PredictionObject = {
  label: string;
  confidence: number;
  boundingBox?: BoundingBox;
  material: string;
  recyclable: boolean;
  contamination: "Low" | "Medium" | "High";
  recommendation: string;
  explanation: string[];
};

export type PredictionDetection = {
  type: string;
  label?: string;
  material: string;
  confidence: number;
  recyclable: boolean;
  contamination: "Low" | "Medium" | "High";
  cleaning: string;
  recommendation: string;
  explanation: string[];
  alternatives: Alternative[];
  boundingBox?: BoundingBox;
};

export type PredictionResponse = {
  id: string;
  prediction: string;
  confidence: number;
  material: string;
  recyclable: boolean;
  contamination: "Low" | "Medium" | "High";
  cleaning: string;
  recommendation: string;
  explanation: string[];
  alternatives: Alternative[];
  status: "completed";
  detections?: PredictionDetection[];
  objects?: PredictionObject[];
};

export type OpenAIWasteClass =
  | "plastic"
  | "glass"
  | "cardboard"
  | "paper"
  | "metal"
  | "food_waste"
  | "e_waste"
  | "textile_waste"
  | "others";

export type OpenAIClassificationResult = {
  class: OpenAIWasteClass;
  display_name: string;
  confidence: number;
  confidence_percentage: number;
  reason: string;
  is_uncertain: boolean;
  material: string;
  recyclable: boolean;
  contamination: "Low" | "Medium" | "High";
  cleaning: string;
  recommendation: string;
  model: string;
  latency_ms: number;
};

export type InferenceMode = "yolo" | "openai" | "comparison";

export type ComparisonResult = {
  yolo: PredictionResponse | null;
  yoloError?: string | null;
  openai: OpenAIClassificationResult | null;
  openaiError?: string | null;
  agreement: boolean;
  groundTruthLabel?: string;
};

export type ReviewStatus = "pending" | "approved" | "rejected" | "used_for_training";
export type TrainingStatus = "not_used" | "queued" | "used_in_v2" | "used_in_v3";

export type FeedbackRecord = {
  id: string;
  image: string;
  imageReference?: string;
  predictedLabel: string;
  predictedClass?: string;
  correctLabel: string;
  userSelectedClass?: string;
  confidence: number;
  predictedConfidence?: number;
  reasoning?: string;
  userComment?: string;
  modelVersion?: string;
  inferenceMode?: string;
  isHardExample?: boolean;
  reviewStatus?: ReviewStatus;
  verifiedClass?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  trainingStatus?: TrainingStatus;
  timestamp: string;
  userFeedback: "correct" | "incorrect";
  status: "stored";
};

export type FeedbackSubmissionPayload = {
  id?: string;
  image: string; // base64 or path
  predictedLabel: string;
  correctLabel?: string;
  confidence: number;
  reasoning?: string;
  userSelectedClass?: string;
  userFeedback: "correct" | "incorrect";
  userComment?: string;
  modelVersion?: string;
  inferenceMode?: InferenceMode;
  correctedLabel?: string;
  feedbackType?: "correct" | "incorrect";
  timestamp?: string;
};

export type FeedbackStats = {
  totalPredictions: number;
  averageConfidence: number;
  recyclableItems: number;
  nonRecyclableItems: number;
  feedbackAccuracy: number;
  mostCommonWaste: string;
  wasteDistribution: Array<{ name: string; value: number }>;
  contaminationLevels: Array<{ name: string; value: number }>;
  feedbackTrends: Array<{ date: string; correct: number; incorrect: number }>;
  predictionAccuracy: number;
  // Continuous Learning Metrics
  totalFeedbackCount?: number;
  pendingReviewCount?: number;
  approvedCorrectionCount?: number;
  rejectedCount?: number;
  hardExamplesCount?: number;
  usedForTrainingCount?: number;
  confusionMatrixPairs?: Array<{ pair: string; count: number }>;
};

export type ModelVersionRecord = {
  id: string;
  versionName: string;
  modelPath: string;
  isProduction: boolean;
  trainingDate: string;
  datasetVersion: string;
  numberOfImages: number;
  approvedFeedbackCount: number;
  epochs: number;
  precision: number;
  recall: number;
  f1Score: number;
  map50: number;
  map50_95?: number;
  evaluationMetrics?: any;
  status: "production" | "candidate" | "rejected" | "archived";
  deployedAt?: string | null;
};

export type RetrainingStatusResponse = {
  minApprovedThreshold: number;
  approvedFeedbackAvailable: number;
  hardExamplesAvailable: number;
  canRetrain: boolean;
  activeProductionModel: ModelVersionRecord;
  candidateModels: ModelVersionRecord[];
  recentRetrainingLogs?: string[];
};

