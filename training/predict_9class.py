from __future__ import annotations

import argparse
import json
from pathlib import Path

from ultralytics import YOLO


CLASS_ORDER = [
    "Plastic",
    "Glass",
    "Paper",
    "Cardboard",
    "Food_Organic",
    "Textile",
    "Metal",
    "E_Waste",
    "Others",
]
DISPLAY_NAMES = {
    "Plastic": "Plastic",
    "Glass": "Glass",
    "Paper": "Paper",
    "Cardboard": "Cardboard",
    "Food_Organic": "Food & Organic Waste",
    "Textile": "Textile",
    "Metal": "Metal",
    "E_Waste": "E-Waste",
    "Others": "Others",
}
TRAINING_FOLDERS = [f"{index:02d}_{name}" for index, name in enumerate(CLASS_ORDER)]


def main() -> None:
    parser = argparse.ArgumentParser(description="Classify an image with the SmartRecycle 9-class model")
    parser.add_argument("--weights", type=Path, default=Path("models/smartrecycle_9class_5epoch_best.pt"))
    parser.add_argument("--source", "--image", dest="source", type=Path, required=True)
    parser.add_argument("--imgsz", type=int, default=224)
    parser.add_argument("--device", default="cpu")
    args = parser.parse_args()

    if not args.weights.is_file():
        raise FileNotFoundError(f"Trained nine-class classifier not found: {args.weights}")
    if not args.source.is_file():
        raise FileNotFoundError(f"Input image not found: {args.source}")

    model = YOLO(str(args.weights), task="classify")
    result = model.predict(source=str(args.source), imgsz=args.imgsz, device=args.device, verbose=False)[0]
    names = result.names
    ordered_names = [names[index] if isinstance(names, dict) else names[index] for index in range(len(CLASS_ORDER))]
    if ordered_names != TRAINING_FOLDERS:
        raise RuntimeError(
            "Classifier class order mismatch; refusing to translate a model index using another mapping. "
            f"Expected {TRAINING_FOLDERS}, got {ordered_names}"
        )
    if result.probs is None:
        raise RuntimeError("Classifier returned no class probabilities")

    probabilities = result.probs.data.detach().cpu().tolist()
    ranked_ids = sorted(range(len(probabilities)), key=probabilities.__getitem__, reverse=True)[:5]
    class_id = int(result.probs.top1)
    class_name = CLASS_ORDER[class_id]
    print(json.dumps({
        "class_id": class_id,
        "class_name": class_name,
        "display_name": DISPLAY_NAMES[class_name],
        "confidence": float(probabilities[class_id]),
        "alternatives": [
            {
                "class_id": index,
                "class_name": CLASS_ORDER[index],
                "display_name": DISPLAY_NAMES[CLASS_ORDER[index]],
                "confidence": float(probabilities[index]),
            }
            for index in ranked_ids
        ],
    }))


if __name__ == "__main__":
    main()
