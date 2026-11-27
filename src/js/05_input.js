      /*************************************************************************
       * 8. POINTER, PEN, TOUCH, WHEEL AND KEYBOARD INPUT (one action per input)
       *************************************************************************/
      // Input map, the same on Windows, macOS and iPadOS in Chrome, Edge, Safari and Firefox:
      //   left button, pen tip, one finger ........ active tool (Paint mode) or crosshair (Nav mode)
      //   middle button, or Alt + left ............ move the crosshair
      //   Ctrl + left (Windows/Linux), Cmd + left (Mac): pan a zoomed view
      //   right button, Shift + left, Ctrl + click on a Mac, pen eraser or barrel button:
      //                                             the "erase" variant of the active tool
      //   wheel, trackpad or touch pinch .......... zoom around the pointer (never the slice)
      //   arrow up / down, + / − .................. slice of the active view (Shift = 10 slices)
      //   two fingers ............................. pinch zoom and pan (cancels an unfinished stroke)
      // After an Apple Pencil or other pen has been used, single fingers navigate instead
      // of painting (palm rejection). While the on-screen "Hold to erase" button is held
      // (finger of the other hand), the pen, mouse or finger draws the erase variant.
      // With "Move layer" on in the Transform panel, a drag moves the selected layer.
      let penSeen = false;
      let eraseHold = false;
      // MARVIN 1.5: tracks an active Display tag drag so `recFlushPending()` can finalize it cleanly.
      let dispTagActiveDrag = null;
      function dispTagFinishDrag(cancelled = false) {
        if (dispTagActiveDrag && typeof dispTagActiveDrag.finish === "function") {
          const fn = dispTagActiveDrag.finish;
          dispTagActiveDrag = null;
          fn(cancelled);
        }
      }

      function isEraseVariant(e) {
        return (
          e.button === 2 ||
          e.button === 5 ||
          (e.buttons & 32) !== 0 ||
          e.shiftKey ||
          (IS_APPLE && e.ctrlKey) ||
          eraseHold
        );
      }
      function isPanModifier(e) {
        return IS_APPLE ? e.metaKey : e.ctrlKey;
      }

      function setActiveAxis(axis) {
        if (state.activeAxis === axis) return;
        state.activeAxis = axis;
        VIEW_IDS.forEach((d, a) => {
          const p = document.getElementById(d.panelId);
          if (p) p.classList.toggle("active-panel", a === axis);
        });
      }

      // Zoom badge in the corner of each slice view: shows "Fit" or the zoom; tap to reset
      function createZoomBadge(axis) {
        const v = views[axis],
          canvas = document.getElementById(v.canvasId);
        if (!canvas || v.zoomBtn) return;
        const btn = document.createElement("button");
        btn.className = "dp-zoom-badge";
        btn.type = "button";
        btn.title = "View zoom: mouse wheel or pinch to zoom, Ctrl/Cmd + drag to pan. Tap to fit [0]";
        btn.textContent = "Fit";
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          resetViewZoom(axis);
        });
        canvas.parentElement.appendChild(btn);
        v.zoomBtn = btn;
      }

      // Zoom factor for one wheel event (1 = ignore it).
      //   Mouse notch (line or page units, or |delta| >= 50 px): ×1.25 per notch, at once.
      //   Small pixel deltas (trackpad): exp(−delta × 0.004); pinch (Ctrl + wheel): × 0.01.
      //   Trackpad momentum: within one gesture (events < 120 ms apart), once the delta has
      //   fallen 4 times in a row and is below half of the gesture's peak, the rest of the
      //   gesture is dropped until the delta rises again or a pause starts a new gesture.
      const WHEEL_NOTCH_ZOOM = 1.25;
      function wheelZoomFactor(e, st, now = performance.now()) {
        const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
        const raw = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        const dy = raw * unit;
        const mag = Math.abs(dy);
        if (!mag) return 1;
        const gap = now - st.t;
        st.t = now;
        if (e.deltaMode !== 0 || mag >= 50) {
          st.prev = st.peak = st.falls = 0;
          st.tail = false;
          const notches = Math.max(1, Math.min(3, Math.round(mag / 100)));
          return Math.pow(WHEEL_NOTCH_ZOOM, dy < 0 ? notches : -notches);
        }
        const pinch = e.ctrlKey || e.metaKey;
        if (!pinch) {
          if (gap > 120) {
            st.peak = mag;
            st.falls = 0;
            st.tail = false;
          } else if (mag < st.prev) st.falls++;
          else if (mag > st.prev * 1.1) {
            st.falls = 0;
            st.tail = false;
          }
          st.peak = Math.max(st.peak, mag);
          st.prev = mag;
          if (st.falls >= 4 && mag < 0.5 * st.peak) st.tail = true;
          if (st.tail) return 1;
        }
        const f = Math.exp(-dy * (pinch ? 0.01 : 0.004));
        return Math.max(0.5, Math.min(2, f));
      }

      function bindSliceCanvasInteractions(canvasId, axis) {
        const canvas = document.getElementById(canvasId);
        if (!canvas) return;
        canvas.style.touchAction = "none";
        createZoomBadge(axis);
        const pointers = new Map(); // pointerId -> { x, y, type }
        let drag = null; // { id, mode: 'tool'|'nav'|'pan', erase, tool, prev, lastX, lastY }
        let gesture = null; // two-finger pinch: { dist, cx, cy }
        const wheelState = { t: 0, prev: 0, peak: 0, falls: 0, tail: false };
        let wheelSliceAcc = 0;
        let noCtxMenu = false; // the next context menu ends a Ctrl + right drag: no menu

        const localXY = (e) => {
          const rect = canvas.getBoundingClientRect();
          return [e.clientX - rect.left, e.clientY - rect.top];
        };
        // Pointer position -> slice coordinates (u, r: float pixels of the slice image)
        const eventToSlice = (e, clamp = false) => {
          const m = views[axis].metrics || computeViewMetrics(views[axis]);
          if (!m) return null;
          const [x, y] = localXY(e);
          let u = (x - m.offsetX) / m.scaleX,
            r = (y - m.offsetY) / m.scaleY;
          const [W, H] = sliceSize(axis);
          if (clamp) {
            u = Math.max(0, Math.min(W - 1e-3, u));
            r = Math.max(0, Math.min(H - 1e-3, r));
          }
          const ui = Math.floor(u),
            ri = Math.floor(r);
          if (ui < 0 || ui >= W || ri < 0 || ri >= H) return null;
          const [i, j, k] = sliceUVToVoxel(axis, ui, ri, state.cursor[axis]);
          return { i, j, k, u: ui, v: ri, fu: u, fv: r };
        };

        const brushExtent = () => {
          const radii = state.useSecondaryBrush ? state.secondaryRadii : state.primaryRadii;
          return Math.ceil(Math.max(radii[0], radii[1], radii[2])) + 1;
        };
        // Paint (or erase) along the segment from the previous point, one voxel step at a time
        const paintSegment = (pt) => {
          const next = [pt.i, pt.j, pt.k],
            prev = drag.prev || next;
          const steps = Math.max(1, ...next.map((v, a) => Math.abs(v - prev[a])));
          for (let n = drag.prev ? 1 : 0; n <= steps; n++)
            paint3DBrushAt(
              ...next.map((v, a) => Math.round(prev[a] + ((v - prev[a]) * n) / steps)),
              axis,
              drag.erase,
            );
          drag.prev = next;
          const R = brushExtent();
          markLabelsDirty([
            Math.min(prev[0], next[0]) - R,
            Math.min(prev[1], next[1]) - R,
            Math.min(prev[2], next[2]) - R,
            Math.max(prev[0], next[0]) + R,
            Math.max(prev[1], next[1]) + R,
            Math.max(prev[2], next[2]) + R,
          ]);
          labelCountsStale = true;
        };

        // Cancel whatever the pointer started (second finger, Esc, pointercancel)
        const cancelDrag = (reason) => {
          if (!drag) return;
          if (drag.mode === "tool") {
            if (drag.tool === "brush" || drag.tool === "erase") {
              if (edit.active) abortEdit();
            } else if (drag.tool === "poly") {
              state.polyPoints = [];
              state.polyAxis = null;
            } else if (drag.tool === "ruler") state.activeCalliperStart = null;
            else if (drag.tool === "tag" && drag.step) {
              if (typeof recCancel === "function") recCancel(drag.step);
              drag.step = null;
            }
          }
          if (dispTagActiveDrag && drag && dispTagActiveDrag.drag === drag) dispTagActiveDrag = null;
          drag = null;
          markOverlayDirty();
          if (reason) showToast(reason);
        };
        canvas._cancelDrag = cancelDrag;

        const removeNearest = (list, pt, maxDist, getUV) => {
          let best = -1,
            bestD = maxDist;
          list.forEach((item, n) => {
            const uv = getUV(item);
            if (!uv) return;
            const d = Math.hypot(uv[0] - pt.u, uv[1] - pt.v);
            if (d <= bestD) {
              bestD = d;
              best = n;
            }
          });
          return best;
        };

        const startTool = (e, pt) => {
          const tool = state.activeTool;
          const erase = tool === "erase" || isEraseVariant(e);
          if (!labelVolume && /^(brush|erase|fill2d|fill3d|poly)$/.test(tool)) {
            drag = null;
            requireSegmentation();
            return;
          }
          if (/^(brush|erase|fill2d|fill3d|poly)$/.test(tool) && segEditBlocked()) {
            drag = null;
            return;
          }
          drag = { id: e.pointerId, mode: "tool", tool, erase, prev: null };
          if (tool === "brush" || tool === "erase") {
            setCursor([pt.i, pt.j, pt.k]);
            beginEdit(erase ? "Erase stroke" : "Paint stroke");
            state.pressureScale = pressureFactor(e);
            paintSegment(pt);
          } else if (tool === "fill2d" || tool === "fill3d") {
            drag = null;
            executeFloodFill(pt.i, pt.j, pt.k, axis, tool === "fill3d", erase ? state.eraseLabelID : null);
          } else if (tool === "poly") {
            state.polyAxis = axis;
            state.polyErase = erase;
            state.polyPoints = [{ u: pt.fu, v: pt.fv }];
            markOverlayDirty(axis);
          } else if (tool === "ruler") {
            if (isEraseVariant(e)) {
              // Erase variant: remove the calliper nearest to the pointer
              drag = null;
              const n = removeNearest(state.callipers, pt, 6, (c) =>
                c.axis === axis ? [(c.u1 + c.u2) / 2, (c.v1 + c.v2) / 2] : null,
              );
              if (n >= 0) {
                state.callipers.splice(n, 1);
                markOverlayDirty();
                showToast("Removed calliper");
              }
              return;
            }
            state.activeCalliperStart = { axis, u1: pt.u, v1: pt.v, i: pt.i, j: pt.j, k: pt.k };
          } else if (tool === "tag") {
            if (isEraseVariant(e)) {
              drag = null;
              const n = removeNearest(state.tagMarkers, pt, 5, (mk) => {
                const [a, b] = voxelToSliceUV(axis, ...mk.ijk);
                return Math.abs(mk.ijk[axis] - state.cursor[axis]) <= 2 ? [a, b] : null;
              });
              if (n >= 0) {
                // a step of the step record (27_record.js): Undo brings the tag point back
                recPush("tags", `removed "${state.tagMarkers[n].name}"`);
                const [mk] = state.tagMarkers.splice(n, 1);
                state.activeMarkerIdx = Math.max(-1, Math.min(state.activeMarkerIdx, state.tagMarkers.length - 1));
                tagsChanged();
                showToast(`Removed tag "${mk.name}" (Undo brings it back)`);
              }
              return;
            }
            // MARVIN 1.5: clicking near an existing Display tag selects and drags it (with single Undo step
            // and automatic disk checkpoint on pointerup); clicking empty slice drops a new tag point.
            const m = views[axis].metrics || computeViewMetrics(views[axis]);
            const [sx, sy] = localXY(e);
            let hitIdx = -1;
            let hitDist = 11;
            for (let idx = 0; idx < state.tagMarkers.length; idx++) {
              const mk = state.tagMarkers[idx];
              if (Math.abs(mk.ijk[axis] - state.cursor[axis]) > 2) continue;
              const [mu, mv] = voxelToSliceUV(axis, ...mk.ijk);
              const mx = m.offsetX + (mu + 0.5) * m.scaleX;
              const my = m.offsetY + (mv + 0.5) * m.scaleY;
              const dist = Math.hypot(mx - sx, my - sy);
              if (dist <= hitDist) {
                hitDist = dist;
                hitIdx = idx;
              }
            }
            if (hitIdx >= 0) {
              state.activeMarkerIdx = hitIdx;
              drag = { id: e.pointerId, mode: "tool", tool: "tag", tagIdx: hitIdx, step: null, moved: false };
              dispTagActiveDrag = { drag, finish: (cancelled) => (cancelled ? cancelDrag() : finishTool()) };
              tagsChanged();
              return;
            }
            drag = null;
            setCursor([pt.i, pt.j, pt.k]);
            placeMarkerAtCursor();
          }
        };

        const moveTool = (e, pt, ptClamped) => {
          const tool = drag.tool;
          if (tool === "brush" || tool === "erase") {
            state.pressureScale = pressureFactor(e);
            if (pt) paintSegment(pt);
          } else if (tool === "tag" && ptClamped && Number.isInteger(drag.tagIdx) && state.tagMarkers[drag.tagIdx]) {
            const mk = state.tagMarkers[drag.tagIdx];
            if (mk.ijk[0] === ptClamped.i && mk.ijk[1] === ptClamped.j && mk.ijk[2] === ptClamped.k) return;
            if (!drag.step) {
              drag.step = recPush("tags", `moved "${mk.name}"`, null, { deferCommit: true });
            }
            drag.moved = true;
            mk.ijk = [ptClamped.i, ptClamped.j, ptClamped.k];
            tagsChanged();
          } else if (tool === "poly") {
            const p = ptClamped;
            if (!p) return;
            const last = state.polyPoints[state.polyPoints.length - 1];
            const m = views[axis].metrics;
            // Keep points at least ~2 screen pixels apart (long strokes stay small)
            if (!last || Math.hypot((p.fu - last.u) * m.scaleX, (p.fv - last.v) * m.scaleY) >= 2) {
              state.polyPoints.push({ u: p.fu, v: p.fv });
              markOverlayDirty(axis);
            }
          } else if (tool === "ruler" && state.activeCalliperStart && ptClamped) {
            state.activeCalliperStart.u2 = ptClamped.u;
            state.activeCalliperStart.v2 = ptClamped.v;
            state.activeCalliperStart.end = [ptClamped.i, ptClamped.j, ptClamped.k];
            markOverlayDirty(axis);
          }
        };

        const finishTool = () => {
          const curDrag = drag;
          if (!curDrag) return;
          const tool = curDrag.tool,
            erase = curDrag.erase;
          if (dispTagActiveDrag && dispTagActiveDrag.drag === curDrag) dispTagActiveDrag = null;
          drag = null;
          if (tool === "brush" || tool === "erase") {
            commitEdit();
          } else if (tool === "tag") {
            if (curDrag.step && curDrag.moved && typeof recCommitStep === "function") {
              recCommitStep(curDrag.step, "done");
            }
          } else if (tool === "poly") {
            if (state.polyPoints.length >= 3)
              fillPolygonLasso(axis, state.cursor[axis], erase ? state.eraseLabelID : null);
            else {
              state.polyPoints = [];
              state.polyAxis = null;
              markOverlayDirty(axis);
            }
          } else if (tool === "ruler") {
            const st = state.activeCalliperStart;
            state.activeCalliperStart = null;
            if (st && st.end) {
              const distMM = distanceMM(st.end, [st.i, st.j, st.k]);
              if (distMM > 0.5) {
                if (state.callipers.length >= 3) state.callipers.shift();
                state.callipers.push({ axis, u1: st.u1, v1: st.v1, u2: st.u2, v2: st.v2, mm: distMM });
                document.getElementById("hudDcDist").textContent = `${distMM.toFixed(1)} mm`;
              }
            }
            markOverlayDirty();
          }
        };

        const startGesture = () => {
          const [a, b] = [...pointers.values()];
          gesture = {
            dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
            cx: (a.x + b.x) / 2,
            cy: (a.y + b.y) / 2,
          };
        };

        canvas.addEventListener("pointerdown", (e) => {
          if (workspaceReleased) return;
          if (e.pointerType === "pen") penSeen = true;
          const [x, y] = localXY(e);
          pointers.set(e.pointerId, { x, y, type: e.pointerType });
          setActiveAxis(axis);
          if (e.pointerType === "touch" && pointers.size >= 2) {
            // Second finger: pinch / pan the view. An unfinished stroke is undone.
            if (drag && drag.mode === "tool") cancelDrag();
            drag = null;
            if (pointers.size === 2) startGesture();
            e.preventDefault();
            return;
          }
          if (pointers.size > 1) return;
          if (e.button !== 0 && e.button !== 1 && e.button !== 2 && e.button !== 5) return;
          e.preventDefault();
          noCtxMenu = false;
          // v5.0 input rules, the same for every tool (Help ▸ Keyboard shortcuts):
          //   Ctrl (⌘ on a Mac) + drag, left or right button: pan
          //   Pan & zoom tool, left button: pan
          //   middle button, Alt + drag, a finger while a pen draws: move the crosshair
          //   Crosshair and Pan & zoom tools: right button = the view's menu (contextmenu below)
          //   drawing tools: right button or Shift = the erase variant of the tool
          const nav = state.interactionMode === "nav";
          const panTool = nav && typeof ui50 === "object" && ui50.navTool === "pan";
          const panMod = isPanModifier(e) && (e.button === 0 || e.button === 2);
          if (panMod || (panTool && e.button === 0 && !e.altKey)) {
            try {
              canvas.setPointerCapture(e.pointerId);
            } catch (err) {}
            drag = { id: e.pointerId, mode: "pan", lastX: x, lastY: y };
            if (e.button === 2) noCtxMenu = true;
            canvas.style.cursor = "grabbing";
            return;
          }
          if (nav && e.button === 2 && !e.altKey) return; // the menu opens on "contextmenu"
          // v5.0 stage B: the crop box's edges and centre square (Crosshair tool)
          if (nav && e.button === 0 && !e.altKey && typeof cropPointerDown === "function" && cropPointerDown(views[axis], x, y)) {
            try {
              canvas.setPointerCapture(e.pointerId);
            } catch (err) {}
            drag = { id: e.pointerId, mode: "crop" };
            return;
          }
          // Register (Move file / Rotate file): the left button moves the file, the right button opens the
          // view's menu like the Crosshair tool (v4.6: it moved the file too, and a right click did nothing)
          if (e.button === 2 && !e.altKey && alignDragEnabled()) return;
          try {
            canvas.setPointerCapture(e.pointerId);
          } catch (err) {}

          const navigate =
            e.button === 1 ||
            e.altKey ||
            nav ||
            (e.pointerType === "touch" && penSeen);
          if (!navigate && alignDragEnabled()) {
            drag = { id: e.pointerId, mode: "move" };
            alignDragStart(axis, e, x, y);
            return;
          }
          const pt = eventToSlice(e);
          if (!pt) return;
          if (navigate) {
            drag = { id: e.pointerId, mode: "nav" };
            setCursor([pt.i, pt.j, pt.k]);
            return;
          }
          startTool(e, pt);
        });

        canvas.addEventListener("pointermove", (e) => {
          const [x, y] = localXY(e);
          const p = pointers.get(e.pointerId);
          if (p) {
            p.x = x;
            p.y = y;
          }
          if (gesture && pointers.size >= 2) {
            const [a, b] = [...pointers.values()];
            const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
            const cx = (a.x + b.x) / 2,
              cy = (a.y + b.y) / 2;
            panView(axis, cx - gesture.cx, cy - gesture.cy);
            zoomViewAt(axis, dist / gesture.dist, cx, cy);
            gesture = { dist, cx, cy };
            return;
          }
          if (!drag) {
            if (typeof cropHoverCursor === "function" && (cropIsOn() || canvas.dataset.cropCursor)) {
              const c = state.interactionMode === "nav" ? cropHoverCursor(views[axis], x, y) : "";
              if (c || canvas.dataset.cropCursor) {
                canvas.style.cursor = c;
                canvas.dataset.cropCursor = c ? "1" : "";
              }
            }
            // Hover: brush outline and HUD readout (mouse, trackpad and Apple Pencil hover)
            if (e.buttons && e.pointerType !== "pen") return;
            const pt = eventToSlice(e);
            const prev = state.hoverVoxel;
            if (pt) {
              state.hoverVoxel = { i: pt.i, j: pt.j, k: pt.k, axis, erase: isEraseVariant(e) };
              renderFlags.hover = [pt.i, pt.j, pt.k];
            } else state.hoverVoxel = null;
            if (prev || state.hoverVoxel) markOverlayDirty(axis);
            return;
          }
          if (e.pointerId !== drag.id) return;
          if (drag.mode === "pan") {
            panView(axis, x - drag.lastX, y - drag.lastY);
            drag.lastX = x;
            drag.lastY = y;
            return;
          }
          if (drag.mode === "move") {
            alignDragMove(axis, e, x, y);
            return;
          }
          if (drag.mode === "crop") {
            cropPointerMove(views[axis], x, y);
            return;
          }
          // Pen strokes arrive at up to 240 Hz: use every coalesced sample
          const samples = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
          const list = samples.length ? samples : [e];
          for (const s of list) {
            if (!drag) break;
            if (drag.mode === "nav") {
              const pt = eventToSlice(s, true);
              if (pt) setCursor([pt.i, pt.j, pt.k]);
              continue;
            }
            moveTool(s, eventToSlice(s), eventToSlice(s, true));
          }
          // MARVIN 1.3: while dragging the crosshair ("nav"), clamp the pointer readout to the
          // image bounds (matching setCursor above) so dragging past a slice edge never leaves stale hover data.
          const pt = drag && drag.mode === "nav" ? eventToSlice(e, true) : eventToSlice(e);
          if (pt) {
            state.hoverVoxel = { i: pt.i, j: pt.j, k: pt.k, axis, erase: drag ? drag.erase : false };
            renderFlags.hover = [pt.i, pt.j, pt.k];
            markOverlayDirty(axis);
          } else if (!drag) {
            state.hoverVoxel = null;
          }
        });

        const endPointer = (e, cancelled) => {
          pointers.delete(e.pointerId);
          if (gesture && pointers.size < 2) gesture = null;
          if (!drag || e.pointerId !== drag.id) return;
          try {
            canvas.releasePointerCapture(e.pointerId);
          } catch (err) {}
          if (drag.mode === "pan") {
            canvas.style.cursor = "";
            drag = null;
            return;
          }
          if (drag.mode === "nav") {
            drag = null;
            return;
          }
          if (drag.mode === "move") {
            drag = null;
            alignDragEnd(cancelled);
            return;
          }
          if (drag.mode === "crop") {
            drag = null;
            cropPointerUp(cancelled);
            return;
          }
          if (cancelled) cancelDrag();
          else finishTool();
        };
        canvas.addEventListener("pointerup", (e) => endPointer(e, false));
        canvas.addEventListener("pointercancel", (e) => endPointer(e, true));
        canvas.addEventListener("lostpointercapture", (e) => {
          if (drag && e.pointerId === drag.id && pointers.has(e.pointerId)) endPointer(e, false);
        });
        canvas.addEventListener("pointerleave", (e) => {
          if (e.pointerType === "touch") return;
          if (state.hoverVoxel && state.hoverVoxel.axis === axis && !drag) {
            state.hoverVoxel = null;
            renderFlags.hud = true;
            markOverlayDirty(axis);
          }
        });

        // No browser menu on a view. With the Crosshair or Pan & zoom tool the right button
        // opens the view's menu; with a drawing tool it is the erase variant of that tool.
        canvas.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          const after = noCtxMenu;
          noCtxMenu = false;
          if (after || isPanModifier(e) || e.altKey || workspaceReleased) return;
          if ((state.interactionMode !== "nav" && !alignDragEnabled()) || e.pointerType === "touch" || e.pointerType === "pen") return;
          if (typeof openViewMenu === "function") openViewMenu(axis, e.clientX, e.clientY, eventToSlice(e));
        });
        canvas.addEventListener("mousedown", (e) => {
          if (e.button === 1) e.preventDefault();
        });
        canvas.addEventListener("auxclick", (e) => e.preventDefault());

        // Wheel = zoom around the pointer, never the slice (slices: arrow up / down, + / −).
        // A mouse-wheel notch is one fixed zoom step, applied at once. Trackpads send many
        // small deltas: these zoom in proportion, and the "momentum" tail that keeps coming
        // after the fingers leave the pad is dropped, so the zoom stops when the hand stops.
        canvas.addEventListener("wheel", (e) => {
          e.preventDefault();
          if (workspaceReleased) return;
          setActiveAxis(axis);
          // Settings ▸ Wheel = slice: one slice per notch (Ctrl/⌘ + wheel or a pinch still zooms)
          if (typeof settingsWheelIsSlice === "function" && settingsWheelIsSlice() && !e.ctrlKey && !e.metaKey) {
            const d = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
            if (Math.abs(d) >= 50) wheelSliceAcc = d;
            else wheelSliceAcc += d;
            if (Math.abs(wheelSliceAcc) < 40) return;
            stepSlice(axis, wheelSliceAcc > 0 ? -1 : 1);
            wheelSliceAcc = 0;
            return;
          }
          const f = wheelZoomFactor(e, wheelState);
          if (f === 1) return;
          const [x, y] = localXY(e);
          zoomViewAt(axis, f, x, y);
        }, { passive: false });

        // Safari (macOS trackpad pinch) sends gesture events instead of Ctrl + wheel
        let gestureScale = 1;
        canvas.addEventListener("gesturestart", (e) => {
          e.preventDefault();
          gestureScale = 1;
        });
        canvas.addEventListener("gesturechange", (e) => {
          e.preventDefault();
          if (pointers.size >= 2) return; // iPad touch pinch is handled by pointer events
          const [x, y] = localXY(e);
          zoomViewAt(axis, e.scale / gestureScale, x, y);
          gestureScale = e.scale;
        });
        canvas.addEventListener("gestureend", (e) => e.preventDefault());
      }

      // Esc cancels a lasso or calliper in progress on any view
      function cancelActiveDrawing() {
        let any = false;
        for (const d of VIEW_IDS) {
          const c = document.getElementById(d.canvasId);
          if (c && c._cancelDrag) c._cancelDrag();
        }
        if (state.polyPoints.length || state.activeCalliperStart) any = true;
        state.polyPoints = [];
        state.polyAxis = null;
        state.activeCalliperStart = null;
        markOverlayDirty();
        return any;
      }

      /*************************************************************************
       * 8B. KEYBOARD SHORTCUTS (desktop MNI Display parity, no browser clashes)
       *************************************************************************/
      function isTypingTarget(el) {
        if (!el) return false;
        if (el.isContentEditable) return true;
        const tag = el.tagName;
        if (tag === "TEXTAREA" || tag === "SELECT") return true;
        if (tag !== "INPUT") return false;
        return !["button", "checkbox", "radio", "color", "file", "submit", "reset"].includes(
          (el.type || "").toLowerCase(),
        );
      }

      // v5.0d (stage D, WP1d): one handler, the keys from the table of actions (35_keys.js: ACTIONS,
      // keyString, keysFind, keysRun) instead of the `if` and `switch` lines of 5.0c. The guards keep
      // 5.0c's order:
      //   1. typing in a text field, a select or an editable text: nothing (Esc leaves the field)
      //   2. the radial menu open: its own keys first (07_menu.js; the Colour page asks the keymap)
      //   3. a load in progress: Esc stops it, every other key is held
      //   4. the Ctrl keys of phase "always" (Undo, Redo, Save a version, Open): also with a dialog open
      //   5. Esc: the fixed chain (a drag, a menu, a dialog, a drawing, Move / Rotate, back to four views,
      //      the sliding left bar); Esc cannot be given to an action (Settings ▸ Keys refuses it)
      //   6. the keyboard-sheet key (phase "sheet": it also closes the sheet, which is a dialog)
      //   7. a dialog open, or the Instructions / About tab: nothing more
      //   8. Move or Rotate on in Register: the keys of context "move" (alignHandleKey, 14_align.js)
      //   9. the landmark tool on: the keys of context "landmark" (Delete, Backspace)
      //  10. the page's keys (context "")
      // Every 5.0c key is the default key of the action with its 5.0c meaning, so the older suites press
      // the same keys with the same result.
      function handleGlobalKeydown(e) {
        const key = e.key || "";
        if (isTypingTarget(e.target)) {
          if (key === "Escape") e.target.blur();
          return;
        }
        if (radialMenu.open) {
          if (radialMenuHandleKey(e)) {
            e.preventDefault();
            return;
          }
        }
        if (ioProgress.active) {
          if (key === "Escape") cancelLoad();
          e.preventDefault();
          return;
        }
        // Shortcuts that work everywhere (also with a dialog open): the Ctrl keys of phase "always"
        const always = keysFind(e, "", "always");
        if (always && keyParse(keyString(e)).ctrl) {
          keysRun(always, e);
          return;
        }
        if (key === "Escape") {
          if (typeof filesDragCancel === "function" && filesDragCancel()) return;
          // v5.0d: an open drag of a Register column by its grip (24_register.js)
          if (typeof regColDragCancel === "function" && regColDragCancel()) return;
          if (typeof closeCtxMenu === "function" && closeCtxMenu()) return;
          if (typeof helpMenuOpen === "function" && helpMenuOpen()) return toggleHelpMenu(false);
          if (typeof viewStateMenuOpen === "function" && viewStateMenuOpen()) return toggleViewStateMenu(false);
          if (closeTopModal()) return;
          if (cancelActiveDrawing()) return;
          // then: leave the Transform panel's Move / Rotate mode
          if (alignUI.mode !== "off") return alignSetMode("off");
          // then: back to four views, then close the sliding left bar (Touch layout)
          if (typeof ui50 === "object" && ui50.maxPanel) return toggleViewMax(null);
          if (typeof ui50 === "object" && ui50.leftOverlay) return setLeftBarOverlay(false);
          return;
        }
        // the keyboard sheet's key (5.0c "?"): opens the sheet when no dialog is open, closes it when open
        const sheet = keysFind(e, "", "sheet");
        if (sheet) {
          keysRun(sheet, e);
          return;
        }
        if (anyModalOpen()) return;
        if (document.body.classList.contains("dp-guide-open")) return; // Instructions or About tab

        // Transform panel's Move / Rotate on: the move and turn keys (context "move")
        if (alignHandleKey(e)) {
          e.preventDefault();
          return;
        }
        // the landmark tool: Delete / Backspace remove the selected landmark (context "landmark")
        if (typeof lmToolOn === "function" && lmToolOn()) {
          const lm = keysFind(e, "landmark");
          if (lm) {
            keysRun(lm, e);
            return;
          }
        }
        // the page's keys (slices, labels, tools, files, menus, …)
        const action = keysFind(e, "");
        if (action) keysRun(action, e);
      }
      // v4.5: X switches between the brush and the eraser (from any other tool: the eraser)
      // v5.0: X makes the brush or the eraser the active tool (without a segmentation it
      // only says that one is needed)
      function toggleBrushEraser() {
        const next = state.activeTool === "erase" && state.interactionMode === "paint" ? "brush" : "erase";
        if (!labelVolume) {
          state.activeTool = next;
          updateToolStrip();
          return showToast(`${next === "erase" ? "Eraser" : "Brush"}: needs a segmentation (New segmentation… in the tool strip)`);
        }
        pickTool(next);
        // v5.0d (WP1d): the key named in the toast is the key in use (35_keys.js keyHint; default X)
        const back = keyHint("tool.brushEraser");
        showToast(`${next === "erase" ? "Eraser" : "Brush"}${back ? ` (${shortcutKeyText(back)} switches back)` : ""}`);
      }
      // N: the Crosshair ↔ the last tool used before it
      function toggleCrosshairTool() {
        // v5.0d (WP1d): the key named in the toasts is the key in use (35_keys.js keyHint; default N)
        const nk = shortcutKeyText(keyHint("tool.crosshairToggle"));
        if (state.interactionMode === "nav") {
          const t = state.activeTool;
          if (SEG_TOOL_RE.test(t) && !labelVolume) {
            state.interactionMode = "paint";
            updateToolStrip();
            return showToast(`${TOOL_NAMES[t] || t}: needs a segmentation${nk ? ` (${nk}: back to the Crosshair)` : ""}`);
          }
          pickTool(t);
          showToast(`${TOOL_NAMES[t] || t}${nk ? ` (${nk}: Crosshair)` : ""}`);
        } else {
          pickTool("cross");
          showToast(`Crosshair${nk ? ` (${nk}: back to the last tool)` : ""}`);
        }
      }
      function handleGlobalKeyup(e) {
        if ((e.key === " " || e.code === "Space") && !isTypingTarget(e.target)) e.preventDefault();
      }
