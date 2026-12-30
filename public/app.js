const $ = (id) => document.getElementById(id);
const q = $("q"), hits = $("hits"), msg = $("msg"), view = $("view"), web = $("web");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const SEED = 2, RELATED = 1, NEARBY = 0;

/* ---------- data ---------- */

let D;
const ready = fetch("/data/subreddits.json?v=c0b2f8e9fe").then(async (res) => {
  if (!res.ok) throw new Error(`subreddits.json: ${res.status}`);
  const d = await res.json();
  d.names = d.names.split(" ");
  d.lower = d.names.map((n) => n.toLowerCase());
  d.byName = new Map(d.lower.map((n, i) => [n, i]));
  d.incoming = d.names.map(() => []); // who lists me
  d.related.forEach((list, i) => list.forEach((j) => d.incoming[j].push(i)));
  D = d;
});
ready.catch((e) => { console.error(e); msg.textContent = "The subreddit list didn't load. Check your connection and reload."; });

const clean = (s) => s.trim().replace(/^(https?:\/\/)?((www|old|new)\.)?(reddit\.com)?\/?r\//i, "").replace(/[/?#].*$/, "").replace(/\s+/g, "");

/* ---------- which bubbles to show ---------- */

// Most related first. The export's order favours huge general communities, so this ranks by
// how many connections two communities share, helped along by their places in each other's lists.
function rank(seed) {
  const links = (i) => new Set([...D.related[i], ...D.incoming[i]]);
  const mine = links(seed);
  const score = (j) => {
    const theirs = links(j), a = D.related[seed].indexOf(j), b = D.related[j].indexOf(seed);
    let shared = 1;
    for (const k of theirs) if (mine.has(k)) shared++;
    const s = shared / Math.sqrt(mine.size * theirs.size)
      + (a < 0 ? 0 : 0.12 * (1 - a / 15)) + (b < 0 ? 0 : 0.06 * (1 - b / 15)) + (a < 0 || b < 0 ? 0 : 0.08);
    return s * Math.max(0.4, 1 - 0.1 * Math.max(0, D.size[j] - Math.max(8, D.size[seed])));
  };
  return [...mine].map((i) => [i, score(i)]).sort((a, b) => b[1] - a[1]).map(([i]) => i);
}

/* ---------- details list ---------- */

const info = $("info");
const wide = () => innerWidth >= 1000;
let listed = wide(); // open by default only where it leaves the bubbles room
const gutter = () => (listed && wide() ? 358 : 0);

function describe(seed, related) {
  $("who").textContent = `r/${D.names[seed]}`;
  $("links").textContent = D.connections[seed];
  $("rows").textContent = "";
  for (const i of related) {
    const tr = document.createElement("tr"), pick = document.createElement("button");
    pick.type = "button"; pick.textContent = `r/${D.names[i]}`; pick.onclick = () => go(i);
    for (const v of [pick, "", D.connections[i]]) { const td = document.createElement("td"); td.append(v); tr.append(td); }
    const line = lines.find((l) => l[2] && l[1].i === i)?.[3];
    tr.onpointerenter = () => line?.classList.add("lit");
    tr.onpointerleave = () => line?.classList.remove("lit");
    $("rows").append(tr);
  }
  info.scrollTop = 0;
  count(seed, related);
}

// Sizes are real member counts when /api/members has them, and otherwise a rank within this list.
const members = new Map();
let counting = true;
const short = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
let ranks = null; // map size -> "Top 3%"
function standing(i) {
  if (!ranks) {
    const tally = new Map();
    for (const s of D.size) tally.set(s, (tally.get(s) || 0) + 1);
    ranks = new Map();
    let above = 0;
    for (const s of [...tally.keys()].sort((a, b) => b - a)) {
      above += tally.get(s);
      const top = (above / D.size.length) * 100;
      ranks.set(s, s <= 1 ? "Smallest" : `Top ${top < 1 ? Math.max(0.1, top).toFixed(1) : Math.round(top)}%`);
    }
  }
  return ranks.get(D.size[i]);
}
const sizeOf = (i) => (members.get(i) >= 0 ? short.format(members.get(i)) : standing(i));

function fillSizes(seed, related) {
  const all = [seed, ...related], real = all.some((i) => members.get(i) >= 0);
  const word = (i) => (members.get(i) >= 0 ? `${sizeOf(i)} members` : real ? "" : sizeOf(i));
  for (const n of nodes) if (n.sub) n.sub.textContent = word(n.i);
  $("sizename").textContent = members.get(seed) >= 0 ? "Members" : "Size";
  $("size").textContent = members.get(seed) >= 0 ? members.get(seed).toLocaleString("en-US") : standing(seed);
  $("sizes").textContent = real ? "Members" : "Size";
  $("about").textContent = real ? "Member counts come from Reddit and can be a day old."
    : "Size is where a subreddit ranks among the ones here: Top 1% is bigger than 99% of them.";
  related.forEach((i, k) => { $("rows").children[k].children[1].textContent = real && !(members.get(i) >= 0) ? "–" : sizeOf(i); });
}
async function count(seed, related) {
  fillSizes(seed, related);
  const need = [seed, ...related].filter((i) => !members.has(i));
  if (!need.length || !counting) return;
  try {
    const res = await fetch(`/api/members?r=${need.map((i) => D.names[i]).join(",")}`);
    if (res.status === 404 || res.status === 503) counting = false; // not set up here
    if (!res.ok) return;
    const got = (await res.json()).members;
    for (const i of need) members.set(i, got[D.lower[i]] ?? -1);
    if (current === seed) fillSizes(seed, related);
  } catch (e) { console.warn("Member counts unavailable", e); }
}
function setList(on) {
  listed = on;
  info.hidden = !on;
  $("toggle").hidden = on && wide();
  $("toggle").setAttribute("aria-expanded", on);
  view.classList.toggle("listed", on);
}
for (const [id, on] of [["toggle", true], ["shut", false]]) $(id).onclick = () => {
  setList(on);
  if (wide()) show(current, false);
  $(on ? "shut" : "toggle").focus();
};

function choose(seed, small) {
  const most = small ? 11 : 15;
  const related = rank(seed).slice(0, most);
  const kind = new Map([[seed, SEED], ...related.map((i) => [i, RELATED])]);
  const parent = new Map();
  const room = small ? 14 : 42;
  for (let k = 0; k < 8 && parent.size < room; k++)
    for (const i of related) {
      const j = D.related[i][k];
      if (j !== undefined && !kind.has(j) && parent.size < room) { kind.set(j, NEARBY); parent.set(j, i); }
    }
  return { related, kind, parent };
}

/* ---------- where they go ---------- */

const pen = document.createElement("canvas").getContext("2d");
const FONT = ["400 12px", "500 15px", "700 23px"];
const HEIGHT = [15, 19, 28]; // name line
const UNDER = [0, 16, 18]; // size line below it
const radius = (i, kind) => kind === SEED ? 30 : kind === RELATED ? Math.min(30, 11 + D.size[i] * 1.6) : Math.min(16, 4 + D.size[i] * 1.1);

function layout(seed, W, H) {
  const { related, kind, parent } = choose(seed, W < 640);
  const rx = Math.min(600, W / 2 - 30), ry = Math.min(420, (H - 170) / 2);
  const nodes = [], at = new Map();
  const add = (i, x, y, want) => {
    const k = kind.get(i), r = radius(i, k);
    pen.font = `${FONT[k]} Outfit, sans-serif`;
    const w = Math.max(r * 2, pen.measureText(D.names[i]).width, k ? 96 : 0) + 12;
    const n = { i, k, r, x, y, want, w, h: r * 2 + HEIGHT[k] + UNDER[k] + 10, drop: (HEIGHT[k] + UNDER[k]) / 2 };
    nodes.push(n); at.set(i, n);
  };
  add(seed, 0, 0, 0);
  // Stronger ties sit closer in. The golden angle spreads them evenly around.
  related.forEach((i, rank) => {
    const t = 0.5 + 0.42 * (rank / Math.max(1, related.length - 1)), a = -1.2 + rank * 2.39996;
    add(i, Math.cos(a) * t * rx, Math.sin(a) * t * ry, t);
  });
  let n = 0;
  for (const [i, p] of parent) {
    const o = at.get(p), a = Math.atan2(o.y / ry, o.x / rx) + ((n * 0.618) % 1 - 0.5) * 0.9, t = 1.05 + ((n++ * 0.382) % 1) * 0.6;
    add(i, Math.cos(a) * t * rx, Math.sin(a) * t * ry, t);
  }
  for (let step = 0; step < 420; step++) {
    if (step < 300) for (const a of nodes) {
      if (a.k === SEED) continue;
      const d = Math.hypot(a.x / rx, a.y / ry) || 0.01, pull = 1 + (a.want / d - 1) * 0.05;
      a.x *= pull; a.y *= pull;
    }
    for (let p = 0; p < nodes.length; p++) for (let s = p + 1; s < nodes.length; s++) {
      const a = nodes[p], b = nodes[s];
      const dx = b.x - a.x, dy = b.y + b.drop - a.y - a.drop;
      const ox = (a.w + b.w) / 2 - Math.abs(dx), oy = (a.h + b.h) / 2 - Math.abs(dy);
      if (ox <= 0 || oy <= 0) continue;
      // Heavier bubbles give way less, and the picked one never moves.
      const share = a.k === SEED ? 0 : a.k > b.k ? 0.15 : 0.5;
      if (ox < oy) { const m = (dx < 0 ? -ox : ox) * 0.6; a.x -= m * share; b.x += m * (1 - share); }
      else { const m = (dy < 0 ? -oy : oy) * 0.6; a.y -= m * share; b.y += m * (1 - share); }
    }
    for (const a of nodes) if (a.k === RELATED) {
      const mx = Math.max(0, W / 2 - a.w / 2 - 6);
      a.x = Math.max(-mx, Math.min(mx, a.x));
      a.y = Math.max(-ry + a.r - 10, Math.min(ry - a.r - 18, a.y));
    }
  }
  const lines = [];
  const seen = new Set();
  for (const a of nodes) for (const j of D.related[a.i]) {
    const b = at.get(j), key = a.i < j ? `${a.i}-${j}` : `${j}-${a.i}`;
    if (!b || seen.has(key) || a.k === SEED || b.k === SEED) continue;
    seen.add(key); lines.push([a, b, false]);
  }
  for (const i of related) lines.push([at.get(seed), at.get(i), true]);
  return { nodes, lines, related };
}

/* ---------- drawing ---------- */

const NS = "http://www.w3.org/2000/svg";
const svg = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
let steer = true; // false once the reader takes over the camera mid-move
let current = -1, nodes = [], lines = [], frame = 0;
const cam = { x: 0, y: 0, s: 1 };
let W = innerWidth, H = innerHeight;
const middle = () => [(W - gutter()) / 2, H / 2 + 4];

function paint() {
  const [mx, my] = middle(), grow = Math.max(0.4, Math.min(1.8, Math.sqrt(cam.s)));
  for (const n of nodes) {
    n.sx = (n.px - cam.x) * cam.s + mx; n.sy = (n.py - cam.y) * cam.s + my;
    n.g.setAttribute("transform", `translate(${n.sx.toFixed(1)} ${n.sy.toFixed(1)}) scale(${(grow * n.show).toFixed(3)})`);
    n.g.classList.toggle("quiet", n.k === NEARBY && cam.s < 0.8);
  }
  for (const [a, b, , e] of lines) {
    e.setAttribute("x1", a.sx); e.setAttribute("y1", a.sy); e.setAttribute("x2", b.sx); e.setAttribute("y2", b.sy);
  }
}

function show(seed, animate = true) {
  cancelAnimationFrame(frame);
  W = innerWidth; H = innerHeight;
  const before = new Map(nodes.map((n) => [n.i, n]));
  // Everything grows out of the picked bubble, wherever it was on screen.
  const origin = before.get(seed) || { px: 0, py: 0 };
  const next = layout(seed, W - gutter(), H);
  nodes = next.nodes; lines = next.lines;
  $("lines").textContent = ""; $("dots").textContent = "";
  for (const line of lines) {
    const e = svg("line", line[2] ? { class: "main" } : {});
    line.push(e); $("lines").append(e);
  }
  for (const n of [...nodes].sort((a, b) => a.k - b.k)) {
    const name = D.names[n.i], old = before.get(n.i);
    n.fx = old ? old.px : origin.px; n.fy = old ? old.py : origin.py;
    n.from = old ? 1 : 0;
    n.g = svg("g", { class: ["near", "rel", "seed"][n.k], tabindex: 0, role: "button", "aria-label": n.k === SEED ? `r/${name}, picked` : `Show subreddits related to r/${name}` });
    const text = svg("text", { y: n.r + HEIGHT[n.k] - 1 });
    text.textContent = name;
    n.g.append(svg("circle", { r: n.r }), text);
    if (n.k) { n.sub = svg("text", { class: "sub", y: n.r + HEIGHT[n.k] + UNDER[n.k] - 1 }); n.g.append(n.sub); }
    // Catches clicks between the bubble and its words.
    n.g.append(svg("rect", { x: -n.w / 2, y: -n.r, width: n.w, height: n.r * 2 + HEIGHT[n.k] + UNDER[n.k] + 4, fill: "transparent" }));
    const own = lines.find((l) => l[2] && l[1] === n)?.[3];
    const light = (on) => own?.classList.toggle("lit", on);
    n.g.onpointerenter = n.g.onfocus = () => light(true);
    n.g.onpointerleave = n.g.onblur = () => light(false);
    n.g.onclick = () => { if (moved < 6) go(n.i); };
    n.g.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(n.i); } };
    $("dots").append(n.g);
  }
  const start = performance.now(), from = { ...cam }, order = new Map(nodes.map((n, k) => [n, k]));
  const fresh = current < 0;
  if (fresh) Object.assign(from, { x: 0, y: 0, s: 0.35 });
  const grow = (t) => 1 - (1 - t) ** 3, glide = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
  steer = true;
  const tick = (now) => {
    const ms = animate && !calm.matches ? Math.max(0, now - start) : 1e9;
    for (const n of nodes) {
      // Bubbles already on screen glide together with the camera; new ones pop out in turn.
      const e = n.from ? glide(Math.min(1, ms / 1100)) : grow(Math.min(1, Math.max(0, ms - Math.min(350, order.get(n) * 14)) / 750));
      n.px = n.fx + (n.x - n.fx) * e; n.py = n.fy + (n.y - n.fy) * e;
      n.show = n.from + (1 - n.from) * e;
    }
    const t = Math.min(1, ms / 1100), e = glide(t);
    if (steer) { cam.x = from.x * (1 - e); cam.y = from.y * (1 - e); }
    // Pull back a little, then zoom in on the new neighbourhood.
    if (steer) cam.s = from.s + (1 - from.s) * e - (fresh ? 0 : 0.3 * Math.sin(Math.PI * e));
    paint();
    if (t < 1) frame = requestAnimationFrame(tick);
  };
  current = seed;
  tick(start);
  // After the bubbles are moving, so trouble in the list can never leave the view blank.
  try { describe(seed, next.related); } catch (e) { console.error(e); setList(false); }
}

/* ---------- moving between subreddits ---------- */

function go(i, push = true) {
  msg.textContent = ""; closeHits(); q.blur();
  q.value = D.names[i];
  if (i === current) return;
  const opening = view.hidden;
  view.hidden = false;
  document.body.classList.add("on");
  view.classList.toggle("open", opening);
  $("open").setAttribute("aria-label", `Open r/${D.names[i]} on Reddit`);
  $("open").href = `https://www.reddit.com/r/${encodeURIComponent(D.names[i])}/`;
  document.title = `Subreddits like r/${D.names[i]} | RedditMap`;
  if (push) history.pushState(null, "", `?r=${D.names[i]}`);
  setList(opening ? wide() : listed && wide());
  show(i);
  if (nodes.length === 1) msg.textContent = `No related subreddits are listed for r/${D.names[i]}.`;
}

function home(push = true) {
  cancelAnimationFrame(frame);
  current = -1; nodes = []; lines = [];
  view.hidden = true;
  document.body.classList.remove("on");
  document.title = "RedditMap: find related subreddits";
  msg.textContent = ""; q.value = ""; closeHits();
  if (push) history.pushState(null, "", "/");
  q.focus();
}

function route() {
  const name = clean(new URLSearchParams(location.search).get("r") || "");
  if (!name) return home(false);
  const i = D.byName.get(name.toLowerCase());
  if (i !== undefined) return go(i, false);
  home(false);
  q.value = name; notFound(name);
}
const notFound = (name) => { msg.textContent = `r/${name} isn't in our list. Check the spelling. It may also be too small, too new or 18+.`; };

/* ---------- the box ---------- */

let found = [], active = 0;
function search() {
  const t = clean(q.value).toLowerCase();
  if (!t || !D) return [];
  const exact = D.byName.get(t), starts = [], has = [];
  for (let i = 0; i < D.lower.length && starts.length < 8; i++) {
    const p = i === exact ? -1 : D.lower[i].indexOf(t);
    if (p === 0) starts.push(i); else if (p > 0 && has.length < 8) has.push(i);
  }
  return [...(exact === undefined ? [] : [exact]), ...starts, ...has].slice(0, 8);
}
function suggest() {
  msg.textContent = "";
  found = search();
  if (!found.length) return closeHits();
  hits.textContent = "";
  found.forEach((i, n) => {
    const o = document.createElement("div");
    o.id = `hit${n}`; o.setAttribute("role", "option"); o.textContent = `r/${D.names[i]}`;
    o.onpointerdown = (e) => e.preventDefault();
    o.onpointermove = () => mark(n);
    o.onclick = () => go(i);
    hits.append(o);
  });
  hits.hidden = false; q.setAttribute("aria-expanded", "true");
  mark(0);
}
function mark(n) {
  active = n;
  [...hits.children].forEach((c, k) => c.setAttribute("aria-selected", k === n));
  q.setAttribute("aria-activedescendant", `hit${n}`);
}
function closeHits() {
  hits.hidden = true; found = [];
  q.setAttribute("aria-expanded", "false"); q.removeAttribute("aria-activedescendant");
}
q.oninput = suggest;
q.onfocus = () => { if (current >= 0) q.select(); };
q.onblur = closeHits;
q.onkeydown = (e) => {
  if (e.key === "Escape") closeHits();
  if ((e.key === "ArrowDown" || e.key === "ArrowUp") && found.length) {
    e.preventDefault();
    mark((active + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);
    hits.children[active].scrollIntoView({ block: "nearest" });
  }
};
$("ask").onsubmit = async (e) => {
  e.preventDefault();
  const name = clean(q.value);
  if (!name) return q.focus();
  if (!D) { msg.textContent = "Loading…"; try { await ready; } catch { return; } }
  const pick = found[active] ?? search()[0];
  if (pick === undefined) { closeHits(); notFound(name); } else go(pick);
};

/* ---------- pan and zoom ---------- */

const held = new Map();
let moved = 0, pinch = 0;
function zoom(f, x = middle()[0], y = middle()[1]) {
  steer = false;
  const [mx, my] = middle(), s = Math.max(0.35, Math.min(4, cam.s * f));
  cam.x += (x - mx) * (1 / cam.s - 1 / s); cam.y += (y - my) * (1 / cam.s - 1 / s);
  cam.s = s; paint();
}
web.onpointerdown = (e) => { if (!held.size) moved = 0; held.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; };
addEventListener("pointermove", (e) => {
  const old = held.get(e.pointerId);
  if (!old) return;
  held.set(e.pointerId, [e.clientX, e.clientY]);
  const dx = e.clientX - old[0], dy = e.clientY - old[1];
  moved += Math.hypot(dx, dy);
  if (moved < 6) return;
  steer = false;
  cam.x -= dx / cam.s / held.size; cam.y -= dy / cam.s / held.size;
  if (held.size === 2) {
    const [a, b] = [...held.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (pinch) zoom(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    pinch = d;
  }
  paint();
});
for (const type of ["pointerup", "pointercancel"]) addEventListener(type, (e) => { held.delete(e.pointerId); pinch = 0; });
web.addEventListener("wheel", (e) => {
  e.preventDefault();
  zoom(Math.exp(-Math.max(-120, Math.min(120, e.deltaY * (e.deltaMode ? 16 : 1))) * (e.ctrlKey ? 0.01 : 0.003)), e.clientX, e.clientY);
}, { passive: false });
$("zin").onclick = () => zoom(1.4);
$("zout").onclick = () => zoom(1 / 1.4);
$("again").onclick = () => home();

let wait = 0;
addEventListener("resize", () => {
  clearTimeout(wait);
  // Phone keyboards change only the height; laying out again then would be jarring.
  wait = setTimeout(() => { if (current >= 0 && document.activeElement !== q) { setList(listed); show(current, false); } }, 150);
});
addEventListener("popstate", () => { if (D) route(); });
ready.then(async () => {
  await document.fonts?.load("500 15px Outfit").catch(() => {});
  if (location.search) route();
  else if (q.value) suggest();
}).catch(() => {});
