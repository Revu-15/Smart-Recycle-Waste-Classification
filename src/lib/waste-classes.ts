export const WASTE_CLASS_ORDER = [
  "Plastic",
  "Glass",
  "Paper",
  "Cardboard",
  "Food_Organic",
  "Textile",
  "Metal",
  "E_Waste",
  "Others",
] as const;

export type WasteClass = (typeof WASTE_CLASS_ORDER)[number];

export const WASTE_CLASS_DISPLAY_NAMES: Record<WasteClass, string> = {
  Plastic: "Plastic",
  Glass: "Glass",
  Paper: "Paper",
  Cardboard: "Cardboard",
  Food_Organic: "Food & Organic Waste",
  Textile: "Textile",
  Metal: "Metal",
  E_Waste: "E-Waste",
  Others: "Others",
};

export function normalizeWasteDisplayName(rawName: string | null | undefined): string {
  if (!rawName) return WASTE_CLASS_DISPLAY_NAMES.Others;

  // Direct exact match first
  for (const [key, displayName] of Object.entries(WASTE_CLASS_DISPLAY_NAMES)) {
    if (rawName === key || rawName === displayName) {
      return displayName;
    }
  }

  const normalized = rawName.toLowerCase().trim().replace(/[^a-z0-9]/g, "");
  if (normalized === "plastic" || normalized.includes("plastic")) return WASTE_CLASS_DISPLAY_NAMES.Plastic;
  if (normalized === "glass" || normalized.includes("glass")) return WASTE_CLASS_DISPLAY_NAMES.Glass;
  if (normalized === "cardboard" || normalized.includes("cardboard") || normalized.includes("carton")) return WASTE_CLASS_DISPLAY_NAMES.Cardboard;
  if (normalized === "paper" || normalized.includes("paper")) return WASTE_CLASS_DISPLAY_NAMES.Paper;
  if (normalized.includes("food") || normalized.includes("organic")) return WASTE_CLASS_DISPLAY_NAMES.Food_Organic;
  if (normalized.includes("textile") || normalized.includes("fabric") || normalized.includes("cloth")) return WASTE_CLASS_DISPLAY_NAMES.Textile;
  if (normalized.includes("metal") || normalized.includes("aluminium") || normalized.includes("aluminum") || normalized.includes("steel") || normalized.includes("tin")) return WASTE_CLASS_DISPLAY_NAMES.Metal;
  if (normalized.includes("ewaste") || normalized.includes("electronic") || normalized.includes("battery") || normalized.includes("device")) return WASTE_CLASS_DISPLAY_NAMES.E_Waste;
  return WASTE_CLASS_DISPLAY_NAMES.Others;
}