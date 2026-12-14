import urllib.request
import json
import os
from pathlib import Path

def test_api():
    base_url = "http://localhost:3000"
    print("Testing SmartRecycle Web Endpoints on", base_url)
    print("=" * 60)

    # 1. Categories
    try:
        req = urllib.request.urlopen(f"{base_url}/api/categories")
        data = json.loads(req.read().decode())
        print(f"[OK] /api/categories ({req.status}): {len(data)} categories loaded.")
        for item in data:
            print(f"   {item['id']:<15} -> {item['name']:<15} ({item['recyclingMethod'][:35]}...)")
    except Exception as e:
        print("[FAIL] /api/categories failed:", e)

    # 2. Statistics
    try:
        req = urllib.request.urlopen(f"{base_url}/api/statistics")
        data = json.loads(req.read().decode())
        print(f"\n[OK] /api/statistics ({req.status}):")
        print(f"   Total Predictions: {data.get('totalPredictions')}")
        print(f"   Average Confidence: {data.get('averageConfidence')}%")
        print(f"   Most Common Waste: {data.get('mostCommonWaste')}")
        print(f"   Waste Distribution: {data.get('wasteDistribution')}")
    except Exception as e:
        print("[FAIL] /api/statistics failed:", e)

    # 3. History
    try:
        req = urllib.request.urlopen(f"{base_url}/api/history?limit=5")
        data = json.loads(req.read().decode())
        print(f"\n[OK] /api/history ({req.status}): {len(data)} recent records.")
        for rec in data[:3]:
            print(f"   - {rec.get('predictedLabel')} (conf: {rec.get('confidence')}%, recyclable: {rec.get('recyclable')})")
    except Exception as e:
        print("[FAIL] /api/history failed:", e)

    print("\n" + "=" * 60)
    print("API Endpoint Validation Completed.")

if __name__ == "__main__":
    test_api()
