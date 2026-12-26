#!/bin/sh
# Put the renderer the game carries into runtime/.
#
# The game draws its own screen: Chromium ships in the game's folder, so a machine
# that has never had a browser opened on it still runs the game. This downloads
# Electron's Windows build (Chromium plus a thin app shell), unpacks it, and drops
# the locale files the game does not use - the page is English, and the other
# forty-nine language packs are forty-nine megabytes of nothing.
#
#   tools/fetch_runtime.sh            (needs internet once; the game does not)
#
# The result, runtime/, is not kept in git: it is packed into the release zip.
set -e
cd "$(dirname "$0")/.."
VERSION="${ELECTRON_VERSION:-45.8.2}"
OUT=runtime
ZIP="/tmp/electron-v${VERSION}-win32-x64.zip"

if [ -f "$OUT/electron.exe" ]; then
  echo "runtime/ already holds Electron $VERSION"
  exit 0
fi

if [ ! -f "$ZIP" ]; then
  echo "downloading Electron $VERSION for Windows x64..."
  curl -sSL -o "$ZIP" "https://github.com/electron/electron/releases/download/v${VERSION}/electron-v${VERSION}-win32-x64.zip"
fi

rm -rf "$OUT"
mkdir -p "$OUT"
unzip -q "$ZIP" -d "$OUT"

# One language is enough for a game that only speaks English.
find "$OUT/locales" -type f -name '*.pak' ! -name 'en-US.pak' -delete 2>/dev/null || true

echo "runtime/ ready: $(du -sh "$OUT" | cut -f1)"
