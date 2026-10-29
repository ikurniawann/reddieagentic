#!/usr/bin/env bash
# One-time (owner): let the WhatsApp agent (Hermes default profile, bot "Aurix") know who is
# in the group it is answering (EPIC-008 T-122). Installs the Hermes plugin
# deploy/hermes/plugins/wa-group-context, shows what it would tell the agent for each
# group, enables it, and restarts hermes-gateway after you confirm.
#
#   bash scripts/install-wa-group-context.sh
#
# Read-only towards WhatsApp: the plugin only asks the local bridge (GET /chat/<id>) and
# reads the session's LID mapping and the group archive. It changes no Hermes code.
# Undo: hermes plugins disable wa-group-context && systemctl --user restart hermes-gateway
#       (then optionally: rm -r ~/.hermes/plugins/wa-group-context)
set -euo pipefail
cd "$(dirname "$0")/.."

HH="${HERMES_HOME:-$HOME/.hermes}"
SRC=deploy/hermes/plugins/wa-group-context
DEST="$HH/plugins/wa-group-context"
SESSION="$HH/whatsapp/session"
ARCHIVE=$(sed -n 's/^WHATSAPP_GROUP_ARCHIVE=//p' "$HH/.env" 2>/dev/null | tail -1)

mkdir -p "$DEST"
cp "$SRC/plugin.yaml" "$SRC/__init__.py" "$SRC/members.py" "$DEST/"
echo "OK — plugin disalin ke $DEST"

echo
echo "Pratinjau — yang akan diterima Aurix di tiap grup:"
python3 - "$DEST" "$SESSION" "$ARCHIVE" <<'PY'
import json, sys
sys.path.insert(0, sys.argv[1])
import members as M
gc = M.GroupContext(bridge_url="http://127.0.0.1:3010", session_dir=sys.argv[2], archive_path=sys.argv[3])
gc.archive.refresh()
groups = list(gc.archive.speakers)[-5:]
if not groups:
    print("  (belum ada grup di arsip — daftar akan muncul saat ada pesan grup)")
for g in groups:
    note = gc.for_turn(platform="whatsapp", chat_id=g, session_id="preview-" + g)
    print("\n" + "\n".join("  " + l for l in (note or f"(tidak ada data untuk {g})").splitlines()))
PY

echo
hermes plugins enable --no-allow-tool-override wa-group-context
read -rp "Restart hermes-gateway sekarang supaya plugin aktif? [y/N] " ok || ok=
if [[ "$ok" =~ ^[Yy]$ ]]; then
  systemctl --user restart hermes-gateway
  for _ in $(seq 1 45); do
    if curl -fsS -m 2 http://127.0.0.1:3010/health 2>/dev/null | grep -q '"connected"'; then
      echo "OK — hermes-gateway jalan lagi, WhatsApp terhubung."; exit 0
    fi
    sleep 2
  done
  echo "Gateway sudah di-restart, tapi bridge WhatsApp belum 'connected' setelah 90 dtk."
  echo "Cek: systemctl --user status hermes-gateway"; exit 1
else
  echo "Belum aktif. Nanti jalankan: systemctl --user restart hermes-gateway"
fi
