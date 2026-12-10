#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
bash scripts/stage-release.sh
mkdir -p dist
cp -a public/. dist/
# The native build discovers this page; keep / exclusively for the local backend.
printf '%s\n' '<!doctype html><html><head><meta charset="utf-8"><title>Audiobookshelf</title><meta http-equiv="refresh" content="0;url=/"></head><body><a href="/">Open Audiobookshelf</a></body></html>' >dist/launch.html
test ! -e dist/index.html || { echo 'dist/index.html would hide the backend home page' >&2; exit 1; }
