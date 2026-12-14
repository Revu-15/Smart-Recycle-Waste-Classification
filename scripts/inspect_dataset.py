#!/usr/bin/env python3
"""
Dataset inspection script to understand current structure and classes.
"""

import os
import sys
from pathlib import Path
from collections import defaultdict, Counter
import json

def inspect_dataset(dataset_root="dataset/prepared"):
    dataset_root = Path(dataset_root)
    
    print("=" * 80)
    print("DATASET INVENTORY AND INSPECTION")
    print("=" * 80)
    
    # Check directories
    splits = ['train', 'val', 'test']
    inventory = {}
    
    for split in splits:
        images_dir = dataset_root / "images" / split
        labels_dir = dataset_root / "labels" / split
        
        image_files = []
        label_files = []
        
        if images_dir.exists():
            image_files = list(images_dir.rglob("*.*"))
            image_files = [f for f in image_files if f.is_file() and f.suffix.lower() in ['.jpg', '.jpeg', '.png', '.bmp']]
        
        if labels_dir.exists():
            label_files = list(labels_dir.rglob("*.txt"))
        
        print(f"\n{split.upper()} Split:")
        print(f"  Images: {len(image_files)}")
        print(f"  Labels: {len(label_files)}")
        
        inventory[split] = {
            'images': len(image_files),
            'labels': len(label_files),
            'image_files': sorted([f.name for f in image_files[:5]]),
            'label_files': sorted([f.name for f in label_files[:5]])
        }
    
    # Analyze class distribution from label files
    print("\n" + "=" * 80)
    print("CLASS DISTRIBUTION ANALYSIS")
    print("=" * 80)
    
    class_counts = Counter()
    invalid_labels = []
    empty_labels = []
    
    for split in splits:
        labels_dir = dataset_root / "labels" / split
        if not labels_dir.exists():
            continue
        
        print(f"\n{split.upper()} Labels:")
        split_classes = Counter()
        
        for label_file in sorted(labels_dir.rglob("*.txt")):
            try:
                with open(label_file, 'r') as f:
                    lines = f.readlines()
                
                if not lines:
                    empty_labels.append(str(label_file))
                    continue
                
                for line in lines:
                    parts = line.strip().split()
                    if parts:
                        try:
                            class_id = int(parts[0])
                            split_classes[class_id] += 1
                            class_counts[class_id] += 1
                        except (ValueError, IndexError):
                            invalid_labels.append((str(label_file), line.strip()))
            except Exception as e:
                print(f"  Error reading {label_file}: {e}")
        
        for class_id in sorted(split_classes.keys()):
            print(f"  Class {class_id}: {split_classes[class_id]} annotations")
    
    print("\n" + "=" * 80)
    print("OVERALL STATISTICS")
    print("=" * 80)
    print(f"\nTotal unique classes: {len(class_counts)}")
    print(f"Class IDs found: {sorted(class_counts.keys())}")
    print(f"Empty label files: {len(empty_labels)}")
    print(f"Invalid label entries: {len(invalid_labels)}")
    
    if class_counts:
        print(f"\nTotal annotations across all splits: {sum(class_counts.values())}")
        print("\nClass distribution:")
        for class_id in sorted(class_counts.keys()):
            count = class_counts[class_id]
            pct = 100 * count / sum(class_counts.values())
            print(f"  Class {class_id}: {count:5d} ({pct:5.1f}%)")
    
    # List sample paths
    print("\n" + "=" * 80)
    print("SAMPLE FILES")
    print("=" * 80)
    for split in splits:
        images_dir = dataset_root / "images" / split
        if images_dir.exists():
            sample_images = list(images_dir.rglob("*.jpg"))[:3]
            if sample_images:
                print(f"\n{split.upper()} images (sample):")
                for img in sample_images:
                    print(f"  {img}")
    
    # Check data.yaml
    print("\n" + "=" * 80)
    print("EXISTING data.yaml FILES")
    print("=" * 80)
    
    data_yaml_files = list(dataset_root.rglob("data.yaml"))
    for yaml_file in data_yaml_files:
        print(f"\n{yaml_file}:")
        with open(yaml_file, 'r') as f:
            print(f.read())

if __name__ == "__main__":
    inspect_dataset()
