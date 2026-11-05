#!/usr/bin/env python3
"""Tests for the deterministic half of the name layer (EPIC-024 T-137).

Role assignment, degree-span growing and variant linking are OURS, not the
model's, so they are tested with a stub backend. That keeps this suite fast,
offline, and valid whichever model wins the benchmark.
"""
import re
import unittest

import detectors as D
import ner


class Stub:
    """Returns exactly the names it is told to find -- stands in for the model."""

    name = "stub"

    def __init__(self, *names):
        self.names = names

    def persons(self, text):
        out = []
        for n in self.names:
            for m in re.finditer(re.escape(n), text):
                out.append((m.start(), m.end(), n, 1.0))
        return out


class SpanGrowing(unittest.TestCase):
    def test_title_and_degree_join_the_name_job_title_does_not(self):
        t = "Referensi: Dr. Budi Santoso, S.T., HR Manager PT Maju Jaya"
        s, e = ner.extend_span(t, t.index("Budi"), t.index("Budi") + len("Budi Santoso"))
        self.assertEqual(t[s:e], "Dr. Budi Santoso, S.T.")

    def test_masking_leaves_the_job_title_readable(self):
        t = "Referensi: Dr. Budi Santoso, S.T., HR Manager"
        masked, _, _ = ner.mask(t, Stub("Budi Santoso"))
        self.assertEqual(masked, "Referensi: [NAMA_1], HR Manager")

    def test_a_neighbouring_word_is_never_swallowed(self):
        t = "Kontak Budi Santoso Manager"
        s, e = ner.extend_span(t, t.index("Budi"), t.index("Budi") + len("Budi Santoso"))
        self.assertEqual(t[s:e], "Budi Santoso")


class VariantLinking(unittest.TestCase):
    def test_short_form_shares_the_token(self):
        t = "Nama: Budi Santoso\n\nPENGALAMAN\nPak Budi memimpin tim."
        masked, _, _ = ner.mask(t, Stub("Budi Santoso", "Budi"))
        self.assertEqual(masked.count("[NAMA_KANDIDAT]"), 2, masked)

    def test_ambiguous_short_form_is_not_merged(self):
        rep = ner.link({"budi", "budi santoso", "budi hartono"})
        self.assertEqual(rep["budi"], "budi", "dua orang tidak boleh jadi satu token")

    def test_unambiguous_short_form_is_merged(self):
        rep = ner.link({"budi", "budi santoso"})
        self.assertEqual(rep["budi"], "budi santoso")


class DefaultMode(unittest.TestCase):
    """Default (ROLES=False): one generic name token, owner from the 'Nama:' label."""

    def test_owner_and_others(self):
        t = "Nama: Budi Santoso\nReferensi: Siti Aminah\nAtasan: Rudi Hartanto"
        masked, _, _ = ner.mask(t, Stub("Budi Santoso", "Siti Aminah", "Rudi Hartanto"))
        self.assertEqual(masked, "Nama: [NAMA_KANDIDAT]\nReferensi: [NAMA_1]\nAtasan: [NAMA_2]")

    def test_numbering_follows_the_document_order(self):
        t = "Nama: A Satu\nLalu B Dua, lalu C Tiga"
        masked, _, _ = ner.mask(t, Stub("A Satu", "B Dua", "C Tiga"))
        self.assertIn("[NAMA_1], lalu [NAMA_2]", masked)


class Roles(unittest.TestCase):
    """The detailed role layer, parked behind ner.ROLES."""

    def setUp(self):
        ner.ROLES = True

    def tearDown(self):
        ner.ROLES = False

    def role(self, text, name, stub_names=None):
        people = ner.annotate(text, Stub(*(stub_names or [name])))
        got = next(p for p in people if D.name_key(name) in p.key or p.key in D.name_key(name))
        return got.role

    def test_cue_beats_section(self):
        t = ("PENGALAMAN KERJA\nPT Sinar Terang - Supervisor\n"
             "Atasan langsung: Rudi Hartanto\n")
        self.assertEqual(self.role(t, "Rudi Hartanto"), ner.R_ATASAN)

    def test_section_is_the_default(self):
        t = "A" * 500 + "\nREFERENSI\n1. Siti Aminah, 0811-2233-4455\n"
        self.assertEqual(self.role(t, "Siti Aminah"), ner.R_REFERENSI)

    def test_family_cue(self):
        t = "DATA KELUARGA\nNama ayah: Sutrisno Wijaya\n"
        self.assertEqual(self.role(t, "Sutrisno Wijaya"), ner.R_KELUARGA)

    def test_advisor_cue(self):
        t = "PENDIDIKAN\nDosen pembimbing: Ahmad Fauzi\n"
        self.assertEqual(self.role(t, "Ahmad Fauzi"), ner.R_PEMBIMBING)

    def test_header_name_is_the_candidate(self):
        t = "CURRICULUM VITAE\nNama: Budi Santoso\nEmail: b@x.com\n"
        self.assertEqual(self.role(t, "Budi Santoso"), ner.R_KANDIDAT)

    def test_unclear_role_falls_back_to_lain_not_a_guess(self):
        t = "A" * 500 + "\nCATATAN\nProyek dikerjakan bersama-sama oleh Hendra Gunawan.\n"
        self.assertEqual(self.role(t, "Hendra Gunawan"), ner.R_LAIN)

    def test_candidate_stays_the_candidate_further_down(self):
        t = ("Nama: Budi Santoso\n" + "x" * 600 +
             "\nCATATAN\nAudit internal ditangani Budi Santoso.\n")
        people = ner.annotate(t, Stub("Budi Santoso"))
        self.assertTrue(all(p.role == ner.R_KANDIDAT for p in people), people)


class LongDocuments(unittest.TestCase):
    """The 512-token limit, and the partial spans it caused.

    The first real CV tested produced 744 word pieces and the model raised
    instead of truncating -- the upload was (correctly) refused. Windowing
    fixed that, but then the model, seeing a name buried in a long window,
    returned only its first word and left the surname readable.
    """

    class Shortsighted:
        """Returns the full name only when the text is short, like the real
        model does: the whole name on its own line, just the first word when
        it is buried in context."""

        name = "shortsighted"
        FULL, PART = "Budi Santoso", "Budi"

        def persons(self, text):
            needle = self.FULL if len(text) < 120 else self.PART
            return [(m.start(), m.end(), needle, 1.0)
                    for m in re.finditer(re.escape(needle), text)]

    def test_windows_cover_everything_and_stay_under_the_limit(self):
        text = "baris yang cukup panjang untuk memaksa pemotongan\n" * 90
        wins = ner.windows(text)
        self.assertGreater(len(wins), 1)
        self.assertTrue(all(len(c) <= ner.MAX_CHARS for _, c in wins))
        covered = bytearray(len(text))
        for off, chunk in wins:
            for i in range(off, off + len(chunk)):
                covered[i] = 1
        self.assertTrue(all(covered), "ada bagian teks yang tidak masuk jendela mana pun")

    def test_surname_is_not_left_readable_in_a_long_document(self):
        filler = "PT Maju Jaya Sentosa - Staff Akunting, rekonsiliasi bulanan.\n" * 30
        text = "Nama: Budi Santoso\n" + filler + "REFERENSI\nBudi Santoso, HR Manager\n"
        masked, _, _ = ner.mask(text, self.Shortsighted())
        self.assertNotIn("Santoso", masked, "nama belakang masih terbaca")
        self.assertIn("HR Manager", masked, "jabatan tidak boleh ikut terhapus")


class RegexLayerWins(unittest.TestCase):
    def test_street_named_after_a_person_stays_an_address(self):
        t = "Nama: Dewi Lestari\nAlamat: Jalan Ahmad Yani No. 45, Surabaya\n"
        masked, items, _ = ner.mask(t, Stub("Dewi Lestari", "Ahmad Yani"))
        self.assertIn("[ALAMAT_1]", masked)
        self.assertNotIn("Ahmad Yani", masked)
        self.assertFalse(any(i["kind"].startswith("NAMA") and "ALAMAT" in i["kind"] for i in items))
        # The street must not have produced a person token of its own.
        self.assertEqual(sum(1 for i in items if i["kind"].startswith("NAMA")), 1, items)

    def test_name_and_regex_values_coexist(self):
        t = "Nama: Budi Santoso\nNIK: 3204151512900002\nHP: 081234567890\n"
        masked, _, log = ner.mask(t, Stub("Budi Santoso"))
        for tok in ("[NAMA_KANDIDAT]", "[NIK_1]", "[HP_1]"):
            self.assertIn(tok, masked)
        self.assertEqual(log["NIK"], 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
