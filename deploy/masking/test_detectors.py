#!/usr/bin/env python3
"""Tests for the regex layer and the worker protocol (EPIC-024 T-136/T-135).

    deploy/masking/.venv/bin/python -m unittest discover -s deploy/masking -p 'test_*.py'

Half of these are NEGATIVE: the spec keeps company names, campuses, majors,
skills, expected salary and employment dates intact, and a masker that eats
them has failed just as badly as one that leaks a phone number.
"""
import io
import json
import unittest
from datetime import date

import detectors as D
import maskcv


class CanonicalKeys(unittest.TestCase):
    def test_phone_variants_collapse_to_one_token(self):
        text = "HP 0812-3456-7890, WA +62 812 3456 7890, lain 081234567890"
        masked, _, log = D.mask_text(text)
        self.assertEqual(masked.count("[HP_1]"), 3, masked)
        self.assertNotIn("[HP_2]", masked)
        self.assertEqual(log["HP"], 1)

    def test_nik_with_spaces_and_dots_is_one_value(self):
        masked, _, _ = D.mask_text("NIK 3204 1512 9003 0002 dan NIK 3204.1512.9003.0002")
        self.assertEqual(masked.count("[NIK_1]"), 2, masked)

    def test_email_case_folds(self):
        masked, _, _ = D.mask_text("Budi@Example.com / budi@example.com")
        self.assertEqual(masked.count("[EMAIL_1]"), 2, masked)

    def test_name_key_strips_titles(self):
        self.assertEqual(D.name_key("Dr. Budi Santoso, S.T."), D.name_key("Budi Santoso"))
        self.assertEqual(D.name_key("Pak Budi"), D.name_key("Budi"))


class Tokens(unittest.TestCase):
    def test_numbering_follows_first_appearance(self):
        masked, _, _ = D.mask_text("a@x.com lalu b@x.com lalu a@x.com")
        self.assertEqual(masked, "[EMAIL_1] lalu [EMAIL_2] lalu [EMAIL_1]")

    def test_numbering_is_not_reversed(self):
        # Three distinct values, none repeating: the first in the document must
        # be _1. The replacing loop runs backwards, so this is easy to get wrong.
        masked, _, _ = D.mask_text("a@x.com lalu b@x.com lalu c@x.com")
        self.assertEqual(masked, "[EMAIL_1] lalu [EMAIL_2] lalu [EMAIL_3]")

    def test_candidate_name_token_has_no_number(self):
        t = D.TokenTable()
        self.assertEqual(t.token("NAMA_KANDIDAT", "budi"), "[NAMA_KANDIDAT]")
        self.assertEqual(t.token("NAMA_REFERENSI", "sari"), "[NAMA_REFERENSI_1]")

    def test_log_counts_carry_no_values(self):
        _, _, log = D.mask_text("NIK 3204151512900002 HP 081234567890")
        self.assertEqual(log, {"NIK": 1, "HP": 1})
        self.assertNotIn("3204151512900002", json.dumps(log))


class MustNotMask(unittest.TestCase):
    """The allowed data in the spec, which has to survive untouched."""

    KEEP = (
        "PT Maju Jaya Sentosa", "Universitas Indonesia", "SMA Negeri 3 Bandung",
        "Teknik Informatika", "Python, SQL, Figma", "Google Cloud Certified",
        "Proyek Sistem Antrian", "Islam", "Belum menikah", "Bandung",
    )

    def test_allowed_data_survives(self):
        text = "\n".join(self.KEEP)
        masked, findings, _ = D.mask_text(text)
        self.assertEqual(masked, text, f"sesuatu ikut dimasking: {findings}")

    def test_employment_dates_are_not_birth_dates(self):
        text = "Pengalaman: PT Maju Jaya 01/2015 - 12/2020, lulus 15/06/2014"
        masked, _, _ = D.mask_text(text)
        self.assertEqual(masked, text, masked)

    def test_expected_salary_is_not_an_account_number(self):
        text = "Gaji yang diharapkan: Rp 12.000.000 per bulan"
        masked, _, _ = D.mask_text(text)
        self.assertEqual(masked, text, masked)

    def test_bare_digit_run_needs_a_cue(self):
        self.assertEqual(D.mask_text("Kode proyek 1234567890")[0], "Kode proyek 1234567890")
        self.assertIn("[REK_1]", D.mask_text("No rekening 1234567890 (BCA)")[0])

    def test_company_website_is_kept_personal_profile_is_not(self):
        masked, _, _ = D.mask_text("Perusahaan: https://majujaya.co.id")
        self.assertEqual(masked, "Perusahaan: https://majujaya.co.id")
        masked, _, _ = D.mask_text("Portofolio: https://budi.dev/works")
        self.assertIn("[URL_1]", masked)


class MustMask(unittest.TestCase):
    def test_birth_date_with_cue_in_several_formats(self):
        for raw in ("15/12/1990", "1990-12-15", "15 Desember 1990", "15 Des 1990"):
            masked, _, _ = D.mask_text(f"Tanggal lahir: {raw}")
            self.assertIn("[TGL_LAHIR_1]", masked, raw)

    def test_birth_date_without_cue_but_matching_nik(self):
        # NIK encodes 1990-12-15; the bare date elsewhere must still be caught.
        text = "NIK 3204151512900002\nMulai bekerja 15/12/1990"
        masked, _, _ = D.mask_text(text)
        self.assertIn("[TGL_LAHIR_1]", masked, masked)

    def test_profile_urls(self):
        for raw in ("linkedin.com/in/budisantoso", "https://github.com/budi",
                    "https://www.instagram.com/budi.s/", "wa.me/6281234567890"):
            masked, _, _ = D.mask_text(f"Profil: {raw}")
            self.assertIn("[URL_1]", masked, raw)

    def test_address_street_level(self):
        masked, _, _ = D.mask_text("Alamat: Jl. Merdeka No. 10, RT 003/RW 004, Kec. Coblong")
        self.assertIn("[ALAMAT_1]", masked)
        self.assertNotIn("Merdeka", masked)

    def test_npwp_and_kk_take_their_label_from_the_cue(self):
        self.assertIn("[NPWP_1]", D.mask_text("NPWP 12.345.678.9-012.345")[0])
        self.assertIn("[KK_1]", D.mask_text("No KK 3204151512900001")[0])
        self.assertIn("[NIK_1]", D.mask_text("NIK 3204151512900002")[0])

    def test_sixteen_digits_without_a_cue_is_still_masked(self):
        masked, _, _ = D.mask_text("Identitas 3204151512900002")
        self.assertIn("[NIK_1]", masked, "16 digit tanpa cue harus tetap tertutup")

    def test_passport_and_sim_need_their_cue(self):
        self.assertIn("[ID_1]", D.mask_text("Paspor: A1234567")[0])
        self.assertIn("[ID_1]", D.mask_text("SIM A 123456789012")[0])

    def test_phone_is_not_swallowed_by_the_nik_pattern(self):
        masked, findings, _ = D.mask_text("NIK 3204151512900002 HP 081234567890")
        kinds = sorted(f["kind"] for f in findings)
        self.assertEqual(kinds, ["HP", "NIK"], masked)


class NikDecoding(unittest.TestCase):
    """NIK layout is PPKKCC DDMMYY SSSS -- the birth date sits at digits 6..11,
    and a woman's day-of-birth is stored +40. Fixtures below use kecamatan
    320415 so the date block is unmistakable."""

    TODAY = date(2026, 10, 29)

    def test_male_birth_date(self):
        iso, gender = D.nik_birth("3204151512900002", self.TODAY)
        self.assertEqual((iso, gender), ("1990-12-15", "laki-laki"))

    def test_female_day_plus_forty(self):
        iso, gender = D.nik_birth("3204155512900002", self.TODAY)
        self.assertEqual((iso, gender), ("1990-12-15", "perempuan"))

    def test_two_digit_year_picks_a_plausible_century(self):
        self.assertEqual(D.nik_birth("3204150503050002", self.TODAY)[0], "2005-03-05")
        self.assertEqual(D.nik_birth("3204150505900002", self.TODAY)[0], "1990-05-05")

    def test_rubbish_is_rejected_not_guessed(self):
        self.assertEqual(D.nik_birth("1234"), (None, None))
        self.assertEqual(D.nik_birth("3204159912900002", self.TODAY), (None, None))


class WorkerProtocol(unittest.TestCase):
    def call(self, *requests):
        stdin = io.StringIO("".join(json.dumps(r) + "\n" for r in requests))
        stdout = io.StringIO()
        maskcv.serve(stdin, stdout)
        return [json.loads(l) for l in stdout.getvalue().splitlines()]

    def test_ping(self):
        res = self.call({"id": "1", "op": "ping"})[0]
        self.assertTrue(res["ok"] and res["ready"])
        self.assertIn("mask_text", res["ops"])

    def test_mask_text_returns_tokens_and_log(self):
        res = self.call({"id": "2", "op": "mask_text", "text": "HP 081234567890"})[0]
        self.assertEqual(res["text"], "HP [HP_1]")
        self.assertEqual(res["log"], {"HP": 1})

    def test_detect_never_echoes_the_value(self):
        res = self.call({"id": "3", "op": "detect", "text": "HP 081234567890"})[0]
        self.assertNotIn("081234567890", json.dumps(res))
        self.assertEqual(res["findings"][0]["kind"], "HP")

    def test_bad_input_fails_that_call_only(self):
        res = self.call({"id": "4", "op": "nope"},
                        {"id": "5", "op": "mask_text"},
                        {"id": "6", "op": "ping"})
        self.assertFalse(res[0]["ok"])
        self.assertFalse(res[1]["ok"])
        self.assertTrue(res[2]["ok"], "worker harus tetap hidup setelah dua error")

    def test_malformed_line_does_not_kill_the_loop(self):
        stdin = io.StringIO('{"broken\n{"id":"7","op":"ping"}\n')
        stdout = io.StringIO()
        maskcv.serve(stdin, stdout)
        res = [json.loads(l) for l in stdout.getvalue().splitlines()]
        self.assertFalse(res[0]["ok"])
        self.assertTrue(res[1]["ok"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
