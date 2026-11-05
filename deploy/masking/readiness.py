#!/usr/bin/env python3
"""Readiness check sidecar masking (EPIC-024 T-134).

Dijalankan oleh scripts/install-masking.sh dan bisa dipanggil manual:

    deploy/masking/.venv/bin/python deploy/masking/readiness.py

Keluar 0 kalau semua komponen wajib ada, 1 kalau ada yang hilang. Komponen NER
bersifat opsional di tahap ini: install-nya terpisah (requirements-ner.in), dan
sampai T-137 selesai modelnya belum dipilih.
"""
import json
import shutil
import subprocess
import sys

REQUIRED = ["pymupdf", "pytesseract", "cv2", "PIL", "lxml", "numpy"]
OPTIONAL = ["torch", "transformers", "gliner"]


def version(mod):
    for attr in ("__version__", "version", "VersionBind"):
        v = getattr(mod, attr, None)
        if isinstance(v, str):
            return v
    return "?"


def probe(names):
    out = {}
    for name in names:
        try:
            out[name] = version(__import__(name))
        except Exception as err:            # noqa: BLE001 — laporkan, jangan jatuh
            out[name] = f"MISSING ({type(err).__name__})"
    return out


def tesseract():
    exe = shutil.which("tesseract")
    if not exe:
        return {"bin": "MISSING", "langs": []}
    try:
        langs = subprocess.run([exe, "--list-langs"], capture_output=True, text=True,
                               timeout=20, check=False).stdout.splitlines()[1:]
    except Exception:                        # noqa: BLE001
        langs = []
    return {"bin": exe, "langs": sorted(l.strip() for l in langs if l.strip())}


def main():
    report = {
        "python": sys.version.split()[0],
        "required": probe(REQUIRED),
        "optional_ner": probe(OPTIONAL),
        "tesseract": tesseract(),
        "poppler": {b: shutil.which(b) or "MISSING" for b in ("pdftotext", "pdftoppm")},
    }
    missing = [k for k, v in report["required"].items() if v.startswith("MISSING")]
    if report["tesseract"]["bin"] == "MISSING":
        missing.append("tesseract")
    # Jalur PDF scan butuh bahasa Indonesia; tanpa itu OCR CV Indonesia tidak layak.
    if "ind" not in report["tesseract"]["langs"]:
        missing.append("tesseract-lang:ind")
    for b, p in report["poppler"].items():
        if p == "MISSING":
            missing.append(b)
    report["missing"] = missing
    report["ready"] = not missing
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 0 if not missing else 1


if __name__ == "__main__":
    sys.exit(main())
