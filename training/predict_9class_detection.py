from __future__ import annotations

import argparse
import json
import sys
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


def main() -> None:
    parser = argparse.ArgumentParser(description="Detect waste objects with the SmartRecycle nine-class YOLO model")
    parser.add_argument("--weights", type=Path, default=Path("models/smartrecycle_yolo_9class_50epoch_best.pt"))
    parser.add_argument("--source", "--image", dest="source", type=Path, required=True)
    parser.add_argument("--imgsz", type=int, default=960)
    parser.add_argument("--conf", type=float, default=0.40)
    parser.add_argument("--iou", type=float, default=0.50)
    parser.add_argument("--device", default="cpu")
    parser.add_argument(
        "--augment",
        action="store_true",
        help="Use Ultralytics test-time augmentation for more robust small-object detection",
    )
    parser.add_argument("--save", type=Path)
    parser.add_argument("--raw", action="store_true", help="Include raw unthresholded YOLO outputs for diagnostics")
    parser.add_argument("--debug", action="store_true", help="Print debug logs to stderr")
    args = parser.parse_args()

    if not args.weights.is_file():
        raise FileNotFoundError(f"Nine-class detector weights not found: {args.weights}")
    if not args.source.exists():
        raise FileNotFoundError(f"Prediction source not found: {args.source}")

    model = YOLO(str(args.weights), task="detect")
    names = model.names
    num_classes = len(names)
    model_type = type(model.model).__name__ if hasattr(model, "model") else "DetectionModel"

    # Log model information to stderr
    sys.stderr.write(f"[YOLO-INIT] exact model path: {args.weights.resolve()}\n")
    sys.stderr.write(f"[YOLO-INIT] model filename: {args.weights.name}\n")
    sys.stderr.write(f"[YOLO-INIT] model type: {model_type} (task: {getattr(model, 'task', 'detect')})\n")
    sys.stderr.write(f"[YOLO-INIT] model class names: {names}\n")
    sys.stderr.write(f"[YOLO-INIT] number of classes: {num_classes}\n")
    sys.stderr.write(f"[YOLO-INIT] confidence threshold: {args.conf}, iou threshold: {args.iou}\n")

    # Predict using native Ultralytics YOLO inference
    results = model.predict(
        source=str(args.source),
        imgsz=args.imgsz,
        conf=args.conf,
        iou=args.iou,
        device=args.device,
        augment=args.augment,
        max_det=100,
        verbose=False,
    )

    output = []
    for result in results:
        detections = []
        raw_boxes = []

        if result.boxes is not None and len(result.boxes) > 0:
            for box in result.boxes:
                class_id = int(box.cls.item())
                class_name = names.get(class_id, f"class_{class_id}") if isinstance(names, dict) else names[class_id]
                display_name = DISPLAY_NAMES.get(class_name, class_name)
                conf = float(box.conf.item())
                xyxy = [round(float(v), 2) for v in box.xyxy[0].tolist()]

                detection = {
                    "class_id": class_id,
                    "class_name": class_name,
                    "display_name": display_name,
                    "confidence": conf,
                    "xyxy": xyxy,
                }
                detections.append(detection)

                if args.raw:
                    raw_boxes.append({
                        "class_id": class_id,
                        "class_name": class_name,
                        "confidence_raw": conf,
                        "xyxy_raw": [float(v) for v in box.xyxy[0].tolist()],
                        "xywh_raw": [float(v) for v in box.xywh[0].tolist()] if hasattr(box, "xywh") else None,
                    })

        # Structured debug log for each inference as required
        sys.stderr.write(f"\n--- YOLO INFERENCE DEBUG ---\n")
        sys.stderr.write(f"Model: {args.weights}\n")
        sys.stderr.write(f"Image: {args.source}\n")
        if detections:
            primary = detections[0]
            sys.stderr.write(f"Detected class ID: {primary['class_id']}\n")
            sys.stderr.write(f"Detected class: {primary['class_name']}\n")
            sys.stderr.write(f"Confidence: {primary['confidence']:.3f}\n")
            box_str = ",".join(str(v) for v in primary["xyxy"])
            sys.stderr.write(f"Bounding box: {box_str}\n")
            sys.stderr.write(f"Number of detections: {len(detections)}\n")
        else:
            sys.stderr.write("Detected class ID: None\n")
            sys.stderr.write("Detected class: None\n")
            sys.stderr.write("Confidence: 0.000\n")
            sys.stderr.write("Bounding box: None\n")
            sys.stderr.write("Number of detections: 0\n")
        sys.stderr.write("----------------------------\n")

        image_result = {
            "image": str(result.path),
            "orig_shape": [int(result.orig_shape[0]), int(result.orig_shape[1])] if hasattr(result, "orig_shape") else None,
            "detections": detections,
            "model_info": {
                "path": str(args.weights.resolve()),
                "filename": args.weights.name,
                "type": model_type,
                "names": names if isinstance(names, dict) else {i: n for i, n in enumerate(names)},
                "num_classes": num_classes,
                "conf_threshold": args.conf,
                "iou_threshold": args.iou,
                "imgsz": args.imgsz,
                "augment": args.augment,
            },
        }

        if args.raw:
            image_result["raw_predictions"] = {
                "boxes": raw_boxes,
                "speed": result.speed if hasattr(result, "speed") else None,
            }

        output.append(image_result)

        if args.save:
            args.save.mkdir(parents=True, exist_ok=True)
            result.save(filename=str(args.save / Path(result.path).name))

    print(json.dumps(output, indent=2))


if __name__ == "__main__":
    main()
