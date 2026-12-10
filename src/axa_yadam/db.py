import csv
import json
from pathlib import Path
from typing import Any


class SyntheticClaimsDB:
    """File-based synthetic database backed by base_assurance.csv, claims_db.json, and activity_db.jsonl."""

    def __init__(
        self,
        assurance_csv: Path | str = "base_assurance.csv",
        claims_file: Path | str = "claims_db.json",
        activity_file: Path | str = "activity_db.jsonl",
    ) -> None:
        self.assurance_csv = Path(assurance_csv)
        self.claims_file = Path(claims_file)
        self.activity_file = Path(activity_file)
        self._policies_by_num: dict[str, dict[str, str]] = {}
        self._policies_by_plate: dict[str, dict[str, str]] = {}
        self._load_assurance_csv()

    def _load_assurance_csv(self) -> None:
        if not self.assurance_csv.is_file():
            return
        with self.assurance_csv.open("r", encoding="utf-8", newline="") as f:
            reader = csv.DictReader(f)
            for row in reader:
                pol = (row.get("N de la police") or "").strip().upper()
                plate = (row.get("immatriculation de vehicule") or "").strip().upper()
                if pol:
                    self._policies_by_num[pol] = row
                if plate:
                    self._policies_by_plate[plate] = row

    def lookup_policy(self, num_police: str, immatriculation: str) -> dict[str, Any]:
        pol_key = (num_police or "").strip().upper()
        plate_key = (immatriculation or "").strip().upper()
        by_pol = self._policies_by_num.get(pol_key)
        by_plate = self._policies_by_plate.get(plate_key)
        record = by_pol or by_plate
        return {
            "found": record is not None,
            "matched_by": "policy_number" if by_pol else ("plate" if by_plate else "none"),
            "record": record,
        }

    def list_claims(self) -> list[dict[str, Any]]:
        if not self.claims_file.is_file():
            return []
        try:
            data = json.loads(self.claims_file.read_text(encoding="utf-8"))
            return data if isinstance(data, list) else []
        except (json.JSONDecodeError, OSError):
            return []

    def get_claim(self, claim_id: str) -> dict[str, Any] | None:
        return next((c for c in self.list_claims() if c.get("claimId") == claim_id), None)

    def save_claim(self, claim: dict[str, Any]) -> dict[str, Any]:
        claims = [c for c in self.list_claims() if c.get("claimId") != claim.get("claimId")]
        claims.insert(0, claim)
        self.claims_file.write_text(
            json.dumps(claims, indent=2, ensure_ascii=False), encoding="utf-8"
        )
        return claim

    def delete_claim(self, claim_id: str) -> bool:
        claims = self.list_claims()
        filtered = [c for c in claims if c.get("claimId") != claim_id]
        if len(filtered) == len(claims):
            return False
        self.claims_file.write_text(
            json.dumps(filtered, indent=2, ensure_ascii=False), encoding="utf-8"
        )
        return True

    def clear_claims(self) -> None:
        self.claims_file.write_text("[]", encoding="utf-8")
        self.activity_file.write_text("", encoding="utf-8")

    def list_activity(self, limit: int = 50) -> list[dict[str, Any]]:
        if not self.activity_file.is_file():
            return []
        events: list[dict[str, Any]] = []
        for line in self.activity_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                events.append(json.loads(line))
            except json.JSONDecodeError:
                continue
        events.reverse()
        return events[:limit]

    def append_activity(self, event: dict[str, Any]) -> None:
        with self.activity_file.open("a", encoding="utf-8") as f:
            f.write(json.dumps(event, ensure_ascii=False) + "\n")
