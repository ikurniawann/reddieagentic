#!/usr/bin/env python3
"""The HG office Google account (Gmail, Calendar, Drive) through Chat Center (EPIC-022).

Who is asking and from which chat are NOT arguments: they come from the
HERMES_SESSION_* variables the Hermes gateway sets on every command, so the
model cannot pick them. Reading runs at once; anything that writes is only
proposed — show its summary to the person, and run `confirm` only after they
said yes in their next message.

  hg_google.py gmail-search --q "is:unread newer_than:2d" [--max 10]
  hg_google.py gmail-read --id <messageId>
  hg_google.py calendar-list [--days 7] [--from "YYYY-MM-DD HH:MM"] [--q text]
  hg_google.py drive-search [--q text] [--max 10]
  hg_google.py drive-read --id <fileId>
  hg_google.py propose email_send --json '{"to": "a@x.com", "subject": "...", "body": "..."}'
  hg_google.py propose email_draft|event_create|event_update|event_delete|file_trash --json '{...}'
  hg_google.py propose file_upload --file /path/to/file [--json '{"folderId": "...", "convert": true}']
  hg_google.py confirm <actionId>
  hg_google.py cancel <actionId>

Prints one JSON object. Relay "reply" when present; on failure relay "message".
"""
import argparse
import base64
import json
import mimetypes
import os
import sys
import urllib.error
import urllib.request

BASE = os.environ.get("CHAT_CENTER_URL", "http://127.0.0.1:8643")
KEY_FILE = os.path.expanduser(os.environ.get("HG_GOOGLE_KEY_FILE", "~/.config/chat-center-google.key"))
MAX_UPLOAD = 10 * 1024 * 1024


def out(obj, code=0):
    print(json.dumps(obj, ensure_ascii=False))
    sys.exit(code)


def api_key():
    try:
        with open(KEY_FILE, encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        out({"ok": False, "error": "no_key", "message": "Akses Google belum dipasang untuk agent (scripts/install-google-skill.sh)."}, 1)


def requester():
    return {
        "platform": os.environ.get("HERMES_SESSION_PLATFORM", ""),
        "chatId": os.environ.get("HERMES_SESSION_CHAT_ID", ""),
        "waId": os.environ.get("HERMES_SESSION_USER_ID", ""),
        "waIdAlt": os.environ.get("HERMES_SESSION_USER_ID_ALT", ""),
    }


def call(path, body):
    body = dict(body, requester=requester())
    req = urllib.request.Request(BASE + "/api/v1/google/" + path, data=json.dumps(body).encode(), method="POST",
                                 headers={"Authorization": "Bearer " + api_key(), "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        try:
            err = json.load(e)
        except Exception:
            err = {"error": "http_%d" % e.code, "message": "Chat Center menolak permintaan (HTTP %d)." % e.code}
        out({"ok": False, **err}, 1)
    except (urllib.error.URLError, TimeoutError) as e:
        out({"ok": False, "error": "unreachable", "message": "Chat Center tidak bisa dihubungi (%s)." % getattr(e, "reason", e)}, 1)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("gmail-search"); s.add_argument("--q", default=""); s.add_argument("--max", type=int, default=10)
    s = sub.add_parser("gmail-read"); s.add_argument("--id", required=True)
    s = sub.add_parser("calendar-list"); s.add_argument("--days", type=int, default=7); s.add_argument("--from", dest="start"); s.add_argument("--q", default="")
    s = sub.add_parser("drive-search"); s.add_argument("--q", default=""); s.add_argument("--max", type=int, default=10)
    s = sub.add_parser("drive-read"); s.add_argument("--id", required=True)
    s = sub.add_parser("propose")
    s.add_argument("action", choices=["email_send", "email_draft", "event_create", "event_update", "event_delete", "file_upload", "file_trash"])
    s.add_argument("--json", default="{}", help="parameter aksi (JSON)")
    s.add_argument("--file", help="file_upload: path file yang diunggah")
    for name in ("confirm", "cancel"):
        s = sub.add_parser(name); s.add_argument("action_id", type=int)
    a = p.parse_args()

    if a.cmd in ("gmail-search", "drive-search"):
        out(call(a.cmd, {"q": a.q, "max": a.max}))
    if a.cmd in ("gmail-read", "drive-read"):
        out(call(a.cmd, {"id": a.id}))
    if a.cmd == "calendar-list":
        body = {"days": a.days, "q": a.q}
        if a.start:
            body["from"] = a.start
        out(call(a.cmd, body))
    if a.cmd == "propose":
        try:
            params = json.loads(a.json)
            if not isinstance(params, dict):
                raise ValueError
        except ValueError:
            out({"ok": False, "error": "bad_json", "message": "--json harus berupa objek JSON."}, 1)
        if a.action == "file_upload":
            if not a.file:
                out({"ok": False, "error": "no_file", "message": "file_upload butuh --file."}, 1)
            try:
                if os.path.getsize(a.file) > MAX_UPLOAD:
                    out({"ok": False, "error": "too_big", "message": "File maksimal 10 MB."}, 1)
                with open(a.file, "rb") as f:
                    params["contentBase64"] = base64.b64encode(f.read()).decode()
            except OSError as e:
                out({"ok": False, "error": "no_file", "message": "File tidak bisa dibaca: %s" % e}, 1)
            params.setdefault("name", os.path.basename(a.file))
            params.setdefault("mimeType", mimetypes.guess_type(a.file)[0] or "application/octet-stream")
        out(call("actions", {"action": a.action, "params": params}))
    out(call("actions/%d/%s" % (a.action_id, a.cmd), {}))


if __name__ == "__main__":
    main()
