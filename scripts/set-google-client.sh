#!/usr/bin/env bash
# Sets the Google OAuth client for "Hubungkan akun Google" (EPIC-043) in .env,
# then redeploys the app. The secret is typed hidden and never printed.
#
#   bash scripts/set-google-client.sh                      # paste ID and secret
#   bash scripts/set-google-client.sh client_secret_x.json # or the JSON file Google gives
set -euo pipefail
cd "$(dirname "$0")/.."
ENV_FILE=.env
CALLBACK="https://agenticreddie.reddie.id/connections/google/callback"

id=""; secret=""
if [ $# -ge 1 ]; then
  [ -f "$1" ] || { echo "File tidak ditemukan: $1"; exit 1; }
  out=$(node -e '
    const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const c = j.web || j.installed || {};
    if (!j.web) console.error("Peringatan: ini bukan client tipe Web application.");
    if (c.redirect_uris && !c.redirect_uris.includes(process.argv[2])) console.error("Peringatan: redirect URI " + process.argv[2] + " belum ada di client ini.");
    process.stdout.write((c.client_id || "") + "\n" + (c.client_secret || ""));
  ' "$1" "$CALLBACK")
  id=$(printf '%s' "$out" | sed -n 1p)
  secret=$(printf '%s' "$out" | sed -n 2p)
else
  read -r -p "Client ID: " id
  read -r -s -p "Client secret (tidak tampil saat ditempel): " secret; echo
fi
id=$(printf '%s' "$id" | tr -d '[:space:]')
secret=$(printf '%s' "$secret" | tr -d '[:space:]')

[[ "$id" =~ ^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$ ]] || { echo "Client ID tidak dikenali. Bentuknya: 1234-abcd.apps.googleusercontent.com"; exit 1; }
[[ "$secret" =~ ^[A-Za-z0-9_-]{20,80}$ ]] || { echo "Client secret tidak dikenali. Biasanya diawali GOCSPX-"; exit 1; }

# Replace (or add) only these two lines; keep the file private.
touch "$ENV_FILE"
tmp=$(mktemp "$ENV_FILE.XXXXXX")
chmod 600 "$tmp"
grep -v -E '^(CHAT_GOOGLE_CLIENT_ID|CHAT_GOOGLE_CLIENT_SECRET)=' "$ENV_FILE" > "$tmp" || true
printf 'CHAT_GOOGLE_CLIENT_ID=%s\nCHAT_GOOGLE_CLIENT_SECRET=%s\n' "$id" "$secret" >> "$tmp"
# Write into the same file (not mv) so its owner, mode and ACL stay.
cat "$tmp" > "$ENV_FILE"
rm -f "$tmp"
unset secret
echo "Tersimpan di $ENV_FILE (Client ID ${id%%-*}-…)."

echo "Deploy ulang app..."
/mnt/hdd2/deploy/apps/agenticreddie/deploy.sh

if docker compose exec -T app sh -c '[ -n "$CHAT_GOOGLE_CLIENT_ID" ] && [ -n "$CHAT_GOOGLE_CLIENT_SECRET" ]'; then
  echo "Selesai. Google aktif: buka Multi Agent → Skill & Koneksi → Koneksi → Hubungkan akun Google saya."
  echo "Pastikan redirect URI di Google Cloud: $CALLBACK"
else
  echo "App belum membaca variabel Google. Cek isi $ENV_FILE."; exit 1
fi
