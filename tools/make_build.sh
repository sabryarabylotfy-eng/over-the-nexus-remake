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
if [ "$1" = "--check" ]; then CHECK=1; shift; fi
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

# What a build needs that this repository does not carry, and what produces it. A fresh
# clone cannot build on its own: the engine and the Electron runtime are not in git, so
# say which one is missing instead of failing halfway through a copy.
missing=""
need() {
  if [ ! -e "$ROOT/$1" ]; then
    missing="$missing\n  $1  <- $2"
  fi
}
need OverTheNexus.exe          "tools/build_launcher.sh (Go, source in tools/launcher)"
need OverTheNexus-core.exe     "built from the ygopro core; its source is not in this repository"
need OverTheNexus.vbs          "tracked in this repository"
need READ-ME.txt               "tracked in this repository"
need runtime/electron.exe      "tools/fetch_runtime.sh (downloads Electron once)"
need app/data.tar.xz           "tracked in this repository; unpacked into app/data and app/engine"
if [ -n "$missing" ]; then
  echo "cannot make a build, these are missing:" >&2
  printf "%b\n" "$missing" >&2
  exit 1
fi
if [ -n "$CHECK" ]; then
  echo "every input a build needs is present"
  exit 0
fi

rm -rf "$OUT"; mkdir -p "$OUT"
for f in OverTheNexus.exe OverTheNexus-core.exe OverTheNexus.vbs READ-ME.txt; do copy "$ROOT/$f" "$OUT/$f"; done
if [ -f "$ROOT/OverTheNexus-decks.exe" ]; then copy "$ROOT/OverTheNexus-decks.exe" "$OUT/OverTheNexus-decks.exe"; fi
mkdir -p "$OUT/tools"
for f in "$ROOT"/tools/*; do copy "$f" "$OUT/tools/$(basename "$f")"; done

# The game's own window: the Electron app that draws it, and the Chromium it is
# drawn with. Without runtime/ the launcher falls back to a browser window, so a
# build with no runtime is a build that did not finish.
if [ ! -f "$ROOT/runtime/electron.exe" ]; then
  echo "runtime/ is missing: run tools/fetch_runtime.sh first" >&2
  exit 1
fi
mkdir -p "$OUT/desktop"
for f in "$ROOT"/desktop/*; do copy "$f" "$OUT/desktop/$(basename "$f")"; done
mkdir -p "$OUT/runtime"
( cd "$ROOT/runtime" && find . -type f ) | while read -r rel; do
  mkdir -p "$OUT/runtime/$(dirname "$rel")"
  copy "$ROOT/runtime/$rel" "$OUT/runtime/$rel" || exit 1
done

# Every townsman on every map is drawn from the game's own character mesh. Those
# meshes are built out of the ROM rather than kept in git, so the build makes them
# here: a build that shipped without them would draw the flat pictures instead,
# and that is not what this game looks like. If the batch cannot run, the build
# stops rather than shipping a world with no people in it.
echo "building the character meshes"
python3 "$ROOT/tools/map/batch_characters.py" --out "$ROOT/app/public/map/chars" --pose || {
  echo "the character batch failed: stopping rather than shipping a world drawn with sprites" >&2
  exit 1
}

# The notes the readme points at ship with the build: a readme that names a file
# which is not in the folder is worse than one that names none.
mkdir -p "$OUT/docs"
for f in "$ROOT"/docs/*.md; do copy "$f" "$OUT/docs/$(basename "$f")"; done

( cd "$ROOT" && find app -type f ) | while read -r rel; do
  mkdir -p "$OUT/$(dirname "$rel")"
  copy "$ROOT/$rel" "$OUT/$rel" || exit 1
done

( cd "$OUT" && tar -xf app/data.tar.xz && rm -f app/data.tar.xz )
copy "$ROOT/app/public/icon.ico" "$OUT/OverTheNexus.ico"
sed -i "s/build [0-9][0-9]*/build $N/" "$OUT/READ-ME.txt"
# The demo board is a test surface, not part of the game: it never ships.
rm -f "$OUT/app/public/demo.js" "$OUT/app/public/demo-cards.json"
sed -i '/src="\/demo.js"/d' "$OUT/app/public/index.html"
find "$OUT" -name "__*.html" -delete
rm -f "$ZIP"
( cd "$OUT" && zip -r -q "$ZIP" . )
# The zip has to carry the townsfolk, not just claim to. Count what went in
# against what is on disk, and throw the zip away if it came up short.
WANT=$(find "$ROOT/app/public/map/chars" -name '*-mesh.json' | wc -l)
GOT=$(unzip -l "$ZIP" | grep -c 'app/public/map/chars/.*-mesh.json')
if [ "$WANT" -lt 1 ] || [ "$GOT" -lt "$WANT" ]; then
  echo "the zip carries $GOT of the $WANT townsman meshes: not shipping it" >&2
  rm -f "$ZIP"
  exit 1
fi
echo "townsman meshes in the zip: $GOT of $WANT"
md5sum "$ZIP"; sha256sum "$ZIP"; ls -l "$ZIP"
