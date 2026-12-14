# SmartRecycle Nine-Class Evaluation Results

## Run

- Architecture: YOLO11n image classification
- Pretrained weights: `yolo11n-cls.pt`
- Epochs: 5
- Image size: 224
- Batch size: 32
- Device: CPU
- Training loss (final epoch): 0.15882
- Validation loss (final epoch): 0.17372
- mAP: Not applicable to image classification

## Dataset

The source was `dataset/cleaned/images`; class-folder names establish labels and adjacent text label files were not used. Audit: 8,662 readable images, 8,538 unique after removing 124 exact duplicate copies; one corrupt image and one unsupported archive were excluded and reported. Fresh seeded splits contain 6,830 train, 854 validation, and 854 test images, with no cross-split exact duplicates.

| Class | Source images | Unique images |
| --- | ---: | ---: |
| Plastic | 636 | 636 |
| Glass | 1,207 | 1,207 |
| Paper | 673 | 673 |
| Cardboard | 1,032 | 1,032 |
| Food_Organic | 1,042 | 1,042 |
| Textile | 884 | 884 |
| Metal | 683 | 683 |
| E_Waste | 1,911 | 1,886 |
| Others | 594 | 495 |

## Aggregate Metrics

| Metric | Validation | Test |
| --- | ---: | ---: |
| Accuracy | 94.03% | 94.85% |
| Macro precision | 92.50% | 93.79% |
| Macro recall | 92.84% | 94.20% |
| Macro F1 | 92.61% | 93.94% |
| Weighted precision | 94.16% | 94.95% |
| Weighted recall | 94.03% | 94.85% |
| Weighted F1 | 94.05% | 94.85% |
| Cross-entropy loss | 0.17488 | 0.16724 |

## Per-Class Test Metrics

| Class | Support | Precision | Recall | F1 |
| --- | ---: | ---: | ---: | ---: |
| Plastic | 64 | 90.77% | 92.19% | 91.47% |
| Glass | 121 | 98.21% | 90.91% | 94.42% |
| Paper | 67 | 92.86% | 97.01% | 94.89% |
| Cardboard | 103 | 96.91% | 91.26% | 94.00% |
| Food_Organic | 104 | 97.17% | 99.04% | 98.10% |
| Textile | 88 | 94.32% | 94.32% | 94.32% |
| Metal | 68 | 86.49% | 94.12% | 90.14% |
| E_Waste | 189 | 97.40% | 98.94% | 98.16% |
| Others | 50 | 90.00% | 90.00% | 90.00% |

## Most Common Test Errors

- Glass → Metal: 6
- Glass → Plastic: 4
- Others → Textile: 4
- Plastic → Paper: 2
- Cardboard → Paper: 2
- Cardboard → Metal: 2
- Cardboard → E-Waste: 2
- Cardboard → Others: 2
- Textile → Food_Organic: 2
- Textile → Others: 2
- Metal → E-Waste: 2

The complete confusion matrix is in [`runs/classify/smartrecycle_9class_5epoch/confusion_matrix.json`](../../runs/classify/smartrecycle_9class_5epoch/confusion_matrix.json) and its plot is [`runs/classify/smartrecycle_9class_5epoch/confusion_matrix.png`](../../runs/classify/smartrecycle_9class_5epoch/confusion_matrix.png). Per-image test predictions and five examples per class are saved beside them. The contact sheet is [`runs/classify/smartrecycle_9class_5epoch/test_examples.png`](../../runs/classify/smartrecycle_9class_5epoch/test_examples.png).

These are measured results on the current held-out split, not a guarantee of production performance. The source is imbalanced and the test set has limited support for some classes.
