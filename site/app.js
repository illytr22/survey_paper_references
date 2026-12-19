/* Reference star map — no build step, D3 v7 only. */
(function () {
  "use strict";

  // ---------------------------------------------------------------------
  // Static configuration
  // ---------------------------------------------------------------------
  // Okabe–Ito palette (colour-blind safe); the blue is lifted for a dark sky.
  const FAMILIES = [
    { key: "intro", label: "Intro & method", codes: "I · II · IX", color: "#d9d9d9" },
    { key: "III", label: "Single-modality sensing", codes: "III", color: "#56b4e9" },
    { key: "IV", label: "Multi-sensor fusion", codes: "IV", color: "#e69f00" },
    { key: "V", label: "Edge deployment", codes: "V", color: "#009e73" },
    { key: "VI", label: "Datasets & benchmarks", codes: "VI", color: "#f0e442" },
    { key: "VII", label: "Research gaps", codes: "VII", color: "#cc79a7" },
    { key: "VIII", label: "Operational (Russia–Ukraine)", codes: "VIII", color: "#d55e00" },
  ];
  const FAMILY_OF_GROUP = { I: "intro", II: "intro", IX: "intro" };
  const famOf = (n) => FAMILY_OF_GROUP[n.group] || n.group;
  const famByKey = Object.fromEntries(FAMILIES.map((f) => [f.key, f]));
  const colorOf = (n) => famByKey[famOf(n)].color;

  // Galaxy layout centres (world units). Section III splits into its modalities.
  const GALAXIES = {
    "I/II/IX": { x: 0, y: 0, label: "Intro & method", sub: "I · II · IX" },
    "III-A": { x: -945, y: -364, label: "Vision", sub: "III-A" },
    "III-B": { x: -629, y: -182, label: "Acoustic", sub: "III-B" },
    "III-C": { x: -629, y: 182, label: "RF", sub: "III-C" },
    "III-D": { x: -945, y: 364, label: "Radar & LiDAR", sub: "III-D" },
    "III-E": { x: -1261, y: 182, label: "ISAC", sub: "III-E" },
    "III-F": { x: -1261, y: -182, label: "Tracking", sub: "III-F" },
    "III": { x: -945, y: 0, label: "Sensing", sub: "III" },
    IV: { x: 580, y: -392, label: "Fusion", sub: "IV" },
    V: { x: 580, y: 405, label: "Edge", sub: "V" },
    VI: { x: 1107, y: 0, label: "Datasets", sub: "VI" },
    VII: { x: 27, y: -446, label: "Gaps", sub: "VII" },
    VIII: { x: 40, y: 446, label: "Operational", sub: "VIII" },
  };

  const MODALITIES = ["vision", "acoustic", "RF", "radar/LiDAR", "ISAC", "fusion", "edge", "dataset", "operational"];
  const UNTAGGED = "(no tag)";

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  // ---------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------
  const state = {
    edges: "cites",
    yearMin: 0,
    yearMax: 9999,
    families: new Set(FAMILIES.map((f) => f.key)),
    modalities: new Set([...MODALITIES, UNTAGGED]),
    query: "",
    selected: null,
  };

  let graph, nodes, byId, links, adj, svg, root, zoom, nodeSel, citeSel, cosSel, worldBounds;

  const $ = (id) => document.getElementById(id);
  const statusEl = $("status");

  function rOf(n) {
    if (n.type === "news") return 2.2;
    return 2.4 + 1.55 * n.size;
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }

  function fold(s) {
    return String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }

  // ---------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------
  function boot() {
    startSky();
    if (!window.d3) {
      statusEl.textContent = "Could not load D3 from cdn.jsdelivr.net.";
      return;
    }
    statusEl.textContent = "Loading…";
    fetch("data/graph.json")
      .then((r) => {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(init)
      .catch((err) => {
        statusEl.textContent = "Could not load data/graph.json (" + err.message + ").";
        console.error(err);
      });
  }

  function init(data) {
    graph = data;
    nodes = data.nodes.map((n) => Object.assign({}, n, {
      r: rOf(n),
      hay: fold([n.title, n.citation, (n.authors || []).join(" "), n.venue].join(" ")),
    }));
    byId = new Map(nodes.map((n) => [n.id, n]));
    links = {
      cites: data.links.cites.map((l) => ({ source: byId.get(l.source), target: byId.get(l.target) })),
      cosection: data.links.cosection.map((l) => ({ source: byId.get(l.source), target: byId.get(l.target), weight: l.weight, shared: l.shared })),
    };
    adj = new Map(nodes.map((n) => [n.id, { out: [], in: [], co: [] }]));
    links.cites.forEach((l) => { adj.get(l.source.id).out.push(l.target); adj.get(l.target.id).in.push(l.source); });
    links.cosection.forEach((l) => {
      adj.get(l.source.id).co.push({ node: l.target, weight: l.weight, shared: l.shared });
      adj.get(l.target.id).co.push({ node: l.source, weight: l.weight, shared: l.shared });
    });

    layout();
    buildControls();
    buildAbout();
    render();
    applyFilters();
    fitView(false);
    statusEl.textContent = "";
  }

  // ---------------------------------------------------------------------
  // Layout: deterministic, computed once (no animated simulation)
  // ---------------------------------------------------------------------
  function layout() {
    const rand = d3.randomLcg(42);
    nodes.forEach((n) => {
      const g = GALAXIES[n.galaxy] || GALAXIES["I/II/IX"];
      const a = rand() * Math.PI * 2, d = rand() * 60;
      n.x = g.x + Math.cos(a) * d;
      n.y = g.y + Math.sin(a) * d;
    });
    const sim = d3.forceSimulation(nodes)
      .randomSource(d3.randomLcg(7))
      .force("x", d3.forceX((n) => (GALAXIES[n.galaxy] || GALAXIES["I/II/IX"]).x).strength(0.07))
      .force("y", d3.forceY((n) => (GALAXIES[n.galaxy] || GALAXIES["I/II/IX"]).y).strength(0.07))
      .force("charge", d3.forceManyBody().strength(-30).distanceMax(180))
      .force("collide", d3.forceCollide((n) => n.r + 4).iterations(2))
      .stop();
    for (let i = 0; i < 400; i++) sim.tick();

    // Galaxy extents for halos and labels.
    const groups = d3.group(nodes, (n) => n.galaxy);
    graph.galaxies = [];
    for (const [key, members] of groups) {
      const cx = d3.mean(members, (n) => n.x), cy = d3.mean(members, (n) => n.y);
      const rad = Math.max(40, d3.max(members, (n) => Math.hypot(n.x - cx, n.y - cy) + n.r) + 18);
      const fam = famOf(members[0]);
      graph.galaxies.push(Object.assign({ key, cx, cy, rad, color: famByKey[fam].color, count: members.length }, GALAXIES[key]));
    }
    const pad = 80;
    worldBounds = {
      x0: d3.min(graph.galaxies, (g) => g.cx - g.rad) - pad,
      x1: d3.max(graph.galaxies, (g) => g.cx + g.rad) + pad,
      y0: d3.min(graph.galaxies, (g) => g.cy - g.rad) - pad,
      y1: d3.max(graph.galaxies, (g) => g.cy + g.rad) + pad,
    };
  }

  // ---------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------
  function render() {
    svg = d3.select("#graph");
    const defs = svg.append("defs");
    FAMILIES.forEach((f) => {
      const g = defs.append("radialGradient").attr("id", "glow-" + f.key);
      g.append("stop").attr("offset", "0%").attr("stop-color", f.color).attr("stop-opacity", 0.85);
      g.append("stop").attr("offset", "35%").attr("stop-color", f.color).attr("stop-opacity", 0.28);
      g.append("stop").attr("offset", "100%").attr("stop-color", f.color).attr("stop-opacity", 0);
      const h = defs.append("radialGradient").attr("id", "halo-" + f.key);
      h.append("stop").attr("offset", "0%").attr("stop-color", f.color).attr("stop-opacity", 0.13);
      h.append("stop").attr("offset", "60%").attr("stop-color", f.color).attr("stop-opacity", 0.05);
      h.append("stop").attr("offset", "100%").attr("stop-color", f.color).attr("stop-opacity", 0);
    });
    defs.append("marker").attr("id", "arrow").attr("viewBox", "0 -4 8 8").attr("refX", 8).attr("refY", 0)
      .attr("markerWidth", 5).attr("markerHeight", 5).attr("markerUnits", "userSpaceOnUse").attr("orient", "auto")
      .append("path").attr("d", "M0,-4L8,0L0,4").attr("fill", "#9fb3d9");

    root = svg.append("g").attr("class", "world");

    const famKeyOfGalaxy = (g) => FAMILIES.find((f) => f.color === g.color).key;
    const halos = root.append("g").attr("class", "halos");
    halos.selectAll("circle").data(graph.galaxies).join("circle")
      .attr("class", "galaxy-halo")
      .attr("cx", (g) => g.cx).attr("cy", (g) => g.cy).attr("r", (g) => g.rad * 1.25)
      .attr("fill", (g) => "url(#halo-" + famKeyOfGalaxy(g) + ")");

    const linkLayer = root.append("g").attr("class", "links");
    cosSel = linkLayer.append("g").selectAll("line").data(links.cosection).join("line")
      .attr("class", "link cosection")
      .attr("stroke-width", (l) => 0.4 + 0.45 * l.weight)
      .attr("x1", (l) => l.source.x).attr("y1", (l) => l.source.y)
      .attr("x2", (l) => l.target.x).attr("y2", (l) => l.target.y);
    citeSel = linkLayer.append("g").selectAll("path").data(links.cites).join("path")
      .attr("class", "link cites")
      .attr("marker-end", "url(#arrow)")
      .attr("d", citePath);

    const labels = root.append("g").attr("class", "galaxy-labels");
    const lab = labels.selectAll("text").data(graph.galaxies).join("text")
      .attr("class", "galaxy-label").attr("text-anchor", "middle")
      .attr("x", (g) => g.cx).attr("y", (g) => g.cy - g.rad - 8);
    lab.append("tspan").text((g) => g.label);
    lab.append("tspan").attr("class", "sub").attr("dx", 6).text((g) => g.sub + " · " + g.count);

    const nodeLayer = root.append("g").attr("class", "nodes");
    nodeSel = nodeLayer.selectAll("g").data(nodes, (n) => n.id).join("g")
      .attr("class", (n) => "node" + (n.type === "news" ? " news" : ""))
      .attr("transform", (n) => "translate(" + n.x + "," + n.y + ")")
      .attr("tabindex", 0)
      .attr("role", "button")
      .attr("aria-label", (n) => "[" + n.id + "] " + n.title + ", " + n.year +
        (n.cited_by_count != null ? ", " + n.cited_by_count + " citations" : ""));
    nodeSel.append("circle").attr("class", "glow").attr("r", (n) => n.r * (n.type === "news" ? 2 : 3.2))
      .attr("fill", (n) => "url(#glow-" + famOf(n) + ")");
    nodeSel.append("circle").attr("class", "core").attr("r", (n) => n.r).attr("fill", colorOf);
    nodeSel.append("circle").attr("r", (n) => Math.max(0.8, n.r * 0.38)).attr("fill", "#fff")
      .attr("fill-opacity", 0.85).attr("pointer-events", "none");

    nodeSel
      .on("mouseenter", (ev, n) => { hover(n); showTip(n, ev.clientX, ev.clientY); })
      .on("mousemove", (ev, n) => showTip(n, ev.clientX, ev.clientY))
      .on("mouseleave", () => { hover(null); hideTip(); })
      .on("focus", (ev, n) => {
        hover(n);
        const b = ev.currentTarget.getBoundingClientRect();
        showTip(n, b.right, b.top);
      })
      .on("blur", () => { hover(null); hideTip(); })
      .on("click", (ev, n) => { ev.stopPropagation(); select(n, false); })
      .on("keydown", (ev, n) => {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); select(n, true); }
      });

    zoom = d3.zoom().scaleExtent([0.15, 8])
      .on("zoom", (ev) => root.attr("transform", ev.transform));
    svg.call(zoom).on("dblclick.zoom", null);
    svg.on("click", () => { if (state.selected) closePanel(); });
    window.addEventListener("resize", debounce(() => { resizeSky(); }, 150));
  }

  function citePath(l) {
    const s = l.source, t = l.target;
    const dx = t.x - s.x, dy = t.y - s.y, d = Math.hypot(dx, dy) || 1;
    // gentle curve so that A→B and B→A do not overlap
    const bend = Math.min(40, d * 0.12);
    const cx = (s.x + t.x) / 2 - (dy / d) * bend, cy = (s.y + t.y) / 2 + (dx / d) * bend;
    const ex = t.x - cx, ey = t.y - cy, ed = Math.hypot(ex, ey) || 1;
    const k = (t.r + 1.5) / ed;
    return "M" + s.x + "," + s.y + "Q" + cx + "," + cy + " " + (t.x - ex * k) + "," + (t.y - ey * k);
  }

  // ---------------------------------------------------------------------
  // Interaction
  // ---------------------------------------------------------------------
  function neighbours(n) {
    const a = adj.get(n.id), set = new Set([n.id]);
    if (state.edges !== "cosection") { a.out.forEach((m) => set.add(m.id)); a.in.forEach((m) => set.add(m.id)); }
    if (state.edges !== "cites") a.co.forEach((c) => set.add(c.node.id));
    return set;
  }

  function hover(n) {
    const focusNode = n || state.selected;
    svg.classed("hovering", !!focusNode);
    if (!focusNode) {
      nodeSel.classed("hl", false);
      citeSel.classed("hl", false);
      cosSel.classed("hl", false);
      return;
    }
    const set = neighbours(focusNode);
    nodeSel.classed("hl", (m) => set.has(m.id));
    citeSel.classed("hl", (l) => l.source === focusNode || l.target === focusNode);
    cosSel.classed("hl", (l) => l.source === focusNode || l.target === focusNode);
  }

  const tip = $("tooltip");
  function showTip(n, x, y) {
    tip.innerHTML = "<strong>[" + n.id + "]</strong> " + esc(n.title) + ' <span class="yr">(' + esc(n.year) + ")</span>";
    tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let left = x + 14, top = y + 14;
    if (left + w > window.innerWidth - 8) left = x - w - 14;
    if (top + h > window.innerHeight - 8) top = y - h - 14;
    tip.style.left = Math.max(8, left) + "px";
    tip.style.top = Math.max(8, top) + "px";
  }
  function hideTip() { tip.hidden = true; }

  function select(n, fromKeyboard) {
    state.selected = n;
    nodeSel.classed("selected", (m) => m === n);
    hover(null);
    openPanel(n);
    ensureVisible(n);
    if (fromKeyboard) $("panel").focus();
  }

  function ensureVisible(n) {
    const t = d3.zoomTransform(svg.node());
    const [sx, sy] = t.apply([n.x, n.y]);
    const box = svg.node().getBoundingClientRect();
    const panelW = window.innerWidth > 760 ? 400 : 0;
    const ctlW = window.innerWidth > 760 ? 300 : 0;
    const inView = sx > ctlW + 30 && sx < box.width - panelW - 30 && sy > 30 && sy < box.height * (window.innerWidth > 760 ? 1 : 0.38) - 30;
    if (inView) return;
    const k = Math.max(t.k, 1.2);
    const targetX = ctlW + (box.width - panelW - ctlW) / 2;
    const targetY = window.innerWidth > 760 ? box.height / 2 : box.height * 0.2;
    const next = d3.zoomIdentity.translate(targetX - n.x * k, targetY - n.y * k).scale(k);
    (reduceMotion.matches ? svg : svg.transition().duration(500)).call(zoom.transform, next);
  }

  function fitView(animate) {
    const box = svg.node().getBoundingClientRect();
    const wide = window.innerWidth > 760;
    const left = wide ? 300 : 0;
    const right = wide && state.selected ? 400 : 0;
    const w = Math.max(100, box.width - left - right), h = box.height;
    const bw = worldBounds.x1 - worldBounds.x0, bh = worldBounds.y1 - worldBounds.y0;
    const k = Math.min(w / bw, h / bh);
    const t = d3.zoomIdentity
      .translate(left + w / 2 - k * (worldBounds.x0 + bw / 2), h / 2 - k * (worldBounds.y0 + bh / 2))
      .scale(k);
    (animate && !reduceMotion.matches ? svg.transition().duration(600) : svg).call(zoom.transform, t);
  }

  // ---------------------------------------------------------------------
  // Details panel
  // ---------------------------------------------------------------------
  const panel = $("panel");
  function openPanel(n) {
    const sec = graph.sections;
    const rows = [
      ["Year", esc(n.year)],
      ["Venue", n.venue ? esc(n.venue) : '<span class="muted">' + (n.type === "news" ? "news article" : "—") + "</span>"],
      ["Citations", n.cited_by_count != null ? esc(n.cited_by_count.toLocaleString("en")) + ' <span class="muted">(OpenAlex)</span>' : '<span class="muted">not in OpenAlex</span>'],
      ["Galaxy", '<span class="chip" style="border-color:' + colorOf(n) + '">' + esc((GALAXIES[n.galaxy] || {}).label || n.galaxy) + "</span>"],
    ];
    if (n.modalities.length) rows.push(["Modality", n.modalities.map((m) => '<span class="chip">' + esc(m) + "</span>").join("")]);

    const ext = [];
    if (n.doi) ext.push('<a href="https://doi.org/' + encodeURI(n.doi) + '" target="_blank" rel="noopener noreferrer">DOI</a>');
    if (n.arxiv) ext.push('<a href="https://arxiv.org/abs/' + encodeURIComponent(n.arxiv) + '" target="_blank" rel="noopener noreferrer">arXiv</a>');
    if (n.oa_url) ext.push('<a href="' + esc(n.oa_url) + '" target="_blank" rel="noopener noreferrer">Open access</a>');
    if (n.url) ext.push('<a href="' + esc(n.url) + '" target="_blank" rel="noopener noreferrer">Web</a>');
    if (n.openalex) ext.push('<a href="https://openalex.org/' + encodeURIComponent(n.openalex) + '" target="_blank" rel="noopener noreferrer">OpenAlex</a>');

    const a = adj.get(n.id);
    const byNum = (x, y) => x.id - y.id;
    const list = (arr, extra) => arr.length
      ? '<ul class="nbrs">' + arr.map((m, i) => {
        const node = m.node || m;
        return '<li><button type="button" data-id="' + node.id + '"><span class="dot" style="background:' + colorOf(node) + '"></span>' +
          '<span class="k">[' + node.id + "]</span><span>" + esc(node.title) + (extra ? extra(m) : "") + "</span></button></li>";
      }).join("") + "</ul>"
      : '<p class="muted">none</p>';

    panel.querySelector("#panel-body").innerHTML =
      '<div class="num">REFERENCE [' + n.id + "]" + (n.type === "news" ? " · NEWS" : "") + "</div>" +
      "<h2>" + esc(n.title) + "</h2>" +
      "<dl>" + rows.map((r) => "<dt>" + r[0] + "</dt><dd>" + r[1] + "</dd>").join("") + "</dl>" +
      (ext.length ? '<div class="links">' + ext.join("") + "</div>" : "") +
      "<h3>Cited in sections</h3><ul>" + n.sections.map((c) => "<li><strong>" + esc(c) + "</strong> " + esc(sec[c] || "") + "</li>").join("") + "</ul>" +
      "<h3>Cites (" + a.out.length + ")</h3>" + list(a.out.slice().sort(byNum)) +
      "<h3>Cited by (" + a.in.length + ")</h3>" + list(a.in.slice().sort(byNum)) +
      "<h3>Co-section (" + a.co.length + ")</h3>" +
      list(a.co.slice().sort((x, y) => y.weight - x.weight || x.node.id - y.node.id),
        (c) => ' <span class="muted">· ' + esc(c.shared.join(", ")) + "</span>") +
      '<h3>Full reference</h3><p class="cite">' + esc(n.citation) + "</p>";
    panel.hidden = false;
    panel.scrollTop = 0;
  }

  function closePanel() {
    const prev = state.selected;
    state.selected = null;
    panel.hidden = true;
    nodeSel.classed("selected", false);
    hover(null);
    if (prev) {
      const el = nodeSel.filter((m) => m === prev).node();
      if (el && document.activeElement && panel.contains(document.activeElement)) el.focus({ preventScroll: true });
    }
  }

  panel.addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-id]");
    if (b) select(byId.get(+b.dataset.id), ev.detail === 0);
  });
  $("panel-close").addEventListener("click", closePanel);

  // ---------------------------------------------------------------------
  // Controls
  // ---------------------------------------------------------------------
  function buildControls() {
    // year range
    const years = nodes.map((n) => n.year).filter((y) => y != null);
    const yMin = d3.min(years), yMax = d3.max(years);
    const lo = $("year-min"), hi = $("year-max");
    [lo, hi].forEach((el) => { el.min = yMin; el.max = yMax; el.step = 1; });
    lo.value = yMin; hi.value = yMax;
    state.yearMin = yMin; state.yearMax = yMax;
    const yearOut = $("year-out");
    const syncYear = (ev) => {
      let a = +lo.value, b = +hi.value;
      if (a > b) { if (ev && ev.target === lo) hi.value = b = a; else lo.value = a = b; }
      state.yearMin = a; state.yearMax = b;
      yearOut.textContent = a + "–" + b;
      lo.setAttribute("aria-valuetext", "from " + a);
      hi.setAttribute("aria-valuetext", "to " + b);
      applyFilters();
    };
    lo.addEventListener("input", syncYear);
    hi.addEventListener("input", syncYear);
    yearOut.textContent = yMin + "–" + yMax;

    // group filters + legend
    const famCount = d3.rollup(nodes, (v) => v.length, famOf);
    const gf = $("group-filters"), lg = $("legend-groups");
    FAMILIES.forEach((f) => {
      gf.insertAdjacentHTML("beforeend",
        '<label title="' + esc(f.label) + " (" + esc(f.codes) + ')"><input type="checkbox" data-fam="' + f.key + '" checked>' +
        '<span class="sw" style="background:' + f.color + ";color:" + f.color + '"></span>' + esc(f.codes) +
        '<span class="n">' + (famCount.get(f.key) || 0) + "</span></label>");
      lg.insertAdjacentHTML("beforeend",
        '<li><span class="sw" style="background:' + f.color + ";box-shadow:0 0 8px " + f.color + '"></span>' +
        esc(f.label) + ' <span class="muted">' + esc(f.codes) + "</span></li>");
    });
    gf.addEventListener("change", (ev) => {
      const k = ev.target.dataset.fam;
      if (ev.target.checked) state.families.add(k); else state.families.delete(k);
      applyFilters();
    });

    // modality filters
    const mf = $("modality-filters");
    const modCount = new Map();
    nodes.forEach((n) => (n.modalities.length ? n.modalities : [UNTAGGED]).forEach((m) => modCount.set(m, (modCount.get(m) || 0) + 1)));
    [...MODALITIES, UNTAGGED].forEach((m) => {
      mf.insertAdjacentHTML("beforeend",
        '<label><input type="checkbox" data-mod="' + esc(m) + '" checked>' + esc(m) +
        '<span class="n">' + (modCount.get(m) || 0) + "</span></label>");
    });
    mf.addEventListener("change", (ev) => {
      const k = ev.target.dataset.mod;
      if (ev.target.checked) state.modalities.add(k); else state.modalities.delete(k);
      applyFilters();
    });

    // edges
    document.querySelectorAll('input[name="edges"]').forEach((el) =>
      el.addEventListener("change", () => { state.edges = el.value; applyFilters(); hover(null); }));

    // search
    const search = $("search");
    search.addEventListener("input", () => { state.query = search.value; applySearch(); });
    search.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        const first = nodes.find((n) => n.match && !n.off);
        if (first) select(first, false);
      } else if (ev.key === "Escape") {
        search.value = ""; state.query = ""; applySearch();
      }
    });

    $("reset").addEventListener("click", resetAll);

    // mobile drawer
    const tc = $("toggle-controls"), ctl = $("controls");
    tc.addEventListener("click", () => {
      const open = !ctl.classList.contains("open");
      ctl.classList.toggle("open", open);
      tc.setAttribute("aria-expanded", String(open));
    });

    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && !$("about").open) {
        if (state.selected) closePanel();
        else if (ctl.classList.contains("open")) { ctl.classList.remove("open"); tc.setAttribute("aria-expanded", "false"); tc.focus(); }
      }
    });
  }

  function buildAbout() {
    const dlg = $("about");
    $("about-date").textContent = graph.meta.run_date;
    $("about-n").textContent = graph.meta.counts.references;
    $("about-unresolved").textContent = graph.meta.counts.unresolved;
    $("open-about").addEventListener("click", () => dlg.showModal());
    dlg.addEventListener("click", (ev) => { if (ev.target === dlg) dlg.close(); });
  }

  function applyFilters() {
    nodes.forEach((n) => {
      const famOk = state.families.has(famOf(n));
      const yearOk = n.year == null || (n.year >= state.yearMin && n.year <= state.yearMax);
      const tags = n.modalities.length ? n.modalities : [UNTAGGED];
      const modOk = tags.some((t) => state.modalities.has(t));
      n.off = !(famOk && yearOk && modOk);
    });
    nodeSel.classed("off", (n) => n.off);
    const showCites = state.edges !== "cosection", showCo = state.edges !== "cites";
    citeSel.classed("off", (l) => !showCites || l.source.off || l.target.off);
    cosSel.classed("off", (l) => !showCo || l.source.off || l.target.off);
    if (state.selected && state.selected.off) closePanel();
    applySearch();
  }

  function applySearch() {
    const q = fold(state.query).trim();
    const out = $("search-count");
    if (!q) {
      nodes.forEach((n) => { n.match = false; });
      svg.classed("searching", false);
      nodeSel.classed("match", false);
      out.textContent = "";
      return;
    }
    const num = q.match(/^\[?\s*(\d{1,3})\s*\]?$/);
    const terms = q.split(/\s+/);
    nodes.forEach((n) => {
      n.match = num ? n.id === +num[1] : terms.every((t) => n.hay.includes(t));
    });
    const visible = nodes.filter((n) => n.match && !n.off).length;
    const hidden = nodes.filter((n) => n.match && n.off).length;
    svg.classed("searching", true);
    nodeSel.classed("match", (n) => n.match);
    out.textContent = visible + " match" + (visible === 1 ? "" : "es") +
      (hidden ? " (+" + hidden + " hidden by filters)" : "") + (visible ? " · Enter to open" : "");
  }

  function resetAll() {
    state.edges = "cites";
    document.querySelector('input[name="edges"][value="cites"]').checked = true;
    state.families = new Set(FAMILIES.map((f) => f.key));
    state.modalities = new Set([...MODALITIES, UNTAGGED]);
    document.querySelectorAll("#group-filters input, #modality-filters input").forEach((el) => { el.checked = true; });
    const lo = $("year-min"), hi = $("year-max");
    lo.value = lo.min; hi.value = hi.max;
    state.yearMin = +lo.min; state.yearMax = +hi.max;
    $("year-out").textContent = lo.min + "–" + hi.max;
    $("search").value = ""; state.query = "";
    closePanel();
    applyFilters();
    fitView(true);
  }

  // ---------------------------------------------------------------------
  // Twinkling background sky (canvas). Static when reduced motion is set.
  // ---------------------------------------------------------------------
  let skyStars = [], skyCtx, skyRaf = null, skyLast = 0;
  function resizeSky() {
    const c = $("sky"), dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = c.clientWidth, h = c.clientHeight;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    skyCtx = c.getContext("2d");
    skyCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const rand = (window.d3 && window.d3.randomLcg) ? window.d3.randomLcg(1234) : Math.random;
    const count = Math.round((w * h) / 2600);
    skyStars = Array.from({ length: count }, () => ({
      x: rand() * w, y: rand() * h,
      r: rand() < 0.08 ? 1.1 + rand() * 0.6 : 0.35 + rand() * 0.6,
      a: 0.15 + rand() * 0.45,
      amp: 0.1 + rand() * 0.3,
      sp: 0.4 + rand() * 1.6,
      ph: rand() * Math.PI * 2,
    }));
    drawSky(performance.now());
  }
  function drawSky(t) {
    const c = $("sky");
    skyCtx.clearRect(0, 0, c.width, c.height);
    const still = reduceMotion.matches;
    for (const s of skyStars) {
      const a = still ? s.a : Math.max(0.03, s.a + s.amp * Math.sin(t / 1000 * s.sp + s.ph));
      skyCtx.globalAlpha = a;
      skyCtx.fillStyle = "#dfe8ff";
      skyCtx.beginPath();
      skyCtx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      skyCtx.fill();
    }
    skyCtx.globalAlpha = 1;
  }
  function loopSky(t) {
    if (t - skyLast > 60) { drawSky(t); skyLast = t; }
    skyRaf = requestAnimationFrame(loopSky);
  }
  function updateSkyMotion() {
    if (skyRaf) { cancelAnimationFrame(skyRaf); skyRaf = null; }
    if (!reduceMotion.matches && !document.hidden) skyRaf = requestAnimationFrame(loopSky);
    else drawSky(performance.now());
  }
  function startSky() {
    resizeSky();
    updateSkyMotion();
    reduceMotion.addEventListener("change", updateSkyMotion);
    document.addEventListener("visibilitychange", updateSkyMotion);
  }

  function debounce(fn, ms) {
    let t;
    return function () { clearTimeout(t); t = setTimeout(fn, ms); };
  }

  boot();
})();
