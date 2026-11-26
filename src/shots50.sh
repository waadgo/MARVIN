#!/bin/bash
# v5.0 screenshots into shots50/, one after another (shot_live.sh stops other test Chromes, so never in parallel)
cd "$(dirname "$0")" || exit 1
O=shots50
s() { ./shot_live.sh "$1" "$2" "$O/$3" "${4:-14}" > /dev/null 2>&1; echo "$3: $(python3 -c "import struct,sys;d=open('$O/$3','rb').read(24);print(struct.unpack('>II',d[16:24]))" 2>/dev/null)"; }
s 'ui50=start' 1600,1000 start.png 10
s 'ui50=viewer' 1600,1000 viewer.png
s 'ui50=display' 1600,1000 display.png
s 'ui50=display;theme=dark' 1600,1000 theme_dark.png
s 'ui50=display;theme=light' 1600,1000 theme_light.png
s 'ui50=display;theme=contrast' 1600,1000 theme_contrast.png
s 'ui50=display;theme=dim' 1600,1000 theme_dim.png
s 'ui50=register' 1600,1000 register.png
s 'ui50=settings' 1600,1000 settings.png
s 'ui50=settings;theme=light' 1600,1000 settings_light.png
s 'ui50=shortcuts' 1600,1000 shortcuts.png
s 'ui50=viewmenu' 1600,1000 viewmenu.png
s 'ui50=filemenu' 1600,1000 filemenu.png
s 'ui50=help' 1600,1000 help.png
s 'ui50=maxed' 1600,1000 maxed.png
s 'ui50=display;layout=touch' 1024,768 touch_1024.png
s 'ui50=left;layout=touch' 1024,768 touch_1024_left.png
s 'ui50=display;layout=mouse;ts=XL' 1024,768 xl_1024.png
s 'ui50=display;layout=touch;ts=XL' 1024,768 xl_1024_touch.png
s 'sim=demo' 1600,1000 sim_demo.png 12
s 'ui50=profile' 1600,1000 profile.png
echo SHOTSDONE
