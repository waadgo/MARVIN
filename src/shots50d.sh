#!/bin/bash
# v5.0d (stage D, WP6) screenshots into shots50d/, one after another (shot_live.sh stops other test Chromes,
# so never in parallel and never during a test run). States: #v50dui=shot,… in tests_v50dui.js (shotState).
# Synthetic data only (testdata/rA, rB, rC, ref, mov, mov_labels).
#   ./shots50d.sh          every state
#   ./shots50d.sh parts    only the parts sheet in the four themes (step 2)
#   ./shots50d.sh ws       only the workspace states (step 7, see below)
#   ./shots50d.sh d        only the states of steps 8-11 (four themes, XL, iPad size, help layer, drawer)
cd "$(dirname "$0")" || exit 1
# MARVIN 1.0: SHOT_DIR=<folder> writes elsewhere (for before/after comparisons; the default keeps shots50d/)
O="${SHOT_DIR:-shots50d}"
mkdir -p "$O"
# s <hash> <window size> <file> [seconds]: one screenshot, then its size in pixels (read from the PNG header)
s() { ./shot_live.sh "$1" "$2" "$O/$3" "${4:-16}" > /dev/null 2>&1; echo "$3: $(python3 -c "import struct,sys;d=open('$O/$3','rb').read(24);print(struct.unpack('>II',d[16:24]))" 2>/dev/null)"; }
WHAT="${1:-all}"
if [ "$WHAT" = all ] || [ "$WHAT" = parts ]; then
  for th in dark light dim contrast; do s "v50dui=shot,parts,$th" 1600,1000 "parts_$th.png" 10; done
fi
# v5.0d (step 7): both workspaces in the presets Minimal and Everything (dark theme), Register with a colour
# card and with the Rows pop-over open, and Register / Display Everything at iPad size (1180 × 820)
#   ./shots50d.sh ws       only these
if [ "$WHAT" = all ] || [ "$WHAT" = ws ]; then
  for ws in display register; do
    for pr in minimal everything; do s "v50dui=shot,$ws,$pr" 1600,1000 "${ws}_${pr}_1600x1000.png" 14; done
  done
  s "v50dui=shot,register,card" 1600,1000 "register_card_1600x1000.png" 14
  s "v50dui=shot,register,rows" 1600,1000 "register_rows_1600x1000.png" 14
  s "v50dui=shot,register,everything" 1180,820 "register_everything_ipad_1180x820.png" 14
  s "v50dui=shot,display,everything" 1180,820 "display_everything_ipad_1180x820.png" 14
fi
# v5.0d (steps 8-11): both workspaces x Minimal / Everything x the four themes at 1600 x 1000; the start screen;
# XL text at 1024 x 768; Minimal at the iPad's size (1180 x 820); the help layer; the drawer (990 x 720); the
# Numbers card. display_minimal.png / display_everything.png are the dark 1600 x 1000 ones (no longer stale).
#   ./shots50d.sh d        only these
if [ "$WHAT" = all ] || [ "$WHAT" = d ]; then
  for th in dark light dim contrast; do
    for ws in display register; do
      for pr in minimal everything; do s "v50dui=shot,$ws,$pr,$th" 1600,1000 "d_${ws}_${pr}_${th}_1600x1000.png" 14; done
    done
  done
  cp "$O/d_display_minimal_dark_1600x1000.png" "$O/display_minimal.png"
  cp "$O/d_display_everything_dark_1600x1000.png" "$O/display_everything.png"
  s "v50dui=shot,start" 1600,1000 "d_start_1600x1000.png" 10
  for ws in display register; do
    s "v50dui=shot,$ws,minimal,dark,XL" 1024,768 "d_${ws}_minimal_XL_1024x768.png" 14
    s "v50dui=shot,$ws,everything,dark,XL" 1024,768 "d_${ws}_everything_XL_1024x768.png" 14
    s "v50dui=shot,$ws,minimal" 1180,820 "d_${ws}_minimal_ipad_1180x820.png" 14
  done
  s "v50dui=shot,display,help" 1600,1000 "d_display_help_1600x1000.png" 14
  s "v50dui=shot,display,drawer" 990,720 "d_display_drawer_990x720.png" 14
  s "v50dui=shot,register,numbers" 1600,1000 "d_register_numbers_1600x1000.png" 14
fi
echo SHOTSDONE
