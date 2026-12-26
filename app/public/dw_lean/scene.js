// The D-Wheel scene: the game's own model, its own texture, and a camera move.
//
// The mesh comes from RACE.pac (Dw01_5DS), split out of the ROM with the node transforms baked in.
// model.json holds the triangles; there is no 3D library here on purpose - three.js is 1.27 MB and
// the package has to stay under the 18 MB gate, so this is a small hand-written WebGL renderer.
//
// Timeline, in seconds:
//   0.0 - 4.5   the camera rises from the front wheel and arcs up over the bike
//   4.5 - 11.0  it settles behind the bike and the road runs under it
// then it loops.

const canvas = document.getElementById('gl');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
if (!gl) {
  document.body.insertAdjacentHTML('beforeend', '<p style="color:#fff;font:16px sans-serif;padding:24px">WebGL is not available in this browser.</p>');
  throw new Error('no webgl');
}

const params = new URLSearchParams(location.search);
const freeze = params.has('t') ? parseFloat(params.get('t')) : null;

// ---------- small matrix helpers ----------
function mat4() { return new Float32Array(16); }
function identity(m) { m.set([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]); return m; }
function mul(a, b) {
  const o = mat4();
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
    o[i * 4 + j] = s;
  }
  return o;
}
function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), m = mat4();
  m[0] = f / aspect; m[5] = f; m[10] = (far + near) / (near - far); m[11] = -1;
  m[14] = (2 * far * near) / (near - far);
  return m;
}
function lookAt(eye, center, up) {
  let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
  let l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
  l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  const m = mat4();
  m.set([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1]);
  return m;
}

// ---------- shaders ----------
const MESH_VS = `
attribute vec3 aPos; attribute vec3 aNrm; attribute vec2 aUv;
uniform mat4 uMvp; uniform mat4 uModel;
varying vec3 vNrm; varying vec2 vUv; varying vec3 vPos;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vPos = wp.xyz;
  vNrm = mat3(uModel) * aNrm;
  vUv = aUv;
  gl_Position = uMvp * vec4(aPos, 1.0);
}`;
const MESH_FS = `
precision mediump float;
varying vec3 vNrm; varying vec2 vUv; varying vec3 vPos;
uniform sampler2D uTex; uniform vec3 uColor; uniform float uHasTex;
uniform vec3 uEye;
void main() {
  vec3 n = normalize(vNrm);
  vec3 l1 = normalize(vec3(0.55, 0.85, 0.45));
  vec3 l2 = normalize(vec3(-0.7, 0.35, -0.6));
  float d1 = max(dot(n, l1), 0.0);
  float d2 = max(dot(n, l2), 0.0);
  vec3 base = uColor;
  if (uHasTex > 0.5) base *= texture2D(uTex, vUv).rgb;
  vec3 col = base * (0.30 + 0.95 * d1) + base * vec3(0.30, 0.52, 0.95) * d2 * 0.35;
  float rim = pow(1.0 - max(dot(n, normalize(uEye - vPos)), 0.0), 2.0);
  col += vec3(0.22, 0.45, 0.85) * rim * 0.28;
  gl_FragColor = vec4(col, 1.0);
}`;
const ROAD_VS = `
attribute vec3 aPos; attribute vec2 aRS;
uniform mat4 uMvp;
varying vec2 vRS; varying vec3 vW;
void main() { vRS = aRS; vW = aPos; gl_Position = uMvp * vec4(aPos, 1.0); }`;
const ROAD_FS = `
precision mediump float;
varying vec2 vRS; varying vec3 vW;
uniform vec3 uEye;
void main() {
  float lat = vRS.x, along = vRS.y;
  vec3 col = vec3(0.055, 0.062, 0.078);
  if (abs(lat) < 0.28 && step(mod(along, 9.0), 4.5) > 0.5) col = vec3(0.78, 0.80, 0.86);
  if (abs(abs(lat) - 5.2) < 0.16) col = vec3(0.55, 0.60, 0.70);
  if (abs(lat) > 5.6) col = vec3(0.035, 0.042, 0.055);
  float d = length(vW.xz - uEye.xz);
  col = mix(col, vec3(0.043, 0.055, 0.075), clamp((d - 22.0) / 90.0, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}`;


const BAR_VS = `
attribute vec3 aPos; attribute vec3 aCol;
uniform mat4 uMvp;
varying vec3 vCol; varying vec3 vW;
void main() { vCol = aCol; vW = aPos; gl_Position = uMvp * vec4(aPos, 1.0); }`;
const BAR_FS = `
precision mediump float;
varying vec3 vCol; varying vec3 vW;
uniform vec3 uEye;
void main() {
  float d = length(vW.xz - uEye.xz);
  vec3 col = vCol * (1.0 - clamp((d - 18.0) / 95.0, 0.0, 0.85));
  gl_FragColor = vec4(col, 1.0);
}`;

const GLOW_VS = `
attribute vec3 aPos; attribute float aA;
uniform mat4 uMvp;
varying float vA;
void main() { vA = aA; gl_Position = uMvp * vec4(aPos, 1.0); }`;
const GLOW_FS = `
precision mediump float;
varying float vA;
uniform vec3 uColor;
void main() { gl_FragColor = vec4(uColor * vA, vA); }`;

const SHD_VS = `
attribute vec3 aPos; attribute float aA;
uniform mat4 uMvp;
varying float vA;
void main() { vA = aA; gl_Position = uMvp * vec4(aPos, 1.0); }`;
const SHD_FS = `
precision mediump float;
varying float vA;
void main() { gl_FragColor = vec4(0.015, 0.017, 0.024, vA); }`;

function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}

const meshProg = program(MESH_VS, MESH_FS);
const roadProg = program(ROAD_VS, ROAD_FS);
const barProg = program(BAR_VS, BAR_FS);
const shdProg = program(SHD_VS, SHD_FS);
const glowProg = program(GLOW_VS, GLOW_FS);

// ---------- the bike ----------
const model = await (await fetch('model.json')).json();
const S = 4.0 / 28.4;                      // the bike is ~28 units long in its own space
function translate(x, y, z) { const m = identity(mat4()); m[12] = x; m[13] = y; m[14] = z; return m; }
function rotY(a) { const m = identity(mat4()), c = Math.cos(a), s = Math.sin(a); m[0] = c; m[1] = 0; m[2] = -s; m[8] = s; m[9] = 0; m[10] = c; return m; }
function rotZ(a) { const m = identity(mat4()), c = Math.cos(a), s = Math.sin(a); m[0] = c; m[1] = s; m[4] = -s; m[5] = c; return m; }
function scaleM(k) { const m = identity(mat4()); m[0] = m[5] = m[10] = k; return m; }
let modelMat = identity(mat4());

const meshes = model.meshes.map((m) => ({
  mat: m.mat,
  n: m.idx.length,
  pos: buf(new Float32Array(m.pos)),
  nrm: buf(new Float32Array(m.nrm)),
  uv: buf(new Float32Array(m.uv)),
  idx: ibuf(new Uint16Array(m.idx)),
}));

function buf(data) { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; }
function ibuf(data) { const b = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; }

async function texture(url) {
  if (!url) return null;
  const img = new Image();
  img.src = url;
  await img.decode();
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
const textures = [];
for (const m of model.materials) textures.push(await texture(m.map));

// ---------- the road ----------
// ---------- the road: a ribbon that bends, so the bike has something to lean into ----------
const WAVE = 2 * Math.PI / 150.0;   // one gentle bend every 150 units
const AMP = 3.2;                    // stays inside the stands
const ROAD_W = 6.2, SEG = 3.0, AHEAD = 230, BEHIND = 40;
const NSEG = Math.ceil((AHEAD + BEHIND) / SEG);
function pathAt(s) {
  const x = AMP * Math.sin(s * WAVE);
  const dx = AMP * WAVE * Math.cos(s * WAVE);
  const l = Math.hypot(dx, 1);
  return { x, z: -s, tx: dx / l, tz: -1 / l };
}
function headingAt(s) { const p = pathAt(s); return Math.atan2(-p.tx, -p.tz); }
function curvatureAt(s) { const e = 1.0; let d = headingAt(s + e) - headingAt(s - e); while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d / (2 * e); }
const roadPos = new Float32Array((NSEG + 1) * 2 * 3);
const roadRS = new Float32Array((NSEG + 1) * 2 * 2);
const roadIdxArr = new Uint16Array(NSEG * 6);
for (let i = 0; i < NSEG; i++) { const b = i * 2; roadIdxArr.set([b, b + 1, b + 2, b + 2, b + 1, b + 3], i * 6); }
const roadPosBuf = gl.createBuffer(), roadRSBuf = gl.createBuffer(), roadIdx = ibuf(roadIdxArr);
const NQ = (NSEG + 1) * 2 * 3;                       // barrier front, barrier top, board per side per segment
const barPos = new Float32Array(NQ * 4 * 3);
const barCol = new Float32Array(NQ * 4 * 3);
const barIdxArr = new Uint16Array(NQ * 6);
for (let q = 0; q < NQ; q++) { const b = q * 4; barIdxArr.set([b, b + 1, b + 2, b, b + 2, b + 3], q * 6); }
const barPosBuf = gl.createBuffer(), barColBuf = gl.createBuffer(), barIdx = ibuf(barIdxArr);
let qn = 0;
function pushQuad(p0, p1, p2, p3, col) {
  const b = qn * 4;
  barPos.set(p0, b * 3); barPos.set(p1, (b + 1) * 3); barPos.set(p2, (b + 2) * 3); barPos.set(p3, (b + 3) * 3);
  for (let k = 0; k < 4; k++) barCol.set(col, (b + k) * 3);
  qn++;
}
function buildRoad(s0) {
  qn = 0;
  for (let i = 0; i <= NSEG; i++) {
    const s = s0 - BEHIND + i * SEG;
    const p = pathAt(s);
    const rx = -p.tz, rz = p.tx;
    for (let k = 0; k < 2; k++) {
      const lat = k ? ROAD_W : -ROAD_W;
      const a = (i * 2 + k) * 3, b = (i * 2 + k) * 2;
      roadPos[a] = p.x + rx * lat; roadPos[a + 1] = 0; roadPos[a + 2] = p.z + rz * lat;
      roadRS[b] = lat; roadRS[b + 1] = s;
    }
    // track-side barriers and boards, following the same path
    for (const side of [-1, 1]) {
      const l0 = side * 5.85, l1 = side * 6.05;
      const at = (lat, y) => [p.x + rx * lat, y, p.z + rz * lat];
      const red = (Math.floor(s / 6) % 2 === 0) ? [0.72, 0.11, 0.12] : [0.86, 0.87, 0.9];
      pushQuad(at(l0, 0), at(l0, 0.62), at(l1, 0.62), at(l1, 0), red);
      pushQuad(at(l0, 0.62), at(l0, 0.66), at(l1, 0.66), at(l1, 0.62), [0.92, 0.93, 0.96]);
      const bi = ((Math.floor(s / 24) % 3) + 3) % 3;
      const board = [[0.16, 0.32, 0.72], [0.9, 0.9, 0.92], [0.75, 0.16, 0.2]][bi];
      pushQuad(at(l1, 0.66), at(l1, 1.75), at(l1 + side * 0.08, 1.75), at(l1 + side * 0.08, 0.66), board);
    }
  }
}

// ---------- the stadium ----------
function crowdTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#1b2029'; g.fillRect(0, 0, 128, 128);
  const pal = ['#e8d9a0', '#d7e3ef', '#f0c9b0', '#9fb8d8', '#e6b8d0', '#cfe0c0', '#f2e6c0', '#b7c9e2'];
  let s = 7;
  const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let y = 0; y < 128; y += 6) for (let x = 0; x < 128; x += 6) {
    g.fillStyle = pal[(rnd() * pal.length) | 0];
    g.globalAlpha = 0.5 + rnd() * 0.5;
    g.fillRect(x + 1, y + 1, 4, 4);
  }
  g.globalAlpha = 1;
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  return t;
}
const crowdTex = crowdTexture();
function geom() { return { pos: [], nrm: [], uv: [], idx: [] }; }
function quad(G, a, b, c, d, us, vs) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
  let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const l = Math.hypot(n[0], n[1], n[2]) || 1;
  n = [n[0] / l, n[1] / l, n[2] / l];
  const base = G.pos.length / 3;
  for (const p of [a, b, c, d]) { G.pos.push(p[0], p[1], p[2]); G.nrm.push(n[0], n[1], n[2]); }
  G.uv.push(0, 0, us, 0, us, vs, 0, vs);
  G.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}
const stands = geom(), walls = geom();
const Z0 = 40, Z1 = -170;
for (const s of [-1, 1]) {
  for (let k = 0; k < 6; k++) {
    const xIn = s * (10.5 + k * 2.0), xOut = s * (10.5 + (k + 1) * 2.0);
    const y = 1.0 + k * 2.2;
    const xa = s < 0 ? xOut : xIn, xb = s < 0 ? xIn : xOut;
    quad(walls, [xa, y, Z0], [xb, y, Z0], [xb, y, Z1], [xa, y, Z1], 1, 1);         // seat deck
    quad(stands, [xb, y - 2.2, Z0], [xb, y, Z0], [xb, y, Z1], [xb, y - 2.2, Z1], 1, 45); // crowd riser
    quad(walls, [xb, y - 2.35, Z0], [xb, y - 2.05, Z0], [xb, y - 2.05, Z1], [xb, y - 2.35, Z1], 1, 1); // step lip
  }
  const xBack = s * (10.5 + 6 * 2.0);
  quad(walls, [xBack, 14.2, Z0], [xBack, 27, Z0], [xBack, 27, Z1], [xBack, 14.2, Z1], 1, 1);
  quad(walls, [xBack - s * 0.06, 27, Z0], [xBack - s * 0.06, 28.2, Z0], [xBack - s * 0.06, 28.2, Z1], [xBack - s * 0.06, 27, Z1], 1, 1);
}
// end stand
quad(stands, [-46, 0, Z1], [46, 0, Z1], [46, 13, Z1], [-46, 13, Z1], 14, 5);
quad(walls, [-46, 13, Z1], [46, 13, Z1], [46, 20, Z1], [-46, 20, Z1], 1, 1);
quad(walls, [-46, 20, Z1], [46, 20, Z1], [46, 21.2, Z1], [-46, 21.2, Z1], 1, 1);
quad(stands, [-46, 21.2, Z1], [46, 21.2, Z1], [46, 27, Z1], [-46, 27, Z1], 14, 2);
// floodlight pylons
const PYLONS = [];
for (const px of [-17, 17]) for (const pz of [8, -55, -120]) {
  const w = 0.55, top = 18;
  PYLONS.push([px, top, pz]);
  quad(walls, [px - w, 0, pz - w], [px + w, 0, pz - w], [px + w, top, pz - w], [px - w, top, pz - w], 1, 1);
  quad(walls, [px - w, top, pz + w], [px + w, top, pz + w], [px + w, 0, pz + w], [px - w, 0, pz + w], 1, 1);
}
function upload(G) {
  return {
    pos: buf(new Float32Array(G.pos)), nrm: buf(new Float32Array(G.nrm)),
    uv: buf(new Float32Array(G.uv)), idx: ibuf(new Uint16Array(G.idx)), n: G.idx.length,
  };
}
const standMesh = upload(stands), wallMesh = upload(walls);
const GN = 20, GR = 3.1;
const glowPos = new Float32Array(PYLONS.length * (GN + 1) * 3);
const glowA = new Float32Array(PYLONS.length * (GN + 1));
const glowIdxArr = [];
PYLONS.forEach((c, k) => {
  const base = k * (GN + 1);
  glowPos.set([c[0], c[1] + 0.7, c[2]], base * 3); glowA[base] = 0.55;
  for (let i = 0; i < GN; i++) {
    const a = (i / GN) * Math.PI * 2;
    glowPos.set([c[0] + Math.cos(a) * GR, c[1] + 0.7 + Math.sin(a) * GR, c[2]], (base + 1 + i) * 3);
    glowA[base + 1 + i] = 0.0;
    glowIdxArr.push(base, base + 1 + i, base + 1 + ((i + 1) % GN));
  }
});
const glowIdx = new Uint16Array(glowIdxArr);
// light shafts from each head down to the track
const beamPos = [], beamA = [], beamIdx = [];
PYLONS.forEach((c, k) => {
  const b = (beamPos.length / 3);
  const bx = c[0] * 0.35, bz = c[2] + 6;
  beamPos.push(c[0] - 0.8, c[1], c[2],  c[0] + 0.8, c[1], c[2],  bx + 3.0, 0, bz,  bx - 3.0, 0, bz);
  beamA.push(0.45, 0.45, 0.03, 0.03);
  beamIdx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  const h = (beamPos.length / 3);
  beamPos.push(c[0] - 2.4, c[1] - 0.2, c[2],  c[0] + 2.4, c[1] - 0.2, c[2],  c[0] + 2.4, c[1] + 1.6, c[2],  c[0] - 2.4, c[1] + 1.6, c[2]);
  beamA.push(0.95, 0.95, 0.85, 0.85);
  beamIdx.push(h, h + 1, h + 2, h, h + 2, h + 3);
});
const beamPosBuf = gl.createBuffer(), beamABuf = gl.createBuffer(), beamIdxBuf = ibuf(new Uint16Array(beamIdx));
const glowPosBuf = gl.createBuffer(), glowABuf = gl.createBuffer(), glowIdxBuf = ibuf(glowIdx);
function drawStadium(vp, eye, prog, attrs, model) {
  const { aPos, aNrm, aUv } = attrs;
  gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'uMvp'), false, mul(vp, model));
  gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'uModel'), false, model);
  gl.uniform3fv(gl.getUniformLocation(prog, 'uEye'), eye);
  for (const [G, tex, col] of [[wallMesh, null, [0.085, 0.09, 0.12]], [standMesh, crowdTex, [1.0, 1.0, 1.0]]]) {
    gl.uniform1f(gl.getUniformLocation(prog, 'uHasTex'), tex ? 1 : 0);
    gl.uniform3fv(gl.getUniformLocation(prog, 'uColor'), col);
    if (tex) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(gl.getUniformLocation(prog, 'uTex'), 0); }
    gl.bindBuffer(gl.ARRAY_BUFFER, G.pos); gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, G.nrm); gl.enableVertexAttribArray(aNrm); gl.vertexAttribPointer(aNrm, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, G.uv); gl.enableVertexAttribArray(aUv); gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, G.idx);
    gl.drawElements(gl.TRIANGLES, G.n, gl.UNSIGNED_SHORT, 0);
  }
}

// ---------- ground shadow ----------
const SHN = 36;
const RINGS = [0.0, 0.30, 0.62, 0.85, 1.0];
const ALPHA = [0.55, 0.40, 0.22, 0.09, 0.0];
const RX = 0.62, RZ = 2.05;
const NV = 1 + (RINGS.length - 1) * SHN;
const shPos = new Float32Array(NV * 3);
const shA = new Float32Array(NV);
shPos.set([0, 0, 0], 0); shA[0] = ALPHA[0];
let vi = 1;
for (let r = 1; r < RINGS.length; r++) {
  for (let i = 0; i < SHN; i++) {
    const a = (i / SHN) * Math.PI * 2;
    shPos.set([Math.sin(a) * RX * RINGS[r], 0, Math.cos(a) * RZ * RINGS[r]], vi * 3);
    shA[vi] = ALPHA[r]; vi++;
  }
}
const shIdxArr = [];
for (let i = 0; i < SHN; i++) {                    // centre fan to ring 1
  shIdxArr.push(0, 1 + i, 1 + ((i + 1) % SHN));
}
for (let r = 1; r < RINGS.length - 1; r++) {       // ring to ring
  const a0 = 1 + (r - 1) * SHN, b0 = 1 + r * SHN;
  for (let i = 0; i < SHN; i++) {
    const j = (i + 1) % SHN;
    shIdxArr.push(a0 + i, b0 + i, b0 + j, a0 + i, b0 + j, a0 + j);
  }
}
const shIdx = new Uint16Array(shIdxArr);
const shPosBuf = gl.createBuffer(), shABuf = gl.createBuffer(), shIdxBuf = ibuf(shIdx);

// ---------- camera path ----------
function smooth(t) { return t * t * (3 - 2 * t); }
function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

function cameraAt(time) {
  const cycle = time % 13.0;
  const s0 = 14.0 * time;                    // the bike's distance along the road
  const p = pathAt(s0);
  const yaw = headingAt(s0);
  const roll = Math.max(-0.42, Math.min(0.42, curvatureAt(s0) * 45.0));
  const toWorld = (lx, ly, lz) => {
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    return [p.x + c * lx + sn * lz, ly, p.z - sn * lx + c * lz];
  };
  let eyeL, lookL;
  if (cycle < 4.5) {
    const t = smooth(cycle / 4.5);
    eyeL = t < 0.5 ? mix([6.2, 2.35, 6.8], [5.6, 3.1, 1.8], smooth(t / 0.5))
                   : mix([5.6, 3.1, 1.8], [0.7, 2.1, 5.6], smooth((t - 0.5) / 0.5));
    lookL = t < 0.5 ? mix([0, 0.75, 0], [0, 0.95, -0.3], smooth(t / 0.5))
                    : mix([0, 0.95, -0.3], [0, 0.9, -1.4], smooth((t - 0.5) / 0.5));
  } else {
    const t = smooth(Math.min((cycle - 4.5) / 6.5, 1));
    eyeL = mix([0.7, 2.1, 5.6], [0.4, 1.9, 6.8], t);
    lookL = mix([0, 0.9, -1.4], [0, 0.95, -3.4], t);
  }
  return { eye: toWorld(eyeL[0], eyeL[1], eyeL[2]), look: toWorld(lookL[0], lookL[1], lookL[2]), s0, yaw, roll, p };
}

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.floor(canvas.clientWidth * dpr), h = Math.floor(canvas.clientHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  gl.viewport(0, 0, canvas.width, canvas.height);
}

function draw(time) {
  resize();
  const pose = cameraAt(time);
  const eye = pose.eye, look = pose.look;
  modelMat = mul(mul(mul(translate(pose.p.x, 0.45 * S, pose.p.z), rotY(pose.yaw)), rotZ(pose.roll)), scaleM(S));
  const aspect = canvas.width / canvas.height;
  const proj = perspective(34 * Math.PI / 180, aspect, 0.1, 400);
  const view = lookAt(eye, look, [0, 1, 0]);
  const vp = mul(proj, view);

  gl.clearColor(0.055, 0.075, 0.13, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);

  // road
  buildRoad(pose.s0);
  gl.useProgram(roadProg);
  gl.uniformMatrix4fv(gl.getUniformLocation(roadProg, 'uMvp'), false, vp);
  gl.uniform3fv(gl.getUniformLocation(roadProg, 'uEye'), eye);
  gl.bindBuffer(gl.ARRAY_BUFFER, roadPosBuf);
  gl.bufferData(gl.ARRAY_BUFFER, roadPos, gl.DYNAMIC_DRAW);
  const aPosR = gl.getAttribLocation(roadProg, 'aPos');
  gl.enableVertexAttribArray(aPosR);
  gl.vertexAttribPointer(aPosR, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, roadRSBuf);
  gl.bufferData(gl.ARRAY_BUFFER, roadRS, gl.DYNAMIC_DRAW);
  const aRS = gl.getAttribLocation(roadProg, 'aRS');
  gl.enableVertexAttribArray(aRS);
  gl.vertexAttribPointer(aRS, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, roadIdx);
  gl.drawElements(gl.TRIANGLES, NSEG * 6, gl.UNSIGNED_SHORT, 0);
  gl.disableVertexAttribArray(aPosR);
  gl.disableVertexAttribArray(aRS);

  // barriers and boards
  gl.useProgram(barProg);
  gl.uniformMatrix4fv(gl.getUniformLocation(barProg, 'uMvp'), false, vp);
  gl.uniform3fv(gl.getUniformLocation(barProg, 'uEye'), eye);
  gl.bindBuffer(gl.ARRAY_BUFFER, barPosBuf);
  gl.bufferData(gl.ARRAY_BUFFER, barPos, gl.DYNAMIC_DRAW);
  const aBarP = gl.getAttribLocation(barProg, 'aPos');
  gl.enableVertexAttribArray(aBarP); gl.vertexAttribPointer(aBarP, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, barColBuf);
  gl.bufferData(gl.ARRAY_BUFFER, barCol, gl.DYNAMIC_DRAW);
  const aBarC = gl.getAttribLocation(barProg, 'aCol');
  gl.enableVertexAttribArray(aBarC); gl.vertexAttribPointer(aBarC, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, barIdx);
  gl.drawElements(gl.TRIANGLES, qn * 6, gl.UNSIGNED_SHORT, 0);
  gl.disableVertexAttribArray(aBarP);
  gl.disableVertexAttribArray(aBarC);

  // stadium
  gl.useProgram(meshProg);
  drawStadium(vp, eye, meshProg, { aPos: gl.getAttribLocation(meshProg,'aPos'), aNrm: gl.getAttribLocation(meshProg,'aNrm'), aUv: gl.getAttribLocation(meshProg,'aUv') }, mul(translate(pose.p.x, 0, pose.p.z), rotY(pose.yaw)));

  // floodlight glow
  gl.useProgram(glowProg);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
  gl.depthMask(false);
  const stadiumMat = mul(translate(pose.p.x, 0, pose.p.z), rotY(pose.yaw));
  gl.uniformMatrix4fv(gl.getUniformLocation(glowProg, 'uMvp'), false, mul(vp, stadiumMat));
  gl.uniform3f(gl.getUniformLocation(glowProg, 'uColor'), 1.0, 0.94, 0.78);
  gl.bindBuffer(gl.ARRAY_BUFFER, glowPosBuf); gl.bufferData(gl.ARRAY_BUFFER, glowPos, gl.STATIC_DRAW);
  const aGlP = gl.getAttribLocation(glowProg, 'aPos');
  gl.enableVertexAttribArray(aGlP); gl.vertexAttribPointer(aGlP, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, glowABuf); gl.bufferData(gl.ARRAY_BUFFER, glowA, gl.STATIC_DRAW);
  const aGlA = gl.getAttribLocation(glowProg, 'aA');
  gl.enableVertexAttribArray(aGlA); gl.vertexAttribPointer(aGlA, 1, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, glowIdxBuf);
  gl.drawElements(gl.TRIANGLES, glowIdx.length, gl.UNSIGNED_SHORT, 0);
  gl.disableVertexAttribArray(aGlP); gl.disableVertexAttribArray(aGlA);
  // light shafts
  gl.bindBuffer(gl.ARRAY_BUFFER, beamPosBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(beamPos), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(aGlP); gl.vertexAttribPointer(aGlP, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, beamABuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(beamA), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(aGlA); gl.vertexAttribPointer(aGlA, 1, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, beamIdxBuf);
  gl.drawElements(gl.TRIANGLES, beamIdx.length, gl.UNSIGNED_SHORT, 0);
  gl.disableVertexAttribArray(aGlP); gl.disableVertexAttribArray(aGlA);
  gl.depthMask(true);
  gl.disable(gl.BLEND);

  // ground shadow
  gl.useProgram(shdProg);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.depthMask(false);
  gl.uniformMatrix4fv(gl.getUniformLocation(shdProg, 'uMvp'), false, mul(vp, mul(translate(pose.p.x, 0.015, pose.p.z), rotY(pose.yaw))));
  gl.bindBuffer(gl.ARRAY_BUFFER, shPosBuf); gl.bufferData(gl.ARRAY_BUFFER, shPos, gl.STATIC_DRAW);
  const aShP = gl.getAttribLocation(shdProg, 'aPos');
  gl.enableVertexAttribArray(aShP); gl.vertexAttribPointer(aShP, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, shABuf); gl.bufferData(gl.ARRAY_BUFFER, shA, gl.STATIC_DRAW);
  const aShA = gl.getAttribLocation(shdProg, 'aA');
  gl.enableVertexAttribArray(aShA); gl.vertexAttribPointer(aShA, 1, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, shIdxBuf);
  gl.drawElements(gl.TRIANGLES, shIdx.length, gl.UNSIGNED_SHORT, 0);
  gl.disableVertexAttribArray(aShP); gl.disableVertexAttribArray(aShA);
  gl.depthMask(true);
  gl.disable(gl.BLEND);

  // bike
  gl.useProgram(meshProg);
  const aPos = gl.getAttribLocation(meshProg, 'aPos');
  const aNrm = gl.getAttribLocation(meshProg, 'aNrm');
  const aUv = gl.getAttribLocation(meshProg, 'aUv');
  gl.uniformMatrix4fv(gl.getUniformLocation(meshProg, 'uMvp'), false, mul(vp, modelMat));
  gl.uniformMatrix4fv(gl.getUniformLocation(meshProg, 'uModel'), false, modelMat);
  gl.uniform3fv(gl.getUniformLocation(meshProg, 'uEye'), eye);
  for (const m of meshes) {
    const material = model.materials[m.mat];
    const tex = textures[m.mat];
    gl.uniform1f(gl.getUniformLocation(meshProg, 'uHasTex'), tex ? 1 : 0);
    gl.uniform3fv(gl.getUniformLocation(meshProg, 'uColor'), material.color);
    if (tex) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(gl.getUniformLocation(meshProg, 'uTex'), 0); }
    gl.bindBuffer(gl.ARRAY_BUFFER, m.pos); gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.nrm); gl.enableVertexAttribArray(aNrm); gl.vertexAttribPointer(aNrm, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.uv); gl.enableVertexAttribArray(aUv); gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.idx);
    gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0);
  }
}

const start = performance.now();
function frame(now) {
  const time = freeze !== null ? freeze : Math.max(0, (now - start) / 1000);
  try { draw(time); } catch (e) { console.error('draw failed: ' + (e && e.stack ? e.stack : e)); return; }
  if (freeze !== null) { window.__ready = true; return; }
  window.__ready = true;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
