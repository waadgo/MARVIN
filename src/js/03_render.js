
      /*************************************************************************
       * 4B. SLICE RENDERING: one cached image per view, zoom / pan, HiDPI,
       *     a single animation-frame scheduler and overlay-only redraws
       *************************************************************************/
      const VIEW_IDS = [
        { canvasId: "canvasSagittal", panelId: "panelSagittal", name: "Sagittal" },
        { canvasId: "canvasCoronal", panelId: "panelCoronal", name: "Coronal" },
        { canvasId: "canvasAxial", panelId: "panelAxial", name: "Axial" },
      ];
      const views = VIEW_IDS.map((d, axis) => ({
        ...d,
        axis,
        canvas: null,
        ctx: null,
        base: null,
        baseCtx: null,
        img: null,
        img32: null,
        zoom: 1,
        panX: 0,
        panY: 0,
        baseDirty: true,
        overlayDirty: true,
        metrics: null,
        cssW: 0,
        cssH: 0,
        dpr: 1,
        zoomBtn: null,
      }));
      // v5.0 stage B: a "space" is a slice grid (dims, P = grid voxel → world mm), its own crosshair,
      // the files drawn in it and its views (one canvas per anatomical plane). The main space is the
      // Display grid: its numbers are the globals (viewDims(), state.cursor, anchorToWorld()), so the
      // painting code, which works on those globals, does not change. Register adds one space per
      // volume and one for Merged (js/24_register.js).
      const mainSpace = {
        id: "main",
        kind: "main",
        get dims() {
          return viewDims();
        },
        get P() {
          return anchorToWorld();
        },
        get cursor() {
          return state.cursor;
        },
        set cursor(c) {
          state.cursor = c;
        },
        views,
        geom: (L) => L, // the layer's matrix in this space: L.M, L.fast (updateLayerMatrices)
        drawList: () => layers,
        showSeg: true,
      };
      for (const v of views) v.space = mainSpace;
      // slice image size and slice coordinates of a space (axis 0 sagittal, 1 coronal, 2 axial)
      function spaceSliceSize(sp, axis) {
        const d = sp.dims;
        return sliceAxes(axis).map((a) => d[a]);
      }
      function spaceVoxelToUV(sp, axis, i, j, k) {
        const d = sp.dims;
        if (axis === 0) return [j, d[2] - 1 - k];
        if (axis === 1) return [i, d[2] - 1 - k];
        return [i, d[1] - 1 - j];
      }
      function spaceUVToVoxel(sp, axis, u, v, s) {
        const [W, H] = spaceSliceSize(sp, axis);
        const uu = Math.max(0, Math.min(W - 1, u)),
          vv = Math.max(0, Math.min(H - 1, H - 1 - v));
        if (axis === 0) return [s, uu, vv];
        if (axis === 1) return [uu, s, vv];
        return [uu, vv, s];
      }
      // the views drawn now: the three Display views, or the Register columns' views while the
      // Register workspace shows its columns (the Display views are hidden then)
      function allViews() {
        return typeof regActive === "function" && regActive() ? regViews() : views;
      }
      function regViewsNow() {
        return typeof regActive === "function" && regActive() ? regViews() : [];
      }
      const renderFlags = {
        profile: true,
        lut: true,
        hud: true,
        planes: true,
        hover: null,
      };
      let renderScheduled = false;
      let histogramStale = true;
      let renderErrorShown = false;
      // Slice background (Settings): SLICE_FILL outside the volume, BG_PIXEL under voxels shown
      // as transparent. Default rgb(5,7,10) and rgb(8,12,22), as in v4.6
      let BG_PIXEL = ((255 << 24) | (22 << 16) | (12 << 8) | 8) >>> 0; // rgb(8,12,22)
      let SLICE_FILL = "rgb(5, 7, 10)";
      function setSliceBackground(fill, under) {
        SLICE_FILL = `rgb(${fill[0]}, ${fill[1]}, ${fill[2]})`;
        BG_PIXEL = ((255 << 24) | (under[2] << 16) | (under[1] << 8) | under[0]) >>> 0;
      }
      const bigLabelColors = new Map();
      let bigLabelColorsVersion = -1;

      function maxDPR() {
        return Math.min(2, window.devicePixelRatio || 1);
      }
      function scheduleRender() {
        if (renderScheduled) return;
        renderScheduled = true;
        requestAnimationFrame(renderFrame);
      }
      function renderFrame() {
        renderScheduled = false;
        if (workspaceReleased) return;
        if (document.body.classList.contains("dp-guide-open")) return; // Instructions or About tab
        const step = (fn) => {
          try {
            fn();
          } catch (err) {
            console.error(err);
            if (!renderErrorShown) {
              renderErrorShown = true;
              showToast(`Display error: ${err.message}`);
            }
          }
        };
        for (const v of allViews()) {
          if (v.baseDirty) {
            v.baseDirty = false;
            v.overlayDirty = true;
            step(() => renderViewBase(v));
          }
          if (v.overlayDirty) {
            v.overlayDirty = false;
            step(() => composeView(v));
          }
        }
        if (renderFlags.profile) {
          renderFlags.profile = false;
          step(renderIntensityProfilePlot);
        }
        if (renderFlags.lut) {
          renderFlags.lut = false;
          step(renderLUTAndHistogram);
          // v5.0d: the colour bars of the Register column heads (colours and the two numbers under
          // them) are drawn in the same frame as the Colour panel, whatever control changed the
          // colour map or the window (in 5.0c they were stale until the columns were rebuilt)
          if (typeof regActive === "function" && regActive()) step(regRefreshHeads);
        }
        if (renderFlags.hud) {
          renderFlags.hud = false;
          step(updateCursorReadouts);
        }
        if (renderFlags.hover) {
          const h = renderFlags.hover;
          renderFlags.hover = null;
          step(() => updateStatusHUD(h[0], h[1], h[2]));
        }
        if (renderFlags.planes) {
          renderFlags.planes = false;
          step(update3DSlicePlanes);
        }
      }
      function markViewsDirty() {
        checkViewFrame();
        for (const v of views) v.baseDirty = true;
        for (const v of regViewsNow()) v.baseDirty = true;
        renderFlags.profile = renderFlags.lut = true;
        renderFlags.hud = renderFlags.planes = true;
        scheduleRender();
      }
      function markOverlayDirty(axis) {
        for (const v of views) if (axis === undefined || v.axis === axis) v.overlayDirty = true;
        for (const v of regViewsNow()) v.overlayDirty = true;
        scheduleRender();
      }
      // Re-render only the views whose current slice crosses the edited box
      function markLabelsDirty(bbox) {
        for (const v of views) {
          const a = v.axis,
            c = state.cursor[a];
          if (!bbox || (c >= bbox[a] && c <= bbox[a + 3])) v.baseDirty = true;
        }
        for (const v of regViewsNow()) v.baseDirty = true;
        // v5.0c: the profile shades the current label, so it follows the painting
        if (state.fourthMode === "profile" && state.profileShadow !== false) renderFlags.profile = true;
        scheduleRender();
      }
      function refreshAllViews() {
        markViewsDirty();
        request3D();
      }
      // Cursor moved: the views of the changed axes need a new slice, all need new crosshairs
      function cursorChanged(changedAxes = [0, 1, 2]) {
        for (const a of changedAxes) views[a].baseDirty = true;
        for (const v of views) v.overlayDirty = true;
        renderFlags.profile = renderFlags.hud = renderFlags.planes = true;
        scheduleRender();
      }
      function setCursor(ijk) {
        const D = viewDims();
        const next = ijk.map((v, a) => Math.max(0, Math.min(D[a] - 1, Math.round(v))));
        const changed = [0, 1, 2].filter((a) => next[a] !== state.cursor[a]);
        state.cursor = next;
        if (changed.length) {
          syncScrubberSliders();
          cursorChanged(changed);
        }
      }

      function renderViewBase(v) {
        const a = v.axis,
          sp = v.space || mainSpace,
          d = sp.dims;
        const [W, H] = spaceSliceSize(sp, a);
        if (!v.base || v.base.width !== W || v.base.height !== H) {
          v.base = document.createElement("canvas");
          v.base.width = W;
          v.base.height = H;
          v.baseCtx = v.base.getContext("2d");
          v.img = v.baseCtx.createImageData(W, H);
          v.img32 = new Uint32Array(v.img.data.buffer);
        }
        const s = Math.max(0, Math.min(d[a] - 1, sp.cursor[a]));
        const NXY = d[0] * d[1];
        let off, su, sv;
        if (a === 0) {
          off = s;
          su = d[0];
          sv = NXY;
        } else if (a === 1) {
          off = s * d[0];
          su = 1;
          sv = NXY;
        } else {
          off = s * NXY;
          su = 1;
          sv = d[0];
        }
        if (sp.renderSlice) sp.renderSlice(v, v.img32, W, H, off, su, sv, a, s);
        else renderSliceInto(v.img32, W, H, off, su, sv, a, s, sp);
        // MARVIN 1.4: apply optional global view-only foreground/background render mask (40_viewmask.js)
        if (typeof viewMaskApplyToSlice === "function") viewMaskApplyToSlice(v, v.img32, W, H, a, s, sp);
        v.baseCtx.putImageData(v.img, 0, 0);
        // MARVIN 1.7: keep the matching orthogonal MRI slice underlay plane in the 3D viewport fresh
        if (sp === mainSpace && typeof update3DSliceTexture === "function") update3DSliceTexture(a);
      }

      function bigLabelColor(id) {
        if (bigLabelColorsVersion !== labelTableVersion) {
          bigLabelColors.clear();
          bigLabelColorsVersion = labelTableVersion;
        }
        let c = bigLabelColors.get(id);
        if (c === undefined) {
          c = resolveLabelColor(id);
          bigLabelColors.set(id, c);
        }
        return c;
      }


      function computeViewMetrics(v) {
        const space = v.space || mainSpace;
        const [W, H] = spaceSliceSize(space, v.axis);
        const [ua, va] = sliceAxes(v.axis);
        const sp = axisLengths(space === mainSpace ? viewStepMatrix() : space.P);
        // v5.0: the slice bar sits beside the canvas, so the picture is centred with 4 px on both sides
        // (v4.6 kept 34 px on the right free for the slider drawn over the canvas)
        const availW = Math.max(10, v.cssW - 8),
          availH = Math.max(10, v.cssH - 8);
        const fit = Math.min(availW / (W * sp[ua]), availH / (H * sp[va]));
        const scale = fit * v.zoom;
        const scaleX = scale * sp[ua],
          scaleY = scale * sp[va];
        const drawW = W * scaleX,
          drawH = H * scaleY;
        const offsetX = (availW - drawW) * 0.5 + 4 + v.panX;
        const offsetY = (v.cssH - drawH) * 0.5 + v.panY;
        const m = { offsetX, offsetY, scaleX, scaleY, drawW, drawH, axis: v.axis, W, H, scale, fit };
        v.metrics = m;
        if (v.canvas) v.canvas._viewMetrics = m;
        return m;
      }

      function ensureViewCanvas(v) {
        if (!v.canvas) {
          v.canvas = document.getElementById(v.canvasId);
          if (!v.canvas) return false;
          v.ctx = v.canvas.getContext("2d");
        }
        return true;
      }

      function composeView(v) {
        if (!ensureViewCanvas(v)) return;
        const cssW = v.canvas.clientWidth,
          cssH = v.canvas.clientHeight;
        if (!cssW || !cssH) return;
        const dpr = maxDPR();
        const pw = Math.round(cssW * dpr),
          ph = Math.round(cssH * dpr);
        if (v.canvas.width !== pw || v.canvas.height !== ph) {
          v.canvas.width = pw;
          v.canvas.height = ph;
        }
        v.cssW = cssW;
        v.cssH = cssH;
        v.dpr = dpr;
        const ctx = v.ctx;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = typeof viewMaskFillStyle === "function" ? viewMaskFillStyle() : SLICE_FILL;
        ctx.fillRect(0, 0, cssW, cssH);
        const m = computeViewMetrics(v);
        if (v.base) {
          ctx.imageSmoothingEnabled = state.filterMode === "linear";
          const u0 = Math.max(0, Math.floor(-m.offsetX / m.scaleX)),
            u1 = Math.min(m.W, Math.ceil((cssW - m.offsetX) / m.scaleX));
          const r0 = Math.max(0, Math.floor(-m.offsetY / m.scaleY)),
            r1 = Math.min(m.H, Math.ceil((cssH - m.offsetY) / m.scaleY));
          if (u1 > u0 && r1 > r0)
            ctx.drawImage(
              v.base,
              u0,
              r0,
              u1 - u0,
              r1 - r0,
              m.offsetX + u0 * m.scaleX,
              m.offsetY + r0 * m.scaleY,
              (u1 - u0) * m.scaleX,
              (r1 - r0) * m.scaleY,
            );
        }
        drawViewOverlays(v, ctx, m);
        updateZoomBadge(v);
      }

      function drawViewOverlays(v, ctx, m) {
        const sp = v.space || mainSpace;
        if (sp !== mainSpace) return drawSpaceOverlays(v, ctx, m);
        const axis = v.axis,
          sliceIdx = state.cursor[axis];
        const { offsetX, offsetY, scaleX, scaleY, drawW, drawH, W, H } = m;
        const px = (u) => offsetX + u * scaleX,
          py = (r) => offsetY + r * scaleY;

        // v5.0 stage B: the crop box hides the outside in the views only (js/26_crop.js)
        if (typeof cropDrawOverlay === "function") cropDrawOverlay(v, ctx, m);
        // v5.0c: outlines of the open surface files (js/33_surfaces.js; main-grid views only)
        if (typeof surfDrawOutlines === "function") surfDrawOutlines(v, ctx, m);

        // MARVIN 1.5: render Display tag markers with visible text labels on 2D slices so tags from
        // `Tags_for_MarvinDisplay.tag` or tool P are always immediately readable (matching Register landmarks).
        state.tagMarkers.forEach((mk, idx) => {
          const d = Math.abs(mk.ijk[axis] - sliceIdx);
          if (d > 2) return;
          const [mu, mv] = voxelToSliceUV(axis, mk.ijk[0], mk.ijk[1], mk.ijk[2]);
          const sx = px(mu + 0.5);
          const sy = py(mv + 0.5);
          const isActive = idx === state.activeMarkerIdx;
          const onSlice = d === 0;
          ctx.save();
          ctx.globalAlpha = onSlice ? 1 : 0.45;
          ctx.fillStyle = mk.color || "#e879f9";
          ctx.strokeStyle = isActive ? "#fef08a" : "#ffffff";
          ctx.lineWidth = isActive ? 2.2 : 1.2;
          ctx.beginPath();
          ctx.arc(sx, sy, onSlice ? (isActive ? 6 : 5) : 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          if (mk.name) {
            ctx.font = `${isActive ? "700" : "600"} 11px Inter, system-ui, sans-serif`;
            ctx.textBaseline = "bottom";
            ctx.fillStyle = mk.color || "#f0abfc";
            ctx.shadowColor = "rgba(0, 0, 0, 0.92)";
            ctx.shadowBlur = 3;
            ctx.fillText(String(mk.name), sx + 8, sy - 4);
            ctx.shadowBlur = 0;
          }
          ctx.restore();
        });

        if (state.polyAxis === axis && state.polyPoints.length > 0) {
          ctx.save();
          const erase = state.polyErase;
          ctx.strokeStyle = erase ? "#fb7185" : "#38bdf8";
          ctx.fillStyle = erase ? "rgba(251, 113, 133, 0.22)" : "rgba(56, 189, 248, 0.25)";
          ctx.lineWidth = 2;
          ctx.beginPath();
          state.polyPoints.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(px(pt.u), py(pt.v));
            else ctx.lineTo(px(pt.u), py(pt.v));
          });
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        const drawCalliper = (c, dashed) => {
          const x1 = px(c.u1 + 0.5),
            y1 = py(c.v1 + 0.5),
            x2 = px(c.u2 + 0.5),
            y2 = py(c.v2 + 0.5);
          ctx.save();
          ctx.strokeStyle = "#f472b6";
          ctx.lineWidth = 2;
          if (dashed) ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          if (c.mm !== undefined) {
            const label = `${c.mm.toFixed(1)}mm`;
            ctx.font = "10px 'JetBrains Mono', monospace";
            const w = ctx.measureText(label).width + 8;
            ctx.fillStyle = "#0f172a";
            ctx.fillRect((x1 + x2) / 2 - w / 2, (y1 + y2) / 2 - 8, w, 15);
            ctx.fillStyle = "#f472b6";
            ctx.fillText(label, (x1 + x2) / 2 - w / 2 + 4, (y1 + y2) / 2 + 3);
          }
          ctx.restore();
        };
        state.callipers.filter((c) => c.axis === axis).forEach((c) => drawCalliper(c, false));
        const st = state.activeCalliperStart;
        if (st && st.axis === axis && st.u2 !== undefined) drawCalliper(st, true);

        // MARVIN 1.7: Clean view hides crosshairs, orientation letters, and rulers so the slices show pure image data.
        const cleanOn = typeof ui50 === "object" && !!ui50.cleanView;
        if (!cleanOn) drawCrosshairLines(v, ctx, m, state.cursor);

        // Brush outline under the pointer or Apple Pencil hover
        const hv = state.hoverVoxel;
        if (
          !cleanOn &&
          hv &&
          hv.axis === axis &&
          (state.activeTool === "brush" || state.activeTool === "erase") &&
          state.interactionMode === "paint"
        ) {
          const [hu, hvv] = voxelToSliceUV(axis, hv.i, hv.j, hv.k);
          const radii = state.useSecondaryBrush ? state.secondaryRadii : state.primaryRadii;
          ctx.save();
          ctx.translate(px(hu + 0.5), py(hvv + 0.5));
          ctx.rotate((state.brushRollDeg * Math.PI) / 180);
          ctx.strokeStyle = state.activeTool === "erase" || hv.erase ? "#fb7185" : "#34d399";
          ctx.lineWidth = 1.75;
          ctx.beginPath();
          ctx.ellipse(
            0,
            0,
            Math.max(0.5, radii[0] + 0.5) * scaleX,
            Math.max(0.5, radii[1] + 0.5) * scaleY,
            0,
            0,
            Math.PI * 2,
          );
          ctx.stroke();
          ctx.restore();
        }

        if (!cleanOn && state.showOrientLetters !== false) drawOrientationLetters(v, ctx);

        if (!cleanOn && state.showRulers) {
          ctx.save();
          ctx.strokeStyle = "#94a3b8";
          ctx.fillStyle = "#94a3b8";
          ctx.font = "9px 'JetBrains Mono', monospace";
          let tickMM = 10;
          while (tickMM * m.scale < 6) tickMM *= 5;
          const stepPx = tickMM * m.scale;
          const yb = Math.min(v.cssH, offsetY + drawH);
          ctx.beginPath();
          for (let x = offsetX; x <= offsetX + drawW + 0.5; x += stepPx) {
            if (x < -1 || x > v.cssW + 1) continue;
            ctx.moveTo(x, yb - 6);
            ctx.lineTo(x, yb);
          }
          ctx.stroke();
          ctx.fillText(`${tickMM}mm/tick`, Math.max(4, offsetX + 6), yb - 8);
          ctx.restore();
        }
      }

      // Crosshair lines through voxel c of the view's space, limited to the drawn image;
      // colour, thickness and an empty gap at the centre come from Settings
      function drawCrosshairLines(v, ctx, m, c, style = null) {
        const sp = v.space || mainSpace;
        const { offsetX, offsetY, scaleX, scaleY, drawW, drawH } = m;
        const [cu, cv] = spaceVoxelToUV(sp, v.axis, c[0], c[1], c[2]);
        const crossX = offsetX + (cu + 0.5) * scaleX,
          crossY = offsetY + (cv + 0.5) * scaleY;
        const x0 = Math.max(0, offsetX),
          x1 = Math.min(v.cssW, offsetX + drawW);
        const y0 = Math.max(0, offsetY),
          y1 = Math.min(v.cssH, offsetY + drawH);
        const cs = style || crosshairStyle();
        ctx.save();
        ctx.strokeStyle = cs.stroke;
        ctx.lineWidth = cs.width;
        if (cs.dash) ctx.setLineDash(cs.dash);
        ctx.beginPath();
        if (cs.gap > 0) {
          const g = cs.gap / 2;
          for (const [a, b] of [[y0, Math.min(y1, crossY - g)], [Math.max(y0, crossY + g), y1]])
            if (b > a) {
              ctx.moveTo(crossX, a);
              ctx.lineTo(crossX, b);
            }
          for (const [a, b] of [[x0, Math.min(x1, crossX - g)], [Math.max(x0, crossX + g), x1]])
            if (b > a) {
              ctx.moveTo(a, crossY);
              ctx.lineTo(b, crossY);
            }
        } else {
          ctx.moveTo(crossX, y0);
          ctx.lineTo(crossX, y1);
          ctx.moveTo(x0, crossY);
          ctx.lineTo(x1, crossY);
        }
        ctx.stroke();
        ctx.restore();
        return [crossX, crossY];
      }
      // Overlays of a view that is not in the main space (Register columns): the space draws its
      // own (crosshair, landmarks); the orientation letters are the same as in Display
      function drawSpaceOverlays(v, ctx, m) {
        const sp = v.space;
        const cleanOn = typeof ui50 === "object" && !!ui50.cleanView;
        if (typeof cropDrawOverlay === "function") cropDrawOverlay(v, ctx, m);
        if (!cleanOn) {
          if (sp.drawOverlays) sp.drawOverlays(v, ctx, m);
          else drawCrosshairLines(v, ctx, m, sp.cursor);
          if (state.showOrientLetters !== false) drawOrientationLetters(v, ctx);
        } else {
          v.letterBoxes = [];
        }
      }

      // ---------- anatomical direction letters at the edges of a view ----------
      // Screen right / down of a view are voxel directions of the view grid (slicePlane);
      // the view frame P turns them into world directions (RAS world of NIfTI and MINC),
      // and the largest world component names the side: x R / L, y A / P, z S / I.
      function worldDirectionLetter(d) {
        let c = 0;
        for (let a = 1; a < 3; a++) if (Math.abs(d[a]) > Math.abs(d[c])) c = a;
        return d[c] >= 0 ? "RAS"[c] : "LPI"[c];
      }
      function viewDirectionLetters(axis, sp = mainSpace) {
        const P = sp.P;
        const [, eu, er] = slicePlane(axis, 0, 1);
        const lin = (e, s) => [0, 1, 2].map((r) => s * (P[r][0] * e[0] + P[r][1] * e[1] + P[r][2] * e[2]));
        return {
          right: worldDirectionLetter(lin(eu, 1)),
          left: worldDirectionLetter(lin(eu, -1)),
          bottom: worldDirectionLetter(lin(er, 1)),
          top: worldDirectionLetter(lin(er, -1)),
        };
      }
      // v5.0d (stage D, WP6, step 8): in the Mouse layout (style D "Canvas+") the top bar, the rail, the palette,
      // the hint pill, the readout and the view's own head lie over the pictures. Rule 11 of plan 5.6.0: the
      // corner texts of a view (name, slice number, orientation letters) are never under them. The letters are
      // drawn where 5.0c draws them (6 px from the left and right edges at mid-height, 5 px from the top and
      // bottom edges at mid-width) unless that box meets one of these parts; then the letter moves inwards,
      // just past the part (the top letter down, the bottom letter up, the left letter right, the right letter
      // left). The parts come from dpcLetterObstacles (34_canvasplus.js): their rectangles in the canvas's CSS
      // pixels, or null in the Touch layout (nothing floats there, the letters stay exactly as in 5.0c).
      // v.letterBoxes keeps the four boxes in window pixels for suite v50dui (part "heads").
      function drawOrientationLetters(v, ctx) {
        v.letterBoxes = [];
        if (!v.cssW || v.cssW < 90 || v.cssH < 70) return;
        const t = viewDirectionLetters(v.axis, v.space || mainSpace);
        const w = Math.max(10, v.cssW - 6),
          h = v.cssH;
        ctx.save();
        ctx.font = "700 13px Inter, system-ui, sans-serif";
        // the box of each letter in the canvas's CSS pixels (13 px text: 14 px high), at its 5.0c place
        const width = (s) => ctx.measureText(s).width;
        const boxes = {
          left: { x0: 6, x1: 6 + width(t.left), y0: h / 2 - 7, y1: h / 2 + 7 },
          right: { x0: w - width(t.right), x1: w, y0: h / 2 - 7, y1: h / 2 + 7 },
          top: { x0: w / 2 + 2 - width(t.top) / 2, x1: w / 2 + 2 + width(t.top) / 2, y0: 5, y1: 19 },
          bottom: { x0: w / 2 + 2 - width(t.bottom) / 2, x1: w / 2 + 2 + width(t.bottom) / 2, y0: h - 19, y1: h - 5 },
        };
        const obs = typeof dpcLetterObstacles === "function" ? dpcLetterObstacles(v) : null;
        if (obs) for (const side of Object.keys(boxes)) moveLetterPastParts(boxes[side], side, obs.parts, w, h);
        const lightBg = typeof viewMaskIsLightBg === "function" && viewMaskIsLightBg();
        ctx.fillStyle = lightBg ? "rgba(15, 23, 42, 0.94)" : "rgba(253, 224, 71, 0.92)";
        ctx.shadowColor = lightBg ? "rgba(255, 255, 255, 0.90)" : "rgba(0, 0, 0, 0.95)";
        ctx.shadowBlur = 3;
        const b = boxes;
        ctx.textBaseline = "middle";
        ctx.textAlign = "left";
        ctx.fillText(t.left, b.left.x0, (b.left.y0 + b.left.y1) / 2);
        ctx.textAlign = "right";
        ctx.fillText(t.right, b.right.x1, (b.right.y0 + b.right.y1) / 2);
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillText(t.top, (b.top.x0 + b.top.x1) / 2, b.top.y0);
        ctx.textBaseline = "bottom";
        ctx.fillText(t.bottom, (b.bottom.x0 + b.bottom.x1) / 2, b.bottom.y1);
        ctx.restore();
        // the boxes in window pixels (the canvas's own rectangle comes with the parts; 5.0c layout: not kept)
        if (obs)
          for (const side of Object.keys(boxes)) {
            const q = boxes[side];
            v.letterBoxes.push({ side, letter: t[side], left: obs.left + q.x0, right: obs.left + q.x1, top: obs.top + q.y0, bottom: obs.top + q.y1 });
          }
      }
      // Moves one letter box (canvas CSS pixels, changed in place) inwards until it meets none of `parts`
      // (rectangles {l, t, r, b} in the same pixels) with a margin of 3 px. Six passes at most: a box pushed
      // past one part may land on the next (the top letter: past the top bar, then past the view's head).
      // The box never leaves the canvas (w × h); when the parts leave no free place it stays where the last
      // pass put it.
      function moveLetterPastParts(box, side, parts, w, h) {
        const m = 3;
        for (let pass = 0; pass < 6; pass++) {
          const hit = parts.find((p) => box.x0 < p.r + m && p.l - m < box.x1 && box.y0 < p.b + m && p.t - m < box.y1);
          if (!hit) return;
          const bw = box.x1 - box.x0,
            bh = box.y1 - box.y0;
          if (side === "left") box.x0 = hit.r + m + 1;
          else if (side === "right") box.x0 = hit.l - m - 1 - bw;
          else if (side === "top") box.y0 = hit.b + m + 1;
          else box.y0 = hit.t - m - 1 - bh;
          box.x0 = Math.max(0, Math.min(w - bw, box.x0));
          box.y0 = Math.max(0, Math.min(h - bh, box.y0));
          box.x1 = box.x0 + bw;
          box.y1 = box.y0 + bh;
        }
      }
      function updateZoomBadge(v) {
        if (!v.zoomBtn) return;
        const fitted = Math.abs(v.zoom - 1) < 1e-3 && v.panX === 0 && v.panY === 0;
        const text = fitted ? "Fit" : `${Math.round(v.zoom * 100)}%`;
        if (v.zoomBtn.textContent !== text) v.zoomBtn.textContent = text;
        // v5.0d (stage D, WP6, step 8): in the Mouse layout "Fit" (nothing to undo) shows only while the pointer
        // is on the view (css/ui50.css); a zoom ("250%") always shows, it is a state of the view
        v.zoomBtn.classList.toggle("dpc-fitted", fitted);
      }
      function zoomViewAt(axis, factor, cx, cy) {
        zoomView(views[axis], factor, cx, cy);
      }
      function zoomView(v, factor, cx, cy) {
        if (!v.metrics) return;
        const old = computeViewMetrics(v); // fresh: a pan in the same event (two-finger drag) has not been drawn yet
        const u = (cx - old.offsetX) / old.scaleX,
          r = (cy - old.offsetY) / old.scaleY;
        v.zoom = Math.max(0.25, Math.min(64, v.zoom * factor));
        v.panX = 0;
        v.panY = 0;
        const m = computeViewMetrics(v);
        v.panX = cx - u * m.scaleX - m.offsetX;
        v.panY = cy - r * m.scaleY - m.offsetY;
        if (Math.abs(v.zoom - 1) < 1e-3 && Math.abs(v.panX) < 1 && Math.abs(v.panY) < 1) {
          v.zoom = 1;
          v.panX = v.panY = 0;
        }
        viewMoved(v, "zoom");
      }
      function panView(axis, dx, dy) {
        panViewBy(views[axis], dx, dy);
      }
      function panViewBy(v, dx, dy) {
        v.panX += dx;
        v.panY += dy;
        viewMoved(v, "pan");
      }
      // a view's zoom or pan changed: redraw it (Register: and the views linked to it)
      function viewMoved(v, kind = "zoom") {
        v.overlayDirty = true;
        if (v.space && v.space.viewMoved) v.space.viewMoved(v, kind);
        scheduleRender();
      }
      function resetViewZoom(axis) {
        const list = axis === undefined ? views : [views[axis]];
        for (const v of list) {
          v.zoom = 1;
          v.panX = 0;
          v.panY = 0;
          v.overlayDirty = true;
        }
        scheduleRender();
      }

      // Histogram of the volume whose colours the Colour panel edits (display units 0..1000).
      // MARVIN 1.2: skips NaN / nanMask voxels, and for signed maps (realRange[0] < 0 < realRange[1])
      // excludes background around real 0 instead of display <= 1 so negative signal values stay counted.
      function computeVolumeHistogram() {
        histogramBins.fill(0);
        histogramFine.fill(0);
        const src = dispLayer || anchorLayer;
        const T = src ? src.data : volumeT1,
          nm = src ? src.nanMask : null,
          sc = src ? src.scale : volumeScale,
          N = T.length;
        const rr = (src && src.realRange) || realRange.T1 || [0, 1000];
        const signed = rr[0] < 0 && rr[1] > 0;
        const zeroDisp = signed ? ((0 - rr[0]) * 1000) / (rr[1] - rr[0]) : 0;
        const step = N > 16e6 ? Math.ceil(N / 16e6) : 1;
        for (let n = 0; n < N; n += step) {
          if (nm && (nm[n >> 3] & (1 << (n & 7)))) continue;
          const v = T[n] * sc;
          if (!Number.isFinite(v)) continue;
          if (signed) {
            if (Math.abs(v - zeroDisp) < 0.5) continue;
            const fb = v <= 0 ? 0 : v >= 999 ? 999 : v | 0;
            histogramFine[fb]++;
            histogramBins[Math.max(0, Math.min(127, Math.floor((v / 1000) * 127)))]++;
          } else if (v > 1) {
            histogramFine[v >= 999 ? 999 : v | 0]++;
            if (v > 25) histogramBins[Math.min(127, Math.floor((v / 1000) * 127))]++;
          }
        }
        histogramStale = false;
        renderFlags.lut = true;
      }

      // Window display values shown next to the colour bar, in the file's units
      function windowSlot() {
        return "SEL";
      }
      function renderLUTAndHistogram() {
        const canvas = document.getElementById("lutHistogramCanvas");
        if (!canvas) return;
        const cssW = canvas.clientWidth,
          cssH = canvas.clientHeight;
        if (!cssW || !cssH) return;
        const dpr = maxDPR();
        if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
          canvas.width = Math.round(cssW * dpr);
          canvas.height = Math.round(cssH * dpr);
        }
        if (histogramStale) computeVolumeHistogram();
        if (typeof syncThresholdLabels === "function") syncThresholdLabels();
        const ctx = canvas.getContext("2d");
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const W = cssW,
          H = cssH;
        ctx.clearRect(0, 0, W, H);
        const barW = 24,
          rgb = lutRGB(state.lutName),
          inv = state.lutInvert;
        const lo = state.lutMin,
          hi = Math.max(lo + 1e-6, state.lutMax);
        const colourAt = (n) => {
          const s = (inv ? 255 - n : n) * 3;
          return `rgb(${rgb[s]},${rgb[s + 1]},${rgb[s + 2]})`;
        };
        const underCol = state.underMode === "transparent" || state.underTransparent ? themeRGB("canvas-empty") : state.underMode === "color" ? state.underColor : colourAt(0);
        const overCol = state.overMode === "transparent" || state.overTransparent ? themeRGB("canvas-empty") : state.overMode === "color" ? state.overColor : colourAt(255);
        // v4.4: the bar spans the scan's range, widened when Mmin or Mmax lie beyond it
        const [a0, a1] = lutAxis(),
          span = a1 - a0;
        const yOf = (v) => H * (1 - (v - a0) / span);
        for (let y = 0; y < H; y++) {
          const val = a1 - ((y + 0.5) / H) * span;
          let col;
          if (val < lo) col = underCol;
          else if (val > hi) col = overCol;
          else col = colourAt(Math.min(255, Math.floor(((val - lo) / (hi - lo)) * 256)));
          ctx.fillStyle = col;
          ctx.fillRect(0, y, barW, 1);
        }
        let maxBin = 1;
        for (let b = 0; b < 128; b++) if (histogramBins[b] > maxBin) maxBin = histogramBins[b];
        ctx.fillStyle = themeRGB("canvas-hist", 0.35);
        const binH = Math.max(1, Math.min(2, (H * 1000) / span / 128));
        for (let b = 0; b < 128; b++) {
          const y = yOf((b / 128) * 1000);
          const len = (histogramBins[b] / maxBin) * (W - barW - 6);
          ctx.fillRect(barW + 3, y - binH, len, binH);
        }
        if (a0 < 0 || a1 > 1000) {
          // the scan's own lowest and highest values
          ctx.save();
          ctx.strokeStyle = themeRGB("canvas-grid", 0.7);
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          for (const v of [0, 1000]) {
            const y = Math.round(yOf(v)) + 0.5;
            ctx.moveTo(0, y);
            ctx.lineTo(W, y);
          }
          ctx.stroke();
          ctx.restore();
        }
        const yMax = yOf(state.lutMax),
          yMin = yOf(state.lutMin);
        ctx.strokeStyle = themeRGB("canvas-line");
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, yMax);
        ctx.lineTo(W, yMax);
        ctx.moveTo(0, yMin);
        ctx.lineTo(W, yMin);
        ctx.stroke();
        showLutNumbers();
      }

      /*************************************************************************
       * 10B. HUD, SLICE READOUTS AND SLICE NAVIGATION
       *************************************************************************/
      function updateStatusHUD(i, j, k) {
        // v5.0d (WP1c): in Register the status line shows the column under the pointer, else the target
        // column, at its own crosshair (24_register.js regUpdateStatusLine), not the Display crosshair
        if (typeof regActive === "function" && regActive()) {
          if (typeof regUpdateStatusLine === "function") regUpdateStatusLine();
          return;
        }
        const VD = viewDims();
        if (!(i >= 0 && j >= 0 && k >= 0 && i < VD[0] && j < VD[1] && k < VD[2])) return;
        const [wx, wy, wz] = voxelToWorldMM(i, j, k);
        const fmt = (n) => (n >= 0 ? `+${n.toFixed(1)}` : n.toFixed(1));
        document.getElementById("hudWorldXYZ").textContent = `(${fmt(wx)}, ${fmt(wy)}, ${fmt(wz)})mm`;
        document.getElementById("hudVoxelIJK").textContent = `[${i}, ${j}, ${k}]`;
        // a moved view-grid volume, or the automatic Display grid (5.2), is shown resampled: read it the same way
        const moved = anchorLayer && !anchorLayer.fast && !isDemo;
        const d1 = moved ? layerValueAt(anchorLayer, i, j, k) : volumeT1[idx3D(i, j, k)] * volumeScale;
        document.getElementById("hudIntensityT1").textContent = d1 === null ? "—" : anchorRealText(d1);
        // v5.0d (WP1c): the number of the view-grid volume before its value (none for the demo scan)
        const tagEl = document.getElementById("hudValueTag");
        if (tagEl) tagEl.textContent = anchorLayer && !isDemo ? `#${layerSlot(anchorLayer)}` : "";
        const lbl = labelVolume ? segLabelAtView(i, j, k) : 0;
        const lblElem = document.getElementById("hudLabelVal");
        if (!labelVolume) {
          lblElem.textContent = "no segmentation";
          lblElem.style.color = "rgb(var(--t-slate-500))";
        } else if (lbl > 0) {
          const def = labelDef(lbl);
          lblElem.textContent = `${lbl} (${def.short})`;
          lblElem.style.color = def.color;
        } else {
          lblElem.textContent = "0 (Bg)";
          lblElem.style.color = "rgb(var(--t-slate-300))";
        }
        if (state.tagMarkers.length > 0) {
          const mk = state.tagMarkers[state.activeMarkerIdx] || state.tagMarkers[0];
          document.getElementById("hudDcDist").textContent = `${distanceMM([i, j, k], mk.ijk).toFixed(1)} mm`;
        }
        if (layerUI.open) renderLayerValues();
        // v5.0d (stage D, WP6): the "At the crosshair" card follows the same moves (34_canvasplus.js)
        if (typeof dpcRenderCross === "function") dpcRenderCross();
      }
      function updateCursorReadouts() {
        const c = state.cursor;
        if (!state.hoverVoxel) updateStatusHUD(c[0], c[1], c[2]);
        const [wx, wy, wz] = voxelToWorldMM(c[0], c[1], c[2]);
        const f = (x) => `${x >= 0 ? "+" : ""}${x.toFixed(1)} mm`;
        document.getElementById("lblSagMM").textContent = f(wx);
        document.getElementById("lblCorMM").textContent = f(wy);
        document.getElementById("lblAxiMM").textContent = f(wz);
        document.getElementById("idxSagittal").textContent = c[0];
        document.getElementById("idxCoronal").textContent = c[1];
        document.getElementById("idxAxial").textContent = c[2];
      }
      function update3DSlicePlanes() {
        if (slicePlanesGroup && slicePlanesGroup.children.length === 3) {
          // the planes are in voxel numbers of the segmentation grid (their group maps them to mm)
          const q = viewToAnchorVoxel(state.cursor);
          slicePlanesGroup.children[0].position.x = q[0];
          slicePlanesGroup.children[1].position.y = q[1];
          slicePlanesGroup.children[2].position.z = q[2];
          request3D();
        }
        // MARVIN 1.7: move the Freeview-style textured underlay slice quads to the live crosshair
        if (typeof sync3DSlicePlanePositions === "function") sync3DSlicePlanePositions();
      }
      function setSliceIndex(axis, val) {
        const n = Math.max(0, Math.min(viewDims()[axis] - 1, Math.round(Number(val) || 0)));
        if (n === state.cursor[axis]) return;
        state.cursor[axis] = n;
        cursorChanged([axis]);
      }
      function stepSlice(axis, delta) {
        setSliceIndex(axis, state.cursor[axis] + delta);
        syncScrubberSliders();
      }

      // 3D view renders only when something changed (or while auto-rotating)
      let needs3DRender = true;
      function request3D() {
        needs3DRender = true;
      }
