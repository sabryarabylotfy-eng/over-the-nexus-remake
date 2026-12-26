#!/bin/sh
# Make the Windows build zip.
#   tools/make_build.sh 30
# Copies the game folder into /tmp/otn-build-<n>, unpacks the engine data, stamps
# the build number into READ-ME.txt, and writes OverTheNexus-build<n>.zip with its
# md5 and sha256 next to it. Nothing is downloaded here.
set -e
N=${1:?usage: tools/make_build.sh <build number>}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT=/tmp/otn-build-$N
ZIP=$ROOT/OverTheNexus-build$N.zip
rm -rf "$OUT"; mkdir -p "$OUT"
cp -a "$ROOT/OverTheNexus-core.exe" "$ROOT/OverTheNexus.vbs" "$ROOT/READ-ME.txt" "$ROOT/tools" "$OUT/"
cp -a "$ROOT/app" "$OUT/app"
( cd "$OUT" && tar -xf app/data.tar.xz && rm -f app/data.tar.xz )
cp -a "$ROOT/app/public/icon.ico" "$OUT/OverTheNexus.ico"
sed -i "s/build [0-9][0-9]*/build $N/" "$OUT/READ-ME.txt"
find "$OUT" -name "__*.html" -delete
rm -f "$ZIP"
( cd "$OUT" && zip -r -q "$ZIP" . )
md5sum "$ZIP"; sha256sum "$ZIP"; ls -l "$ZIP"
