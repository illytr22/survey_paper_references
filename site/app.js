/* Reference star map (3D). No build step: three.js is vendored in vendor/three.min.js. */
import * as THREE from "./vendor/three.min.js";

const { OrbitControls } = THREE;

// ---------------------------------------------------------------------------
// Static configuration
// ---------------------------------------------------------------------------
// Okabe–Ito palette (colour-blind safe).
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

// Galaxy centres in 3D world units. Section III's six modalities sit on a ring.
const GALAXIES = {
  "I/II/IX": { p: [0, 0, 0], label: "Intro & method", sub: "I · II · IX" },
  "III-A": { p: [-640, 310, 90], label: "Vision", sub: "III-A" },
  "III-B": { p: [-380, 160, -120], label: "Acoustic", sub: "III-B" },
  "III-C": { p: [-380, -160, 120], label: "RF", sub: "III-C" },
  "III-D": { p: [-640, -310, -90], label: "Radar & LiDAR", sub: "III-D" },
  "III-E": { p: [-900, -160, 120], label: "ISAC", sub: "III-E" },
  "III-F": { p: [-900, 160, -120], label: "Tracking", sub: "III-F" },
  III: { p: [-640, 0, 0], label: "Sensing", sub: "III" },
  IV: { p: [470, 330, -160], label: "Fusion", sub: "IV" },
  V: { p: [470, -330, 160], label: "Edge", sub: "V" },
  VI: { p: [880, 0, -60], label: "Datasets", sub: "VI" },
  VII: { p: [40, 420, 200], label: "Gaps", sub: "VII" },
  VIII: { p: [40, -420, -200], label: "Operational", sub: "VIII" },
};

const MODALITIES = ["vision", "acoustic", "RF", "radar/LiDAR", "ISAC", "fusion", "edge", "dataset", "operational"];
const UNTAGGED = "(no tag)";
const DIM = 0.12;

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const $ = (id) => document.getElementById(id);
const statusEl = $("status");

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const state = {
  edges: "cites",
  yearMin: 0,
  yearMax: 9999,
  families: new Set(FAMILIES.map((f) => f.key)),
  modalities: new Set([...MODALITIES, UNTAGGED]),
  query: "",
  selected: null,
  hovered: null,
};

let graph, nodes, byId, links, adj, galaxies;
let renderer, scene, camera, controls, canvas;
let starPoints, starGeom, citeLines, citeCones, coLines, hlLines, halos = [], skyPoints;
let home = null, flight = null, needsPick = false, lastPointer = null;
const tmpV = new THREE.Vector3();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
function fold(s) {
  return String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function radiusOf(n) {
  return n.type === "news" ? 5 : 6 + 3.1 * n.size;
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
async function boot() {
  canvas = $("scene");
  if (!webglAvailable()) {
    statusEl.textContent = "This map needs WebGL, which is not available in this browser. The data is in data/graph.json.";
    return;
  }
  statusEl.textContent = "Loading…";
  try {
    const r = await fetch("data/graph.json");
    if (!r.ok) throw new Error("HTTP " + r.status);
    init(await r.json());
    statusEl.textContent = "";
  } catch (err) {
    statusEl.textContent = "Could not start the map (" + err.message + ").";
    console.error(err);
  }
}

function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
  } catch (e) {
    return false;
  }
}

function init(data) {
  graph = data;
  nodes = data.nodes.map((n, i) => Object.assign({}, n, {
    idx: i,
    r: radiusOf(n),
    hay: fold([n.title, n.citation, (n.authors || []).join(" "), n.venue].join(" ")),
    off: false,
    match: false,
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
  setupScene();
  buildStars();
  buildHalos();
  buildLabels();
  buildControls();
  buildAbout();
  applyFilters();
  goHome(false);
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------------------
// Layout: deterministic 3D relaxation, computed once at start-up
// ---------------------------------------------------------------------------
function layout() {
  const rand = mulberry32(42);
  const centre = (n) => (GALAXIES[n.galaxy] || GALAXIES["I/II/IX"]).p;
  nodes.forEach((n) => {
    const c = centre(n);
    // random point in a sphere
    let x, y, z;
    do { x = rand() * 2 - 1; y = rand() * 2 - 1; z = rand() * 2 - 1; } while (x * x + y * y + z * z > 1);
    n.x = c[0] + x * 70; n.y = c[1] + y * 70; n.z = c[2] + z * 70;
    n.vx = n.vy = n.vz = 0;
  });
  const N = nodes.length;
  for (let it = 0; it < 260; it++) {
    const alpha = 1 - it / 260;
    for (let i = 0; i < N; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < N; j++) {
        const b = nodes[j];
        let dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
        let d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > 160 * 160) continue;
        if (d2 < 1e-4) { dx = rand() - 0.5; dy = rand() - 0.5; dz = rand() - 0.5; d2 = 0.1; }
        const d = Math.sqrt(d2);
        let f = (a.galaxy === b.galaxy ? 900 : 1600) / d2; // repulsion
        const minD = a.r + b.r + 10;
        if (d < minD) f += (minD - d) * 0.5; // collision
        f *= alpha;
        const fx = (dx / d) * f, fy = (dy / d) * f, fz = (dz / d) * f;
        a.vx += fx; a.vy += fy; a.vz += fz;
        b.vx -= fx; b.vy -= fy; b.vz -= fz;
      }
    }
    for (const n of nodes) {
      const c = centre(n);
      n.vx += (c[0] - n.x) * 0.02 * alpha; n.vy += (c[1] - n.y) * 0.02 * alpha; n.vz += (c[2] - n.z) * 0.02 * alpha;
      n.vx *= 0.6; n.vy *= 0.6; n.vz *= 0.6;
      n.x += n.vx; n.y += n.vy; n.z += n.vz;
    }
  }

  // Galaxy extents (halos, labels, framing).
  const groups = new Map();
  nodes.forEach((n) => { if (!groups.has(n.galaxy)) groups.set(n.galaxy, []); groups.get(n.galaxy).push(n); });
  galaxies = [];
  for (const [key, members] of groups) {
    const cx = avg(members, "x"), cy = avg(members, "y"), cz = avg(members, "z");
    let rad = 30;
    members.forEach((n) => { rad = Math.max(rad, Math.hypot(n.x - cx, n.y - cy, n.z - cz) + n.r); });
    galaxies.push(Object.assign({ key, cx, cy, cz, rad, fam: famOf(members[0]), members }, GALAXIES[key]));
  }
}
function avg(arr, k) { return arr.reduce((s, n) => s + n[k], 0) / arr.length; }

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------
function setupScene() {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x04060f, 1);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, 1, 5, 20000);

  controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.09;
  controls.rotateSpeed = 0.6;
  controls.zoomSpeed = 0.9;
  controls.minDistance = 60;
  controls.maxDistance = 6000;
  controls.autoRotateSpeed = 0.35;
  controls.listenToKeyEvents(canvas);
  controls.keyPanSpeed = 25;
  controls.addEventListener("start", () => { flight = null; hideTip(); canvas.classList.add("dragging"); });
  controls.addEventListener("end", () => canvas.classList.remove("dragging"));

  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    statusEl.textContent = "The graphics context was lost. Restoring…";
  });
  canvas.addEventListener("webglcontextrestored", () => { statusEl.textContent = ""; });

  buildSky();
}

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const px = h * renderer.getPixelRatio() / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  if (starPoints) {
    starPoints.material.uniforms.uScale.value = px;
    starPoints.material.uniforms.uMin.value = (w < 760 ? 11 : 22) * renderer.getPixelRatio();
  }
  if (skyPoints) skyPoints.material.uniforms.uPixelRatio.value = renderer.getPixelRatio();
}

// Background: twinkling stars on a distant sphere (frozen under reduced motion).
function buildSky() {
  const rand = mulberry32(1234);
  const count = 2600;
  const pos = new Float32Array(count * 3), size = new Float32Array(count), phase = new Float32Array(count), base = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const u = rand() * 2 - 1, t = rand() * Math.PI * 2, s = Math.sqrt(1 - u * u), R = 7000 + rand() * 3000;
    pos.set([Math.cos(t) * s * R, u * R, Math.sin(t) * s * R], i * 3);
    size[i] = rand() < 0.07 ? 2.2 + rand() * 1.3 : 0.8 + rand() * 1.1;
    phase[i] = rand() * Math.PI * 2;
    base[i] = 0.2 + rand() * 0.5;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  g.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));
  g.setAttribute("aBase", new THREE.BufferAttribute(base, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPixelRatio: { value: renderer.getPixelRatio() } },
    vertexShader: `
      attribute float aSize; attribute float aPhase; attribute float aBase;
      uniform float uTime; uniform float uPixelRatio;
      varying float vA;
      void main() {
        vA = clamp(aBase + 0.28 * sin(uTime * (0.6 + fract(aPhase) * 1.4) + aPhase), 0.04, 1.0);
        gl_PointSize = aSize * uPixelRatio;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        gl_FragColor = vec4(0.88, 0.91, 1.0, vA * (1.0 - d * d));
      }`,
    transparent: true, depthWrite: false,
  });
  skyPoints = new THREE.Points(g, m);
  skyPoints.frustumCulled = false;
  scene.add(skyPoints);
}

// Reference stars: one Points draw call with a glow shader.
function buildStars() {
  const N = nodes.length;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N);
  const alpha = new Float32Array(N), ring = new Float32Array(N);
  const c = new THREE.Color();
  nodes.forEach((n, i) => {
    pos.set([n.x, n.y, n.z], i * 3);
    c.set(colorOf(n));
    col.set([c.r, c.g, c.b], i * 3);
    size[i] = n.r;
  });
  starGeom = new THREE.BufferGeometry();
  starGeom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  starGeom.setAttribute("color", new THREE.BufferAttribute(col, 3));
  starGeom.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  starGeom.setAttribute("aAlpha", new THREE.BufferAttribute(alpha, 1));
  starGeom.setAttribute("aRing", new THREE.BufferAttribute(ring, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 500 }, uMin: { value: 22 } },
    vertexShader: `
      attribute float aSize; attribute float aAlpha; attribute float aRing;
      uniform float uScale; uniform float uMin;
      varying vec3 vColor; varying float vAlpha; varying float vRing;
      void main() {
        vColor = color; vAlpha = aAlpha; vRing = aRing;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        // sprite covers the glow (4x the core radius); never vanish when far away
        gl_PointSize = max(aSize * 4.0 * uScale / -mv.z, aAlpha > 0.0 ? uMin : 0.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec3 vColor; varying float vAlpha; varying float vRing;
      void main() {
        if (vAlpha <= 0.0) discard;
        float d = length(gl_PointCoord - 0.5) * 2.0;   // 0 centre .. 1 edge
        if (d > 1.0) discard;
        float core = 1.0 - smoothstep(0.17, 0.25, d);
        float glow = exp(-d * d * 9.0) * 0.75;
        float hot = 1.0 - smoothstep(0.0, 0.11, d);
        vec3 col = mix(vColor, vec3(1.0), hot * 0.85);
        float a = max(core, glow);
        if (vRing > 0.0) {
          float r = 1.0 - smoothstep(0.02, 0.05, abs(d - 0.34));
          col = mix(col, vRing > 1.5 ? vec3(1.0, 0.82, 0.4) : vec3(1.0), r);
          a = max(a, r);
        }
        gl_FragColor = vec4(col, a * vAlpha);
      }`,
    vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  starPoints = new THREE.Points(starGeom, m);
  starPoints.frustumCulled = false;
  starPoints.renderOrder = 3;
  scene.add(starPoints);
  resize();

  // Edge objects; their geometry is (re)built by rebuildEdges().
  // Normal (not additive) blending: hundreds of overlapping lines must not burn out to white.
  citeLines = new THREE.LineSegments(new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 1, depthWrite: false }));
  coLines = new THREE.LineSegments(new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 1, depthWrite: false }));
  const cone = new THREE.ConeGeometry(1.6, 6, 8);
  cone.translate(0, -3, 0); // tip at the origin
  citeCones = new THREE.InstancedMesh(cone, new THREE.MeshBasicMaterial({ color: 0x8fa6d6, transparent: true, opacity: 0.35, depthWrite: false }), links.cites.length);
  citeCones.frustumCulled = false;
  hlLines = new THREE.LineSegments(new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending }));
  [coLines, citeLines, citeCones, hlLines].forEach((o, i) => { o.renderOrder = i; o.frustumCulled = false; scene.add(o); });
}

function haloTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(255,255,255,0.55)");
  grd.addColorStop(0.45, "rgba(255,255,255,0.18)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildHalos() {
  const tex = haloTexture();
  galaxies.forEach((g) => {
    const m = new THREE.SpriteMaterial({ map: tex, color: famByKey[g.fam].color, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending });
    const s = new THREE.Sprite(m);
    s.position.set(g.cx, g.cy, g.cz);
    s.scale.setScalar(g.rad * 3);
    s.renderOrder = -1;
    scene.add(s);
    halos.push(s);
  });
}

// ---------------------------------------------------------------------------
// Edges
// ---------------------------------------------------------------------------
function rebuildEdges() {
  const showCites = state.edges !== "cosection", showCo = state.edges !== "cites";
  const vis = (l) => !l.source.off && !l.target.off;

  // cites: gradient from dim (source) to bright (target) + cone at target
  const cl = showCites ? links.cites.filter(vis) : [];
  const cp = new Float32Array(cl.length * 6), cc = new Float32Array(cl.length * 8);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  cl.forEach((l, i) => {
    const s = l.source, t = l.target;
    dir.set(t.x - s.x, t.y - s.y, t.z - s.z);
    const len = dir.length() || 1;
    dir.divideScalar(len);
    const ex = t.x - dir.x * (t.r + 1), ey = t.y - dir.y * (t.r + 1), ez = t.z - dir.z * (t.r + 1);
    cp.set([s.x, s.y, s.z, ex, ey, ez], i * 6);
    cc.set([0.55, 0.65, 0.9, 0.03, 0.62, 0.74, 1.0, 0.3], i * 8);
    q.setFromUnitVectors(up, dir);
    m4.compose(new THREE.Vector3(ex, ey, ez), q, one);
    citeCones.setMatrixAt(i, m4);
  });
  setLineGeom(citeLines, cp, cc);
  citeCones.count = cl.length;
  citeCones.instanceMatrix.needsUpdate = true;

  const ol = showCo ? links.cosection.filter(vis) : [];
  const op = new Float32Array(ol.length * 6), oc = new Float32Array(ol.length * 8);
  ol.forEach((l, i) => {
    const k = Math.min(0.5, 0.08 + 0.07 * l.weight);
    op.set([l.source.x, l.source.y, l.source.z, l.target.x, l.target.y, l.target.z], i * 6);
    oc.set([0.79, 0.72, 1.0, k, 0.79, 0.72, 1.0, k], i * 8);
  });
  setLineGeom(coLines, op, oc);
}

function setLineGeom(obj, pos, col) {
  obj.geometry.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, col.length === (pos.length / 3) * 4 ? 4 : 3));
  obj.geometry = g;
}

// ---------------------------------------------------------------------------
// Visual state (dimming, highlight). Only runs when something changes.
// ---------------------------------------------------------------------------
function focusNode() {
  return state.hovered || state.selected;
}

function neighbours(n) {
  const a = adj.get(n.id), set = new Set([n.id]);
  if (state.edges !== "cosection") { a.out.forEach((m) => set.add(m.id)); a.in.forEach((m) => set.add(m.id)); }
  if (state.edges !== "cites") a.co.forEach((c) => set.add(c.node.id));
  return set;
}

function refreshVisuals() {
  const f = focusNode();
  const nb = f ? neighbours(f) : null;
  const searching = !!fold(state.query).trim();
  const alpha = starGeom.getAttribute("aAlpha"), ringA = starGeom.getAttribute("aRing");
  nodes.forEach((n, i) => {
    let a = n.off ? 0 : n.type === "news" ? 0.5 : 1;
    if (a > 0 && nb && !nb.has(n.id)) a *= DIM;
    else if (a > 0 && !nb && searching && !n.match) a *= DIM;
    alpha.array[i] = a;
    ringA.array[i] = n === state.selected ? 2 : (n === state.hovered || (searching && n.match && !n.off)) ? 1 : 0;
  });
  alpha.needsUpdate = true;
  ringA.needsUpdate = true;

  const dimEdges = !!f || searching;
  citeLines.material.opacity = dimEdges ? 0.3 : 1;
  coLines.material.opacity = dimEdges ? 0.3 : 1;
  citeCones.material.opacity = dimEdges ? 0.08 : 0.35;

  // highlighted edges of the focused node
  const hp = [], hc = [];
  if (f && !f.off) {
    if (state.edges !== "cosection") {
      links.cites.forEach((l) => {
        if ((l.source === f || l.target === f) && !l.source.off && !l.target.off) {
          hp.push(l.source.x, l.source.y, l.source.z, l.target.x, l.target.y, l.target.z);
          // outgoing (f cites) in warm white, incoming (cited by) in blue
          if (l.source === f) hc.push(1, 0.85, 0.55, 1, 0.85, 0.55); else hc.push(0.45, 0.7, 1, 0.45, 0.7, 1);
        }
      });
    }
    if (state.edges !== "cites") {
      links.cosection.forEach((l) => {
        if ((l.source === f || l.target === f) && !l.source.off && !l.target.off) {
          hp.push(l.source.x, l.source.y, l.source.z, l.target.x, l.target.y, l.target.z);
          hc.push(0.8, 0.7, 1, 0.8, 0.7, 1);
        }
      });
    }
  }
  setLineGeom(hlLines, new Float32Array(hp), new Float32Array(hc));
  galaxyLabels.forEach((el, i) => el.classList.toggle("off", galaxies[i].members.every((n) => n.off)));
}

// ---------------------------------------------------------------------------
// Galaxy labels (HTML overlay)
// ---------------------------------------------------------------------------
let galaxyLabels = [];
function buildLabels() {
  const box = $("labels");
  galaxyLabels = galaxies.map((g) => {
    const el = document.createElement("div");
    el.className = "gal-label";
    el.innerHTML = esc(g.label) + '<span class="sub">' + esc(g.sub) + " · " + g.members.length + "</span>";
    box.appendChild(el);
    return el;
  });
}
function placeLabels() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  galaxies.forEach((g, i) => {
    const el = galaxyLabels[i];
    tmpV.set(g.cx, g.cy + g.rad + 10, g.cz).project(camera);
    const vis = tmpV.z < 1 && tmpV.z > -1;
    el.style.visibility = vis ? "visible" : "hidden";
    if (vis) {
      const x = (tmpV.x * 0.5 + 0.5) * w, y = (-tmpV.y * 0.5 + 0.5) * h;
      el.style.transform = "translate(" + Math.round(x) + "px," + Math.round(y) + "px) translate(-50%,-100%)";
    }
  });
}

// ---------------------------------------------------------------------------
// Picking (screen space; stable and independent of sprite size)
// ---------------------------------------------------------------------------
function pick(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const x = clientX - rect.left, y = clientY - rect.top;
  const w = rect.width, h = rect.height;
  const scale = h / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  let best = null, bestScore = Infinity;
  for (const n of nodes) {
    if (n.off) continue;
    tmpV.set(n.x, n.y, n.z);
    const depth = tmpV.clone().applyMatrix4(camera.matrixWorldInverse).z; // negative in front
    if (depth > -1) continue;
    tmpV.project(camera);
    const sx = (tmpV.x * 0.5 + 0.5) * w, sy = (-tmpV.y * 0.5 + 0.5) * h;
    const rpx = Math.max(7, (n.r * 1.3 * scale) / -depth);
    const d = Math.hypot(sx - x, sy - y);
    if (d <= rpx) {
      const score = d / rpx - 0.0001 * (1 / -depth); // prefer centre, then nearer star
      if (score < bestScore) { bestScore = score; best = n; }
    }
  }
  return best;
}

function setHovered(n, clientX, clientY) {
  if (n !== state.hovered) {
    state.hovered = n;
    canvas.classList.toggle("over-node", !!n);
    refreshVisuals();
  }
  if (n) showTip(n, clientX, clientY); else hideTip();
}

function setupPointer() {
  let down = null;
  canvas.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    lastPointer = { x: e.clientX, y: e.clientY };
    if (e.buttons) return; // dragging: no hover changes
    needsPick = true;
  });
  canvas.addEventListener("pointerleave", () => { lastPointer = null; setHovered(null); });
  canvas.addEventListener("pointerup", (e) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 6) return; // that was a drag
    const n = pick(e.clientX, e.clientY);
    if (n) select(n, false);
    else if (state.selected) closePanel();
  });
  canvas.addEventListener("keydown", (e) => {
    if (e.key === "+" || e.key === "=") { e.preventDefault(); dolly(0.8); }
    else if (e.key === "-" || e.key === "_") { e.preventDefault(); dolly(1.25); }
  });
}

const tip = $("tooltip");
function showTip(n, x, y) {
  const html = "<strong>[" + n.id + "]</strong> " + esc(n.title) + ' <span class="yr">(' + esc(n.year) + ")</span>";
  if (tip.dataset.id !== String(n.id)) { tip.innerHTML = html; tip.dataset.id = n.id; }
  tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let left = x + 16, top = y + 16;
  if (left + w > window.innerWidth - 8) left = x - w - 16;
  if (top + h > window.innerHeight - 8) top = y - h - 16;
  tip.style.left = Math.max(8, left) + "px";
  tip.style.top = Math.max(8, top) + "px";
}
function hideTip() { tip.hidden = true; tip.dataset.id = ""; }

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------
function computeHome() {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  galaxies.forEach((g) => {
    minX = Math.min(minX, g.cx - g.rad); maxX = Math.max(maxX, g.cx + g.rad);
    minY = Math.min(minY, g.cy - g.rad); maxY = Math.max(maxY, g.cy + g.rad);
    minZ = Math.min(minZ, g.cz - g.rad); maxZ = Math.max(maxZ, g.cz + g.rad);
  });
  const target = new THREE.Vector3((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);
  const halfW = (maxX - minX) / 2 + (canvas.clientWidth < 760 ? 220 : 40), halfH = (maxY - minY) / 2 + 60;
  const vfov = THREE.MathUtils.degToRad(camera.fov / 2);
  const hfov = Math.atan(Math.tan(vfov) * camera.aspect);
  const wide = window.innerWidth > 760;
  // leave room for the side controls on wide screens
  const usable = wide ? Math.max(0.4, (canvas.clientWidth - 300) / canvas.clientWidth) : 1;
  const dist = Math.max(halfH / Math.tan(vfov), halfW / (Math.tan(hfov) * usable)) + (maxZ - minZ) / 2;
  const dir = new THREE.Vector3(0.1, -0.18, 1).normalize();
  const pos = target.clone().addScaledVector(dir, dist);
  if (wide) {
    // shift the view so the map is centred in the area right of the controls
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
    const shift = -(300 / 2) * (2 * dist * Math.tan(hfov)) / canvas.clientWidth;
    target.addScaledVector(right, shift);
    pos.addScaledVector(right, shift);
  }
  return { target, pos };
}

function goHome(animate) {
  home = computeHome();
  flyTo(home.pos, home.target, animate);
}

function flyTo(pos, target, animate) {
  if (!animate || reduceMotion.matches) {
    flight = null;
    camera.position.copy(pos);
    controls.target.copy(target);
    controls.update();
    return;
  }
  flight = {
    t0: performance.now(), dur: 750,
    p0: camera.position.clone(), p1: pos.clone(),
    q0: controls.target.clone(), q1: target.clone(),
  };
}

function flyToNode(n) {
  const target = new THREE.Vector3(n.x, n.y, n.z);
  const offset = camera.position.clone().sub(controls.target);
  const dist = Math.min(offset.length(), 320);
  offset.setLength(dist);
  const pos = target.clone().add(offset);
  if (window.innerWidth > 760) {
    // centre the star in the free area between the controls (left) and the details panel (right)
    const dxPx = (300 - 400) / 2;
    const worldPerPx = (2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / canvas.clientHeight;
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    const shift = right.multiplyScalar(-dxPx * worldPerPx);
    flyTo(pos.add(shift), target.clone().add(shift), true);
    return;
  }
  flyTo(pos, target, true);
}

function dolly(factor) {
  const offset = camera.position.clone().sub(controls.target);
  const len = THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance);
  offset.setLength(len);
  flyTo(controls.target.clone().add(offset), controls.target.clone(), true);
}

// ---------------------------------------------------------------------------
// Render loop
// ---------------------------------------------------------------------------
function frame(t) {
  requestAnimationFrame(frame);
  if (flight) {
    const k = Math.min(1, (t - flight.t0) / flight.dur);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    camera.position.lerpVectors(flight.p0, flight.p1, e);
    controls.target.lerpVectors(flight.q0, flight.q1, e);
    if (k >= 1) flight = null;
  }
  controls.autoRotate = rotateOn && !flight && !state.hovered;
  controls.update();
  if (!reduceMotion.matches) skyPoints.material.uniforms.uTime.value = t / 1000;
  if (needsPick && lastPointer && !flight) {
    needsPick = false;
    setHovered(pick(lastPointer.x, lastPointer.y), lastPointer.x, lastPointer.y);
  }
  placeLabels();
  renderer.render(scene, camera);
}

// ---------------------------------------------------------------------------
// Selection and details panel
// ---------------------------------------------------------------------------
const panel = $("panel");

function select(n, fromKeyboard) {
  state.selected = n;
  state.hovered = null;
  hideTip();
  refreshVisuals();
  openPanel(n);
  flyToNode(n);
  if (fromKeyboard) panel.focus();
}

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
  const a = (href, text) => '<a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + text + "</a>";
  if (n.doi) ext.push(a("https://doi.org/" + n.doi, "DOI"));
  if (n.arxiv) ext.push(a("https://arxiv.org/abs/" + n.arxiv, "arXiv"));
  if (n.oa_url) ext.push(a(n.oa_url, "Open access"));
  if (n.url) ext.push(a(n.url, "Web"));
  if (n.openalex) ext.push(a("https://openalex.org/" + n.openalex, "OpenAlex"));

  const ad = adj.get(n.id);
  const byNum = (x, y) => x.id - y.id;
  const list = (arr, extra) => arr.length
    ? '<ul class="nbrs">' + arr.map((m) => {
      const node = m.node || m;
      return '<li><button type="button" data-id="' + node.id + '"><span class="dot" style="background:' + colorOf(node) + '"></span>' +
        '<span class="k">[' + node.id + "]</span><span>" + esc(node.title) + (extra ? extra(m) : "") + "</span></button></li>";
    }).join("") + "</ul>"
    : '<p class="muted">none</p>';

  $("panel-body").innerHTML =
    '<div class="num">REFERENCE [' + n.id + "]" + (n.type === "news" ? " · NEWS" : "") + "</div>" +
    "<h2>" + esc(n.title) + "</h2>" +
    "<dl>" + rows.map((r) => "<dt>" + r[0] + "</dt><dd>" + r[1] + "</dd>").join("") + "</dl>" +
    (ext.length ? '<div class="links">' + ext.join("") + "</div>" : "") +
    "<h3>Cited in sections</h3><ul>" + n.sections.map((c) => "<li><strong>" + esc(c) + "</strong> " + esc(sec[c] || "") + "</li>").join("") + "</ul>" +
    "<h3>Cites (" + ad.out.length + ")</h3>" + list(ad.out.slice().sort(byNum)) +
    "<h3>Cited by (" + ad.in.length + ")</h3>" + list(ad.in.slice().sort(byNum)) +
    "<h3>Co-section (" + ad.co.length + ")</h3>" +
    list(ad.co.slice().sort((x, y) => y.weight - x.weight || x.node.id - y.node.id),
      (c) => ' <span class="muted">· ' + esc(c.shared.join(", ")) + "</span>") +
    '<h3>Full reference</h3><p class="cite">' + esc(n.citation) + "</p>";
  panel.hidden = false;
  panel.scrollTop = 0;
}

function closePanel() {
  if (!state.selected) return;
  state.selected = null;
  panel.hidden = true;
  refreshVisuals();
  if (panel.contains(document.activeElement)) canvas.focus({ preventScroll: true });
}

panel.addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-id]");
  if (b) select(byId.get(+b.dataset.id), ev.detail === 0);
});
$("panel-close").addEventListener("click", closePanel);

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------
let rotateOn = false;

function buildControls() {
  setupPointer();

  // year range
  const years = nodes.map((n) => n.year).filter((y) => y != null);
  const yMin = Math.min(...years), yMax = Math.max(...years);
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
  const famCount = new Map();
  nodes.forEach((n) => famCount.set(famOf(n), (famCount.get(famOf(n)) || 0) + 1));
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
    el.addEventListener("change", () => { state.edges = el.value; rebuildEdges(); refreshVisuals(); }));

  // search
  const search = $("search");
  search.addEventListener("input", () => { state.query = search.value; applySearch(); });
  search.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      const first = nodes.find((n) => n.match && !n.off);
      if (first) select(first, false);
    } else if (ev.key === "Escape") {
      search.value = ""; state.query = ""; applySearch();
    } else if (ev.key === "ArrowDown") {
      const b = $("results").querySelector("button");
      if (b) { ev.preventDefault(); b.focus(); }
    }
  });
  $("results").addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-id]");
    if (b) select(byId.get(+b.dataset.id), ev.detail === 0);
  });
  $("results").addEventListener("keydown", (ev) => {
    const items = [...$("results").querySelectorAll("button")];
    const i = items.indexOf(document.activeElement);
    if (ev.key === "ArrowDown" && i < items.length - 1) { ev.preventDefault(); items[i + 1].focus(); }
    else if (ev.key === "ArrowUp") { ev.preventDefault(); (i > 0 ? items[i - 1] : search).focus(); }
  });

  $("reset").addEventListener("click", resetAll);
  $("reset-camera").addEventListener("click", () => goHome(true));
  $("zoom-in").addEventListener("click", () => dolly(0.75));
  $("zoom-out").addEventListener("click", () => dolly(1.33));
  const rot = $("rotate");
  rot.addEventListener("click", () => {
    rotateOn = !rotateOn;
    rot.setAttribute("aria-pressed", String(rotateOn));
  });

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
  if (state.hovered && state.hovered.off) state.hovered = null;
  if (state.selected && state.selected.off) { state.selected = null; panel.hidden = true; }
  halos.forEach((s, i) => { s.visible = !galaxies[i].members.every((n) => n.off); });
  rebuildEdges();
  applySearch();
}

function applySearch() {
  const q = fold(state.query).trim();
  const out = $("search-count"), res = $("results");
  if (!q) {
    nodes.forEach((n) => { n.match = false; });
    out.textContent = "";
    res.innerHTML = "";
    refreshVisuals();
    return;
  }
  const num = q.match(/^\[?\s*(\d{1,3})\s*\]?$/);
  const terms = q.split(/\s+/);
  nodes.forEach((n) => {
    n.match = num ? n.id === +num[1] : terms.every((t) => n.hay.includes(t));
  });
  const hits = nodes.filter((n) => n.match && !n.off);
  const hidden = nodes.filter((n) => n.match && n.off).length;
  out.textContent = hits.length + " match" + (hits.length === 1 ? "" : "es") +
    (hidden ? " (+" + hidden + " hidden by filters)" : "") + (hits.length ? " · Enter opens the first" : "");
  res.innerHTML = hits.slice(0, 40).map((n) =>
    '<li><button type="button" data-id="' + n.id + '"><span class="dot" style="background:' + colorOf(n) + '"></span>' +
    '<span class="k">[' + n.id + "]</span><span>" + esc(n.title) + "</span></button></li>").join("");
  refreshVisuals();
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
  state.selected = null; state.hovered = null;
  panel.hidden = true;
  rotateOn = false;
  $("rotate").setAttribute("aria-pressed", "false");
  applyFilters();
  goHome(true);
}

boot();
