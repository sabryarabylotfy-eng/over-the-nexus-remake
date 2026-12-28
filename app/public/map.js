// Crash Town, South Gate - the game's own map, drawn live.
//
// The map used to be one pre-rendered picture scrolled under a player held at the
// centre of the screen. It is now the map's own mesh and its own textures, drawn
// every frame with a camera that follows the player, so the edge of the map is
// never on screen and a person behind a building is hidden by it.
//
// Everything drawn here comes out of the ROM: the mesh and textures through
// tools/map/export_mesh.py (apicula's decode of RPG3D_MAP/crs01.lznsbmd), the
// people from RPG3D, the lines from this map's own text file.
const canvas = document.getElementById('map-canvas');
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });   // we supersample ourselves, and a multisampled canvas cannot be blitted into
const W = canvas.width, H = canvas.height;

const CAM = { fov: 44, dist: 78, height: 50, aim: 6, follow: 0.18 };
// Which map this page shows: /map.html?map=bad01. The map's own id is its ROM file
// name, and every file below is named after it.
const MAP = (new URLSearchParams(location.search).get('map') || 'crs01').replace(/[^a-z0-9_]/gi, '');
const FOG = [0.02, 0.027, 0.047];
// What a map is lit by. The game bakes its own shading into the vertex colours and
// textures, so this is not a lighting model of our invention: it decides which way
// the sun points, how dark a shadowed surface goes, and how the whole place is
// graded. A map may carry its own in its npcs json; anything it does not name
// stays as the outdoor maps have always looked.
const LIGHT = {
  sun: [-0.45, 0.8, 0.4],       // the still render's own sun
  tint: [1, 1, 1],              // colour grade over the whole map
  ambient: 0.72,                // how bright a surface in shadow stays
  fog: FOG,
  shadow: true,                 // does the sun cast into this map at all
  cull: true,                   // back faces dropped: a room seen from inside needs them
  exposure: 1.0,                // display gain on the map's own colours; not light
};
// Time of day is a setting per map, not a cycle: a place sits at the hour the
// story puts it at. Each entry is a grade, not a re-render - the geometry and the
// textures are the game's own either way.
const TIMES = {
  day:   { tint: [1, 1, 1],            ambient: 0.72, fog: [0.02, 0.027, 0.047] },
  dusk:  { tint: [1.06, 0.93, 0.82],   ambient: 0.60, fog: [0.10, 0.07, 0.07] },
  night: { tint: [0.62, 0.70, 0.95],   ambient: 0.45, fog: [0.01, 0.015, 0.035] },
  indoor:{ tint: [1.0, 0.97, 0.92],    ambient: 1.0,  fog: [0.05, 0.045, 0.04], shadow: false },
};
const FLAT = /[?&]flat=1/.test(location.search);   // comparison shot only
const ONLY = new URLSearchParams(location.search).get('prim');   // one prim, for a shot

let walk = null, npcs = [], npcDoc = null, mesh = null, ready = false;
let player = { x: 0, z: 0, speed: 9.0 };
let camAt = { x: 0, z: 0 };
let keys = new Set();
let talk = null;

/* ── matrices ─────────────────────────────────────────────── */
function perspective(fovyDeg, aspect, near, far) {
  const f = 1 / Math.tan(fovyDeg * Math.PI / 360), nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}
function lookAt(eye, target, up) {
  const z = norm(sub(eye, target)), x = norm(cross(up, z)), y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
    -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
}
function mul(a, b) {                      // column-major a * b
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

function ortho(l, r, b, t, n, f) {
  return new Float32Array([2 / (r - l), 0, 0, 0, 0, 2 / (t - b), 0, 0, 0, 0, -2 / (f - n), 0,
    -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1]);
}
// The still render's own light, unchanged: a sun at (-0.45, 0.8, 0.4), with the
// shadow map covering the whole map at 0.75 of its largest side.
function lightMatrix(min, max, sunDir) {
  const c = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const size = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  const L = norm(sunDir || LIGHT.sun);
  const eye = [c[0] - L[0] * size * 2, c[1] - L[1] * size * 2, c[2] - L[2] * size * 2];
  const half = size * 0.75;
  return mul(ortho(-half, half, -half, half, 1, size * 5), lookAt(eye, c, [0, 1, 0]));
}

/* ── shaders ──────────────────────────────────────────────── */
const VS = `#version 300 es
in vec3 aPos; in vec2 aUV; in vec4 aCol;
uniform mat4 uVP; uniform mat4 uLightVP; uniform mat4 uModel; uniform vec3 uEye;
out vec2 vUV; out vec4 vCol; out float vDist; out vec4 vShadow; out vec3 vWorld;
void main() {
  // the map is drawn where it stands, with no model matrix at all; a person is
  // placed and turned by uModel, so the same program draws both
  vec4 p = uModel * vec4(aPos, 1.0);
  vUV = aUV; vCol = aCol; vDist = distance(p.xyz, uEye); vWorld = p.xyz;
  vShadow = uLightVP * p;
  gl_Position = uVP * p;
}`;
const FS = `#version 300 es
precision mediump float;
in vec2 vUV; in vec4 vCol; in float vDist; in vec4 vShadow; in vec3 vWorld;
uniform sampler2D uTex; uniform sampler2D uNormalMap; uniform sampler2D uShadowMap;
uniform sampler2D uCharShadow; uniform mat4 uCharVP; uniform float uCharOn;
uniform float uHasNormal;
uniform vec3 uFog; uniform float uFogNear; uniform float uFogFar; uniform float uShadowOn;
uniform vec3 uTint; uniform float uAmbient; uniform float uExposure;
out vec4 outColor;
float shade(vec4 sp) {
  vec3 p = sp.xyz / sp.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) return 1.0;
  // four taps, so an edge is a soft line and not a staircase
  vec2 t = vec2(1.0 / 2048.0, 1.0 / 2048.0) * 1.5;
  float d = 0.25 * (texture(uShadowMap, p.xy + vec2(-t.x, -t.y)).r + texture(uShadowMap, p.xy + vec2(t.x, -t.y)).r
                  + texture(uShadowMap, p.xy + vec2(-t.x, t.y)).r + texture(uShadowMap, p.xy + vec2(t.x, t.y)).r);
  return (p.z - 0.0022 > d) ? 0.0 : 1.0;    // 0 = in shadow; uAmbient decides how dark
}
// The map's own shadow map covers the whole map, so its depth bias has to be
// generous and a person standing on the ground is swallowed by it. The one 3D
// person therefore casts into a second, tight map of his own - a dozen units
// around where he stands - which is what puts a real contact shadow under his
// feet instead of a painted blob.
float charShade() {
  vec4 sp = uCharVP * vec4(vWorld, 1.0);
  vec3 p = sp.xyz / sp.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) return 1.0;
  float d = texture(uCharShadow, p.xy).r;
  return (p.z - 0.002 > d) ? 0.55 : 1.0;
}
void main() {
  vec4 t = texture(uTex, vUV);
  if (t.a < 0.5) discard;
  // in shadow a surface falls to uAmbient of its own colour, not to black: an
  // interior with no sun keeps its form instead of going dark
  vec3 c = t.rgb * vCol.rgb * uTint * mix(1.0, mix(uAmbient, 1.0, shade(vShadow)), uShadowOn) * uExposure;
  if (uCharOn > 0.5) c *= charShade();
  if (uHasNormal > 0.5) {
    // the relief the upscaled texture carries, bent by the same sun the shadows use
    vec3 n = normalize(texture(uNormalMap, vUV).xyz * 2.0 - 1.0);
    vec3 T = normalize(dFdx(vWorld)); vec3 B = normalize(dFdy(vWorld));
    vec3 N = normalize(cross(T, B));
    vec3 bent = normalize(T * n.x + B * n.y + N * n.z);
    vec3 L = normalize(vec3(-0.45, 0.8, 0.4));
    // flat relief must come out at exactly the brightness it had before, so the
    // only thing the normal map changes is the angle
    float base = max(dot(N, L), 0.25);
    c *= mix(1.0, clamp(dot(bent, L) / base, 0.55, 1.45), 0.7);
  }
  float f = clamp((vDist - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0);
  outColor = vec4(mix(c, uFog, f), 1.0);
}`;
const SVS = `#version 300 es
in vec2 aCorner;
uniform mat4 uVP; uniform mat4 uLightVP; uniform vec3 uEye;
uniform vec3 uCentre; uniform vec2 uSize; uniform vec3 uRight; uniform vec3 uUp;
out vec2 vUV; out float vDist; out vec4 vShadow;
void main() {
  vec3 p = uCentre + uRight * (aCorner.x - 0.5) * uSize.x + uUp * (0.5 - aCorner.y) * uSize.y;
  vUV = vec2(aCorner.x, aCorner.y);
  vDist = distance(p, uEye);
  vShadow = uLightVP * vec4(uCentre + uRight * (aCorner.x - 0.5) * uSize.x, 1.0);
  gl_Position = uVP * vec4(p, 1.0);
}`;
const SFS = `#version 300 es
precision mediump float;
in vec2 vUV; in float vDist; in vec4 vShadow;
uniform sampler2D uTex; uniform sampler2D uShadowMap;
uniform vec3 uFog; uniform float uFogNear; uniform float uFogFar; uniform float uShadowOn;
uniform vec3 uTint; uniform float uAmbient;
out vec4 outColor;
float shade(vec4 sp) {
  vec3 p = sp.xyz / sp.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) return 1.0;
  vec2 t = vec2(1.0 / 2048.0, 1.0 / 2048.0) * 1.5;
  float d = 0.25 * (texture(uShadowMap, p.xy + vec2(-t.x, -t.y)).r + texture(uShadowMap, p.xy + vec2(t.x, -t.y)).r
                  + texture(uShadowMap, p.xy + vec2(-t.x, t.y)).r + texture(uShadowMap, p.xy + vec2(t.x, t.y)).r);
  return (p.z - 0.004 > d) ? 0.0 : 1.0;
}
void main() {
  vec4 t = texture(uTex, vUV);
  if (t.a < 0.45) discard;
  vec3 c = t.rgb * uTint * mix(1.0, mix(uAmbient, 1.0, shade(vShadow)), uShadowOn);
  float f = clamp((vDist - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0);
  outColor = vec4(mix(c, uFog, f), t.a);
}`;

const DVS = `#version 300 es
in vec3 aPos;
uniform mat4 uLightVP; uniform mat4 uModel;
void main() { gl_Position = uLightVP * uModel * vec4(aPos, 1.0); }`;
const DFS = `#version 300 es
precision mediump float;
void main() {}`;

function program(vs, fs, attribs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const loc = {};
  for (const a of attribs) loc[a] = gl.getAttribLocation(p, a);
  for (const u of ['uVP', 'uLightVP', 'uEye', 'uTex', 'uNormalMap', 'uHasNormal', 'uShadowMap', 'uFog', 'uFogNear', 'uFogFar', 'uShadowOn', 'uCentre', 'uSize', 'uRight', 'uUp', 'uModel', 'uTint', 'uAmbient', 'uExposure',
    'uCharShadow', 'uCharVP', 'uCharOn']) {
    const l = gl.getUniformLocation(p, u);
    if (l) loc[u] = l;
  }
  return { p, loc };
}

let mapProg, spriteProg, shadowProg, quadBuf;
let shadowFB = null, shadowTex = null, lightVP = null;
let sceneFB = null, sceneTex = null;
const SHADOW = 2048;
const SS = 2;                       // draw at twice the size, then downsample
const textures = {};

function makeTexture(img) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}

/* ── boot ─────────────────────────────────────────────────── */
Promise.all([
  fetch(`/map/${MAP}-walk.json`).then(r => r.json()),
  fetch(`/map/${MAP}-npcs.json`).then(r => r.json()),
  fetch(`/map/${MAP}-mesh.json`).then(r => r.json()),
  fetch(`/map/${MAP}-mesh.bin`).then(r => r.arrayBuffer()),
]).then(async ([w, n, header, buf]) => {
  walk = w; npcs = n.npcs || []; npcDoc = n;
  // each person stands on the floor under them, from the map's own ground grid
  for (const p of npcs) p.y = groundAt(p.x, p.z);
  // A map with nobody standing in it says so, in that map's own words, instead of
  // claiming the remake placed characters here.
  const noteChars = document.getElementById('map-note-chars');
  if (noteChars) {
    noteChars.textContent = npcs.length
      ? "Character positions on this map are placed by the remake, not taken from the game's scripts. The models and the dialogue are the game's own."
      : (n.note || 'No townsfolk are placed in this map.');
  }
  // a map can set its own camera: how far back and how high suit one map's
  // streets do not suit another's, so the numbers live with the map
  if (n.cam) {
    if (typeof n.cam.dist === 'number') CAM.dist = n.cam.dist;
    if (typeof n.cam.height === 'number') CAM.height = n.cam.height;
    if (typeof n.cam.aim === 'number') CAM.aim = n.cam.aim;
  }
  // a shot can move the camera without editing the map's own numbers
  for (const k of ['dist', 'height', 'aim', 'climb']) {
    const q = new URLSearchParams(location.search).get(k);
    if (q !== null && !isNaN(+q)) CAM[k] = +q;
  }
  // the map's own light: a time of day preset, then whatever it names itself
  const timeName = (n.time || 'day').toLowerCase();
  const preset = TIMES[timeName] || TIMES.day;
  if (preset.tint) LIGHT.tint = preset.tint.slice();
  if (typeof preset.ambient === 'number') LIGHT.ambient = preset.ambient;
  if (preset.fog) LIGHT.fog = preset.fog.slice();
  if (preset.shadow === false) LIGHT.shadow = false;
  if (typeof preset.exposure === 'number') LIGHT.exposure = preset.exposure;
  if (n.light) {
    if (Array.isArray(n.light.sun)) LIGHT.sun = n.light.sun.slice();
    if (Array.isArray(n.light.tint)) LIGHT.tint = n.light.tint.slice();
    if (typeof n.light.ambient === 'number') LIGHT.ambient = n.light.ambient;
    if (Array.isArray(n.light.fog)) LIGHT.fog = n.light.fog.slice();
    if (n.light.shadow === false) LIGHT.shadow = false;
    if (n.light.cull === false) LIGHT.cull = false;
    if (typeof n.light.exposure === 'number') LIGHT.exposure = n.light.exposure;
  }
  window.__light = () => ({ time: timeName, sun: LIGHT.sun, tint: LIGHT.tint, ambient: LIGHT.ambient, fog: LIGHT.fog, shadow: LIGHT.shadow, cull: LIGHT.cull, exposure: LIGHT.exposure, bbox: [header.bboxMin, header.bboxMax], verts: header.vertexCount, prims: header.prims.length });

  const title = document.querySelector('.mh-title');
  // the place name comes from the map's own data; a map with none shows none
  if (title) {
    if (n.title) title.textContent = n.title;
    else title.style.display = 'none';
  }
  // The tab used to read "Crash Town" on every map, because map.html had it written
  // into the title tag. It now carries the map's own name, or the game's own map id
  // where the game does not name the map - an id is not a name we made up.
  document.title = n.title ? 'Over the Nexus \u2014 ' + n.title : 'Over the Nexus \u2014 ' + MAP;
  const start = findStart();
  player.x = start.x; player.z = start.z;
  camAt.x = player.x; camAt.z = player.z;

  // the mesh: a small header, then interleaved vertices, then 32-bit indices
  const dv = new DataView(buf);
  const headerLen = dv.getUint32(0, true), stride = dv.getUint32(4, true);
  const vcount = header.vertexCount, icount = header.indexCount;
  const vByteStart = 8 + headerLen;
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(buf, vByteStart, vcount * stride), gl.STATIC_DRAW);
  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(buf, vByteStart + vcount * stride, icount), gl.STATIC_DRAW);
  mesh = { vbo, ibo, stride, icount, prims: header.prims };

  mapProg = program(VS, FS, ['aPos', 'aUV', 'aCol']);
  spriteProg = program(SVS, SFS, ['aCorner']);
  shadowProg = program(DVS, DFS, ['aPos']);
  lightVP = lightMatrix(header.bboxMin, header.bboxMax, LIGHT.sun);

  // the shadow map: the same sun the still render used, drawn once per frame from
  // the light's point of view, then read back in both drawing passes
  shadowTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, shadowTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, SHADOW, SHADOW, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  // the frame is drawn at SS times the canvas and resolved down, which is the same
  // supersampling the still render used: real anti-aliasing, no invented pixels
  sceneTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, sceneTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W * SS, H * SS, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  sceneFB = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFB);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sceneTex, 0);
  const depthRB = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, depthRB);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, W * SS, H * SS);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRB);
  const sceneStatus = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  console.log('scene fbo: 0x' + sceneStatus.toString(16), 'err', gl.getError());
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  shadowFB = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFB);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  const fbStatus = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (fbStatus !== gl.FRAMEBUFFER_COMPLETE) console.error('shadow framebuffer incomplete: 0x' + fbStatus.toString(16));
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  window.__shadowInfo = () => ({
    complete: fbStatus === gl.FRAMEBUFFER_COMPLETE,
    err: gl.getError(),
    lightVP: Array.from(lightVP || []),
    hasSampler: !!mapProg.loc.uShadowMap,
  });
  quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);

  // The game's own pixels, at native size. The relief comes from a normal map made
  // out of those same pixels, so nothing is upscaled and nothing is invented. The
  // upscaled set is still in the build behind ?hd=1, off, because it lost the floor.
  const texNames = header.textures;
  const HD = /[?&]hd=1/.test(location.search);
  // The upscaled set exists for one map. Asking for it on a map that has none used to
  // reject the whole load and report "The map did not load: undefined", so hd is tried
  // as a set: all of it or none of it, and the map falls back to the game's own pixels
  // instead of failing. A missing texture in the standard set now says which one.
  let imgs = null;
  if (HD) {
    try { imgs = await Promise.all(texNames.map(nm => loadImage('/map/tex-hd/' + nm))); }
    catch (e) { imgs = null; }
  }
  if (!imgs) {
    imgs = await Promise.all(texNames.map((nm) =>
      loadImage('/map/tex/' + nm).catch(() => {
        throw new Error('texture ' + nm + ' is missing from /map/tex/');
      })));
  }
  // A normal map is a nicety, not a requirement: a map that has not been through
  // the upscale pass has none, and a missing one must leave the map drawing its
  // own texture rather than refusing to open at all.
  const normals = HD ? [] : await Promise.all(texNames.map((nm) =>
    loadImage('/map/texn/' + nm.replace('.png', '-n.png')).catch(() => null)));
  texNames.forEach((nm, i) => {
    textures[nm] = makeTexture(imgs[i]);
    if (!HD && normals[i]) textures[nm + ':n'] = makeTexture(normals[i]);
  });
  for (const npc of npcs) npc.img = await loadImage(`/map/${npc.model}.png`);
  playerImg = await loadImage('/map/player.png');

  // Every person in the map stands on the game's own model, not on a picture.
  // The mesh is the game's, skinned to the game's own skeleton by
  // tools/map/pose_char.py; each one is drawn with the map's program, the map's
  // sun and the map's shadow map, so they stand in the same light as the ground
  // they are on.
  try {
    // His textures are the game's own, upscaled 4x by the same model the map's
    // textures went through, with a normal map made from the upscaled pixels so
    // the relief is the texture's own detail and nothing else. The originals stay
    // in /map/tex for anything that wants them.
    // His textures come from the same place the townsfolk's do, so there is one
    // copy of them and the batch that builds the characters builds his too.
    // His mesh comes from the same batch as the townsfolk's, so his arms hang
    // the way theirs do: the old hand-posed file held his elbows 4.9 units out
    // where the batch's build holds them at 2.5, and he read as a model with his
    // arms off his body next to people standing normally.
    charMesh = await loadCharMesh('player01', {
      mesh: '/map/chars/player01/player01-mesh',
      tex: ['/map/chars/player01/tex-hd/', '/map/chars/player01/tex/'],
      nrm: '/map/chars/player01/texn/' });
    charTex = charMesh.tex;

    // his own shadow map: the same sun, aimed at the dozen units around him
    charShadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, charShadowTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, CHAR_SHADOW, CHAR_SHADOW, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    charShadowFB = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, charShadowFB);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, charShadowTex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    const cs = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (cs !== gl.FRAMEBUFFER_COMPLETE) console.error('character shadow framebuffer incomplete: 0x' + cs.toString(16));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  } catch (e) { console.warn('no 3D character:', e.message); }

  // The townsfolk stand on the game's own models too, one mesh each, from the
  // batch that ran the protagonist's pipeline over the whole set. A model the
  // batch has not reached yet keeps its picture, so a map still opens while the
  // rest are being made.
  await Promise.all(npcs.map(async (npc) => {
    try {
      npc.mesh = await loadCharMesh(npc.model, {
        mesh: `/map/chars/${npc.model}/${npc.model}-mesh`,
        tex: [`/map/chars/${npc.model}/tex-hd/`, `/map/chars/${npc.model}/tex/`],
        nrm: `/map/chars/${npc.model}/texn/` });
    } catch (e) { npc.mesh = null; }
  }));

  ready = true;
  requestAnimationFrame(loop);
}).catch((e) => {
  const box = document.getElementById('map-dialogue');
  box.hidden = false;
  box.textContent = 'The map did not load: ' + e.message;
});

let playerImg = null;
let charMesh = null, charTex = {}, charLightVP = null, charShadowFB = null, charShadowTex = null;
const CHAR_SHADOW = 1024, CHAR_HALF = 13;   // how much ground the person's own map covers

/* ── the walk grid, from the map's own floor ──────────────── */
// Where he stands when the map opens: the walkable cell nearest the middle of the
// map. The camera looks north and pulls itself in when a wall is behind him, so a
// tight spot is handled by the camera, not by moving him.
function findStart() {
  // A map can name its own opening spot, for maps whose middle sits inside a
  // building; otherwise he starts on the walkable cell nearest the middle.
  if (npcDoc && npcDoc.start && typeof npcDoc.start.x === 'number') {
    return { x: npcDoc.start.x, z: npcDoc.start.z };
  }
  const n = walk.n;
  for (let r = Math.floor(n / 2); r < n; r++) {
    for (let c = Math.floor(n / 2); c < n; c++) {
      if (walk.walk[r][c]) return cellCentre(c, r);
    }
  }
  return cellCentre(0, 0);
}

function cellCentre(c, r) {
  const [x0, z0] = walk.min, [x1, z1] = walk.max;
  return { x: x0 + (c + 0.5) * (x1 - x0) / walk.n, z: z0 + (r + 0.5) * (z1 - z0) / walk.n };
}
// How high the map's own floor is under a point. The camera and the people are placed on
// this, not on world zero: the maps do not share a floor (crs01 sits at -2, pop03 at -48.8),
// so an absolute camera height put the camera far higher over some maps than others.
function groundAt(x, z) {
  if (!walk || !walk.ground) return 0;
  const [x0, z0] = walk.min, [x1, z1] = walk.max;
  const c = Math.floor((x - x0) / (x1 - x0) * walk.n);
  const r = Math.floor((z - z0) / (z1 - z0) * walk.n);
  if (r < 0 || c < 0 || r >= walk.n || c >= walk.n) return 0;
  const g = walk.ground[r][c];
  return (typeof g === 'number' && g > -9000) ? g : 0;
}

function walkableAt(x, z) {
  const [x0, z0] = walk.min, [x1, z1] = walk.max;
  const c = Math.floor((x - x0) / (x1 - x0) * walk.n);
  const r = Math.floor((z - z0) / (z1 - z0) * walk.n);
  if (r < 0 || c < 0 || r >= walk.n || c >= walk.n) return false;
  return !!walk.walk[r][c];
}

/* ── frame ────────────────────────────────────────────────── */
let last = 0;
function loop(t) {
  const dt = Math.min(0.05, (t - last) / 1000 || 0); last = t;
  if (!talk) {
    let dx = 0, dz = 0;
    if (keys.has('ArrowUp') || keys.has('w')) dz -= 1;
    if (keys.has('ArrowDown') || keys.has('s')) dz += 1;
    if (keys.has('ArrowLeft') || keys.has('a')) dx -= 1;
    if (keys.has('ArrowRight') || keys.has('d')) dx += 1;
    const len = Math.hypot(dx, dz);
    if (len > 0) {
      const step = player.speed * dt;
      const nx = player.x + dx / len * step, nz = player.z + dz / len * step;
      if (walkableAt(nx, player.z)) player.x = nx;
      if (walkableAt(player.x, nz)) player.z = nz;
    }
  }
  animate(dt);
  // the camera trails him, so it never snaps and never shows the map's edge
  camAt.x += (player.x - camAt.x) * Math.min(1, CAM.follow + dt * 6);
  camAt.z += (player.z - camAt.z) * Math.min(1, CAM.follow + dt * 6);
  draw();
  hud(nearest());
  requestAnimationFrame(loop);
}


// Is this spot on ground he can stand on? Used to keep the camera out of walls.
function walkableAt(x, z) {
  const n = walk.n;
  const c = Math.floor((x - walk.min[0]) / (walk.max[0] - walk.min[0]) * n);
  const r = Math.floor((z - walk.min[1]) / (walk.max[1] - walk.min[1]) * n);
  if (r < 0 || c < 0 || r >= n || c >= n) return false;
  return !!walk.walk[r][c];
}

// How far the camera can sit behind him before it would be inside a wall.
// The camera looks north, so it only needs to check the line it retreats along.
function camBack() {
  for (let t = 0.2; t <= 1.0001; t += 0.05) {
    if (!walkableAt(camAt.x, camAt.z + CAM.dist * t)) {
      return Math.max(22, CAM.dist * (t - 0.05));
    }
  }
  return CAM.dist;
}

function camera() {
  // When a wall behind him cuts the camera's distance, the camera climbs instead of
  // closing in: it keeps roughly the same distance from him and looks further down, so
  // he stays the same size in frame instead of filling it. bad03, crs04 and pop03 opened
  // as a close-up of his back because the cell behind the camera was not walkable.
  const back = camBack();
  const cut = Math.max(0, CAM.dist - back);
  const climb = CAM.climb === undefined ? 0.25 : CAM.climb;
  const gy = groundAt(camAt.x, camAt.z);
  // the camera looks at the player's own floor, not at the ground under the camera:
  // where those differ, he sat off-centre in the frame
  const py = groundAt(player.x, player.z);
  const eye = [camAt.x, gy + CAM.height + cut * climb, camAt.z + back];
  const target = [camAt.x, py + CAM.aim, camAt.z];
  const up = [0, 1, 0];
  const view = lookAt(eye, target, up);
  const proj = perspective(CAM.fov, W / H, 1, 1400);
  const right = norm(cross(sub(target, eye), up));
  const upv = norm(cross(right, sub(target, eye)));
  return { eye, vp: mul(proj, view), right, up: upv };
}

const IDENT = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function draw() {
  if (!ready) return;
  const cam = camera();
  faceTownsfolk(cam);
  const charAt = { x: player.x, z: player.z, y: groundAt(player.x, player.z) };
  const charM = charMesh ? charMatrix(cam, charAt) : null;
  if (charM) charLightVP = charLight(charAt);

  // pass one: the map's depth from the sun
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFB);
  gl.viewport(0, 0, SHADOW, SHADOW);
  gl.enable(gl.DEPTH_TEST);
  gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.useProgram(shadowProg.p);
  gl.uniformMatrix4fv(shadowProg.loc.uLightVP, false, lightVP);
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
  gl.enableVertexAttribArray(shadowProg.loc.aPos);
  gl.vertexAttribPointer(shadowProg.loc.aPos, 3, gl.FLOAT, false, mesh.stride, 0);
  gl.uniformMatrix4fv(shadowProg.loc.uModel, false, IDENT);
  for (const prim of mesh.prims) gl.drawElements(gl.TRIANGLES, prim.icount, gl.UNSIGNED_INT, prim.istart * 4);
  // the one 3D person casts into the same shadow map the map reads, so his
  // contact shadow on the ground is the sun's, not a painted blob
  if (charM) {
    gl.disable(gl.CULL_FACE);
    gl.uniformMatrix4fv(shadowProg.loc.uModel, false, charM);
    gl.bindBuffer(gl.ARRAY_BUFFER, charMesh.vbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, charMesh.ibo);
    gl.vertexAttribPointer(shadowProg.loc.aPos, 3, gl.FLOAT, false, charMesh.stride, 0);
    for (const prim of charMesh.prims) {
      if (prim.icount < 3) continue;
      gl.drawElements(gl.TRIANGLES, prim.icount, gl.UNSIGNED_INT, prim.istart * 4);
    }
    gl.uniformMatrix4fv(shadowProg.loc.uModel, false, IDENT);
  }

  // the townsfolk cast into the same map shadow map, so their contact shadows
  // are the sun's as well
  if (LIGHT.shadow && !FLAT) {
    gl.uniformMatrix4fv(shadowProg.loc.uModel, false, IDENT);
    for (const npc of npcs) {
      if (!npc.mesh) continue;
      gl.uniformMatrix4fv(shadowProg.loc.uModel, false, charMatrix(cam, npc, npc.mesh, npc.yaw, 0));
      gl.bindBuffer(gl.ARRAY_BUFFER, npc.mesh.vbo);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, npc.mesh.ibo);
      gl.vertexAttribPointer(shadowProg.loc.aPos, 3, gl.FLOAT, false, npc.mesh.stride, 0);
      for (const prim of npc.mesh.prims) {
        if (prim.icount < 3) continue;
        gl.drawElements(gl.TRIANGLES, prim.icount, gl.UNSIGNED_INT, prim.istart * 4);
      }
    }
    gl.uniformMatrix4fv(shadowProg.loc.uModel, false, IDENT);
  }

  // his own shadow map, from the same sun
  if (charM) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, charShadowFB);
    gl.viewport(0, 0, CHAR_SHADOW, CHAR_SHADOW);
    gl.disable(gl.CULL_FACE);      // the light can see him from either side
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(shadowProg.p);
    gl.uniformMatrix4fv(shadowProg.loc.uLightVP, false, charLightVP);
    gl.uniformMatrix4fv(shadowProg.loc.uModel, false, charM);
    gl.bindBuffer(gl.ARRAY_BUFFER, charMesh.vbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, charMesh.ibo);
    gl.enableVertexAttribArray(shadowProg.loc.aPos);
    gl.vertexAttribPointer(shadowProg.loc.aPos, 3, gl.FLOAT, false, charMesh.stride, 0);
    for (const prim of charMesh.prims) {
      if (prim.icount < 3) continue;
      gl.drawElements(gl.TRIANGLES, prim.icount, gl.UNSIGNED_INT, prim.istart * 4);
    }
  }

  // pass two: the map and the people, lit by the sun's shadow, at 2x
  gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFB);
  gl.viewport(0, 0, W * SS, H * SS);
  gl.clearColor(LIGHT.fog[0], LIGHT.fog[1], LIGHT.fog[2], 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);

  // the map, one draw per texture the model uses. Back faces are dropped here
  // only: the game never draws the inside of a wall, and the people are
  // camera-facing quads whose winding the cull would remove.
  if (LIGHT.cull) { gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); } else { gl.disable(gl.CULL_FACE); }
  gl.useProgram(mapProg.p);
  gl.uniformMatrix4fv(mapProg.loc.uVP, false, cam.vp);
  gl.uniform3fv(mapProg.loc.uEye, cam.eye);
  gl.uniform3fv(mapProg.loc.uFog, LIGHT.fog);
  gl.uniform1f(mapProg.loc.uFogNear, 220);
  gl.uniform1f(mapProg.loc.uFogFar, 620);
  gl.uniform1f(mapProg.loc.uShadowOn, FLAT || !LIGHT.shadow ? 0 : 1);
  gl.uniform3fv(mapProg.loc.uTint, LIGHT.tint);
  gl.uniform1f(mapProg.loc.uAmbient, LIGHT.ambient);
  gl.uniform1f(mapProg.loc.uExposure, LIGHT.exposure);
  gl.uniformMatrix4fv(mapProg.loc.uLightVP, false, lightVP);
  gl.uniformMatrix4fv(mapProg.loc.uModel, false, IDENT);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, shadowTex);
  gl.uniform1i(mapProg.loc.uShadowMap, 1);
  gl.activeTexture(gl.TEXTURE3);
  gl.bindTexture(gl.TEXTURE_2D, charShadowTex || shadowTex);
  gl.uniform1i(mapProg.loc.uCharShadow, 3);
  gl.uniformMatrix4fv(mapProg.loc.uCharVP, false, charLightVP || IDENT);
  gl.uniform1f(mapProg.loc.uCharOn, charM && !FLAT ? 1 : 0);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
  gl.enableVertexAttribArray(mapProg.loc.aPos);
  gl.vertexAttribPointer(mapProg.loc.aPos, 3, gl.FLOAT, false, mesh.stride, 0);
  gl.enableVertexAttribArray(mapProg.loc.aUV);
  gl.vertexAttribPointer(mapProg.loc.aUV, 2, gl.FLOAT, false, mesh.stride, 12);
  gl.enableVertexAttribArray(mapProg.loc.aCol);
  gl.vertexAttribPointer(mapProg.loc.aCol, 4, gl.UNSIGNED_BYTE, true, mesh.stride, 20);
  gl.activeTexture(gl.TEXTURE0);
  for (const prim of mesh.prims) {
    const tex = textures[prim.tex];
    if (!tex) continue;
    if (ONLY && prim.tex.indexOf(ONLY) < 0) continue;   // one prim at a time, for a shot
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(mapProg.loc.uTex, 0);
    const nrm = textures[prim.tex + ':n'];
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, nrm || tex);
    gl.uniform1i(mapProg.loc.uNormalMap, 2);
    gl.uniform1f(mapProg.loc.uHasNormal, nrm ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.drawElements(gl.TRIANGLES, prim.icount, gl.UNSIGNED_INT, prim.istart * 4);
  }

  // the people, each in the map's own light and shadow, drawn by one routine so
  // he and the townsfolk cannot drift apart
  if (charM) drawBody(charM, charMesh);
  for (const npc of npcs) {
    if (!npc.mesh) continue;
    drawBody(charMatrix(cam, npc, npc.mesh, npc.yaw, 0), npc.mesh);
  }

  // the people: camera-facing quads, depth tested, so a building hides them
  gl.disable(gl.CULL_FACE);
  gl.useProgram(spriteProg.p);
  gl.uniformMatrix4fv(spriteProg.loc.uVP, false, cam.vp);
  gl.uniform3fv(spriteProg.loc.uEye, cam.eye);
  gl.uniform3fv(spriteProg.loc.uFog, LIGHT.fog);
  gl.uniform1f(spriteProg.loc.uFogNear, 220);
  gl.uniform1f(spriteProg.loc.uFogFar, 620);
  gl.uniform1f(spriteProg.loc.uShadowOn, FLAT || !LIGHT.shadow ? 0 : 1);
  gl.uniform3fv(spriteProg.loc.uTint, LIGHT.tint);
  gl.uniform1f(spriteProg.loc.uAmbient, LIGHT.ambient);
  gl.uniformMatrix4fv(spriteProg.loc.uLightVP, false, lightVP);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, shadowTex);
  gl.uniform1i(spriteProg.loc.uShadowMap, 1);
  gl.uniform3fv(spriteProg.loc.uRight, cam.right);
  gl.uniform3fv(spriteProg.loc.uUp, cam.up);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.enableVertexAttribArray(spriteProg.loc.aCorner);
  gl.vertexAttribPointer(spriteProg.loc.aCorner, 2, gl.FLOAT, false, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  const people = npcs.filter(n => !n.mesh).map(n => ({ img: n.img, x: n.x, z: n.z }))
    .concat([{ img: playerImg, x: player.x, z: player.z, skip: !!charMesh }]);
  for (const who of people) {
    if (!who.img || who.skip) continue;
    // the townsfolk are flat pictures: they breathe, each a little out of step
    const h = PERSON * (1 + 0.018 * Math.sin(anim.t * 2.2 + who.x + who.z));
    const w = PERSON * who.img.naturalWidth / who.img.naturalHeight;
    gl.uniform3fv(spriteProg.loc.uCentre, [who.x, h / 2, who.z]);
    gl.uniform2fv(spriteProg.loc.uSize, [w, h]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, spriteTexture(who.img));
    gl.uniform1i(spriteProg.loc.uTex, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // pass three: the 2x frame, resolved down onto the canvas
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, sceneFB);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  gl.blitFramebuffer(0, 0, W * SS, H * SS, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.LINEAR);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}

// One mesh per person, loaded once and kept. The file is what the batch wrote:
// the game's own vertices and parts, and the game's own textures beside it, with
// the upscaled copy first and the original as the fallback. Nothing is scaled or
// reshaped here - the model is already in the map's own units.
const charCache = new Map();
function loadCharMesh(model, where) {
  if (!charCache.has(model)) {
    const job = (async () => {
      const j = await (await fetch(where.mesh + '.json')).json();
      const b = await (await fetch(where.mesh + '.bin')).arrayBuffer();
      const dv = new DataView(b);
      const hl = dv.getUint32(0, true), stride = dv.getUint32(4, true);
      const vstart = 8 + hl;
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(b, vstart, j.vertexCount * stride), gl.STATIC_DRAW);
      const ibo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(b, vstart + j.vertexCount * stride, j.indexCount), gl.STATIC_DRAW);
      const tex = {};
      for (const nm of j.textures) {
        let img = null;
        for (const dir of where.tex) {
          try { img = await loadImage(dir + nm); } catch (e) { img = null; }
          if (img) break;
        }
        if (!img) continue;                    // a part with no picture keeps its vertex colours
        tex[nm] = makeTexture(img);
        let nrm = null;
        try { nrm = await loadImage(where.nrm + nm.replace('.png', '-n.png')); } catch (e) { nrm = null; }
        if (nrm) tex[nm + ':n'] = makeTexture(nrm);
      }
      return { vbo, ibo, stride, icount: j.indexCount, prims: j.prims, tex,
               base: j.bboxMin[1], height: j.bboxMax[1] - j.bboxMin[1] };
    })();
    job.catch(() => charCache.delete(model));
    charCache.set(model, job);
  }
  return charCache.get(model);
}

// One body, in the map's own light: the game's mesh, the game's textures, the
// map's sun and the map's shadow map. Shared by him and by every townsman.
function drawBody(m, mesh) {
  gl.disable(gl.CULL_FACE);
  gl.uniform1f(mapProg.loc.uCharOn, 0);
  gl.uniformMatrix4fv(mapProg.loc.uModel, false, m);
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
  gl.vertexAttribPointer(mapProg.loc.aPos, 3, gl.FLOAT, false, mesh.stride, 0);
  gl.vertexAttribPointer(mapProg.loc.aUV, 2, gl.FLOAT, false, mesh.stride, 12);
  gl.vertexAttribPointer(mapProg.loc.aCol, 4, gl.UNSIGNED_BYTE, true, mesh.stride, 20);
  for (const prim of mesh.prims) {
    if (prim.icount < 3) continue;
    const tex = mesh.tex[prim.tex] || whiteTexture();
    const nrm = mesh.tex[prim.tex + ':n'];
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(mapProg.loc.uTex, 0);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, nrm || tex);
    gl.uniform1i(mapProg.loc.uNormalMap, 2);
    gl.uniform1f(mapProg.loc.uHasNormal, nrm ? 1 : 0);
    gl.drawElements(gl.TRIANGLES, prim.icount, gl.UNSIGNED_INT, prim.istart * 4);
  }
  gl.uniformMatrix4fv(mapProg.loc.uModel, false, IDENT);
  gl.uniform1f(mapProg.loc.uCharOn, FLAT ? 0 : 1);
}

// A townsman turns to face the camera, which is what the picture that stood in
// his place did. The map's own facing is in its compiled script and is not
// readable as data, so nothing is made up for it.
let drawT = 0;
function faceTownsfolk(cam) {
  const now = performance.now() / 1000;
  const dt = drawT ? Math.min(0.05, now - drawT) : 0.016;
  drawT = now;
  for (const npc of npcs) {
    if (!npc.mesh) continue;
    const want = Math.atan2(cam.eye[0] - npc.x, cam.eye[2] - npc.z);
    if (npc.yaw === undefined) npc.yaw = want;
    const turn = Math.atan2(Math.sin(want - npc.yaw), Math.cos(want - npc.yaw));
    npc.yaw += turn * Math.min(1, dt * 6);
  }
}

// Where the one 3D person stands and which way it faces: the townsman's own spot
// from the map's npc list, turned to look at the camera the way a sprite would.
// The model is already in the map's own units, so it is placed at scale 1 and its
// own lowest vertex sits on the ground.
function charLight(npc) {
  const L = norm(LIGHT.sun);
  const c0 = [npc.x, charMesh.height / 2, npc.z];
  const eye = [c0[0] + L[0] * CHAR_HALF * 4, c0[1] + L[1] * CHAR_HALF * 4, c0[2] + L[2] * CHAR_HALF * 4];
  return mul(ortho(-CHAR_HALF, CHAR_HALF, -CHAR_HALF, CHAR_HALF, 1, CHAR_HALF * 9),
             lookAt(eye, c0, [0, 1, 0]));
}

/* movement made in code: the mesh has no animation clips, so the whole model turns, bobs and sways */
const anim = { t: 0, yaw: 0, walk: 0, step: 0, px: null, pz: null };
function animate(dt) {
  anim.t += dt;
  const dx = anim.px === null ? 0 : player.x - anim.px, dz = anim.pz === null ? 0 : player.z - anim.pz;
  anim.px = player.x; anim.pz = player.z;
  const moving = Math.hypot(dx, dz) > 0.001;
  anim.walk += ((moving ? 1 : 0) - anim.walk) * Math.min(1, dt * 10);
  if (moving) anim.step += dt * 9;
  // face where he walks; while talking, face the person
  let want = null;
  if (talk) want = Math.atan2(talk.npc.x - player.x, talk.npc.z - player.z);
  else if (moving) want = Math.atan2(dx, dz);
  if (want !== null) {
    const turn = Math.atan2(Math.sin(want - anim.yaw), Math.cos(want - anim.yaw));
    anim.yaw += turn * Math.min(1, dt * 12);
  }
}

function charMatrix(cam, npc, mesh, yaw, walk) {
  const m0 = mesh || charMesh;
  const y = yaw === undefined ? anim.yaw : yaw;
  const w = walk === undefined ? anim.walk : walk;
  const step = walk === undefined ? anim.step : 0;
  const c = Math.cos(y), s = Math.sin(y);
  const lean = 0.09 * w, roll = Math.sin(step) * 0.06 * w;
  const bob = Math.abs(Math.sin(step)) * 0.55 * w;
  const breath = 1 + Math.sin(anim.t * 2.2) * 0.008 * (1 - w);
  const cl = Math.cos(lean), sl = Math.sin(lean), cr = Math.cos(roll), sr = Math.sin(roll);
  const feet = new Float32Array([1, 0, 0, 0, 0, breath, 0, 0, 0, 0, 1, 0, 0, -m0.base * breath, 0, 1]);
  const sway = new Float32Array([cr, sr, 0, 0, -sr, cr, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const tilt = new Float32Array([1, 0, 0, 0, 0, cl, sl, 0, 0, -sl, cl, 0, 0, 0, 0, 1]);
  const place = new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, npc.x, (npc.y || 0) + bob, npc.z, 1]);
  return mul(place, mul(tilt, mul(sway, feet)));
}

// A person's height in the map's own units. The models are built on one skeleton
// and stand about this tall next to the map's own doors and walls.
const PERSON = 13;

// A part with no texture of its own - the Duel Disk is one - is drawn with its
// own vertex colours, so it gets a plain white pixel rather than being skipped.
let whiteTex = null;
function whiteTexture() {
  if (!whiteTex) {
    whiteTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, whiteTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  }
  return whiteTex;
}

const spriteTex = new Map();
function spriteTexture(img) {
  if (!spriteTex.has(img)) spriteTex.set(img, makeTexture(img));
  return spriteTex.get(img);
}

/* ── talking ──────────────────────────────────────────────── */
function nearest() {
  let best = null, bestD = 0;
  for (const npc of npcs) {
    const d = Math.hypot(npc.x - player.x, npc.z - player.z);
    if (d <= 16 && (best === null || d < bestD)) { best = npc; bestD = d; }
  }
  return best;
}
function hud(near) {
  const hint = document.querySelector('.mh-hint');
  if (hint && hint.dataset.base === undefined) hint.dataset.base = hint.textContent;
  if (hint) hint.textContent = near && !talk ? 'E to talk to the person beside you' : hint.dataset.base;
}
function say(text) {
  const box = document.getElementById('map-dialogue');
  box.textContent = text;
  box.hidden = false;
}
function closeTalk() {
  talk = null;
  document.getElementById('map-dialogue').hidden = true;
}
function startTalk(npc) { talk = { npc, line: 0, offered: false }; say(npc.lines[0]); }
function nextLine() {
  if (!talk) return;
  talk.line += 1;
  if (talk.line >= talk.npc.lines.length) {
    // the person has said everything they have; the way out of the conversation is
    // a duel with them, or walking away
    talk.line = talk.npc.lines.length - 1;
    talk.offered = true;
    say(talk.npc.lines[talk.line] + '\n\nE  duel this person  ·  Esc  walk away');
    return;
  }
  say(talk.npc.lines[talk.line]);
}

// The duel starts on the board the build already has; who he talked to is carried
// over so the board can send him back to this map when it is over.
function startDuel() {
  try { sessionStorage.setItem('ovn.duelFromMap', talk.npc.model); } catch (e) {}
  location.href = '/index.html?duel=1';
}

addEventListener('keydown', (e) => {
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === 'e' || k === 'Enter' || k === ' ') {
    if (talk) {
      e.preventDefault();
      if (talk.offered) { startDuel(); return; }
      nextLine(); return;
    }
    const near = nearest();
    if (near) { e.preventDefault(); startTalk(near); return; }
  }
  if (k === 'Escape' && talk) { closeTalk(); return; }
  window.__keyCount = (window.__keyCount || 0) + 1;
  keys.add(k);
  if (e.key.startsWith('Arrow')) e.preventDefault();
});
addEventListener('keyup', (e) => { keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key); });

/* ── what the tests look at ───────────────────────────────── */
window.__pos = () => ({ x: +player.x.toFixed(2), z: +player.z.toFixed(2) });
window.__npcs = () => npcs.map(n => ({ model: n.model, x: n.x, z: n.z, lines: n.lines.length,
  mesh: !!n.mesh, away: +Math.hypot(n.x - player.x, n.z - player.z).toFixed(1) }));
window.__talk = () => (talk ? { model: talk.npc.model, line: talk.line, text: talk.npc.lines[talk.line] } : null);
window.__near = () => { const n = nearest(); return n ? n.model : null; };
window.__ready = () => ready;
window.__place = (x, z) => { player.x = x; player.z = z; camAt.x = x; camAt.z = z; };
window.__charAt = (x, z) => { if (npcs[0]) { npcs[0].x = x; npcs[0].z = z; } };
window.__camera = () => ({ eye: camera().eye, player: window.__pos(), fov: CAM.fov, aim: CAM.aim, height: CAM.height, dist: CAM.dist, back: camBack() });

function gridOf(x, z) {
  const [x0, z0] = walk.min, [x1, z1] = walk.max;
  return { c: Math.floor((x - x0) / (x1 - x0) * walk.n), r: Math.floor((z - z0) / (z1 - z0) * walk.n) };
}
function bfsPath(sx, sz, tx, tz) {
  const n = walk.n, a = gridOf(sx, sz), b = gridOf(tx, tz);
  if (!walk.walk[a.r] || !walk.walk[b.r]) return null;
  const prev = new Int32Array(n * n).fill(-1), seen = new Uint8Array(n * n);
  const start = a.r * n + a.c, goal = b.r * n + b.c;
  const q = [start]; seen[start] = 1;
  for (let i = 0; i < q.length; i++) {
    const cur = q[i];
    if (cur === goal) break;
    const r = (cur / n) | 0, c = cur % n;
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const rr = r + dr, cc = c + dc;
      if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
      const k = rr * n + cc;
      if (seen[k] || !walk.walk[rr][cc]) continue;
      seen[k] = 1; prev[k] = cur; q.push(k);
    }
  }
  if (!seen[goal]) return null;
  const cells = [];
  for (let k = goal; k !== start && k !== -1; k = prev[k]) cells.push(k);
  cells.reverse();
  return cells.map((k) => cellCentre(k % n, (k / n) | 0));
}

window.__walkTo = (i, seconds = 8) => {
  const npc = npcs[i];
  const path = bfsPath(player.x, player.z, npc.x, npc.z);
  if (!path) return window.__pos();
  let budget = player.speed * seconds;
  for (const node of path) {
    if (budget <= 0) break;
    for (let guard = 0; guard < 40 && budget > 0; guard++) {
      const dx = node.x - player.x, dz = node.z - player.z, len = Math.hypot(dx, dz);
      if (len < 0.5) break;
      const step = Math.min(1.0, len, budget);
      const nx = player.x + dx / len * step, nz = player.z + dz / len * step;
      if (walkableAt(nx, player.z)) player.x = nx;
      if (walkableAt(player.x, nz)) player.z = nz;
      budget -= step;
    }
  }
  camAt.x = player.x; camAt.z = player.z;
  draw();
  return window.__pos();
};
window.__step = (dx, dz, seconds) => {
  const step = player.speed * seconds;
  const nx = player.x + dx * step, nz = player.z + dz * step;
  if (walkableAt(nx, player.z)) player.x = nx;
  if (walkableAt(player.x, nz)) player.z = nz;
  camAt.x = player.x; camAt.z = player.z;
  draw();
  return { x: +player.x.toFixed(2), z: +player.z.toFixed(2) };
};
window.__dbg = () => ({ keys: [...keys], here: walkableAt(player.x, player.z), grid: walk ? walk.n : 0, pos: window.__pos() });
window.__keyCount = 0;

document.getElementById('map-duel').addEventListener('click', () => { window.location.href = '/index.html?duel=1'; });

/* ── the story, from this map ───────────────────────────────
   A chapter's own data names the map it happens on (its "scene"), and the order
   of the chapters is the order the game's own scripts call them in, which is how
   story.json was built. What the game does NOT say in anything we can read is
   what makes a chapter start - the trigger is compiled x86 in the map's .lzws -
   so nothing here fires by itself. The player opens the chapters that belong to
   the place they are standing in, and the remake's rule is only that: a list.
   That limit is recorded in KNOWN-LIMITS.md. */
const SEEN_KEY = 'ovn.story.seen';
function storySeen() {
  try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); }
  catch (e) { return new Set(); }
}
let storyList = null;
document.getElementById('map-story').addEventListener('click', async () => {
  const panel = document.getElementById('map-story-list');
  if (!panel.hidden) { panel.hidden = true; return; }
  panel.hidden = false;
  if (!storyList) {
    try {
      storyList = (await (await fetch('/story.json')).json()).chapters;
    } catch (e) {
      panel.innerHTML = '<div class="ms-note">The story file did not load: ' + e.message + '</div>';
      return;
    }
  }
  const seen = storySeen();
  const here = storyList.map((c, i) => ({ c, i })).filter((x) => x.c.scene === MAP);
  if (!here.length) {
    panel.innerHTML = '<div class="ms-note">No chapter of the story happens on this map in the '
      + 'game\'s own data. Nothing is invented to fill the gap.</div>';
    return;
  }
  const rows = here.map((x) => {
    const done = seen.has(String(x.i)) ? ' <span class="ms-seen">· seen</span>' : '';
    // the chapter's own Japanese area label is the game's text; there is no
    // English name to show, because nothing readable links this chapter to a
    // scene of the game's scene list
    const label = x.c.title || x.c.label_ja || ('scene ' + (x.i + 1));
    return '<button data-ch="' + x.i + '">' + label + done + '</button>';
  }).join('');
  panel.innerHTML = '<div class="ms-note">Chapters the game places on this map, in the order its '
    + 'own scripts call them. The game\'s trigger for each is compiled, so nothing starts by itself.</div>'
    + rows;
  panel.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => {
      window.location.href = '/index.html?story=' + b.dataset.ch + '&from=' + encodeURIComponent(MAP);
    });
  });
});
