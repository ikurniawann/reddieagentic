#!/bin/sh
# Reddie Bridge installer for macOS and Linux (EPIC-036).
#   curl -fsSL __REDDIE_SERVER__/local/install.sh | sh -s RD-XXXXXXXX
#   curl -fsSL __REDDIE_SERVER__/local/install.sh | sh -s update   (newer bridge, same pairing)
# Installs into ~/.reddie only (no sudo): Node.js 22 if this PC has no Node with
# WebSocket (22.4+, needed for the browser control of EPIC-059),
# the bridge script, and an auto-start entry for your user. Remove with:
#   ~/.reddie/uninstall.sh
set -eu
CODE="${1:-}"
SERVER="__REDDIE_SERVER__"
DIR="$HOME/.reddie"
NODE_VER="v22.12.0"

if [ -z "$CODE" ]; then
  echo "Kode pairing belum ada. Salin perintah lengkap dari halaman Local Connection di console."
  exit 1
fi
if [ "$CODE" = "update" ] && [ ! -f "$DIR/config.json" ]; then
  echo "Reddie Bridge belum terpasang di PC ini. Buat kode pairing di halaman Local Connection."
  exit 1
fi
mkdir -p "$DIR"
chmod 700 "$DIR"

say() { printf '%s\n' "› $*"; }

NODE=""
if command -v node >/dev/null 2>&1; then
  if node -e 'process.exit(typeof WebSocket === "function" ? 0 : 1)' >/dev/null 2>&1; then NODE=$(command -v node); fi
fi
if [ -z "$NODE" ] && [ -x "$DIR/node/bin/node" ]; then NODE="$DIR/node/bin/node"; fi
if [ -z "$NODE" ]; then
  case "$(uname -s)" in Darwin) plat=darwin ;; Linux) plat=linux ;; *) echo "Sistem operasi ini belum didukung."; exit 1 ;; esac
  case "$(uname -m)" in x86_64|amd64) arch=x64 ;; arm64|aarch64) arch=arm64 ;; *) echo "Arsitektur $(uname -m) belum didukung."; exit 1 ;; esac
  file="node-$NODE_VER-$plat-$arch.tar.gz"
  say "mengunduh Node.js $NODE_VER ($plat-$arch) ke $DIR/node"
  curl -fsSL "https://nodejs.org/dist/$NODE_VER/$file" -o "$DIR/$file"
  curl -fsSL "https://nodejs.org/dist/$NODE_VER/SHASUMS256.txt" -o "$DIR/SHASUMS256.txt"
  want=$(grep " $file\$" "$DIR/SHASUMS256.txt" | cut -d' ' -f1)
  if command -v sha256sum >/dev/null 2>&1; then got=$(sha256sum "$DIR/$file" | cut -d' ' -f1); else got=$(shasum -a 256 "$DIR/$file" | cut -d' ' -f1); fi
  if [ -z "$want" ] || [ "$want" != "$got" ]; then echo "Checksum Node.js tidak cocok. Instalasi dibatalkan."; rm -f "$DIR/$file"; exit 1; fi
  rm -rf "$DIR/node" && mkdir -p "$DIR/node"
  tar -xzf "$DIR/$file" -C "$DIR/node" --strip-components 1
  rm -f "$DIR/$file" "$DIR/SHASUMS256.txt"
  NODE="$DIR/node/bin/node"
fi
say "Node.js: $("$NODE" -v)"

say "mengunduh Reddie Bridge"
curl -fsSL "$SERVER/local/bridge.js" -o "$DIR/reddie-bridge.js.new"
mv "$DIR/reddie-bridge.js.new" "$DIR/reddie-bridge.js"

# Stop a bridge that is already running, then pair this PC.
if [ -f "$DIR/bridge.pid" ]; then kill "$(cat "$DIR/bridge.pid")" 2>/dev/null || true; rm -f "$DIR/bridge.pid"; fi
if [ "$CODE" = "update" ]; then
  say "memperbarui Reddie Bridge (pairing tetap)"
else
  say "memasangkan PC dengan kode $CODE"
  "$NODE" "$DIR/reddie-bridge.js" pair "$CODE"
fi

cat > "$DIR/uninstall.sh" <<UNINST
#!/bin/sh
launchctl bootout "gui/\$(id -u)/id.reddie.bridge" 2>/dev/null || true
rm -f "\$HOME/Library/LaunchAgents/id.reddie.bridge.plist"
systemctl --user disable --now reddie-bridge.service 2>/dev/null || true
rm -f "\$HOME/.config/systemd/user/reddie-bridge.service"
[ -f "$DIR/bridge.pid" ] && kill "\$(cat "$DIR/bridge.pid")" 2>/dev/null
rm -rf "$DIR"
echo "Reddie Bridge dihapus dari PC ini."
UNINST
chmod 700 "$DIR/uninstall.sh"

say "memasang auto-start"
if [ "$(uname -s)" = "Darwin" ]; then
  mkdir -p "$HOME/Library/LaunchAgents"
  PL="$HOME/Library/LaunchAgents/id.reddie.bridge.plist"
  cat > "$PL" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>id.reddie.bridge</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$DIR/reddie-bridge.js</string><string>run</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>StandardOutPath</key><string>$DIR/bridge.log</string>
  <key>StandardErrorPath</key><string>$DIR/bridge.log</string>
</dict></plist>
PLIST
  launchctl bootout "gui/$(id -u)/id.reddie.bridge" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$PL"
elif command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then
  mkdir -p "$HOME/.config/systemd/user"
  cat > "$HOME/.config/systemd/user/reddie-bridge.service" <<UNIT
[Unit]
Description=Reddie Bridge
After=network-online.target

[Service]
ExecStart=$NODE $DIR/reddie-bridge.js run
Restart=on-failure
RestartSec=10
StandardOutput=append:$DIR/bridge.log
StandardError=append:$DIR/bridge.log

[Install]
WantedBy=default.target
UNIT
  systemctl --user daemon-reload
  systemctl --user enable --now reddie-bridge.service
else
  nohup "$NODE" "$DIR/reddie-bridge.js" run >>"$DIR/bridge.log" 2>&1 &
  echo "  (auto-start tidak tersedia: bridge berjalan sampai PC dimatikan)"
fi

echo ""
echo "✓ Selesai. Buka lagi halaman Local Connection di console: PC ini akan tampil online."
if [ "$(uname -s)" = "Darwin" ]; then
  echo "  macOS mungkin bertanya apakah \"node\" boleh mengakses Documents, Downloads, atau Desktop. Pilih Izinkan."
fi
