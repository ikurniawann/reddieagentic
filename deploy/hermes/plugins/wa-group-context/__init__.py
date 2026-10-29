"""wa-group-context — the agent knows who is in the WhatsApp group it is answering.

``pre_llm_call``: on a WhatsApp group turn, attach the group's name and members (names,
the @id WhatsApp shows in mentions, the bot itself marked) to the user message; see
``members.GroupContext`` for when it is (re)sent. Read-only: it asks the local bridge and
reads the WhatsApp session's LID mapping and the group archive. Env overrides:
``WA_GROUP_CONTEXT_BRIDGE_URL`` (default ``http://127.0.0.1:3010``),
``WA_GROUP_CONTEXT_SESSION_DIR``, ``WHATSAPP_GROUP_ARCHIVE``.
"""

from __future__ import annotations

import logging
import os
from pathlib import Path
from typing import Any, Optional

from .members import GroupContext

logger = logging.getLogger(__name__)
_ctx: Optional[GroupContext] = None


def _session_dir() -> str:
    if os.environ.get("WA_GROUP_CONTEXT_SESSION_DIR"):
        return os.environ["WA_GROUP_CONTEXT_SESSION_DIR"]
    try:
        from hermes_constants import get_hermes_dir
        return str(get_hermes_dir("platforms/whatsapp/session", "whatsapp/session"))
    except Exception:
        from hermes_constants import get_process_hermes_home
        return str(Path(get_process_hermes_home()) / "whatsapp" / "session")


def _group_context() -> GroupContext:
    global _ctx
    if _ctx is None:
        _ctx = GroupContext(
            bridge_url=os.environ.get("WA_GROUP_CONTEXT_BRIDGE_URL", "http://127.0.0.1:3010"),
            session_dir=_session_dir(),
            archive_path=os.environ.get("WHATSAPP_GROUP_ARCHIVE", "").strip(),
        )
    return _ctx


def _on_pre_llm_call(**kwargs: Any) -> Optional[dict]:
    if str(kwargs.get("platform") or "").lower() != "whatsapp":
        return None
    try:
        from gateway.session_context import get_session_env
        chat_id = get_session_env("HERMES_SESSION_CHAT_ID", "")
        note = _group_context().for_turn(platform="whatsapp", chat_id=chat_id,
                                         session_id=str(kwargs.get("session_id") or ""))
    except Exception:
        logger.warning("wa-group-context: could not build the member list", exc_info=True)
        return None
    return {"context": note} if note else None


def register(ctx) -> None:
    ctx.register_hook("pre_llm_call", _on_pre_llm_call)
