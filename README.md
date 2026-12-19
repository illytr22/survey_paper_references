# Reference Star Map

An interactive "star map" of the 273 references of the survey

> **Multi-Sensor Counter-UAV Detection Toward Edge Deployment: A Survey** (draft v18, not yet published)

Live site (after GitHub Pages is enabled): `https://illytr22.github.io/survey_paper_references/`

<!-- Screenshot placeholder: save a screenshot as docs/screenshot.png and replace this comment with
![Star map screenshot](docs/screenshot.png) -->
_Screenshot coming soon._

## What the map shows

- **Stars** are the references. Star size is proportional to `log(1 + cited_by_count)` from OpenAlex; news items are small and dim.
- **Galaxies** group references by the top-level section of the paper that cites them most often (ties go to the earlier section).
  Section III is split into its sensing modalities (vision, acoustic, RF, radar/LiDAR, ISAC, tracking); Sections I, II and IX form one intro/method galaxy;
  fusion (IV), edge (V), datasets (VI), research gaps (VII) and the operational Russia–Ukraine case study (VIII) each form their own.
  Colours use the colour-blind-safe Okabe–Ito palette.
- **Edges** (toggle *cites*, *co-section* or *both*):
  - *cites* — an arrow A → B when OpenAlex lists B among A's referenced works. Only links between references of this survey are drawn.
  - *co-section* — A and B are cited in the same section code(s). Weight = number of shared section codes. Only links with weight ≥ 2, plus each
    reference's 3 strongest links, are kept so that the map stays readable.
- **Interaction**: hover a star to see its title and highlight its neighbours; click (or press Enter on) a star for a detail panel with venue,
  citation count, the sections it is cited in, DOI / arXiv / open-access links and its neighbours in the paper.
  Search by title, author or `[n]`; filter by year, galaxy and modality; zoom and pan; *Reset view* restores everything.
- **Privacy**: the page loads D3 v7 from cdn.jsdelivr.net and nothing else. No tracking, no cookies, no other runtime calls.

Citation counts are a snapshot from OpenAlex on the run date stored in `site/data/graph.json`; they change over time.

## Repository layout

| Path | Contents |
| --- | --- |
| `data/references.json` | The paper's reference list (input; never modified by the scripts) |
| `scripts/build_graph.py` | Data pipeline: OpenAlex lookup → `site/data/graph.json` |
| `data/cache/` | Cached OpenAlex responses (committed, so rebuilds are reproducible and offline) |
| `data/unresolved.csv` | References that could not be matched in OpenAlex |
| `site/` | Static site (no build step): `index.html`, `style.css`, `app.js`, `data/graph.json` |
| `.github/workflows/pages.yml` | Deploys `site/` to GitHub Pages on every push to `main` |

## Rebuilding the data

Requirements: Python 3.8+ and `requests` (`pip install requests`).

```bash
python scripts/build_graph.py
```

With the committed cache this makes **no network calls**. To refresh citation counts, delete `data/cache/` (or the
entries you want to refresh), set your contact address in the `EMAIL` constant at the top of the script (OpenAlex
"polite pool"), and run it again. An optional OpenAlex API key can be passed via the `OPENALEX_API_KEY` environment
variable. `--offline` makes the script fail instead of fetching anything.

How references are matched:

1. by DOI (`/works/doi:<DOI>`);
2. if there is only an arXiv ID, by the arXiv DOI `10.48550/arXiv.<id>`;
3. otherwise by title search, accepted only when the normalised titles are identical and the years differ by at most 1.

Anything else is written to `data/unresolved.csv`; no match is ever guessed. Requests are throttled (≥ 0.2 s apart) and
retried with back-off on HTTP 429/5xx.

GitHub Actions does **not** re-run the OpenAlex fetch; commit the regenerated `site/data/graph.json` (and the cache).

To preview locally:

```bash
python -m http.server -d site 8000
```

## How to cite

The paper is not yet published. Until it is, please cite it as (placeholder — will be updated on publication):

```bibtex
@misc{counteruav_survey_draft,
  title  = {Multi-Sensor Counter-UAV Detection Toward Edge Deployment: A Survey},
  author = {{Author names to be added}},
  year   = {2026},
  note   = {Manuscript in preparation (draft v18)},
  url    = {https://github.com/illytr22/survey_paper_references}
}
```

## License

Code: MIT (see [LICENSE](LICENSE)). Reference metadata comes from [OpenAlex](https://openalex.org) and is CC0.
