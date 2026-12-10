import base64
import io
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

from axa_yadam import STRUCTURED_SCHEMA, call_glm_ocr
from axa_yadam.db import SyntheticClaimsDB
from axa_yadam.evidence_store import EvidenceStore

PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

DECLARATION_PATTERN = re.compile(r"^img_\d+\.(png|jpe?g|pdf)$", re.IGNORECASE)
IMAGE_TO_PDF_PATTERN = re.compile(r"^img_\d+\.(png|jpe?g)$", re.IGNORECASE)
DEFAULT_YOLO_MODEL = PROJECT_ROOT / "models" / "yolov11-seg-cardd.pt"
CLAIMS_FILES_DIR = PROJECT_ROOT / "claims_files"


class PipelineError(Exception):
    def __init__(self, stage: str, title: str, message: str, recovery: str) -> None:
        super().__init__(message)
        self.stage = stage
        self.title = title
        self.message = message
        self.recovery = recovery


def convert_image_bytes_to_pdf(raw_bytes: bytes) -> bytes:
    """Convert PNG/JPEG image bytes into a single-page PDF."""
    with Image.open(io.BytesIO(raw_bytes)) as img:
        rgb = img.convert("RGB")
        out = io.BytesIO()
        rgb.save(out, format="PDF", resolution=150.0)
        return out.getvalue()


def render_pdf_first_page_to_png(pdf_bytes: bytes) -> bytes:
    """Render the first page of a PDF to PNG bytes for GLM-OCR."""
    try:
        import fitz  # PyMuPDF
    except ImportError as exc:
        raise PipelineError(
            "validation",
            "PDF Rendering Unavailable",
            "PyMuPDF (pymupdf) is required to extract images from uploaded PDF files.",
            "Install pymupdf (uv sync) or upload img_xxxx.png directly.",
        ) from exc

    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    if doc.page_count == 0:
        raise PipelineError(
            "validation",
            "Empty PDF Document",
            "The uploaded PDF contains no pages.",
            "Upload a non-empty PDF or PNG scan.",
        )
    page = doc.load_page(0)
    pix = page.get_pixmap(dpi=180)
    return pix.tobytes("png")


def _image_bytes_to_bgr_array(raw_bytes: bytes) -> np.ndarray:
    """Decode image bytes into an OpenCV-compatible BGR numpy.ndarray."""
    with Image.open(io.BytesIO(raw_bytes)) as img:
        rgb = np.array(img.convert("RGB"))
    return rgb[:, :, ::-1].copy()


class ClaimProcessingPipeline:
    """Connected 6-step claim processing pipeline (GLM-OCR + YOLO Cost + Fraud Detection)."""

    MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024
    ALLOWED_EXTENSIONS = {"png", "jpg", "jpeg", "pdf"}

    def __init__(self, db: SyntheticClaimsDB) -> None:
        self.db = db
        self._damage_estimator: Any = None
        self._damage_estimator_error: str | None = None

    def _get_damage_estimator(self) -> tuple[Any, str | None]:
        if self._damage_estimator is not None:
            return self._damage_estimator, None
        if self._damage_estimator_error is not None:
            return None, self._damage_estimator_error

        if not DEFAULT_YOLO_MODEL.is_file():
            self._damage_estimator_error = f"YOLO model not found at {DEFAULT_YOLO_MODEL}"
            return None, self._damage_estimator_error

        try:
            from cost_evaluation.DamageCostEstimator import DamageCostEstimator

            self._damage_estimator = DamageCostEstimator(str(DEFAULT_YOLO_MODEL))
            return self._damage_estimator, None
        except Exception as exc:
            self._damage_estimator_error = f"Could not load DamageCostEstimator: {exc}"
            return None, self._damage_estimator_error

    # 01. Document Validation
    def validate_document(
        self, filename: str, mime_type: str, raw_bytes: bytes
    ) -> dict[str, Any]:
        ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
        if ext not in self.ALLOWED_EXTENSIONS and mime_type not in {
            "image/png",
            "image/jpeg",
            "image/jpg",
            "application/pdf",
        }:
            raise PipelineError(
                "validation",
                "Unsupported File Format",
                f'"{filename}" is not supported. Upload PNG, JPG, JPEG, or PDF files.',
                "Convert the document to PNG/JPG/PDF and re-upload.",
            )
        if len(raw_bytes) == 0:
            raise PipelineError(
                "validation",
                "Invalid Empty Document",
                f'"{filename}" is 0 bytes and cannot be processed.',
                "Select a valid non-empty file.",
            )
        if len(raw_bytes) > self.MAX_FILE_SIZE_BYTES:
            raise PipelineError(
                "validation",
                "File Exceeds Size Limit",
                f'"{filename}" exceeds the 15 MB limit.',
                "Compress or resize the file under 15 MB.",
            )
        return {
            "valid": True,
            "filename": filename,
            "size": len(raw_bytes),
            "ext": ext,
        }

    # 02. OCR & Information Extraction
    def extract_ocr(self, image_bytes: bytes, filename: str) -> str:
        image_b64 = base64.b64encode(image_bytes).decode("utf-8")
        try:
            text = call_glm_ocr("Text Recognition:", image_b64).strip()
        except Exception as exc:
            raise PipelineError(
                "ocr",
                "OCR Extraction Failed",
                str(exc),
                "Ensure Ollama is running (ollama serve) and glm-ocr is pulled.",
            ) from exc
        if not text:
            raise PipelineError(
                "ocr",
                "Empty OCR Response",
                f'GLM-OCR returned no text for "{filename}".',
                "Upload a clearer scan of the claim form.",
            )
        return text

    # 03. Evidence Structuring
    def structure_evidence(
        self, image_bytes: bytes, unstructured_text: str, filename: str
    ) -> dict[str, Any]:
        image_b64 = base64.b64encode(image_bytes).decode("utf-8")
        structured_prompt = (
            "Extract the claim form data into the JSON schema using the image and OCR text.\n"
            "Rules:\n"
            "- For circonstances, extract the handwritten accident description sentence.\n"
            "- For checkboxes and points_de_choc, include only marked/checked values.\n"
            '- Use "" for assistance_precision and remorquage_precision if blank.\n\n'
            f"OCR text:\n{unstructured_text}"
        )
        try:
            raw_json = call_glm_ocr(
                structured_prompt, image_b64, response_schema=STRUCTURED_SCHEMA
            )
            fields = json.loads(raw_json)
        except Exception as exc:
            raise PipelineError(
                "structuring",
                "Evidence Structuring Failed",
                f"Could not structure OCR output into the 29-field schema: {exc}",
                "Retry processing or inspect the raw OCR output.",
            ) from exc

        field_defs = [
            ("nom_prenom", "Policyholder Full Name", "Policyholder", True),
            ("num_police", "Policy Number", "Policyholder", True),
            ("tel_assure", "Policyholder Phone", "Policyholder", False),
            ("tel_conducteur", "Driver Phone", "Policyholder", False),
            ("num_permis", "Driver License Number", "Policyholder", True),
            ("validite_permis", "License Expiration Date", "Policyholder", True),
            ("permis_expire", "License Expired", "Policyholder", False),
            ("immatriculation", "Registration Number", "Vehicle", True),
            ("marque", "Vehicle Make & Model", "Vehicle", True),
            ("date_mise_circulation", "First Registration Date", "Vehicle", False),
            ("vehicule_roulant", "Vehicle Drivable", "Vehicle", False),
            ("date_heure_accident", "Accident Date & Time", "Accident", True),
            ("lieu_accident", "Accident Location", "Accident", True),
            ("nature_sinistre", "Peril / Nature of Claim", "Accident", True),
            ("points_de_choc", "Impact Zones", "Accident", False),
            ("circonstances", "Circumstances & Damage Description", "Accident", True),
            ("premiere_declaration", "First Declaration", "Claim", False),
            ("type_declaration", "Declaration Channel", "Claim", False),
            ("conducteur_blesse", "Driver Injured", "Claim", False),
            ("autres_blesses", "Other Injuries", "Claim", False),
            ("ivresse", "Alcohol / Impairment", "Claim", False),
            ("constat_amiable", "Amicable Report (Constat Amiable)", "Claim", False),
            ("constat_police", "Police Report", "Claim", False),
            ("pv_police", "Police / Gendarmerie PV", "Claim", False),
            ("recepisse", "Police Receipt (Récépissé)", "Claim", False),
            ("appel_assistance", "Assistance Requested", "Claim", False),
            ("assistance_precision", "Assistance Provider", "Claim", False),
            ("appel_remorquage", "Towing Requested", "Claim", False),
            ("remorquage_precision", "Towing Provider", "Claim", False),
        ]

        extracted_fields: list[dict[str, Any]] = []
        ocr_lines = [ln.strip() for ln in unstructured_text.splitlines() if ln.strip()]

        for key, label, category, required in field_defs:
            val = fields.get(key)
            if isinstance(val, list):
                str_val = ", ".join(str(x) for x in val)
            elif isinstance(val, bool):
                str_val = "Yes" if val else "No"
            else:
                str_val = str(val or "").strip()

            status = "extracted"
            note = None
            if not str_val:
                status = "missing"
                if required:
                    note = "Required field not detected in OCR output."
            elif key == "circonstances" and "CAUSES RÉELLES" in str_val.upper():
                status = "uncertain"
                note = "OCR captured section header; verify handwritten narrative."

            snippet = next(
                (ln for ln in ocr_lines if str_val and str_val.lower() in ln.lower()),
                None,
            )
            extracted_fields.append(
                {
                    "key": key,
                    "label": label,
                    "category": category,
                    "value": str_val,
                    "status": status,
                    "sourceDocument": filename,
                    "evidenceSnippet": snippet,
                    "note": note,
                }
            )

        evidence_snippets = []
        for idx, (lbl, val) in enumerate(
            [
                ("Policyholder", fields.get("nom_prenom", "")),
                ("Policy Number", fields.get("num_police", "")),
                (
                    "Vehicle",
                    f"{fields.get('marque', '')} {fields.get('immatriculation', '')}".strip(),
                ),
                ("Accident Location", fields.get("lieu_accident", "")),
                ("Circumstances", fields.get("circonstances", "")),
            ],
            start=1,
        ):
            if val:
                evidence_snippets.append(
                    {
                        "id": f"ev-{idx}",
                        "label": lbl,
                        "text": str(val),
                        "documentName": filename,
                        "page": 1,
                    }
                )

        return {
            "fields": fields,
            "extractedFields": extracted_fields,
            "evidenceSnippets": evidence_snippets,
        }

    # 04. Policy Clause Identification
    def identify_policy_clauses(
        self, fields: dict[str, Any]
    ) -> tuple[list[dict[str, Any]], dict[str, Any]]:
        policy_match = self.db.lookup_policy(
            fields.get("num_police", ""), fields.get("immatriculation", "")
        )
        nature = fields.get("nature_sinistre", "")
        permis_expire = bool(fields.get("permis_expire", False))
        ivresse = fields.get("ivresse", "non")
        pv_or_rec = fields.get("pv_police") == "oui" or fields.get("recepisse") == "oui"
        needs_pv = nature in {"incendie", "vol", "vandalisme"} or (
            fields.get("conducteur_blesse") == "oui"
            or fields.get("autres_blesses") == "oui"
        )

        clauses = [
            {
                "id": "clause-registry",
                "code": "CG-AUTO-00",
                "title": "Policyholder & Vehicle Registry Verification",
                "summary": "Cross-checks extracted policy number and license plate against base_assurance.csv.",
                "applicability": "Applicable" if policy_match["found"] else "Requires Verification",
                "explanation": (
                    f"Matched record in base_assurance.csv via {policy_match['matched_by']}."
                    if policy_match["found"]
                    else "Policy number and plate were not found in base_assurance.csv; manual registry check required."
                ),
                "sourceReference": "base_assurance.csv",
            },
            {
                "id": "clause-license",
                "code": "CG-AUTO-01",
                "title": "Valid Driver License Requirement",
                "summary": "Coverage requires a valid, non-expired driving license at the time of the incident.",
                "applicability": "Applicable" if permis_expire else "Not Applicable",
                "explanation": (
                    f"Driver license ({fields.get('num_permis') or 'N/A'}) expired on {fields.get('validite_permis') or 'record'}."
                    if permis_expire
                    else f"Driver license ({fields.get('num_permis') or 'N/A'}) valid until {fields.get('validite_permis') or 'N/A'}."
                ),
                "sourceReference": "General Auto Policy Conditions — Art. 4.1",
            },
            {
                "id": "clause-sobriety",
                "code": "CG-AUTO-03",
                "title": "Impairment & Intoxication Exclusion",
                "summary": "Claims involving driving under the influence are excluded from coverage.",
                "applicability": "Applicable" if ivresse == "oui" else "Not Applicable",
                "explanation": (
                    'Declaration indicates driver impairment ("ivresse: oui").'
                    if ivresse == "oui"
                    else 'No impairment declared ("ivresse: non").'
                ),
                "sourceReference": "General Auto Policy Conditions — Art. 5.2",
            },
            {
                "id": "clause-peril",
                "code": "CG-AUTO-02",
                "title": f"Covered Peril: {nature or 'Unspecified'}",
                "summary": "Evaluates whether the declared incident type falls within covered material damage guarantees.",
                "applicability": "Applicable" if nature else "Requires Verification",
                "explanation": (
                    f'Declared peril "{nature}" is eligible subject to policy terms.'
                    if nature
                    else "Nature of claim could not be determined."
                ),
                "sourceReference": "General Auto Policy Conditions — Art. 2.1",
            },
            {
                "id": "clause-pv",
                "code": "CG-AUTO-04",
                "title": "Official Report / Police PV Requirement",
                "summary": "Theft, fire, vandalism, or injury claims require an official Police/Gendarmerie PV or receipt.",
                "applicability": "Applicable" if needs_pv else "Not Applicable",
                "explanation": (
                    "Official police PV or receipt is declared."
                    if pv_or_rec
                    else "No police PV or receipt declared."
                ),
                "sourceReference": "Claims Documentation Protocol — Art. 8.3",
            },
        ]
        return clauses, policy_match

    # 04b. Damage Cost Evaluation (YOLO)
    def evaluate_damage_costs(
        self, damage_photos: list[tuple[str, bytes]]
    ) -> dict[str, Any]:
        if not damage_photos:
            return {
                "damages": {},
                "estimated_costs_dh": {},
                "total_estimated_cost_dh": 0,
                "details": {
                    "number_of_images": 0,
                    "detected_instances": {},
                },
                "unavailableReason": "No vehicle damage photos were provided in this claim.",
            }

        estimator, err = self._get_damage_estimator()
        if estimator is None:
            return {
                "damages": {},
                "estimated_costs_dh": {},
                "total_estimated_cost_dh": 0,
                "details": {
                    "number_of_images": len(damage_photos),
                    "detected_instances": {},
                },
                "unavailableReason": err or "DamageCostEstimator unavailable.",
            }

        arrays: list[np.ndarray] = []
        for _, raw_bytes in damage_photos:
            arrays.append(_image_bytes_to_bgr_array(raw_bytes))

        result = estimator.evaluate(arrays)
        return result

    def _detect_damages_for_photo(self, photo_path: str) -> list[dict[str, Any]]:
        """Adapter for fraud_detection.detecter_dommages using the YOLO model."""
        estimator, _ = self._get_damage_estimator()
        if estimator is None:
            return []
        raw_bytes = Path(photo_path).read_bytes()
        img_bgr = _image_bytes_to_bgr_array(raw_bytes)
        results = estimator.model.predict(
            source=img_bgr,
            conf=estimator.confidence_threshold,
            verbose=False,
        )
        detections: list[dict[str, Any]] = []
        for res in results:
            if res.boxes is None:
                continue
            for box in res.boxes:
                class_id = int(box.cls.item())
                class_name = estimator.class_names[class_id]
                conf = float(box.conf.item()) if box.conf is not None else 1.0
                detections.append(
                    {
                        "type": class_name,
                        "zone": None,
                        "confiance": conf,
                    }
                )
        return detections

    # 05. Fraud Risk Assessment (using fraud_detector/fraud_detection.py + photo_info.py + YOLO)
    def assess_fraud_risk(
        self,
        fields: dict[str, Any],
        policy_match: dict[str, Any],
        damage_photo_paths: list[str] | None = None,
    ) -> dict[str, Any]:
        from fraud_detector.fraud_detection import fraud_detection

        meta_fn = None
        try:
            from fraud_detector.photo_info import analyze_photo

            meta_fn = analyze_photo
        except Exception:
            meta_fn = None

        estimator, _ = self._get_damage_estimator()
        detect_fn = self._detect_damages_for_photo if estimator is not None else None

        detector = fraud_detection(
            extraire_metadonnees=meta_fn,
            detecter_dommages=detect_fn,
        )

        photo_list = damage_photo_paths or []
        fd_result = detector.analyser_claim(fields, photos=photo_list)

        indicators: list[dict[str, Any]] = []
        weight_map = detector.POIDS

        for idx, c in enumerate(fd_result.get("contradictions", []), start=1):
            c_type = c.get("type", "anomaly")
            weight = weight_map.get(c_type, 0.4)
            severity = "High" if weight >= 0.6 else ("Medium" if weight >= 0.4 else "Low")
            champs = ", ".join(str(ch) for ch in c.get("champs", []))
            indicators.append(
                {
                    "id": f"ind-{idx}-{c_type}",
                    "title": c_type.replace("_", " ").title(),
                    "severity": severity,
                    "description": c.get("detail", ""),
                    "evidence": f"[{c.get('critere', 'formulaire')}] {champs or c.get('detail', '')}",
                    "confidence": round(weight, 2),
                }
            )

        # Combine with registry check from base_assurance.csv
        base_score = round(float(fd_result.get("score", 0.0)) * 100)
        if not policy_match.get("found"):
            base_score = min(100, base_score + 15)
            indicators.append(
                {
                    "id": "ind-unmatched-policy",
                    "title": "Policy Not Found in Registry",
                    "severity": "Medium",
                    "description": "Extracted policy number and plate did not match base_assurance.csv.",
                    "evidence": f"Policy={fields.get('num_police') or 'N/A'}, Plate={fields.get('immatriculation') or 'N/A'}",
                    "confidence": 0.9,
                }
            )

        if fields.get("premiere_declaration") == "non":
            base_score = min(100, base_score + 15)
            indicators.append(
                {
                    "id": "ind-repeat-decl",
                    "title": "Non-Initial Declaration",
                    "severity": "Medium",
                    "description": "Claim is marked as not the first declaration; check for duplicate filings.",
                    "evidence": 'premiere_declaration = "non"',
                    "confidence": 0.88,
                }
            )

        score = min(100, max(0, base_score))
        level = "High" if score >= 60 else ("Medium" if score >= 30 else "Low")

        return {
            "score": score,
            "level": level,
            "indicators": indicators,
            "criteriaScores": fd_result.get("scores_par_critere", {}),
            "alerts": fd_result.get("alertes", []),
            "summary": (
                "No significant anomaly or fraud-risk indicators detected."
                if not indicators
                else f"{len(indicators)} risk indicator(s) flagged across form, metadata, and CV checks. Indicators are signals, not proof of fraud."
            ),
        }

    # 06. Explainable Decision Generation
    def generate_decision(
        self,
        fields: dict[str, Any],
        policy_clauses: list[dict[str, Any]],
        fraud_analysis: dict[str, Any],
        policy_match: dict[str, Any],
        evidence_ids: list[str] | None = None,
    ) -> dict[str, Any]:
        missing_docs: list[str] = []
        contradictions: list[str] = []
        human_reasons: list[str] = []

        nature = fields.get("nature_sinistre", "")
        if (
            nature in {"incendie", "vol", "vandalisme"}
            or fields.get("conducteur_blesse") == "oui"
            or fields.get("autres_blesses") == "oui"
        ) and fields.get("pv_police") == "non" and fields.get("recepisse") == "non":
            missing_docs.append("Police / Gendarmerie PV or official receipt (Récépissé)")

        if (
            nature == "collision"
            and fields.get("constat_amiable") == "non"
            and fields.get("constat_police") == "non"
        ):
            missing_docs.append("Amicable Accident Report (Constat Amiable) or Police Report")

        if fields.get("appel_assistance") == "oui" and not str(
            fields.get("assistance_precision") or ""
        ).strip():
            contradictions.append('Assistance requested ("oui") without provider name.')

        for ind in fraud_analysis.get("indicators", []):
            if ind.get("id") not in {"ind-unmatched-policy", "ind-repeat-decl"}:
                contradictions.append(f"{ind['title']}: {ind['description']}")

        if not policy_match.get("found"):
            human_reasons.append("Policy number / plate not matched in base_assurance.csv.")
        if fields.get("conducteur_blesse") == "oui" or fields.get("autres_blesses") == "oui":
            human_reasons.append("Bodily injury reported; mandatory adjuster review required.")
        if fields.get("premiere_declaration") == "non":
            human_reasons.append("Marked as subsequent declaration; verify prior claim history.")
        if missing_docs:
            human_reasons.append(f"Missing supporting document(s): {', '.join(missing_docs)}.")
        if contradictions:
            human_reasons.append("Contradictory form or photo evidence requires manual verification.")
        if fraud_analysis.get("score", 0) >= 30:
            human_reasons.append(
                f"Fraud risk score {fraud_analysis['score']}/100 ({fraud_analysis['level']})."
            )

        if fields.get("permis_expire") or fields.get("ivresse") == "oui":
            status = "NOT COVERED"
            summary = (
                f"Claim recommended for denial under CG-AUTO-01: expired license ({fields.get('num_permis') or 'N/A'})."
                if fields.get("permis_expire")
                else "Claim recommended for denial under CG-AUTO-03: driver impairment reported."
            )
        elif human_reasons:
            status = "HUMAN REVIEW"
            summary = f"Claim routed to human review ({human_reasons[0]})"
        else:
            status = "COVERED"
            summary = f"Claim meets coverage criteria for {nature or 'declared peril'} with valid license and registry match."

        return {
            "status": status,
            "summary": summary,
            "applicableClauses": [
                f"{c['code']} — {c['title']}"
                for c in policy_clauses
                if c["applicability"] == "Applicable"
            ],
            "supportingEvidence": evidence_ids or [],
            "evidenceIds": evidence_ids or [],
            "missingDocuments": missing_docs,
            "contradictionsDetected": contradictions,
            "fraudIndicators": [
                f"{i['title']} ({i['severity']})" for i in fraud_analysis["indicators"]
            ],
            "humanReviewReasons": human_reasons,
            "disclaimer": "AI-generated assessment. Final claim validation remains subject to authorized human review.",
        }

    def build_evidence_store(
        self,
        claim_id: str,
        source_document: str,
        structured: dict[str, Any],
        policy_clauses: list[dict[str, Any]],
        policy_match: dict[str, Any],
        damage_evaluation: dict[str, Any],
        fraud_analysis: dict[str, Any],
    ) -> tuple[EvidenceStore, list[str]]:
        """Create the canonical evidence boundary used by the decision."""
        store = EvidenceStore(claim_id=claim_id)
        field_ids: dict[str, str] = {}
        for item in structured.get("extractedFields", []):
            key = str(item.get("key", "field"))
            status = str(item.get("status", "extracted"))
            field_ids[key] = store.add_field(
                key,
                item.get("value", ""),
                source_document,
                0.9 if status == "extracted" else 0.35,
                status,
            )
            item["evidenceId"] = field_ids[key]

        registry_id = store.add(
            "ev-contract-registry",
            "contract",
            "Policy and vehicle registry match was confirmed."
            if policy_match.get("found")
            else "Policy and vehicle registry match was not confirmed.",
            0.95 if policy_match.get("found") else 0.9,
            "base_assurance.csv",
            {"matched": bool(policy_match.get("found"))},
        )
        clause_ids: list[str] = []
        for clause in policy_clauses:
            code = str(clause.get("code", "clause"))
            clause_evidence_id = store.add(
                    f"ev-contract-{re.sub(r'[^a-z0-9-]', '-', code.lower())}",
                    "contract",
                    f"{code}: {clause.get('explanation', clause.get('title', ''))}",
                    0.9 if clause.get("applicability") == "Applicable" else 0.6,
                    str(clause.get("sourceReference", "")),
                    {"code": code, "applicability": clause.get("applicability")},
            )
            clause["evidenceId"] = clause_evidence_id
            clause_ids.append(clause_evidence_id)

        damage_ids = [
            store.add(
                "ev-image-damage-summary",
                "image",
                f"Damage analysis estimated {damage_evaluation.get('total_estimated_cost_dh', 0)} DH.",
                0.9 if damage_evaluation.get("details", {}).get("number_of_images", 0) else 0.3,
                "damage-photos",
                damage_evaluation,
            )
        ]
        damage_evidence_id = damage_ids[0]
        damage_evaluation["evidenceId"] = damage_evidence_id
        damage_evidence_ids: dict[str, str] = {}
        for damage_type, count in damage_evaluation.get("details", {}).get("detected_instances", {}).items():
            if count:
                instance_evidence_id = store.add(
                        f"ev-image-damage-{re.sub(r'[^a-z0-9-]', '-', str(damage_type).lower())}",
                        "image",
                        f"Detected {count} {damage_type} damage instance(s).",
                        0.8,
                        "damage-photos",
                        {"damage_type": damage_type, "count": count},
                )
                damage_evidence_ids[str(damage_type)] = instance_evidence_id
                damage_ids.append(instance_evidence_id)
        damage_evaluation["damageEvidenceIds"] = damage_evidence_ids

        fraud_ids: list[str] = []
        for indicator in fraud_analysis.get("indicators", []):
            indicator_id = str(indicator.get("id", "signal"))
            fraud_evidence_id = store.add(
                    f"ev-fraud-{re.sub(r'[^a-z0-9-]', '-', indicator_id.lower())}",
                    "image" if "photo" in str(indicator).lower() else "form",
                    f"{indicator.get('title', 'Fraud signal')}: {indicator.get('description', '')}",
                    float(indicator.get("confidence", 0.5)),
                    "fraud-detector",
                    {"indicator_id": indicator_id, "severity": indicator.get("severity")},
            )
            indicator["evidenceId"] = fraud_evidence_id
            fraud_ids.append(fraud_evidence_id)
        store.fraud = {"score": float(fraud_analysis.get("score", 0)) / 100.0, "signals": fraud_ids}
        issues = list(fraud_analysis.get("alerts", [])) + [
            f"{i.get('title', 'Signal')}: {i.get('description', '')}"
            for i in fraud_analysis.get("indicators", [])
        ]
        store.consistency = {
            "status": "inconsistent" if fraud_ids else ("ambiguous" if issues else "consistent"),
            "issues": issues,
        }
        store.validate()
        refs = [field_ids[key] for key in ("nom_prenom", "num_police", "immatriculation", "circonstances") if key in field_ids]
        refs.extend([registry_id, *clause_ids, *damage_ids, *fraud_ids])
        return store, refs

    def run(self, filename: str, mime_type: str, raw_bytes: bytes) -> dict[str, Any]:
        return self.run_bundle(
            [{"filename": filename, "mimeType": mime_type, "rawBytes": raw_bytes}]
        )

    def run_bundle(
        self,
        files: list[dict[str, Any]],
        folder_name: str | None = None,
    ) -> dict[str, Any]:
        if not files:
            raise PipelineError(
                "validation",
                "No Files Provided",
                "The uploaded claim folder contains no files.",
                "Select a claim folder with img_xxxx.png and damage photos.",
            )

        now_iso = datetime.now(timezone.utc).isoformat()
        claim_id = f"CLM-{datetime.now(timezone.utc).strftime('%H%M%S%f')[:9]}"
        claim_dir = CLAIMS_FILES_DIR / claim_id
        claim_dir.mkdir(parents=True, exist_ok=True)

        for f in files:
            self.validate_document(f["filename"], f["mimeType"], f["rawBytes"])

        # Separate declaration scans (img_xxxx.png / img_xxxx.pdf) from damage photos
        declaration_files = [
            f for f in files if DECLARATION_PATTERN.match(Path(f["filename"]).name)
        ]
        if not declaration_files:
            # Fallback: treat first file as declaration if no img_xxxx.* found
            declaration_files = [files[0]]
            damage_files = files[1:]
        else:
            decl_names = {Path(f["filename"]).name for f in declaration_files}
            damage_files = [
                f for f in files if Path(f["filename"]).name not in decl_names
            ]

        documents: list[dict[str, Any]] = []
        ocr_inputs: list[tuple[str, bytes]] = []

        # Process declaration files: transform img_xxxx.png -> img_xxxx.pdf
        for idx, df in enumerate(declaration_files, start=1):
            orig_name = Path(df["filename"]).name
            raw_bytes: bytes = df["rawBytes"]

            if IMAGE_TO_PDF_PATTERN.match(orig_name):
                pdf_name = f"{Path(orig_name).stem}.pdf"
                pdf_bytes = convert_image_bytes_to_pdf(raw_bytes)
                (claim_dir / pdf_name).write_bytes(pdf_bytes)
                ocr_inputs.append((pdf_name, raw_bytes))
                documents.append(
                    {
                        "id": f"doc-{claim_id}-decl-{idx}",
                        "name": pdf_name,
                        "originalName": orig_name,
                        "role": "declaration",
                        "mimeType": "application/pdf",
                        "size": len(pdf_bytes),
                        "status": "processed",
                        "previewUrl": f"/api/files/{claim_id}/{pdf_name}",
                        "convertedFrom": orig_name,
                    }
                )
            elif orig_name.lower().endswith(".pdf"):
                (claim_dir / orig_name).write_bytes(raw_bytes)
                png_bytes = render_pdf_first_page_to_png(raw_bytes)
                ocr_inputs.append((orig_name, png_bytes))
                documents.append(
                    {
                        "id": f"doc-{claim_id}-decl-{idx}",
                        "name": orig_name,
                        "role": "declaration",
                        "mimeType": "application/pdf",
                        "size": len(raw_bytes),
                        "status": "processed",
                        "previewUrl": f"/api/files/{claim_id}/{orig_name}",
                    }
                )
            else:
                (claim_dir / orig_name).write_bytes(raw_bytes)
                ocr_inputs.append((orig_name, raw_bytes))
                documents.append(
                    {
                        "id": f"doc-{claim_id}-decl-{idx}",
                        "name": orig_name,
                        "role": "declaration",
                        "mimeType": df["mimeType"],
                        "size": len(raw_bytes),
                        "status": "processed",
                        "previewUrl": f"/api/files/{claim_id}/{orig_name}",
                    }
                )

        # Save damage photos to disk so EXIF/photo_info & YOLO can read them by path
        damage_photos: list[tuple[str, bytes]] = []
        damage_photo_paths: list[str] = []
        for idx, pf in enumerate(damage_files, start=1):
            pname = Path(pf["filename"]).name
            pbytes: bytes = pf["rawBytes"]
            ppath = claim_dir / pname
            ppath.write_bytes(pbytes)
            damage_photos.append((pname, pbytes))
            damage_photo_paths.append(str(ppath))
            documents.append(
                {
                    "id": f"doc-{claim_id}-dmg-{idx}",
                    "name": pname,
                    "role": "damage_photo",
                    "mimeType": pf["mimeType"],
                    "size": len(pbytes),
                    "status": "processed",
                    "previewUrl": f"/api/files/{claim_id}/{pname}",
                }
            )

        self.db.append_activity(
            {
                "id": f"evt-{claim_id}-up",
                "claimId": claim_id,
                "type": "uploaded",
                "title": "Claim folder ingested",
                "description": (
                    f"{folder_name or 'Upload'}: {len(declaration_files)} declaration(s) "
                    f"(img_xxxx converted to PDF), {len(damage_photos)} damage photo(s)."
                ),
                "timestamp": now_iso,
            }
        )

        # Run GLM-OCR on primary declaration
        primary_doc_name, primary_img_bytes = ocr_inputs[0]
        raw_ocr_text = self.extract_ocr(primary_img_bytes, primary_doc_name)
        documents[0]["ocrText"] = raw_ocr_text

        self.db.append_activity(
            {
                "id": f"evt-{claim_id}-ocr",
                "claimId": claim_id,
                "type": "ocr_completed",
                "title": "OCR extraction completed",
                "description": f"GLM-OCR extracted {len(raw_ocr_text)} characters from {primary_doc_name}.",
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
        )

        structured = self.structure_evidence(
            primary_img_bytes, raw_ocr_text, primary_doc_name
        )
        fields = structured["fields"]

        policy_clauses, policy_match = self.identify_policy_clauses(fields)
        damage_evaluation = self.evaluate_damage_costs(damage_photos)
        fraud_analysis = self.assess_fraud_risk(
            fields, policy_match, damage_photo_paths=damage_photo_paths
        )
        evidence_store, evidence_ids = self.build_evidence_store(
            claim_id,
            primary_doc_name,
            structured,
            policy_clauses,
            policy_match,
            damage_evaluation,
            fraud_analysis,
        )
        decision = self.generate_decision(
            fields, policy_clauses, fraud_analysis, policy_match, evidence_ids
        )

        claim_record: dict[str, Any] = {
            "id": claim_id,
            "claimId": claim_id,
            "folderName": folder_name,
            "policyId": fields.get("num_police") or "POL-PENDING",
            "vehicleId": fields.get("immatriculation") or "VEH-PENDING",
            "submissionDate": now_iso,
            "source": "live-glm-ocr",
            "processingStatus": "Completed",
            "documents": documents,
            "rawOcrText": raw_ocr_text,
            "fields": fields,
            "extractedFields": structured["extractedFields"],
            "evidenceSnippets": structured["evidenceSnippets"],
            "evidenceStore": evidence_store.to_dict(),
            "policyClauses": policy_clauses,
            "damageEvaluation": damage_evaluation,
            "fraudAnalysis": fraud_analysis,
            "decision": decision,
        }

        self.db.save_claim(claim_record)
        self.db.append_activity(
            {
                "id": f"evt-{claim_id}-dec",
                "claimId": claim_id,
                "type": "decision_generated",
                "title": f"Decision generated: {decision['status']}",
                "description": (
                    f"{claim_id} ({fields.get('nom_prenom') or 'Unknown'}) — "
                    f"Est. repair: {damage_evaluation.get('total_estimated_cost_dh', 0)} DH, "
                    f"Fraud: {fraud_analysis['score']}/100."
                ),
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
        )
        return claim_record

    def re_evaluate(
        self, claim_id: str, updated_fields: dict[str, Any]
    ) -> dict[str, Any] | None:
        existing = self.db.get_claim(claim_id)
        if existing is None:
            return None

        fields = {**existing.get("fields", {}), **updated_fields}
        policy_clauses, policy_match = self.identify_policy_clauses(fields)

        # Re-collect saved damage photo paths if available
        claim_dir = CLAIMS_FILES_DIR / claim_id
        damage_photo_paths: list[str] = []
        for doc in existing.get("documents", []):
            if doc.get("role") == "damage_photo":
                p = claim_dir / doc["name"]
                if p.is_file():
                    damage_photo_paths.append(str(p))

        fraud_analysis = self.assess_fraud_risk(
            fields, policy_match, damage_photo_paths=damage_photo_paths
        )
        structured = {
            "extractedFields": [
                {**item, "value": item.get("value", "")} for item in existing.get("extractedFields", [])
            ]
        }
        source_document = next(
            (doc.get("name") for doc in existing.get("documents", []) if doc.get("role") == "declaration"),
            "declaration.pdf",
        )
        damage_evaluation = existing.get("damageEvaluation") or {
            "damages": {}, "estimated_costs_dh": {}, "total_estimated_cost_dh": 0,
            "details": {"number_of_images": len(damage_photo_paths), "detected_instances": {}},
        }
        evidence_store, evidence_ids = self.build_evidence_store(
            claim_id, source_document, structured, policy_clauses, policy_match, damage_evaluation, fraud_analysis
        )
        decision = self.generate_decision(
            fields, policy_clauses, fraud_analysis, policy_match, evidence_ids
        )

        updated_extracted = []
        evidence_by_field = {
            item.get("key"): item.get("evidenceId")
            for item in structured.get("extractedFields", [])
        }
        for item in existing.get("extractedFields", []):
            key = item.get("key")
            val = fields.get(key)
            if isinstance(val, list):
                str_val = ", ".join(str(x) for x in val)
            elif isinstance(val, bool):
                str_val = "Yes" if val else "No"
            else:
                str_val = str(val or "").strip()
            updated_extracted.append(
                {
                    **item,
                    "value": str_val,
                    "status": "extracted" if str_val else "missing",
                    "note": None,
                    "evidenceId": evidence_by_field.get(key),
                }
            )

        updated_claim = {
            **existing,
            "policyId": fields.get("num_police") or existing.get("policyId", "POL-PENDING"),
            "vehicleId": fields.get("immatriculation") or existing.get("vehicleId", "VEH-PENDING"),
            "fields": fields,
            "extractedFields": updated_extracted,
            "policyClauses": policy_clauses,
            "fraudAnalysis": fraud_analysis,
            "evidenceStore": evidence_store.to_dict(),
            "decision": decision,
        }
        self.db.save_claim(updated_claim)
        self.db.append_activity(
            {
                "id": f"evt-{claim_id}-ver-{int(datetime.now(timezone.utc).timestamp())}",
                "claimId": claim_id,
                "type": "decision_generated",
                "title": f"Verified & re-evaluated: {decision['status']}",
                "description": f"{claim_id} fields verified by reviewer.",
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
        )
        return updated_claim
