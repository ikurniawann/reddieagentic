#!/usr/bin/env python3
"""True redaction for text PDFs (EPIC-024 T-138) + the verification gate (T-142).

Redaction here REMOVES content. PyMuPDF's apply_redactions() rewrites the page
content stream, so the glyphs are gone from the file -- not covered by a black
rectangle that any reader can select behind. The spec forbids the rectangle
approach and this module is where that promise is kept or broken.

A CV PDF hides identity in more places than its page text, so masking the page
is not enough:

  * DocInfo / XMP metadata -- the author field very often carries the
    candidate's full name, put there by Word.
  * Annotations, form field values, bookmarks, links.
  * Embedded files and attachments; JavaScript.
  * Invisible text (white-on-white, or clipped out of view).

doc.scrub() clears all of those in one call, so the only thing this module has
to get right itself is the mapping from a character offset in the extracted
text back to the rectangles on the page.

verify() is the gate: it re-opens the finished file and looks for every value
that was supposed to disappear -- in the text, the metadata, the annotations
and the bookmarks. If one survived, the caller must throw the output away. A
masker that cannot prove its own output is clean is not a masker.
"""
import os
import re
import unicodedata

import pymupdf

import detectors as D

# Images are left alone here on purpose: photo redaction is T-140, and
# removing image pixels blindly would destroy a CV's layout graphics.
REDACT_OPTS = dict(
    images=pymupdf.PDF_REDACT_IMAGE_NONE,
    graphics=pymupdf.PDF_REDACT_LINE_ART_NONE,
    text=pymupdf.PDF_REDACT_TEXT_REMOVE,
)


def _squash(s):
    s = unicodedata.normalize("NFKD", str(s or ""))
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


# A page carrying an image but almost no extractable text is a scan or a
# photo. Until OCR lands (T-141) such a page CANNOT be masked: there are no
# glyphs to find, so detection returns nothing, the verification gate has
# nothing to look for and declares the file clean, and a CV full of personal
# data would be stored and logged as "masked". That is the one failure mode
# worse than an error -- a silent one. So it is refused instead.
class MaskingFailed(Exception):
    """Raised when a document cannot be masked safely.

    Either the output still contains something that had to disappear, or the
    document cannot be masked at all (a scan, with no text layer).

    The caller must delete the output and fail the upload. Never fall back to
    handing over a partially masked document.
    """

    def __init__(self, message, leaked_kinds=()):
        super().__init__(message)
        # Kinds and counts only -- the values themselves are never carried out.
        self.leaked = list(leaked_kinds)


MIN_CHARS_PER_PAGE = 150


def scanned_pages(doc):
    """1-based page numbers that look scanned (an image, next to no text)."""
    out = []
    for pno in range(doc.page_count):
        page = doc[pno]
        if len(re.sub(r"\s+", "", page.get_text("text"))) >= MIN_CHARS_PER_PAGE:
            continue
        # A page with neither text nor images is simply blank; harmless.
        if page.get_images() or page.get_drawings():
            out.append(pno + 1)
    return out


def extract(doc):
    """(full text, word map) where word map is [(start, end, page_no, Rect)].

    Words are joined with a space inside a line and a newline between lines, so
    the offsets the detectors work on can be mapped straight back to geometry.
    Line structure matters: the detectors key several rules on line boundaries
    (an "Alamat:" field runs to the end of its line).
    """
    parts, wmap, pos = [], [], 0
    for pno in range(doc.page_count):
        page = doc[pno]
        words = sorted(page.get_text("words"), key=lambda w: (w[5], w[6], w[7]))
        last_line = None
        for x0, y0, x1, y1, txt, block, line, _ in words:
            if last_line is not None:
                sep = " " if (block, line) == last_line else "\n"
                parts.append(sep)
                pos += len(sep)
            parts.append(txt)
            wmap.append((pos, pos + len(txt), pno, pymupdf.Rect(x0, y0, x1, y1)))
            pos += len(txt)
            last_line = (block, line)
        if pno < doc.page_count - 1:
            parts.append("\n\n")
            pos += 2
    return "".join(parts), wmap


def _line_boxes(wmap, start, end):
    """The rectangles covering [start,end), grouped per page and text line."""
    groups = {}
    for ws, we, pno, rect in wmap:
        if ws < end and start < we:
            # Group by page and baseline band, so a value wrapped over two
            # lines gets one box per line instead of one huge diagonal box.
            band = round(rect.y0 / 4)
            groups.setdefault((pno, band), []).append(rect)
    out = []
    for (pno, _), rects in sorted(groups.items()):
        box = pymupdf.Rect(rects[0])
        for r in rects[1:]:
            box |= r
        out.append((pno, box))
    return out


def find(text, backend=None):
    """Regex findings plus, when a backend is given, person names."""
    findings = D.detect(text)
    if backend is None:
        return findings
    import ner
    people = ner.annotate(text, backend, skip=[(f.start, f.end) for f in findings])
    return D.resolve(findings + [p.finding() for p in people])


def mask(src, dst, backend=None, table=None):
    """Mask `src` into `dst`. Returns a report; raises on a failed verification.

    The report deliberately carries no values -- only kinds, counts and the
    tokens -- because the caller logs it and the user chose not to keep a
    token map.
    """
    doc = pymupdf.open(src)
    try:
        scanned = scanned_pages(doc)
        if scanned:
            raise MaskingFailed(
                'halaman ' + ', '.join(map(str, scanned)) + ' tidak punya teks yang bisa dibaca '
                '(kemungkinan hasil scan atau foto). OCR belum tersedia, jadi dokumen ini ditolak '
                'daripada diteruskan tanpa masking', ['scan'])
        text, wmap = extract(doc)
        findings = find(text, backend)
        masked_text, items, log = D.mask_text(text, table=table or D.TokenTable(), findings=findings)

        ordered = sorted(findings, key=lambda f: f.start)
        for f, item in zip(ordered, items):
            boxes = _line_boxes(wmap, f.start, f.end)
            for i, (pno, box) in enumerate(boxes):
                # The token is written back on the first box only; the rest are
                # plain removals, so a wrapped value does not repeat its token.
                doc[pno].add_redact_annot(
                    box,
                    text=item["token"] if i == 0 else None,
                    fontsize=8, align=pymupdf.TEXT_ALIGN_LEFT,
                    fill=(0, 0, 0), text_color=(1, 1, 1), cross_out=False,
                )

        for pno in range(doc.page_count):
            doc[pno].apply_redactions(**REDACT_OPTS)

        # Metadata, XMP, attachments, JavaScript, form fields, links, bookmarks
        # and invisible text. Redactions are already applied above.
        doc.scrub(redactions=False)
        doc.set_metadata({})
        doc.set_toc([])
        doc.save(dst, garbage=4, deflate=True, clean=True)
    finally:
        doc.close()

    # A person's name is also checked word by word: masking that covered only
    # "Budi" of "Budi Santoso" used to pass a gate that looked for the whole
    # value. Words shorter than 5 characters are left out, or the gate would
    # fire on ordinary words that happen to appear in a name.
    checks = [f.raw for f in findings]
    for f in findings:
        if f.kind.startswith("NAMA"):
            checks += [w for w in re.split(r"[^A-Za-z'\-]+", f.raw) if len(w) >= 5]
    leaked = verify(dst, checks)
    if leaked:
        # Delete our own output rather than trusting the caller to: a rejected
        # file must not survive anywhere, even for a moment.
        try:
            os.unlink(dst)
        except OSError:
            pass
        raise MaskingFailed(f"{len(leaked)} nilai masih bisa dibaca dari hasil masking", leaked)
    return {"findings": items, "log": log, "text": masked_text, "pages": len(items) and None}


def verify(path, values):
    """Which of `values` can still be read out of the finished file.

    Looks everywhere a reader or a scraper would: page text, metadata, XMP,
    annotation contents, form fields and bookmarks.
    """
    doc = pymupdf.open(path)
    try:
        hay = [doc[p].get_text("text") for p in range(doc.page_count)]
        hay += [str(v) for v in (doc.metadata or {}).values() if v]
        try:
            hay.append(doc.xref_xml_metadata() or "")
        except Exception:                               # noqa: BLE001 — absent is fine
            pass
        for p in range(doc.page_count):
            for annot in doc[p].annots():
                hay.append(annot.info.get("content") or "")
            for w in (doc[p].widgets() or []):
                hay.append(str(getattr(w, "field_value", "") or ""))
        hay += [t[1] for t in (doc.get_toc() or [])]
    finally:
        doc.close()
    blob = " ".join(_squash(h) for h in hay)
    out = []
    for v in values:
        key = _squash(v)
        # Very short values are skipped: a two-character fragment matches
        # everywhere and would make the gate fire on nothing.
        if len(key) >= 4 and f" {key} " in f" {blob} ":
            out.append(key[:2] + "***")
    return out
