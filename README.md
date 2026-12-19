# Reference Star Map

An interactive 3D "star map" of the 273 references of the survey

> **Multi-Sensor Counter-UAV Detection Toward Edge Deployment: A Survey** (draft v18, not yet published)

**▶ Open the map: <https://illytr22.github.io/survey_paper_references/>**

![Overview of the 3D reference star map: coloured galaxies of references linked by citation edges](docs/screenshot.png)

### Demo

![Demo: rotating and zooming the map, searching for reference 140, flying to it, opening a neighbour and returning to the overview](docs/demo.gif)

Higher-quality video (MP4, 23 s, 1280×720): [docs/demo.mp4](docs/demo.mp4)

## What the map shows

- **Stars** are the references. Star size is proportional to `log(1 + cited_by_count)` from OpenAlex; news items are small and dim.
- **Galaxies** group references by the top-level section of the paper that cites them most often (ties go to the earlier section).
  Section III is split into its sensing modalities (vision, acoustic, RF, radar/LiDAR, ISAC, tracking); Sections I, II and IX form one intro/method galaxy;
  fusion (IV), edge (V), datasets (VI), research gaps (VII) and the operational Russia–Ukraine case study (VIII) each form their own.
  Colours use the colour-blind-safe Okabe–Ito palette.
- **Edges** (toggle *cites*, *co-section* or *both*):
  - *cites* — a line from A that brightens towards B and ends in a small cone at B, when OpenAlex lists B among A's referenced works. Only links between references of this survey are drawn.
  - *co-section* — A and B are cited in the same section code(s). Weight = number of shared section codes. Only links with weight ≥ 2, plus each
    reference's 3 strongest links, are kept so that the map stays readable.
- **Interaction**: drag to rotate, scroll or pinch to zoom, right-drag (or arrow keys on the focused map) to pan.
  Hover a star to see its title and highlight its neighbours; click a star (or pick it from the search results with the keyboard) to fly to it
  and open a detail panel with venue, citation count, the sections it is cited in, DOI / arXiv / open-access links and its neighbours in the paper.
  Search by title, author or `[n]`; filter by year, galaxy and modality; *Overview* re-centres the camera, *Rotate* turns on a slow spin,
  *Reset view* restores everything.
- **Rendering**: WebGL via [three.js](https://threejs.org) (MIT), vendored in `site/vendor/` (see `scripts/vendor/`). All stars are drawn in one
  draw call and picking is done in screen space, so the view stays steady when you hover or click.
- **Privacy**: the page is self-contained: no CDN, no tracking, no cookies, no calls to any other server.

Citation counts are a snapshot from OpenAlex on the run date stored in `site/data/graph.json`; they change over time.

## Repository layout

| Path | Contents |
| --- | --- |
| `data/references.json` | The paper's reference list (input; never modified by the scripts) |
| `scripts/build_graph.py` | Data pipeline: OpenAlex lookup → `site/data/graph.json` |
| `data/cache/` | Cached OpenAlex responses (committed, so rebuilds are reproducible and offline) |
| `data/unresolved.csv` | References that could not be matched in OpenAlex |
| `site/` | Static site (no build step): `index.html`, `style.css`, `app.js`, `data/graph.json`, `vendor/three.min.js` |
| `scripts/vendor/` | How the vendored three.js bundle was made |
| `docs/` | README screenshot and demo (GIF and MP4) |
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
  author = {Shiyu Yang},
  year   = {2026},
  note   = {Manuscript in preparation (draft v18)},
  url    = {https://github.com/illytr22/survey_paper_references}
}
```

## License

Code: MIT (see [LICENSE](LICENSE)). Bundled three.js: MIT (`site/vendor/LICENSE-three.txt`). Reference metadata comes from [OpenAlex](https://openalex.org) and is CC0.
