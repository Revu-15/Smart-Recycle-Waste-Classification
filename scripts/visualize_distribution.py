import json
from pathlib import Path
import matplotlib.pyplot as plt

class_order = ["Plastic", "Glass", "Paper", "Cardboard", "Food_Organic", "Textile", "Metal", "E_Waste", "Others"]
display_names = {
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
audit_path = Path("dataset/smartrecycle_9class_5epoch/dataset_audit.json")
audit = json.loads(audit_path.read_text(encoding="utf-8"))
class_names = [display_names[name] for name in class_order]
image_counts = [audit["classes"][name]["unique_images"] for name in class_order]

plt.figure(figsize=(12, 6))
colors = ['#10B981', '#3B82F6', '#F59E0B', '#6366F1', '#84CC16', '#14B8A6', '#64748B', '#EF4444', '#6B7280']

bars = plt.bar(class_names, image_counts, color=colors)
plt.title('SmartRecycle Nine-Class Dataset Distribution', fontsize=14, fontweight='bold', pad=15)
plt.xlabel('Waste Category', fontsize=12, fontweight='semibold')
plt.ylabel('Number of Unique Images', fontsize=12, fontweight='semibold')
plt.xticks(rotation=45, ha='right', fontsize=10)
plt.grid(axis='y', linestyle='--', alpha=0.5)

for bar in bars:
    yval = bar.get_height()
    plt.text(bar.get_x() + bar.get_width()/2.0, yval + max(image_counts) * 0.01, f'{int(yval)}', ha='center', va='bottom', fontsize=9, fontweight='bold')

plt.tight_layout()
Path("dataset").mkdir(exist_ok=True)
plt.savefig("dataset/class_distribution.png", dpi=300)
Path("runs").mkdir(exist_ok=True)
plt.savefig("runs/class_distribution.png", dpi=300)
print("Saved class distribution plots to dataset/class_distribution.png and runs/class_distribution.png")
