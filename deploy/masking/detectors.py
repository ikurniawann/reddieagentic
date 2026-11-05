#!/usr/bin/env python3
"""Regex detection layer for document masking (EPIC-024 T-136).

What this module does NOT do: find people's names. That needs the local NER
model (T-137) because regex cannot tell "Budi Santoso" from "Bank Mandiri".
Everything here is a pattern with a canonical form.

Two rules drive every decision below.

1. Equal values must collapse to ONE token. Every finding carries a `key` --
   its canonical form (digits only, lowercased, separators dropped) -- and the
   token table is keyed on that, so "0812-3456-7890" and "081234567890" both
   become [HP_1].

2. A pattern that also matches allowed data needs a context cue. The spec keeps
   employment history, company names and expected salary intact, so bare digit
   runs and bare dates are NOT masked on shape alone: account numbers, passport
   and licence numbers need a nearby keyword, and a date is a birth date only
   when a cue says so or when it equals the date encoded in a detected NIK.
   Masking a work date would destroy exactly what the screening needs to read.

A wrong LABEL is cheap (the value is still hidden); a MISSED value is a leak.
So where two labels are plausible -- 16 digits is both NIK and KK, 16 digits is
also the new NPWP format -- we mask either way and let the cue pick the label.
"""
import re
import unicodedata
from datetime import date

# ── token kinds, in resolution priority order (lower wins an overlap) ──
P_EMAIL, P_URL, P_NPWP, P_NIK, P_KK, P_ID, P_HP, P_REK, P_TGL, P_ALAMAT = range(10)

MONTHS = {
    "januari": 1, "februari": 2, "maret": 3, "april": 4, "mei": 5, "juni": 6,
    "juli": 7, "agustus": 8, "september": 9, "oktober": 10, "november": 11, "desember": 12,
    "january": 1, "february": 2, "march": 3, "may": 5, "june": 6, "july": 7,
    "august": 8, "october": 10, "december": 12,
    "jan": 1, "feb": 2, "mar": 3, "apr": 4, "jun": 6, "jul": 7, "agu": 8, "aug": 8,
    "sep": 9, "sept": 9, "okt": 10, "oct": 10, "nov": 11, "des": 12, "dec": 12,
}

# Academic / honorific titles stripped from a name's canonical key, so
# "Dr. Budi Santoso, S.T." and "Budi Santoso" share one token. The title itself
# is still masked together with the name (spec: gelar ikut, jabatan tidak).
TITLES = (
    r"dr|drs|dra|ir|prof|h|hj|kh|st|se|sh|sp|si|ss|skom|smm|mm|mt|msi|mkom|ba|bsc|msc|phd|"
    r"amd|amdkom|sked|skep|spd|mpd|mba|cpa|bapak|bpk|pak|ibu|bu|sdr|sdri|mas|mbak|tuan|nyonya"
)
RE_TITLE = re.compile(rf"\b(?:{TITLES})\b\.?", re.I)

# Indonesian degrees are written with dots between the letters -- "S.T.",
# "S.Kom.", "M.M.", "A.Md.Kom." -- so a plain word pattern never sees them.
# Deliberately a closed list of degree letter-sets, not "any dotted letters":
# the latter would also eat a middle initial and could merge two different
# people into one token.
RE_DEGREE = re.compile(
    r"\b(?:"
    r"S\.?\s?(?:T|E|H|Kom|Pd|Si|Sos|Psi|Ked|Kep|Ag|Pt|Hut|TP|Farm|Ars|IP|AB|Gz|P)|"
    r"M\.?\s?(?:M|T|Si|Kom|Pd|H|Hum|Ak|BA|Eng|Sc|Ed)|"
    r"A\.?\s?Md\.?(?:\s?(?:Kom|Kep|Far|Ak))?|"
    r"Ph\.?\s?D|CPA|CFA|CA|CHRP|CHRM"
    r")\.?(?![A-Za-z])", re.I)

RE_EMAIL = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")

# Hosts that only ever carry a personal profile. A company website is NOT here:
# the spec keeps company names and products intact.
PROFILE_HOSTS = (
    "linkedin.com", "instagram.com", "github.com", "gitlab.com", "behance.net",
    "dribbble.com", "medium.com", "twitter.com", "x.com", "facebook.com", "fb.com",
    "tiktok.com", "threads.net", "wa.me", "t.me", "kaggle.com", "stackoverflow.com",
    "codepen.io", "about.me", "linktr.ee", "notion.site", "wantedly.com", "upwork.com",
)
RE_PROFILE_URL = re.compile(
    r"(?:https?://)?(?:www\.)?(?:" + "|".join(h.replace(".", r"\.") for h in PROFILE_HOSTS) +
    r")/[^\s,;<>()\[\]\"']+", re.I)
# Any URL, but only on a line that calls it a personal site/portfolio.
RE_ANY_URL = re.compile(r"https?://[^\s,;<>()\[\]\"']+", re.I)
CUE_URL = re.compile(r"portof?olio|portfolio|web\s*pribadi|website\s*pribadi|situs\s*pribadi|personal\s*(?:site|web)", re.I)

# A run of 5..20 digits held together by single spaces, dots or dashes. What it
# IS gets decided afterwards from the digit count and the surrounding words.
RE_NUMBLOCK = re.compile(r"\d(?:[ .\-]?\d){4,19}")

# Indonesian mobile numbers: +62 / 62 / 0 then an 8-prefix operator block.
RE_HP = re.compile(r"(?<![\w+])(?:\+?62|0)[ .\-]?8\d{1,2}(?:[ .\-]?\d{2,4}){2,4}(?![\d])")

RE_DATE_NUM = re.compile(r"(?<![\d/.\-])(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})(?![\d])")
RE_DATE_ISO = re.compile(r"(?<![\d/.\-])(\d{4})[/.\-](\d{1,2})[/.\-](\d{1,2})(?![\d])")
RE_DATE_WORD = re.compile(r"(?<![\w])(\d{1,2})\s+([A-Za-z]{3,10})\.?\s+(\d{4})(?![\d])", re.I)

# Street-level address. The span runs to the end of the line on purpose: the
# city is NOT lost, it is harvested into a structured field (T-143) and handed
# to the agent separately, which is what the spec asks for.
RE_ADDR_START = re.compile(
    r"(?:^|[\s,;(])((?:jl|jln|jalan|gg|gang|dsn|dusun|perum(?:ahan)?|komp(?:lek|leks)?|blok|kav|kavling)\b\.?\s+[^\n]{3,160})",
    re.I)
RE_ADDR_LABEL = re.compile(r"(?:^|\n)\s*alamat[^\n:]{0,30}:\s*([^\n]{3,200})", re.I)
RE_RTRW = re.compile(r"\brt\s*\.?\s*\d{1,3}\s*[/\\-]?\s*rw\s*\.?\s*\d{1,3}", re.I)
RE_KELKEC = re.compile(r"\b(?:kel|kelurahan|kec|kecamatan|desa)\b\.?\s+[A-Za-z][A-Za-z' .\-]{2,40}", re.I)

CUE_NIK = re.compile(r"\bn\.?i\.?k\b|nomor\s+induk|no\.?\s*ktp|\bktp\b", re.I)
CUE_KK = re.compile(r"\bk\.?k\b|kartu\s+keluarga|no\.?\s*kk", re.I)
CUE_NPWP = re.compile(r"\bnpwp\b", re.I)
CUE_REK = re.compile(r"\brek(?:ening)?\b|\ba\.?/?n\b|no\.?\s*rek|bank\b|virtual\s*account|\bva\b", re.I)
CUE_SIM = re.compile(r"\bsim\b|surat\s+izin\s+mengemudi|driving\s+licen[cs]e", re.I)
CUE_PASPOR = re.compile(r"\bpaspor\b|\bpassport\b", re.I)
CUE_PHONE = re.compile(r"\bhp\b|\bwa\b|whatsapp|telp|telepon|phone|mobile|kontak|hub(?:ungi)?", re.I)
CUE_BIRTH = re.compile(r"lahir|\bttl\b|\bdob\b|date\s+of\s+birth|birth\s*day|tempat\s*/?\s*tgl", re.I)

RE_PASPOR = re.compile(r"(?<![A-Z0-9])[A-Z]{1,2}\s?\d{6,7}(?![A-Z0-9])")

# How far around a match we look for a cue word.
CUE_BACK, CUE_FWD = 60, 25


class Finding:
    """One detected value: where it is, what it is, and its canonical key."""

    __slots__ = ("start", "end", "kind", "raw", "key", "prio")

    def __init__(self, start, end, kind, raw, key, prio):
        self.start, self.end, self.kind, self.raw, self.key, self.prio = start, end, kind, raw, key, prio

    def __repr__(self):
        return f"Finding({self.kind}, {self.start}:{self.end}, key={self.key!r})"

    def as_dict(self, token=None):
        d = {"kind": self.kind, "start": self.start, "end": self.end}
        if token:
            d["token"] = token
        return d


def digits(s):
    return re.sub(r"\D", "", s)


def squash(s):
    """Canonical text key: accents folded, punctuation dropped, lowercased."""
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def name_key(s):
    """Canonical key for a person's name: titles stripped, then squashed.

    Matching "Pak Budi" to "Budi Santoso" is a subset problem, not a
    normalisation problem -- that belongs to the NER layer (T-137). This only
    guarantees that the same spelling, with or without a title, collapses.
    """
    return squash(RE_TITLE.sub(" ", RE_DEGREE.sub(" ", s)))


def near(text, start, end, cue):
    return bool(cue.search(text[max(0, start - CUE_BACK):end + CUE_FWD]))


def nik_birth(nik, today=None):
    """(iso_date, gender) encoded in a 16-digit NIK, or (None, None).

    Layout PPKKCC DDMMYY SSSS. A woman's day-of-birth is stored +40, which is
    the only reliable gender signal in a CV that has no gender column -- the
    spec forbids guessing it from the name.
    """
    d = digits(nik)
    if len(d) != 16:
        return None, None
    dd, mm, yy = int(d[6:8]), int(d[8:10]), int(d[10:12])
    gender = "perempuan" if dd > 40 else "laki-laki"
    if dd > 40:
        dd -= 40
    if not (1 <= dd <= 31 and 1 <= mm <= 12):
        return None, None
    today = today or date.today()
    # Two-digit year: prefer the 2000s only when it leaves a plausible working age.
    year = 2000 + yy
    if year > today.year - 15:
        year = 1900 + yy
    try:
        return date(year, mm, dd).isoformat(), gender
    except ValueError:
        return None, None


def _iso(y, m, d):
    try:
        return date(int(y), int(m), int(d)).isoformat()
    except ValueError:
        return None


def _dates(text):
    """Every date-looking span with its ISO form -- birth or not."""
    out = []
    for m in RE_DATE_ISO.finditer(text):
        iso = _iso(m.group(1), m.group(2), m.group(3))
        if iso:
            out.append((m.start(), m.end(), iso))
    for m in RE_DATE_NUM.finditer(text):
        iso = _iso(m.group(3), m.group(2), m.group(1))
        if iso:
            out.append((m.start(), m.end(), iso))
    for m in RE_DATE_WORD.finditer(text):
        mon = MONTHS.get(m.group(2).lower().rstrip("."))
        iso = _iso(m.group(3), mon, m.group(1)) if mon else None
        if iso:
            out.append((m.start(), m.end(), iso))
    return out


def detect(text):
    """Every regex finding in `text`, overlaps resolved, in document order."""
    found = []
    add = found.append

    for m in RE_EMAIL.finditer(text):
        add(Finding(m.start(), m.end(), "EMAIL", m.group(0), m.group(0).lower(), P_EMAIL))

    def url_key(u):
        return re.sub(r"^(?:https?://)?(?:www\.)?", "", u.rstrip("/.,);")).lower()

    for m in RE_PROFILE_URL.finditer(text):
        add(Finding(m.start(), m.end(), "URL", m.group(0), url_key(m.group(0)), P_URL))
    for m in RE_ANY_URL.finditer(text):
        if near(text, m.start(), m.end(), CUE_URL):
            add(Finding(m.start(), m.end(), "URL", m.group(0), url_key(m.group(0)), P_URL))

    niks = []
    for m in RE_NUMBLOCK.finditer(text):
        raw, d = m.group(0), digits(m.group(0))
        n, s, e = len(d), m.start(), m.end()
        if n == 16 and near(text, s, e, CUE_NPWP):
            add(Finding(s, e, "NPWP", raw, d, P_NPWP))
        elif n == 16 and near(text, s, e, CUE_KK) and not near(text, s, e, CUE_NIK):
            add(Finding(s, e, "KK", raw, d, P_KK))
        elif n == 16:
            # 16 digits with no cue: treat as NIK. Wrong label, never a leak.
            add(Finding(s, e, "NIK", raw, d, P_NIK))
            niks.append(d)
        elif n == 15 and near(text, s, e, CUE_NPWP):
            add(Finding(s, e, "NPWP", raw, d, P_NPWP))
        elif 12 <= n <= 14 and near(text, s, e, CUE_SIM):
            add(Finding(s, e, "ID", raw, d, P_ID))
        elif 8 <= n <= 16 and near(text, s, e, CUE_REK):
            add(Finding(s, e, "REK", raw, d, P_REK))
        elif 8 <= n <= 13 and near(text, s, e, CUE_PHONE):
            add(Finding(s, e, "HP", raw, "62" + d.lstrip("0"), P_HP))

    for m in RE_PASPOR.finditer(text):
        if near(text, m.start(), m.end(), CUE_PASPOR):
            add(Finding(m.start(), m.end(), "ID", m.group(0), squash(m.group(0)), P_ID))

    for m in RE_HP.finditer(text):
        d = digits(m.group(0))
        key = "62" + (d[2:] if d.startswith("62") else d.lstrip("0"))
        add(Finding(m.start(), m.end(), "HP", m.group(0), key, P_HP))

    # A date is a birth date only on a cue, or when a detected NIK encodes it.
    nik_dobs = {iso for iso in (nik_birth(d)[0] for d in niks) if iso}
    for s, e, iso in _dates(text):
        if near(text, s, e, CUE_BIRTH) or iso in nik_dobs:
            add(Finding(s, e, "TGL_LAHIR", text[s:e], iso, P_TGL))

    for m in RE_ADDR_LABEL.finditer(text):
        s, e = m.start(1), m.end(1)
        add(Finding(s, e, "ALAMAT", m.group(1), squash(m.group(1)), P_ALAMAT))
    for m in RE_ADDR_START.finditer(text):
        s, e = m.start(1), m.end(1)
        add(Finding(s, e, "ALAMAT", m.group(1), squash(m.group(1)), P_ALAMAT))
    for rx in (RE_RTRW, RE_KELKEC):
        for m in rx.finditer(text):
            add(Finding(m.start(), m.end(), "ALAMAT", m.group(0), squash(m.group(0)), P_ALAMAT))

    return resolve(found)


def resolve(found):
    """Drop overlaps: lower priority wins, then the longer span, then the earlier."""
    found.sort(key=lambda f: (f.prio, -(f.end - f.start), f.start))
    kept, taken = [], []
    for f in found:
        if any(f.start < b and a < f.end for a, b in taken):
            continue
        taken.append((f.start, f.end))
        kept.append(f)
    kept.sort(key=lambda f: f.start)
    return kept


class TokenTable:
    """Per-document token numbering. One key -> one token, forever, in order
    of first appearance. [NAMA_KANDIDAT] carries no number (spec)."""

    def __init__(self):
        self._by_key = {}
        self._counts = {}

    def token(self, kind, key):
        k = (kind, key)
        if k in self._by_key:
            return self._by_key[k]
        if kind == "NAMA_KANDIDAT":
            tok = "[NAMA_KANDIDAT]"
            # No number, but it still belongs in the masking log: the log has
            # to say the candidate's name was masked.
            self._counts[kind] = 1
        else:
            n = self._counts.get(kind, 0) + 1
            self._counts[kind] = n
            tok = f"[{kind}_{n}]"
        self._by_key[k] = tok
        return tok

    @property
    def counts(self):
        """Log material: how many distinct values per kind, never the values."""
        return dict(self._counts)


def mask_text(text, table=None, findings=None):
    """Replace every finding with its token. Returns (masked, findings, log)."""
    table = table or TokenTable()
    findings = findings if findings is not None else detect(text)
    ordered = sorted(findings, key=lambda f: f.start)
    # Two passes on purpose. Numbering must follow the order the values appear
    # in the document ("nomor urut per CV"), but the replacing has to run
    # backwards so earlier offsets stay valid. Assigning tokens inside the
    # backwards loop numbered them in reverse.
    tokens = [table.token(f.kind, f.key) for f in ordered]
    out = text
    for f, tok in zip(reversed(ordered), reversed(tokens)):
        out = out[:f.start] + tok + out[f.end:]
    return out, [f.as_dict(t) for f, t in zip(ordered, tokens)], table.counts
