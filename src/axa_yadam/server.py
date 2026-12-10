import base64
import json
import mimetypes
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlparse

from axa_yadam.db import SyntheticClaimsDB
from axa_yadam.pipeline import CLAIMS_FILES_DIR, ClaimProcessingPipeline, PipelineError

db = SyntheticClaimsDB()
pipeline = ClaimProcessingPipeline(db)


def check_ollama_health() -> dict[str, Any]:
    try:
        with urllib.request.urlopen("http://localhost:11434/api/tags", timeout=3) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        has_glm = any(m.get("name", "").startswith("glm-ocr") for m in data.get("models", []))
        return {
            "operational": has_glm,
            "provider": "backend-api",
            "modelName": "glm-ocr",
            "message": (
                "Yadam Backend API & GLM-OCR operational."
                if has_glm
                else "Backend running, but glm-ocr is not pulled in Ollama."
            ),
        }
    except Exception:
        return {
            "operational": False,
            "provider": "backend-api",
            "modelName": "glm-ocr",
            "message": "Backend running, but Ollama (localhost:11434) is unreachable.",
        }


class YadamRequestHandler(BaseHTTPRequestHandler):
    def _send_json(self, status: int, payload: Any) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self._send_json(204, {})

    def do_GET(self) -> None:
        path = urlparse(self.path).path

        if path == "/api/health":
            self._send_json(200, check_ollama_health())
            return

        if path == "/api/claims":
            self._send_json(200, db.list_claims())
            return

        if path.startswith("/api/claims/"):
            claim_id = path.removeprefix("/api/claims/").strip("/")
            claim = db.get_claim(claim_id)
            if claim is None:
                self._send_json(404, {"error": f"Claim {claim_id} not found"})
            else:
                self._send_json(200, claim)
            return

        if path.startswith("/api/files/"):
            rel = unquote(path.removeprefix("/api/files/")).strip("/")
            parts = rel.split("/", 1)
            if len(parts) != 2:
                self._send_json(400, {"error": "Invalid file path"})
                return
            claim_id, fname = parts
            safe_path = (CLAIMS_FILES_DIR / Path(claim_id).name / Path(fname).name).resolve()
            if not str(safe_path).startswith(str(CLAIMS_FILES_DIR.resolve())) or not safe_path.is_file():
                self._send_json(404, {"error": "File not found"})
                return
            data = safe_path.read_bytes()
            ctype, _ = mimetypes.guess_type(str(safe_path))
            self.send_response(200)
            self.send_header("Content-Type", ctype or "application/octet-stream")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(data)
            return

        if path == "/api/activity":
            self._send_json(200, db.list_activity())
            return

        self._send_json(404, {"error": "Not found"})

    def do_DELETE(self) -> None:
        path = urlparse(self.path).path

        if path == "/api/claims":
            db.clear_claims()
            self._send_json(200, {"cleared": True})
            return

        if path.startswith("/api/claims/"):
            claim_id = path.removeprefix("/api/claims/").strip("/")
            deleted = db.delete_claim(claim_id)
            if not deleted:
                self._send_json(404, {"error": f"Claim {claim_id} not found"})
            else:
                self._send_json(200, {"deleted": claim_id})
            return

        self._send_json(404, {"error": "Not found"})

    def do_PUT(self) -> None:
        path = urlparse(self.path).path
        if not path.startswith("/api/claims/"):
            self._send_json(404, {"error": "Not found"})
            return

        claim_id = path.removeprefix("/api/claims/").strip("/")
        length = int(self.headers.get("Content-Length", "0"))
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception as exc:
            self._send_json(400, {"error": str(exc)})
            return

        updated = pipeline.re_evaluate(claim_id, payload)
        if updated is None:
            self._send_json(404, {"error": f"Claim {claim_id} not found"})
        else:
            self._send_json(200, updated)

    def do_POST(self) -> None:
        path = urlparse(self.path).path
        if path not in {"/api/claims/process", "/api/claims/process-folder"}:
            self._send_json(404, {"error": "Not found"})
            return

        length = int(self.headers.get("Content-Length", "0"))
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
            if path == "/api/claims/process-folder" or isinstance(payload.get("files"), list):
                folder_name = payload.get("folderName")
                raw_files = payload.get("files") or []
                bundle = []
                for item in raw_files:
                    bundle.append(
                        {
                            "filename": str(item.get("filename") or "document.png"),
                            "mimeType": str(item.get("mimeType") or "image/png"),
                            "rawBytes": base64.b64decode(str(item.get("contentBase64") or "")),
                        }
                    )
            else:
                folder_name = None
                bundle = [
                    {
                        "filename": str(payload.get("filename") or "document.png"),
                        "mimeType": str(payload.get("mimeType") or "image/png"),
                        "rawBytes": base64.b64decode(str(payload.get("contentBase64") or "")),
                    }
                ]
        except Exception as exc:
            self._send_json(
                400,
                {
                    "stage": "validation",
                    "title": "Invalid Request Payload",
                    "message": str(exc),
                    "recovery": "Re-upload valid image/PDF files.",
                },
            )
            return

        try:
            claim = pipeline.run_bundle(bundle, folder_name=folder_name)
            self._send_json(200, claim)
        except PipelineError as err:
            self._send_json(
                422,
                {
                    "stage": err.stage,
                    "title": err.title,
                    "message": err.message,
                    "recovery": err.recovery,
                },
            )
        except Exception as exc:
            self._send_json(
                500,
                {
                    "stage": "decision",
                    "title": "Internal Processing Error",
                    "message": str(exc),
                    "recovery": "Check backend logs and retry.",
                },
            )


def run_server(host: str = "127.0.0.1", port: int = 8000) -> None:
    server = ThreadingHTTPServer((host, port), YadamRequestHandler)
    print(f"Yadam backend API listening on http://{host}:{port}")
    server.serve_forever()


if __name__ == "__main__":
    run_server()
