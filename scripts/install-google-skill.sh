#!/usr/bin/env bash
# One-time (owner): give every agent — the WhatsApp bot (Hermes default
# profile) and each profile (Aurix, Dave, Jaden, Joel, Dylan, Nana) — the
# hg-google skill for the office Google account (EPIC-022).
#
#   bash scripts/install-google-skill.sh
#
# Before: connect the Google account in agents.herrygunawan.com → Konfigurasi
# Agent, then make an API key in Settings → Integrasi API with the permissions
# "Membaca Gmail, Calendar & Drive kantor" and "Kirim email / ubah …".
# The key is checked against Chat Center, then stored in
# ~/.config/chat-center-google.key (mode 600). New skills need no Hermes restart.
# Run it again to update the skill everywhere; the stored key is reused.
# Undo: rm -r ~/.hermes/skills/productivity/hg-google ~/.hermes/profiles/*/skills/productivity/hg-google ~/.config/chat-center-google.key
set -euo pipefail
cd "$(dirname "$0")/.."

HH="${HERMES_HOME:-$HOME/.hermes}"
KEYFILE="$HOME/.config/chat-center-google.key"
PORT=$(sed -n 's/^CHAT_PORT=//p' "$HOME/.config/chat-center.env" 2>/dev/null | tail -1)
URL="http://127.0.0.1:${PORT:-8643}"

# Already installed: reuse the stored key (re-running updates the skill files).
KEY=""
if [ -s "$KEYFILE" ]; then
  KEY=$(tr -d '[:space:]' < "$KEYFILE")
  echo "Memakai key yang sudah tersimpan di $KEYFILE (hapus file itu untuk mengganti key)."
fi
[ -n "$KEY" ] || { read -rsp "Tempel API key Chat Center untuk Google (cc_…): " KEY; echo; }
if [[ ! "$KEY" =~ ^cc_[A-Za-z0-9_-]{20,}$ ]]; then echo "Itu bukan API key Chat Center."; exit 1; fi
# No requester on purpose: a valid key with the right permission answers "requester_unknown".
check() {
  curl -s -X POST -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' --data '{}' "$URL/api/v1/google/$1" \
    | python3 -c 'import json,sys; print(json.load(sys.stdin).get("error",""))' 2>/dev/null || true
}
r=$(check calendar-list)
if [ "$r" != requester_unknown ]; then echo "Key ditolak untuk membaca Google ($r). Pastikan izinnya mencakup 'Membaca Gmail, Calendar & Drive kantor'."; exit 1; fi
w=$(check actions)
if [ "$w" != requester_unknown ]; then echo "Peringatan: key ini tidak bisa menulis ($w) — agent hanya bisa membaca. Lanjut."; fi

mkdir -p "$(dirname "$KEYFILE")"
( umask 077; printf '%s\n' "$KEY" > "$KEYFILE" )
chmod 600 "$KEYFILE"

n=0
for skills in "$HH/skills" "$HH"/profiles/*/skills; do
  [ -d "$skills" ] || continue
  dest="$skills/productivity/hg-google"
  mkdir -p "$dest"
  cp -r deploy/hermes/skills/hg-google/. "$dest/"
  chmod +x "$dest/scripts/hg_google.py"
  echo "  + $dest"; n=$((n + 1))
done

echo "OK — skill hg-google terpasang di $n tempat; key di $KEYFILE (hanya bisa dibaca akun ini)."
echo "Uji: tanya agent mana saja \"jadwal Google Calendar minggu ini apa?\""
