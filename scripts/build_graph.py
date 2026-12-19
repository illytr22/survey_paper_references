#!/usr/bin/env python3
"""Build site/data/graph.json for the reference star map.

Reads data/references.json (never modified), resolves each reference against
OpenAlex, and writes the node/edge graph used by the static site.

Usage:
    python scripts/build_graph.py            # uses data/cache/, fetches only what is missing
    python scripts/build_graph.py --offline  # fail instead of touching the network

Dependencies: Python 3.8+ standard library and `requests`.

Every OpenAlex response is cached in data/cache/ (one JSON file per request), so
a re-run with a complete cache makes no network calls. References that cannot be
matched with confidence are listed in data/unresolved.csv; no match is invented.
"""

import argparse
import csv
import datetime as dt
import hashlib
import json
import math
import os
import re
import sys
import time
import unicodedata
import urllib.parse
from collections import Counter, defaultdict

import requests

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------
# OpenAlex asks API users to identify themselves with a contact address
# ("polite pool"). Replace this placeholder with your own address before
# fetching. It is NOT part of the cache key, so changing it never invalidates
# the cache.
EMAIL = "you@example.com"

# Optional OpenAlex API key (free, from openalex.org). Read from the
# environment so it is never committed.
API_KEY = os.environ.get("OPENALEX_API_KEY", "")

API = "https://api.openalex.org"
MIN_INTERVAL = 0.2          # seconds between requests (at least)
MAX_RETRIES = 6
TIMEOUT = 30

# Only the fields we need; keeps the committed cache small.
SELECT = ",".join([
    "id", "doi", "display_name", "publication_year", "cited_by_count",
    "referenced_works", "primary_location", "open_access", "best_oa_location",
    "authorships", "type",
])

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REFS_PATH = os.path.join(ROOT, "data", "references.json")
CACHE_DIR = os.path.join(ROOT, "data", "cache")
UNRESOLVED_PATH = os.path.join(ROOT, "data", "unresolved.csv")
OUT_PATH = os.path.join(ROOT, "site", "data", "graph.json")

# Section code -> modality tag (Step 1.4 of the spec).
MODALITY_BY_CODE = {
    "III-A": "vision",
    "III-B": "acoustic",
    "III-C": "RF",
    "III-D": "radar/LiDAR",
    "III-E": "ISAC",
}
MODALITY_BY_TOP = {
    "IV": "fusion",
    "V": "edge",
    "VI": "dataset",
    "VIII": "operational",
}
MODALITY_ORDER = ["vision", "acoustic", "RF", "radar/LiDAR", "ISAC",
                  "fusion", "edge", "dataset", "operational"]

CO_SECTION_MIN_WEIGHT = 2
CO_SECTION_TOP_K = 3


# ---------------------------------------------------------------------------
# HTTP with throttling, retries and an on-disk cache
# ---------------------------------------------------------------------------
class Fetcher:
    def __init__(self, offline=False):
        self.offline = offline
        self.session = requests.Session()
        self.session.headers["User-Agent"] = "survey-reference-star-map/1.0 (build_graph.py)"
        self.last = 0.0
        self.network_calls = 0
        self.cache_hits = 0
        os.makedirs(CACHE_DIR, exist_ok=True)

    @staticmethod
    def _key(path, params):
        canon = path + "?" + urllib.parse.urlencode(sorted(params.items()))
        return canon, hashlib.sha1(canon.encode("utf-8")).hexdigest()[:20]

    def get(self, path, params=None):
        """Return (status, json_or_None). Results, including 404s, are cached."""
        params = dict(params or {})
        canon, key = self._key(path, params)
        cache_file = os.path.join(CACHE_DIR, key + ".json")
        if os.path.exists(cache_file):
            self.cache_hits += 1
            with open(cache_file, encoding="utf-8") as fh:
                entry = json.load(fh)
            return entry["status"], entry["body"]
        if self.offline:
            raise RuntimeError("offline mode and no cache entry for " + canon)

        send = dict(params)
        if EMAIL:
            send["mailto"] = EMAIL
        if API_KEY:
            send["api_key"] = API_KEY
        url = API + path
        delay = 1.0
        for attempt in range(MAX_RETRIES + 1):
            wait = MIN_INTERVAL - (time.monotonic() - self.last)
            if wait > 0:
                time.sleep(wait)
            self.last = time.monotonic()
            self.network_calls += 1
            try:
                resp = self.session.get(url, params=send, timeout=TIMEOUT)
            except requests.RequestException as exc:
                if attempt == MAX_RETRIES:
                    raise
                print("  network error (%s), retrying in %.1fs" % (exc, delay), file=sys.stderr)
                time.sleep(delay)
                delay *= 2
                continue
            if resp.status_code == 429 or resp.status_code >= 500:
                if attempt == MAX_RETRIES:
                    resp.raise_for_status()
                retry_after = resp.headers.get("Retry-After")
                pause = float(retry_after) if retry_after and retry_after.isdigit() else delay
                print("  HTTP %d, retrying in %.1fs" % (resp.status_code, pause), file=sys.stderr)
                time.sleep(pause)
                delay *= 2
                continue
            if resp.status_code == 200:
                body = resp.json()
            elif resp.status_code == 404:
                body = None
            else:
                # 400/403 etc. are not cached: they usually mean a bad request
                # or a missing key and should be fixed, not remembered.
                resp.raise_for_status()
            entry = {"request": canon, "status": resp.status_code,
                     "fetched": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                     "body": body}
            with open(cache_file, "w", encoding="utf-8") as fh:
                json.dump(entry, fh, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
            return resp.status_code, body
        raise RuntimeError("unreachable")


# ---------------------------------------------------------------------------
# Matching helpers
# ---------------------------------------------------------------------------
def norm_title(s):
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = s.lower().replace("&", " and ")
    s = re.sub(r"<[^>]+>", " ", s)          # stray markup in OpenAlex titles
    s = re.sub(r"[^a-z0-9]+", " ", s)
    return " ".join(s.split())


def short_id(openalex_url):
    return openalex_url.rsplit("/", 1)[-1] if openalex_url else None


def fetch_by_doi(f, doi):
    status, body = f.get("/works/doi:" + doi.strip().lower(), {"select": SELECT})
    return body if status == 200 else None


def fetch_by_title(f, title, year):
    status, body = f.get("/works", {"search": title, "per-page": "10", "select": SELECT})
    if status != 200 or not body:
        return None
    want = norm_title(title)
    for w in body.get("results", []):
        if norm_title(w.get("display_name")) != want:
            continue
        wy = w.get("publication_year")
        if year is not None and wy is not None and abs(int(wy) - int(year)) <= 1:
            return w
    return None


def resolve(f, ref):
    """Return (work, method, note). work is None when unresolved."""
    tried = []
    if ref.get("doi"):
        w = fetch_by_doi(f, ref["doi"])
        if w:
            return w, "doi", ""
        tried.append("doi 404")
    if ref.get("arxiv"):
        w = fetch_by_doi(f, "10.48550/arXiv." + ref["arxiv"])
        if w:
            return w, "arxiv-doi", ""
        tried.append("arXiv DOI 404")
    w = fetch_by_title(f, ref["title"], ref.get("year"))
    if w:
        return w, "title", "; ".join(tried)
    tried.append("no exact-title match within ±1 year")
    return None, None, "; ".join(tried)


# ---------------------------------------------------------------------------
# Graph construction
# ---------------------------------------------------------------------------
def top_level(code):
    return code.split("-", 1)[0]


def assign_group(codes, top_order):
    counts = Counter(top_level(c) for c in codes)
    best = max(counts.values())
    return min((t for t, n in counts.items() if n == best), key=top_order.index)


def galaxy_for(group, codes, code_order):
    """Layout cluster: Section III splits into its modality sub-galaxies;
    I, II and IX share an intro/method galaxy."""
    if group in ("I", "II", "IX"):
        return "I/II/IX"
    if group == "III":
        subs = Counter(c for c in codes if c.startswith("III-"))
        if subs:
            best = max(subs.values())
            return min((c for c, n in subs.items() if n == best), key=code_order.index)
        return "III"
    return group


def modalities_for(codes):
    tags = set()
    for c in codes:
        if c in MODALITY_BY_CODE:
            tags.add(MODALITY_BY_CODE[c])
        elif top_level(c) in MODALITY_BY_TOP:
            tags.add(MODALITY_BY_TOP[top_level(c)])
    return [t for t in MODALITY_ORDER if t in tags]


def venue_of(work):
    loc = (work or {}).get("primary_location") or {}
    src = loc.get("source") or {}
    return src.get("display_name")


def oa_url_of(work):
    if not work:
        return None
    oa = work.get("open_access") or {}
    best = work.get("best_oa_location") or {}
    return best.get("pdf_url") or oa.get("oa_url") or best.get("landing_page_url")


def build_cosection(refs, code_size):
    """Weight = number of shared section codes. Keep weight >= 2 plus each
    node's 3 strongest links. Ties among equal weights are broken
    deterministically by specificity (shared codes in smaller sections first),
    then by closeness of citation numbers, then by id."""
    codes = {r["id"]: set(r["sections"]) for r in refs}
    by_code = defaultdict(list)
    for r in refs:
        for c in r["sections"]:
            by_code[c].append(r["id"])
    pairs = {}
    for c, ids in by_code.items():
        for i in range(len(ids)):
            for j in range(i + 1, len(ids)):
                a, b = sorted((ids[i], ids[j]))
                pairs.setdefault((a, b), None)
    weight = {}
    spec = {}
    for (a, b) in pairs:
        shared = codes[a] & codes[b]
        weight[(a, b)] = len(shared)
        spec[(a, b)] = sum(1.0 / code_size[c] for c in shared)

    keep = {p for p, w in weight.items() if w >= CO_SECTION_MIN_WEIGHT}
    nbrs = defaultdict(list)
    for (a, b) in weight:
        nbrs[a].append(b)
        nbrs[b].append(a)
    for n, lst in nbrs.items():
        def rank(m):
            p = (min(n, m), max(n, m))
            return (-weight[p], -spec[p], abs(n - m), m)
        for m in sorted(lst, key=rank)[:CO_SECTION_TOP_K]:
            keep.add((min(n, m), max(n, m)))
    edges = [{"source": a, "target": b, "weight": weight[(a, b)],
              "shared": sorted(codes[a] & codes[b], key=lambda c: list(code_size).index(c))}
             for (a, b) in sorted(keep)]
    return edges


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--offline", action="store_true",
                    help="use only data/cache/; error on any cache miss")
    args = ap.parse_args()

    with open(REFS_PATH, encoding="utf-8") as fh:
        data = json.load(fh)
    sections = data["sections"]
    refs = data["references"]
    code_order = list(sections.keys())
    top_order = [c for c in code_order if "-" not in c]

    f = Fetcher(offline=args.offline)
    works = {}
    unresolved = []
    for i, ref in enumerate(refs, 1):
        w, method, note = resolve(f, ref)
        if w:
            works[ref["id"]] = (w, method)
        else:
            unresolved.append((ref, note))
        if i % 25 == 0 or i == len(refs):
            print("  %d/%d processed (%d network calls so far)" % (i, len(refs), f.network_calls),
                  file=sys.stderr)

    # Two references must not claim the same OpenAlex work.
    seen = defaultdict(list)
    for rid, (w, _) in works.items():
        seen[w["id"]].append(rid)
    dupes = {k: v for k, v in seen.items() if len(v) > 1}

    oa_to_ref = {}
    for rid, (w, _) in works.items():
        oa_to_ref.setdefault(short_id(w["id"]), rid)

    # --- nodes -----------------------------------------------------------
    code_size = Counter(c for r in refs for c in r["sections"])
    code_size = {c: code_size.get(c, 1) or 1 for c in code_order}
    nodes = []
    for ref in refs:
        w, method = works.get(ref["id"], (None, None))
        cbc = w.get("cited_by_count") if w else None
        group = assign_group(ref["sections"], top_order)
        authors = []
        if w:
            authors = [((a.get("author") or {}).get("display_name") or "")
                       for a in (w.get("authorships") or [])]
            authors = [a for a in authors if a]
        nodes.append({
            "id": ref["id"],
            "title": ref["title"],
            "year": ref["year"],
            "type": ref["type"],
            "doi": ref["doi"],
            "arxiv": ref["arxiv"],
            "url": ref["url"],
            "sections": ref["sections"],
            "citation": ref["citation"],
            "group": group,
            "galaxy": galaxy_for(group, ref["sections"], code_order),
            "modalities": modalities_for(ref["sections"]),
            "openalex": short_id(w["id"]) if w else None,
            "match": method,
            "cited_by_count": cbc,
            "size": round(math.log1p(cbc or 0), 4),
            "venue": venue_of(w),
            "oa_url": oa_url_of(w),
            "oa_year": w.get("publication_year") if w else None,
            "authors": authors,
        })

    # --- cites edges -------------------------------------------------------
    cites = []
    for rid, (w, _) in sorted(works.items()):
        targets = set()
        for ref_url in w.get("referenced_works") or []:
            t = oa_to_ref.get(short_id(ref_url))
            if t is not None and t != rid:
                targets.add(t)
        for t in sorted(targets):
            cites.append({"source": rid, "target": t})

    cosec = build_cosection(refs, code_size)

    run_date = dt.date.today().isoformat()
    graph = {
        "meta": {
            "paper": data.get("paper"),
            "run_date": run_date,
            "source": "OpenAlex (https://openalex.org), CC0",
            "counts": {
                "references": len(refs),
                "resolved": len(works),
                "unresolved": len(unresolved),
                "cites_edges": len(cites),
                "cosection_edges": len(cosec),
            },
            "cosection_rule": "edge weight = shared section codes; kept if weight >= %d "
                              "or among a node's %d strongest links" % (CO_SECTION_MIN_WEIGHT,
                                                                        CO_SECTION_TOP_K),
        },
        "sections": sections,
        "nodes": nodes,
        "links": {"cites": cites, "cosection": cosec},
    }
    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as fh:
        json.dump(graph, fh, ensure_ascii=False, indent=1)
        fh.write("\n")

    with open(UNRESOLVED_PATH, "w", encoding="utf-8", newline="") as fh:
        wr = csv.writer(fh)
        wr.writerow(["id", "year", "type", "doi", "arxiv", "sections", "title", "reason"])
        for ref, note in unresolved:
            wr.writerow([ref["id"], ref["year"], ref["type"] or "", ref["doi"] or "",
                         ref["arxiv"] or "", " ".join(ref["sections"]), ref["title"], note])

    # --- summary -----------------------------------------------------------
    methods = Counter(m for _, m in works.values())
    print()
    print("Run date:        %s" % run_date)
    print("Network calls:   %d (cache hits: %d)" % (f.network_calls, f.cache_hits))
    print("Resolved:        %d / %d  (%s)" % (len(works), len(refs),
          ", ".join("%s %d" % kv for kv in sorted(methods.items()))))
    print("Unresolved:      %d  -> %s" % (len(unresolved), os.path.relpath(UNRESOLVED_PATH, ROOT)))
    print("Edges:           cites %d, co-section %d" % (len(cites), len(cosec)))
    if dupes:
        print("WARNING: references sharing one OpenAlex work: %s" % dupes)
    print("Groups:          %s" % ", ".join("%s %d" % kv for kv in
          sorted(Counter(n["group"] for n in nodes).items(), key=lambda kv: top_order.index(kv[0]))))
    print()
    print("Top 10 most-cited (OpenAlex cited_by_count):")
    ranked = sorted((n for n in nodes if n["cited_by_count"] is not None),
                    key=lambda n: (-n["cited_by_count"], n["id"]))[:10]
    for n in ranked:
        print("  [%3d] %6d  %s (%s)" % (n["id"], n["cited_by_count"], n["title"][:80], n["year"]))
    if unresolved:
        print()
        print("Unresolved references:")
        for ref, note in unresolved:
            print("  [%3d] %s (%s) — %s" % (ref["id"], ref["title"][:80], ref["year"], note))


if __name__ == "__main__":
    main()
