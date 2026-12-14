import json
import shutil
from pathlib import Path

CLASSES = [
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

def setup_directories():
    base_dir = Path(".")

    # 1. Create feedback_dataset subfolders
    for cls in CLASSES:
        (base_dir / "feedback_dataset" / cls).mkdir(parents=True, exist_ok=True)
    print("Created feedback_dataset/ subdirectories.")

    # 2. Create hard_examples subfolders
    for cls in CLASSES:
        (base_dir / "hard_examples" / cls).mkdir(parents=True, exist_ok=True)
    print("Created hard_examples/ subdirectories.")

    # 3. Create public/uploads/feedback/
    (base_dir / "public" / "uploads" / "feedback").mkdir(parents=True, exist_ok=True)
    print("Created public/uploads/feedback/ directory.")

    # 4. Create models/waste-model-v1/ directory and metadata
    v1_dir = base_dir / "models" / "waste-model-v1"
    v1_dir.mkdir(parents=True, exist_ok=True)

    src_model = base_dir / "models" / "smartrecycle_yolo_9class_50epoch_best.pt"
    dst_model = v1_dir / "best.pt"
    if src_model.exists() and not dst_model.exists():
        shutil.copy2(src_model, dst_model)
        print(f"Copied {src_model} -> {dst_model}")

    v1_metadata = {
        "model_version": "waste-model-v1",
        "training_date": "2026-09-15T12:00:00Z",
        "dataset_version": "v1.0-baseline",
        "number_of_images": 12400,
        "classes": 9,
        "epochs": 50,
        "precision": 0.884,
        "recall": 0.862,
        "f1_score": 0.873,
        "validation_map50": 0.895,
        "validation_map50_95": 0.682,
        "status": "production",
        "deployed_at": "2026-09-15T12:30:00Z",
        "class_names": {
            "0": "Plastic",
            "1": "Glass",
            "2": "Paper",
            "3": "Cardboard",
            "4": "Food_Organic",
            "5": "Textile",
            "6": "Metal",
            "7": "E_Waste",
            "8": "Others"
        }
    }

    metadata_path = v1_dir / "metadata.json"
    metadata_path.write_text(json.dumps(v1_metadata, indent=2), encoding="utf-8")
    print(f"Written {metadata_path}")

    # 5. Create models/models_registry.json
    registry = {
        "active_production_version": "waste-model-v1",
        "active_production_path": "models/waste-model-v1/best.pt",
        "min_approved_feedback_for_retraining": 100,
        "versions": [
            v1_metadata
        ]
    }
    registry_path = base_dir / "models" / "models_registry.json"
    registry_path.write_text(json.dumps(registry, indent=2), encoding="utf-8")
    print(f"Written {registry_path}")

if __name__ == "__main__":
    setup_directories()
