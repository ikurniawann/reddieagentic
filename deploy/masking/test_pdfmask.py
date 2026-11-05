#!/usr/bin/env python3
"""Tests for true PDF redaction (EPIC-024 T-138) and the gate (T-142).

The central claim of this whole epic is "the original text is GONE from the
output, not covered up". These tests try to break that claim three ways:
PyMuPDF's own extraction, the external `pdftotext`, and the raw bytes of the
file. A black rectangle drawn over text would pass none of them.
"""
import os
import re
import shutil
import subprocess
import tempfile
import unittest
import zlib

import pymupdf

import detectors as D
import pdfmask


class Stub:
    name = "stub"

    def __init__(self, *names):
        self.names = names

    def persons(self, text):
        return [(m.start(), m.end(), n, 1.0)
                for n in self.names for m in re.finditer(re.escape(n), text)]


CV = """CURRICULUM VITAE
Nama: Budi Santoso
NIK: 3204151512900002
No HP: 0812-3456-7890
Email: budi.santoso@gmail.com
Alamat: Jl. Merdeka No. 10, Kec. Coblong
Tanggal lahir: 15 Desember 1990

PENGALAMAN KERJA
PT Maju Jaya Sentosa (2015-2020) - Staff Akunting
Universitas Gadjah Mada, Teknik Informatika
Gaji diharapkan: Rp 12.000.000
"""

SECRETS = ["Budi Santoso", "3204151512900002", "0812-3456-7890",
           "budi.santoso@gmail.com", "Merdeka"]
KEEP = ["PT Maju Jaya Sentosa", "Staff Akunting", "Universitas Gadjah Mada",
        "Teknik Informatika", "12.000.000"]


def build_pdf(path, text=CV, author="Budi Santoso"):
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((50, 60), text, fontsize=10, fontname="helv")
    # Word puts the author's real name here; a CV almost always carries it.
    doc.set_metadata({"author": author, "title": f"CV {author}", "subject": "Lamaran"})
    doc.save(path)
    doc.close()


class RealRedaction(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.src = os.path.join(self.dir, "cv.pdf")
        self.dst = os.path.join(self.dir, "cv-masked.pdf")
        build_pdf(self.src)
        self.report = pdfmask.mask(self.src, self.dst, backend=Stub("Budi Santoso"))

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def text_of(self, path):
        doc = pymupdf.open(path)
        try:
            return "\n".join(doc[p].get_text("text") for p in range(doc.page_count))
        finally:
            doc.close()

    def test_tokens_are_in_the_output(self):
        out = self.text_of(self.dst)
        for tok in ("[NAMA_KANDIDAT]", "[NIK_1]", "[HP_1]", "[EMAIL_1]"):
            self.assertIn(tok, out, out)

    def test_originals_cannot_be_extracted_by_pymupdf(self):
        out = self.text_of(self.dst)
        for s in SECRETS:
            self.assertNotIn(s, out, f"{s!r} masih terbaca")

    def test_originals_cannot_be_extracted_by_pdftotext(self):
        """A second, independent extractor -- our own library could be fooled."""
        if not shutil.which("pdftotext"):
            self.skipTest("pdftotext tidak ada")
        out = subprocess.run(["pdftotext", self.dst, "-"], capture_output=True,
                             text=True, timeout=60, check=True).stdout
        for s in SECRETS:
            self.assertNotIn(s, out, f"{s!r} masih terbaca oleh pdftotext")

    def test_originals_are_not_in_the_raw_bytes(self):
        """Decompress every stream: a drawn black box leaves the text behind."""
        with open(self.dst, "rb") as fh:
            raw = fh.read()
        blobs = [raw]
        for m in re.finditer(rb"stream\r?\n(.*?)endstream", raw, re.S):
            try:
                blobs.append(zlib.decompress(m.group(1)))
            except zlib.error:
                blobs.append(m.group(1))
        hay = b" ".join(blobs)
        for s in SECRETS:
            # PDF text operators may split a word, so compare on digits/letters
            # that are long enough to be meaningful.
            needle = re.sub(r"[^A-Za-z0-9]", "", s).encode()
            if len(needle) >= 8:
                self.assertNotIn(needle, re.sub(rb"[^A-Za-z0-9]", b"", hay),
                                 f"{s!r} masih ada di byte mentah")

    def test_allowed_data_survives(self):
        out = self.text_of(self.dst)
        for k in KEEP:
            self.assertIn(k, out, f"{k!r} ikut terhapus")

    def test_metadata_is_scrubbed(self):
        doc = pymupdf.open(self.dst)
        try:
            meta = " ".join(str(v) for v in (doc.metadata or {}).values() if v)
        finally:
            doc.close()
        self.assertNotIn("Budi Santoso", meta, meta)

    def test_report_carries_no_values(self):
        blob = str(self.report["findings"]) + str(self.report["log"])
        for s in SECRETS:
            self.assertNotIn(s, blob)


class ScannedDocuments(unittest.TestCase):
    """A scan has no glyphs, so detection finds nothing, the gate has nothing
    to look for, and an unmasked CV would be stored and logged as "masked".
    Refusing is the only honest outcome until OCR lands (T-141).
    """

    def setUp(self):
        self.dir = tempfile.mkdtemp()

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def scan_of(self, text=CV):
        src = os.path.join(self.dir, "text.pdf")
        dst = os.path.join(self.dir, "scan.pdf")
        build_pdf(src, text)
        a = pymupdf.open(src)
        b = pymupdf.open()
        for p in range(a.page_count):
            pix = a[p].get_pixmap(dpi=110)
            page = b.new_page(width=a[p].rect.width, height=a[p].rect.height)
            page.insert_image(page.rect, pixmap=pix)
        a.close()
        b.save(dst)
        b.close()
        return dst

    def test_a_scan_is_refused_not_passed_through(self):
        scan = self.scan_of()
        out = os.path.join(self.dir, "out.pdf")
        with self.assertRaises(pdfmask.MaskingFailed) as caught:
            pdfmask.mask(scan, out, backend=Stub("Budi Santoso"))
        self.assertIn("scan", str(caught.exception).lower())
        self.assertFalse(os.path.exists(out), "tidak boleh ada file hasil saat ditolak")

    def test_scanned_pages_are_named(self):
        doc = pymupdf.open(self.scan_of())
        try:
            self.assertEqual(pdfmask.scanned_pages(doc), [1])
        finally:
            doc.close()

    def test_a_text_pdf_is_not_mistaken_for_a_scan(self):
        src = os.path.join(self.dir, "t.pdf")
        build_pdf(src)
        doc = pymupdf.open(src)
        try:
            self.assertEqual(pdfmask.scanned_pages(doc), [])
        finally:
            doc.close()


class Gate(unittest.TestCase):
    def test_verify_finds_a_value_that_survived(self):
        d = tempfile.mkdtemp()
        try:
            p = os.path.join(d, "plain.pdf")
            build_pdf(p)                      # not masked at all
            leaked = pdfmask.verify(p, ["3204151512900002", "budi.santoso@gmail.com"])
            self.assertEqual(len(leaked), 2, leaked)
            self.assertNotIn("3204151512900002", str(leaked), "gate tidak boleh mengulang nilainya")
        finally:
            shutil.rmtree(d, ignore_errors=True)

    def test_verify_is_clean_after_masking(self):
        d = tempfile.mkdtemp()
        try:
            src, dst = os.path.join(d, "a.pdf"), os.path.join(d, "b.pdf")
            build_pdf(src)
            pdfmask.mask(src, dst, backend=Stub("Budi Santoso"))
            self.assertEqual(pdfmask.verify(dst, SECRETS), [])
        finally:
            shutil.rmtree(d, ignore_errors=True)


if __name__ == "__main__":
    unittest.main(verbosity=2)
