#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

upstream_commit=1430c9fc642d586ff91c8d4cbed20aab2c47e473
node_version=24.23.0
ffmpeg_release=autobuild-2026-11-30-12-45
ffmpeg_name=ffmpeg-n8.1.3-1018-g945159fc5b-linux64-lgpl-shared-8.1
sqlite_name=sqlite3-v5.1.7-napi-v6-linux-x64.tar.gz

if [[ $(uname -s) != Linux || $(uname -m) != x86_64 ]]; then
  echo 'Build this package on Linux x86_64.' >&2
  exit 1
fi
cache=${ABS_DOWNLOAD_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/dopame-audiobookshelf}
mkdir -p "$cache" runtime-assets
cache=$(realpath "$cache")

# A root install and a manual stage can run concurrently in one checkout.
exec 9>runtime-assets/.stage.lock
flock 9
package=audiobookshelf-linux-x64
inputs=$(
  {
    printf '%s\n' "$upstream_commit" "${ABS_FFMPEG_FROM_SOURCE:-0}"
    sha256sum scripts/stage-release.sh patches/*.patch src/quality/*
  } | sha256sum | cut -d ' ' -f 1
)
if [[ -f "runtime-assets/$package.inputs" && $(<"runtime-assets/$package.inputs") == "$inputs" &&
      -f "runtime-assets/$package.sha256" ]]; then
  digest=$(<"runtime-assets/$package.sha256")
  if [[ "$digest" =~ ^[a-f0-9]{64}$ ]] &&
     (cd runtime-assets && printf '%s  %s\n' "$digest" "$package.tar.gz" | sha256sum --check --status); then
    echo 'Using the verified Audiobookshelf runtime bundle.'
    exit 0
  fi
fi

work=$(mktemp -d "$PWD/runtime-assets/.stage.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT

fetch() {
  local name=$1 url=$2 checksum=$3 temp
  if [[ -f "$cache/$name" ]] && (cd "$cache" && printf '%s  %s\n' "$checksum" "$name" | sha256sum --check --status); then
    return
  fi
  curl --fail --silent --show-error --location --retry 2 --retry-connrefused --connect-timeout 15 \
    "$url" --output "$work/$name" || return 1
  (cd "$work" && printf '%s  %s\n' "$checksum" "$name" | sha256sum --check) || return 1
  temp=$(mktemp "$cache/.$name.XXXXXXXX") || return 1
  if cp "$work/$name" "$temp" && mv -f -- "$temp" "$cache/$name"; then
    return 0
  fi
  rm -f -- "$temp"
  return 1
}

mkdir -p "$work/source" "$work/tools/node" "$work/tools/ffmpeg" "$work/bundle/app" "$work/bundle/bin" "$work/bundle/lib" "$work/bundle/licenses"
if command -v git >/dev/null && git rev-parse --show-toplevel >/dev/null 2>&1; then
  if [[ ! -f upstream/package-lock.json && ! -f "$cache/audiobookshelf-source.tar.gz" ]]; then
    git submodule update --init --depth 1 -- upstream || echo 'Git checkout unavailable; using the pinned source archive.'
  fi
  upstream_head=
  if [[ -f upstream/package-lock.json ]]; then
    upstream_head=$(git -C upstream rev-parse HEAD 2>/dev/null || true)
  fi
fi
if [[ ${upstream_head:-} == "$upstream_commit" ]]; then
  git -C upstream archive "$upstream_commit" | tar -xf - -C "$work/source"
else
  fetch audiobookshelf-source.tar.gz "https://codeload.github.com/advplyr/audiobookshelf/tar.gz/$upstream_commit" \
    91eef86158663183c224fb90c158a7cc6567dbc73eef9f748707667b41a21b84
  tar -xzf "$cache/audiobookshelf-source.tar.gz" -C "$work/source" --strip-components=1
fi

fetch node.tar.xz "https://nodejs.org/dist/v$node_version/node-v$node_version-linux-x64.tar.xz" \
  2fc22187ff0f84142061112bb34fa8e1f5161172f0735b8aa98ba45917fa2369
fetch sqlite3.tar.gz "https://github.com/TryGhost/node-sqlite3/releases/download/v5.1.7/$sqlite_name" \
  6d1f7a95e5aca90db1fd6a2839380a021d5ee23d46f2d7c520ded094da813fed

if [[ "${ABS_FFMPEG_FROM_SOURCE:-0}" != 1 ]] &&
   fetch ffmpeg-shared.tar.xz "https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/$ffmpeg_release/$ffmpeg_name.tar.xz" \
     179ac9ed630bb93420b17fd21a4c790cf32e10e6a171ea40decff096d103f727; then
  tar -xJf "$cache/ffmpeg-shared.tar.xz" -C "$work/tools/ffmpeg" --strip-components=1
  cp -a "$work/tools/ffmpeg/lib/." "$work/bundle/lib/"
  rm -rf -- "$work/bundle/lib/pkgconfig"
else
  echo 'Building FFmpeg 8.1.4 from the pinned upstream source.'
  fetch ffmpeg-8.1.4.tar.xz https://ffmpeg.org/releases/ffmpeg-8.1.4.tar.xz \
    8155bdaf6640bfcec206d543a152832d1737a225eb64edf7d9e4f912f0f04bac
  fetch lame-3.100.tar.gz https://deb.debian.org/debian/pool/main/l/lame/lame_3.100.orig.tar.gz \
    ddfe36cab873794038ae2c1210557ad34857a4b6bdc515785d1da9e175b1da1e
  mkdir -p "$work/ffmpeg-source" "$work/lame-source" "$work/tools/lame" "$work/tools/ffmpeg/bin"
  tar -xJf "$cache/ffmpeg-8.1.4.tar.xz" -C "$work/ffmpeg-source" --strip-components=1
  tar -xzf "$cache/lame-3.100.tar.gz" -C "$work/lame-source" --strip-components=1
  jobs=${ABS_BUILD_JOBS:-4}
  (
    cd "$work/lame-source"
    ./configure --prefix="$work/tools/lame" --disable-shared --disable-frontend --with-pic
    make -j "$jobs"
    make install
  ) > "$work/lame-build.log" 2>&1 || { tail -80 "$work/lame-build.log"; exit 1; }
  (
    cd "$work/ffmpeg-source"
    ./configure --disable-autodetect --disable-x86asm --disable-debug --disable-doc --disable-ffplay \
      --disable-shared --enable-static --enable-libmp3lame \
      --extra-cflags="-I$work/tools/lame/include" --extra-ldflags="-L$work/tools/lame/lib"
    make -j "$jobs" ffmpeg ffprobe
    cp ffmpeg ffprobe "$work/tools/ffmpeg/bin/"
  ) > "$work/ffmpeg-build.log" 2>&1 || { tail -80 "$work/ffmpeg-build.log"; exit 1; }
  cp "$work/ffmpeg-source"/COPYING.* "$work/tools/ffmpeg/"
  cp "$work/lame-source/COPYING" "$work/bundle/licenses/LAME.txt"
fi

for patch in "$PWD"/patches/*.patch; do
  (cd "$work/source" && patch --batch --forward --fuzz=0 -p1 -i "$patch")
done
mkdir -p "$work/source/server/dopame"
cp src/quality/backend.cjs "$work/source/server/dopame/quality.js"
cp src/quality/DopameBookTools.vue "$work/source/client/components/content/"
mkdir -p "$work/source/client/utils" "$work/source/client/libs"
cp src/quality/last-library.mjs "$work/source/client/libs/dopame-library.mjs"
cp src/quality/plan.mjs "$work/source/client/utils/dopame-plan.mjs"
tar -xJf "$cache/node.tar.xz" -C "$work/tools/node" --strip-components=1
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
LD_LIBRARY_PATH="$work/bundle/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" "$work/bundle/bin/ffmpeg" -version >/dev/null
LD_LIBRARY_PATH="$work/bundle/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" "$work/bundle/bin/ffprobe" -version >/dev/null
cp "$work/source/LICENSE" "$work/bundle/licenses/Audiobookshelf.txt"
cp "$work/tools/node/LICENSE" "$work/bundle/licenses/Node.js.txt"
cp "$work/source/node_modules/sqlite3/LICENSE" "$work/bundle/licenses/node-sqlite3.txt"
for notice in "$work/tools/ffmpeg"/LICENSE* "$work/tools/ffmpeg"/COPYING*; do
  if [[ -f "$notice" ]]; then cp "$notice" "$work/bundle/licenses/FFmpeg-$(basename "$notice")"; fi
done

tar --sort=name --mtime=@0 --owner=0 --group=0 -C "$work/bundle" -cf - app bin lib licenses \
  | gzip -1n > "$work/audiobookshelf-linux-x64.tar.gz"
(cd "$work" && sha256sum audiobookshelf-linux-x64.tar.gz | cut -d ' ' -f 1 > audiobookshelf-linux-x64.sha256)
printf '%s\n' "$inputs" > "$work/$package.inputs"
mv "$work/$package.tar.gz" "$work/$package.sha256" "$work/$package.inputs" runtime-assets/
ls -lh runtime-assets/audiobookshelf-linux-x64.tar.gz
