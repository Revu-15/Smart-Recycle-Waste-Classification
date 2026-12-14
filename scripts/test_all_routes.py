import urllib.request
import urllib.parse
import json
import io
import mimetypes
from pathlib import Path

def test_routes():
    base_url = "http://localhost:3000"
    print("=" * 70)
    print(f"COMPREHENSIVE HTTP ROUTE & API VERIFICATION ON {base_url}")
    print("=" * 70)

    routes = [
        ("/", "Landing Page / Analyzer"),
        ("/dashboard", "Dashboard Page"),
        ("/analytics", "Analytics Page"),
        ("/history", "History Page"),
        ("/admin", "Admin Page"),
        ("/login", "Login Page"),
        ("/api/categories", "Categories API"),
        ("/api/statistics", "Statistics API"),
        ("/api/history", "History API"),
    ]

    all_passed = True

    for path, name in routes:
        url = f"{base_url}{path}"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=10) as resp:
                status = resp.status
                content = resp.read().decode("utf-8", errors="ignore")
                content_len = len(content)
                if status == 200 and content_len > 0:
                    print(f"[PASS] {status} {name:<25} ({path}) - {content_len} bytes")
                else:
                    print(f"[FAIL] {status} {name:<25} ({path})")
                    all_passed = False
        except Exception as e:
            print(f"[ERROR] {name:<25} ({path}) -> {e}")
            all_passed = False

    # Test Image Prediction POST /api/predict with real image
    print("\n" + "-" * 70)
    print("TESTING POST /api/predict (Multipart Form Upload)")
    print("-" * 70)

    test_img = Path("dataset/prepared/images/test/waste_test_000000.jpg")
    if test_img.exists():
        boundary = "----WebKitFormBoundary7MA4YWxkTrZu0gW"
        body = bytearray()
        
        # Add file part
        body.extend(f"--{boundary}\r\n".encode())
        body.extend(f'Content-Disposition: form-data; name="image"; filename="{test_img.name}"\r\n'.encode())
        body.extend(b"Content-Type: image/jpeg\r\n\r\n")
        body.extend(test_img.read_bytes())
        body.extend(b"\r\n")
        body.extend(f"--{boundary}--\r\n".encode())

        req = urllib.request.Request(
            f"{base_url}/api/predict",
            data=body,
            headers={
                "Content-Type": f"multipart/form-data; boundary={boundary}",
                "User-Agent": "Mozilla/5.0"
            }
        )

        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                pred_json = json.loads(resp.read().decode())
                print(f"[PASS] POST /api/predict Status: {resp.status}")
                print(f"       Prediction: {pred_json.get('prediction')}")
                print(f"       Confidence: {pred_json.get('confidence')}%")
                print(f"       Material: {pred_json.get('material')}")
                print(f"       Recyclable: {pred_json.get('recyclable')}")
                print(f"       Recommendation: {pred_json.get('recommendation')}")
                print(f"       Objects detected: {len(pred_json.get('objects', []))}")
        except Exception as e:
            print(f"[FAIL] POST /api/predict failed: {e}")
            all_passed = False
    else:
        print(f"[WARN] Test image {test_img} not found.")

    print("\n" + "=" * 70)
    if all_passed:
        print("ALL WEBSITE ROUTES AND PREDICTION API TESTS PASSED SUCCESSFULLY!")
    else:
        print("SOME TESTS ENCOUNTERED ISSUES.")
    print("=" * 70)

if __name__ == "__main__":
    test_routes()
