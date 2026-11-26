#!/bin/bash
# v5.0c screenshots into shots50c/, one after another (shot_live.sh stops other test Chromes, so never
# in parallel and never during a test run). States: T.ui50c in tests_v50mesh.js (mesh, surf, profile)
# and T.ui50c_steps in tests_v50c.js (steps). Synthetic data only (testdata/rA, rB, rC).
cd "$(dirname "$0")" || exit 1
O=shots50c
mkdir -p "$O"
s() { ./shot_live.sh "$1" "$2" "$O/$3" "${4:-16}" > /dev/null 2>&1; echo "$3: $(python3 -c "import struct,sys;d=open('$O/$3','rb').read(24);print(struct.unpack('>II',d[16:24]))" 2>/dev/null)"; }
s 'ui50c=mesh' 1600,1000 display_label_surfaces.png
s 'ui50c=surf' 1600,1000 display_surface_files.png
s 'ui50c=profile' 1600,1000 display_profile_label_shadow.png
s 'ui50c=steps' 1600,1000 register_steps.png
echo SHOTSDONE
