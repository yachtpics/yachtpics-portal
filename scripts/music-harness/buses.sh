#!/bin/bash
# Per-bus loudness (pre-level, pre-saturation) of a Sunlit render, in a time window.
# usage: ./buses.sh <mood> <seed> <dur> <end> <cuts> <from> <to>
M=$1; S=$2; D=$3; E=$4; C=$5; A=$6; B=$7
for bus in all guitar bass bed strings bells kit perc; do
  if [ "$bus" = all ]; then SOLO= PROBE=1 node dist/render-debug.cjs /tmp/bus_$bus.wav $M $S $D $E $C >/dev/null
  else SOLO=$bus PROBE=1 node dist/render-debug.cjs /tmp/bus_$bus.wav $M $S $D $E $C >/dev/null; fi
  L=$(ffmpeg -hide_banner -nostats -i /tmp/bus_$bus.wav -af "atrim=$A:$B,ebur128" -f null - 2>&1 | grep -A2 "Integrated" | grep -o "I: *-\?[0-9.]* LUFS" | tail -1)
  echo "$bus $L"
done
