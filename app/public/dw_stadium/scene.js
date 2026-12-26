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
attribute vec2 aXZ;
uniform mat4 uMvp; uniform mat4 uModel;
varying vec3 vW;
void main() {
  vec4 wp = uModel * vec4(aXZ.x, 0.0, aXZ.y, 1.0);
  vW = wp.xyz;
  gl_Position = uMvp * vec4(aXZ.x, 0.0, aXZ.y, 1.0);
}`;
const ROAD_FS = `
precision mediump float;
varying vec3 vW;
uniform float uTime; uniform float uSpeed; uniform vec3 uEye;
void main() {
  float z = vW.z + uTime * uSpeed;
  float x = vW.x;
  vec3 col = vec3(0.055, 0.062, 0.078);
  // lane dashes down the middle
  float dash = step(mod(z, 9.0), 4.5);
  if (abs(x) < 0.28 && dash > 0.5) col = vec3(0.78, 0.80, 0.86);
  // edge lines
  if (abs(abs(x) - 5.2) < 0.16) col = vec3(0.55, 0.60, 0.70);
  // shoulder
  if (abs(x) > 5.6) col = vec3(0.035, 0.042, 0.055);
  float d = length(vW.xz - uEye.xz);
  float fog = clamp((d - 22.0) / 90.0, 0.0, 1.0);
  col = mix(col, vec3(0.043, 0.055, 0.075), fog);
  gl_FragColor = vec4(col, 1.0);
}`;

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

// ---------- the bike ----------
const model = await (await fetch('model.json')).json();
const S = 4.0 / 28.4;                      // the bike is ~28 units long in its own space
const modelMat = identity(mat4());
modelMat[0] = S; modelMat[5] = S; modelMat[10] = S;
modelMat[13] = 0.45 * S;   // its lowest vertex sits at y=0.94 in model space; put the tyres on the road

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
const roadBuf = buf(new Float32Array([-60, 40, 60, 40, -60, -260, 60, -260]));
const roadIdx = ibuf(new Uint16Array([0, 1, 2, 2, 1, 3]));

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
  quad(walls, [xBack, 14.2, Z0], [xBack, 24, Z0], [xBack, 24, Z1], [xBack, 14.2, Z1], 1, 1);
  quad(walls, [xBack - s * 0.06, 24, Z0], [xBack - s * 0.06, 25.2, Z0], [xBack - s * 0.06, 25.2, Z1], [xBack - s * 0.06, 24, Z1], 1, 1);
}
// end stand
quad(stands, [-46, 0, Z1], [46, 0, Z1], [46, 13, Z1], [-46, 13, Z1], 14, 5);
quad(walls, [-46, 13, Z1], [46, 13, Z1], [46, 26, Z1], [-46, 26, Z1], 1, 1);
// floodlight pylons
for (const px of [-30, 30]) for (const pz of [10, -60, -130]) {
  const w = 0.5;
  quad(walls, [px - w, 0, pz - w], [px + w, 0, pz - w], [px + w, 20, pz - w], [px - w, 20, pz - w], 1, 1);
  quad(walls, [px - w, 20, pz + w], [px + w, 20, pz + w], [px + w, 0, pz + w], [px - w, 0, pz + w], 1, 1);
}
function upload(G) {
  return {
    pos: buf(new Float32Array(G.pos)), nrm: buf(new Float32Array(G.nrm)),
    uv: buf(new Float32Array(G.uv)), idx: ibuf(new Uint16Array(G.idx)), n: G.idx.length,
  };
}
const standMesh = upload(stands), wallMesh = upload(walls);
function drawStadium(vp, eye, prog, attrs) {
  const { aPos, aNrm, aUv } = attrs;
  gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'uMvp'), false, vp);
  gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'uModel'), false, identity(mat4()));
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

// ---------- camera path ----------
function smooth(t) { return t * t * (3 - 2 * t); }
function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

function cameraAt(time) {
  const cycle = time % 13.0;
  if (cycle < 4.5) {
    const t = smooth(cycle / 4.5);
    const eye = t < 0.5
      ? mix([6.2, 2.35, 6.8], [5.6, 3.1, 1.8], smooth(t / 0.5))
      : mix([5.6, 3.1, 1.8], [1.5, 2.1, 5.6], smooth((t - 0.5) / 0.5));
    const look = t < 0.5
      ? mix([0, 0.75, 0], [0, 0.95, -0.3], smooth(t / 0.5))
      : mix([0, 0.95, -0.3], [0, 0.9, -1.4], smooth((t - 0.5) / 0.5));
    return { eye, look };
  }
  const t = smooth(Math.min((cycle - 4.5) / 6.5, 1));
  return {
    eye: mix([1.5, 2.1, 5.6], [1.0, 1.9, 6.8], t),
    look: mix([0, 0.9, -1.4], [0, 0.95, -3.4], t),
  };
}

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.floor(canvas.clientWidth * dpr), h = Math.floor(canvas.clientHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  gl.viewport(0, 0, canvas.width, canvas.height);
}

function draw(time) {
  resize();
  const { eye, look } = cameraAt(time);
  const aspect = canvas.width / canvas.height;
  const proj = perspective(34 * Math.PI / 180, aspect, 0.1, 400);
  const view = lookAt(eye, look, [0, 1, 0]);
  const vp = mul(proj, view);

  gl.clearColor(0.043, 0.055, 0.075, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);

  // road
  gl.useProgram(roadProg);
  gl.uniformMatrix4fv(gl.getUniformLocation(roadProg, 'uMvp'), false, vp);
  gl.uniformMatrix4fv(gl.getUniformLocation(roadProg, 'uModel'), false, identity(mat4()));
  gl.uniform1f(gl.getUniformLocation(roadProg, 'uTime'), time);
  gl.uniform1f(gl.getUniformLocation(roadProg, 'uSpeed'), 14.0);
  gl.uniform3fv(gl.getUniformLocation(roadProg, 'uEye'), eye);
  const aXZ = gl.getAttribLocation(roadProg, 'aXZ');
  gl.bindBuffer(gl.ARRAY_BUFFER, roadBuf);
  gl.enableVertexAttribArray(aXZ);
  gl.vertexAttribPointer(aXZ, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, roadIdx);
  gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
  gl.disableVertexAttribArray(aXZ);

  // stadium
  gl.useProgram(meshProg);
  drawStadium(vp, eye, meshProg, { aPos: gl.getAttribLocation(meshProg,'aPos'), aNrm: gl.getAttribLocation(meshProg,'aNrm'), aUv: gl.getAttribLocation(meshProg,'aUv') });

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
  const time = freeze !== null ? freeze : (now - start) / 1000;
  draw(time);
  if (freeze !== null) { window.__ready = true; return; }
  window.__ready = true;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
