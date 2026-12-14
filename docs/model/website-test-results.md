# Website Inference Mapping Smoke Test

The backend CLI used by the website was run on one held-out image from each class with `models/smartrecycle_9class_5epoch_best.pt`. Each returned class ID and name agreed with the fixed order; all nine selected examples were correct.

| Actual class | Predicted class | Confidence | Status |
| --- | --- | ---: | --- |
| Plastic | Plastic | 99.78% | Correct |
| Glass | Glass | 99.86% | Correct |
| Paper | Paper | 66.24% | Correct |
| Cardboard | Cardboard | 99.85% | Correct |
| Food_Organic | Food & Organic Waste | 99.79% | Correct |
| Textile | Textile | 99.89% | Correct |
| Metal | Metal | 88.91% | Correct |
| E_Waste | E-Waste | 99.99% | Correct |
| Others | Others | 99.63% | Correct |

This is a nine-image smoke test, not an accuracy estimate. The held-out test-set metrics are reported separately in [`evaluation-results.md`](evaluation-results.md), and the per-image actual/predicted/confidence/status records for the full test split are in [`runs/classify/smartrecycle_9class_5epoch/test_predictions.csv`](../../runs/classify/smartrecycle_9class_5epoch/test_predictions.csv).
