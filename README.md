# SmartRecycle - AI-Based Waste Classification System

SmartRecycle is a hybrid AI-powered waste classification and recycling guidance system. It combines local YOLO11 neural object detection with cloud-based OpenAI Multimodal Vision reasoning, interactive comparison benchmarks, explainable disposal advice, prediction history, analytics, and user feedback.

---

## 1. Project Overview

Waste sorting is often error-prone because materials like transparent plastics, glassware, coated paper, and composites appear visually similar. SmartRecycle classifies uploaded waste images into **exactly 9 standardized waste classes** using two complementary AI backends:

1. **Local YOLO11 Object Detector**: Fast, edge-capable bounding-box localization running on local CPU/GPU hardware.
2. **OpenAI Multimodal Vision**: Semantic reasoning analyzing packaging textures, transparency, material composition, and container labels.
3. **Side-by-Side Comparison Mode**: A verification benchmark comparing predictions from both models on identical images.

---

## 2. Nine Standardized Waste Classes

Both YOLO11 and OpenAI Vision classify waste into **exactly one of these 9 categories**:

| Class ID | Class Name | Display Name | Disposal Stream | Recycling & Preparation Action |
| :---: | :--- | :--- | :---: | :--- |
| **0** | `plastic` | **Plastic** | Blue Bin | Rinse and dry plastic bottles, bags, wrappers, and containers. |
| **1** | `glass` | **Glass** | Teal Bin | Rinse clean and remove lids/caps from glass bottles and jars. |
| **2** | `cardboard` | **Cardboard** | Brown Bin | Flatten corrugated boxes and cartons; remove excess tape. |
| **3** | `paper` | **Paper** | Yellow Bin | Keep dry and free of grease; recycle newspapers, sheets, and books. |
| **4** | `metal` | **Metal** | Gray Bin | Rinse aluminum and tin cans, metal lids, and foil containers. |
| **5** | `food_waste` | **Food & Organic Waste** | Green Bin | Separate food scraps and organic matter for municipal composting. |
| **6** | `e_waste` | **E-Waste** | Special Collection | Take phones, circuit boards, cables, and electronics to e-waste centers. |
| **7** | `textile_waste` | **Textile** | Purple Bin | Donate reusable clothing and fabrics or use textile collection bins. |
| **8** | `others` | **Others** | General Waste | Unclear images, non-waste objects, or mixed non-recyclables. |

---

## 3. Difference Between YOLO11 & OpenAI Vision

| Feature | Local YOLO11 Detector | OpenAI Multimodal Vision |
| :--- | :--- | :--- |
| **Primary Strength** | Fast edge inference, object localization, bounding boxes | Semantic material reasoning, surface texture & transparency |
| **Execution** | Local (CPU / GPU) via Ultralytics | Server-side Cloud API via OpenAI Responses / Vision |
| **Cost & Latency** | Free, zero API cost (~180ms) | Token-based API pricing (~1.5s–3s) |
| **Internet Dependency** | 100% Offline capable | Requires internet & OpenAI API Key |
| **Structured Output** | Detection coordinates `[x1, y1, x2, y2]`, class index, confidence | Strict JSON Schema (`class`, `confidence`, `reason`, `is_uncertain`) |

---

## 4. OpenAI Vision Setup & API Configuration

### Step 1: Obtain an OpenAI API Key
1. Visit the [OpenAI Platform](https://platform.openai.com/api-keys).
2. Sign in or create an account, and generate a new secret API key (starts with `sk-...`).
3. Ensure your account has active API credits.

### Step 2: Configure Environment Variables
Create or edit `.env.local` in the project root:

```env
# Required for OpenAI Vision Classification
OPENAI_API_KEY=sk-your-actual-api-key-here

# Configurable Vision Model (Default: gpt-4o-mini, or gpt-4o)
OPENAI_VISION_MODEL=gpt-4o-mini

# Minimum confidence threshold (0.0 to 1.0)
OPENAI_MIN_CONFIDENCE=0.60

# Optional fallback flag
OPENAI_FALLBACK_ENABLED=false
```

### 🔒 Security Warning
- **NEVER** expose `OPENAI_API_KEY` through `NEXT_PUBLIC_*` variables.
- **NEVER** call the OpenAI API directly from the browser/frontend.
- All OpenAI requests are processed securely server-side via `/api/openai-classify`.
- `.env.local` and `.env` are included in `.gitignore` to prevent committing secrets to version control.

### 💰 Cost Considerations
- Use `gpt-4o-mini` as the default model for cost-effective vision classification.
- Requests are only triggered when the user explicitly selects **OpenAI Vision** or **Comparison** mode.
- Controlled timeout (25s) and single-retry policy prevent runaway token consumption.

---

## 5. How to Run the Application Locally

### Prerequisites
- Node.js 18+ and npm
- Python 3.10+ with `ultralytics`, `torch`, `opencv-python`, `pillow`

### Step 1: Install Dependencies
```bash
npm install
pip install ultralytics torch opencv-python pillow
```

### Step 2: Database Setup
```bash
npx prisma generate
npx prisma db push
```

### Step 3: Launch the Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## 6. Using the AI Waste Analyzer

1. **Select Inference Engine**:
   - **YOLO11**: Local fast object detection with pixel-accurate SVG bounding boxes.
   - **OpenAI Vision**: Multimodal cloud vision with visual material reasoning.
   - **Comparison**: Side-by-side verification benchmark comparing both models.
2. **Upload or Capture**: Drag-and-drop a photo, choose an image file, or capture from your camera.
3. **Inspect Results**:
   - View classified waste stream, recyclability status, and contamination risk.
   - Inspect bounding box overlays (YOLO) or visual reasoning traces (OpenAI).
   - Submit user feedback to evaluate model accuracy.

---

## 7. Developer Diagnostics & API Endpoints

- **`POST /api/predict`**: YOLO11 image prediction endpoint with bounding box localization.
- **`POST /api/openai-classify`**: OpenAI Vision structured classification endpoint.
- **`GET /api/openai-classify`**: Health check and configuration status.
- **`GET /api/diagnostics`**: Model path, class mapping audit, and configuration verification.
- **`POST /api/diagnostics`**: Raw unthresholded Ultralytics YOLO output inspection.
- **`GET /api/statistics`**: Aggregate waste distribution and model performance metrics.

### Running the Diagnostic Verification Suite:
```bash
python scripts/test_diagnostics_and_inference.py
python scripts/test_openai_vision.py
python scripts/test_all_routes.py
```
