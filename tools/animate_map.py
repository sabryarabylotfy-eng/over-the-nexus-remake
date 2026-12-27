# Run from the repo root:  python animate_map.py
# Adds movement to the people on the map. All edits are checked before anything is written.
import sys
P = 'app/public/map.js'

ANIM = """/* movement made in code: the mesh has no animation clips, so the whole model turns, bobs and sways */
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

function charMatrix(cam, npc) {
  const c = Math.cos(anim.yaw), s = Math.sin(anim.yaw);
  const lean = 0.09 * anim.walk, roll = Math.sin(anim.step) * 0.06 * anim.walk;
  const bob = Math.abs(Math.sin(anim.step)) * 0.55 * anim.walk;
  const breath = 1 + Math.sin(anim.t * 2.2) * 0.008 * (1 - anim.walk);
  const cl = Math.cos(lean), sl = Math.sin(lean), cr = Math.cos(roll), sr = Math.sin(roll);
  const feet = new Float32Array([1, 0, 0, 0, 0, breath, 0, 0, 0, 0, 1, 0, 0, -charMesh.base * breath, 0, 1]);
  const sway = new Float32Array([cr, sr, 0, 0, -sr, cr, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const tilt = new Float32Array([1, 0, 0, 0, 0, cl, sl, 0, 0, -sl, cl, 0, 0, 0, 0, 1]);
  const place = new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, npc.x, bob, npc.z, 1]);
  return mul(place, mul(tilt, mul(sway, feet)));
}
"""

src = open(P, 'rb').read().decode('utf-8')
crlf = '\r\n' in src
src = src.replace('\r\n', '\n')

def once(text):
    if src.count(text) != 1:
        sys.exit('No match in map.js: ' + text[:60] + ' - nothing was changed.')
    return src.index(text)

i = once('function charMatrix(cam, npc) {')
j = src.index('\n}\n', i) + 3
src = src[:i] + ANIM + src[j:]

mark = "  // the camera trails him"
once(mark)
src = src.replace(mark, "  animate(dt);\n" + mark)

old = """    const h = PERSON, w = h * who.img.naturalWidth / who.img.naturalHeight;
"""
once(old)
src = src.replace(old, """    // the townsfolk are flat pictures: they breathe, each a little out of step
    const h = PERSON * (1 + 0.018 * Math.sin(anim.t * 2.2 + who.x + who.z));
    const w = PERSON * who.img.naturalWidth / who.img.naturalHeight;
""")

if crlf:
    src = src.replace('\n', '\r\n')
open(P, 'wb').write(src.encode('utf-8'))
print('map.js updated')
