import os
import sys
import json
import urllib.request
import urllib.parse
from pathlib import Path

# Fix Windows console emoji encoding
sys.stdout.reconfigure(encoding="utf-8")

def run_tests():
    base_url = "http://localhost:3000"
    print("=" * 70)
    print("OPENAI VISION & SECURITY VERIFICATION SUITE")
    print("=" * 70)

    # 1. Test GET /api/openai-classify (Health Check & Config Status)
    try:
        req = urllib.request.urlopen(f"{base_url}/api/openai-classify", timeout=10)
        data = json.loads(req.read().decode("utf-8"))
        print(f"\n[PASS] GET /api/openai-classify (Status {req.status})")
        print(f"       Service Configured   : {data.get('is_configured')}")
        print(f"       Configured Model     : {data.get('model')}")
        print(f"       Min Confidence       : {data.get('min_confidence')}")
        print(f"       Fallback Enabled     : {data.get('fallback_enabled')}")
        print(f"       Supported Classes (9): {', '.join(data.get('supported_classes', []))}")
        assert len(data.get('supported_classes', [])) == 9, "Expected exactly 9 supported classes"
    except Exception as e:
        print(f"[FAIL] GET /api/openai-classify failed: {e}")

    # 2. Test POST /api/openai-classify
    sample_img = Path("dataset/valid/images/Cardboard/cardboard1002_jpg.rf.ffb2d0c1603542c561d0aa7695ac2e97.jpg")
    if sample_img.exists():
        boundary = "----WebKitFormBoundaryOpenAITest7MA4"
        body = bytearray()
        body.extend(f"--{boundary}\r\n".encode("utf-8"))
        body.extend(f'Content-Disposition: form-data; name="image"; filename="{sample_img.name}"\r\n'.encode("utf-8"))
        body.extend(b"Content-Type: image/jpeg\r\n\r\n")
        body.extend(sample_img.read_bytes())
        body.extend(b"\r\n")
        body.extend(f"--{boundary}--\r\n".encode("utf-8"))

        req = urllib.request.Request(
            f"{base_url}/api/openai-classify",
            data=body,
            headers={
                "Content-Type": f"multipart/form-data; boundary={boundary}",
                "User-Agent": "Mozilla/5.0"
            }
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                print(f"\n[PASS] POST /api/openai-classify returned 200 OK:")
                print(f"       Predicted Class : {data.get('class')} ({data.get('display_name')})")
                print(f"       Confidence      : {data.get('confidence_percentage')}%")
                print(f"       Material        : {data.get('material')}")
                print(f"       Recyclable      : {data.get('recyclable')}")
                print(f"       Model           : {data.get('model')}")
                print(f"       Reason          : {data.get('reason')}")
        except Exception as e:
            print(f"[FAIL] POST /api/openai-classify failed: {e}")

    # 3. Test Invalid Image Payload (Should return 400 Bad Request)
    boundary = "----WebKitFormBoundaryInvalidImg"
    body = bytearray()
    body.extend(f"--{boundary}\r\n".encode("utf-8"))
    body.extend(f'Content-Disposition: form-data; name="image"; filename="fake.txt"\r\n'.encode("utf-8"))
    body.extend(b"Content-Type: text/plain\r\n\r\n")
    body.extend(b"This is not a real image file content")
    body.extend(b"\r\n")
    body.extend(f"--{boundary}--\r\n".encode("utf-8"))

    req = urllib.request.Request(
        f"{base_url}/api/openai-classify",
        data=body,
        headers={
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "User-Agent": "Mozilla/5.0"
        }
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            print(f"[FAIL] Expected 400 error for invalid image, got status {resp.status}")
    except urllib.error.HTTPError as e:
        err_data = json.loads(e.read().decode("utf-8"))
        print(f"\n[PASS] POST /api/openai-classify rejected invalid non-image payload (Status {e.code}):")
        print(f"       Safe Error Message: '{err_data.get('error')}'")

    # 4. Security Scan: Verify OPENAI_API_KEY does NOT appear in any client-side bundle or NEXT_PUBLIC_*
    print("\n--- SECURITY & LEAK AUDIT ---")
    client_leaks = []
    for search_dir in ["src/components", "src/hooks", "src/app"]:
        for root, dirs, files in os.walk(search_dir):
            if "api" in root:
                continue
            for f in files:
                if f.endswith((".tsx", ".ts", ".js", ".jsx")):
                    full_path = Path(root) / f
                    content = full_path.read_text(encoding="utf-8", errors="ignore")
                    if "process.env.OPENAI_API_KEY" in content or "NEXT_PUBLIC_OPENAI" in content:
                        client_leaks.append(str(full_path))

    if not client_leaks:
        print("[PASS] ZERO client-side references to process.env.OPENAI_API_KEY or NEXT_PUBLIC_OPENAI detected.")
    else:
        print(f"[FAIL] Potential client key references found in: {client_leaks}")

    print("\n" + "=" * 70)
    print("ALL OPENAI VISION & SECURITY CHECKS COMPLETED.")
    print("=" * 70)

if __name__ == "__main__":
    run_tests()
