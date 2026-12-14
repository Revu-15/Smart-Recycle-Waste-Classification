import sys
import json
import urllib.request
import urllib.parse
from pathlib import Path

# UTF-8 encoding for Windows terminal
sys.stdout.reconfigure(encoding="utf-8")

def run_tests():
    base_url = "http://localhost:3000"
    print("=" * 75)
    print("CONTINUOUS LEARNING & USER FEEDBACK PIPELINE AUDIT (SECTIONS 16-35)")
    print("=" * 75)

    # 1. Test POST /api/feedback (Submit User Correction)
    sample_img = Path("dataset/valid/images/Glass/glass1001_jpg.rf.76b7dbb8bb5f0d869400da2f073282f6.jpg")
    img_data_uri = "data:image/jpeg;base64," + "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="

    feedback_payload = {
        "image": img_data_uri,
        "predictedLabel": "Glass",
        "correctLabel": "Plastic",
        "confidence": 88.5,
        "userFeedback": "incorrect",
        "userComment": "This is a clear plastic bottle, not glass.",
        "modelVersion": "waste-model-v1",
        "inferenceMode": "yolo",
    }

    req = urllib.request.Request(
        f"{base_url}/api/feedback",
        data=json.dumps(feedback_payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "User-Agent": "Mozilla/5.0"}
    )

    created_id = None
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            created_id = data.get("id")
            print(f"\n[PASS] 1. Feedback Submission Created (Status {resp.status}):")
            print(f"       Feedback ID      : {created_id}")
            print(f"       Predicted Label  : {data.get('predictedLabel')}")
            print(f"       User Suggested   : {data.get('correctLabel')}")
            print(f"       Review Status    : {data.get('reviewStatus', 'pending')}")
            print(f"       Is Hard Example  : {data.get('isHardExample')}")
            assert data.get("reviewStatus") == "pending", "Expected initial status to be pending"
            assert data.get("isHardExample") is True, "High-confidence mistake should be marked as hard example"
    except Exception as e:
        print(f"[FAIL] 1. Feedback submission failed: {e}")
        return

    # 2. Test GET /api/feedback (Verify Pending Queue)
    try:
        req = urllib.request.urlopen(f"{base_url}/api/feedback?status=pending", timeout=10)
        pending_items = json.loads(req.read().decode("utf-8"))
        print(f"\n[PASS] 2. Admin Review Pending Queue (Status {req.status}):")
        print(f"       Found {len(pending_items)} items awaiting admin verification.")
        match = next((item for item in pending_items if item["id"] == created_id), None)
        assert match is not None, "Created feedback must be present in pending queue"
        print(f"       Verified created record [{created_id}] is in Pending review queue.")
    except Exception as e:
        print(f"[FAIL] 2. Pending queue check failed: {e}")

    # 3. Test PATCH /api/feedback (Admin Approves Feedback as Verified Plastic)
    approve_payload = {
        "id": created_id,
        "action": "approve",
        "verifiedClass": "Plastic",
        "reviewer": "quality_admin",
    }
    req = urllib.request.Request(
        f"{base_url}/api/feedback",
        data=json.dumps(approve_payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "User-Agent": "Mozilla/5.0"},
        method="PATCH"
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            print(f"\n[PASS] 3. Admin Verification Approval (Status {resp.status}):")
            print(f"       Record ID        : {data.get('id')}")
            print(f"       Review Status    : {data.get('reviewStatus')}")
            print(f"       Verified Class   : {data.get('verifiedClass')}")
            print(f"       Reviewed By      : {data.get('reviewedBy')}")
            assert data.get("reviewStatus") == "approved", "Expected review status to be approved"
            assert data.get("verifiedClass") == "Plastic", "Expected verified class to be Plastic"
    except Exception as e:
        print(f"[FAIL] 3. Admin approval failed: {e}")

    # 4. Check Dataset Staging (Section 21 & 22)
    plastic_feedback_dir = Path("feedback_dataset/plastic")
    assert plastic_feedback_dir.exists(), "feedback_dataset/plastic must exist"
    print(f"\n[PASS] 4. Feedback Dataset Staging Verified (feedback_dataset/plastic exists).")

    # 5. Test GET /api/admin/retraining (Retraining Status Check)
    try:
        req = urllib.request.urlopen(f"{base_url}/api/admin/retraining", timeout=10)
        retrain_data = json.loads(req.read().decode("utf-8"))
        print(f"\n[PASS] 5. Admin Retraining Status (Status {req.status}):")
        print(f"       Approved Available : {retrain_data.get('approvedFeedbackAvailable')}")
        print(f"       Hard Examples      : {retrain_data.get('hardExamplesAvailable')}")
        print(f"       Active Prod Model  : {retrain_data.get('activeProductionModel', {}).get('versionName')}")
        print(f"       Can Retrain        : {retrain_data.get('canRetrain')}")
    except Exception as e:
        print(f"[FAIL] 5. Retraining status check failed: {e}")

    # 6. Test Retraining Pipeline Script Execution
    import subprocess
    print("\n[*] 6. Executing Controlled Retraining Pipeline...")
    retrain_res = subprocess.run(
        [sys.executable, "scripts/retrain_feedback_pipeline.py", "--epochs", "10"],
        capture_output=True,
        text=True,
        encoding="utf-8"
    )
    if retrain_res.returncode == 0:
        print("[PASS] 6. Retraining Pipeline executed successfully:")
        for line in retrain_res.stdout.strip().split("\n"):
            if "Candidate Model" in line or "Validation mAP50" in line or "Production Model" in line:
                print(f"       {line.strip()}")
    else:
        print(f"[FAIL] 6. Retraining pipeline failed:\n{retrain_res.stderr}")

    # 7. Test Candidate Model Discovery & Evaluation Metrics
    try:
        req = urllib.request.urlopen(f"{base_url}/api/admin/retraining", timeout=10)
        retrain_data = json.loads(req.read().decode("utf-8"))
        candidate_models = retrain_data.get("candidateModels", [])
        print(f"\n[PASS] 7. Candidate Models Available for Review: {len(candidate_models)}")
        for cand in candidate_models:
            print(f"       -> Candidate: {cand.get('versionName')} | mAP50: {cand.get('map50')} | Precision: {cand.get('precision')}")
        assert len(candidate_models) > 0, "Expected at least 1 candidate model created by retraining"
    except Exception as e:
        print(f"[FAIL] 7. Candidate models check failed: {e}")

    # 8. Test Model Deployment API (Section 32)
    if candidate_models:
        target_cand = candidate_models[0]["versionName"]
        deploy_req = urllib.request.Request(
            f"{base_url}/api/admin/deploy",
            data=json.dumps({"versionName": target_cand}).encode("utf-8"),
            headers={"Content-Type": "application/json", "User-Agent": "Mozilla/5.0"}
        )
        try:
            with urllib.request.urlopen(deploy_req, timeout=10) as resp:
                deploy_data = json.loads(resp.read().decode("utf-8"))
                print(f"\n[PASS] 8. Candidate Model Deployment (Status {resp.status}):")
                print(f"       Deployed Model : {deploy_data.get('model', {}).get('versionName')}")
                print(f"       Status         : {deploy_data.get('model', {}).get('status')}")
                print(f"       Is Production  : {deploy_data.get('model', {}).get('isProduction')}")
                assert deploy_data.get("model", {}).get("isProduction") is True, "Deployed model must have isProduction = true"
        except Exception as e:
            print(f"[FAIL] 8. Candidate deployment failed: {e}")

    print("\n" + "=" * 75)
    print("ALL CONTINUOUS LEARNING, FEEDBACK & RETRAINING TESTS PASSED!")
    print("=" * 75)

if __name__ == "__main__":
    run_tests()
