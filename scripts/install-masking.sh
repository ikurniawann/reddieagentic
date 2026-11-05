#!/usr/bin/env bash
# Sidecar masking dokumen (EPIC-024 T-134).
#
#   bash scripts/install-masking.sh          # inti saja (±120 MB)
#   bash scripts/install-masking.sh --ner    # + model NER untuk benchmark T-137 (±2,5 GB)
#
# Memasang venv Python di deploy/masking/.venv memakai `uv`. pip sistem di mesin
# ini rusak (tidak ada pip/ensurepip, `python3 -m venv` gagal), jadi uv dari
# ~/.hermes/bin adalah satu-satunya jalan yang tidak butuh sudo.
#
# Tidak menyentuh chat-center.service, tidak menyentuh package.json, tidak
# menulis apa pun di luar deploy/masking/. Undo: rm -rf deploy/masking/.venv
set -euo pipefail
cd "$(dirname "$0")/.."

WITH_NER=0
[ "${1:-}" = "--ner" ] && WITH_NER=1

UV="${UV_BIN:-$HOME/.hermes/bin/uv}"
command -v uv >/dev/null 2>&1 && UV="$(command -v uv)"
if [ ! -x "$UV" ]; then
  echo "FAIL: uv tidak ditemukan (dicari di \$UV_BIN, ~/.hermes/bin/uv, dan PATH)." >&2
  echo "      pip sistem rusak, jadi uv wajib. Pasang: curl -LsSf https://astral.sh/uv/install.sh | sh" >&2
  exit 1
fi
echo "==> uv: $("$UV" --version)"

# Binary sistem yang tidak bisa dipasang venv. tesseract + bahasa ind dan
# poppler sudah ada di mesin ini; dicek supaya kegagalan muncul sekarang, bukan
# saat CV pertama diunggah.
missing=()
for b in tesseract pdftotext pdftoppm; do command -v "$b" >/dev/null || missing+=("$b"); done
if command -v tesseract >/dev/null && ! tesseract --list-langs 2>/dev/null | grep -qx ind; then
  missing+=("tesseract bahasa 'ind' (apt install tesseract-ocr-ind)")
fi
if [ ${#missing[@]} -gt 0 ]; then
  echo "FAIL: binary sistem belum ada: ${missing[*]}" >&2
  echo "      Ini butuh sudo dan BUKAN tugas agent — jalankan sendiri, lalu ulangi." >&2
  exit 1
fi
echo "==> binary sistem lengkap (tesseract + bahasa ind, poppler)"

VENV=deploy/masking/.venv
# Idempoten: install ulang (mis. untuk menambah --ner) tidak boleh gagal hanya
# karena venv-nya sudah ada.
if [ -x "$VENV/bin/python" ]; then
  echo "==> venv sudah ada, dipakai lagi: $VENV"
else
  "$UV" venv --python 3.12 "$VENV"
fi

echo "==> mengunci versi ke deploy/masking/requirements.lock"
"$UV" pip compile deploy/masking/requirements.in -o deploy/masking/requirements.lock --quiet
"$UV" pip sync --python "$VENV/bin/python" deploy/masking/requirements.lock

if [ "$WITH_NER" -eq 1 ]; then
  # torch dipasang SENDIRI dari index CPU resmi PyTorch. Kalau digabung sebagai
  # extra-index, resolver bisa memilih wheel CUDA (±3 GB lebih besar) padahal
  # mesin ini tanpa GPU. Sisanya dari PyPI biasa, torch sudah terpenuhi.
  echo "==> torch CPU-only (index resmi PyTorch CPU)"
  "$UV" pip install --python "$VENV/bin/python" --index-url https://download.pytorch.org/whl/cpu torch
  echo "==> transformers + gliner"
  "$UV" pip install --python "$VENV/bin/python" transformers gliner
  # Lock = apa yang benar-benar terpasang, bukan hasil resolusi ulang.
  "$UV" pip freeze --python "$VENV/bin/python" > deploy/masking/requirements-ner.lock
  "$VENV/bin/python" -c "import torch; assert not torch.version.cuda, 'wheel CUDA terpasang, bukan CPU'; print('  ok  torch', torch.__version__, '(CPU)')"
else
  echo "==> NER dilewati (jalankan ulang dengan --ner sebelum T-137)"
fi

echo "==> readiness"
"$VENV/bin/python" deploy/masking/readiness.py
echo "MASKING SIDECAR OK — venv: $VENV"
