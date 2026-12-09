#!/usr/bin/env bash
set -euo pipefail
destination=${1:-"$PWD/Harbor Signal.mp3"}
title=${2:-Harbor Signal}
case "$title" in 'Harbor Signal'|'Beacon Passage') ;; *) echo 'Use Harbor Signal or Beacon Passage' >&2; exit 2;; esac
ffmpeg=${FFMPEG:-ffmpeg}
temporary=$(mktemp -d)
trap 'rm -rf -- "$temporary"' EXIT

cat > "$temporary/metadata.txt" <<METADATA
;FFMETADATA1
title=$title
artist=Fixture Author
album=$title
genre=Audiobook
[CHAPTER]
TIMEBASE=1/1000
START=0
END=18000
title=Departure
[CHAPTER]
TIMEBASE=1/1000
START=18000
END=41000
title=Across the bay
[CHAPTER]
TIMEBASE=1/1000
START=41000
END=62000
title=Landfall
METADATA

"$ffmpeg" -nostdin -hide_banner -loglevel error -y \
  -f lavfi -i 'color=c=0x123047:s=320x320:d=1' \
  -vf 'drawbox=x=35:y=70:w=250:h=10:color=0xe7c887:t=fill,drawbox=x=50:y=100:w=220:h=3:color=white:t=fill,drawbox=x=100:y=180:w=120:h=70:color=0x568875:t=fill' \
  -frames:v 1 "$temporary/cover.jpg"

"$ffmpeg" -nostdin -hide_banner -loglevel error -y \
  -f lavfi -i 'sine=frequency=329.63:sample_rate=44100:duration=62' \
  -f ffmetadata -i "$temporary/metadata.txt" -i "$temporary/cover.jpg" \
  -map 0:a -map 2:v -map_metadata 1 -map_chapters 1 \
  -af 'volume=0.5' -c:a libmp3lame -b:a 80k -c:v copy \
  -disposition:v attached_pic -metadata:s:v title=Cover -metadata:s:v comment='Cover (front)' \
  -id3v2_version 3 "$destination"
