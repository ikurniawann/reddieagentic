#!/usr/bin/env python3
"""Person-name layer for document masking (EPIC-024 T-137).

The split this module is built around:

  * WHETHER a span is a person's name is decided by a local NER model. Getting
    this wrong leaks an identity, so it is the model's job and it runs with a
    low threshold -- we would rather mask "Bank Mandiri" by mistake than miss
    "Budi".
  * WHICH ROLE that person has -- referensi, atasan, rekan, keluarga,
    pembimbing -- is decided here, by CV section and cue words. No NER model
    outputs roles; they are a context property, not an entity type. Getting
    this wrong only mislabels a token that is already masked, so a wrong guess
    costs nothing and an honest "unknown" is allowed: unresolved roles become
    [NAMA_LAIN_N] rather than a guess.

Two things the spec asks for that the model does not give us either:

  * The degree travels with the name, the job title does not.
    "Dr. Budi Santoso, S.T., HR Manager" -> "[NAMA_REFERENSI_1], HR Manager".
    Handled by extend_span(), which only ever grows over known titles and
    degrees -- never over an arbitrary neighbouring word.
  * "Pak Budi" and "Budi Santoso" must share one token. Handled by link()
    using subset matching, and deliberately refusing to link when a short name
    could belong to two different people -- merging two people into one token
    is worse than giving one person two tokens.
"""
import re

import detectors as D

# ── roles ──
R_KANDIDAT = "NAMA_KANDIDAT"
R_REFERENSI = "NAMA_REFERENSI"
R_ATASAN = "NAMA_ATASAN"
R_REKAN = "NAMA_REKAN"
R_KELUARGA = "NAMA_KELUARGA"
R_PEMBIMBING = "NAMA_PEMBIMBING"
R_LAIN = "NAMA_LAIN"

# Cue words next to the name win over the section it sits in: a CV often names
# a supervisor inside the work-experience section and a reference inside it too.
CUES = (
    (R_ATASAN, re.compile(r"atasan|supervisor|manaj?er\s+(?:saya|langsung)|kepala\s+(?:bagian|divisi|unit)|"
                          r"direktur|pimpinan|melapor\s+(?:ke|kepada)|reports?\s+to|under\s+the\s+supervision", re.I)),
    (R_PEMBIMBING, re.compile(r"dosen\s+pembimbing|pembimbing|promotor|guru|mentor|wali\s+kelas|"
                              r"academic\s+advisor|thesis\s+advisor", re.I)),
    (R_KELUARGA, re.compile(r"ayah|ibu\b|orang\s*tua|wali|suami|istri|pasangan|saudara|kakak|adik|anak\s+dari|"
                            r"nama\s+ayah|nama\s+ibu|kontak\s+darurat|emergency\s+contact", re.I)),
    (R_REFERENSI, re.compile(r"referensi|reference|dapat\s+dihubungi|contact\s+person|narahubung", re.I)),
    (R_REKAN, re.compile(r"rekan|kolega|colleague|anggota\s+tim|team\s+member|partner|klien|client|bersama\s+dengan", re.I)),
)

# CV section headings -> the role names inside that section default to.
SECTIONS = (
    (R_REFERENSI, re.compile(r"^\s*(?:referensi|references?|narahubung)\b", re.I)),
    (R_KELUARGA, re.compile(r"^\s*(?:data\s+)?keluarga\b|^\s*susunan\s+keluarga\b|^\s*kontak\s+darurat\b", re.I)),
    (R_PEMBIMBING, re.compile(r"^\s*(?:pendidikan|education|riwayat\s+pendidikan|skripsi|tesis|thesis)\b", re.I)),
    (R_REKAN, re.compile(r"^\s*(?:organisasi|kegiatan|proyek|projects?|pengalaman\s+organisasi)\b", re.I)),
    (R_ATASAN, re.compile(r"^\s*(?:pengalaman\s+kerja|riwayat\s+pekerjaan|work\s+experience|pengalaman\s+profesional)\b", re.I)),
)

# "Nama : Budi Santoso" at the top of a CV is the owner of the CV.
RE_OWN_NAME = re.compile(r"(?:^|\n)\s*nama(?:\s+lengkap)?\s*[:\-]\s*([^\n]{2,60})", re.I)
HEADER_CHARS = 400          # how far into the document still counts as the header block

CUE_BACK, CUE_FWD = 80, 40


class Person:
    """One person-name span, with the role we decided and its canonical key."""

    __slots__ = ("start", "end", "raw", "role", "key", "score")

    def __init__(self, start, end, raw, role, key, score=1.0):
        self.start, self.end, self.raw = start, end, raw
        self.role, self.key, self.score = role, key, score

    def __repr__(self):
        return f"Person({self.role}, {self.start}:{self.end}, {self.raw!r})"

    def finding(self):
        """A detectors.Finding so mask_text() can treat names like any value."""
        return D.Finding(self.start, self.end, self.role, self.raw, self.key, prio=-1)


# ── span growing: the degree travels with the name, the job title does not ──

RE_TITLE_BEFORE = re.compile(rf"(?:\b(?:{D.TITLES})\b\.?\s*)+$", re.I)
RE_DEGREE_AFTER = re.compile(r"^(?:\s*,?\s*(?:" + D.RE_DEGREE.pattern.split(r"\b(?:", 1)[1].rsplit(r")\.?(?![A-Za-z])", 1)[0] + r")\.?)+", re.I)


def extend_span(text, start, end):
    """Grow a name span over its titles and academic degrees only."""
    before = text[max(0, start - 40):start]
    m = RE_TITLE_BEFORE.search(before)
    if m:
        start -= len(m.group(0))
    m = RE_DEGREE_AFTER.match(text[end:end + 40])
    if m:
        end += len(m.group(0))
    return start, end


# ── role decision ──

def is_heading(line):
    """Does this line look like a CV section heading, rather than content?

    Needed because a content line can start with a section word -- "Proyek
    dikerjakan bersama ..." or "Proyek: Aplikasi Kasir" -- and a loose test
    lets such a line hijack the role of everything below it. A heading is
    short, is not a sentence, and is not a "label: value" field.
    """
    s = line.strip()
    if not s or len(s) > 48 or s.endswith("."):
        return False
    if ":" in s and s.split(":", 1)[1].strip():
        return False
    letters = [c for c in s if c.isalpha()]
    if letters and sum(c.isupper() for c in letters) / len(letters) >= 0.8:
        return True
    # Mixed case: real headings are two or three words ("Pengalaman Kerja"),
    # while a content line that starts with a section word is longer.
    return len(s.split()) <= 3


def section_at(text, pos):
    """The CV section heading in force at `pos`, as a default role."""
    role = None
    # Only COMPLETE lines above `pos`. Scanning text[:pos] would cut the name's
    # own line in half, and a half line is short enough to pass for a heading.
    for line_match in re.finditer(r"^[^\n]*$", text, re.M):
        if line_match.end() >= pos:
            break
        line = line_match.group(0)
        if not is_heading(line):
            continue
        for r, rx in SECTIONS:
            if rx.search(line):
                role = r
    return role


# Keputusan 2026-10-29: peran dimatikan secara default. Tujuh token peran
# memerlukan seluruh lapisan heuristik di bawah ini, akurasinya 71%, dan
# perlindungan privasinya identik dengan satu token nama generik -- yang hilang
# hanya labelnya. Set ROLES=True untuk menyalakannya kembali.
ROLES = False


def role_for(text, start, end, own_keys):
    if not ROLES:
        key = D.name_key(text[start:end])
        return R_KANDIDAT if key and key in own_keys else "NAMA"
    return _role_for_detailed(text, start, end, own_keys)


def _role_for_detailed(text, start, end, own_keys):
    key = D.name_key(text[start:end])
    if key and key in own_keys:
        return R_KANDIDAT
    window = text[max(0, start - CUE_BACK):end + CUE_FWD]
    for role, rx in CUES:
        if rx.search(window):
            return role
    sec = section_at(text, start)
    if sec:
        return sec
    # Header block with no cue at all: this is almost always the CV's owner.
    if start < HEADER_CHARS:
        return R_KANDIDAT
    return R_LAIN


def own_name_keys(text):
    """Canonical keys for the CV owner's own name, from a 'Nama:' label."""
    keys = set()
    for m in RE_OWN_NAME.finditer(text[:HEADER_CHARS * 3]):
        k = D.name_key(m.group(1))
        if k and len(k) > 2:
            keys.add(k)
    return keys


# ── variant linking: "Pak Budi" -> "Budi Santoso" ──

def link(keys):
    """Map each canonical key to its representative key.

    A short name links to a longer one only when EXACTLY ONE longer name
    contains all of its words. "Budi" next to both "Budi Santoso" and "Budi
    Hartono" stays on its own: two tokens for one person is a labelling wart,
    one token for two people is a privacy failure.
    """
    words = {k: set(k.split()) for k in keys if k}
    rep = {}
    for k, w in words.items():
        supers = [o for o, ow in words.items() if o != k and w and w < ow]
        rep[k] = supers[0] if len(supers) == 1 else k
    # Collapse chains (a -> b -> c) without looping forever on a cycle.
    for k in list(rep):
        seen, cur = {k}, rep[k]
        while cur in rep and rep[cur] != cur and rep[cur] not in seen:
            seen.add(cur)
            cur = rep[cur]
        rep[k] = cur
    return rep


# ── backends ──

class GlinerBackend:
    """Zero-shot multilingual NER. Labels are plain words, so Indonesian cues
    can be asked for directly and no fine-tuning is needed."""

    name = "gliner"
    LABELS = ["nama orang", "person name"]

    def __init__(self, model="urchade/gliner_multi-v2.1", threshold=0.35):
        from gliner import GLiNER
        self.model = GLiNER.from_pretrained(model)
        self.threshold = threshold

    def persons(self, text):
        out = []
        for e in self.model.predict_entities(text, self.LABELS, threshold=self.threshold):
            out.append((e["start"], e["end"], e["text"], float(e.get("score", 1.0))))
        return out


class HfBackend:
    """A token-classification model fine-tuned for Indonesian NER."""

    name = "hf"

    def __init__(self, model="cahya/bert-base-indonesian-NER", threshold=0.5):
        from transformers import pipeline
        self.pipe = pipeline("token-classification", model=model, aggregation_strategy="simple")
        self.threshold = threshold

    def persons(self, text):
        out = []
        for e in self.pipe(text):
            group = str(e.get("entity_group") or e.get("entity") or "")
            if "PER" not in group.upper():
                continue
            if float(e.get("score", 1.0)) < self.threshold:
                continue
            out.append((int(e["start"]), int(e["end"]), e["word"], float(e["score"])))
        return out


# ── the layer ──

# A transformer has a hard input limit (512 word pieces for
# cahya/bert-base-indonesian-NER). A real CV blows straight past it -- the
# first one tested produced 744 -- and the model raises instead of truncating,
# which (correctly) refused the whole upload. So the text is cut into windows
# first. Cuts land on line breaks wherever possible, because a name split
# across two windows is a name the model never sees.
MAX_CHARS = 1200          # ~512 word pieces for Indonesian, with room to spare
OVERLAP = 200             # a value sitting on a window edge is seen twice, not missed


def windows(text, size=MAX_CHARS, overlap=OVERLAP):
    """[(offset, chunk)] covering `text`, cut on line breaks where possible."""
    out, i, n = [], 0, len(text)
    while i < n:
        end = min(n, i + size)
        if end < n:
            nl = text.rfind("\n", i + size // 2, end)
            if nl > i:
                end = nl
        out.append((i, text[i:end]))
        if end >= n:
            break
        i = max(i + 1, end - overlap)
    return out


def persons(backend, text):
    """backend.persons() over the whole text, window by window.

    Offsets come back document-absolute, and a value caught twice in an
    overlap is reported once.
    """
    if len(text) <= MAX_CHARS:
        return backend.persons(text)
    seen, out = set(), []
    for offset, chunk in windows(text):
        for start, end, raw, score in backend.persons(chunk):
            span = (offset + start, offset + end)
            if span in seen:
                continue
            seen.add(span)
            out.append((span[0], span[1], raw, score))
    out.sort(key=lambda t: t[0])
    return out


def _refine_lines(text, found, backend):
    """Re-run the model on each line that already holds a name.

    A windowed pass sees the name buried in hundreds of lines of context and
    sometimes returns only its first word -- "Dr. Budi" out of "Dr. Budi
    Santoso" -- which leaves the surname readable. The same line on its own
    comes back whole, so this second pass uses the model's own strength instead
    of hand-written rules about what may follow a name. Overlapping spans are
    resolved later, longest first, so a complete span always wins over a
    partial one.
    """
    lines, out = set(), []
    for start, end, _, _ in found:
        ls = text.rfind("\n", 0, start) + 1
        le = text.find("\n", end)
        lines.add((ls, len(text) if le == -1 else le))
    for ls, le in lines:
        seg = text[ls:le]
        if not seg.strip() or len(seg) > MAX_CHARS:
            continue
        for s, e, raw, score in backend.persons(seg):
            out.append((ls + s, ls + e, raw, score))
    return out


def annotate(text, backend, skip=()):
    """Every person-name finding in `text`, with roles and shared tokens.

    `skip` are spans already claimed by the regex layer (an address, a profile
    URL): a street named after a person -- "Jalan Ahmad Yani" -- must stay an
    address, not become a person.
    """
    raw = persons(backend, text)
    raw += _refine_lines(text, raw, backend)
    own = own_name_keys(text)
    people, seen = [], set()
    for start, end, _, score in raw:
        if (start, end) in seen:
            continue
        seen.add((start, end))
        start, end = extend_span(text, start, end)
        if any(start < b and a < end for a, b in skip):
            continue
        span = text[start:end]
        key = D.name_key(span)
        if not key or len(key) < 2:
            continue
        people.append(Person(start, end, span, role_for(text, start, end, own), key, score))

    # One token per person across spelling variants.
    rep = link({p.key for p in people})
    for p in people:
        p.key = rep.get(p.key, p.key)

    # A person the header already identified as the CV owner stays the owner
    # everywhere else in the document.
    owner_keys = {p.key for p in people if p.role == R_KANDIDAT}
    for p in people:
        if p.key in owner_keys:
            p.role = R_KANDIDAT

    people += _stray_name_words(text, people, skip)
    people.sort(key=lambda p: p.start)
    return people


# A name broken over a line break, or a surname the model simply missed, used
# to survive as a readable fragment: "[NAMA_1] Santoso". So every word the
# model has ALREADY called part of a person's name anywhere in the document is
# masked everywhere it appears, carrying that person's token.
#
# This deliberately over-masks in the safe direction. A candidate surnamed
# "Jaya" will also black out "PT Maju Jaya" -- a readability cost the review
# page can undo, never a privacy failure. It never invents a name: the word
# must come from a span the model itself returned.
MIN_WORD = 4


def _stray_name_words(text, people, skip=()):
    owner = {}
    for p in people:
        for w in p.key.split():
            if len(w) >= MIN_WORD and w not in owner:
                owner[w] = p
    if not owner:
        return []
    claimed = [(p.start, p.end) for p in people] + list(skip)
    out = []
    for m in re.finditer(r"[A-Za-z][A-Za-z'\-]{%d,}" % (MIN_WORD - 1), text):
        p = owner.get(D.squash(m.group(0)))
        if not p:
            continue
        if any(m.start() < b and a < m.end() for a, b in claimed):
            continue
        start, end = extend_span(text, m.start(), m.end())
        if any(start < b and a < end for a, b in claimed):
            start, end = m.start(), m.end()
        claimed.append((start, end))
        out.append(Person(start, end, text[start:end], p.role, p.key, p.score))
    return out


def mask(text, backend, table=None):
    """Regex layer + name layer in one pass. Returns (masked, items, log)."""
    regex_findings = D.detect(text)
    claimed = [(f.start, f.end) for f in regex_findings]
    people = annotate(text, backend, skip=claimed)
    findings = D.resolve(regex_findings + [p.finding() for p in people])
    return D.mask_text(text, table=table or D.TokenTable(), findings=findings)
