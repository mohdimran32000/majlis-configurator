/* The majlis: one photograph, 144 versions of it.
   Every option is a small crop that differs from the room picture only where that material is.
   The shader adds the differences: out = room + (seating - room) + (wall - room) + (metal - room). */
"use strict";
const $ = (s, r = document) => r.querySelector(s);
const W = 1344, H = 756;
const HOURS = ["morning", "golden", "night"], HOUR_NAMES = ["Morning", "Late afternoon", "Night"];
const OPT = {
  fab: { velvet: "Green velvet", linen: "Oat linen", indigo: "Indigo wool", sadu: "Red sadu" },
  wall: { plaster: "Lime plaster", gypsum: "Carved gypsum", walnut: "Walnut slats", earth: "Rammed earth" },
  metal: { brass: "Brass", bronze: "Bronze", black: "Steel" },
};
const FIRST = { fab: "velvet", wall: "plaster", metal: "brass" };           // what the room picture itself shows
const BOX = { fab: [30, 462, 1314, 692], wall: [300, 114, 1048, 494], metal: [486, 20, 858, 606] };
/* needs = the controls that change something in that close-up; the others leave the panel while it is open */
const DETAILS = {
  cushion: { name: "Cushion stitching", at: [905, 560], needs: ["fab", "light"], file: s => `cushion-${s.fab}`,
    spec: s => [["Cloth", OPT.fab[s.fab]], ["Piping", "6 mm, same cloth"], ["Top stitch", "4 mm, by hand"]] },
  screen: { name: "Screen joint", at: [190, 292], needs: ["light"], file: () => "screen",
    spec: () => [["Timber", "Teak, oiled"], ["Pattern", "Eight-point star"], ["Joints", "Pegged, no nails"]] },
  coffee: { name: "Coffee set", at: [562, 569], needs: ["metal", "light"], file: s => `coffee-${s.metal}`,
    spec: s => [["Dallah and tray", { brass: "Brushed brass", bronze: "Aged bronze", black: "Black steel" }[s.metal]], ["Cups", "Four finjan, no handle"], ["With", "Dates"]] },
};
const still = matchMedia("(prefers-reduced-motion: reduce)");
const state = { ...FIRST, light: 1 };
let view = "room", zoomAt = "coffee";

/* ---------- pictures */
const cache = new Map();
const fetchPic = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => (i.decode ? i.decode() : Promise.resolve()).catch(() => {}).then(() => ok(i)); i.onerror = () => no(new Error("could not load " + src)); i.src = src; });
const pause = ms => new Promise(r => setTimeout(r, ms));
function pic(src) {
  if (!cache.has(src)) { const p = fetchPic(src).catch(() => pause(500).then(() => fetchPic(src))).catch(() => pause(1500).then(() => fetchPic(src))); cache.set(src, p); p.catch(() => cache.delete(src)); }
  return cache.get(src);
}
const plate = L => `img/plate-${HOURS[L]}.webp`;
const crop = (g, o, L) => o === FIRST[g] ? null : `img/${g}-${o}-${HOURS[L]}.webp`;
const close = (id, s, L) => `img/detail/${DETAILS[id].file(s)}-${HOURS[L]}.webp`;

/* ---------- drawing */
const canvas = $("#view"), stage = $("#stage");
const VERT = `attribute vec2 p; varying vec2 uv; uniform float flip; void main(){ uv = p*.5+.5; if(flip>.5) uv.y = 1.-uv.y; gl_Position = vec4(p,0.,1.); }`;
const HEAD = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 uv;
const vec3 LW = vec3(.2126,.7152,.0722);
vec3 lin(vec3 c){ return c*(c*(c*.305306011+.682171111)+.012522878); }
vec3 srgb(vec3 c){ c = max(c, 0.); return max(1.055*pow(c, vec3(.4166667))-.055, 0.); }
`;
const FRAG = {
  copy: `uniform sampler2D a; void main(){ gl_FragColor = vec4(texture2D(a, uv).rgb, 1.); }`,
  compose: `uniform sampler2D a, f, w, m, r; uniform vec4 bf, bw, bm; uniform vec3 on;
    vec3 d(sampler2D t, vec4 b, vec3 base){ vec2 q = (uv-b.xy)/b.zw; if(q.x<0.||q.y<0.||q.x>1.||q.y>1.) return vec3(0.); return texture2D(t, q).rgb - base; }
    void main(){ vec3 c = texture2D(a, uv).rgb, k = texture2D(r, uv).rgb*on;
      gl_FragColor = vec4(c + d(f,bf,c)*k.r + d(w,bw,c)*k.g + d(m,bm,c)*k.b, 1.); }`,
  // between two hours: what gets darker goes first, what lights up comes after, so the lamps come on once the sun has left
  hours: `uniform sampler2D a, b; uniform float t;
    void main(){ vec3 x = lin(texture2D(a, uv).rgb), y = lin(texture2D(b, uv).rgb);
      float up = smoothstep(-.015, .05, dot(y-x, LW)), k = mix(smoothstep(0., .74, t), smoothstep(.30, 1., t), up);
      gl_FragColor = vec4(srgb(mix(x, y, k)), 1.); }`,
  // a material change runs from the screen side to the window side, softly
  wipe: `uniform sampler2D a, b; uniform float t;
    void main(){ float k = clamp(t*1.8 - uv.x*.8, 0., 1.); k = k*k*(3.-2.*k); gl_FragColor = vec4(mix(texture2D(a, uv).rgb, texture2D(b, uv).rgb, k), 1.); }`,
  // to the screen: fit, zoom, cubic enlargement, a little sharpening and grain
  show: `uniform sampler2D a, b; uniform vec2 sa, sb, c, res; uniform vec4 fit, warp, cov; uniform float z, za, zb;
    vec3 cubic(sampler2D t, vec2 q, vec2 s){
      vec2 p = q*s, c1 = floor(p-.5)+.5, f = p-c1;
      vec2 w0 = f*(-.5+f*(1.-.5*f)), w1 = 1.+f*f*(-2.5+1.5*f), w2 = f*(.5+f*(2.-1.5*f)), w3 = f*f*(-.5+.5*f), w12 = w1+w2;
      vec2 t0 = (c1-1.)/s, t3 = (c1+2.)/s, t12 = (c1+w2/w12)/s;
      vec3 o = texture2D(t, vec2(t12.x,t0.y)).rgb*w12.x*w0.y + texture2D(t, vec2(t0.x,t12.y)).rgb*w0.x*w12.y + texture2D(t, t12).rgb*w12.x*w12.y
             + texture2D(t, vec2(t3.x,t12.y)).rgb*w3.x*w12.y + texture2D(t, vec2(t12.x,t3.y)).rgb*w12.x*w3.y;
      return o/(w12.x*w0.y+w0.x*w12.y+w12.x*w12.y+w3.x*w12.y+w12.x*w3.y); }
    vec3 look(sampler2D t, vec2 q, vec2 s, float amt){
      vec2 e = .9/s; vec3 m = cubic(t, q, s);
      vec3 n = (texture2D(t,q+vec2(e.x,0.)).rgb+texture2D(t,q-vec2(e.x,0.)).rgb+texture2D(t,q+vec2(0.,e.y)).rgb+texture2D(t,q-vec2(0.,e.y)).rgb)*.25;
      return m + clamp((m-n)*amt, -.08, .08); }
    vec2 room(vec2 q){ float y = fit.z+q.y*fit.w, a1 = warp.x*warp.z, a2 = a1+warp.y-warp.x;
      y = y<a1 ? y/warp.z : (y<a2 ? y-a1+warp.x : warp.y+(y-a2)/warp.w);
      return vec2(fit.x+q.x*fit.y, y); }
    float hash(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q, q.yzx+33.33); return fract((q.x+q.y)*q.z); }
    void main(){ vec3 o = vec3(0.);
      if(z < 1.) o = look(a, room(c+(uv-c)/za), sa, .55);
      if(z > 0.) o = mix(o, look(b, cov.xy+(.5+(uv-.5)/zb)*cov.zw, sb, .2), z);
      float g = hash(uv*res)+hash(uv*res+17.7)-1.; o += g*.014*(1.-.55*dot(o, LW));
      gl_FragColor = vec4(o, 1.); }`,
};
const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, powerPreference: "low-power", preserveDrawingBuffer: true });
let P = {}, tex = new Map(), rooms, closeup, lost = false;

function program(frag) {
  const mk = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(o)); return o; };
  const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, HEAD + frag)); gl.bindAttribLocation(p, 0, "p"); gl.linkProgram(p);
  const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0; i < n; i++) { const x = gl.getActiveUniform(p, i); u[x.name] = [gl.getUniformLocation(p, x.name), x.type]; }
  return { p, u };
}
function texture(w, h, src) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  if (src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  return t;
}
function target(w, h) { const t = texture(w, h), f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w, h }; }
async function up(src) { const i = await pic(src); if (!tex.has(src)) tex.set(src, texture(0, 0, i)); return tex.get(src); }
function draw(prog, to, set) {
  const { p, u } = P[prog]; gl.useProgram(p); gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.f : null); gl.viewport(0, 0, to ? to.w : canvas.width, to ? to.h : canvas.height);
  let n = 0; set.flip = to ? 0 : 1;
  for (const k in set) { if (!u[k]) continue; const [loc, type] = u[k], v = set[k];
    if (type === gl.SAMPLER_2D) { gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, v); gl.uniform1i(loc, n++); }
    else if (type === gl.FLOAT) gl.uniform1f(loc, v); else gl["uniform" + v.length + "fv"](loc, v); }
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
/* one Layered per picture on the stage (the room, the close-up): two hours, their mix, and the last look for the wipe */
class Layered {
  constructor(w, h) { this.w = w; this.h = h; this.hour = [target(w, h), target(w, h)]; this.now = target(w, h); this.was = target(w, h); this.out = target(w, h); this.key = [null, null]; this.base = 0; this.t = 1; this.full = false; }
  hold() { if (!this.full) return; draw("copy", this.was, { a: this.t < 1 ? this.out.t : this.now.t }); this.t = 0; }
  mix(l) { draw("hours", this.now, { a: this.hour[0].t, b: this.hour[1].t, t: Math.min(1, Math.max(0, l - this.base)) }); this.full = true; if (this.t < 1) draw("wipe", this.out, { a: this.was.t, b: this.now.t, t: this.t }); }
  get tex() { return this.t < 1 ? this.out.t : this.now.t; }
}
const norm = b => [b[0] / W, b[1] / H, (b[2] - b[0]) / W, (b[3] - b[1]) / H];
/* prepares the hours a layer needs at this point of the slider (one at a stop, two in between) and returns the drawing jobs, to be run together */
async function compose(layer, light, key, job) {
  const moving = light % 1 || anim.light.t0 !== undefined, base = light % 1 ? Math.floor(light) : layer.base === light || layer.base === light - 1 ? layer.base : Math.min(light, 1), jobs = [];
  for (const i of [0, 1]) { const L = base + i, k = key(L); if ((!moving && L !== light) || (layer.base === base && layer.key[i] === k)) continue;
    jobs.push(job(L).then(f => () => { f(layer.hour[i]); layer.key[i] = k; layer.base = base; })); }
  return Promise.all(jobs);
}
const composeRoom = (s, light) => compose(rooms, light, L => [s.fab, s.wall, s.metal, L].join(), L =>
  Promise.all(["img/regions.png", plate(L), crop("fab", s.fab, L), crop("wall", s.wall, L), crop("metal", s.metal, L)].map(x => x && up(x))).then(([r, p, f, w, m]) =>
    to => draw("compose", to, { a: p, r, f: f || p, w: w || p, m: m || p, bf: norm(BOX.fab), bw: norm(BOX.wall), bm: norm(BOX.metal), on: [f ? 1 : 0, w ? 1 : 0, m ? 1 : 0] })));
async function composeClose(id, s, light) {
  const r = await compose(closeup, light, L => close(id, s, L), L => up(close(id, s, L)).then(t => to => draw("copy", to, { a: t })));
  const mine = [...tex.keys()].filter(k => k.includes("/detail/")); for (const k of mine.slice(0, Math.max(0, mine.length - 6))) { gl.deleteTexture(tex.get(k)); tex.delete(k); }
  return r;
}

/* ---------- fitting the 16:9 photograph to any window: first stretch plain ceiling and floor a little, then crop the sides, then the ceiling */
let fit = { x: 0, w: W, y: 0, h: H, kt: 1, kb: 1 };
const TOP = 118, BOT = 724;
function layout() {
  const r = stage.getBoundingClientRect(); if (!r.width) return;
  const d = Math.min(devicePixelRatio || 1, 2), w = Math.max(2, Math.round(r.width * d)), h = Math.max(2, Math.round(r.height * d));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const ar = r.width / r.height; let kt = 1, kb = 1, vw = W, vh = H;
  if (ar >= W / H) vh = W / ar;
  else { const want = Math.min(1, (W / ar - H) / 190); kt = 1 + .42 * want; kb = 1 + .7 * want; vh = TOP * kt + BOT - TOP + (H - BOT) * kb; vw = Math.min(W, vh * ar); }
  const full = TOP * kt + BOT - TOP + (H - BOT) * kb;
  fit = { x: (W - vw) / 2, w: vw, y: (full - vh) * .62, h: vh, kt, kb };
  for (const id in DETAILS) { const [x, y] = place(DETAILS[id].at); const b = $(`[data-dot="${id}"]`), m = 26 / r.width; if (b) { b.style.left = Math.min(1 - m, Math.max(m, x)) * 100 + "%"; b.style.top = y * 100 + "%"; } }
  if (!gl) { clearTimeout(layout.w); layout.w = setTimeout(flat, 60); }
  dirty = true; kick();
}
function place([x, y]) { const v = y < TOP ? y * fit.kt : y < BOT ? y - TOP + TOP * fit.kt : TOP * fit.kt + BOT - TOP + (y - BOT) * fit.kb; return [(x - fit.x) / fit.w, (v - fit.y) / fit.h]; }
function paint() {
  if (!gl || lost || !rooms.full) return;
  const blend = x => x * x * (3 - 2 * x), z = anim.zoom.v, e = blend(z), c = place(DETAILS[zoomAt].at), ar = canvas.width / canvas.height, D = 16 / 9;
  const cw = Math.min(1, ar / D), ch = Math.min(1, D / ar);
  const slow = still.matches;
  draw("show", null, { a: rooms.tex, b: closeup.tex, sa: [W, H], sb: [closeup.w, closeup.h], c, res: [canvas.width, canvas.height],
    fit: [fit.x / W, fit.w / W, fit.y / H, fit.h / H], warp: [TOP / H, BOT / H, fit.kt, fit.kb], cov: [(1 - cw) / 2, (1 - ch) / 2, cw, ch],
    z: closeup.full ? blend(Math.min(1, Math.max(0, (z - .30) / .42))) : 0, za: slow ? 1 : 1 + 2.4 * e, zb: slow ? 1 : 1.16 - .16 * e });
}

/* ---------- time */
const ease = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2, soft = x => 1 - Math.pow(1 - x, 3);
const anim = { light: { v: 1 }, zoom: { v: 0 }, wipe: { v: 1 }, wipe2: { v: 1 } };
let dirty = true, ticking = false;
function run(k, to, ms, f = ease) { const a = anim[k]; if (still.matches) ms = k === "wipe" || k === "wipe2" ? 120 : 1; return new Promise(done => { a.end?.(); Object.assign(a, { from: a.v, to, ms, f, t0: performance.now(), end: done }); kick(); }); }
function kick() { if (!ticking) { ticking = true; requestAnimationFrame(tick); } }
function tick(now) {
  let live = false;
  for (const k in anim) { const a = anim[k]; if (a.t0 === undefined) continue; const x = Math.min(1, Math.max(0, (now - a.t0) / a.ms)); a.v = a.from + (a.to - a.from) * a.f(x); dirty = true; if (x < 1) live = true; else { a.v = a.to; a.t0 = undefined; const e = a.end; a.end = undefined; e?.(); } }
  if (dirty && gl && !lost && rooms) {
    dirty = false;
    rooms.t = anim.wipe.v; closeup.t = anim.wipe2.v;
    if (rooms.key[0] || rooms.key[1]) rooms.mix(anim.light.v);
    if (view !== "room" || anim.zoom.v > 0) { if (closeup.key[0] || closeup.key[1]) closeup.mix(anim.light.v); }
    paint();
  }
  ticking = false; if (live || dirty) kick();
}

/* ---------- changing things */
let turn = 0;
async function choose(g, o) {
  if (state[g] === o) return;
  const next = { ...state, [g]: o }, mine = ++turn, box = $(`input[name="${g}"][value="${o}"]`)?.closest("label");
  state[g] = o; words();
  const slow = setTimeout(() => box?.classList.add("busy"), 160);
  try {
    if (!gl) return flat();
    const both = () => Promise.all([composeRoom(next, anim.light.v), view !== "room" ? composeClose(view, next, anim.light.v) : []]);
    await both(); const [a, b] = await both();                             // first pass waits for the files, second one is drawn at once
    if (mine !== turn) return;                                            // a newer choice has taken over and will draw everything
    if (a.length) { rooms.hold(); a.forEach(f => f()); anim.wipe.v = 0; run("wipe", 1, 480, x => x); }
    if (b.length) { closeup.hold(); b.forEach(f => f()); anim.wipe2.v = 0; run("wipe2", 1, 480, x => x); }
    dirty = true; kick();
  } catch (e) { console.warn(e.message); } finally { clearTimeout(slow); box?.classList.remove("busy"); }
  remember();
}
/* put both hours the slider now sits between on the graphics card, then move */
async function bridge(l) {
  const f = await composeRoom(state, l), g = view !== "room" ? await composeClose(view, state, l) : [];
  f.forEach(x => x()); g.forEach(x => x());
}
let wanted = 1;
async function lightTo(l, ms) {
  wanted = l; state.light = Math.round(l); words(); 
  if (!gl) return flat();
  if (!ms) { try { await bridge(l); } catch (e) { return console.warn(e.message); } if (wanted === l) { anim.light.t0 = undefined; anim.light.v = l; dirty = true; kick(); } return; }
  // walk through the whole hours one at a time, so morning to night passes through the afternoon
  while (wanted === l && Math.abs(anim.light.v - l) > 1e-4) {
    const v = anim.light.v, up = l > v, stop = up ? Math.min(l, Math.floor(v + 1e-4) + 1) : Math.max(l, Math.ceil(v - 1e-4) - 1), mid = (v + stop) / 2;
    try { await bridge(mid); } catch (e) { return console.warn(e.message); }
    if (wanted !== l) return;
    const last = stop === l; await Promise.race([run("light", stop, ms * Math.max(.35, Math.abs(stop - v)), last ? ease : x => x), new Promise(r => setTimeout(r, ms * 3))]);
  }
  remember();
}
async function open(id) {
  if (view === id) return; const from = view; view = id; row(id, true);
  const dot = $(`[data-dot="${id}"]`), slow = setTimeout(() => dot?.classList.add("busy"), 160);
  try { const f = gl ? await composeClose(id, state, anim.light.v) : []; if (view !== id) return; if (from !== "room") { closeup.hold(); anim.wipe2.v = 0; run("wipe2", 1, 420, x => x); } f.forEach(x => x()); }
  catch (e) { view = from; words(); return console.warn(e.message); } finally { clearTimeout(slow); dot?.classList.remove("busy"); }
  if (from === "room") zoomAt = id;
  $("#dots").classList.add("off"); $("#back").hidden = false; words(); $("#back").focus({ preventScroll: true, focusVisible: keys });
  if (!gl) return flat(); dirty = true; run("zoom", 1, 1150, x => x);
}
function shut() {
  if (view === "room") return; const id = view; view = "room"; row(id, false); $("#back").hidden = true; $("#dots").classList.remove("off"); words();
  $(`[data-dot="${id}"]`)?.focus({ preventScroll: true, focusVisible: keys }); if (!gl) return flat(); run("zoom", 0, 1000, x => x);
}
let keys = false; addEventListener("keydown", e => { keys = true; if (e.key === "Escape") shut(); }, true); addEventListener("pointerdown", () => { keys = false; }, true);

/* ---------- words, address and panel */
const body = document.body;
/* the panel offers only what can be seen changing */
let shown = "room";
function controls() {
  if (shown === view) return; shown = view;
  for (const g of ["fab", "wall", "metal", "light"]) $(".g-" + g).hidden = view !== "room" && !DETAILS[view].needs.includes(g);
  const form = $("#form"); form.classList.toggle("near", view !== "room"); $(".panel").scrollTop = 0;
  if (!still.matches) for (const e of [form, $(".g-details")]) e.animate?.([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(.16, 1, .3, 1)" });
}
function words() {
  controls();
  body.dataset.metal = state.metal; body.dataset.hour = HOURS[state.light];
  $('meta[name="theme-color"]').content = state.light === 2 ? "#171a1b" : "#f8f8f6";
  for (const g of ["fab", "wall"]) $(`[data-out="${g}"]`).textContent = OPT[g][state[g]];
  for (const g in OPT) { const i = $(`input[name="${g}"][value="${state[g]}"]`); if (i) i.checked = true; }
  document.querySelectorAll("#stops button").forEach((b, i) => b.setAttribute("aria-current", i === state.light));
  $("#light").setAttribute("aria-valuetext", HOUR_NAMES[state.light]);
  for (const id in DETAILS) { const d = $(`#fold-${id} dl`); if (d) d.innerHTML = DETAILS[id].spec(state).map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join(""); }
  document.querySelectorAll(".see").forEach(b => { b.hidden = view === b.dataset.see; });
  const t = `${OPT.fab[state.fab]} seating, ${OPT.wall[state.wall].toLowerCase()} wall, ${state.metal === "black" ? "black steel" : state.metal} metalwork, ${HOUR_NAMES[state.light].toLowerCase()}`;
  canvas.setAttribute("aria-label", view === "room" ? "The majlis: " + t : `${DETAILS[view].name}, close up: ` + t);
  clearTimeout(words.w); words.w = setTimeout(() => { $("#say").textContent = t; }, 700);
}
function remember() { try { history.replaceState(null, "", "#" + [state.fab, state.wall, state.metal, HOURS[state.light]].join("-")); } catch {} }
function recall() { for (const w of location.hash.slice(1).split("-")) { for (const g in OPT) if (Object.hasOwn(OPT[g], w)) state[g] = w; if (HOURS.includes(w)) state.light = HOURS.indexOf(w); } }
function row(id, on) { for (const k in DETAILS) { const b = $(`#row-${k}`); if (!b) continue; const yes = k === id && on; b.setAttribute("aria-expanded", yes); $(`#fold-${k}`).classList.toggle("open", yes); } }

function build() {
  for (const g of ["fab", "wall"]) $(`[data-group="${g}"]`).innerHTML = Object.entries(OPT[g]).map(([k, n]) => `<label title="${n}"><input type="radio" name="${g}" value="${k}" aria-label="${n}"><img src="img/sw/${k}.webp" alt="" width="88" height="88"></label>`).join("");
  $('[data-group="metal"]').innerHTML = Object.entries(OPT.metal).map(([k, n]) => `<label class="${k}"><input type="radio" name="metal" value="${k}"><span><i></i>${n}</span></label>`).join("");
  $("#stops").innerHTML = HOUR_NAMES.map((n, i) => `<button type="button" data-l="${i}" tabindex="-1">${n}</button>`).join("");
  $("#details").innerHTML = Object.entries(DETAILS).map(([k, d]) => `<div class="row"><button type="button" id="row-${k}" aria-expanded="false" aria-controls="fold-${k}">${d.name}<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button><div class="fold" id="fold-${k}"><div><dl></dl><button type="button" class="see" data-see="${k}">See it up close</button></div></div></div>`).join("");
  $("#dots").innerHTML = Object.entries(DETAILS).map(([k, d]) => `<button type="button" class="dot" data-dot="${k}" aria-label="${d.name}, see it up close"><span>${d.name}</span></button>`).join("");
  $("#form").addEventListener("change", e => { if (OPT[e.target.name]) choose(e.target.name, e.target.value); });
  $("#form").addEventListener("submit", e => e.preventDefault());
  const s = $("#light"); let drag = false;
  const settle = () => { drag = false; const l = Math.round(+s.value); glide(s, l); lightTo(l, 700); };
  s.addEventListener("pointerdown", () => { drag = true; });
  s.addEventListener("input", () => { cancelAnimationFrame(glide.id); if (drag) lightTo(+s.value, 0); });
  s.addEventListener("change", settle);
  s.addEventListener("keydown", e => { const step = { ArrowRight: 1, ArrowUp: 1, PageUp: 1, ArrowLeft: -1, ArrowDown: -1, PageDown: -1 }[e.key], to = e.key === "Home" ? 0 : e.key === "End" ? 2 : step ? Math.min(2, Math.max(0, state.light + step)) : null; if (to === null) return; e.preventDefault(); glide(s, to); lightTo(to, 1100); });
  $("#stops").addEventListener("click", e => { const b = e.target.closest("button"); if (b) { glide(s, +b.dataset.l); lightTo(+b.dataset.l, 1300); } });
  $("#details").addEventListener("click", e => { const a = e.target.closest(".row > button"), b = e.target.closest(".see"); if (b) open(b.dataset.see); else if (a) row(a.id.slice(4), a.getAttribute("aria-expanded") !== "true"); });
  $("#dots").addEventListener("click", e => { const b = e.target.closest(".dot"); if (b) open(b.dataset.dot); });
  $("#dots").addEventListener("pointerover", e => { const b = e.target.closest(".dot"); if (b) pic(close(b.dataset.dot, state, state.light)).catch(() => {}); });
  $("#back").addEventListener("click", shut);
}
function glide(s, to) { cancelAnimationFrame(glide.id); const a = +s.value, t0 = performance.now(), d = still.matches ? 1 : 420; const f = n => { const x = Math.min(1, Math.max(0, (n - t0) / d)); s.value = a + (to - a) * soft(x); if (x < 1) glide.id = requestAnimationFrame(f); }; glide.id = requestAnimationFrame(f); }

/* ---------- no WebGL: the same sum on the processor, without the moves */
async function flat() {
  const L = state.light, c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d", { willReadFrequently: true });
  const read = async (src, b) => { x.clearRect(0, 0, W, H); x.drawImage(await pic(src), ...(b ? [b[0], b[1]] : [0, 0])); return x.getImageData(0, 0, W, H); };
  const o = await read(plate(L)), base = o.data.slice(), r = (await read("img/regions.png")).data;
  let i = 0; for (const g of ["fab", "wall", "metal"]) { const s = crop(g, state[g], L), b = BOX[g]; if (s) { const d = (await read(s, b)).data; for (let y = b[1]; y < b[3]; y++) for (let q = (y * W + b[0]) * 4, e = (y * W + b[2]) * 4; q < e; q += 4) { const k = r[q + i] / 255; if (k) for (let n = 0; n < 3; n++) o.data[q + n] += (d[q + n] - base[q + n]) * k; } } i++; }
  x.putImageData(o, 0, 0); const v = canvas.getContext("2d"); fit.kt = fit.kb = 1; const ar = canvas.width / canvas.height, w = Math.min(W, H * ar), h = w / ar;
  if (view === "room") v.drawImage(c, (W - w) / 2, (H - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
  else { const p = await pic(close(view, state, L)), k = p.naturalWidth / W; v.drawImage(p, (W - w) / 2 * k, (H - h) / 2 * k, w * k, h * k, 0, 0, canvas.width, canvas.height); }
  remember();
}

/* ---------- start */
function setup() {
  tex = new Map(); for (const k in FRAG) P[k] = program(FRAG[k]);
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); rooms = new Layered(W, H); closeup = new Layered(1920, 1080);
}
async function start() {
  recall(); build(); $("#light").value = state.light; wanted = anim.light.v = state.light; words();
  if (gl) {
    setup();
    canvas.addEventListener("webglcontextlost", e => { e.preventDefault(); lost = true; });
    canvas.addEventListener("webglcontextrestored", async () => { setup(); lost = false; await bridge(anim.light.v); dirty = true; kick(); });
  }
  new ResizeObserver(layout).observe(stage); layout();
  if (gl) {
    const first = await composeRoom(state, state.light).catch(() => { Object.assign(state, FIRST); words(); return composeRoom(state, state.light); }).catch(() => []);
    first.forEach(f => f()); dirty = true; kick();
  }
  body.classList.add("ready");
  // the rest, quietly: this hour first, then the others, then the three close-ups as they stand
  const rest = [state.light, ...[0, 1, 2].filter(l => l !== state.light)].flatMap(L => [plate(L), ...Object.keys(OPT).flatMap(g => Object.keys(OPT[g]).map(o => crop(g, o, L)).filter(Boolean))]);
  const lane = async q => { while (q.length) await pic(q.shift()).catch(() => {}); };
  await Promise.all([lane(rest), lane(rest), lane(rest)]);
  const near = Object.keys(DETAILS).map(k => close(k, state, state.light)); if (!navigator.connection?.saveData) await lane(near);
  body.dataset.loaded = "1";
}
start();
