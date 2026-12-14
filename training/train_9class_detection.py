from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import os
import shutil
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import TYPE_CHECKING, Any

from PIL import Image

if TYPE_CHECKING:
    from ultralytics import YOLO

SUPPORTED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp", ".tif", ".tiff"}
COORDINATE_TOLERANCE = 1e-3


def load_dataset_config(data_yaml: Path) -> tuple[dict[str, Any], list[str], Path]:
    import yaml

    if not data_yaml.is_file():
        raise FileNotFoundError(f"Dataset YAML not found: {data_yaml}")
    config = yaml.safe_load(data_yaml.read_text(encoding="utf-8"))
    if not isinstance(config, dict):
        raise ValueError(f"Dataset YAML must contain a mapping: {data_yaml}")
    configured_names = config.get("names")
    if isinstance(configured_names, dict):
        indexed_names = {int(key): value for key, value in configured_names.items()}
        if sorted(indexed_names) != list(range(len(indexed_names))):
            raise ValueError(f"Dataset class IDs must be contiguous from 0: {configured_names}")
        class_names = [indexed_names[index] for index in range(len(indexed_names))]
    elif isinstance(configured_names, list):
        class_names = configured_names
    else:
        raise ValueError("Dataset YAML 'names' must be a list or an ID-to-name mapping")
    if not class_names or any(not isinstance(name, str) or not name.strip() for name in class_names):
        raise ValueError(f"Dataset YAML contains invalid class names: {configured_names}")
    if config.get("nc") != len(class_names):
        raise ValueError(f"Dataset YAML nc={config.get('nc')} but names has {len(class_names)} entries")
    if config.get("task", "detect") != "detect":
        raise ValueError(f"Expected detection dataset YAML, got task={config.get('task')!r}")

    dataset_root = Path(config.get("path", data_yaml.parent))
    if not dataset_root.is_absolute():
        cwd_relative_root = dataset_root.resolve()
        dataset_root = (
            cwd_relative_root
            if cwd_relative_root.exists()
            else (data_yaml.parent / dataset_root).resolve()
        )
    if len(class_names) != 9 or len(set(class_names)) != len(class_names):
        raise ValueError(f"Expected nine unique detection classes, got {class_names}")
    return config, class_names, dataset_root


def semantic_class_name(name: str) -> str:
    normalized = "_".join(name.strip().lower().replace("&", " ").replace("-", " ").split())
    aliases = {
        "food": "food_waste",
        "food_organic": "food_waste",
        "food_waste": "food_waste",
        "organic": "food_waste",
        "organic_waste": "food_waste",
        "textile": "textile_waste",
        "textile_waste": "textile_waste",
        "e_waste": "e_waste",
        "ewaste": "e_waste",
    }
    return aliases.get(normalized, normalized)


def display_name(name: str) -> str:
    return name.replace("_", " ").title()


def load_source_class_map(checkpoint: Path, class_names: list[str]) -> dict[int, str]:
    from ultralytics import YOLO

    model = YOLO(str(checkpoint), task="detect")
    names = model.names
    source_names = {int(index): str(name) for index, name in names.items()} if isinstance(names, dict) else dict(enumerate(names))
    target_semantics = {semantic_class_name(name) for name in class_names}
    source_semantics = {semantic_class_name(name) for name in source_names.values()}
    if source_semantics != target_semantics:
        raise ValueError(
            "The source checkpoint and target dataset do not describe the same semantic class set: "
            f"source={sorted(source_semantics)}, target={sorted(target_semantics)}"
        )
    return source_names


def source_to_target_ids(source_names: dict[int, str], class_names: list[str]) -> dict[int, int]:
    target_ids = {semantic_class_name(name): index for index, name in enumerate(class_names)}
    return {
        source_id: target_ids[semantic_class_name(source_name)]
        for source_id, source_name in source_names.items()
    }


def parse_and_validate_label(path: Path, source_names: dict[int, str]) -> list[tuple[int, list[str]]]:
    lines = [line.strip() for line in path.read_text(encoding="utf-8", errors="replace").splitlines() if line.strip()]
    if not lines:
        raise ValueError(f"Empty annotation file: {path}")

    parsed: list[tuple[int, list[str]]] = []
    for line_number, line in enumerate(lines, start=1):
        fields = line.split()
        if len(fields) != 5:
            raise ValueError(f"Expected 5 YOLO fields at {path}:{line_number}, found {len(fields)}: {line}")
        try:
            class_value = float(fields[0])
            coordinates = [float(value) for value in fields[1:]]
        except ValueError as error:
            raise ValueError(f"Non-numeric YOLO row at {path}:{line_number}: {line}") from error
        if not class_value.is_integer() or int(class_value) not in source_names:
            raise ValueError(f"Unknown source class ID at {path}:{line_number}: {fields[0]}")
        x_center, y_center, width, height = coordinates
        if not all(0 <= value <= 1 for value in coordinates) or width <= 0 or height <= 0:
            raise ValueError(f"Invalid normalized coordinates at {path}:{line_number}: {line}")
        if (
            x_center - width / 2 < -COORDINATE_TOLERANCE
            or x_center + width / 2 > 1 + COORDINATE_TOLERANCE
            or y_center - height / 2 < -COORDINATE_TOLERANCE
            or y_center + height / 2 > 1 + COORDINATE_TOLERANCE
        ):
            raise ValueError(f"Bounding box exceeds image bounds at {path}:{line_number}: {line}")
        parsed.append((int(class_value), fields[1:]))
    return parsed


def audit_detection_source(
    source: Path,
    checkpoint: Path,
    class_names: list[str],
) -> tuple[dict[str, Any], dict[str, list[dict[str, Any]]]]:
    source_names = load_source_class_map(checkpoint, class_names)
    source_to_target = source_to_target_ids(source_names, class_names)
    samples: dict[str, list[dict[str, Any]]] = {split: [] for split in ("train", "val", "test")}
    overall_objects: Counter[str] = Counter()
    overall_images: Counter[str] = Counter()
    hashes: dict[str, list[tuple[str, str]]] = defaultdict(list)
    split_report: dict[str, Any] = {}

    for split in ("train", "val", "test"):
        image_root = source / "images" / split
        label_root = source / "labels" / split
        if not image_root.is_dir() or not label_root.is_dir():
            raise FileNotFoundError(f"Expected images and labels directories for {split}: {image_root}, {label_root}")
        images = sorted(path for path in image_root.iterdir() if path.is_file() and path.suffix.lower() in SUPPORTED_EXTENSIONS)
        labels = sorted(label_root.glob("*.txt"))
        image_by_stem = {path.stem: path for path in images}
        label_by_stem = {path.stem: path for path in labels}
        missing = sorted(set(image_by_stem) - set(label_by_stem))
        orphan = sorted(set(label_by_stem) - set(image_by_stem))
        if missing or orphan:
            raise ValueError(f"Image/label filename mismatch in {split}: missing={missing[:20]}, orphan={orphan[:20]}")

        object_counts: Counter[str] = Counter()
        image_counts: Counter[str] = Counter()
        rows_by_image: dict[str, list[tuple[int, list[str]]]] = {}
        unreadable: list[str] = []
        for image_path in images:
            try:
                with Image.open(image_path) as image:
                    image.verify()
                with Image.open(image_path) as image:
                    image.load()
            except Exception as error:
                unreadable.append(f"{image_path}: {error}")
                continue

            rows = parse_and_validate_label(label_by_stem[image_path.stem], source_names)
            target_ids = set()
            for source_id, _ in rows:
                target_id = source_to_target[source_id]
                target_name = class_names[target_id]
                object_counts[target_name] += 1
                overall_objects[target_name] += 1
                target_ids.add(target_id)
            for target_id in target_ids:
                target_name = class_names[target_id]
                image_counts[target_name] += 1
                overall_images[target_name] += 1
            rows_by_image[image_path.stem] = rows
            hashes[hashlib.sha256(image_path.read_bytes()).hexdigest()].append((split, image_path.name))
            samples[split].append({"image": image_path, "rows": rows})

        if unreadable:
            raise ValueError(f"Unreadable images in {split}: {unreadable[:20]}")
        split_report[split] = {
            "images": len(images),
            "labels": len(labels),
            "missing_labels": len(missing),
            "orphan_labels": len(orphan),
            "empty_labels": 0,
            "corrupt_images": 0,
            "valid_box_rows": sum(object_counts.values()),
            "objects_per_class": {name: object_counts[name] for name in class_names},
            "images_per_class": {name: image_counts[name] for name in class_names},
        }

    duplicates = [entries for entries in hashes.values() if len(entries) > 1]
    if duplicates:
        raise ValueError(f"Duplicate images detected in the prepared source: {duplicates[:20]}")
    for class_name in class_names:
        for split in ("train", "val", "test"):
            if split_report[split]["objects_per_class"][class_name] == 0:
                raise ValueError(f"No bounding-box annotations for {class_name} in {split}")

    report = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "source": str(source.resolve()),
        "source_checkpoint_for_class_metadata": str(checkpoint.resolve()),
        "source_class_order": [source_names[index] for index in range(len(source_names))],
        "source_id_to_target_id": {str(key): value for key, value in source_to_target.items()},
        "class_order": class_names,
        "display_names": {name: display_name(name) for name in class_names},
        "coordinate_rounding_tolerance": COORDINATE_TOLERANCE,
        "splits": split_report,
        "total_objects_per_class": {name: overall_objects[name] for name in class_names},
        "total_images_per_class": {name: overall_images[name] for name in class_names},
        "duplicate_images": 0,
    }
    return report, samples


def link_or_copy(source: Path, target: Path) -> None:
    try:
        os.link(source, target)
    except OSError:
        shutil.copy2(source, target)


def prepare_dataset(
    source: Path,
    output: Path,
    source_checkpoint: Path,
    class_names: list[str],
    max_repeat: int = 4,
) -> dict[str, Any]:
    report, samples = audit_detection_source(source, source_checkpoint, class_names)
    source_to_target = {int(key): value for key, value in report["source_id_to_target_id"].items()}
    if output.exists():
        raise FileExistsError(f"Refusing to overwrite prepared detection dataset: {output}")
    staging = output.with_name(output.name + ".staging")
    if staging.exists():
        raise FileExistsError(f"Refusing to overwrite staging directory: {staging}")

    train_presence = report["splits"]["train"]["images_per_class"]
    target_frequency = sorted(train_presence.values())[len(class_names) // 2]
    repeat_by_class = {
        name: min(max_repeat, max(1, math.ceil(target_frequency / count)))
        for name, count in train_presence.items()
    }
    report["train_oversampling"] = {
        "target_image_frequency": target_frequency,
        "max_repeat": max_repeat,
        "repeat_by_class": repeat_by_class,
        "method": "Repeat minority-containing train images only; validation and test remain unchanged.",
    }

    try:
        staging.mkdir(parents=True)
        sampled_train_images: Counter[str] = Counter()
        repeated_train_files = 0
        for split in ("train", "val", "test"):
            for sample in samples[split]:
                image_path: Path = sample["image"]
                rows: list[tuple[int, list[str]]] = sample["rows"]
                target_rows = [
                    f"{source_to_target[source_id]} {' '.join(coordinates)}"
                    for source_id, coordinates in rows
                ]
                target_ids = {source_to_target[source_id] for source_id, _ in rows}
                repeat_count = max((repeat_by_class[class_names[target_id]] for target_id in target_ids), default=1) if split == "train" else 1
                for copy_index in range(repeat_count):
                    alias_stem = image_path.stem if copy_index == 0 else f"{image_path.stem}__sample{copy_index}"
                    target_image = staging / split / "images" / f"{alias_stem}{image_path.suffix.lower()}"
                    target_label = staging / split / "labels" / f"{alias_stem}.txt"
                    target_image.parent.mkdir(parents=True, exist_ok=True)
                    target_label.parent.mkdir(parents=True, exist_ok=True)
                    link_or_copy(image_path, target_image)
                    target_label.write_text("\n".join(target_rows) + "\n", encoding="utf-8")
                    for target_id in target_ids:
                        sampled_train_images[class_names[target_id]] += int(split == "train")
                    repeated_train_files += int(copy_index > 0)

        names_yaml = "\n".join(f"  {index}: {name}" for index, name in enumerate(class_names))
        yaml_text = (
            f"path: {output.resolve().as_posix()}\n"
            "train: train/images\n"
            "val: val/images\n"
            "test: test/images\n"
            "task: detect\n"
            f"nc: {len(class_names)}\n"
            "names:\n"
            f"{names_yaml}\n"
        )
        (staging / "data.yaml").write_text(yaml_text, encoding="utf-8")
        report["prepared_dataset"] = str(output.resolve())
        report["train_repeat_files_added"] = repeated_train_files
        report["prepared_train_images_per_class"] = dict(sampled_train_images)
        (staging / "dataset_audit.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        mapping = {
            str(index): {
                "class_name": name,
                "display_name": display_name(name),
            }
            for index, name in enumerate(class_names)
        }
        (staging / "class_mapping.json").write_text(json.dumps(mapping, indent=2) + "\n", encoding="utf-8")
        staging.rename(output)
    except Exception:
        if staging.exists():
            shutil.rmtree(staging)
        raise
    return report


def resolve_split_path(dataset_root: Path, split_path: Any) -> Path:
    if not isinstance(split_path, str) or not split_path.strip():
        raise ValueError(f"Dataset YAML split path must be a non-empty string: {split_path!r}")
    path = Path(split_path)
    return path.resolve() if path.is_absolute() else (dataset_root / path).resolve()


def label_directory_for(image_directory: Path) -> Path:
    parts = list(image_directory.parts)
    image_index = len(parts) - 1 - parts[::-1].index("images") if "images" in parts else -1
    if image_index < 0:
        raise ValueError(f"Dataset split image path must include an 'images' directory: {image_directory}")
    parts[image_index] = "labels"
    return Path(*parts)


def validate_split(
    split: str,
    image_directory: Path,
    class_names: list[str],
) -> dict[str, Any]:
    if not image_directory.is_dir():
        raise FileNotFoundError(f"{split} images directory not found: {image_directory}")
    label_directory = label_directory_for(image_directory)
    if not label_directory.is_dir():
        raise FileNotFoundError(f"{split} labels directory not found: {label_directory}")

    images = sorted(
        path for path in image_directory.rglob("*")
        if path.is_file() and path.suffix.lower() in SUPPORTED_EXTENSIONS
    )
    labels = sorted(label_directory.rglob("*.txt"))
    image_relatives = {path.relative_to(image_directory).with_suffix("") for path in images}
    label_relatives = {path.relative_to(label_directory).with_suffix("") for path in labels}
    missing_labels = sorted(image_relatives - label_relatives)
    orphan_labels = sorted(label_relatives - image_relatives)
    if missing_labels or orphan_labels:
        raise ValueError(
            f"{split} split image/label mismatch: missing_labels={len(missing_labels)}, "
            f"orphan_labels={len(orphan_labels)}"
        )

    names_by_id = dict(enumerate(class_names))
    counts: Counter[int] = Counter()
    annotation_count = 0
    for relative in sorted(image_relatives):
        image_path = image_directory / relative
        label_path = label_directory / relative.with_suffix(".txt")
        for line_number, raw_line in enumerate(label_path.read_text(encoding="utf-8").splitlines(), start=1):
            fields = raw_line.split()
            if len(fields) != 5:
                raise ValueError(f"Expected 5 YOLO fields at {label_path}:{line_number}, got {len(fields)}")
            try:
                values = [float(value) for value in fields]
            except ValueError as error:
                raise ValueError(f"Non-numeric YOLO annotation at {label_path}:{line_number}") from error
            class_value, x_center, y_center, width, height = values
            if not class_value.is_integer() or int(class_value) not in names_by_id:
                raise ValueError(f"Invalid class ID at {label_path}:{line_number}: {fields[0]}")
            if not all(math.isfinite(value) and 0 <= value <= 1 for value in values[1:]):
                raise ValueError(f"Invalid normalized coordinates at {label_path}:{line_number}")
            if width <= 0 or height <= 0:
                raise ValueError(f"Non-positive box dimensions at {label_path}:{line_number}")
            if (
                x_center - width / 2 < -COORDINATE_TOLERANCE
                or x_center + width / 2 > 1 + COORDINATE_TOLERANCE
                or y_center - height / 2 < -COORDINATE_TOLERANCE
                or y_center + height / 2 > 1 + COORDINATE_TOLERANCE
            ):
                raise ValueError(f"Bounding box exceeds image bounds at {label_path}:{line_number}")
            counts[int(class_value)] += 1
            annotation_count += 1

    return {
        "images": len(images),
        "label_files": len(labels),
        "annotations": annotation_count,
        "annotation_counts_by_class_id": {str(index): counts[index] for index in range(len(class_names))},
        "image_directory": str(image_directory),
        "label_directory": str(label_directory),
    }


def validate_dataset_for_training(data_yaml: Path) -> tuple[dict[str, Any], list[str], Path, dict[str, Any]]:
    config, class_names, dataset_root = load_dataset_config(data_yaml)
    mapping_lines = "\n".join(f"{index} → {name}" for index, name in enumerate(class_names))
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    print("DATASET CLASS MAPPING\n" + mapping_lines, flush=True)
    train_directory = resolve_split_path(dataset_root, config.get("train"))
    val_directory = resolve_split_path(dataset_root, config.get("val"))
    test_directory = resolve_split_path(dataset_root, config.get("test"))
    split_directories = [train_directory, val_directory, test_directory]
    split_names = ["train", "val", "test"]
    for index, first in enumerate(split_directories):
        for other_index in range(index + 1, len(split_directories)):
            second = split_directories[other_index]
            if first.is_relative_to(second) or second.is_relative_to(first):
                raise ValueError(
                    f"{split_names[index]} and {split_names[other_index]} paths overlap: {first}, {second}"
                )

    print("Validating training labels...", flush=True)
    train_report = validate_split("train", train_directory, class_names)
    print("Validating validation labels...", flush=True)
    val_report = validate_split("val", val_directory, class_names)
    report = {
        "train": train_report,
        "val": val_report,
        "test_path_excluded_from_training": True,
        "train_data_source": str(data_yaml.resolve()),
    }
    return config, class_names, dataset_root, report


def metric_per_class(box_metrics: Any, attribute: str, class_names: list[str]) -> dict[str, float]:
    values = getattr(box_metrics, attribute, None)
    if values is None:
        return {name: 0.0 for name in class_names}
    values = values.tolist() if hasattr(values, "tolist") else list(values)
    return {
        name: float(values[index]) if index < len(values) else 0.0
        for index, name in enumerate(class_names)
    }


def evaluate_split(
    model: YOLO,
    data_yaml: Path,
    split: str,
    project: Path,
    imgsz: int,
    batch: int,
    class_names: list[str],
) -> dict[str, Any]:
    metrics = model.val(
        data=str(data_yaml),
        split=split,
        imgsz=imgsz,
        batch=batch,
        device="cpu",
        plots=True,
        project=str(project),
        name=f"{split}_evaluation",
        exist_ok=True,
        verbose=True,
    )
    box = metrics.box
    return {
        "split": split,
        "precision": float(box.mp),
        "recall": float(box.mr),
        "map50": float(box.map50),
        "map50_95": float(box.map),
        "per_class_precision": metric_per_class(box, "p", class_names),
        "per_class_recall": metric_per_class(box, "r", class_names),
        "per_class_map50": metric_per_class(box, "ap50", class_names),
        "per_class_map50_95": metric_per_class(box, "ap", class_names),
        "confusion_matrix": metrics.confusion_matrix.matrix.tolist() if getattr(metrics, "confusion_matrix", None) is not None else None,
    }


def save_test_examples(
    model: YOLO,
    data_yaml: Path,
    output: Path,
    imgsz: int,
    class_names: list[str],
    sample_limit: int = 3,
) -> list[dict[str, Any]]:
    selected: list[tuple[str, Path, list[str]]] = []
    config, _, dataset_root = load_dataset_config(data_yaml)
    test_images = resolve_split_path(dataset_root, config.get("test"))
    test_labels = label_directory_for(test_images)
    for class_name in class_names:
        selected_count = 0
        for label_path in sorted(test_labels.rglob("*.txt")):
            rows = [line.split() for line in label_path.read_text(encoding="utf-8").splitlines() if line.strip()]
            actual_classes = sorted({class_names[int(row[0])] for row in rows if len(row) == 5})
            if class_name not in actual_classes:
                continue
            image_matches = list(test_images.rglob(label_path.stem + ".*"))
            if not image_matches:
                continue
            selected.append((class_name, image_matches[0], actual_classes))
            selected_count += 1
            if selected_count >= sample_limit:
                break

    records: list[dict[str, Any]] = []
    output.mkdir(parents=True, exist_ok=True)
    for actual_class, image_path, actual_classes in selected:
        result = model.predict(
            source=str(image_path),
            imgsz=imgsz,
            conf=0.15,
            iou=0.6,
            device="cpu",
            verbose=False,
        )[0]
        detections = []
        if result.boxes is not None:
            for box in result.boxes:
                class_id = int(box.cls.item())
                detections.append({
                    "class_id": class_id,
                    "class_name": class_names[class_id],
                    "display_name": display_name(class_names[class_id]),
                    "confidence": round(float(box.conf.item()), 6),
                    "xyxy": [round(float(value), 2) for value in box.xyxy[0].tolist()],
                })
        record = {
            "image": str(image_path),
            "actual_classes": actual_classes,
            "sampled_for_class": actual_class,
            "detections": detections,
            "has_boxes": bool(detections),
        }
        records.append(record)
        plotted = result.plot()
        Image.fromarray(plotted[..., ::-1]).save(output / f"{actual_class}_{image_path.stem}.jpg")
    (output / "sample_predictions.json").write_text(json.dumps(records, indent=2) + "\n", encoding="utf-8")
    return records


def main() -> None:
    parser = argparse.ArgumentParser(description="Validate and train the YAML-configured SmartRecycle YOLO detector")
    parser.add_argument("--source", type=Path, default=Path("dataset/prepared"))
    parser.add_argument("--data", type=Path, default=Path("dataset_versions/cleaned_v2_30epoch/data.yaml"))
    parser.add_argument("--source-checkpoint", type=Path, default=Path("models/best.pt"))
    parser.add_argument("--pretrained", type=Path, default=Path("yolo11n.pt"))
    parser.add_argument("--epochs", type=int, default=30)
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--batch", type=int, default=8)
    parser.add_argument("--audit-only", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--automated-review-report", type=Path)
    parser.add_argument("--output-dir", type=Path)
    args = parser.parse_args()

    data_yaml = args.data / "data.yaml" if args.data.is_dir() else args.data
    _, class_names, dataset_root, validation = validate_dataset_for_training(data_yaml)
    class_count = len(class_names)

    if args.audit_only:
        if not args.source_checkpoint.is_file():
            raise FileNotFoundError(f"Source checkpoint required for source audit: {args.source_checkpoint}")
        source_report, _ = audit_detection_source(args.source, args.source_checkpoint, class_names)
        print(json.dumps(source_report, indent=2))
        return

    if not args.pretrained.is_file():
        raise FileNotFoundError(f"Pretrained detection weights not found: {args.pretrained}")
    automated_review: dict[str, Any] | None = None
    if not args.dry_run and args.automated_review_report is not None:
        if args.output_dir is None:
            raise ValueError("--output-dir is required with --automated-review-report")
        review_path = args.automated_review_report.resolve()
        if not review_path.is_file():
            raise FileNotFoundError(f"Automated review report not found: {review_path}")
        automated_review = json.loads(review_path.read_text(encoding="utf-8"))
        if automated_review.get("automated_review_complete") is not True:
            raise RuntimeError("Automated validation has not completed; refusing training")
        dataset_version = automated_review.get("dataset_version")
        if dataset_version is not None and str(data_yaml.parent.name) != str(dataset_version):
            raise RuntimeError(
                f"Automated review report belongs to dataset version '{dataset_version}', not '{data_yaml.parent.name}'"
            )
        if args.epochs != 30:
            raise ValueError(f"Automated dataset runs require exactly 30 epochs, got {args.epochs}")
        output_dir = args.output_dir.resolve()
        if output_dir.exists():
            raise FileExistsError(f"Refusing to overwrite versioned model output: {output_dir}")
    elif not args.dry_run:
        version_metadata_path = dataset_root / "dataset_version.json"
        if not version_metadata_path.is_file():
            raise RuntimeError(f"Training is blocked: dataset review metadata is missing: {version_metadata_path}")
        version_metadata = json.loads(version_metadata_path.read_text(encoding="utf-8"))
        validation_metadata_path = Path("diagnostic/cleaned_dataset_validation.json")
        if not validation_metadata_path.is_file():
            raise RuntimeError(f"Training is blocked: semantic review validation is missing: {validation_metadata_path}")
        validation_metadata = json.loads(validation_metadata_path.read_text(encoding="utf-8"))
        if (
            version_metadata.get("training_allowed") is not True
            or version_metadata.get("semantic_review_complete") is not True
            or validation_metadata.get("training_allowed") is not True
            or validation_metadata.get("semantic_review_passed") is not True
            or validation_metadata.get("passed_for_training") is not True
        ):
            raise RuntimeError(
                "Training is blocked until human semantic review is complete and both dataset review records approve it"
            )
    if args.epochs <= 0:
        raise ValueError(f"Epoch count must be positive, got {args.epochs}")

    from ultralytics import YOLO
    from ultralytics.nn.tasks import DetectionModel

    initial_model = YOLO(str(args.pretrained), task="detect")
    configured_model = DetectionModel(initial_model.model.yaml, nc=class_count, verbose=False)
    initialized_class_count = int(configured_model.model[-1].nc)
    if initialized_class_count != class_count:
        raise RuntimeError(
            f"Model initialization produced {initialized_class_count} classes; dataset YAML defines {class_count}"
        )

    result = {
        "phase": (
            "dry_run_validation_passed"
            if args.dry_run
            else "automated_validation_passed"
            if automated_review is not None
            else "dataset_validation_passed_training_blocked"
        ),
        "dataset_yaml": str(data_yaml.resolve()),
        "class_count": class_count,
        "class_mapping": class_names,
        "train": validation["train"],
        "val": validation["val"],
        "test_split_used_for_training": False,
        "model_initialized_class_count": initialized_class_count,
        "manual_semantic_approval": False,
        "automated_review_complete": (
            automated_review.get("automated_review_complete", False)
            if automated_review is not None else False
        ),
    }
    print(json.dumps(result, indent=2))
    del configured_model
    if args.dry_run:
        return

    output_dir = (
        args.output_dir.resolve()
        if args.automated_review_report is not None
        else Path("models/smartrecycle_yolo_9class_cleaned_30epoch").resolve()
    )
    run_dir = (
        output_dir / "run"
        if args.automated_review_report is not None
        else Path("runs/detect/smartrecycle_yolo_9class_cleaned_30epoch").resolve()
    )
    best_output = output_dir / "best.pt"
    final_output = output_dir / "last.pt"
    if run_dir.exists() or best_output.exists() or final_output.exists():
        raise FileExistsError("Refusing to overwrite an existing cleaned-data run or checkpoint")

    initial_model.train(
        data=str(data_yaml.resolve()),
        epochs=args.epochs,
        imgsz=args.imgsz,
        batch=args.batch,
        project=str(run_dir.parent),
        name=run_dir.name,
        exist_ok=False,
        pretrained=True,
        device="cpu",
        workers=0,
        seed=42,
        deterministic=True,
        amp=False,
        patience=0,
        fliplr=0.5,
        flipud=0.0,
        degrees=4.0,
        scale=0.35,
        translate=0.05,
        hsv_h=0.01,
        hsv_s=0.3,
        hsv_v=0.2,
        mosaic=0.5,
        close_mosaic=10,
        mixup=0.0,
        copy_paste=0.0,
        plots=True,
        verbose=True,
    )

    best_weights = run_dir / "weights" / "best.pt"
    last_weights = run_dir / "weights" / "last.pt"
    if not best_weights.is_file() or not last_weights.is_file():
        raise FileNotFoundError(f"Training did not produce best and final weights under {run_dir / 'weights'}")
    with (run_dir / "results.csv").open("r", newline="", encoding="utf-8") as file:
        epochs = list(csv.DictReader(file))
    if len(epochs) != args.epochs:
        raise RuntimeError(f"Expected exactly {args.epochs} completed epochs, found {len(epochs)}")
    map_column = next((key for key in epochs[0] if "mAP50-95" in key), None)
    best_epoch = (
        max(
            range(len(epochs)),
            key=lambda index: float(epochs[index].get(map_column, 0) or 0),
        ) + 1
        if map_column is not None else None
    )

    best_model = YOLO(str(best_weights), task="detect")
    actual_names = [best_model.names[index] for index in range(len(best_model.names))]
    if actual_names != class_names:
        raise RuntimeError(f"Trained checkpoint class order mismatch: {actual_names}, expected {class_names}")
    validation_metrics = evaluate_split(best_model, data_yaml, "val", run_dir, args.imgsz, args.batch, class_names)
    test_metrics = evaluate_split(best_model, data_yaml, "test", run_dir, args.imgsz, args.batch, class_names)
    samples = save_test_examples(best_model, data_yaml, run_dir / "test_predictions", args.imgsz, class_names)

    run_report = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "architecture": "YOLO11n object detection",
        "pretrained_weights": str(args.pretrained),
        "epochs_completed": len(epochs),
        "best_epoch_by_validation_map50_95": best_epoch,
        "dataset_yaml": str(data_yaml.resolve()),
        "image_size": args.imgsz,
        "batch_size": args.batch,
        "device": "cpu",
        "class_order": class_names,
        "display_names": {name: display_name(name) for name in class_names},
        "dataset_validation": validation,
        "automated_review_complete": automated_review is not None,
        "semantic_review_complete": False,
        "unresolved_semantics": (
            automated_review.get("review_queue_rows", 0)
            if automated_review is not None else None
        ),
        "last_epoch_losses": {key: float(value) for key, value in epochs[-1].items() if "loss" in key and value},
        "validation": validation_metrics,
        "test": test_metrics,
        "test_sample_images_with_boxes": len(samples),
        "test_samples_without_boxes": sum(not sample["has_boxes"] for sample in samples),
        "weights": {"best": str(best_output), "final": str(final_output)},
        "augmentation": {
            "horizontal_flip": 0.5,
            "vertical_flip": 0.0,
            "rotation_degrees": 4.0,
            "scale": 0.35,
            "translation": 0.05,
            "hsv_h": 0.01,
            "hsv_s": 0.3,
            "hsv_v": 0.2,
            "mosaic": 0.5,
            "close_mosaic_last_epochs": 10,
        },
    }
    (run_dir / "training_report.json").write_text(json.dumps(run_report, indent=2) + "\n", encoding="utf-8")
    shutil.copy2(best_weights, best_output)
    shutil.copy2(last_weights, final_output)
    for artifact_name in ("results.csv", "confusion_matrix.png", "confusion_matrix_normalized.png"):
        artifact_matches = list(run_dir.rglob(artifact_name))
        if artifact_matches:
            shutil.copy2(artifact_matches[0], output_dir / artifact_name)
    print(json.dumps({
        "phase": "detector_training_and_evaluation_complete",
        "best_weights": str(best_output),
        "final_weights": str(final_output),
        "best_epoch_by_validation_map50_95": best_epoch,
        "validation": {key: validation_metrics[key] for key in ("precision", "recall", "map50", "map50_95")},
        "test": {key: test_metrics[key] for key in ("precision", "recall", "map50", "map50_95")},
        "test_samples_without_boxes": run_report["test_samples_without_boxes"],
    }, indent=2))


if __name__ == "__main__":
    main()
