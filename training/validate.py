import argparse
import json
from pathlib import Path

from ultralytics import YOLO

from train_9class_detection import display_name, load_dataset_config, metric_per_class


def main() -> None:
    parser = argparse.ArgumentParser(description="Validate the SmartRecycle nine-class detector")
    parser.add_argument("--weights", type=Path, default=Path("models/smartrecycle_yolo_9class_50epoch_best.pt"))
    parser.add_argument("--data", type=Path, default=Path("dataset/smartrecycle_9class_detection_50epoch/data.yaml"))
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--batch", type=int, default=8)
    parser.add_argument("--device", default="cpu")
    args = parser.parse_args()
    _, class_names, _ = load_dataset_config(args.data)
    model = YOLO(str(args.weights), task="detect")
    if [model.names[index] for index in range(len(model.names))] != class_names:
        raise RuntimeError("Detector class order mismatch")
    metrics = model.val(data=str(args.data), split="val", imgsz=args.imgsz, batch=args.batch, device=args.device, plots=True)
    box = metrics.box
    print(json.dumps({
        "precision": float(box.mp),
        "recall": float(box.mr),
        "map50": float(box.map50),
        "map50_95": float(box.map),
        "per_class_precision": metric_per_class(box, "p", class_names),
        "per_class_recall": metric_per_class(box, "r", class_names),
        "per_class_map50": metric_per_class(box, "ap50", class_names),
        "per_class_map50_95": metric_per_class(box, "ap", class_names),
        "confusion_matrix_labels": [display_name(name) for name in class_names],
        "confusion_matrix": metrics.confusion_matrix.matrix.tolist() if getattr(metrics, "confusion_matrix", None) is not None else None,
    }, indent=2))


if __name__ == "__main__":
    main()
