#!/usr/bin/env python3
"""Benchmark the candidate NER models (EPIC-024 T-137).

    deploy/masking/.venv/bin/python deploy/masking/benchmark_ner.py [--json out.json]

The spec asks for a model that is good at Indonesian names and for the choice
to be explained. This measures the two things that actually matter, which are
NOT symmetric:

  LEAK   a name that should be masked and survived.  A privacy failure.
  RUSAK  an allowed value (company, campus, street, job title) that got masked.
         A readability failure -- recoverable by the human review step.

So the models are ranked on leaks first and only then on breakage, and role
accuracy is reported separately because a wrong role still leaves the name
hidden.

The corpus is hand-written (corpus/names.json), so these numbers are an UPPER
bound: real CVs are messier. Treat a model that leaks here as disqualified,
not as "needs tuning".
"""
import argparse
import json
import os
import re
import sys
import time
import unicodedata

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import detectors as D          # noqa: E402
import ner                     # noqa: E402

CORPUS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "corpus", "names.json")


def squash(s):
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def contains(haystack, needle):
    return f" {squash(needle)} " in f" {squash(haystack)} "


def run(backend, cases):
    leaks, broken, roles_ok, roles_bad, detail = [], [], 0, 0, []
    t_predict = 0.0
    for c in cases:
        t0 = time.perf_counter()
        masked, _, _ = ner.mask(c["text"], backend)
        people = ner.annotate(c["text"], backend, skip=[(f.start, f.end) for f in D.detect(c["text"])])
        t_predict += time.perf_counter() - t0

        case_leaks = [p["name"] for p in c["persons"] if contains(masked, p["name"])]
        case_broken = [k for k in c["keep"] if not contains(masked, k)]
        leaks += [(c["id"], n) for n in case_leaks]
        broken += [(c["id"], k) for k in case_broken]

        for want in c["persons"]:
            key = D.name_key(want["name"])
            got = next((p for p in people if key in p.key or p.key in key), None)
            if got and got.role == want["role"]:
                roles_ok += 1
            elif got:
                roles_bad += 1
                detail.append(f"{c['id']}: {want['name']} -> {got.role} (harusnya {want['role']})")
        if case_leaks or case_broken:
            detail.append(f"{c['id']}: LEAK={case_leaks} RUSAK={case_broken}")

    n_persons = sum(len(c["persons"]) for c in cases)
    n_keep = sum(len(c["keep"]) for c in cases)
    return {
        "leaks": len(leaks), "of_persons": n_persons,
        "recall": round((n_persons - len(leaks)) / n_persons, 3) if n_persons else None,
        "broken": len(broken), "of_keep": n_keep,
        "keep_rate": round((n_keep - len(broken)) / n_keep, 3) if n_keep else None,
        "role_ok": roles_ok, "role_bad": roles_bad,
        "role_acc": round(roles_ok / (roles_ok + roles_bad), 3) if (roles_ok + roles_bad) else None,
        "predict_s": round(t_predict, 2),
        "detail": detail,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--json", help="tulis hasil ke file JSON")
    ap.add_argument("--only", help="hanya satu backend: gliner|hf")
    args = ap.parse_args()

    cases = json.load(open(CORPUS, encoding="utf-8"))["cases"]
    backends = [("gliner", ner.GlinerBackend), ("hf", ner.HfBackend)]
    if args.only:
        backends = [b for b in backends if b[0] == args.only]

    results = {}
    for name, cls in backends:
        print(f"\n=== {name} ===", flush=True)
        try:
            t0 = time.perf_counter()
            backend = cls()
            load_s = round(time.perf_counter() - t0, 2)
        except Exception as err:                        # noqa: BLE001
            print(f"  GAGAL dimuat: {type(err).__name__}: {err}")
            results[name] = {"error": f"{type(err).__name__}: {err}"}
            continue
        r = run(backend, cases)
        r["load_s"] = load_s
        results[name] = r
        print(f"  load          {load_s}s")
        print(f"  LEAK          {r['leaks']}/{r['of_persons']}   (recall masking {r['recall']})")
        print(f"  RUSAK         {r['broken']}/{r['of_keep']}   (data boleh tetap utuh {r['keep_rate']})")
        print(f"  peran benar   {r['role_ok']}/{r['role_ok'] + r['role_bad']}  ({r['role_acc']})")
        print(f"  waktu prediksi {r['predict_s']}s untuk {len(cases)} dokumen")
        for line in r["detail"]:
            print(f"    - {line}")

    if args.json:
        json.dump(results, open(args.json, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        print(f"\nhasil -> {args.json}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
