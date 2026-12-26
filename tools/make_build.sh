#!/bin/sh
# Make the Windows build zip.
#   tools/make_build.sh 30
# Copies the game folder into /tmp/otn-build-<n>, unpacks the engine data, stamps
# the build number into READ-ME.txt, and writes OverTheNexus-build<n>.zip with its
# md5 and sha256 next to it. Nothing is downloaded here.
#
# Every copy is retried: this volume throws a transient "Input/output error" on a
# file now and then, and a build that dies halfway is worse than a slow one.
set -e
N=${1:?usage: tools/make_build.sh <build number>}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT=/tmp/otn-build-$N
ZIP=$ROOT/OverTheNexus-build$N.zip

copy() { # copy one file, retrying on a read error
  src=$1; dst=$2
  i=0
  while [ $i -lt 6 ]; do
    if cp -a "$src" "$dst" 2>/dev/null; then return 0; fi
    i=$((i+1)); sleep 1
  done
  echo "FAILED to copy $src" >&2; return 1
}

sh "$ROOT/tools/build_decks.sh" || exit 1
rm -rf "$OUT"; mkdir -p "$OUT"
for f in OverTheNexus-core.exe OverTheNexus.vbs READ-ME.txt; do copy "$ROOT/$f" "$OUT/$f"; done
if [ -f "$ROOT/OverTheNexus-decks.exe" ]; then copy "$ROOT/OverTheNexus-decks.exe" "$OUT/OverTheNexus-decks.exe"; fi
mkdir -p "$OUT/tools"
for f in "$ROOT"/tools/*; do copy "$f" "$OUT/tools/$(basename "$f")"; done

( cd "$ROOT" && find app -type f ) | while read -r rel; do
  mkdir -p "$OUT/$(dirname "$rel")"
  copy "$ROOT/$rel" "$OUT/$rel" || exit 1
done

( cd "$OUT" && tar -xf app/data.tar.xz && rm -f app/data.tar.xz )
copy "$ROOT/app/public/icon.ico" "$OUT/OverTheNexus.ico"
sed -i "s/build [0-9][0-9]*/build $N/" "$OUT/READ-ME.txt"
find "$OUT" -name "__*.html" -delete
rm -f "$ZIP"
( cd "$OUT" && zip -r -q "$ZIP" . )
md5sum "$ZIP"; sha256sum "$ZIP"; ls -l "$ZIP"
