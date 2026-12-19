<div align="center">

# 🌌 Reference Star Map

**An interactive 3D map of the 273 references of the survey**<br>
*Multi-Sensor Counter-UAV Detection Toward Edge Deployment: A Survey* (draft v18)

[![Deploy](https://github.com/illytr22/survey_paper_references/actions/workflows/pages.yml/badge.svg)](https://github.com/illytr22/survey_paper_references/actions/workflows/pages.yml)
[![Data: OpenAlex](https://img.shields.io/badge/data-OpenAlex%20(CC0)-56b4e9)](https://openalex.org)
[![three.js](https://img.shields.io/badge/WebGL-three.js-e69f00)](https://threejs.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-009e73)](LICENSE)

### [🚀 Open the live map](https://illytr22.github.io/survey_paper_references/) &nbsp;·&nbsp; [🎬 Demo video](docs/demo.mp4) &nbsp;·&nbsp; [📑 How to cite](#-how-to-cite)

<br>

<img src="docs/demo.gif" width="88%" alt="Demo: rotating and zooming the map, searching for reference 140, flying to it, opening a neighbour and returning to the overview">

<sub>23-second demo · <a href="docs/demo.mp4">higher-quality MP4 (1280×720)</a></sub>

</div>

<br>

## ✨ At a glance

<div align="center">

| 📚 References | 🔗 Matched in OpenAlex | ➡️ “cites” links | 🧩 “co-section” links | 🌌 Galaxies |
| :---: | :---: | :---: | :---: | :---: |
| **273** | **260** | **1,261** | **758** | **12** |

</div>

<table>
  <tr>
    <td width="50%" align="center"><img src="docs/screenshot.png" alt="Overview of the 3D star map"></td>
    <td width="50%" align="center"><img src="docs/details.png" alt="A selected reference with its citation links and detail panel"></td>
  </tr>
  <tr>
    <td align="center"><b>Overview</b> — one galaxy per part of the survey</td>
    <td align="center"><b>Details</b> — click a star to fly to it and see its links</td>
  </tr>
</table>

## 🔭 What the map shows

| Element | Meaning |
| --- | --- |
| ⭐ **Stars** | One per reference. Size ∝ `log(1 + citations)` from OpenAlex; news items are small and dim. |
| 🌌 **Galaxies** | The section of the survey that cites a reference most often (ties → earlier section). Section III is split into its sensing modalities. |
| ➡️ **cites** | A line from A that brightens towards B and ends in a small cone: OpenAlex lists B in A’s reference list. Only links inside this survey are drawn. |
| 🧩 **co-section** | A and B are cited in the same section(s). Kept if they share ≥ 2 sections, plus each reference’s 3 strongest links. |

**Galaxy colours** (colour-blind-safe Okabe–Ito palette):

![Intro & method](https://img.shields.io/badge/Intro%20%26%20method-I%20·%20II%20·%20IX-d9d9d9?labelColor=0a1024)
![Sensing](https://img.shields.io/badge/Sensing-III-56b4e9?labelColor=0a1024)
![Fusion](https://img.shields.io/badge/Fusion-IV-e69f00?labelColor=0a1024)
![Edge](https://img.shields.io/badge/Edge-V-009e73?labelColor=0a1024)
![Datasets](https://img.shields.io/badge/Datasets-VI-f0e442?labelColor=0a1024)
![Gaps](https://img.shields.io/badge/Gaps-VII-cc79a7?labelColor=0a1024)
![Operational](https://img.shields.io/badge/Operational-VIII-d55e00?labelColor=0a1024)

## 🕹️ How to use it

| Action | Mouse / touch | Keyboard |
| --- | --- | --- |
| Rotate | drag | — |
| Zoom | scroll / pinch, or **+ −** buttons | `+` / `-` on the map |
| Pan | right-drag | arrow keys on the map |
| Open a reference | click a star | search, then `Enter` or `↓` to pick a result |
| Close details | **×** | `Esc` |
| Back to the start | **Overview** / **Reset view** | — |

Search by title, author or `[n]`; filter by year, galaxy and modality; **Rotate** turns on a slow spin.
The page is fully self-contained: no CDN, no tracking, no cookies.

> [!NOTE]
> Citation counts are an OpenAlex snapshot (date shown in the map’s **About** panel) and change over time.
> The paper is a draft; reference numbers may change.

## 🛠️ For developers

<details>
<summary><b>Repository layout</b></summary>

| Path | Contents |
| --- | --- |
| `data/references.json` | The paper's reference list (input; never modified by the scripts) |
| `scripts/build_graph.py` | Data pipeline: OpenAlex lookup → `site/data/graph.json` |
| `data/cache/` | Cached OpenAlex responses (committed, so rebuilds are reproducible and offline) |
| `data/unresolved.csv` | References that could not be matched in OpenAlex |
| `site/` | Static site (no build step): `index.html`, `style.css`, `app.js`, `data/graph.json`, `vendor/three.min.js` |
| `scripts/vendor/` | How the vendored three.js bundle was made |
| `docs/` | README screenshots and demo (GIF and MP4) |
| `.github/workflows/pages.yml` | Deploys `site/` to GitHub Pages on every push to `main` |

</details>

<details>
<summary><b>Rebuilding the data</b></summary>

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

</details>

<details>
<summary><b>Rendering notes</b></summary>

WebGL via [three.js](https://threejs.org) (MIT), vendored in `site/vendor/` (see `scripts/vendor/`). All stars are drawn in one
draw call and picking is done in screen space, so the view stays steady when you hover or click. The twinkling background
stops when the system asks for reduced motion.

</details>

## 📑 How to cite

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

## 📄 License

Code: MIT (see [LICENSE](LICENSE)) · Bundled three.js: MIT (`site/vendor/LICENSE-three.txt`) · Reference metadata: [OpenAlex](https://openalex.org), CC0.
