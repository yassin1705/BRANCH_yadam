import base64
import json
from datetime import datetime, timezone
from typing import Any

from axa_yadam import STRUCTURED_SCHEMA, call_glm_ocr
from axa_yadam.db import SyntheticClaimsDB


class PipelineError(Exception):
    def __init__(self, stage: str, title: str, message: str, recovery: str) -> None:
        super().__init__(message)
        self.stage = stage
        self.title = title
        self.message = message
        self.recovery = recovery


class ClaimProcessingPipeline:
    """Rule-based and GLM-OCR powered 6-step claim processing pipeline."""

    MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024
    ALLOWED_EXTENSIONS = {"png", "jpg", "jpeg"}

    def __init__(self, db: SyntheticClaimsDB) -> None:
        self.db = db

    # 01. Document Validation
    def validate_document(
        self, filename: str, mime_type: str, raw_bytes: bytes
    ) -> dict[str, Any]:
        ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
        if ext not in self.ALLOWED_EXTENSIONS and mime_type not in {
            "image/png",
            "image/jpeg",
            "image/jpg",
        }:
            raise PipelineError(
                "validation",
                "Unsupported File Format",
                f'"{filename}" is not supported by GLM-OCR. Upload PNG, JPG, or JPEG scans.',
                "Convert the document to PNG/JPG and re-upload.",
            )
        if len(raw_bytes) == 0:
            raise PipelineError(
                "validation",
                "Invalid Empty Document",
                f'"{filename}" is 0 bytes and cannot be processed.',
                "Select a valid non-empty image file.",
            )
        if len(raw_bytes) > self.MAX_FILE_SIZE_BYTES:
            raise PipelineError(
                "validation",
                "File Exceeds Size Limit",
                f'"{filename}" exceeds the 15 MB limit.',
                "Compress or resize the scan under 15 MB.",
            )
        return {
            "valid": True,
            "filename": filename,
            "size": len(raw_bytes),
            "ext": ext,
        }

    # 02. OCR & Information Extraction
    def extract_ocr(self, raw_bytes: bytes, filename: str) -> str:
        image_b64 = base64.b64encode(raw_bytes).decode("utf-8")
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
        self, raw_bytes: bytes, unstructured_text: str, filename: str
    ) -> dict[str, Any]:
        image_b64 = base64.b64encode(raw_bytes).decode("utf-8")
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

    # 05. Fraud Risk Assessment
    def assess_fraud_risk(
        self, fields: dict[str, Any], policy_match: dict[str, Any]
    ) -> dict[str, Any]:
        indicators: list[dict[str, Any]] = []
        score = 8

        if fields.get("permis_expire"):
            score += 35
            indicators.append(
                {
                    "id": "ind-expired-license",
                    "title": "Expired Driver License",
                    "severity": "High",
                    "description": "Driver license validity date precedes the declared accident date.",
                    "evidence": f"License {fields.get('num_permis') or 'N/A'} valid until {fields.get('validite_permis') or 'N/A'}",
                    "confidence": 0.95,
                }
            )

        if not policy_match.get("found"):
            score += 20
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
            score += 20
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

        if (
            fields.get("appel_assistance") == "oui"
            and not str(fields.get("assistance_precision") or "").strip()
        ):
            score += 12
            indicators.append(
                {
                    "id": "ind-assistance-mismatch",
                    "title": "Assistance Requested Without Provider",
                    "severity": "Low",
                    "description": "Assistance checkbox is marked oui without specifying a provider.",
                    "evidence": 'appel_assistance = "oui", assistance_precision = ""',
                    "confidence": 0.82,
                }
            )

        score = min(100, score)
        level = "High" if score >= 60 else ("Medium" if score >= 30 else "Low")
        return {
            "score": score,
            "level": level,
            "indicators": indicators,
            "summary": (
                "No significant anomaly or fraud-risk indicators detected."
                if not indicators
                else f"{len(indicators)} risk indicator(s) flagged for verification. Indicators are signals, not proof of fraud."
            ),
        }

    # 06. Explainable Decision Generation
    def generate_decision(
        self,
        fields: dict[str, Any],
        policy_clauses: list[dict[str, Any]],
        fraud_analysis: dict[str, Any],
        policy_match: dict[str, Any],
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

        if not policy_match.get("found"):
            human_reasons.append("Policy number / plate not matched in base_assurance.csv.")
        if fields.get("conducteur_blesse") == "oui" or fields.get("autres_blesses") == "oui":
            human_reasons.append("Bodily injury reported; mandatory adjuster review required.")
        if fields.get("premiere_declaration") == "non":
            human_reasons.append("Marked as subsequent declaration; verify prior claim history.")
        if missing_docs:
            human_reasons.append(f"Missing supporting document(s): {', '.join(missing_docs)}.")
        if contradictions:
            human_reasons.append("Contradictory form entries require manual verification.")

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

        supporting_evidence = [
            f"Policyholder: {fields['nom_prenom']} (Policy {fields.get('num_police') or 'N/A'})"
            if fields.get("nom_prenom")
            else "",
            f"Vehicle: {fields.get('marque') or 'N/A'} ({fields.get('immatriculation') or 'N/A'})"
            if fields.get("marque")
            else "",
            f'Circumstances: "{fields["circonstances"]}"'
            if fields.get("circonstances")
            else "",
        ]

        return {
            "status": status,
            "summary": summary,
            "applicableClauses": [
                f"{c['code']} — {c['title']}"
                for c in policy_clauses
                if c["applicability"] == "Applicable"
            ],
            "supportingEvidence": [s for s in supporting_evidence if s],
            "missingDocuments": missing_docs,
            "contradictionsDetected": contradictions,
            "fraudIndicators": [
                f"{i['title']} ({i['severity']})" for i in fraud_analysis["indicators"]
            ],
            "humanReviewReasons": human_reasons,
            "disclaimer": "AI-generated assessment. Final claim validation remains subject to authorized human review.",
        }

    def run(self, filename: str, mime_type: str, raw_bytes: bytes) -> dict[str, Any]:
        now_iso = datetime.now(timezone.utc).isoformat()
        claim_id = f"CLM-{datetime.now(timezone.utc).strftime('%H%M%S')}"

        self.validate_document(filename, mime_type, raw_bytes)
        self.db.append_activity(
            {
                "id": f"evt-{claim_id}-up",
                "claimId": claim_id,
                "type": "uploaded",
                "title": "Document uploaded",
                "description": f"{filename} validated for processing.",
                "timestamp": now_iso,
            }
        )

        raw_ocr_text = self.extract_ocr(raw_bytes, filename)
        self.db.append_activity(
            {
                "id": f"evt-{claim_id}-ocr",
                "claimId": claim_id,
                "type": "ocr_completed",
                "title": "OCR extraction completed",
                "description": f"GLM-OCR extracted {len(raw_ocr_text)} characters from {filename}.",
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
        )

        structured = self.structure_evidence(raw_bytes, raw_ocr_text, filename)
        fields = structured["fields"]

        policy_clauses, policy_match = self.identify_policy_clauses(fields)
        fraud_analysis = self.assess_fraud_risk(fields, policy_match)
        decision = self.generate_decision(fields, policy_clauses, fraud_analysis, policy_match)

        claim_record: dict[str, Any] = {
            "id": claim_id,
            "claimId": claim_id,
            "policyId": fields.get("num_police") or "POL-PENDING",
            "vehicleId": fields.get("immatriculation") or "VEH-PENDING",
            "submissionDate": now_iso,
            "source": "live-glm-ocr",
            "processingStatus": "Completed",
            "documents": [
                {
                    "id": f"doc-{claim_id}",
                    "name": filename,
                    "mimeType": mime_type,
                    "size": len(raw_bytes),
                    "status": "processed",
                    "ocrText": raw_ocr_text,
                }
            ],
            "rawOcrText": raw_ocr_text,
            "fields": fields,
            "extractedFields": structured["extractedFields"],
            "evidenceSnippets": structured["evidenceSnippets"],
            "policyClauses": policy_clauses,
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
                "description": f"{claim_id} ({fields.get('nom_prenom') or 'Unknown'}) saved to synthetic DB.",
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
        )
        return claim_record

    def re_evaluate(self, claim_id: str, updated_fields: dict[str, Any]) -> dict[str, Any] | None:
        existing = self.db.get_claim(claim_id)
        if existing is None:
            return None

        fields = {**existing.get("fields", {}), **updated_fields}
        policy_clauses, policy_match = self.identify_policy_clauses(fields)
        fraud_analysis = self.assess_fraud_risk(fields, policy_match)
        decision = self.generate_decision(fields, policy_clauses, fraud_analysis, policy_match)

        # Update extractedFields values to reflect user verification
        updated_extracted = []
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
