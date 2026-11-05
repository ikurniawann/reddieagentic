#!/usr/bin/env python3
"""Masking worker for document uploads (EPIC-024 T-135).

A long-lived process, not a per-file command. Loading the local NER model costs
5-15 seconds (T-137); paying that on every upload would make every attachment
in the app feel broken. server.js spawns this once, lazily, on the first
document upload and keeps it.

Protocol: one JSON object per line on stdin, one JSON object per line on stdout.

    -> {"id":"1","op":"ping"}
    <- {"id":"1","ok":true,"ready":true,"ops":[...]}

    -> {"id":"2","op":"detect","text":"NIK 3204...","..."}
    <- {"id":"2","ok":true,"findings":[{"kind":"NIK","start":4,"end":24,"token":"[NIK_1]"}],"log":{"NIK":1}}

    -> {"id":"3","op":"mask_text","text":"..."}
    <- {"id":"3","ok":true,"text":"NIK [NIK_1]","findings":[...],"log":{"NIK":1}}

Guarantees this process makes to the caller:

  * No network. Nothing here opens a socket, and no request text ever leaves
    the process. Masking must happen on our own server, before any model.
  * It never dies on bad input. A malformed line or a detector raising becomes
    {"ok":false,"error":...} for that id; the loop keeps serving.
  * It never returns partial masking. Either every finding was replaced, or the
    call fails -- the caller treats a failure as "reject the upload", never as
    "pass the document through".
  * Values are never echoed back. The caller gets kinds, offsets and tokens so
    it can draw the review page, plus a count per kind for the log. The raw
    values stay in this process, and are dropped when the call returns (the
    user chose not to keep a token map).

File operations (PDF, OOXML/ODF, OCR) arrive as further ops in T-138..T-141.
Run `maskcv.py --self-test` for a quick smoke check of the text path.
"""
import json
import sys

import detectors

OPS = ("ping", "detect", "mask_text", "mask_pdf")

# The model is loaded once, on the first document that needs it, and kept for
# the life of the process. ~44s for cahya/bert-base-indonesian-NER, which is
# exactly why this is a worker and not a per-file command.
_backend = None
_backend_error = None


def backend():
    """The NER backend, or None when names cannot be masked.

    Returning None is never silently tolerated by the caller: an op that needs
    names raises instead, so a document is rejected rather than passed on with
    every person's name still readable.
    """
    global _backend, _backend_error
    if _backend is None and _backend_error is None:
        try:
            import ner
            _backend = ner.HfBackend()
        except Exception as err:                        # noqa: BLE001
            _backend_error = f"{type(err).__name__}: {err}"
    return _backend
MAX_TEXT = 2_000_000          # ~2 MB of text; bigger documents are rejected upstream (T-144)


def handle(req):
    op = req.get("op")
    if op == "ping":
        return {"ready": True, "ops": list(OPS)}

    if op in ("detect", "mask_text"):
        text = req.get("text")
        if not isinstance(text, str):
            raise ValueError("field 'text' wajib berupa string")
        if len(text) > MAX_TEXT:
            raise ValueError(f"teks terlalu panjang ({len(text)} > {MAX_TEXT})")
        masked, findings, log = detectors.mask_text(text)
        out = {"findings": findings, "log": log}
        if op == "mask_text":
            out["text"] = masked
        return out

    if op == "mask_pdf":
        src, dst = req.get("src"), req.get("dst")
        if not isinstance(src, str) or not isinstance(dst, str):
            raise ValueError("field 'src' dan 'dst' wajib berupa path")
        be = backend()
        if be is None:
            # Fail closed. A PDF masked without the name layer would hand the
            # candidate's identity straight to the model.
            raise RuntimeError(f"model NER tidak bisa dimuat, dokumen ditolak ({_backend_error})")
        import pdfmask
        try:
            rep = pdfmask.mask(src, dst, backend=be)
        except pdfmask.MaskingFailed as err:
            # The message already says which check refused and why; a prefix
            # here only mislabels a pre-check as a verification failure.
            raise RuntimeError(str(err)) from err
        return {"findings": rep["findings"], "log": rep["log"], "text": rep["text"]}

    raise ValueError(f"op tidak dikenal: {op!r}")


def serve(stdin=None, stdout=None):
    stdin = stdin or sys.stdin
    stdout = stdout or sys.stdout
    for line in stdin:
        line = line.strip()
        if not line:
            continue
        rid = None
        try:
            req = json.loads(line)
            rid = req.get("id")
            res = {"id": rid, "ok": True}
            res.update(handle(req))
        except Exception as err:                        # noqa: BLE001 — a bad call must not kill the worker
            res = {"id": rid, "ok": False, "error": f"{type(err).__name__}: {err}"}
        stdout.write(json.dumps(res, ensure_ascii=False) + "\n")
        stdout.flush()
    return 0


def self_test():
    sample = ("Nama: Budi Santoso\nNIK: 3204 1512 9003 0002\n"
              "No HP: +62 812-3456-7890 / 081234567890\nEmail: budi@example.com\n"
              "Alamat: Jl. Merdeka No. 10, RT 003/RW 004, Kec. Coblong, Bandung 40132\n"
              "Tanggal lahir: 15 Desember 1990\nLinkedIn: linkedin.com/in/budisantoso\n"
              "Pengalaman: PT Maju Jaya, 2015-2020. Gaji diharapkan: Rp 12.000.000\n")
    masked, findings, log = detectors.mask_text(sample)
    print(masked)
    print(json.dumps({"log": log, "n": len(findings)}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    if "--self-test" in sys.argv:
        sys.exit(self_test())
    sys.exit(serve())
