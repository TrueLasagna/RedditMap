import { createMap, TINTS } from "./map.js";

const $ = (id) => document.getElementById(id);
const q = $("q"), hits = $("hits"), out = $("out"), statusBox = $("status");
const STARTERS = ["AskReddit", "woodworking", "boardgames", "personalfinance", "houseplants", "solotravel", "Astronomy", "Cooking"];
const MAX_SEEDS = 6;

/* Small DOM helper. Strings always go in as text, never markup. */
function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k in node && k !== "role") node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...kids);
  return node;
}

let D, map;
let seeds = [];
let region = -1;
let missing = [];

const redditUrl = (i) => `https://www.reddit.com/r/${encodeURIComponent(D.names[i])}/`;
const regionName = (i) => D.regions[D.region[i]][0];
const num = (n) => n.toLocaleString("en-US");

/* ---------- loading ---------- */

async function load() {
  const res = await fetch("/data/map.json");
  if (!res.ok) throw new Error(`map.json: ${res.status}`);
  const d = await res.json();
  d.names = d.names.split(" ");
  d.lower = d.names.map((n) => n.toLowerCase());
  d.byName = new Map(d.lower.map((n, i) => [n, i]));
  // Who lists me? The reverse of `related`.
  d.incoming = d.names.map(() => []);
  d.related.forEach((list, i) => list.forEach((j) => d.incoming[j].push(i)));
  return d;
}

/* ---------- related communities ---------- */

// How strongly each neighbour is tied to `i`: earlier in its own list counts more.
function ties(i) {
  const t = new Map();
  D.related[i].forEach((j, rank) => t.set(j, 1 / (1 + rank * 0.12)));
  for (const j of D.incoming[i]) {
    const rank = D.related[j].indexOf(i);
    t.set(j, (t.get(j) || 0) + 0.5 / (1 + rank * 0.12));
  }
  return t;
}

// Neighbours plus neighbours-of-neighbours for one seed.
function reach(i) {
  const direct = ties(i);
  const far = new Map();
  for (const [j, w] of direct) {
    const next = D.related[j];
    next.forEach((k, rank) => {
      if (k === i || direct.has(k)) return;
      const add = (w * 0.3) / (1 + rank * 0.12);
      const old = far.get(k);
      if (!old) far.set(k, { score: add, via: j, best: add });
      else {
        old.score += add;
        if (add > old.best) { old.best = add; old.via = j; }
      }
    });
  }
  return { direct, far };
}

const byScore = (a, b) => b.score - a.score || a.id - b.id;

function blend(list) {
  const pool = new Map();
  for (const s of list) {
    const { direct, far } = reach(s);
    const put = (id, score, isDirect) => {
      if (list.includes(id)) return;
      const r = pool.get(id) || { id, score: 0, direct: [], near: [] };
      r.score += Math.min(score, 1.5);
      (isDirect ? r.direct : r.near).push(s);
      pool.set(id, r);
    };
    direct.forEach((w, id) => put(id, w, true));
    far.forEach((f, id) => put(id, Math.min(f.score, 0.6), false));
  }
  // Being near several of the picks beats being very near one of them.
  for (const r of pool.values()) r.score *= (r.direct.length + r.near.length) ** 2;
  return [...pool.values()].sort(byScore);
}

/* ---------- navigation ---------- */

function go(next, { push = true, fly = true } = {}) {
  seeds = (next.seeds || []).slice(0, MAX_SEEDS);
  region = next.region ?? -1;
  missing = next.missing || [];
  if (push) {
    const url = seeds.length ? "?r=" + seeds.map((i) => D.names[i]).join("+")
      : region >= 0 ? "?region=" + encodeURIComponent(D.regions[region][0]) : "/";
    history.pushState(null, "", url);
  }
  closeHits();
  q.value = "";
  render(fly);
  $("panel").scrollTop = 0;
}

function fromUrl() {
  const p = new URLSearchParams(location.search);
  const wanted = (p.get("r") || "").split(/[\s+,]+/).filter(Boolean);
  const found = [], lost = [];
  for (const w of wanted) {
    const i = D.byName.get(w.replace(/^\/?r\//i, "").toLowerCase());
    if (i === undefined) lost.push(w);
    else if (!found.includes(i)) found.push(i);
  }
  const g = p.get("region");
  return { seeds: found, missing: lost, region: g ? D.regions.findIndex((r) => r[0] === g) : -1 };
}

const addSeed = (i) => { if (!seeds.includes(i)) go({ seeds: [...seeds, i] }); };

/* ---------- rendering ---------- */

function row(i, note) {
  const name = D.names[i];
  const arrow = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  arrow.setAttribute("viewBox", "0 0 14 14");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "M3 11 11 3M5 3h6v6");
  arrow.append(path);
  const line = el("li", { className: "row" },
    el("button", { type: "button", className: "name", onclick: () => go({ seeds: [i] }) },
      el("span", {}, `r/${name}`), el("small", {}, note)));
  if (seeds.length && seeds.length < MAX_SEEDS)
    line.append(el("button", { type: "button", className: "add", title: "Combine with your picks", "aria-label": `Combine with r/${name}`, onclick: () => addSeed(i) }, "+"));
  line.append(el("a", { className: "ext", href: redditUrl(i), target: "_blank", rel: "noopener", title: "Open on Reddit", "aria-label": `Open r/${name} on Reddit` }, arrow));
  line.addEventListener("pointerenter", () => map.point(i));
  line.addEventListener("pointerleave", () => map.point(-1));
  return line;
}

function section(title, rows, first = 15, step = 30) {
  if (!rows.length) return [];
  const list = el("ul", {}, ...rows.slice(0, first).map((r) => r()));
  const parts = [el("h2", {}, title), list];
  if (rows.length > first) {
    let shown = first;
    const more = el("button", { type: "button", className: "plain", onclick: () => {
      const next = rows.slice(shown, shown + step).map((r) => r());
      list.append(...next);
      shown += next.length;
      next[0].querySelector("button").focus({ preventScroll: true });
      if (shown >= rows.length) more.remove();
    } }, "Show more");
    parts.push(more);
  }
  return parts;
}

const names = (ids) => ids.map((i) => `r/${D.names[i]}`).join(", ");

function render(fly) {
  out.textContent = "";
  if (missing.length) out.append(el("p", { className: "note" }, `Not on this map: ${missing.map((m) => `r/${m}`).join(", ")}.`));
  document.title = "RedditMap: find related subreddits";
  if (seeds.length === 1) renderOne(seeds[0], fly);
  else if (seeds.length) renderMany(fly);
  else if (region >= 0) renderRegion(fly);
  else renderHome(fly);
}

function renderHome(fly) {
  out.append(
    el("h1", {}, "Find the subreddits next door"),
    el("p", {}, `Pick one you already like. The map shows its closest neighbours among ${num(D.names.length)} communities, and you can combine several to find what they share.`),
    el("div", { className: "chips" }, ...STARTERS.filter((n) => D.byName.has(n.toLowerCase())).map((n) =>
      el("button", { type: "button", onclick: () => go({ seeds: [D.byName.get(n.toLowerCase())] }) }, `r/${n}`))),
    ...section("Or explore a region", D.regions.map((r, g) => () => el("li", { className: "row" },
      el("button", { type: "button", className: "name", onclick: () => go({ region: g }) },
        el("i", { className: "swatch", style: `background:${TINTS[r[4]]}` }), el("span", {}, r[0]),
        el("small", {}, `${num(r[3])} communities`)))), 10));
  map.show({ seeds: [], links: [], region: -1 });
  if (fly) map.fit();
}

function renderOne(i, fly) {
  const { direct, far } = reach(i);
  const own = D.related[i];
  const others = [...direct].filter(([j]) => !own.includes(j)).map(([id, score]) => ({ id, score })).sort(byScore);
  const further = [...far].map(([id, f]) => ({ id, score: f.score, via: f.via })).sort(byScore).slice(0, 60);
  document.title = `Subreddits like r/${D.names[i]} | RedditMap`;
  out.append(
    el("h1", {}, `r/${D.names[i]}`),
    el("p", {}, "In ", el("button", { type: "button", className: "plain", onclick: () => go({ region: D.region[i] }) }, regionName(i))),
    el("div", { className: "actions" },
      el("a", { className: "go", href: redditUrl(i), target: "_blank", rel: "noopener" }, "Open on Reddit"), copyButton()),
    ...section("Closest communities", own.map((j) => () => row(j, regionName(j)))),
    ...section("Also linked to it", others.map((r) => () => row(r.id, regionName(r.id))), 10),
    ...section("One step further", further.map((r) => () => row(r.id, `Through r/${D.names[r.via]}`)), 10));
  if (!direct.size) out.append(el("p", {}, "No related communities are listed for this one. Its neighbours on the map are a good place to look."));
  else out.append(el("p", { className: "note", style: "margin-top:16px" }, "Use + to combine a community with this one, or search for another and choose Combine."));
  const links = [...own, ...others.slice(0, 15).map((r) => r.id)];
  map.show({ seeds: [i], links: links.map((j) => [i, j]), region: -1 });
  if (fly) map.fit([i, ...own.slice(0, 8)]);
}

function renderMany(fly) {
  const all = blend(seeds);
  const shared = all.filter((r) => r.direct.length + r.near.length > 1);
  const rest = all.filter((r) => r.direct.length + r.near.length === 1).slice(0, 60);
  document.title = `${names(seeds)} | RedditMap`;
  const why = (r) => r.direct.length ? `Linked to ${names(r.direct)}${r.near.length ? `; near ${names(r.near)}` : ""}` : `Near ${names(r.near)}`;
  out.append(
    el("h1", {}, "What these share"),
    el("div", { className: "chips" }, ...seeds.map((s) => el("button", { type: "button", className: "seed", "aria-label": `Remove r/${D.names[s]}`, onclick: () => go({ seeds: seeds.filter((x) => x !== s) }) }, `r/${D.names[s]}  ×`))),
    el("div", { className: "actions" }, copyButton()));
  if (!shared.length) out.append(el("p", {}, "Nothing connects these picks within two steps. Here is what sits close to each one."));
  out.append(
    ...section("Best matches", shared.slice(0, 150).map((r) => () => row(r.id, why(r))), 20),
    ...section("Close to one of them", rest.map((r) => () => row(r.id, why(r))), 10));
  const top = (shared.length ? shared : rest).slice(0, 20);
  map.show({ seeds, links: top.flatMap((r) => [...r.direct, ...r.near].map((s) => [s, r.id])), region: -1 });
  if (fly) map.fit([...seeds, ...top.slice(0, 8).map((r) => r.id)]);
}

function renderRegion(fly) {
  const [name, , , count] = D.regions[region];
  const ids = [];
  D.region.forEach((g, i) => { if (g === region) ids.push(i); });
  document.title = `${name} | RedditMap`;
  out.append(
    el("h1", {}, name),
    el("p", {}, `${num(count)} communities, largest first.`),
    ...section("In this region", ids.map((i) => () => row(i, `${D.related[i].length} related`)), 30, 60));
  map.show({ seeds: [], links: [], region });
  if (fly) map.fit(ids);
}

function copyButton() {
  const b = el("button", { type: "button", className: "plain", onclick: async () => {
    try { await navigator.clipboard.writeText(location.href); b.textContent = "Link copied"; }
    catch { b.textContent = "Copy failed. Use the address bar"; }
    setTimeout(() => { b.textContent = "Copy link"; }, 2000);
  } }, "Copy link");
  return b;
}

/* ---------- search ---------- */

let found = [], active = 0;

function search(text) {
  const t = text.trim().replace(/^(https?:\/\/)?((www|old|new)\.)?(reddit\.com)?\/?r\//i, "").replace(/[/?#].*$/, "").replace(/\s+/g, "").toLowerCase();
  if (!t) return null;
  const exact = D.byName.get(t), starts = [], has = [];
  for (let i = 0; i < D.lower.length && starts.length < 12; i++) {
    if (i === exact) continue;
    const at = D.lower[i].indexOf(t);
    if (at === 0) starts.push(i);
    else if (at > 0 && has.length < 12) has.push(i);
  }
  return [...(exact === undefined ? [] : [exact]), ...starts, ...has].slice(0, 12);
}

function showHits() {
  const r = search(q.value);
  if (!r) return closeHits();
  found = r; active = 0;
  hits.textContent = "";
  if (!r.length) hits.append(el("p", {}, "No match. Check the spelling, or it may be too small, too new or 18+."));
  r.forEach((i, n) => hits.append(el("div", { role: "option", id: `hit${n}`, onpointerdown: (e) => e.preventDefault(), onclick: () => choose(n), onpointermove: () => mark(n) },
    el("span", {}, `r/${D.names[i]}`, el("small", {}, regionName(i))),
    ...(canCombine(i) ? [el("b", { title: "Shift + Enter", onclick: (e) => { e.stopPropagation(); addSeed(i); q.blur(); } }, "+ Combine")] : []))));
  hits.hidden = false;
  q.setAttribute("aria-expanded", "true");
  if (r.length) mark(0);
}
function mark(n) {
  active = n;
  [...hits.children].forEach((c, k) => c.setAttribute("aria-selected", k === n));
  q.setAttribute("aria-activedescendant", `hit${n}`);
}
function closeHits() {
  hits.hidden = true; found = [];
  q.setAttribute("aria-expanded", "false");
  q.removeAttribute("aria-activedescendant");
}
const canCombine = (i) => seeds.length > 0 && seeds.length < MAX_SEEDS && !seeds.includes(i);
function choose(n, combine = false) {
  const i = found[n];
  if (i === undefined) return;
  if (combine && canCombine(i)) addSeed(i);
  else go({ seeds: [i] });
  q.blur();
}
q.addEventListener("input", showHits);
q.addEventListener("focus", showHits);
q.addEventListener("blur", closeHits);
q.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeHits();
  else if (e.key === "Enter") choose(active, e.shiftKey);
  else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && found.length) {
    e.preventDefault();
    mark((active + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);
    hits.children[active].scrollIntoView({ block: "nearest" });
  }
});

/* ---------- start ---------- */

try {
  D = await load();
  statusBox.textContent = "";
  map = createMap({
    data: D, gl: $("gl"), ink: $("ink"), tip: $("tip"),
    onPick: (i) => go({ seeds: [i] }, { fly: false }),
    onRegion: (g) => go({ region: g }),
  });
  q.disabled = $("random").disabled = false;
  $("zin").onclick = () => map.zoom(1.8);
  $("zout").onclick = () => map.zoom(1 / 1.8);
  $("zfit").onclick = () => map.fit();
  $("home").onclick = (e) => { if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); go({}); } };
  $("random").onclick = () => {
    // Stay among communities with enough links to be worth landing on.
    let i;
    do i = Math.floor(Math.random() * Math.min(20000, D.names.length)); while (D.related[i].length < 5);
    go({ seeds: [i] });
  };
  addEventListener("popstate", () => go(fromUrl(), { push: false }));
  go(fromUrl(), { push: false });
} catch (err) {
  console.error(err);
  statusBox.textContent = "The map didn't load. Check your connection and reload the page.";
}
