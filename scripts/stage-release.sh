#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

upstream_commit=1430c9fc642d586ff91c8d4cbed20aab2c47e473
node_version=24.23.0
ffmpeg_release=autobuild-2026-12-03-12-48
ffmpeg_name=ffmpeg-n8.1.4-linux64-lgpl-shared-8.1
sqlite_name=sqlite3-v5.1.7-napi-v6-linux-x64.tar.gz

if [[ $(uname -s) != Linux || $(uname -m) != x86_64 ]]; then
  echo 'Build this package on Linux x86_64.' >&2
  exit 1
fi
if [[ ! -f upstream/package-lock.json || $(git -C upstream rev-parse HEAD) != "$upstream_commit" ]]; then
  echo 'Initialize the pinned upstream with git submodule update --init.' >&2
  exit 1
fi

cache=${ABS_DOWNLOAD_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/dopame-audiobookshelf}
mkdir -p "$cache" runtime-assets
cache=$(realpath "$cache")
work=$(mktemp -d "$PWD/runtime-assets/.stage.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT

fetch() {
  local name=$1 url=$2 checksum=$3
  if [[ -f "$cache/$name" ]] && (cd "$cache" && printf '%s  %s\n' "$checksum" "$name" | sha256sum --check --status); then
    return
  fi
  curl --fail --silent --show-error --location --retry 3 --retry-all-errors --connect-timeout 15 \
    "$url" --output "$work/$name"
  (cd "$work" && printf '%s  %s\n' "$checksum" "$name" | sha256sum --check)
  cp "$work/$name" "$cache/$name"
}

fetch node.tar.xz "https://nodejs.org/dist/v$node_version/node-v$node_version-linux-x64.tar.xz" \
  2fc22187ff0f84142061112bb34fa8e1f5161172f0735b8aa98ba45917fa2369
fetch ffmpeg-shared.tar.xz "https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/$ffmpeg_release/$ffmpeg_name.tar.xz" \
  067592c3fdd28d343e573c58cf0d372124f5358b8686c57d294d7d571d8117a0
fetch sqlite3.tar.gz "https://github.com/TryGhost/node-sqlite3/releases/download/v5.1.7/$sqlite_name" \
  6d1f7a95e5aca90db1fd6a2839380a021d5ee23d46f2d7c520ded094da813fed

mkdir -p "$work/source" "$work/tools/node" "$work/tools/ffmpeg" "$work/bundle/app" "$work/bundle/bin" "$work/bundle/licenses"
git -C upstream archive "$upstream_commit" | tar -xf - -C "$work/source"
for patch in "$PWD"/patches/*.patch; do
  (cd "$work/source" && patch --batch --forward --fuzz=0 -p1 -i "$patch")
done
mkdir -p "$work/source/server/dopame"
cp src/quality/backend.cjs "$work/source/server/dopame/quality.js"
cp src/quality/DopameBookTools.vue "$work/source/client/components/content/"
mkdir -p "$work/source/client/utils"
cp src/quality/plan.mjs "$work/source/client/utils/dopame-plan.mjs"
tar -xJf "$cache/node.tar.xz" -C "$work/tools/node" --strip-components=1
tar -xJf "$cache/ffmpeg-shared.tar.xz" -C "$work/tools/ffmpeg" --strip-components=1
export PATH="$work/tools/node/bin:$PATH"

echo 'Building the pinned Audiobookshelf server and client'
(
  cd "$work/source"
  npm ci --include=dev --ignore-scripts --no-audit --no-fund --prefer-offline
  npm run build:server
  npm prune --omit=dev --ignore-scripts --no-audit --no-fund --prefer-offline
  tar -xzf "$cache/sqlite3.tar.gz" -C node_modules/sqlite3 build/Release/node_sqlite3.node
  node -e 'const db = new (require("sqlite3").Database)(":memory:", error => { if (error) throw error; db.close() });'
)
(
  cd "$work/source/client"
  npm ci --include=dev --ignore-scripts --no-audit --no-fund --prefer-offline
  ABS_DOPAME=1 npm run generate
)

mkdir -p "$work/bundle/app/client"
cp -a "$work/source/client/dist" "$work/bundle/app/client/"
cp -a "$work/source/dist-server" "$work/source/node_modules" "$work/source/package.json" "$work/bundle/app/"
cp "$work/tools/node/bin/node" "$work/tools/ffmpeg/bin/ffmpeg" "$work/tools/ffmpeg/bin/ffprobe" "$work/bundle/bin/"
cp -a "$work/tools/ffmpeg/lib" "$work/bundle/"
rm -rf "$work/bundle/lib/pkgconfig"
"$work/bundle/bin/ffmpeg" -version >/dev/null
"$work/bundle/bin/ffprobe" -version >/dev/null
cp "$work/source/LICENSE" "$work/bundle/licenses/Audiobookshelf.txt"
cp "$work/tools/node/LICENSE" "$work/bundle/licenses/Node.js.txt"
cp "$work/source/node_modules/sqlite3/LICENSE" "$work/bundle/licenses/node-sqlite3.txt"
for notice in "$work/tools/ffmpeg"/LICENSE* "$work/tools/ffmpeg"/COPYING*; do
  if [[ -f "$notice" ]]; then cp "$notice" "$work/bundle/licenses/FFmpeg-$(basename "$notice")"; fi
done

tar --sort=name --mtime=@0 --owner=0 --group=0 -C "$work/bundle" -cf - app bin lib licenses \
  | gzip -1n > "$work/audiobookshelf-linux-x64.tar.gz"
(cd "$work" && sha256sum audiobookshelf-linux-x64.tar.gz | cut -d ' ' -f 1 > audiobookshelf-linux-x64.sha256)
mv "$work"/audiobookshelf-linux-x64.{tar.gz,sha256} runtime-assets/
ls -lh runtime-assets/audiobookshelf-linux-x64.tar.gz
