// The map: WebGL2 paints land, borders and dots; a 2D canvas on top holds labels and routes.

export const TINTS = ["#f3dc8c", "#efb9b1", "#c3dba0", "#d3c0e2", "#f2c594", "#a9dac6", "#e6e0cb"];
const DOTS = ["#94741a", "#a04a42", "#557a2c", "#6f5291", "#a1611f", "#2f7a62", "#7b7252"];
const SEA = "#8fbccb", SHORE = "#b4d5dd", BORDER = "#7d8a86", INK = "#1c2c3b", ROUTE = "#c4281f";
const LAND = 170; // how far each community's land reaches, in map units
const MAX_SCALE = 1.4;
const CLOSE_UP = 0.11; // zoom at which labels switch from regions to communities
const CELL = 200;
const rgb = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16) / 255);

const VS = `#version 300 es
in vec2 corner; in vec2 pos; in float size; in vec3 land; in vec3 dot_;
uniform vec2 centre, view; uniform float scale, dpr, mode;
out vec2 c; out vec3 col; out float r;
void main(){
  r = mode < .5 ? ${LAND}. * scale * dpr : dpr * (.45 + size * .42) * clamp(pow(scale * 24., .55), .8, 4.5);
  vec2 p = (pos - centre) * scale * dpr + corner * (r + 1.);
  c = corner * (r + 1.); col = mode < .5 ? land : dot_;
  gl_Position = vec4(p / view * 2. * vec2(1, -1), 0, 1);
}`;
// Depth is the distance to the community, so the nearest one owns each pixel and borders fall halfway.
const FS = `#version 300 es
precision highp float; in vec2 c; in vec3 col; in float r; uniform float mode; out vec4 o;
void main(){
  float d = length(c);
  if (mode < .5) { if (d > r) discard; gl_FragDepth = d / r; o = vec4(col, 1); }
  else { gl_FragDepth = 0.; float a = clamp(r + .5 - d, 0., 1.) * min(1., r); o = vec4(col * a, a); }
}`;
const QUAD_VS = `#version 300 es
in vec2 corner; void main(){ gl_Position = vec4(corner, 0, 1); }`;
const QUAD_FS = `#version 300 es
precision highp float; uniform sampler2D tex; uniform float dpr; uniform vec3 sea, shore, border; out vec4 o;
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy), m = textureSize(tex, 0) - 1; vec4 h = texelFetch(tex, p, 0);
  int s = max(1, int(dpr * .75)); float edge = 0.;
  for (int i = 0; i < 4; i++) {
    ivec2 k = i == 0 ? ivec2(s,0) : i == 1 ? ivec2(-s,0) : i == 2 ? ivec2(0,s) : ivec2(0,-s);
    edge = max(edge, step(.02, distance(texelFetch(tex, clamp(p + k, ivec2(0), m), 0), h)));
  }
  vec3 c = h.rgb;
  if (h.a < .5) {
    float near = 0.;
    for (int i = 0; i < 16; i++) { float a = float(i) * .3927;
      near = max(near, texelFetch(tex, clamp(p + ivec2(vec2(cos(a), sin(a)) * 7. * dpr), ivec2(0), m), 0).a); }
    c = mix(sea, shore, near);
  }
  o = vec4(mix(c, border, edge * .75), 1);
}`;

function painter(canvas, D) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false });
  if (!gl) return null;
  const program = (vs, fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, "corner");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "shader link failed");
    return p;
  };
  const N = D.names.length, F = 9;
  const buf = new Float32Array(N * F);
  const land = TINTS.map(rgb), dots = DOTS.map(rgb);
  for (let i = 0; i < N; i++) {
    const t = D.regions[D.region[i]][4];
    buf.set([D.x[i], D.y[i], D.size[i], ...land[t], ...dots[t]], i * F);
  }
  const main = program(VS, FS), quad = program(QUAD_VS, QUAD_FS);
  const U = (p, n) => gl.getUniformLocation(p, n);
  const u = Object.fromEntries(["centre", "view", "scale", "dpr", "mode"].map((n) => [n, U(main, n)]));
  const corner = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, corner);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const quadVao = gl.createVertexArray();
  gl.bindVertexArray(quadVao);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, buf, gl.STATIC_DRAW);
  for (const [name, n, at] of [["pos", 2, 0], ["size", 1, 2], ["land", 3, 3], ["dot_", 3, 6]]) {
    const a = gl.getAttribLocation(main, name);
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, n, gl.FLOAT, false, F * 4, at * 4);
    gl.vertexAttribDivisor(a, 1);
  }
  const tex = gl.createTexture(), depth = gl.createRenderbuffer(), fbo = gl.createFramebuffer();
  let w = 0, h = 0;
  const resize = () => {
    w = canvas.width; h = canvas.height;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  };
  return (cam, dpr) => {
    if (w !== canvas.width || h !== canvas.height) resize();
    gl.viewport(0, 0, w, h);
    const nodes = (mode) => {
      gl.useProgram(main); gl.bindVertexArray(vao);
      gl.uniform2f(u.centre, cam.x, cam.y); gl.uniform2f(u.view, w, h);
      gl.uniform1f(u.scale, cam.s); gl.uniform1f(u.dpr, dpr); gl.uniform1f(u.mode, mode);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, N);
    };
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    nodes(0);
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(quad); gl.bindVertexArray(quadVao);
    gl.uniform1f(U(quad, "dpr"), dpr);
    gl.uniform3fv(U(quad, "sea"), rgb(SEA)); gl.uniform3fv(U(quad, "shore"), rgb(SHORE)); gl.uniform3fv(U(quad, "border"), rgb(BORDER));
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    nodes(1);
  };
}

export function createMap({ data: D, gl, ink, tip, onPick, onRegion }) {
  let paint = null;
  try { paint = painter(gl, D); } catch (e) { console.error(e); }
  gl.addEventListener("webglcontextlost", (e) => { e.preventDefault(); paint = null; draw(); });
  gl.addEventListener("webglcontextrestored", () => { paint = painter(gl, D); draw(); });

  const ctx = ink.getContext("2d");
  const N = D.names.length;
  const cam = { x: 14000, y: 14000, s: 0.03 };
  let W = 1, H = 1, dpr = 1, minScale = 0.01;
  let state = { seeds: [], links: [], region: -1 };
  let hover = -1, pointed = -1, frame = 0, flight = 0;
  let regionBoxes = [];

  const grid = new Map();
  for (let i = 0; i < N; i++) {
    const k = Math.floor(D.x[i] / CELL) * 1000 + Math.floor(D.y[i] / CELL);
    (grid.get(k) || grid.set(k, []).get(k)).push(i);
  }
  // A little trimming keeps far-out islands from shrinking the opening view.
  const span = (values) => { const v = values.slice().sort((a, b) => a - b); return [v[Math.floor(v.length * 0.0005)], v[Math.floor(v.length * 0.9995)]]; };
  const [x0, x1] = span(D.x), [y0, y1] = span(D.y);

  const sx = (x) => (x - cam.x) * cam.s + W / 2;
  const sy = (y) => (y - cam.y) * cam.s + H / 2;
  const draw = () => { frame ||= requestAnimationFrame(render); };

  function render() {
    frame = 0;
    if (paint) paint(cam, dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!paint) {
      ctx.fillStyle = SEA; ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < N; i++) {
        const x = sx(D.x[i]), y = sy(D.y[i]), r = 1 + D.size[i] * 0.3;
        if (x < 0 || y < 0 || x > W || y > H) continue;
        ctx.fillStyle = TINTS[D.regions[D.region[i]][4]]; ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
    }
    const taken = [];
    const place = (x, y, w, h) => {
      if (x < 4 || y < 4 || x + w > W - 4 || y + h > H - 4) return false;
      for (const b of taken) if (x < b[0] + b[2] && x + w > b[0] && y < b[1] + b[3] && y + h > b[1]) return false;
      taken.push([x, y, w, h]);
      return true;
    };
    ctx.lineJoin = "round"; ctx.textBaseline = "middle"; ctx.textAlign = "center";
    const text = (s, x, y, fill, halo, width) => {
      ctx.strokeStyle = halo; ctx.lineWidth = width; ctx.strokeText(s, x, y);
      ctx.fillStyle = fill; ctx.fillText(s, x, y);
    };

    if (state.links.length) {
      ctx.strokeStyle = ROUTE; ctx.lineWidth = 1.6; ctx.globalAlpha = 0.65;
      ctx.beginPath();
      for (const [a, b] of state.links) {
        const ax = sx(D.x[a]), ay = sy(D.y[a]), bx = sx(D.x[b]), by = sy(D.y[b]);
        ctx.moveTo(ax, ay);
        ctx.quadraticCurveTo((ax + bx) / 2 - (by - ay) * 0.12, (ay + by) / 2 + (bx - ax) * 0.12, bx, by);
      }
      ctx.stroke(); ctx.globalAlpha = 1;
    }
    const pin = (i, r, fill) => {
      ctx.beginPath(); ctx.arc(sx(D.x[i]), sy(D.y[i]), r, 0, 7);
      ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5; ctx.stroke();
    };
    const label = (i, px, weight, force) => {
      const x = sx(D.x[i]), y = sy(D.y[i]);
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) return false;
      ctx.font = `${weight} ${px}px Overpass, Arial, sans-serif`;
      const w = ctx.measureText(D.names[i]).width + 6;
      for (const dy of force ? [-px, px, -px * 2.1, px * 2.1] : [-px * 0.95])
        if (place(x - w / 2, y + dy - px * 0.55, w, px * 1.15)) { text(D.names[i], x, y + dy + 1, INK, "#ffffffd9", 3.5); return true; }
      return false;
    };

    const linked = [...new Set(state.links.map((l) => l[1]))];
    for (const i of linked) pin(i, 4.5, INK);
    for (const i of state.seeds) pin(i, 8, ROUTE);
    if (pointed >= 0) pin(pointed, 8, INK);
    if (hover >= 0 && hover !== pointed) pin(hover, 6, INK);
    if (pointed >= 0) label(pointed, 17, 700, true);
    for (const i of state.seeds) label(i, 18, 800, true);
    for (const i of linked) label(i, 14, 600, true);

    // Region names, like countries in an atlas, until there is room for community names.
    regionBoxes = [];
    if (cam.s < CLOSE_UP) {
      D.regions.forEach(([name, x, y, count], g) => {
        const px = Math.min(30, Math.max(12, Math.sqrt(count) * (0.2 + cam.s * 6)));
        ctx.font = `700 ${px}px Alegreya, Georgia, serif`;
        const w = ctx.measureText(name).width + 10;
        const X = sx(x), Y = sy(y);
        if (!place(X - w / 2, Y - px * 0.6, w, px * 1.2)) return;
        regionBoxes.push([X - w / 2, Y - px * 0.6, w, px * 1.2, g]);
        text(name, X, Y, g === state.region ? ROUTE : INK, "#ffffffb0", 3);
      });
    } else {
      const most = Math.min(170, (W * H) / 5200);
      let shown = 0, tries = 0;
      for (let i = 0; i < N && shown < most && tries < 1500; i++) {
        const x = (D.x[i] - cam.x) * cam.s, y = (D.y[i] - cam.y) * cam.s;
        if (x < -W / 2 || x > W / 2 || y < -H / 2 || y > H / 2) continue;
        tries++;
        if (label(i, Math.min(17, 11.5 + D.size[i] * 0.45), 500, false)) shown++;
      }
    }
  }

  /* ---------- camera ---------- */
  const clampCam = () => {
    cam.s = Math.min(MAX_SCALE, Math.max(minScale, cam.s));
    cam.x = Math.min(x1, Math.max(x0, cam.x)); cam.y = Math.min(y1, Math.max(y0, cam.y));
  };
  const stop = () => { cancelAnimationFrame(flight); flight = 0; };
  function zoomAt(f, px, py) {
    const wx = (px - W / 2) / cam.s + cam.x, wy = (py - H / 2) / cam.s + cam.y;
    cam.s = Math.min(MAX_SCALE, Math.max(minScale, cam.s * f));
    cam.x = wx - (px - W / 2) / cam.s; cam.y = wy - (py - H / 2) / cam.s;
    clampCam(); draw();
  }
  function flyTo(to) {
    stop();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { Object.assign(cam, to); clampCam(); draw(); return; }
    const from = { ...cam }, start = performance.now();
    // Pull back mid-flight when the trip is long, so the reader sees where they are going.
    const hop = Math.hypot(to.x - from.x, to.y - from.y) * Math.min(from.s, to.s) / Math.max(W, H);
    const dip = Math.min(1.6, Math.max(0, hop - 0.6) * 0.7);
    const step = (now) => {
      const t = Math.min(1, (now - start) / 800), e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      cam.x = from.x + (to.x - from.x) * e; cam.y = from.y + (to.y - from.y) * e;
      cam.s = Math.max(minScale, Math.exp(Math.log(from.s) + (Math.log(to.s) - Math.log(from.s)) * e - dip * Math.sin(Math.PI * e)));
      draw();
      flight = t < 1 ? requestAnimationFrame(step) : 0;
    };
    flight = requestAnimationFrame(step);
  }
  let whole = true;
  const wholeView = () => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, s: Math.min(W / (x1 - x0), H / (y1 - y0)) * 0.94 });
  function fit(ids) {
    whole = !ids;
    if (!ids) return flyTo(wholeView());
    const xs = ids.map((i) => D.x[i]), ys = ids.map((i) => D.y[i]);
    // Large sets are trimmed so one far-off member can't stretch the view.
    const ends = (v) => { v.sort((a, b) => a - b); const c = v.length > 40 ? Math.floor(v.length * 0.04) : 0; return [v[c], v[v.length - 1 - c]]; };
    const [ax, bx] = ends(xs), [ay, by] = ends(ys);
    flyTo({ x: (ax + bx) / 2, y: (ay + by) / 2, s: Math.min(0.5, (W * 0.7) / (bx - ax + 1), (H * 0.7) / (by - ay + 1)) });
  }

  /* ---------- pointer ---------- */
  function nearest(px, py, reach) {
    const wx = (px - W / 2) / cam.s + cam.x, wy = (py - H / 2) / cam.s + cam.y;
    for (const i of [...state.seeds, ...state.links.map((l) => l[1])])
      if (Math.hypot(sx(D.x[i]) - px, sy(D.y[i]) - py) < reach) return i;
    const R = reach / cam.s;
    if (R > 900) return -1; // too far out to mean one community
    let best = -1, score = Infinity;
    for (let cx = Math.floor((wx - R) / CELL); cx <= Math.floor((wx + R) / CELL); cx++)
      for (let cy = Math.floor((wy - R) / CELL); cy <= Math.floor((wy + R) / CELL); cy++)
        for (const i of grid.get(cx * 1000 + cy) || []) {
          const d = Math.hypot(D.x[i] - wx, D.y[i] - wy);
          if (d < R && d - D.size[i] * 3 < score) { score = d - D.size[i] * 3; best = i; }
        }
    return best;
  }
  const regionAt = (px, py) => regionBoxes.find((b) => px >= b[0] && px <= b[0] + b[2] && py >= b[1] && py <= b[1] + b[3])?.[4] ?? -1;
  const at = (e) => { const r = ink.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const down = new Map();
  let moved = 0, pinch = 0;

  function setHover(i, x = 0, y = 0) {
    if (i !== hover) { hover = i; draw(); }
    tip.hidden = i < 0;
    if (i < 0) return;
    tip.textContent = "";
    const b = document.createElement("b");
    b.textContent = `r/${D.names[i]}`;
    tip.append(b, D.regions[D.region[i]][0]);
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.transform = `translate(${Math.max(4, Math.min(W - w - 4, x + 14))}px,${y + h + 24 > H ? y - h - 12 : y + 18}px)`;
  }
  ink.addEventListener("pointerdown", (e) => {
    ink.setPointerCapture(e.pointerId); stop();
    down.set(e.pointerId, at(e));
    if (down.size === 1) moved = 0;
    pinch = 0; setHover(-1);
  });
  ink.addEventListener("pointermove", (e) => {
    const p = at(e), old = down.get(e.pointerId);
    if (!old) {
      if (e.pointerType === "touch") return;
      const g = regionAt(...p), i = g >= 0 ? -1 : nearest(...p, 14);
      setHover(i, ...p);
      ink.classList.toggle("over", i >= 0 || g >= 0);
      return;
    }
    down.set(e.pointerId, p);
    moved += Math.hypot(p[0] - old[0], p[1] - old[1]);
    if (moved < 5) return;
    whole = false;
    ink.classList.add("drag");
    cam.x -= (p[0] - old[0]) / cam.s / down.size; cam.y -= (p[1] - old[1]) / cam.s / down.size;
    if (down.size === 2) {
      const [a, b] = [...down.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) zoomAt(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      pinch = d;
    }
    clampCam(); draw();
  });
  const up = (e) => {
    if (!down.delete(e.pointerId)) return;
    pinch = 0; ink.classList.remove("drag");
    if (e.type !== "pointerup" || down.size || moved >= 5) return;
    const p = at(e), g = regionAt(...p);
    if (g >= 0) return onRegion(g);
    const i = nearest(...p, e.pointerType === "touch" ? 24 : 14);
    if (i >= 0) onPick(i);
  };
  ink.addEventListener("pointerup", up);
  ink.addEventListener("pointercancel", up);
  ink.addEventListener("pointerleave", () => setHover(-1));
  ink.addEventListener("wheel", (e) => {
    e.preventDefault(); stop(); whole = false;
    const px = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
    zoomAt(Math.exp(-Math.max(-120, Math.min(120, px)) * (e.ctrlKey ? 0.01 : 0.003)), ...at(e));
  }, { passive: false });

  function resize() {
    W = ink.clientWidth || 1; H = ink.clientHeight || 1;
    dpr = Math.min(2, devicePixelRatio || 1);
    for (const c of [gl, ink]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    minScale = wholeView().s * 0.7;
    if (whole && !flight) Object.assign(cam, wholeView());
    clampCam();
    cancelAnimationFrame(frame); render();
  }
  const watcher = new ResizeObserver(resize);
  watcher.observe(ink);
  resize();
  document.fonts?.ready.then(draw);
  document.fonts?.load("700 16px Alegreya").then(draw);

  return {
    fit,
    zoom: (f) => { stop(); whole = false; zoomAt(f, W / 2, H / 2); },
    show: (s) => { state = s; pointed = -1; draw(); },
    point: (i) => { pointed = i; draw(); },
  };
}
