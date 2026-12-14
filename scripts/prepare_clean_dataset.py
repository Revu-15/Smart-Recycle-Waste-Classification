from __future__ import annotations

import argparse
import hashlib
import shutil
from pathlib import Path

import yaml


IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
SPLITS = ("train", "val", "test")


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def link_or_copy(source: Path, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    try:
        target.hardlink_to(source)
    except OSError:
        shutil.copy2(source, target)


def find_label(label_root: Path, relative_image: Path) -> Path | None:
    nested = (label_root / relative_image).with_suffix(".txt")
    if nested.exists():
        return nested
    flat = label_root / f"{relative_image.stem}.txt"
    return flat if flat.exists() else None


def main() -> None:
    parser = argparse.ArgumentParser(description="Create a deduplicated, annotated YOLO dataset copy.")
    parser.add_argument("--source", type=Path, default=Path("dataset"))
    parser.add_argument("--output", type=Path, default=Path("dataset/cleaned"))
    args = parser.parse_args()

    source = args.source.resolve()
    output = args.output.resolve()
    config = yaml.safe_load((source / "dataset.yaml").read_text(encoding="utf-8"))
    configured_names = config["names"]
    names = [configured_names[index] for index in sorted(configured_names) if index < 6]

    if output.exists():
        shutil.rmtree(output)

    seen_hashes: set[str] = set()
    summary: dict[str, dict[str, int]] = {}

    for split in SPLITS:
        image_root = source / "images" / split
        label_root = source / "labels" / split
        copied = 0
        skipped_missing_label = 0
        skipped_duplicate = 0

        for image in sorted(image_root.rglob("*")):
            if not image.is_file() or image.suffix.lower() not in IMAGE_EXTENSIONS:
                continue

            relative = image.relative_to(image_root)
            label = find_label(label_root, relative)
            if label is None:
                skipped_missing_label += 1
                continue

            digest = sha256(image)
            if digest in seen_hashes:
                skipped_duplicate += 1
                continue
            seen_hashes.add(digest)

            link_or_copy(image, output / "images" / split / relative)
            link_or_copy(label, (output / "labels" / split / relative).with_suffix(".txt"))
            copied += 1

        summary[split] = {
            "images": copied,
            "skipped_missing_label": skipped_missing_label,
            "skipped_duplicate": skipped_duplicate,
        }

    output_relative_to_cwd = output.relative_to(Path.cwd())
    dataset_yaml = {
        "path": output_relative_to_cwd.as_posix(),
        "train": "images/train",
        "val": "images/val",
        "test": "images/test",
        "nc": len(names),
        "names": {index: name for index, name in enumerate(names)},
    }
    (output / "dataset.yaml").parent.mkdir(parents=True, exist_ok=True)
    (output / "dataset.yaml").write_text(yaml.safe_dump(dataset_yaml, sort_keys=False), encoding="utf-8")

    print({"classes": names, "unique_images": len(seen_hashes), "splits": summary})


if __name__ == "__main__":
    main()