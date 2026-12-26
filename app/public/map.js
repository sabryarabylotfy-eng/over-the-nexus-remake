// Crash Town, South Gate - the first map of the game, walked on the game's own
// geometry. The map image and the camera come from the build-time renderer, the
// collision comes from the map's own floor triangles (derived, not from the
// scripts), and the people standing on it are the game's own character models
// with lines taken out of this map's own text file.
const canvas = document.getElementById('map-canvas');
const ctx = canvas.getContext('2d');
const W = canvas.width, H = canvas.height;

let cam = null, walk = null, npcs = [], mapImg = new Image();
let player = { x: 0, z: 0, speed: 6.0 };   // world units per second
let keys = new Set();
let talk = null;                            // { npc, line } while a line is open
let baseHeight = 38, baseDepth = 1;         // a person's height in pixels at the start

Promise.all([
  fetch('/map/crs01-camera.json').then(r => r.json()),
  fetch('/map/crs01-walk.json').then(r => r.json()),
  fetch('/map/crs01-npcs.json').then(r => r.json()),
  new Promise((res) => { mapImg.onload = res; mapImg.src = '/map/crs01.png'; }),
]).then(([c, w, n]) => {
  cam = c; walk = w; npcs = n.npcs || [];
  // start in the middle of the walkable ground, not inside a building
  const start = findStart();
  player.x = start.x; player.z = start.z;
  baseDepth = depthOf(player.x, player.z);
  for (const npc of npcs) { npc.img = new Image(); npc.img.src = `/map/${npc.model}.png`; }
  requestAnimationFrame(loop);
});

function findStart() {
  const n = walk.n;
  for (let r = Math.floor(n/2); r < n; r++) {
    for (let c = Math.floor(n/2); c < n; c++) {
      if (walk.walk[r][c]) return cellCentre(c, r);
    }
  }
  return cellCentre(0, 0);
}
function cellCentre(c, r) {
  const [x0, z0] = walk.min, [x1, z1] = walk.max;
  return { x: x0 + (c + 0.5) * (x1 - x0) / walk.n, z: z0 + (r + 0.5) * (z1 - z0) / walk.n };
}
function walkableAt(x, z) {
  const [x0, z0] = walk.min, [x1, z1] = walk.max;
  const c = Math.floor((x - x0) / (x1 - x0) * walk.n);
  const r = Math.floor((z - z0) / (z1 - z0) * walk.n);
  if (r < 0 || c < 0 || r >= walk.n || c >= walk.n) return false;
  return !!walk.walk[r][c];
}

// world -> screen pixels, using the same projection the map image was rendered with
function project(x, y, z) {
  const eye = cam.eye, fwd = cam.fwd, right = cam.right, up = cam.up, f = cam.f;
  const dx = x - eye[0], dy = y - eye[1], dz = z - eye[2];
  const zc = dx*fwd[0] + dy*fwd[1] + dz*fwd[2];
  if (zc <= 1e-6) return null;
  const xc = dx*right[0] + dy*right[1] + dz*right[2];
  const yc = dx*up[0] + dy*up[1] + dz*up[2];
  return { x: cam.W/2 + (xc*f/zc)*(cam.H/2), y: cam.H/2 - (yc*f/zc)*(cam.H/2), zc };
}
function depthOf(x, z) {
  const p = project(x, 0, z);
  return p ? p.zc : baseDepth;
}
// A person is the same size in the world wherever he stands, so his sprite grows
// as he walks towards the camera and shrinks as he walks away.
function spriteHeight(zc) { return baseHeight * baseDepth / zc; }

const playerImg = new Image();
playerImg.src = '/map/player.png';

let last = 0;
function loop(t) {
  const dt = Math.min(0.05, (t - last) / 1000 || 0); last = t;
  if (!talk) {
    // camera-relative movement: up the screen is -z, right is +x
    let dx = 0, dz = 0;
    if (keys.has('ArrowUp') || keys.has('w')) dz -= 1;
    if (keys.has('ArrowDown') || keys.has('s')) dz += 1;
    if (keys.has('ArrowLeft') || keys.has('a')) dx -= 1;
    if (keys.has('ArrowRight') || keys.has('d')) dx += 1;
    const len = Math.hypot(dx, dz);
    if (len > 0) {
      const step = player.speed * dt;
      const nx = player.x + dx/len*step, nz = player.z + dz/len*step;
      // collide per axis so he slides along a wall instead of sticking
      if (walkableAt(nx, player.z)) player.x = nx;
      if (walkableAt(player.x, nz)) player.z = nz;
    }
  }
  draw();
  requestAnimationFrame(loop);
}

function draw() {
  if (!cam || !walk || !mapImg.complete) return;
  const ground = 0;                                  // the floor sits at y = 0 in this map
  const p = project(player.x, ground, player.z);
  if (!p) return;
  // keep the player at the centre of the view by scrolling the map under him
  const ox = W/2 - p.x * (W / cam.W) * 1.0;
  const oy = H/2 - p.y * (H / cam.H) * 1.0;
  ctx.fillStyle = '#05070c';
  ctx.fillRect(0, 0, W, H);
  const sx = W / cam.W, sy = H / cam.H;
  ctx.drawImage(mapImg, ox, oy, cam.W * sx, cam.H * sy);

  // everyone standing on the map, drawn far to near so the near one is in front
  const people = [];
  for (const npc of npcs) {
    const q = project(npc.x, ground, npc.z);
    if (q) people.push({ zc: q.zc, x: q.x * sx + ox, y: q.y * sy + oy, img: npc.img, npc });
  }
  people.push({ zc: p.zc, x: p.x * sx + ox, y: p.y * sy + oy, img: playerImg, me: true });
  people.sort((a, b) => b.zc - a.zc);
  for (const who of people) {
    const h = spriteHeight(who.zc);
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(who.x, who.y, h * 0.33, h * 0.115, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (who.img && who.img.complete && who.img.naturalWidth) {
      const w = who.img.naturalWidth * h / who.img.naturalHeight;
      ctx.drawImage(who.img, who.x - w/2, who.y - h + h * 0.08, w, h);
    }
  }

  const near = nearest();
  hud(near);
}

function nearest() {
  let best = null, bestD = 0;
  for (const npc of npcs) {
    const d = Math.hypot(npc.x - player.x, npc.z - player.z);
    if (d <= 12 && (best === null || d < bestD)) { best = npc; bestD = d; }
  }
  return best;
}

function hud(near) {
  const hint = document.querySelector('.mh-hint');
  if (hint && hint.dataset.base === undefined) hint.dataset.base = hint.textContent;
  if (hint) hint.textContent = near && !talk
    ? 'E to talk to the person beside you'
    : hint.dataset.base;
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

function startTalk(npc) {
  talk = { npc, line: 0 };
  say(npc.lines[0]);
}

function nextLine() {
  if (!talk) return;
  talk.line += 1;
  if (talk.line >= talk.npc.lines.length) closeTalk();
  else say(talk.npc.lines[talk.line]);
}

addEventListener('keydown', (e) => {
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === 'e' || k === 'Enter' || k === ' ') {
    if (talk) { e.preventDefault(); nextLine(); return; }
    const near = nearest();
    if (near) { e.preventDefault(); startTalk(near); return; }
  }
  if (k === 'Escape' && talk) { closeTalk(); return; }
  window.__keyCount = (window.__keyCount||0)+1;
  keys.add(k);
  if (e.key.startsWith('Arrow')) e.preventDefault();
});
addEventListener('keyup', (e) => { keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key); });

window.__pos = () => ({x: +player.x.toFixed(2), z: +player.z.toFixed(2)});
window.__npcs = () => npcs.map(n => ({ model: n.model, x: n.x, z: n.z, lines: n.lines.length,
  away: +Math.hypot(n.x - player.x, n.z - player.z).toFixed(1) }));
window.__talk = () => (talk ? { model: talk.npc.model, line: talk.line, text: talk.npc.lines[talk.line] } : null);
// A path across the walkable grid, used by the capture to walk to a person the
// way a player would: cell to cell, never through a wall.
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
    for (const [dr, dc] of [[1,0],[-1,0],[0,1],[0,-1]]) {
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
      const nx = player.x + dx/len*step, nz = player.z + dz/len*step;
      if (walkableAt(nx, player.z)) player.x = nx;
      if (walkableAt(player.x, nz)) player.z = nz;
      budget -= step;
    }
  }
  draw();
  return window.__pos();
};
window.__near = () => { const n = nearest(); return n ? n.model : null; };

window.__dbg = () => ({
  keys: [...keys],
  here: walkableAt(player.x, player.z),
  north: walkableAt(player.x, player.z - 0.3),
  east: walkableAt(player.x + 0.3, player.z),
  grid: walk ? walk.n : 0,
  pos: {x:+player.x.toFixed(2), z:+player.z.toFixed(2)}
});

window.__step = (dx, dz, seconds) => {
  const step = player.speed * seconds;
  const nx = player.x + dx*step, nz = player.z + dz*step;
  if (walkableAt(nx, player.z)) player.x = nx;
  if (walkableAt(player.x, nz)) player.z = nz;
  draw();
  return {x:+player.x.toFixed(2), z:+player.z.toFixed(2)};
};
window.__keyCount = 0;

window.__collisionTest = () => {
  // find a blocked cell next to a walkable one, stand on the walkable side and
  // try to walk into the wall
  const n = walk.n;
  for (let r = 1; r < n-1; r++) {
    for (let c = 1; c < n-1; c++) {
      if (!walk.walk[r][c] && walk.walk[r][c-1]) {
        const start = cellCentre(c-1, r), wall = cellCentre(c, r);
        const keep = {x: player.x, z: player.z};
        player.x = start.x; player.z = start.z;
        const before = {x: player.x, z: player.z};
        window.__step(1, 0, 2.0);            // walk hard to the east, into the wall
        const after = {x: player.x, z: player.z};
        const blocked = Math.abs(after.x - wall.x) > 0.001 && after.x <= wall.x + 0.001;
        player.x = keep.x; player.z = keep.z;
        return {from: before, wallAt: wall, after, moved: +(after.x-before.x).toFixed(3), stoppedBeforeWall: blocked};
      }
    }
  }
  return 'no wall found';
};

document.getElementById('map-duel').addEventListener('click', () => { window.location.href = '/index.html'; });
