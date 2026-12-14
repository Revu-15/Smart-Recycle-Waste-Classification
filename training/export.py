from __future__ import annotations

import argparse
from pathlib import Path

from ultralytics import YOLO


def main() -> None:
    parser = argparse.ArgumentParser(description="Export the SmartRecycle nine-class YOLO detector")
    parser.add_argument("--weights", type=Path, default=Path("models/smartrecycle_yolo_9class_50epoch_best.pt"))
    parser.add_argument("--format", default="onnx")
    parser.add_argument("--imgsz", type=int, default=640)
    args = parser.parse_args()

    if not args.weights.is_file():
        raise FileNotFoundError(f"Nine-class detector weights not found: {args.weights}")
    model = YOLO(str(args.weights), task="detect")
    names = [model.names[index] for index in range(len(model.names))]
    if len(names) != 9:
        raise RuntimeError(f"Refusing export because detector must contain nine classes, found {len(names)}")
    print(model.export(format=args.format, imgsz=args.imgsz))


if __name__ == "__main__":
    main()
