#!/bin/sh
# shot.sh <name> <out.png> [query] : 2560x1440 headless Edge screenshot of wallpapers/animated/mocha-<name>
P="${TEMP:-/tmp}/mocha-shot-profile"
timeout 60 "/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" --headless=new --disable-gpu --hide-scrollbars \
  --user-data-dir="$P" --window-size=2560,1440 --virtual-time-budget=3000 --screenshot="$2" \
  "file:///C:/_wallpaperz/wallpapers/animated/mocha-$1/index.html$3" >/dev/null 2>&1
