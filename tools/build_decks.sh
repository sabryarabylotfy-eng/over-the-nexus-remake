#!/bin/sh
# Build the deck writer (OverTheNexus-decks.exe) from tools/decksave.
# Go, standard library only: nothing is downloaded, and the same source builds on
# Linux for testing here.
set -e
cd "$(dirname "$0")/decksave"
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 GOFLAGS=-mod=mod GOPROXY=off \
  go build -trimpath -ldflags "-s -w" -o ../../OverTheNexus-decks.exe .
ls -l ../../OverTheNexus-decks.exe
