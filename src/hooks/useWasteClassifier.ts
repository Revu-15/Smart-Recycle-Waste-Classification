import { useCallback, useEffect, useMemo, useState } from "react";
import { classifyWaste, classifyWasteWithOpenAI, getOpenAIStatus, submitFeedback } from "@/lib/api";
import { saveLocalPredictionFromOpenAI, saveLocalPredictionFromYolo } from "@/lib/history-store";
import type { ComparisonResult, InferenceMode, OpenAIClassificationResult, PredictionResponse } from "@/lib/types";

const FORMAT_JPEG_QUALITY = 0.72;

function compressImageFile(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      const img = new window.Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const maxDimension = 1600;
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));

        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);

        const context = canvas.getContext("2d");
        if (!context) {
          reject(new Error("Unable to initialize image processing canvas."));
          return;
        }

        context.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", FORMAT_JPEG_QUALITY));
      };
      img.onerror = () => reject(new Error("Unable to read image file."));
      img.src = String(reader.result);
    };

    reader.onerror = () => reject(new Error("Unable to read the selected file."));
    reader.readAsDataURL(file);
  });
}

function checkClassAgreement(yoloPrediction: string | null | undefined, openaiClass: string | null | undefined): boolean {
  if (!yoloPrediction || !openaiClass) return false;
  const cleanYolo = yoloPrediction.toLowerCase().replace(/[^a-z0-9]/g, "");
  const cleanOpenAI = openaiClass.toLowerCase().replace(/[^a-z0-9]/g, "");

  // Map organic/food matching
  if (
    (cleanYolo.includes("food") || cleanYolo.includes("organic")) &&
    (cleanOpenAI.includes("food") || cleanOpenAI.includes("organic"))
  ) {
    return true;
  }

  // Map e-waste matching
  if (
    (cleanYolo.includes("ewaste") || cleanYolo.includes("electronic")) &&
    (cleanOpenAI.includes("ewaste") || cleanOpenAI.includes("electronic"))
  ) {
    return true;
  }

  // Map textile matching
  if (cleanYolo.includes("textile") && cleanOpenAI.includes("textile")) {
    return true;
  }

  return cleanYolo.includes(cleanOpenAI) || cleanOpenAI.includes(cleanYolo);
}

export function useWasteClassifier() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [inferenceMode, setInferenceMode] = useState<InferenceMode>("yolo");
  const [groundTruthLabel, setGroundTruthLabel] = useState<string>("");

  const [prediction, setPrediction] = useState<PredictionResponse | null>(null);
  const [openAIResult, setOpenAIResult] = useState<OpenAIClassificationResult | null>(null);
  const [comparisonResult, setComparisonResult] = useState<ComparisonResult | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);

  const [openAIStatus, setOpenAIStatus] = useState<{
    is_configured: boolean;
    model: string;
  }>({
    is_configured: false,
    model: "gpt-4o-mini",
  });

  // Load server OpenAI status
  useEffect(() => {
    getOpenAIStatus()
      .then((status) => {
        setOpenAIStatus({
          is_configured: Boolean(status.is_configured),
          model: status.model || "gpt-4o-mini",
        });
      })
      .catch(() => undefined);
  }, []);

  const imageInfo = useMemo(() => {
    if (!file) return "No file selected";
    return `${file.name} • ${(file.size / 1024 / 1024).toFixed(2)} MB`;
  }, [file]);

  const setSelectedFile = useCallback((nextFile: File | null) => {
    setFile(nextFile);
    setError(null);
    setPrediction(null);
    setOpenAIResult(null);
    setComparisonResult(null);
    setFeedbackSubmitted(false);

    if (!nextFile) {
      setPreview(null);
      return;
    }

    const nextPreview = URL.createObjectURL(nextFile);
    setPreview((currentPreview) => {
      if (currentPreview) URL.revokeObjectURL(currentPreview);
      return nextPreview;
    });
  }, []);

  const analyzeImage = useCallback(
    async (overrideMode?: InferenceMode): Promise<boolean> => {
      if (!file) {
        setError("Choose an image first.");
        return false;
      }

      const activeMode = overrideMode ?? inferenceMode;
      setIsAnalyzing(true);
      setError(null);
      setFeedbackSubmitted(false);

      try {
        if (activeMode === "yolo") {
          const compressedPreview = await compressImageFile(file);
          const result = await classifyWaste(file, compressedPreview);
          saveLocalPredictionFromYolo(result, file.name);
          setPrediction(result);
          setOpenAIResult(null);
          setComparisonResult(null);
          return true;
        }

        if (activeMode === "openai") {
          const result = await classifyWasteWithOpenAI(file);
          saveLocalPredictionFromOpenAI(result, file.name);
          setOpenAIResult(result);
          setPrediction(null);
          setComparisonResult(null);
          return true;
        }

        if (activeMode === "comparison") {
          const compressedPreview = await compressImageFile(file);
          const [yoloSettled, openAISettled] = await Promise.allSettled([
            classifyWaste(file, compressedPreview),
            classifyWasteWithOpenAI(file),
          ]);

          const yoloData = yoloSettled.status === "fulfilled" ? yoloSettled.value : null;
          const yoloErrMsg = yoloSettled.status === "rejected" ? yoloSettled.reason?.message || "YOLO detection failed" : null;

          const openAIData = openAISettled.status === "fulfilled" ? openAISettled.value : null;
          const openAIErrMsg = openAISettled.status === "rejected" ? openAISettled.reason?.message || "OpenAI Vision failed" : null;

          if (!yoloData && !openAIData) {
            throw new Error(`Both models failed: YOLO (${yoloErrMsg}), OpenAI (${openAIErrMsg})`);
          }

          if (yoloData) saveLocalPredictionFromYolo(yoloData, file.name);
          else if (openAIData) saveLocalPredictionFromOpenAI(openAIData, file.name);

          const agreement = checkClassAgreement(yoloData?.prediction, openAIData?.display_name);

          const comparison: ComparisonResult = {
            yolo: yoloData,
            yoloError: yoloErrMsg,
            openai: openAIData,
            openaiError: openAIErrMsg,
            agreement,
            groundTruthLabel: groundTruthLabel.trim() || undefined,
          };

          setPrediction(yoloData);
          setOpenAIResult(openAIData);
          setComparisonResult(comparison);
          return true;
        }

        return false;
      } catch (caughtError) {
        setError(caughtError instanceof Error ? caughtError.message : "Classification failed.");
        return false;
      } finally {
        setIsAnalyzing(false);
      }
    },
    [file, inferenceMode, groundTruthLabel]
  );

  const submitUserFeedback = useCallback(
    async (payload: {
      userFeedback: "correct" | "incorrect";
      correctLabel: string;
      userComment?: string;
    }) => {
      const activeLabel = prediction?.prediction || openAIResult?.display_name;
      const activeConfidence = prediction?.confidence || openAIResult?.confidence_percentage || 0;
      const reasoning = openAIResult?.reason || prediction?.explanation?.join("; ") || undefined;

      if (!activeLabel || !file) {
        setError("Image upload failed.");
        return;
      }

      try {
        let imageData = preview ?? file.name;
        if (file && (!preview || preview.startsWith("blob:"))) {
          imageData = await compressImageFile(file);
        }

        await submitFeedback({
          image: imageData,
          predictedLabel: activeLabel,
          correctLabel: payload.correctLabel,
          confidence: activeConfidence,
          userFeedback: payload.userFeedback,
          userComment: payload.userComment,
          reasoning,
          modelVersion: "waste-model-v1",
          inferenceMode,
          timestamp: new Date().toISOString(),
        });
        setFeedbackSubmitted(true);
      } catch (caughtError) {
        setError(caughtError instanceof Error ? caughtError.message : "Unable to save feedback.");
      }
    },
    [file, prediction, openAIResult, preview, inferenceMode]
  );

  return {
    file,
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
    feedbackSubmitted,
    imageInfo,
    setSelectedFile,
    analyzeImage,
    submitUserFeedback,
  };
}
