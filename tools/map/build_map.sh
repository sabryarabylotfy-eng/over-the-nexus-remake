#!/bin/sh
# Build one overworld map end to end: apicula decode, the browser mesh, the walk grid.
#   tools/map/build_map.sh crs02
# The map's name and its NPCs are not in the model, so those come after this and
# are decided per map from the map's own dialogue (see build_map_npcs.py).
set -e
M=${1:?usage: build_map.sh <map id>}
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
SRC=/tmp/romex/Data_arc_pac/RPG3D_MAP/$M.lznsbmd
GLB=/workspace/native/mapwork/out/$M.glb
OUT=$ROOT/app/public/map
[ -f "$SRC" ] || { echo "no such map: $SRC" >&2; exit 1; }
if [ ! -f "$GLB" ]; then
  mkdir -p /tmp/mapconv
  python3 - "$SRC" "/tmp/mapconv/$M.nsbmd" <<'PY'
import sys
sys.path.insert(0, '/workspace/ygopro/remake/tools')
import lz
open(sys.argv[2], 'wb').write(lz.decompress(open(sys.argv[1], 'rb').read()))
PY
  /tmp/apicula/target/release/apicula convert "/tmp/mapconv/$M.nsbmd" -o "/tmp/mapconv/$M" -f glb --overwrite >/dev/null
  mkdir -p /workspace/native/mapwork/out
  cp "/tmp/mapconv/$M/$M.glb" "$GLB"
  cp /tmp/mapconv/$M/*.png /workspace/native/mapwork/out/ 2>/dev/null || true
  rm -rf "/tmp/mapconv/$M" "/tmp/mapconv/$M.nsbmd"
fi
python3 "$ROOT/tools/map/export_mesh.py" "$GLB" "$OUT" "$M"
python3 "$ROOT/tools/map/walkgrid.py" "$GLB" "$OUT" "$M"
echo "built $M"
