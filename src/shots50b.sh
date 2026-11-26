#!/bin/bash
# v5.0 stage B screenshots into shots50b/, one after another (shot_live.sh stops other test Chromes,
# so never in parallel and never during a test run). States: T.ui50b in tests_v50b.js.
cd "$(dirname "$0")" || exit 1
O=shots50b
mkdir -p "$O"
s() { ./shot_live.sh "$1" "$2" "$O/$3" "${4:-14}" > /dev/null 2>&1; echo "$3: $(python3 -c "import struct,sys;d=open('$O/$3','rb').read(24);print(struct.unpack('>II',d[16:24]))" 2>/dev/null)"; }
s 'ui50b=grid' 1600,1000 display_1mm_03mm.png
s 'ui50b=gridzoom' 1600,1000 display_1mm_03mm_zoom.png
s 'ui50b=reg' 1600,1000 register_3vols.png
s 'ui50b=merged=blend' 1600,1000 merged_blend.png
s 'ui50b=merged=checker' 1600,1000 merged_checker.png
s 'ui50b=merged=two' 1600,1000 merged_two.png
s 'ui50b=merged=flicker' 1600,1000 merged_flicker.png
s 'ui50b=lm' 1600,1000 landmarks_table.png
s 'ui50b=crop' 1600,1000 display_crop.png
s 'ui50b=rows' 1600,1000 register_rows_reshaped.png
s 'ui50b=grid2' 1600,1000 register_2x2.png
echo SHOTSDONE
