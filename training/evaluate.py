from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
from typing import Any

from ultralytics import YOLO

from train_9class_classifier import calculate_metrics, predict_split


def evaluate_split(
    model: YOLO,
    dataset: Path,
    split: str,
    imgsz: int,
    batch: int,
    device: str,
) -> dict[str, Any]:
    predictions = predict_split(model, dataset, split, imgsz, batch, device)
    metrics = calculate_metrics(predictions)
    metrics["cross_entropy_loss"] = round(
        sum(-math.log(item["true_class_probability"]) for item in predictions) / len(predictions), 6
    ) if predictions else None
    return metrics


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate the fixed nine-class classifier")
    parser.add_argument("--weights", type=Path, default=Path("models/smartrecycle_9class_5epoch_best.pt"))
    parser.add_argument("--data", type=Path, default=Path("dataset/smartrecycle_9class_5epoch"))
    parser.add_argument("--split", choices=["val", "test", "both"], default="both")
    parser.add_argument("--imgsz", type=int, default=224)
    parser.add_argument("--batch", type=int, default=32)
    parser.add_argument("--device", default="cpu")
    args = parser.parse_args()

    if not args.weights.is_file():
        raise FileNotFoundError(f"Nine-class classifier weights not found: {args.weights}")
    if not args.data.is_dir():
        raise FileNotFoundError(f"Prepared nine-class dataset not found: {args.data}")

    model = YOLO(str(args.weights))
    splits = ("val", "test") if args.split == "both" else (args.split,)
    output = {split: evaluate_split(model, args.data, split, args.imgsz, args.batch, args.device) for split in splits}
    print(json.dumps(output, indent=2))


if __name__ == "__main__":
    main()
