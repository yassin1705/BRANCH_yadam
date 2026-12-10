import base64
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

OLLAMA_URL = "http://localhost:11434/api/chat"
MODEL = "glm-ocr"

STRUCTURED_SCHEMA = {
    "type": "object",
    "properties": {
        "nom_prenom": {"type": "string"},
        "num_police": {"type": "string"},
        "immatriculation": {"type": "string"},
        "marque": {"type": "string"},
        "tel_assure": {"type": "string"},
        "date_heure_accident": {"type": "string"},
        "date_mise_circulation": {"type": "string"},
        "tel_conducteur": {"type": "string"},
        "num_permis": {"type": "string"},
        "validite_permis": {"type": "string"},
        "permis_expire": {"type": "boolean"},
        "lieu_accident": {"type": "string"},
        "nature_sinistre": {
            "type": "string",
            "enum": [
                "cas_fortuit",
                "renversement",
                "vandalisme",
                "collision",
                "bris_de_glace",
                "vol",
                "incendie",
                "autres",
            ],
        },
        "points_de_choc": {
            "type": "array",
            "items": {
                "type": "string",
                "enum": ["AVANT", "ARRIERE", "GAUCHE", "DROITE"],
            },
        },
        "circonstances": {"type": "string"},
        "premiere_declaration": {"type": "string", "enum": ["oui", "non"]},
        "type_declaration": {"type": "string", "enum": ["intermediaire", "directe"]},
        "conducteur_blesse": {"type": "string", "enum": ["oui", "non"]},
        "autres_blesses": {"type": "string", "enum": ["oui", "non"]},
        "ivresse": {"type": "string", "enum": ["oui", "non"]},
        "vehicule_roulant": {"type": "string", "enum": ["oui", "non"]},
        "constat_amiable": {"type": "string", "enum": ["oui", "non"]},
        "constat_police": {"type": "string", "enum": ["oui", "non"]},
        "pv_police": {"type": "string", "enum": ["oui", "non"]},
        "recepisse": {"type": "string", "enum": ["oui", "non"]},
        "appel_assistance": {"type": "string", "enum": ["oui", "non"]},
        "appel_remorquage": {"type": "string", "enum": ["oui", "non"]},
        "assistance_precision": {"type": "string"},
        "remorquage_precision": {"type": "string"},
    },
    "required": [
        "nom_prenom",
        "num_police",
        "immatriculation",
        "marque",
        "tel_assure",
        "date_heure_accident",
        "date_mise_circulation",
        "tel_conducteur",
        "num_permis",
        "validite_permis",
        "permis_expire",
        "lieu_accident",
        "nature_sinistre",
        "points_de_choc",
        "circonstances",
        "premiere_declaration",
        "type_declaration",
        "conducteur_blesse",
        "autres_blesses",
        "ivresse",
        "vehicule_roulant",
        "constat_amiable",
        "constat_police",
        "pv_police",
        "recepisse",
        "appel_assistance",
        "appel_remorquage",
        "assistance_precision",
        "remorquage_precision",
    ],
}


def call_glm_ocr(prompt: str, image_b64: str, response_schema: dict | None = None) -> str:
    payload: dict = {
        "model": MODEL,
        "stream": False,
        "options": {"num_ctx": 16384, "num_predict": 4096, "temperature": 0},
        "messages": [
            {
                "role": "user",
                "content": prompt,
                "images": [image_b64],
            }
        ],
    }
    if response_schema is not None:
        payload["format"] = response_schema

    req = urllib.request.Request(
        OLLAMA_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=180) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.URLError as exc:
        raise RuntimeError(
            f"Could not connect to Ollama at {OLLAMA_URL}. Make sure Ollama is running and '{MODEL}' is pulled."
        ) from exc

    return data["message"]["content"]


def extract_document(image_path: Path) -> tuple[str, dict]:
    image_b64 = base64.b64encode(image_path.read_bytes()).decode("utf-8")

    unstructured = call_glm_ocr("Text Recognition:", image_b64).strip()

    structured_prompt = (
        "Extract the claim form data into the JSON schema using the image and OCR text.\n"
        "Rules:\n"
        "- For circonstances, extract the handwritten accident description sentence.\n"
        "- For checkboxes and points_de_choc, include only marked/checked values.\n"
        "- Use \"\" for assistance_precision and remorquage_precision if blank.\n\n"
        f"OCR text:\n{unstructured}"
    )
    structured_raw = call_glm_ocr(
        structured_prompt, image_b64, response_schema=STRUCTURED_SCHEMA
    )
    structured = json.loads(structured_raw)
    return unstructured, structured


def main() -> None:
    if len(sys.argv) > 1:
        raw_path = sys.argv[1]
    else:
        raw_path = input("Enter image path (e.g. dataset/images/img_00001.png): ").strip()

    raw_path = raw_path.strip("'\"")
    image_path = Path(raw_path).expanduser()
    if not image_path.is_file():
        print(f"Error: file not found: {image_path}", file=sys.stderr)
        sys.exit(1)

    unstructured, structured = extract_document(image_path)

    print("\n" + "=" * 60)
    print("UNSTRUCTURED OUTPUT (glm-ocr)")
    print("=" * 60)
    print(unstructured)

    print("\n" + "=" * 60)
    print("STRUCTURED OUTPUT (JSON)")
    print("=" * 60)
    print(json.dumps(structured, indent=2, ensure_ascii=False))
