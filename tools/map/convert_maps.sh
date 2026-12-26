#!/bin/sh
# Convert every map model from the ROM to .glb with apicula.
set -e
SRC=/tmp/romex/Data_arc_pac/RPG3D_MAP
OUT=/workspace/native/mapwork/out
TMP=/tmp/mapconv
mkdir -p "$OUT" "$TMP"
n=0
for f in "$SRC"/*.lznsbmd; do
  base=$(basename "$f" .lznsbmd)
  [ -f "$OUT/$base.glb" ] && continue
  python3 - "$f" "$TMP/$base.nsbmd" <<'PY'
import sys
sys.path.insert(0,'/workspace/ygopro/remake/tools')
import lz
d=lz.decompress(open(sys.argv[1],'rb').read())
open(sys.argv[2],'wb').write(d)
PY
  /tmp/apicula/target/release/apicula convert "$TMP/$base.nsbmd" -o "$TMP/$base" -f glb --overwrite >/dev/null 2>&1 || echo "FAIL $base"
  cp "$TMP/$base/$base.glb" "$OUT/$base.glb" 2>/dev/null || true
  cp "$TMP/$base"/*.png "$OUT/" 2>/dev/null || true
  rm -rf "$TMP/$base" "$TMP/$base.nsbmd"
  n=$((n+1))
done
echo "converted $n"
