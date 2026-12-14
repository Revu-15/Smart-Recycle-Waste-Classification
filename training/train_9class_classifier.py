from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import random
import shutil
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont, ImageOps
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
FOLDER_NAMES = {index: f"{index:02d}_{name}" for index, name in enumerate(CLASS_ORDER)}
FOLDER_TO_CLASS = {folder: CLASS_ORDER[index] for index, folder in FOLDER_NAMES.items()}
SUPPORTED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp", ".tif", ".tiff"}
FOLDER_ALIASES = {
    "plastic": "Plastic",
    "plasticwaste": "Plastic",
    "glass": "Glass",
    "paper": "Paper",
    "cardboard": "Cardboard",
    "foodorganic": "Food_Organic",
    "foodorganics": "Food_Organic",
    "foodandorganicwaste": "Food_Organic",
    "textile": "Textile",
    "textilewaste": "Textile",
    "metal": "Metal",
    "ewaste": "E_Waste",
    "others": "Others",
    "other": "Others",
}


def compact_name(value: str) -> str:
    return "".join(character.lower() for character in value if character.isalnum())


def canonical_class(folder_name: str) -> str | None:
    return FOLDER_ALIASES.get(compact_name(folder_name))


def image_is_readable(path: Path) -> tuple[bool, str | None]:
    try:
        with Image.open(path) as image:
            image.verify()
        with Image.open(path) as image:
            image.load()
        return True, None
    except Exception as error:
        return False, f"{type(error).__name__}: {error}"


def audit_source(source: Path) -> tuple[dict[str, list[Path]], dict[str, Any]]:
    if not source.is_dir():
        raise FileNotFoundError(f"Class-folder image source does not exist: {source}")

    split_dirs = sorted(path for path in source.iterdir() if path.is_dir())
    actual_splits = {path.name.lower() for path in split_dirs}
    if actual_splits != {"train", "val", "test"}:
        raise ValueError(
            "Expected source image folders train/, val/, and test/; found "
            f"{sorted(actual_splits)}"
        )

    source_files: dict[str, list[Path]] = {name: [] for name in CLASS_ORDER}
    counts_by_original_folder: Counter[str] = Counter()
    unsupported: list[str] = []
    corrupt: list[dict[str, str]] = []
    unexpected: list[str] = []
    unassigned: list[str] = []
    hashes: dict[str, list[tuple[str, Path]]] = defaultdict(list)

    for split_dir in split_dirs:
        for path in sorted(split_dir.iterdir()):
            if not path.is_dir():
                if path.is_file():
                    unassigned.append(str(path))
                continue

            class_name = canonical_class(path.name)
            if class_name is None:
                unexpected.append(str(path))
                continue

            nested_dirs = [child for child in path.iterdir() if child.is_dir()]
            unexpected.extend(str(child) for child in nested_dirs)
            for image_path in sorted(child for child in path.iterdir() if child.is_file()):
                if image_path.suffix.lower() not in SUPPORTED_EXTENSIONS:
                    unsupported.append(str(image_path))
                    continue
                readable, reason = image_is_readable(image_path)
                if not readable:
                    corrupt.append({"path": str(image_path), "reason": reason or "Unreadable image"})
                    continue

                digest = hashlib.sha256(image_path.read_bytes()).hexdigest()
                source_files[class_name].append(image_path)
                counts_by_original_folder[path.name] += 1
                hashes[digest].append((class_name, image_path))

    if unexpected or unassigned:
        raise ValueError(
            "Unexpected folders/files found; refusing to infer classes or discard data. "
            f"Unexpected folders: {unexpected[:30]}; unassigned files: {unassigned[:30]}"
        )

    conflicting_duplicates = [
        {"sha256": digest, "classes": sorted({class_name for class_name, _ in entries})}
        for digest, entries in hashes.items()
        if len({class_name for class_name, _ in entries}) > 1
    ]
    if conflicting_duplicates:
        raise ValueError(
            "Byte-identical images appear in different classes; resolve these labels before training: "
            f"{conflicting_duplicates[:20]}"
        )

    missing_classes = [name for name in CLASS_ORDER if not source_files[name]]
    if missing_classes:
        raise ValueError(f"Required classes have no readable images: {missing_classes}")

    unique_files: dict[str, list[Path]] = {name: [] for name in CLASS_ORDER}
    duplicate_groups: list[dict[str, Any]] = []
    cross_split_duplicate_groups = 0
    for digest, entries in hashes.items():
        class_name = entries[0][0]
        chosen = min((path for _, path in entries), key=lambda path: str(path).lower())
        unique_files[class_name].append(chosen)
        if len(entries) > 1:
            original_splits = sorted({path.parent.parent.name for _, path in entries})
            cross_split_duplicate_groups += int(len(original_splits) > 1)
            duplicate_groups.append({
                "sha256": digest,
                "class": class_name,
                "kept": str(chosen),
                "duplicates": [str(path) for _, path in entries if path != chosen],
                "source_splits": original_splits,
            })

    class_counts = {
        name: {
            "readable_source_images": len(source_files[name]),
            "unique_images": len(unique_files[name]),
        }
        for name in CLASS_ORDER
    }
    report = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "source_images": str(source.resolve()),
        "labels_used": False,
        "class_order": CLASS_ORDER,
        "folder_mapping": FOLDER_ALIASES,
        "counts_by_original_folder": dict(sorted(counts_by_original_folder.items())),
        "classes": class_counts,
        "total_readable_images": sum(len(files) for files in source_files.values()),
        "total_unique_images": sum(len(files) for files in unique_files.values()),
        "duplicate_copies_removed": sum(len(group["duplicates"]) for group in duplicate_groups),
        "duplicate_groups": duplicate_groups,
        "cross_split_duplicate_groups_in_source": cross_split_duplicate_groups,
        "corrupted_images": corrupt,
        "unsupported_files": unsupported,
        "unexpected_folders": unexpected,
        "unassigned_files": unassigned,
        "source_image_extensions": sorted({Path(path).suffix.lower() for files in source_files.values() for path in map(str, files)}),
    }
    return unique_files, report


def make_splits(files_by_class: dict[str, list[Path]], seed: int) -> dict[str, dict[str, list[Path]]]:
    splits = {split: {name: [] for name in CLASS_ORDER} for split in ("train", "val", "test")}
    for class_id, class_name in enumerate(CLASS_ORDER):
        images = list(files_by_class[class_name])
        random.Random(seed + class_id).shuffle(images)
        test_count = max(1, round(len(images) * 0.1))
        val_count = max(1, round(len(images) * 0.1))
        train_count = len(images) - test_count - val_count
        if train_count < 1:
            raise ValueError(f"Class {class_name} needs at least three unique readable images")
        splits["train"][class_name] = images[:train_count]
        splits["val"][class_name] = images[train_count:train_count + val_count]
        splits["test"][class_name] = images[train_count + val_count:]
    return splits


def write_yaml_config(path: Path, dataset_path: Path) -> None:
    lines = [
        f"path: {dataset_path.resolve().as_posix()}",
        "train: train",
        "val: val",
        "test: test",
        "task: classify",
        "nc: 9",
        "names:",
    ]
    lines.extend(f"  {index}: {name}" for index, name in enumerate(CLASS_ORDER))
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def prepare_dataset(source: Path, output: Path, seed: int) -> dict[str, Any]:
    files_by_class, report = audit_source(source)
    splits = make_splits(files_by_class, seed)
    if output.exists():
        raise FileExistsError(f"Refusing to overwrite existing prepared dataset: {output}")
    staging = output.with_name(f"{output.name}.staging")
    if staging.exists():
        raise FileExistsError(f"Refusing to overwrite existing staging folder: {staging}")

    try:
        staging.mkdir(parents=True)
        split_counts: dict[str, dict[str, int]] = {}
        for split_name, classes in splits.items():
            split_counts[split_name] = {}
            for class_name, files in classes.items():
                class_dir = staging / split_name / FOLDER_NAMES[CLASS_ORDER.index(class_name)]
                class_dir.mkdir(parents=True)
                split_counts[split_name][class_name] = len(files)
                for source_file in files:
                    digest = hashlib.sha256(source_file.read_bytes()).hexdigest()[:16]
                    target = class_dir / f"{digest}_{source_file.name}"
                    shutil.copy2(source_file, target)

        mapping = {
            str(index): {
                "class_name": name,
                "display_name": DISPLAY_NAMES[name],
                "training_folder": FOLDER_NAMES[index],
            }
            for index, name in enumerate(CLASS_ORDER)
        }
        (staging / "class_mapping.json").write_text(json.dumps(mapping, indent=2) + "\n", encoding="utf-8")
        write_yaml_config(staging / "dataset.yaml", staging)
        report.update({
            "seed": seed,
            "split_ratios": {"train": 0.8, "val": 0.1, "test": 0.1},
            "split_counts": split_counts,
            "split_totals": {split: sum(counts.values()) for split, counts in split_counts.items()},
            "split_total": sum(sum(counts.values()) for counts in split_counts.values()),
            "class_imbalance_max_min_ratio": round(
                max(report["classes"][name]["unique_images"] for name in CLASS_ORDER)
                / min(report["classes"][name]["unique_images"] for name in CLASS_ORDER), 4
            ),
        })
        (staging / "dataset_audit.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        staging.rename(output)
        return report
    except Exception:
        if staging.exists():
            shutil.rmtree(staging)
        raise


def load_prepared_dataset(source: Path, dataset_path: Path) -> dict[str, Any]:
    audit_path = dataset_path / "dataset_audit.json"
    mapping_path = dataset_path / "class_mapping.json"
    if not audit_path.is_file() or not mapping_path.is_file():
        raise FileNotFoundError(f"Prepared dataset is missing its audit or class mapping: {dataset_path}")

    report = json.loads(audit_path.read_text(encoding="utf-8"))
    mapping = json.loads(mapping_path.read_text(encoding="utf-8"))
    expected_names = {
        str(index): {
            "class_name": name,
            "display_name": DISPLAY_NAMES[name],
            "training_folder": FOLDER_NAMES[index],
        }
        for index, name in enumerate(CLASS_ORDER)
    }
    if mapping != expected_names or report.get("class_order") != CLASS_ORDER:
        raise ValueError("Prepared dataset class mapping/order does not match the required nine classes")
    if Path(report.get("source_images", "")).resolve() != source.resolve():
        raise ValueError("Prepared dataset was built from a different image source")

    for split in ("train", "val", "test"):
        split_path = dataset_path / split
        actual_folders = sorted(path.name for path in split_path.iterdir() if path.is_dir())
        if actual_folders != sorted(FOLDER_NAMES.values()):
            raise ValueError(f"Prepared {split} split has an unexpected class folder set: {actual_folders}")

    if report.get("split_total") != sum(report.get("split_totals", {}).values()):
        raise ValueError("Prepared dataset split totals do not match the audit report")
    return report


def expected_model_names(names: dict[int, str] | list[str]) -> bool:
    values = [names[index] if isinstance(names, dict) else names[index] for index in range(len(CLASS_ORDER))]
    return values == [FOLDER_NAMES[index] for index in range(len(CLASS_ORDER))]


def predict_split(model: YOLO, dataset_path: Path, split: str, imgsz: int, batch: int, device: str) -> list[dict[str, Any]]:
    predictions: list[dict[str, Any]] = []
    for true_class in CLASS_ORDER:
        source = dataset_path / split / FOLDER_NAMES[CLASS_ORDER.index(true_class)]
        for result in model.predict(
            source=str(source),
            imgsz=imgsz,
            batch=batch,
            device=device,
            stream=True,
            verbose=False,
        ):
            if result.probs is None:
                raise RuntimeError(f"Classification probabilities missing for {result.path}")
            raw_names = result.names
            if not expected_model_names(raw_names):
                raise RuntimeError(f"Model class order mismatch: {raw_names}")
            predicted_id = int(result.probs.top1)
            class_name = CLASS_ORDER[predicted_id]
            probabilities = result.probs.data.detach().cpu().tolist()
            top_ids = sorted(range(len(probabilities)), key=probabilities.__getitem__, reverse=True)[:5]
            predictions.append({
                "image": str(Path(result.path).resolve()),
                "actual_class": true_class,
                "predicted_class": class_name,
                "actual_display_name": DISPLAY_NAMES[true_class],
                "predicted_display_name": DISPLAY_NAMES[class_name],
                "confidence": round(float(probabilities[predicted_id]), 6),
                "correct": class_name == true_class,
                "alternatives": [
                    {"class_id": class_id, "class_name": CLASS_ORDER[class_id], "display_name": DISPLAY_NAMES[CLASS_ORDER[class_id]], "confidence": round(float(probabilities[class_id]), 6)}
                    for class_id in top_ids
                ],
                "true_class_probability": max(float(probabilities[CLASS_ORDER.index(true_class)]), 1e-12),
            })
    return predictions


def calculate_metrics(predictions: list[dict[str, Any]]) -> dict[str, Any]:
    matrix = [[0 for _ in CLASS_ORDER] for _ in CLASS_ORDER]
    for item in predictions:
        matrix[CLASS_ORDER.index(item["actual_class"])][CLASS_ORDER.index(item["predicted_class"])] += 1

    total = len(predictions)
    correct = sum(matrix[index][index] for index in range(len(CLASS_ORDER)))
    per_class: dict[str, Any] = {}
    precision_values: list[float] = []
    recall_values: list[float] = []
    f1_values: list[float] = []
    for index, class_name in enumerate(CLASS_ORDER):
        true_positive = matrix[index][index]
        false_positive = sum(matrix[row][index] for row in range(len(CLASS_ORDER))) - true_positive
        false_negative = sum(matrix[index]) - true_positive
        precision = true_positive / (true_positive + false_positive) if true_positive + false_positive else 0.0
        recall = true_positive / (true_positive + false_negative) if true_positive + false_negative else 0.0
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        precision_values.append(precision)
        recall_values.append(recall)
        f1_values.append(f1)
        per_class[class_name] = {
            "display_name": DISPLAY_NAMES[class_name],
            "support": sum(matrix[index]),
            "precision": round(precision, 6),
            "recall": round(recall, 6),
            "f1": round(f1, 6),
        }

    confusion_pairs = []
    for actual_id, row in enumerate(matrix):
        for predicted_id, count in enumerate(row):
            if actual_id != predicted_id and count:
                confusion_pairs.append({
                    "actual_class": CLASS_ORDER[actual_id],
                    "predicted_class": CLASS_ORDER[predicted_id],
                    "count": count,
                })
    confusion_pairs.sort(key=lambda item: item["count"], reverse=True)

    return {
        "sample_count": total,
        "accuracy": round(correct / total, 6) if total else 0.0,
        "precision_macro": round(sum(precision_values) / len(CLASS_ORDER), 6),
        "recall_macro": round(sum(recall_values) / len(CLASS_ORDER), 6),
        "f1_macro": round(sum(f1_values) / len(CLASS_ORDER), 6),
        "precision_weighted": round(sum(per_class[name]["precision"] * per_class[name]["support"] for name in CLASS_ORDER) / total, 6) if total else 0.0,
        "recall_weighted": round(correct / total, 6) if total else 0.0,
        "f1_weighted": round(sum(per_class[name]["f1"] * per_class[name]["support"] for name in CLASS_ORDER) / total, 6) if total else 0.0,
        "per_class": per_class,
        "confusion_matrix_labels": CLASS_ORDER,
        "confusion_matrix": matrix,
        "most_common_misclassifications": confusion_pairs[:20],
        "map": None,
        "map_note": "Not applicable: this is image classification, not object detection.",
    }


def write_confusion_matrix_png(path: Path, metrics: dict[str, Any]) -> None:
    import matplotlib.pyplot as plt

    matrix = metrics["confusion_matrix"]
    figure, axis = plt.subplots(figsize=(10, 8))
    image = axis.imshow(matrix, cmap="Blues")
    figure.colorbar(image, ax=axis)
    axis.set_xticks(range(len(CLASS_ORDER)), [DISPLAY_NAMES[name] for name in CLASS_ORDER], rotation=45, ha="right")
    axis.set_yticks(range(len(CLASS_ORDER)), [DISPLAY_NAMES[name] for name in CLASS_ORDER])
    axis.set_xlabel("Predicted class")
    axis.set_ylabel("Actual class")
    axis.set_title("SmartRecycle 9-Class Test Confusion Matrix")
    threshold = max(max(row) for row in matrix) / 2 if matrix else 0
    for row_index, row in enumerate(matrix):
        for col_index, count in enumerate(row):
            axis.text(col_index, row_index, str(count), ha="center", va="center", color="white" if count > threshold else "black", fontsize=8)
    figure.tight_layout()
    figure.savefig(path, dpi=160)
    plt.close(figure)


def write_contact_sheet(path: Path, examples: list[dict[str, Any]]) -> None:
    tile_width, image_height, label_height = 220, 150, 48
    columns = 5
    rows = math.ceil(len(examples) / columns)
    sheet = Image.new("RGB", (columns * tile_width, rows * (image_height + label_height)), "white")
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.load_default()
    for index, item in enumerate(examples):
        image = Image.open(item["image"]).convert("RGB")
        image = ImageOps.contain(image, (tile_width - 12, image_height - 8))
        x = (index % columns) * tile_width
        y = (index // columns) * (image_height + label_height)
        sheet.paste(image, (x + (tile_width - image.width) // 2, y + (image_height - image.height) // 2))
        status = "correct" if item["correct"] else "incorrect"
        caption = f"Actual: {item['actual_display_name']}\nPredicted: {item['predicted_display_name']} ({item['confidence']:.1%}) {status}"
        draw.multiline_text((x + 6, y + image_height), caption, fill="black", font=font, spacing=3)
    sheet.save(path)


def evaluate_and_save(model: YOLO, dataset_path: Path, run_dir: Path, imgsz: int, batch: int, device: str) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    all_metrics: dict[str, Any] = {}
    all_predictions: dict[str, list[dict[str, Any]]] = {}
    for split in ("val", "test"):
        predictions = predict_split(model, dataset_path, split, imgsz, batch, device)
        metrics = calculate_metrics(predictions)
        metrics["cross_entropy_loss"] = round(
            sum(-math.log(item["true_class_probability"]) for item in predictions) / len(predictions), 6
        ) if predictions else None
        all_metrics[split] = metrics
        all_predictions[split] = predictions

    training_csv = run_dir / "results.csv"
    training_loss = None
    validation_loss = None
    if training_csv.exists():
        with training_csv.open("r", newline="", encoding="utf-8") as file:
            rows = list(csv.DictReader(file))
        if rows:
            last_row = rows[-1]
            for key, value in last_row.items():
                if key and "train/loss" in key:
                    training_loss = float(value)
                if key and "val/loss" in key:
                    validation_loss = float(value)

    all_metrics["training_loss_last_epoch"] = training_loss
    all_metrics["validation_loss_last_epoch"] = validation_loss
    (run_dir / "evaluation_metrics.json").write_text(json.dumps(all_metrics, indent=2) + "\n", encoding="utf-8")
    (run_dir / "confusion_matrix.json").write_text(json.dumps({
        "labels": CLASS_ORDER,
        "display_names": [DISPLAY_NAMES[name] for name in CLASS_ORDER],
        "matrix": all_metrics["test"]["confusion_matrix"],
    }, indent=2) + "\n", encoding="utf-8")
    write_confusion_matrix_png(run_dir / "confusion_matrix.png", all_metrics["test"])

    test_predictions = all_predictions["test"]
    with (run_dir / "test_predictions.csv").open("w", newline="", encoding="utf-8") as file:
        fields = ["image", "actual_class", "predicted_class", "actual_display_name", "predicted_display_name", "confidence", "correct"]
        writer = csv.DictWriter(file, fieldnames=fields)
        writer.writeheader()
        writer.writerows({key: item[key] for key in fields} for item in test_predictions)
    (run_dir / "test_predictions.json").write_text(json.dumps(test_predictions, indent=2) + "\n", encoding="utf-8")

    examples = []
    per_class_examples: dict[str, list[dict[str, Any]]] = {name: [] for name in CLASS_ORDER}
    for item in test_predictions:
        if len(per_class_examples[item["actual_class"]]) < 5:
            per_class_examples[item["actual_class"]].append(item)
    for class_name in CLASS_ORDER:
        examples.extend(per_class_examples[class_name])
    (run_dir / "sample_test_predictions.json").write_text(json.dumps(per_class_examples, indent=2) + "\n", encoding="utf-8")
    write_contact_sheet(run_dir / "test_examples.png", examples)
    return all_metrics, test_predictions


def finalize_run(
    dataset_path: Path,
    run_dir: Path,
    dataset_report: dict[str, Any],
    model_name: str,
    epochs: int,
    imgsz: int,
    batch: int,
    device: str,
) -> dict[str, Any]:
    best_weights = run_dir / "weights" / "best.pt"
    last_weights = run_dir / "weights" / "last.pt"
    if not best_weights.is_file() or not last_weights.is_file():
        raise FileNotFoundError(f"Expected both best and final checkpoints in {run_dir / 'weights'}")
    if Path("models/smartrecycle_9class_5epoch_best.pt").exists() or Path("models/smartrecycle_9class_5epoch_last.pt").exists():
        raise FileExistsError("Refusing to overwrite an existing nine-class model artifact")

    model = YOLO(str(best_weights))
    if not expected_model_names(model.names):
        raise RuntimeError(f"Checkpoint class order mismatch: {model.names}")
    metrics, _ = evaluate_and_save(model, dataset_path, run_dir, imgsz, batch, device)
    results_csv = run_dir / "results.csv"
    if not results_csv.is_file():
        raise FileNotFoundError(f"Training results were not found: {results_csv}")
    with results_csv.open("r", newline="", encoding="utf-8") as file:
        result_rows = list(csv.DictReader(file))
    if len(result_rows) != epochs:
        raise RuntimeError(f"Expected {epochs} completed epochs but results contain {len(result_rows)}")

    last_row = result_rows[-1]
    training_loss = next((float(value) for key, value in last_row.items() if key and "train/loss" in key), None)
    validation_loss = next((float(value) for key, value in last_row.items() if key and "val/loss" in key), None)
    metrics["training_loss_last_epoch"] = training_loss
    metrics["validation_loss_last_epoch"] = validation_loss
    (run_dir / "evaluation_metrics.json").write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8")

    best_output = Path("models/smartrecycle_9class_5epoch_best.pt")
    last_output = Path("models/smartrecycle_9class_5epoch_last.pt")
    run_report = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "architecture": "YOLO11n classification",
        "pretrained_weights": model_name,
        "class_order": CLASS_ORDER,
        "display_names": DISPLAY_NAMES,
        "epochs_completed": epochs,
        "image_size": imgsz,
        "batch_size": batch,
        "device": device,
        "augmentation": {
            "horizontal_flip": 0.5,
            "vertical_flip": 0.0,
            "rotation_degrees": 5.0,
            "scale": 0.1,
            "translation": 0.05,
            "hsv_h": 0.01,
            "hsv_s": 0.2,
            "hsv_v": 0.15,
            "random_erasing": 0.05,
        },
        "dataset": dataset_report,
        "metrics": metrics,
        "weights": {"best": str(best_output), "final": str(last_output)},
        "mAP": None,
        "mAP_note": "Not applicable: image classification model.",
    }
    (run_dir / "training_report.json").write_text(json.dumps(run_report, indent=2) + "\n", encoding="utf-8")
    best_output.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(best_weights, best_output)
    shutil.copy2(last_weights, last_output)
    return run_report


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare and train the SmartRecycle 9-class image classifier")
    parser.add_argument("--source", type=Path, default=Path("dataset/cleaned/images"))
    parser.add_argument("--data", type=Path, default=Path("dataset/smartrecycle_9class_5epoch"))
    parser.add_argument("--model", default="yolo11n-cls.pt")
    parser.add_argument("--epochs", type=int, default=5)
    parser.add_argument("--imgsz", type=int, default=224)
    parser.add_argument("--batch", type=int, default=32)
    parser.add_argument("--device", default="cpu")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--audit-only", action="store_true")
    parser.add_argument("--prepare-only", action="store_true")
    parser.add_argument("--finalize-existing", action="store_true")
    args = parser.parse_args()

    model_output = Path("models/smartrecycle_9class_5epoch_best.pt")
    final_output = Path("models/smartrecycle_9class_5epoch_last.pt")
    run_dir = Path("runs/classify/smartrecycle_9class_5epoch").resolve()
    if not args.prepare_only and not args.audit_only and not args.finalize_existing and (model_output.exists() or final_output.exists() or run_dir.exists()):
        raise FileExistsError("Training output already exists; refusing to overwrite model/run artifacts")

    if args.audit_only:
        _, report = audit_source(args.source)
        print(json.dumps(report, indent=2))
        return

    if args.data.exists() and not args.prepare_only:
        report = load_prepared_dataset(args.source, args.data)
    else:
        report = prepare_dataset(args.source, args.data, args.seed)
    print(json.dumps({
        "phase": "dataset_prepared",
        "data": str(args.data),
        "total_unique_images": report["total_unique_images"],
        "split_totals": report["split_totals"],
        "class_counts": {name: report["classes"][name]["unique_images"] for name in CLASS_ORDER},
        "corrupt_images": len(report["corrupted_images"]),
        "unsupported_files": len(report["unsupported_files"]),
        "duplicate_copies_removed": report["duplicate_copies_removed"],
    }, indent=2))
    if args.prepare_only:
        return

    if args.finalize_existing:
        dataset_report = load_prepared_dataset(args.source, args.data)
        run_report = finalize_run(args.data, run_dir, dataset_report, args.model, args.epochs, args.imgsz, args.batch, args.device)
        metrics = run_report["metrics"]
        print(json.dumps({
            "phase": "evaluation_and_artifact_finalization_complete",
            "best_weights": run_report["weights"]["best"],
            "final_weights": run_report["weights"]["final"],
            "val": {key: metrics["val"][key] for key in ("accuracy", "precision_macro", "recall_macro", "f1_macro", "cross_entropy_loss")},
            "test": {key: metrics["test"][key] for key in ("accuracy", "precision_macro", "recall_macro", "f1_macro", "cross_entropy_loss")},
            "training_loss_last_epoch": metrics["training_loss_last_epoch"],
            "validation_loss_last_epoch": metrics["validation_loss_last_epoch"],
        }, indent=2))
        return

    model = YOLO(args.model)
    train_result = model.train(
        data=str(args.data.resolve()),
        epochs=args.epochs,
        imgsz=args.imgsz,
        batch=args.batch,
        project=str(run_dir.parent),
        name=run_dir.name,
        exist_ok=False,
        pretrained=True,
        device=args.device,
        workers=0,
        seed=args.seed,
        patience=0,
        fliplr=0.5,
        flipud=0.0,
        degrees=5.0,
        scale=0.1,
        translate=0.05,
        hsv_h=0.01,
        hsv_s=0.2,
        hsv_v=0.15,
        erasing=0.05,
        plots=True,
        verbose=True,
    )
    best_weights = run_dir / "weights" / "best.pt"
    last_weights = run_dir / "weights" / "last.pt"
    if not best_weights.is_file() or not last_weights.is_file():
        raise FileNotFoundError(f"Training finished without both best and final weights in {run_dir / 'weights'}")

    best_model = YOLO(str(best_weights))
    metrics, _ = evaluate_and_save(best_model, args.data, run_dir, args.imgsz, args.batch, args.device)
    run_report = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "architecture": "YOLO11n classification",
        "pretrained_weights": args.model,
        "class_order": CLASS_ORDER,
        "display_names": DISPLAY_NAMES,
        "epochs_requested": args.epochs,
        "image_size": args.imgsz,
        "batch_size": args.batch,
        "device": args.device,
        "augmentation": {
            "horizontal_flip": 0.5,
            "vertical_flip": 0.0,
            "rotation_degrees": 5,
            "scale": 0.1,
            "translation": 0.05,
            "hsv_h": 0.01,
            "hsv_s": 0.2,
            "hsv_v": 0.15,
            "random_erasing": 0.05,
        },
        "dataset": report,
        "metrics": metrics,
        "weights": {"best": str(model_output), "final": str(final_output)},
        "mAP": None,
        "mAP_note": "Not applicable: image classification model.",
    }
    (run_dir / "training_report.json").write_text(json.dumps(run_report, indent=2) + "\n", encoding="utf-8")

    model_output.parent.mkdir(parents=True, exist_ok=True)
    if model_output.exists() or final_output.exists():
        raise FileExistsError("Refusing to overwrite an existing 9-class model artifact")
    shutil.copy2(best_weights, model_output)
    shutil.copy2(last_weights, final_output)
    print(json.dumps({
        "phase": "training_and_evaluation_complete",
        "best_weights": str(model_output),
        "final_weights": str(final_output),
        "val": {key: metrics["val"][key] for key in ("accuracy", "precision_macro", "recall_macro", "f1_macro", "cross_entropy_loss")},
        "test": {key: metrics["test"][key] for key in ("accuracy", "precision_macro", "recall_macro", "f1_macro", "cross_entropy_loss")},
        "training_loss_last_epoch": metrics["training_loss_last_epoch"],
        "validation_loss_last_epoch": metrics["validation_loss_last_epoch"],
    }, indent=2))


if __name__ == "__main__":
    main()
