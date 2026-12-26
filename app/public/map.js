// Crash Town, South Gate - the first map of the game, walked on the game's own
// geometry. The map image and the camera come from the build-time renderer, the
// collision comes from the map's own floor triangles (derived, not from the scripts).
const canvas = document.getElementById('map-canvas');
const ctx = canvas.getContext('2d');
const W = canvas.width, H = canvas.height;

let cam = null, walk = null, mapImg = new Image();
let player = { x: 0, z: 0, speed: 6.0 };   // world units per second
let keys = new Set();

Promise.all([
  fetch('/map/crs01-camera.json').then(r => r.json()),
  fetch('/map/crs01-walk.json').then(r => r.json()),
  new Promise((res) => { mapImg.onload = res; mapImg.src = '/map/crs01.png'; }),
]).then(([c, w]) => {
  cam = c; walk = w;
  // start in the middle of the walkable ground, not inside a building
  const start = findStart();
  player.x = start.x; player.z = start.z;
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
  return { x: cam.W/2 + (xc*f/zc)*(cam.H/2), y: cam.H/2 - (yc*f/zc)*(cam.H/2) };
}

const playerImg = new Image();
playerImg.src = '/map/player.png';

let last = 0;
function loop(t) {
  const dt = Math.min(0.05, (t - last) / 1000 || 0); last = t;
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
  // the character, standing on his own shadow
  const px = p.x * sx + ox, py = p.y * sy + oy;
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.ellipse(px, py, 26, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  if (playerImg.complete) {
    const h = 78, w = playerImg.width * h / playerImg.height;
    ctx.drawImage(playerImg, px - w/2, py - h + 6, w, h);
  }
}

addEventListener('keydown', (e) => { window.__keyCount = (window.__keyCount||0)+1; keys.add(e.key.length === 1 ? e.key.toLowerCase() : e.key); if (e.key.startsWith('Arrow')) e.preventDefault(); });
addEventListener('keyup', (e) => { keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key); });

window.__pos = () => ({x: +player.x.toFixed(2), z: +player.z.toFixed(2)});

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
