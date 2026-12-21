<div align="center">

# 🌌 Reference Star Map

An interactive 3D map of the 273 references of<br>
*Multi-Sensor Counter-UAV Detection Toward Edge Deployment: A Survey* (draft)

**[Open the map →](https://illytr22.github.io/survey_paper_references/)**

<img src="docs/demo.gif" width="85%" alt="Demo of the 3D reference star map">

<sub>[Demo video (MP4)](docs/demo.mp4) · [Screenshot](docs/screenshot.png)</sub>

</div>

## What you see

- **Stars** are references; bigger = more citations (OpenAlex).
- **Galaxies** group references by the section of the survey that cites them most.
- **Edges**: *cites* (A lists B in its references) or *co-section* (cited in the same sections).
- Drag to rotate, scroll to zoom, click a star for details. Search, filters and an About panel are in the sidebar.

Citation counts are an OpenAlex snapshot and change over time.

## Rebuild the data

```bash
pip install requests
python scripts/build_graph.py
```

Uses the committed cache in `data/cache/`, so no network calls are needed. Pushing to `main` redeploys the site.

## Cite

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

Code: [MIT](LICENSE). Bundled three.js: MIT. Reference metadata: [OpenAlex](https://openalex.org), CC0.
