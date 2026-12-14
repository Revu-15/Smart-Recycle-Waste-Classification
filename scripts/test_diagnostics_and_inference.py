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
    print(f"SMARTRECYCLE INFERENCE & DIAGNOSTICS AUDIT ON {base_url}")
    print("=" * 70)

    # 1. Test GET /api/diagnostics
    try:
        req = urllib.request.urlopen(f"{base_url}/api/diagnostics", timeout=10)
        diag_data = json.loads(req.read().decode("utf-8"))
        print(f"\n[PASS] GET /api/diagnostics (Status {req.status})")
        print(f"       Model Exact Path : {diag_data['model']['exact_path']}")
        print(f"       Model Filename   : {diag_data['model']['filename']}")
        print(f"       Model Exists     : {diag_data['model']['exists']}")
        print(f"       Model Type       : {diag_data['model']['model_type']}")
        print(f"       Number of Classes: {diag_data['model']['number_of_classes']}")
        print(f"       Trained Classes  : {diag_data['model']['trained_classes']}")
        print("\n--- CLASS MAPPING AUDIT (Against User Expected Mapping) ---")
        for item in diag_data['class_mapping_audit']['audit']:
            status_tag = "[MATCH] " if item['status'] == "MATCH" else "[MISMATCH]"
            print(f"   {status_tag} ID {item['class_id']}: Actual='{item['actual_model_name']:<14}' Expected='{item['user_expected_name']:<14}'")
            print(f"            Note: {item['note']}")
    except Exception as e:
        print(f"[FAIL] GET /api/diagnostics failed: {e}")

    # 2. Test POST /api/diagnostics (Raw inspection)
    sample_img = Path("dataset/valid/images/Cardboard/cardboard1002_jpg.rf.ffb2d0c1603542c561d0aa7695ac2e97.jpg")
    if sample_img.exists():
        boundary = "----WebKitFormBoundaryDiagAudit7MA4"
        body = bytearray()
        body.extend(f"--{boundary}\r\n".encode("utf-8"))
        body.extend(f'Content-Disposition: form-data; name="image"; filename="{sample_img.name}"\r\n'.encode("utf-8"))
        body.extend(b"Content-Type: image/jpeg\r\n\r\n")
        body.extend(sample_img.read_bytes())
        body.extend(b"\r\n")
        body.extend(f"--{boundary}\r\n".encode("utf-8"))
        body.extend(b'Content-Disposition: form-data; name="conf"\r\n\r\n')
        body.extend(b"0.10\r\n")
        body.extend(f"--{boundary}--\r\n".encode("utf-8"))

        req = urllib.request.Request(
            f"{base_url}/api/diagnostics",
            data=body,
            headers={
                "Content-Type": f"multipart/form-data; boundary={boundary}",
                "User-Agent": "Mozilla/5.0"
            }
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                print(f"\n[PASS] POST /api/diagnostics (Status {resp.status})")
                print(f"       Raw boxes unfiltered  : {data['evaluation_summary']['raw_boxes_unfiltered_count']}")
                print(f"       Passed std threshold  : {data['evaluation_summary']['passed_standard_threshold']}")
                print(f"       Inference speed (ms)  : {data['evaluation_summary']['inference_speed_ms']}")
                if data.get('standard_pipeline_response'):
                    pred = data['standard_pipeline_response']
                    print(f"       Standard Prediction   : {pred.get('prediction')} ({pred.get('confidence')}%)")
                    print(f"       Material              : {pred.get('material')}")
                    print(f"       Bounding Boxes Count  : {len(pred.get('objects', []))}")
        except Exception as e:
            print(f"[FAIL] POST /api/diagnostics failed: {e}")

    # 3. Test POST /api/predict
    if sample_img.exists():
        boundary = "----WebKitFormBoundaryPredictTest7MA4"
        body = bytearray()
        body.extend(f"--{boundary}\r\n".encode("utf-8"))
        body.extend(f'Content-Disposition: form-data; name="image"; filename="{sample_img.name}"\r\n'.encode("utf-8"))
        body.extend(b"Content-Type: image/jpeg\r\n\r\n")
        body.extend(sample_img.read_bytes())
        body.extend(b"\r\n")
        body.extend(f"--{boundary}--\r\n".encode("utf-8"))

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
                data = json.loads(resp.read().decode("utf-8"))
                print(f"\n[PASS] POST /api/predict (Status {resp.status})")
                print(f"       Prediction            : {data.get('prediction')}")
                print(f"       Confidence            : {data.get('confidence')}%")
                print(f"       Recyclable            : {data.get('recyclable')}")
                print(f"       Contamination Risk    : {data.get('contamination')}")
                print(f"       Recommendation        : {data.get('recommendation')}")
                print(f"       Objects Detected      : {len(data.get('objects', []))}")
                for idx, obj in enumerate(data.get('objects', [])):
                    box = obj.get('boundingBox')
                    print(f"         [{idx+1}] Object: {obj.get('label')} ({obj.get('confidence')}%) Box: {box}")
        except Exception as e:
            print(f"[FAIL] POST /api/predict failed: {e}")

    print("\n" + "=" * 70)
    print("ALL INFERENCE & DIAGNOSTIC TESTS EXECUTED.")
    print("=" * 70)

if __name__ == "__main__":
    run_tests()
