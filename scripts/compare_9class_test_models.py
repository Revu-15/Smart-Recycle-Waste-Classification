from __future__ import annotations

import argparse
import csv
import gc
import hashlib
import json
import math
import shutil
import tempfile
from collections import Counter
from pathlib import Path
from typing import Any

import numpy as np
import yaml
from PIL import Image
from ultralytics import YOLO


ROOT = Path(__file__).resolve().parents[1]
CANONICAL_CLASSES = [
    "plastic",
    "glass",
    "cardboard",
    "paper",
    "metal",
    "food_waste",
    "e_waste",
    "textile_waste",
    "others",
]
BASELINE_CLASSES = [
    "plastic",
    "glass",
    "paper",
    "cardboard",
    "food_waste",
    "textile_waste",
    "metal",
    "e_waste",
    "others",
]
BASELINE_DISPLAY_NAMES = [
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
LEGACY_TO_CANONICAL = {0: 0, 1: 1, 2: 3, 3: 2, 4: 5, 5: 7, 6: 4, 7: 6, 8: 8}
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp", ".tif", ".tiff"}
PREDICTION_CONFIDENCE = 0.25
MATCH_IOU = 0.5
EVAL_IOU = 0.7
IMAGE_SIZE = 640
BATCH_SIZE = 8
PREDICTION_BATCH_SIZE = 1


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def normalize_class(name: str) -> str:
    normalized = "_".join(name.strip().lower().replace("-", " ").split())
    aliases = {
        "food": "food_waste",
        "food_organic": "food_waste",
        "organic": "food_waste",
        "textile": "textile_waste",
        "ewaste": "e_waste",
    }
    return aliases.get(normalized, normalized)


def model_names(model: YOLO) -> list[str]:
    names = model.names
    values = [str(names[index]) for index in range(len(names))]
    normalized = [normalize_class(name) for name in values]
    if len(normalized) != len(CANONICAL_CLASSES) or set(normalized) != set(CANONICAL_CLASSES):
        raise ValueError(f"Model class names do not match the 9-class waste taxonomy: {values}")
    return normalized


def list_images(directory: Path) -> list[Path]:
    return sorted(
        path for path in directory.rglob("*")
        if path.is_file() and path.suffix.lower() in IMAGE_EXTENSIONS
    )


def label_path_for(image: Path, image_root: Path, label_root: Path) -> Path:
    return label_root / image.relative_to(image_root).with_suffix(".txt")


def read_labels(path: Path, model_class_names: list[str]) -> list[dict[str, Any]]:
    result = []
    lines = path.read_text(encoding="utf-8").splitlines()
    for line_number, raw in enumerate(lines, 1):
        fields = raw.split()
        if len(fields) != 5:
            raise ValueError(f"Malformed YOLO annotation at {path}:{line_number}")
        class_value = float(fields[0])
        values = [float(value) for value in fields[1:]]
        if (
            not class_value.is_integer()
            or int(class_value) < 0
            or int(class_value) >= len(model_class_names)
            or not all(math.isfinite(value) and 0 <= value <= 1 for value in values)
            or values[2] <= 0
            or values[3] <= 0
        ):
            raise ValueError(f"Invalid YOLO annotation at {path}:{line_number}: {raw}")
        x_center, y_center, width, height = values
        if x_center - width / 2 < -1e-3 or x_center + width / 2 > 1.001:
            raise ValueError(f"YOLO x bounds exceed image at {path}:{line_number}")
        if y_center - height / 2 < -1e-3 or y_center + height / 2 > 1.001:
            raise ValueError(f"YOLO y bounds exceed image at {path}:{line_number}")
        result.append({
            "class_id": int(class_value),
            "class": model_class_names[int(class_value)],
            "xywhn": values,
            "raw": raw,
        })
    return result


def test_snapshot(images: list[Path], labels: list[Path]) -> dict[str, str]:
    files = images + labels
    return {str(path.resolve()): sha256(path) for path in files}


def assert_identical_tree(first_root: Path, second_root: Path) -> None:
    first = {path.relative_to(first_root).as_posix(): sha256(path) for path in first_root.rglob("*") if path.is_file() and path.suffix.lower() in IMAGE_EXTENSIONS}
    second = {path.relative_to(second_root).as_posix(): sha256(path) for path in second_root.rglob("*") if path.is_file() and path.suffix.lower() in IMAGE_EXTENSIONS}
    if first != second:
        raise RuntimeError(f"Image trees are not byte-identical: {first_root} vs {second_root}")


def check_canonical_conversion(
    original_labels: list[Path],
    original_image_root: Path,
    cleaned_label_root: Path,
) -> None:
    for original_label in original_labels:
        relative = original_label.relative_to(original_image_root.parent / "labels")
        canonical_label = cleaned_label_root / relative
        if not canonical_label.is_file():
            raise FileNotFoundError(canonical_label)
        old_rows = read_labels(original_label, BASELINE_CLASSES)
        canonical_rows = read_labels(canonical_label, CANONICAL_CLASSES)
        if len(old_rows) != len(canonical_rows):
            raise RuntimeError(f"Annotation count changed in canonicalized test label {canonical_label}")
        for old, new in zip(old_rows, canonical_rows):
            if LEGACY_TO_CANONICAL[old["class_id"]] != new["class_id"] or old["xywhn"] != new["xywhn"]:
                raise RuntimeError(
                    f"Canonical test labels do not preserve source annotations: {original_label} vs {canonical_label}"
                )


def hardlink_or_copy(source: Path, destination: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    try:
        destination.hardlink_to(source)
    except OSError:
        shutil.copy2(source, destination)


def create_eval_dataset(
    root: Path,
    image_paths: list[Path],
    source_image_root: Path,
    source_label_root: Path,
    names: list[str],
    remap_to_canonical: bool,
) -> Path:
    image_root = root / "test" / "images"
    label_root = root / "test" / "labels"
    image_root.mkdir(parents=True)
    label_root.mkdir(parents=True)

    for image in image_paths:
        relative = image.relative_to(source_image_root)
        hardlink_or_copy(image, image_root / relative)
        src_label = label_path_for(image, source_image_root, source_label_root)
        raw_lines = src_label.read_text(encoding="utf-8").splitlines()
        converted_lines = []
        for line_number, raw in enumerate(raw_lines, 1):
            fields = raw.split()
            if len(fields) != 5:
                raise ValueError(f"Malformed YOLO annotation at {src_label}:{line_number}")
            class_id = int(float(fields[0]))
            if remap_to_canonical:
                if class_id not in LEGACY_TO_CANONICAL:
                    raise ValueError(f"Unexpected baseline label ID {class_id} in {src_label}:{line_number}")
                fields[0] = str(LEGACY_TO_CANONICAL[class_id])
            converted_lines.append(" ".join(fields))
        (label_root / relative.with_suffix(".txt")).write_text(
            "\n".join(converted_lines) + ("\n" if converted_lines else ""),
            encoding="utf-8",
        )

    config = {
        "path": str(root.resolve()),
        "train": "test/images",
        "val": "test/images",
        "test": "test/images",
        "task": "detect",
        "nc": len(names),
        "names": {index: name for index, name in enumerate(names)},
    }
    data_yaml = root / "data.yaml"
    data_yaml.write_text(yaml.safe_dump(config, sort_keys=False), encoding="utf-8")
    return data_yaml


def metric_class_values(box_metrics: Any, model_names_normalized: list[str]) -> dict[str, dict[str, float]]:
    class_ids = getattr(box_metrics, "ap_class_index", [])
    class_ids = class_ids.tolist() if hasattr(class_ids, "tolist") else list(class_ids)
    values: dict[str, dict[str, float]] = {}
    for attribute, output_name in (
        ("p", "precision"),
        ("r", "recall"),
        ("ap50", "map50"),
        ("ap", "map50_95"),
    ):
        raw_values = getattr(box_metrics, attribute, [])
        raw_values = raw_values.tolist() if hasattr(raw_values, "tolist") else list(raw_values)
        for index, class_id in enumerate(class_ids):
            if index < len(raw_values):
                class_name = model_names_normalized[int(class_id)]
                values.setdefault(class_name, {})[output_name] = float(raw_values[index])
    for class_name in CANONICAL_CLASSES:
        values.setdefault(class_name, {})
        for metric in ("precision", "recall", "map50", "map50_95"):
            values[class_name].setdefault(metric, 0.0)
    return values


def evaluate_checkpoint(
    checkpoint: Path,
    expected_names: list[str],
    data_yaml: Path,
    image_paths: list[Path],
) -> tuple[dict[str, Any], dict[str, list[dict[str, Any]]]]:
    model = YOLO(str(checkpoint), task="detect")
    actual_names = model_names(model)
    if actual_names != expected_names:
        raise RuntimeError(f"Unexpected internal class order for {checkpoint}: {model.names}")
    print(f"Evaluating {checkpoint.name} on the shared test set...", flush=True)
    metrics = model.val(
        data=str(data_yaml),
        split="test",
        imgsz=IMAGE_SIZE,
        batch=BATCH_SIZE,
        device="cpu",
        workers=0,
        conf=0.001,
        iou=EVAL_IOU,
        plots=False,
        verbose=True,
    )
    summary = {
        "aggregate": {
            "precision": float(metrics.box.mp),
            "recall": float(metrics.box.mr),
            "map50": float(metrics.box.map50),
            "map50_95": float(metrics.box.map),
        },
        "per_class": metric_class_values(metrics.box, actual_names),
    }
    del metrics
    model.validator = None
    gc.collect()
    predictions = prediction_map(model, image_paths, actual_names)
    del model
    gc.collect()
    return summary, predictions


def xywhn_to_xyxy(box: list[float], width: int, height: int) -> tuple[float, float, float, float]:
    x, y, w, h = box
    return (
        (x - w / 2) * width,
        (y - h / 2) * height,
        (x + w / 2) * width,
        (y + h / 2) * height,
    )


def box_iou(first: tuple[float, float, float, float], second: tuple[float, float, float, float]) -> float:
    x1 = max(first[0], second[0])
    y1 = max(first[1], second[1])
    x2 = min(first[2], second[2])
    y2 = min(first[3], second[3])
    intersection = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    area_a = max(0.0, first[2] - first[0]) * max(0.0, first[3] - first[1])
    area_b = max(0.0, second[2] - second[0]) * max(0.0, second[3] - second[1])
    union = area_a + area_b - intersection
    return intersection / union if union else 0.0


def class_aware_matches(
    ground_truth: list[dict[str, Any]],
    predictions: list[dict[str, Any]],
    class_name: str,
) -> tuple[set[int], set[int]]:
    candidates = sorted(
        (
            box_iou(ground_truth[gt_i]["xyxy"], predictions[pred_i]["xyxy"]),
            gt_i,
            pred_i,
        )
        for gt_i, gt in enumerate(ground_truth)
        for pred_i, pred in enumerate(predictions)
        if gt["class"] == class_name
        and pred["class"] == class_name
        and box_iou(gt["xyxy"], pred["xyxy"]) >= MATCH_IOU
    )
    matched_gt: set[int] = set()
    matched_pred: set[int] = set()
    for _, gt_i, pred_i in reversed(candidates):
        if gt_i not in matched_gt and pred_i not in matched_pred:
            matched_gt.add(gt_i)
            matched_pred.add(pred_i)
    return matched_gt, matched_pred


def class_aware_counts(
    ground_truth: list[dict[str, Any]],
    predictions: list[dict[str, Any]],
) -> dict[str, dict[str, int]]:
    counts = {}
    for class_name in CANONICAL_CLASSES:
        gt_indexes = {i for i, item in enumerate(ground_truth) if item["class"] == class_name}
        pred_count = sum(item["class"] == class_name for item in predictions)
        matched_gt, _ = class_aware_matches(ground_truth, predictions, class_name)
        true_positive = len(matched_gt)
        counts[class_name] = {
            "ground_truth": len(gt_indexes),
            "true_positive": true_positive,
            "false_positive": pred_count - true_positive,
            "false_negative": len(gt_indexes) - true_positive,
        }
    return counts


def image_confusion(
    ground_truth: list[dict[str, Any]],
    predictions: list[dict[str, Any]],
) -> tuple[np.ndarray, list[tuple[int, int, float]], set[int], set[int]]:
    background = len(CANONICAL_CLASSES)
    matrix = np.zeros((background + 1, background + 1), dtype=np.int64)
    candidates = sorted(
        (
            box_iou(gt["xyxy"], pred["xyxy"]),
            gt_index,
            pred_index,
        )
        for gt_index, gt in enumerate(ground_truth)
        for pred_index, pred in enumerate(predictions)
        if box_iou(gt["xyxy"], pred["xyxy"]) >= MATCH_IOU
    )
    matched_gt: set[int] = set()
    matched_pred: set[int] = set()
    matches = []
    for overlap, gt_index, pred_index in reversed(candidates):
        if gt_index in matched_gt or pred_index in matched_pred:
            continue
        gt_id = CANONICAL_CLASSES.index(ground_truth[gt_index]["class"])
        pred_id = CANONICAL_CLASSES.index(predictions[pred_index]["class"])
        matrix[pred_id, gt_id] += 1
        matched_gt.add(gt_index)
        matched_pred.add(pred_index)
        matches.append((gt_index, pred_index, overlap))
    for gt_index, gt in enumerate(ground_truth):
        if gt_index not in matched_gt:
            matrix[background, CANONICAL_CLASSES.index(gt["class"])] += 1
    for pred_index, pred in enumerate(predictions):
        if pred_index not in matched_pred:
            matrix[CANONICAL_CLASSES.index(pred["class"]), background] += 1
    return matrix, matches, matched_gt, matched_pred


def prediction_map(
    model: YOLO,
    image_paths: list[Path],
    names_normalized: list[str],
) -> dict[str, list[dict[str, Any]]]:
    output: dict[str, list[dict[str, Any]]] = {}
    print(f"Predicting test objects at conf={PREDICTION_CONFIDENCE:.2f} for {len(image_paths)} images...", flush=True)
    results = model.predict(
        source=[str(path) for path in image_paths],
        imgsz=IMAGE_SIZE,
        batch=PREDICTION_BATCH_SIZE,
        conf=PREDICTION_CONFIDENCE,
        iou=EVAL_IOU,
        device="cpu",
        workers=0,
        verbose=False,
        stream=True,
    )
    for index, result in enumerate(results):
        if index >= len(image_paths):
            raise RuntimeError("Ultralytics yielded more predictions than the requested test images")
        image_key = str(image_paths[index].resolve())
        detections = []
        if result.boxes is not None:
            for box in result.boxes:
                class_id = int(box.cls.item())
                detections.append({
                    "class": names_normalized[class_id],
                    "confidence": float(box.conf.item()),
                    "xyxy": tuple(float(value) for value in box.xyxy[0].tolist()),
                })
        output[image_key] = detections
    if len(output) != len(image_paths):
        raise RuntimeError(f"Expected predictions for {len(image_paths)} test images; got {len(output)}")
    return output


def assign_near_predictions(
    ground_truth: list[dict[str, Any]],
    predictions: list[dict[str, Any]],
) -> tuple[dict[int, int], set[int]]:
    class_matches = sorted(
        (
            box_iou(gt["xyxy"], pred["xyxy"]),
            gt_index,
            pred_index,
        )
        for gt_index, gt in enumerate(ground_truth)
        for pred_index, pred in enumerate(predictions)
        if gt["class"] == pred["class"]
        and box_iou(gt["xyxy"], pred["xyxy"]) >= MATCH_IOU
    )
    assigned_gt: dict[int, int] = {}
    assigned_pred: set[int] = set()
    for _, gt_index, pred_index in reversed(class_matches):
        if gt_index not in assigned_gt and pred_index not in assigned_pred:
            assigned_gt[gt_index] = pred_index
            assigned_pred.add(pred_index)

    candidates = sorted(
        (
            box_iou(gt["xyxy"], pred["xyxy"]),
            gt_index,
            pred_index,
        )
        for gt_index, gt in enumerate(ground_truth)
        for pred_index, pred in enumerate(predictions)
        if box_iou(gt["xyxy"], pred["xyxy"]) >= 0.1
    )
    for _, gt_index, pred_index in reversed(candidates):
        if gt_index not in assigned_gt and pred_index not in assigned_pred:
            assigned_gt[gt_index] = pred_index
            assigned_pred.add(pred_index)
    return assigned_gt, assigned_pred


def make_prediction_rows(
    image_paths: list[Path],
    image_root: Path,
    original_label_root: Path,
    baseline_names: list[str],
    baseline_predictions: dict[str, list[dict[str, Any]]],
    new_predictions: dict[str, list[dict[str, Any]]],
) -> tuple[
    list[dict[str, Any]],
    dict[str, dict[str, int]],
    np.ndarray,
    np.ndarray,
    Counter[str],
    Counter[str],
]:
    rows = []
    baseline_matrix = np.zeros((10, 10), dtype=np.int64)
    new_matrix = np.zeros((10, 10), dtype=np.int64)
    plastic_failures = {"baseline": Counter(), "new": Counter()}
    plastic_counts = {"baseline": Counter(), "new": Counter()}

    for image_path in image_paths:
        with Image.open(image_path) as image:
            width, height = image.size
        raw_gt = read_labels(label_path_for(image_path, image_root, original_label_root), baseline_names)
        ground_truth = [
            {
                "class": item["class"],
                "xyxy": xywhn_to_xyxy(item["xywhn"], width, height),
            }
            for item in raw_gt
        ]
        image_key = str(image_path.resolve())
        base_preds = baseline_predictions[image_key]
        new_preds = new_predictions[image_key]
        for model_key, predictions, matrix in (
            ("baseline", base_preds, baseline_matrix),
            ("new", new_preds, new_matrix),
        ):
            counts = class_aware_counts(ground_truth, predictions)
            image_matrix, _, _, _ = image_confusion(ground_truth, predictions)
            matrix += image_matrix
            plastic_gt_indexes = [i for i, gt in enumerate(ground_truth) if gt["class"] == "plastic"]
            plastic_counts[model_key]["ground_truth"] += len(plastic_gt_indexes)
            plastic_counts[model_key]["true_positive"] += counts["plastic"]["true_positive"]
            plastic_counts[model_key]["false_positive"] += counts["plastic"]["false_positive"]
            plastic_counts[model_key]["false_negative"] += counts["plastic"]["false_negative"]
            plastic_true_positives, _ = class_aware_matches(
                ground_truth,
                predictions,
                "plastic",
            )
            for gt_index in plastic_gt_indexes:
                if gt_index in plastic_true_positives:
                    continue
                conflicting_predictions = [
                    (box_iou(ground_truth[gt_index]["xyxy"], pred["xyxy"]), pred["class"])
                    for pred in predictions
                    if pred["class"] != "plastic"
                    and box_iou(ground_truth[gt_index]["xyxy"], pred["xyxy"]) >= MATCH_IOU
                ]
                if conflicting_predictions:
                    _, predicted_class = max(conflicting_predictions)
                    plastic_failures[model_key][f"confused with {predicted_class}"] += 1
                else:
                    plastic_failures[model_key]["missed/background"] += 1

        baseline_assigned, baseline_used = assign_near_predictions(ground_truth, base_preds)
        new_assigned, new_used = assign_near_predictions(ground_truth, new_preds)
        for gt_index, gt in enumerate(ground_truth):
            base_index = baseline_assigned.get(gt_index)
            new_index = new_assigned.get(gt_index)
            base_pred = base_preds[base_index] if base_index is not None else None
            new_pred = new_preds[new_index] if new_index is not None else None
            base_iou = (
                box_iou(gt["xyxy"], base_pred["xyxy"]) if base_pred is not None else 0.0
            )
            new_iou = (
                box_iou(gt["xyxy"], new_pred["xyxy"]) if new_pred is not None else 0.0
            )
            rows.append({
                "image": image_path.relative_to(image_root).as_posix(),
                "ground_truth_class": gt["class"],
                "baseline_prediction": base_pred["class"] if base_pred else "",
                "baseline_confidence": f"{base_pred['confidence']:.6f}" if base_pred else "",
                "new_prediction": new_pred["class"] if new_pred else "",
                "new_confidence": f"{new_pred['confidence']:.6f}" if new_pred else "",
                "baseline_correct": (
                    str(base_pred["class"] == gt["class"] and base_iou >= MATCH_IOU).lower()
                    if base_pred else "false"
                ),
                "new_correct": (
                    str(new_pred["class"] == gt["class"] and new_iou >= MATCH_IOU).lower()
                    if new_pred else "false"
                ),
            })
        for pred_index, prediction in enumerate(base_preds):
            if pred_index not in baseline_used:
                rows.append({
                    "image": image_path.relative_to(image_root).as_posix(),
                    "ground_truth_class": "",
                    "baseline_prediction": prediction["class"],
                    "baseline_confidence": f"{prediction['confidence']:.6f}",
                    "new_prediction": "",
                    "new_confidence": "",
                    "baseline_correct": "false",
                    "new_correct": "",
                })
        for pred_index, prediction in enumerate(new_preds):
            if pred_index not in new_used:
                rows.append({
                    "image": image_path.relative_to(image_root).as_posix(),
                    "ground_truth_class": "",
                    "baseline_prediction": "",
                    "baseline_confidence": "",
                    "new_prediction": prediction["class"],
                    "new_confidence": f"{prediction['confidence']:.6f}",
                    "baseline_correct": "",
                    "new_correct": "false",
                })

    return (
        rows,
        {model: dict(counts) for model, counts in plastic_counts.items()},
        baseline_matrix,
        new_matrix,
        plastic_failures["baseline"],
        plastic_failures["new"],
    )


def save_confusion_matrix(matrix: np.ndarray, output: Path, normalized: bool) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    display = matrix.astype(np.float64)
    if normalized:
        column_totals = display.sum(axis=0, keepdims=True)
        display = np.divide(display, column_totals, out=np.zeros_like(display), where=column_totals != 0)
    labels = CANONICAL_CLASSES + ["background"]
    figure_size = (13, 11)
    fig, ax = plt.subplots(figsize=figure_size, layout="constrained")
    image = ax.imshow(display, interpolation="nearest", cmap="Blues", aspect="auto")
    fig.colorbar(image, ax=ax, shrink=0.82)
    ax.set(
        xticks=np.arange(len(labels)),
        yticks=np.arange(len(labels)),
        xticklabels=labels,
        yticklabels=labels,
        xlabel="Actual class",
        ylabel="Predicted class",
        title=(
            f"Normalized test confusion matrix (IoU >= {MATCH_IOU:.2f}, conf >= {PREDICTION_CONFIDENCE:.2f})"
            if normalized
            else f"Test confusion matrix (IoU >= {MATCH_IOU:.2f}, conf >= {PREDICTION_CONFIDENCE:.2f})"
        ),
    )
    plt.setp(ax.get_xticklabels(), rotation=45, ha="right", rotation_mode="anchor")
    fmt = ".2f" if normalized else "d"
    midpoint = display.max() / 2 if display.size else 0
    for row in range(display.shape[0]):
        for col in range(display.shape[1]):
            value = display[row, col]
            ax.text(
                col,
                row,
                format(value, fmt) if normalized else format(int(value), fmt),
                ha="center",
                va="center",
                color="white" if value > midpoint else "black",
                fontsize=7,
            )
    fig.savefig(output, dpi=160)
    plt.close(fig)


def write_csv(path: Path, fields: list[str], rows: list[dict[str, Any]]) -> None:
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description="Compare baseline and canonical YOLO models on one immutable test set.")
    parser.add_argument(
        "--baseline",
        type=Path,
        default=Path("models/smartrecycle_yolo_9class_50epoch_best.pt"),
    )
    parser.add_argument(
        "--new-model",
        type=Path,
        default=Path("models_versions/waste_yolo11_9class_automated_v1/best.pt"),
    )
    parser.add_argument(
        "--test-root",
        type=Path,
        default=Path("dataset/smartrecycle_9class_detection_50epoch/test"),
    )
    parser.add_argument(
        "--cleaned-test-root",
        type=Path,
        default=Path("dataset_versions/cleaned_v2_30epoch/test"),
    )
    parser.add_argument("--output-dir", type=Path, default=Path("diagnostic"))
    args = parser.parse_args()

    baseline_path = args.baseline.resolve()
    new_model_path = args.new_model.resolve()
    test_root = args.test_root.resolve()
    image_root = test_root / "images"
    label_root = test_root / "labels"
    cleaned_test_root = args.cleaned_test_root.resolve()
    output_dir = args.output_dir.resolve()
    output_dir.mkdir(parents=True, exist_ok=True)

    if not baseline_path.is_file() or not new_model_path.is_file():
        raise FileNotFoundError(f"Both model checkpoints are required: {baseline_path}; {new_model_path}")
    if not image_root.is_dir() or not label_root.is_dir():
        raise FileNotFoundError(f"Original test images/labels not found under {test_root}")

    baseline_hash = sha256(baseline_path)
    new_model_hash = sha256(new_model_path)
    verified_model_path = ROOT / "diagnostic" / "production_model_verification.json"
    if verified_model_path.is_file():
        verified = json.loads(verified_model_path.read_text(encoding="utf-8"))
        expected_hash = verified.get("website_model_stats", {}).get("sha256")
        expected_path = Path(verified.get("current_website_model", "")).resolve()
        if expected_path == baseline_path and expected_hash and expected_hash.lower() != baseline_hash.lower():
            raise RuntimeError(
                f"Baseline checkpoint SHA-256 differs from the verified production artifact: "
                f"{baseline_hash} != {expected_hash}"
            )

    image_paths = list_images(image_root)
    label_paths = sorted(label_root.rglob("*.txt"))
    image_keys = {path.relative_to(image_root).with_suffix("").as_posix() for path in image_paths}
    label_keys = {path.relative_to(label_root).with_suffix("").as_posix() for path in label_paths}
    if image_keys != label_keys:
        raise RuntimeError(
            f"Original test pairing mismatch: missing_labels={len(image_keys - label_keys)}, "
            f"orphan_labels={len(label_keys - image_keys)}"
        )
    if len(image_paths) != 912:
        raise RuntimeError(f"Expected the original untouched 912-image test set, found {len(image_paths)}")
    assert_identical_tree(image_root, cleaned_test_root / "images")
    check_canonical_conversion(label_paths, image_root, cleaned_test_root / "labels")

    original_snapshot = test_snapshot(image_paths, label_paths)
    print(json.dumps({
        "baseline_path": str(baseline_path),
        "baseline_sha256": baseline_hash,
        "new_model_path": str(new_model_path),
        "new_model_sha256": new_model_hash,
        "untouched_test_root": str(test_root),
        "test_images": len(image_paths),
        "test_label_files": len(label_paths),
        "image_tree_matches_cleaned_copy": True,
        "canonical_label_conversion_verified": True,
    }, indent=2), flush=True)

    with tempfile.TemporaryDirectory(prefix="smartrecycle_test_compare_") as temp_name:
        temp_root = Path(temp_name)
        base_yaml = create_eval_dataset(
            temp_root / "baseline",
            image_paths,
            image_root,
            label_root,
            BASELINE_DISPLAY_NAMES,
            remap_to_canonical=False,
        )
        new_yaml = create_eval_dataset(
            temp_root / "new",
            image_paths,
            image_root,
            label_root,
            CANONICAL_CLASSES,
            remap_to_canonical=True,
        )

        print("Generating matched predictions and operating-point confusion matrices...", flush=True)
        baseline_summary, baseline_predictions = evaluate_checkpoint(
            baseline_path,
            [normalize_class(name) for name in BASELINE_CLASSES],
            base_yaml,
            image_paths,
        )
        new_summary, new_predictions = evaluate_checkpoint(
            new_model_path,
            CANONICAL_CLASSES,
            new_yaml,
            image_paths,
        )
        (
            prediction_rows,
            plastic_object_counts,
            baseline_matrix,
            new_matrix,
            baseline_plastic_failures,
            new_plastic_failures,
        ) = make_prediction_rows(
            image_paths,
            image_root,
            label_root,
            [normalize_class(name) for name in BASELINE_CLASSES],
            baseline_predictions,
            new_predictions,
        )

        if test_snapshot(image_paths, label_paths) != original_snapshot:
            raise RuntimeError("Original test images or labels changed during evaluation")

    baseline_per_class = baseline_summary["per_class"]
    new_per_class = new_summary["per_class"]
    aggregate = {
        metric: (baseline_summary["aggregate"][metric], new_summary["aggregate"][metric])
        for metric in ("precision", "recall", "map50", "map50_95")
    }
    metric_rows = [
        {
            "metric": name,
            "baseline": f"{values[0]:.9f}",
            "new": f"{values[1]:.9f}",
            "difference_new_minus_baseline": f"{values[1] - values[0]:.9f}",
        }
        for name, values in aggregate.items()
    ]
    per_class_rows = []
    for class_name in CANONICAL_CLASSES:
        row: dict[str, Any] = {"class": class_name}
        for metric in ("precision", "recall", "map50", "map50_95"):
            baseline_value = baseline_per_class[class_name][metric]
            new_value = new_per_class[class_name][metric]
            row[f"baseline_{metric}"] = f"{baseline_value:.9f}"
            row[f"new_{metric}"] = f"{new_value:.9f}"
            row[f"difference_{metric}"] = f"{new_value - baseline_value:.9f}"
        per_class_rows.append(row)

    write_csv(
        output_dir / "baseline_vs_new_test_metrics.csv",
        ["metric", "baseline", "new", "difference_new_minus_baseline"],
        metric_rows,
    )
    per_class_fields = ["class"] + [
        field
        for metric in ("precision", "recall", "map50", "map50_95")
        for field in (f"baseline_{metric}", f"new_{metric}", f"difference_{metric}")
    ]
    write_csv(output_dir / "baseline_vs_new_per_class.csv", per_class_fields, per_class_rows)
    write_csv(
        output_dir / "baseline_vs_new_predictions.csv",
        [
            "image",
            "ground_truth_class",
            "baseline_prediction",
            "baseline_confidence",
            "new_prediction",
            "new_confidence",
            "baseline_correct",
            "new_correct",
        ],
        prediction_rows,
    )

    save_confusion_matrix(baseline_matrix, output_dir / "baseline_test_confusion_matrix.png", False)
    save_confusion_matrix(new_matrix, output_dir / "new_test_confusion_matrix.png", False)
    save_confusion_matrix(baseline_matrix, output_dir / "baseline_test_confusion_matrix_normalized.png", True)
    save_confusion_matrix(new_matrix, output_dir / "new_test_confusion_matrix_normalized.png", True)

    plastic_rows = []
    for label, model_key, failures in (
        ("Baseline", "baseline", baseline_plastic_failures),
        ("New", "new", new_plastic_failures),
    ):
        values = plastic_object_counts[model_key]
        plastic_rows.append({
            "model": label,
            "ground_truth_objects": values["ground_truth"],
            "true_positive": values["true_positive"],
            "false_positive": values["false_positive"],
            "false_negative": values["false_negative"],
            "major_failure_mode": (
                failures.most_common(1)[0][0] if failures else "none observed"
            ),
            "failure_mode_counts": "; ".join(
                f"{key}={count}" for key, count in failures.most_common()
            ),
        })

    report_lines = [
        "# Baseline vs Automated Model Test Comparison",
        "",
        "## Scope and integrity",
        "",
        f"- Baseline checkpoint: `{baseline_path}`",
        f"- Baseline SHA-256: `{baseline_hash}`",
        f"- New checkpoint: `{new_model_path}`",
        f"- New model SHA-256: `{new_model_hash}`",
        f"- Original untouched test source: `{test_root}`",
        f"- Same test images: {len(image_paths)}; source labels: {len(label_paths)}.",
        "- Original test images and label files were SHA-256 checked before and after evaluation; no changes were detected.",
        "- Both evaluations used isolated temporary mirrors of the same source images and annotations.",
        "- Baseline labels retained original baseline IDs. The new model used a temporary label copy mapped by semantic class name to canonical IDs; source annotations were untouched.",
        "",
        "## Verified semantic class mapping",
        "",
        "| Semantic class | Baseline internal ID | New model internal ID |",
        "|---|---:|---:|",
        "| plastic | 0 | 0 |",
        "| glass | 1 | 1 |",
        "| cardboard | 3 | 2 |",
        "| paper | 2 | 3 |",
        "| metal | 6 | 4 |",
        "| food_waste | 4 | 5 |",
        "| e_waste | 7 | 6 |",
        "| textile_waste | 5 | 7 |",
        "| others | 8 | 8 |",
        f"- Evaluation configuration: image size {IMAGE_SIZE}, batch {BATCH_SIZE}, CPU, confidence {0.001} for AP metrics, IoU {EVAL_IOU}.",
        f"- Prediction CSV and count operating point: confidence >= {PREDICTION_CONFIDENCE}, class-aware IoU >= {MATCH_IOU} for TP/FP/FN.",
        "- Confusion matrices use class-agnostic greedy IoU matching at the prediction CSV operating point; matrix rows are predicted classes, columns are actual classes, with background for unmatched detections/objects.",
        "",
        "## Aggregate test metrics",
        "",
        "| Metric | Baseline | New | Difference (new - baseline) |",
        "|---|---:|---:|---:|",
    ]
    report_lines.extend(
        f"| {name} | {values[0]:.6f} | {values[1]:.6f} | {values[1] - values[0]:+.6f} |"
        for name, values in aggregate.items()
    )
    report_lines.extend([
        "",
        "## Per-class metrics (semantic order)",
        "",
        "| Class | Baseline P | New P | Δ P | Baseline R | New R | Δ R | Baseline AP50 | New AP50 | Δ AP50 | Baseline AP50-95 | New AP50-95 | Δ AP50-95 |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ])
    for class_name in CANONICAL_CLASSES:
        baseline = baseline_per_class[class_name]
        new = new_per_class[class_name]
        report_lines.append(
            f"| {class_name} | {baseline['precision']:.4f} | {new['precision']:.4f} | "
            f"{new['precision'] - baseline['precision']:+.4f} | {baseline['recall']:.4f} | "
            f"{new['recall']:.4f} | {new['recall'] - baseline['recall']:+.4f} | "
            f"{baseline['map50']:.4f} | {new['map50']:.4f} | {new['map50'] - baseline['map50']:+.4f} | "
            f"{baseline['map50_95']:.4f} | {new['map50_95']:.4f} | "
            f"{new['map50_95'] - baseline['map50_95']:+.4f} |"
        )
    report_lines.extend([
        "",
        "## Plastic-specific analysis",
        "",
        "| Model | Precision | Recall | AP50 | AP50-95 | GT objects | TP | FP | FN | Major failure mode |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---|",
    ])
    for row, model_key in zip(plastic_rows, ("baseline", "new")):
        metrics = baseline_per_class["plastic"] if model_key == "baseline" else new_per_class["plastic"]
        report_lines.append(
            f"| {row['model']} | {metrics['precision']:.4f} | {metrics['recall']:.4f} | "
            f"{metrics['map50']:.4f} | {metrics['map50_95']:.4f} | {row['ground_truth_objects']} | "
            f"{row['true_positive']} | {row['false_positive']} | {row['false_negative']} | "
            f"{row['major_failure_mode']} |"
        )
        report_lines.append(f"\nPlastic failure counts ({row['model']}): {row['failure_mode_counts'] or 'none'}")
    report_lines.extend([
        "",
        "The reported P/R/AP values are Ultralytics test metrics. Plastic TP/FP/FN and failure-mode counts use the stated confidence and IoU operating point and are not substituted for the AP-derived recall.",
        "",
        "## Confusion matrices",
        "",
        "- [Baseline confusion matrix](./baseline_test_confusion_matrix.png)",
        "- [New confusion matrix](./new_test_confusion_matrix.png)",
        "- [Baseline normalized confusion matrix](./baseline_test_confusion_matrix_normalized.png)",
        "- [New normalized confusion matrix](./new_test_confusion_matrix_normalized.png)",
        "",
        "## Real-world comparison",
        "",
        "No standalone real-world image directory was supplied by the existing project artifacts. `diagnostic/real_world_results.csv` contains only aggregate historical split metrics, not source image paths or per-image predictions, so a baseline-vs-new real-world comparison was not run.",
        "",
        "The new model's same-test-set results are available. It is suitable only for a separate, isolated website test; do not replace or route production traffic to it based on this comparison. Aggregate mAP50 and mAP50-95 are slightly below the baseline, and the dataset's semantic label quality remains a limitation.",
        "",
        "## Baseline reference cross-check",
        "",
        "The existing `diagnostic/real_world_results.csv` reports baseline prepared-test precision 0.822646897, recall 0.718817972, mAP50 0.787288715, and mAP50-95 0.692983466. Existing `diagnostic/per_class_metrics.csv` reports baseline Plastic recall 0.337059329. These historical values are evidence only; the fresh same-source evaluation above is the comparison reported here.",
        "",
        "## Limitations",
        "",
        "- Metrics compare detector outputs against the existing test labels and do not establish semantic label correctness.",
        "- Model threshold-dependent prediction records and confusion matrices use a fixed confidence/IoU operating point; AP metrics integrate confidence rankings.",
        "- No production checkpoint, website mapping, training artifacts, test image, or source test label was modified by this evaluation.",
        "- No training or retraining was performed.",
        "",
    ])
    (output_dir / "FINAL_MODEL_COMPARISON_REPORT.md").write_text("\n".join(report_lines), encoding="utf-8")

    print(json.dumps({
        "phase": "comparison_complete",
        "baseline_sha256": baseline_hash,
        "new_model_sha256": new_model_hash,
        "baseline_metrics": {key: value[0] for key, value in aggregate.items()},
        "new_metrics": {key: value[1] for key, value in aggregate.items()},
        "plastic": plastic_rows,
        "prediction_rows": len(prediction_rows),
        "source_test_unchanged": test_snapshot(image_paths, label_paths) == original_snapshot,
        "report": str(output_dir / "FINAL_MODEL_COMPARISON_REPORT.md"),
    }, indent=2), flush=True)


if __name__ == "__main__":
    main()
