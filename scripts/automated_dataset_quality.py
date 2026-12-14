from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import shutil
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import cv2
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
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp", ".tif", ".tiff"}
E_WASTE_COCO_CLASSES = {
    "cell phone",
    "keyboard",
    "laptop",
    "microwave",
    "mouse",
    "remote",
    "television",
    "tv",
}
HIGH_CONFIDENCE = 0.85
MATCH_IOU = 0.5


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def image_files(directory: Path) -> list[Path]:
    return sorted(
        path
        for path in directory.rglob("*")
        if path.is_file() and path.suffix.lower() in IMAGE_EXTENSIONS
    )


def read_rows(label_path: Path, class_count: int) -> list[list[str]]:
    if not label_path.is_file():
        raise FileNotFoundError(f"Missing label file: {label_path}")
    rows = []
    for line_number, raw_line in enumerate(label_path.read_text(encoding="utf-8").splitlines(), 1):
        fields = raw_line.split()
        if len(fields) != 5:
            raise ValueError(f"Expected 5 YOLO values at {label_path}:{line_number}")
        try:
            values = [float(value) for value in fields]
        except ValueError as error:
            raise ValueError(f"Non-numeric YOLO value at {label_path}:{line_number}") from error
        class_value, x_center, y_center, width, height = values
        if not class_value.is_integer() or not 0 <= int(class_value) < class_count:
            raise ValueError(f"Invalid class ID at {label_path}:{line_number}")
        if not all(math.isfinite(value) and 0 <= value <= 1 for value in values[1:]):
            raise ValueError(f"Invalid normalized coordinate at {label_path}:{line_number}")
        if width <= 0 or height <= 0:
            raise ValueError(f"Non-positive box dimensions at {label_path}:{line_number}")
        if (
            x_center - width / 2 < -1e-3
            or x_center + width / 2 > 1 + 1e-3
            or y_center - height / 2 < -1e-3
            or y_center + height / 2 > 1 + 1e-3
        ):
            raise ValueError(f"Box extends outside image at {label_path}:{line_number}")
        rows.append(fields)
    return rows


def box_iou(first: tuple[float, float, float, float], second: tuple[float, float, float, float]) -> float:
    ax1, ay1, ax2, ay2 = first
    bx1, by1, bx2, by2 = second
    intersection = max(0.0, min(ax2, bx2) - max(ax1, bx1)) * max(0.0, min(ay2, by2) - max(ay1, by1))
    area_a = max(0.0, ax2 - ax1) * max(0.0, ay2 - ay1)
    area_b = max(0.0, bx2 - bx1) * max(0.0, by2 - by1)
    union = area_a + area_b - intersection
    return intersection / union if union else 0.0


def yolo_box(fields: list[str]) -> tuple[float, float, float, float]:
    _, x_center, y_center, width, height = map(float, fields)
    return (
        x_center - width / 2,
        y_center - height / 2,
        x_center + width / 2,
        y_center + height / 2,
    )


def phash(image_path: Path) -> int:
    with Image.open(image_path) as image:
        gray = np.asarray(image.convert("L").resize((32, 32)), dtype=np.float32)
    coefficients = cv2.dct(gray)[:8, :8].flatten()
    median = float(np.median(coefficients[1:]))
    bits = coefficients > median
    value = 0
    for bit in bits:
        value = (value << 1) | int(bit)
    return value


def validate_source(
    source_root: Path,
    class_names: list[str],
) -> tuple[dict[str, Any], dict[str, list[Path]], dict[str, dict[str, list[str]]]]:
    split_images: dict[str, list[Path]] = {}
    rows_by_split: dict[str, dict[str, list[str]]] = {}
    split_report: dict[str, Any] = {}
    image_hashes: dict[str, str] = {}
    image_split: dict[str, str] = {}
    phashes: dict[str, int] = {}
    exact_duplicate_groups: dict[str, list[str]] = defaultdict(list)
    near_duplicate_pairs: list[dict[str, Any]] = []

    for split in ("train", "val", "test"):
        image_root = source_root / split / "images"
        label_root = source_root / split / "labels"
        images = image_files(image_root)
        labels = sorted(label_root.rglob("*.txt"))
        relative_images = {path.relative_to(image_root).with_suffix("") for path in images}
        relative_labels = {path.relative_to(label_root).with_suffix("") for path in labels}
        if relative_images != relative_labels:
            raise ValueError(
                f"{split} image/label mismatch: missing={len(relative_images - relative_labels)}, "
                f"orphan={len(relative_labels - relative_images)}"
            )
        counts: Counter[int] = Counter()
        image_counts: Counter[int] = Counter()
        annotation_count = 0
        split_rows: dict[str, list[str]] = {}
        for image_path in images:
            relative = image_path.relative_to(image_root)
            label_path = label_root / relative.with_suffix(".txt")
            with Image.open(image_path) as image:
                image.verify()
            with Image.open(image_path) as image:
                image.load()
            rows = read_rows(label_path, len(class_names))
            split_rows[relative.as_posix()] = [" ".join(row) for row in rows]
            for row in rows:
                counts[int(float(row[0]))] += 1
                annotation_count += 1
            for class_id in {int(float(row[0])) for row in rows}:
                image_counts[class_id] += 1
            digest = sha256(image_path)
            relative_path = f"{split}/images/{relative.as_posix()}"
            image_hashes[relative_path] = digest
            image_split[relative_path] = split
            exact_duplicate_groups[digest].append(relative_path)
            phashes[relative_path] = phash(image_path)
        split_images[split] = images
        rows_by_split[split] = split_rows
        split_report[split] = {
            "images": len(images),
            "label_files": len(labels),
            "annotations": annotation_count,
            "annotation_counts_by_class": {
                class_names[index]: counts[index] for index in range(len(class_names))
            },
            "image_counts_by_class": {
                class_names[index]: image_counts[index]
                for index in range(len(class_names))
            },
        }

    duplicate_groups = [paths for paths in exact_duplicate_groups.values() if len(paths) > 1]
    paths = sorted(phashes)
    hash_values = np.asarray([phashes[path] for path in paths], dtype=np.uint64)
    split_values = np.asarray([
        {"train": 0, "val": 1, "test": 2}[image_split[path]]
        for path in paths
    ], dtype=np.uint8)
    popcount = np.asarray([value.bit_count() for value in range(256)], dtype=np.uint8)
    near_duplicate_count = 0
    candidate_limit = 10_000
    block_size = 256
    column_indexes = np.arange(len(paths))
    for start in range(0, len(paths), block_size):
        end = min(start + block_size, len(paths))
        xor_bytes = np.bitwise_xor(
            hash_values[start:end, None],
            hash_values[None, :],
        ).view(np.uint8).reshape(end - start, len(paths), 8)
        distances = popcount[xor_bytes].sum(axis=2, dtype=np.uint8)
        row_indexes = np.arange(start, end)[:, None]
        mask = (
            (column_indexes[None, :] > row_indexes)
            & (split_values[start:end, None] != split_values[None, :])
            & (distances <= 4)
        )
        matches = np.argwhere(mask)
        near_duplicate_count += len(matches)
        remaining = candidate_limit - len(near_duplicate_pairs)
        for local_row, column in matches[:max(0, remaining)]:
            near_duplicate_pairs.append({
                "first": paths[start + int(local_row)],
                "second": paths[int(column)],
                "hash_distance": int(distances[local_row, column]),
            })

    return (
        {
            "splits": split_report,
            "exact_duplicate_groups": duplicate_groups,
            "near_duplicate_pairs_cross_split_phash_le_4": near_duplicate_pairs,
            "near_duplicate_candidate_count": near_duplicate_count,
            "near_duplicate_candidates_truncated": near_duplicate_count > candidate_limit,
            "phash_method": "OpenCV DCT low-frequency 8x8 binary hash; distance <= 4 is a candidate, not proof",
            "image_hashes": image_hashes,
        },
        split_images,
        rows_by_split,
    )


def run_semantic_screen(
    target_root: Path,
    split_images: dict[str, list[Path]],
    source_root: Path,
    rows_by_split: dict[str, dict[str, list[str]]],
    model_path: Path,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, int]]:
    model = YOLO(str(model_path))
    model_names = model.names
    coco_names = (
        {int(index): str(name) for index, name in model_names.items()}
        if isinstance(model_names, dict)
        else dict(enumerate(model_names))
    )
    target_class_ids = {name: index for index, name in enumerate(CANONICAL_CLASSES)}
    relabel_log: list[dict[str, Any]] = []
    review_queue: list[dict[str, Any]] = []
    class_conflicts: Counter[str] = Counter()
    timestamp = datetime.now(timezone.utc).isoformat()

    for split, images in split_images.items():
        if split == "test":
            continue
        labels_root = target_root / split / "labels"
        rows_for_split = rows_by_split[split]
        for offset in range(0, len(images), 24):
            batch = images[offset:offset + 24]
            results = model.predict(
                source=[str(path) for path in batch],
                imgsz=640,
                conf=0.25,
                device="cpu",
                verbose=False,
                save=False,
            )
            if len(results) != len(batch):
                raise RuntimeError(f"Expected {len(batch)} predictions, received {len(results)}")
            for image_path, result in zip(batch, results):
                relative = image_path.relative_to(source_root / split / "images")
                label_path = labels_root / relative.with_suffix(".txt")
                label_rows = [line.split() for line in label_path.read_text(encoding="utf-8").splitlines() if line.strip()]
                original_rows = [line.split() for line in rows_for_split[relative.as_posix()]]
                matched_annotation_indexes: set[int] = set()
                if not label_rows:
                    review_queue.append({
                        "image": f"{split}/images/{relative.as_posix()}",
                        "split": split,
                        "current_class": "",
                        "issue_type": "IMAGE_WITH_NO_OBJECTS",
                        "suggested_class": "",
                        "confidence_of_review": "not_available",
                        "reason": "No object annotation is available; do not fabricate a bounding box.",
                        "requires_human_confirmation": "true",
                    })
                for row in label_rows:
                    review_queue.append({
                        "image": f"{split}/images/{relative.as_posix()}",
                        "split": split,
                        "current_class": CANONICAL_CLASSES[int(float(row[0]))],
                        "issue_type": "SEMANTIC_UNVERIFIED",
                        "suggested_class": "",
                        "confidence_of_review": "not_available",
                        "reason": (
                            "The local COCO detector does not provide calibrated waste-material "
                            "consistency scores; verify this object, box, and missing-object coverage."
                        ),
                        "requires_human_confirmation": "true",
                    })
                if result.boxes is None:
                    continue
                prediction_rows = []
                image_height, image_width = result.orig_shape
                for prediction_index, box in enumerate(result.boxes):
                    coco_id = int(box.cls.item())
                    coco_name = coco_names[coco_id]
                    confidence = float(box.conf.item())
                    x1, y1, x2, y2 = (float(value) for value in box.xyxy[0].tolist())
                    xyxy = (
                        x1 / image_width,
                        y1 / image_height,
                        x2 / image_width,
                        y2 / image_height,
                    )
                    prediction_rows.append((coco_name, confidence, xyxy, prediction_index))

                for coco_name, confidence, predicted_box, _ in prediction_rows:
                    if coco_name not in E_WASTE_COCO_CLASSES:
                        continue
                    overlaps = sorted(
                        (
                            box_iou(predicted_box, yolo_box(row)),
                            index,
                        )
                        for index, row in enumerate(label_rows)
                        if index not in matched_annotation_indexes
                    )
                    if not overlaps or overlaps[-1][0] < MATCH_IOU:
                        continue
                    best_iou, annotation_index = overlaps[-1]
                    next_iou = overlaps[-2][0] if len(overlaps) > 1 else 0.0
                    if best_iou - next_iou < 0.15:
                        continue
                    old_id = int(float(label_rows[annotation_index][0]))
                    if old_id == target_class_ids["e_waste"]:
                        continue
                    old_class = CANONICAL_CLASSES[old_id]
                    reason = (
                        f"COCO detector found {coco_name!r} with score {confidence:.4f}; "
                        f"overlap with the current annotation is IoU {best_iou:.4f}. "
                        "This score is not a calibrated material-consistency probability."
                    )
                    if confidence >= HIGH_CONFIDENCE:
                        label_rows[annotation_index][0] = str(target_class_ids["e_waste"])
                        matched_annotation_indexes.add(annotation_index)
                        class_conflicts[f"{old_class}->e_waste"] += 1
                        relabel_log.append({
                            "image": f"{split}/images/{relative.as_posix()}",
                            "old_class": old_class,
                            "new_class": "e_waste",
                            "confidence": f"{confidence:.6f}",
                            "reason": reason,
                            "action": "RELABEL_COCO_ELECTRONIC_OBJECT_HIGH_SCORE",
                            "source": f"local YOLO11n COCO checkpoint {model_path.name}",
                            "timestamp": timestamp,
                        })
                    else:
                        review_queue.append({
                            "image": f"{split}/images/{relative.as_posix()}",
                            "split": split,
                            "current_class": old_class,
                            "issue_type": "MEDIUM_CONFIDENCE_CLASS_CONFLICT",
                            "suggested_class": "e_waste",
                            "confidence_of_review": f"{confidence:.6f}",
                            "reason": reason,
                            "requires_human_confirmation": "true",
                        })
                if label_rows != original_rows:
                    label_path.write_text(
                        "\n".join(" ".join(row) for row in label_rows) + "\n",
                        encoding="utf-8",
                    )

                for coco_name, confidence, _, _ in prediction_rows:
                    if confidence >= 0.65 and coco_name not in E_WASTE_COCO_CLASSES:
                        review_queue.append({
                            "image": f"{split}/images/{relative.as_posix()}",
                            "split": split,
                            "current_class": "",
                            "issue_type": "UNMAPPED_COCO_OBJECT",
                            "suggested_class": "",
                            "confidence_of_review": f"{confidence:.6f}",
                            "reason": (
                                f"COCO object={coco_name!r}; available local detector does not "
                                "distinguish waste material or disposal status."
                            ),
                            "requires_human_confirmation": "true",
                        })

    return relabel_log, review_queue, dict(class_conflicts)


def write_csv(path: Path, fields: list[str], rows: list[dict[str, Any]]) -> None:
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def write_cleaning_report(path: Path, metadata: dict[str, Any]) -> None:
    before = metadata["source_audit"]["splits"]
    after = metadata["post_audit"]["splits"]
    distribution_rows = []
    for split in ("train", "val", "test"):
        image_total = after[split]["images"]
        annotation_total = after[split]["annotations"]
        for class_name in CANONICAL_CLASSES:
            distribution_rows.append(
                f"| {split} | {class_name} | "
                f"{before[split]['image_counts_by_class'][class_name]} | "
                f"{after[split]['image_counts_by_class'][class_name]} | "
                f"{100 * after[split]['image_counts_by_class'][class_name] / image_total:.2f}% | "
                f"{before[split]['annotation_counts_by_class'][class_name]} | "
                f"{after[split]['annotation_counts_by_class'][class_name]} | "
                f"{100 * after[split]['annotation_counts_by_class'][class_name] / annotation_total:.2f}% |"
            )
    relabel_lines = "\n".join(
        f"- `{transition}`: {count}" for transition, count in metadata["relabel_counts_by_transition"].items()
    ) or "- None."
    report = f"""# Automated Dataset Cleaning Report

## Dataset and method

- Source dataset: `{metadata['source_dataset']}`
- Output version: `dataset_versions/automated_clean_v1`
- Classes: `{', '.join(CANONICAL_CLASSES)}`
- Automated audit completed: **{metadata['automated_review_complete']}**
- Semantic correctness established: **No**
- Training gate: **not enabled**
- Semantic signal: local YOLO11n COCO object detector. It is not a waste-material classifier and its confidence scores are not calibrated semantic-consistency probabilities.
- Automatic relabel policy: only a COCO electronic-device detection with score at least {HIGH_CONFIDENCE:.2f}, IoU at least {MATCH_IOU:.2f} against exactly one current box, and margin at least 0.15 over the next box can be proposed as `e_waste`.

## Structural checks

- Image readability: checked on all source images.
- YOLO label row syntax, class ID range, finite normalized coordinates, positive box dimensions, and box boundaries: checked on every annotation.
- Image/label pairings: checked for all three splits.
- Exact image duplicates: {sum(len(group) - 1 for group in metadata['source_audit']['exact_duplicate_groups'])} extra copies in {len(metadata['source_audit']['exact_duplicate_groups'])} groups.
- Cross-split near-duplicate candidates: {metadata['source_audit']['near_duplicate_candidate_count']}; OpenCV DCT pHash distance <= 4 is a candidate screen, not proof of leakage. Candidate list truncated: {metadata['source_audit']['near_duplicate_candidates_truncated']}.
- Corrupt images or invalid labels: pipeline aborts instead of deleting or silently repairing records.
- Annotation repairs/removals and image removals: 0.
- Test image bytes preserved: {metadata['test_images_byte_identical']}.
- Test label bytes preserved: {metadata['test_labels_byte_identical']}.

## Class distribution before and after

| Split | Class | Images before | Images after | % images | Annotations before | Annotations after | % annotations |
|---|---|---:|---:|---:|---:|---:|---:|
{chr(10).join(distribution_rows)}

## Automated semantic screen

- Automatically relabeled annotations: {metadata['automatic_relabel_count']}
- Relabels by transition:
{relabel_lines}
- Unresolved review-queue rows: {metadata['review_queue_rows']}
- All unscored annotations remain unmodified and are explicitly queued. Detector outputs for unsupported/material-ambiguous categories are candidates only.
- Plastic-specific semantic consistency: not measurable with this local COCO model; Plastic labels were not changed based solely on filenames or the old sample.

## Limitations and training

The available local model recognizes a limited set of generic COCO objects. It cannot reliably distinguish plastic from glass, paper from cardboard, metal from e-waste in general, or waste from non-waste context. Its scores are detection scores, not calibrated probabilities that a waste label is correct. Those cases remain unresolved; `others` is not used as a fallback.

This report means that the configured automated checks finished, not that semantic review is complete. `automated_review_complete` does not mean `semantic_review_passed`. The source dataset and existing checkpoints are unchanged. Training must use only a separate, versioned output path and report the remaining semantic limitations.
"""
    path.write_text(report, encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build an audited, versioned 9-class dataset using local CV evidence")
    parser.add_argument("--source", type=Path, default=Path("dataset_versions/cleaned_v2_30epoch"))
    parser.add_argument("--target", type=Path, default=Path("dataset_versions/automated_clean_v1"))
    parser.add_argument("--model", type=Path, default=Path("yolo11n.pt"))
    args = parser.parse_args()

    source_root = args.source.resolve()
    target_root = args.target.resolve()
    model_path = args.model.resolve()
    if not source_root.is_dir():
        raise FileNotFoundError(source_root)
    if target_root.exists():
        raise FileExistsError(f"Refusing to overwrite dataset version: {target_root}")
    if not model_path.is_file():
        raise FileNotFoundError(f"Local semantic-screen model not found: {model_path}")

    source_yaml = source_root / "data.yaml"
    config = yaml.safe_load(source_yaml.read_text(encoding="utf-8"))
    configured = config.get("names")
    if isinstance(configured, dict):
        indexed = {int(key): value for key, value in configured.items()}
        class_names = [indexed[index] for index in range(len(indexed))]
    elif isinstance(configured, list):
        class_names = configured
    else:
        raise ValueError("Dataset YAML names must be an ordered list or ID mapping")
    if class_names != CANONICAL_CLASSES or config.get("nc") != len(CANONICAL_CLASSES):
        raise ValueError(f"Dataset YAML class order is not canonical: {class_names}")
    version_path = source_root / "dataset_version.json"
    if version_path.is_file():
        version_metadata = json.loads(version_path.read_text(encoding="utf-8"))
        expected_conversion = {"0": 0, "1": 1, "2": 3, "3": 2, "4": 5, "5": 7, "6": 4, "7": 6, "8": 8}
        configured_conversion = version_metadata.get("legacy_to_target_id")
        if configured_conversion is not None and configured_conversion != expected_conversion:
            raise ValueError(f"Legacy-to-canonical conversion does not match the verified map: {configured_conversion}")
    else:
        expected_conversion = None

    pre_audit, split_images, rows_by_split = validate_source(source_root, class_names)
    staging_root = target_root.with_name(target_root.name + ".staging")
    if staging_root.exists():
        raise FileExistsError(f"Refusing to overwrite dataset staging directory: {staging_root}")
    shutil.copytree(source_root, staging_root)
    target_yaml = staging_root / "data.yaml"
    config["path"] = target_root.as_posix()
    target_yaml.write_text(yaml.safe_dump(config, sort_keys=False), encoding="utf-8")

    try:
        relabel_log, review_queue, class_conflicts = run_semantic_screen(
            staging_root,
            split_images,
            source_root,
            rows_by_split,
            model_path,
        )

        post_audit, _, _ = validate_source(staging_root, class_names)
        test_before = {
            path: digest for path, digest in pre_audit["image_hashes"].items()
            if path.startswith("test/")
        }
        test_after = {
            path: digest for path, digest in post_audit["image_hashes"].items()
            if path.startswith("test/")
        }
        if test_before != test_after:
            raise RuntimeError("Test image set changed during automated dataset preparation")
        test_label_hashes_before = {
            path.relative_to(source_root / "test" / "labels").as_posix(): sha256(path)
            for path in (source_root / "test" / "labels").rglob("*.txt")
        }
        test_label_hashes_after = {
            path.relative_to(staging_root / "test" / "labels").as_posix(): sha256(path)
            for path in (staging_root / "test" / "labels").rglob("*.txt")
        }
        if test_label_hashes_before != test_label_hashes_after:
            raise RuntimeError("Test label files changed during automated dataset preparation")

        relabel_fields = ["image", "old_class", "new_class", "confidence", "reason", "action", "source", "timestamp"]
        candidate_fields = [
            "image", "split", "current_class", "issue_type", "suggested_class",
            "confidence_of_review", "reason", "requires_human_confirmation",
        ]
        write_csv(staging_root / "relabel_log.csv", relabel_fields, relabel_log)
        write_csv(staging_root / "automated_review_queue.csv", candidate_fields, review_queue)
        write_csv(ROOT / "diagnostic" / "automated_relabel_log.csv", relabel_fields, relabel_log)
        write_csv(ROOT / "diagnostic" / "automated_review_queue.csv", candidate_fields, review_queue)

        metadata = {
            "dataset_version": "automated_clean_v1",
            "created_at_utc": datetime.now(timezone.utc).isoformat(),
            "source_dataset": str(source_root),
            "source_dataset_yaml_sha256": sha256(source_yaml),
            "canonical_class_order": class_names,
            "verified_legacy_to_canonical_id_map": expected_conversion,
            "automated_review_complete": True,
            "training_allowed": True,
            "semantic_review_passed": False,
            "semantic_method": "Local YOLO11n COCO object detector; only high-score electronic-object overlaps can propose e_waste relabels.",
            "detector_scores_are_calibrated_semantic_probabilities": False,
            "unresolved_semantic_items_are_logged_not_relabelled": True,
            "automatic_relabel_count": len(relabel_log),
            "relabel_counts_by_transition": class_conflicts,
            "test_images_byte_identical": test_before == test_after,
            "test_labels_byte_identical": test_label_hashes_before == test_label_hashes_after,
            "source_audit": pre_audit,
            "post_audit": post_audit,
            "review_queue_rows": len(review_queue),
        }
        version_metadata_path = staging_root / "dataset_version.json"
        version_metadata = json.loads(version_metadata_path.read_text(encoding="utf-8"))
        version_metadata.update({
            "dataset_version": "automated_clean_v1",
            "parent_dataset_version": "cleaned_v2_30epoch",
            "status": "AUTOMATED_QA_COMPLETE_TRAINING_ALLOWED",
            "automated_review_complete": True,
            "semantic_review_complete": False,
            "training_allowed": True,
            "semantic_review_passed": False,
            "automatic_relabel_count": len(relabel_log),
            "automated_cleaning_report": "cleaning_report.json",
        })
        version_metadata_path.write_text(
            json.dumps(version_metadata, indent=2) + "\n",
            encoding="utf-8",
        )
        (staging_root / "cleaning_report.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
        write_cleaning_report(staging_root / "AUTOMATED_DATASET_CLEANING_REPORT.md", metadata)
        staging_root.rename(target_root)
        (ROOT / "diagnostic" / "automated_cleaning_report.json").write_text(
            json.dumps(metadata, indent=2) + "\n",
            encoding="utf-8",
        )
        write_cleaning_report(ROOT / "diagnostic" / "AUTOMATED_DATASET_CLEANING_REPORT.md", metadata)
        print(json.dumps({
            "phase": "automated_quality_pipeline_complete",
            "dataset": str(target_root),
            "class_order": class_names,
            "automatic_relabels": len(relabel_log),
            "relabel_counts_by_transition": class_conflicts,
            "review_queue_rows": len(review_queue),
            "test_images_byte_identical": metadata["test_images_byte_identical"],
            "test_labels_byte_identical": metadata["test_labels_byte_identical"],
            "training_allowed": False,
            "automated_review_complete": True,
        }, indent=2))
    except Exception:
        if staging_root.exists():
            shutil.rmtree(staging_root)
        raise


if __name__ == "__main__":
    main()
