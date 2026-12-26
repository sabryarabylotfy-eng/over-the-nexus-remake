#!/bin/sh
# Build OverTheNexus.exe, the game's launcher and window host.
#
# It is a Windows program built from Linux, like the deck writer: no compiler for
# Windows is needed, only Go. The icon comes from app/public/icon.ico and is
# compiled into the exe's resources, so the file the player double-clicks carries
# the game's own icon.
#
#   tools/build_launcher.sh
set -e
cd "$(dirname "$0")/launcher"

# The icon resource, regenerated from the game's own icon each build.
"$(go env GOPATH)/bin/rsrc" -arch amd64 -ico ../../app/public/icon.ico -o rsrc_windows_amd64.syso

CGO_ENABLED=0 GOOS=windows GOARCH=amd64 GOFLAGS=-mod=vendor GOPROXY=off \
  go build -trimpath -ldflags "-H windowsgui -s -w" -o ../../OverTheNexus.exe .

echo "built OverTheNexus.exe"
