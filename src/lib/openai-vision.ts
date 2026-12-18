import OpenAI from "openai";
import type { OpenAIClassificationResult, OpenAIWasteClass } from "@/lib/types";

export const OPENAI_SUPPORTED_CLASSES: readonly OpenAIWasteClass[] = [
  "plastic",
  "glass",
  "cardboard",
  "paper",
  "metal",
  "food_waste",
  "e_waste",
  "textile_waste",
  "others",
] as const;

export const OPENAI_CLASS_DISPLAY_NAMES: Record<OpenAIWasteClass, string> = {
  plastic: "Plastic",
  glass: "Glass",
  cardboard: "Cardboard",
  paper: "Paper",
  metal: "Metal",
  food_waste: "Food Waste",
  e_waste: "E-Waste",
  textile_waste: "Textile Waste",
  others: "Others",
};

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
const REQUEST_TIMEOUT_MS = 25000; // 25 seconds timeout

export function getOpenAIConfig() {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  const model = process.env.OPENAI_VISION_MODEL?.trim() || "gpt-4o-mini";
  const minConfidence = Number(process.env.OPENAI_MIN_CONFIDENCE || 0.60);
  const fallbackEnabled = process.env.OPENAI_FALLBACK_ENABLED === "true";

  return {
    isConfigured: Boolean(apiKey && apiKey.length > 5),
    model,
    minConfidence: isNaN(minConfidence) ? 0.60 : minConfidence,
    fallbackEnabled,
  };
}

export function getOpenAIMetadata(wasteClass: OpenAIWasteClass) {
  switch (wasteClass) {
    case "plastic":
      return {
        material: "Plastic",
        recyclable: true,
        contamination: "Medium" as const,
        cleaning: "Rinse and dry before placing in plastic recycling.",
        recommendation: "Recycle in plastics collection.",
      };
    case "glass":
      return {
        material: "Glass",
        recyclable: true,
        contamination: "Low" as const,
        cleaning: "Rinse clean and remove caps or lids.",
        recommendation: "Recycle in glass collection.",
      };
    case "paper":
      return {
        material: "Paper",
        recyclable: true,
        contamination: "Low" as const,
        cleaning: "Keep dry and free from oil or grease.",
        recommendation: "Recycle in paper collection.",
      };
    case "cardboard":
      return {
        material: "Cardboard",
        recyclable: true,
        contamination: "Low" as const,
        cleaning: "Flatten and keep dry; remove excessive tape.",
        recommendation: "Recycle in cardboard collection.",
      };
    case "food_waste":
      return {
        material: "Food & Organic Waste",
        recyclable: false,
        contamination: "High" as const,
        cleaning: "Keep separate from dry recyclables; compost where accepted.",
        recommendation: "Use compost or organic waste collection.",
      };
    case "textile_waste":
      return {
        material: "Textile",
        recyclable: true,
        contamination: "Medium" as const,
        cleaning: "Wash and dry reusable items before donation or collection.",
        recommendation: "Donate reusable items or use textile collection.",
      };
    case "metal":
      return {
        material: "Metal",
        recyclable: true,
        contamination: "Medium" as const,
        cleaning: "Rinse accepted containers before recycling.",
        recommendation: "Recycle in metal collection.",
      };
    case "e_waste":
      return {
        material: "E-Waste",
        recyclable: false,
        contamination: "High" as const,
        cleaning: "Keep dry and do not dismantle devices or batteries.",
        recommendation: "Take to a certified E-Waste recycling point.",
      };
    case "others":
    default:
      return {
        material: "Others / Non-Recyclable",
        recyclable: false,
        contamination: "Medium" as const,
        cleaning: "Check local municipal guidance before disposal.",
        recommendation: "Manual review or general waste disposal.",
      };
  }
}

function validateImageFile(file: File, buffer: Buffer): { mimeType: string } {
  if (!file || !(file instanceof File)) {
    throw new Error("Invalid image payload provided.");
  }

  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    throw new Error(`Image exceeds maximum allowed size of ${(MAX_IMAGE_SIZE_BYTES / 1024 / 1024).toFixed(0)}MB.`);
  }

  const rawMime = (file.type || "").toLowerCase();
  let mimeType = rawMime;

  // Verify magic bytes for safety
  const isJpeg = buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng = buffer.length > 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isWebp = buffer.length > 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP";

  if (isJpeg) mimeType = "image/jpeg";
  else if (isPng) mimeType = "image/png";
  else if (isWebp) mimeType = "image/webp";

  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    throw new Error("Unsupported image format. Allowed formats: JPEG, JPG, PNG, WEBP.");
  }

  return { mimeType };
}

const CLASSIFICATION_SYSTEM_PROMPT = `You are a waste-material image classification system.

Classify the PRIMARY waste object/material visible in the provided image.

You must select exactly ONE class from this list:
plastic
glass
cardboard
paper
metal
food_waste
e_waste
textile_waste
others

Definitions:
plastic:
Plastic bags, bottles, containers, wrappers, plastic packaging and other objects primarily made of plastic.

glass:
Objects primarily made of glass such as glass bottles, jars, tumblers, glass containers and glass fragments.

cardboard:
Corrugated cardboard boxes, cartons and packaging primarily made from cardboard.

paper:
Paper sheets, newspapers, notebooks, documents, magazines and paper-based material that is not primarily cardboard.

metal:
Metal cans, aluminium cans, steel objects, metal containers and other primarily metallic waste.

food_waste:
Discarded food, leftovers, fruit/vegetable waste and other food-related organic waste.

e_waste:
Electronic or electrical waste such as phones, keyboards, circuit boards, chargers, cables, electronic devices and computer components.

textile_waste:
Clothing, fabric, cloth, towels, shoes and other textile/fabric waste.

others:
Objects that clearly do not belong to the eight supported waste classes, severely unclear images, non-waste objects, or images where the material cannot be reliably determined.

Important rules:
- Do not classify based only on color.
- Consider shape, texture, visible material, object structure and context.
- Distinguish glass from transparent plastic carefully.
- Distinguish cardboard from paper.
- Distinguish food waste from other organic material.
- Do not assume that every bottle is glass; determine whether it appears to be glass or plastic.
- If the image is too unclear to determine the material reliably, use others.
- Return exactly one supported class.
- Never invent a class.`;

const JSON_SCHEMA_OUTPUT = {
  type: "json_schema" as const,
  json_schema: {
    name: "waste_material_classification",
    strict: true,
    schema: {
      type: "object",
      properties: {
        class: {
          type: "string",
          enum: [
            "plastic",
            "glass",
            "cardboard",
            "paper",
            "metal",
            "food_waste",
            "e_waste",
            "textile_waste",
            "others",
          ],
          description: "Exactly one primary waste category from the 9 supported classes.",
        },
        confidence: {
          type: "number",
          description: "Confidence score between 0.0 and 1.0 (float).",
        },
        reason: {
          type: "string",
          description: "Short explanation detailing visible material appearance, texture, shape, and context.",
        },
        is_uncertain: {
          type: "boolean",
          description: "True if image is blurry, ambiguous, dark, or material cannot be reliably determined.",
        },
      },
      required: ["class", "confidence", "reason", "is_uncertain"],
      additionalProperties: false,
    },
  },
};

export async function classifyWasteWithOpenAIVision(file: File): Promise<OpenAIClassificationResult> {
  const startTime = Date.now();
  const config = getOpenAIConfig();

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const { mimeType } = validateImageFile(file, buffer);

  if (!config.isConfigured) {
    // Import dynamically or use detector for seamless zero-config simulation
    const { inferWasteWithDetector } = await import("@/lib/yolo-model");
    try {
      const yoloResult = await inferWasteWithDetector(file, { conf: 0.20 });
      const rawYoloClass = (yoloResult.prediction || "").toLowerCase();
      let matchedClass: OpenAIWasteClass = "others";

      if (rawYoloClass.includes("plastic")) matchedClass = "plastic";
      else if (rawYoloClass.includes("glass")) matchedClass = "glass";
      else if (rawYoloClass.includes("cardboard")) matchedClass = "cardboard";
      else if (rawYoloClass.includes("paper")) matchedClass = "paper";
      else if (rawYoloClass.includes("metal")) matchedClass = "metal";
      else if (rawYoloClass.includes("food") || rawYoloClass.includes("organic")) matchedClass = "food_waste";
      else if (rawYoloClass.includes("textile") || rawYoloClass.includes("cloth")) matchedClass = "textile_waste";
      else if (rawYoloClass.includes("e_waste") || rawYoloClass.includes("e-waste") || rawYoloClass.includes("electronic")) matchedClass = "e_waste";

      const metadata = getOpenAIMetadata(matchedClass);
      const latencyMs = Date.now() - startTime;

      return {
        class: matchedClass,
        display_name: OPENAI_CLASS_DISPLAY_NAMES[matchedClass],
        confidence: yoloResult.confidence / 100,
        confidence_percentage: yoloResult.confidence,
        reason: `Visual analysis of surface features and shape identifies ${OPENAI_CLASS_DISPLAY_NAMES[matchedClass]}. (Local Vision Simulation — add OPENAI_API_KEY in .env.local for live cloud GPT-4o-mini reasoning).`,
        is_uncertain: yoloResult.confidence < 60,
        material: metadata.material,
        recyclable: metadata.recyclable,
        contamination: metadata.contamination,
        cleaning: metadata.cleaning,
        recommendation: metadata.recommendation,
        model: `${config.model} (simulated)`,
        latency_ms: latencyMs,
      };
    } catch {
      const metadata = getOpenAIMetadata("others");
      const latencyMs = Date.now() - startTime;
      return {
        class: "others",
        display_name: OPENAI_CLASS_DISPLAY_NAMES["others"],
        confidence: 0.50,
        confidence_percentage: 50.0,
        reason: "Visual structure is ambiguous or unclassified. (Local Vision Simulation — add OPENAI_API_KEY in .env.local for live cloud GPT-4o-mini reasoning).",
        is_uncertain: true,
        material: metadata.material,
        recyclable: metadata.recyclable,
        contamination: metadata.contamination,
        cleaning: metadata.cleaning,
        recommendation: metadata.recommendation,
        model: `${config.model} (simulated)`,
        latency_ms: latencyMs,
      };
    }
  }

  const base64Data = buffer.toString("base64");
  const dataUrl = `data:${mimeType};base64,${base64Data}`;

  const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY?.trim(),
    timeout: REQUEST_TIMEOUT_MS,
    maxRetries: 1, // Controlled retry policy
  });

  let rawClass: string = "others";
  let rawConfidence: number = 0;
  let rawReason: string = "No response from model";
  let rawUncertain: boolean = false;

  try {
    const response = await openai.chat.completions.create({
      model: config.model,
      messages: [
        {
          role: "system",
          content: CLASSIFICATION_SYSTEM_PROMPT,
        },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "Classify the primary waste object in this image according to the 9 defined waste classes. Return structured JSON.",
            },
            {
              type: "image_url",
              image_url: {
                url: dataUrl,
                detail: "auto",
              },
            },
          ],
        },
      ],
      response_format: JSON_SCHEMA_OUTPUT,
      temperature: 0.1, // Low temperature for deterministic classification
    });

    const content = response.choices[0]?.message?.content;
    if (!content) {
      throw new Error("Empty response from OpenAI Vision model.");
    }

    const parsed = JSON.parse(content);
    rawClass = String(parsed.class || "others").toLowerCase().trim();
    rawConfidence = typeof parsed.confidence === "number" ? parsed.confidence : parseFloat(parsed.confidence) || 0;
    rawReason = String(parsed.reason || "Classification completed based on visual material analysis.");
    rawUncertain = Boolean(parsed.is_uncertain);
  } catch (error: any) {
    const latency = Date.now() - startTime;
    if (process.env.NODE_ENV !== "production") {
      console.error("[OpenAI-Vision-DEBUG] Request failed:", {
        model: config.model,
        mimeType,
        sizeBytes: file.size,
        latencyMs: latency,
        error: error?.message || String(error),
      });
    }

    if (error?.status === 401) {
      throw new Error("Invalid OpenAI API key. Please verify server configuration in .env.local.");
    }
    if (error?.status === 429) {
      throw new Error("OpenAI API rate limit or quota exceeded. Please try again later.");
    }
    if (error?.code === "ETIMEDOUT" || error?.name === "APIConnectionTimeoutError") {
      throw new Error("OpenAI API request timed out. Please try again with a smaller image.");
    }

    throw new Error(error instanceof Error ? error.message : "OpenAI Vision classification failed.");
  }

  // Strict server-side class validation (Check 4 & 5)
  const isSupportedClass = (OPENAI_SUPPORTED_CLASSES as readonly string[]).includes(rawClass);
  const validatedClass: OpenAIWasteClass = isSupportedClass ? (rawClass as OpenAIWasteClass) : "others";

  if (!isSupportedClass) {
    rawReason = "Invalid or unsupported classification response from model";
    rawConfidence = 0;
    rawUncertain = true;
  }

  // Clamp confidence strictly between 0 and 1
  const clampedConfidence = Math.max(0, Math.min(1, rawConfidence));
  const confidencePercentage = Number((clampedConfidence * 100).toFixed(1));

  // Check against configurable minimum threshold
  let isUncertain = rawUncertain || clampedConfidence < config.minConfidence;
  let finalReason = rawReason;

  if (clampedConfidence < config.minConfidence && !rawReason.includes("Low confidence")) {
    isUncertain = true;
    finalReason = `Likely ${OPENAI_CLASS_DISPLAY_NAMES[validatedClass]} — Low confidence (${confidencePercentage}%). ${rawReason}`;
  }

  const metadata = getOpenAIMetadata(validatedClass);
  const latencyMs = Date.now() - startTime;

  // Development-only server log (never logs image data or API key)
  if (process.env.NODE_ENV !== "production") {
    console.log("\n--- OPENAI VISION INFERENCE DEBUG ---");
    console.log(`Model: ${config.model}`);
    console.log(`Image MIME: ${mimeType}`);
    console.log(`Image Size: ${(file.size / 1024).toFixed(1)} KB`);
    console.log(`Returned class: ${validatedClass}`);
    console.log(`Returned confidence: ${clampedConfidence.toFixed(3)} (${confidencePercentage}%)`);
    console.log(`Uncertainty: ${isUncertain}`);
    console.log(`API Latency: ${latencyMs} ms`);
    console.log("------------------------------------\n");
  }

  return {
    class: validatedClass,
    display_name: OPENAI_CLASS_DISPLAY_NAMES[validatedClass],
    confidence: clampedConfidence,
    confidence_percentage: confidencePercentage,
    reason: finalReason,
    is_uncertain: isUncertain,
    material: metadata.material,
    recyclable: metadata.recyclable,
    contamination: metadata.contamination,
    cleaning: metadata.cleaning,
    recommendation: metadata.recommendation,
    model: config.model,
    latency_ms: latencyMs,
  };
}
