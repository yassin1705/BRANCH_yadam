"""Validated, deterministic evidence boundary for claim decisions."""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass, field
from typing import Any


SOURCE_TYPES = {"form", "image", "pdf", "audio", "contract"}
CONSISTENCY_STATUSES = {"consistent", "ambiguous", "inconsistent"}
EVIDENCE_ID_RE = re.compile(r"^ev-[a-z0-9-]+$")


def _slug(value: str) -> str:
    result = re.sub(r"[^a-z0-9]+", "-", str(value or "").lower()).strip("-")
    return result or "unknown"


@dataclass
class Evidence:
    evidence_id: str
    source_type: str
    claim: str
    confidence: float
    source_ref: str = ""
    attributes: dict[str, Any] = field(default_factory=dict)


@dataclass
class EvidenceStore:
    """Canonical evidence passed to policy, fraud, consistency, and decision logic."""

    claim_id: str
    domain: str = "auto"
    evidences: list[Evidence] = field(default_factory=list)
    fraud: dict[str, Any] = field(default_factory=lambda: {"score": 0.0, "signals": []})
    consistency: dict[str, Any] = field(
        default_factory=lambda: {"status": "consistent", "issues": []}
    )

    def add(
        self,
        evidence_id: str,
        source_type: str,
        claim: str,
        confidence: float,
        source_ref: str = "",
        attributes: dict[str, Any] | None = None,
    ) -> str:
        if any(item.evidence_id == evidence_id for item in self.evidences):
            return evidence_id
        self.evidences.append(
            Evidence(
                evidence_id=evidence_id,
                source_type=source_type,
                claim=claim,
                confidence=max(0.0, min(1.0, float(confidence))),
                source_ref=source_ref,
                attributes=attributes or {},
            )
        )
        return evidence_id

    def add_field(
        self,
        key: str,
        value: Any,
        source_ref: str,
        confidence: float,
        status: str = "extracted",
    ) -> str:
        source_type = "pdf" if source_ref.lower().endswith(".pdf") else "form"
        text = str(value or "").strip()
        claim = (
            f"Extracted field {key} = {text}."
            if text
            else f"Field {key} is missing from the declaration."
        )
        return self.add(
            f"ev-form-{_slug(key)}",
            source_type,
            claim,
            confidence,
            source_ref,
            {"field": key, "value": value, "status": status},
        )

    def validate(self) -> None:
        if not self.claim_id:
            raise ValueError("EvidenceStore requires claim_id")
        if self.domain != "auto":
            raise ValueError("EvidenceStore domain must be auto")
        seen: set[str] = set()
        for item in self.evidences:
            if item.evidence_id in seen or not EVIDENCE_ID_RE.fullmatch(item.evidence_id):
                raise ValueError(f"Invalid or duplicate evidence_id: {item.evidence_id}")
            if item.source_type not in SOURCE_TYPES:
                raise ValueError(f"Invalid evidence source_type: {item.source_type}")
            if not 0 <= item.confidence <= 1:
                raise ValueError(f"Invalid evidence confidence: {item.evidence_id}")
            seen.add(item.evidence_id)
        score = float(self.fraud.get("score", 0.0))
        if not 0 <= score <= 1:
            raise ValueError("EvidenceStore fraud.score must be between 0 and 1")
        if self.consistency.get("status") not in CONSISTENCY_STATUSES:
            raise ValueError("Invalid EvidenceStore consistency status")
        missing = set(self.fraud.get("signals", [])) - seen
        if missing:
            raise ValueError(f"Fraud signal evidence is missing: {sorted(missing)}")

    def to_dict(self) -> dict[str, Any]:
        self.validate()
        return {
            "claim_id": self.claim_id,
            "domain": self.domain,
            "evidences": [asdict(item) for item in self.evidences],
            "fraud": self.fraud,
            "consistency": self.consistency,
        }
