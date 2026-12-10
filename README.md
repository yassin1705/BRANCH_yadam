<p align="center">
  <img src="web_app/src/assets/hero.png" width="120" alt="YADAM project mark">
</p>

# YADAM — Automated Car-Claim Assessment

YADAM is a local prototype for automating the first assessment of an automobile insurance claim. A user uploads a claim folder containing a declaration and vehicle-damage photos. The system extracts the declaration, checks consistency, analyzes the photos for fraud signals, estimates repair costs, and returns an explainable recommendation.

![Example generated claim declaration](readme_img.jpeg)

The generator now creates the declaration as a PDF. The image above is a visual preview of a generated handwritten form.

## What the prototype does

- Accepts PNG, JPG, JPEG, and PDF claim documents.
- Converts declaration scans named `img_*.png` or `img_*.jpg` to PDF.
- Uses Ollama `glm-ocr` to extract the declaration text and 29 structured claim fields.
- Uses the vehicle-damage YOLO model to detect visible damage and estimate repair cost in DH.
- Sends the extracted fields and damage photos to the fraud detector.
- Checks policy and vehicle information against `base_assurance.csv`.
- Builds a validated `EvidenceStore` containing every extracted field, policy result, fraud signal, and damage result.
- Produces `COVERED`, `NOT COVERED`, or `HUMAN REVIEW`.
- Saves processed claims and activity events locally.

## Overall workflow

```text
Upload claim folder
        |
        v
Validate files and identify declaration/photos
        |
        v
GLM-OCR: text extraction + structured fields
        |
        +--> Policy and vehicle registry check
        +--> Fraud detector: form consistency + photo metadata + damage alignment
        +--> YOLO damage detection + repair-cost estimation
        |
        v
EvidenceStore: stable evidence IDs and consistency status
        |
        v
Explainable decision referencing evidence IDs
        |
        v
Save ClaimRecord and display it in the web interface
```

```mermaid
flowchart TD
    A[Upload claim folder] --> B[Validate files and identify declaration/photos]
    B --> C[GLM-OCR: text extraction + structured fields]
    C --> D[Policy and vehicle registry check]
    C --> E[Fraud detector: form consistency + photo metadata + damage alignment]
    C --> F[YOLO damage detection + repair-cost estimation]
    D --> G[EvidenceStore: stable evidence IDs and consistency status]
    E --> G
    F --> G
    G --> H[Explainable decision referencing evidence IDs]
    H --> I[Save ClaimRecord and display it in the web interface]
```

## Evidence and explainability

Each processed claim contains an `evidenceStore` that is validated before the claim is saved. Evidence IDs are deterministic within each evidence category, for example:

```text
ev-form-num-police
ev-contract-c-01
ev-image-damage-summary
ev-fraud-ind-unmatched-policy
```

The store records the source type, source reference, claim, confidence, and structured attributes. It also contains the normalized fraud score and consistency status. Decision fields such as `supportingEvidence` and `evidenceIds` contain these IDs instead of free-text evidence, so the interface or an auditor can resolve every decision explanation back to its source.

The canonical implementation is in `src/axa_yadam/evidence_store.py`, and the JSON contract is in `contracts/evidence-store.schema.json`.

```mermaid
flowchart LR
    A[Form fields] --> E[EvidenceStore]
    B[Policy clauses] --> E
    C[Fraud signals] --> E
    D[Damage results] --> E
    E --> F[Stable evidence IDs]
    F --> G[Explainable decision]
    F --> H[Auditor traceability]
```

## Fraud detection

The fraud detector is rule-based and explainable. It does not claim that a signal proves fraud; it reports contradictions that require verification.

### Form consistency signals

- Accident date before the vehicle's registration date.
- Expired driving license at the time of the accident.
- Declared nature of loss contradicts the written circumstances.
- Declared impact zones contradict the written description.
- Police report or injury information is inconsistent with the selected checkboxes.
- A vehicle is declared stolen but is also marked as present or damaged.
- A vehicle is marked as drivable while towing is requested.
- Assistance or towing provider is entered without requesting assistance.

### Photo signals

- Photo date before the declared accident.
- Photo taken too long after the accident.
- Photo location differs from the declared accident location.
- Damage is not visible or is incompatible with the declared peril.
- Damage appears in a zone that was not declared on the form.

The final fraud score is normalized to `0–100` and includes per-criterion details and human-readable indicators.

```mermaid
flowchart LR
    A[Structured claim] --> B[Form consistency]
    C[Damage photos] --> D[Photo metadata]
    C --> E[Damage alignment]
    B --> F[Explainable fraud-risk score]
    D --> F
    E --> F
    F --> G{Decision route}
    G -->|Low risk| H[Automatic]
    G -->|Ambiguous| I[Human review]
    G -->|High risk| J[Fraud review]
```

## Project structure

```text
src/axa_yadam/                 Python API and orchestration
  server.py                    HTTP API on port 8000
  pipeline.py                  Complete claim-processing pipeline
  evidence_store.py            Validated evidence boundary and stable IDs
  db.py                        Local JSON/CSV persistence and policy lookup

fraud_detector/                Form, metadata, and damage-consistency rules
cost_evaluation/               YOLO damage classes and repair-price estimator
models/                        YOLO weights and model-download script
declaration_generator/         Synthetic handwritten declaration generator
web_app/                       React/Vite user interface
base_assurance.csv             Policy and vehicle registry
claims_db.json                 Saved claim records
activity_db.jsonl              Processing activity history
data/synthetic-dataset/        Official synthetic claims, policies, and expected results
data/sample-claim/             Official sample claim and evidence fixture
contracts/                     EvidenceStore JSON schema
```

## Requirements

- Windows with PowerShell
- Python 3.11+
- `uv`
- Node.js and npm
- Ollama 0.40+
- Approximately 3 GB for `glm-ocr`
- Approximately 120 MB for the YOLO model

Install Python and frontend dependencies:

```powershell
uv sync
cd web_app
npm ci
cd ..
```

Install the local models:

```powershell
ollama pull glm-ocr
uv run python models/download_model.py
```

## Run the prototype

Start the backend from the repository root:

```powershell
uv run python -m axa_yadam.server
```

In a second terminal, start the frontend:

```powershell
cd web_app
npm run dev
```

Open the Vite URL shown in the terminal, usually `http://localhost:5173`.

## Upload format

A claim folder should contain one declaration and one or more damage photos:

<p align="center">
  <img src="declaration_generator/template.png" width="520" alt="Blank automobile claim declaration template">
</p>

```text
claim_001/
├── img_00001.pdf       # declaration; PNG/JPG scans also work
├── damage-front.jpg    # vehicle damage photo
└── damage-side.jpg     # optional additional photo
```

For generated synthetic declarations:

```powershell
uv run python declaration_generator/generate.py `
  --csv declaration_generator/base_assurance.csv `
  --n 10 `
  --p-fraude 0.2 `
  --out declaration_generator/dataset `
  --seed 42 `
  --workers 1
```

Generated declarations are written to `declaration_generator/dataset/images/` as PDFs, with their structured labels under `labels/`.

## API endpoints

```text
GET  /api/health
GET  /api/claims
GET  /api/claims/{claim_id}
GET  /api/activity
POST /api/claims/process-folder
PUT  /api/claims/{claim_id}
```

The main upload endpoint is `POST /api/claims/process-folder`. The React frontend handles base64 encoding and sends the complete folder bundle to the Python backend.

## Synthetic fixtures and targeted checks

The official synthetic cases are restored under `data/synthetic-dataset/`. They cover a covered claim, an ambiguous claim requiring human review, a high-risk claim, and a non-covered mechanical-failure claim. The expected outcomes are recorded in `expected-results.json`.

Run the official four-case evaluator and its perturbation test with:

```powershell
uv run python scripts/run_synthetic_evaluation.py
```

The command reports the expected and actual decision, route, fraud score, cited evidence IDs, and pass/fail status. It also writes the machine-readable report to `results/synthetic-evaluation.json`. The evaluator uses the structured official fixtures and does not require OCR or the YOLO model.

After making changes, run the lightweight checks:

```powershell
uv run python -m compileall -q src
cd web_app
npm run build
cd ..
```

## Prototype limitations

- OCR and inference run locally and can take several minutes on CPU.
- Persistence is file-based JSON, not a production database.
- The fraud score is a screening signal, not a legal or final underwriting decision.
- Final claim approval remains subject to authorized human review.

## Team Members

Adam KHALD
Yassine MOKHASS
