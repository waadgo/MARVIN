      /*************************************************************************
       * 41. MARVIN 1.4: THEME-INDEPENDENT HIGH-DPI PNG SAVING MODE
       *************************************************************************/
      // PURPOSE
      //   Replaces the raw DOM canvas screenshotter with a dedicated offscreen
      //   high-DPI compositor + interactive configuration modal (`#pngExportModal`)
      //   meeting every MARVIN 1.4 PNG saving requirement (locked decision 5A):
      //     - Colorbar & numeric ranges (`Mmin`, `Mmax`, under/over/NaN swatches):
      //       ON by default; works cleanly in BOTH Display and Register modes
      //       (fixing missing/distorted Register colourbars).
      //     - Per-image histogram: toggleable (default OFF).
      //     - Image location (world mm & voxel coords): toggleable (default ON).
      //     - Crosshair overlay: toggleable (default OFF for clean publication figures).
      //     - Resolution scale (`1×`, `2×`, `3×`, `4×`, default `2×`): uniform
      //       logical-to-physical scaling via `ctx.setTransform(scale, 0, 0, scale, 0, 0)`
      //       so text height, line weights, margins, and colorbar thickness keep the
      //       exact same visual proportions at every resolution.
      //     - Row / column titles: ON by default (base filenames like `file1.mnc`).
      //     - Bottom full-path & Merged mix footer: ON by default
      //       (`- Volume 1: /path/to/file1.mnc`, ..., `- Mixed view: <recipe>`).
      //     - Flush zero-gap tiles (no spacing between rows or columns): default `true`.
      //     - Strict theme independence (`dark` | `light`, default `dark`): NEVER reads
      //       app UI CSS styles, guaranteeing readable contrast (never white-on-white).
      //     - Respects the Global View-Only Foreground/Background Mask (`40_viewmask.js`)
      //       automatically, including auto-contrast orientation letters (`L/R/A/P/S/I`).
      //
      // DEPENDENCIES
      //   Uses `01_core.js`, `02_luts.js`, `03_render.js`, `12_layers.js`, `20_ui50.js`,
      //   `24_register.js`, `34_canvasplus.js`, `36_viewstate.js`, `38_safesave.js`,
      //   `40_viewmask.js`.
      //   Documentation level: ULTRA (AGENTS.md §6).

      // LocalStorage key for persisting PNG export preferences across browser sessions.
      const PNG_CFG_STORAGE_KEY = "marvin-png-export-v14";

      // Locked MARVIN 1.4 default PNG saving configuration (Decision 5A + flushTiles).
      const PNG_EXPORT_DEFAULTS = {
        showColorbar: true,
        showHistogram: false,
        showLocation: true,
        showCrosshair: false,
        scale: 2,
        showTitles: true,
        showPathsFooter: true,
        showMixInfo: true,
        theme: "dark", // "dark" | "light" — strictly independent of the app's UI theme
        flushTiles: true, // zero spacing between rows and columns by default
        showOrientLetters: true,
      };

      // Theme-independent explicit colour tables used exclusively by the PNG compositor.
      // Never depends on `document.documentElement.dataset.theme` or `getComputedStyle(body)`.
      const PNG_THEMES = {
        dark: {
          bg: "#0b0f17",
          tileBg: "#05070a",
          panel: "#111827",
          text: "#f1f5f9",
          muted: "#94a3b8",
          border: "#334155",
          accent: "#38bdf8",
          histBar: "rgba(148, 163, 184, 0.78)",
          histLimit: "#38bdf8",
          cross: "rgba(56, 189, 248, 0.90)",
          orientDarkBg: "#fde047",
          orientLightBg: "#0f172a",
        },
        light: {
          bg: "#ffffff",
          tileBg: "#f1f5f9",
          panel: "#f8fafc",
          text: "#0f172a",
          muted: "#475569",
          border: "#cbd5e1",
          accent: "#0284c7",
          histBar: "rgba(71, 85, 105, 0.75)",
          histLimit: "#0284c7",
          cross: "rgba(2, 132, 199, 0.92)",
          orientDarkBg: "#fde047",
          orientLightBg: "#0f172a",
        },
      };

      // Sanitize and merge any user or stored config object against `PNG_EXPORT_DEFAULTS`.
      function cleanPngExportCfg(raw) {
        const out = { ...PNG_EXPORT_DEFAULTS };
        if (!raw || typeof raw !== "object") return out;
        for (const k of ["showColorbar", "showHistogram", "showLocation", "showCrosshair", "showTitles", "showPathsFooter", "showMixInfo", "flushTiles", "showOrientLetters"]) {
          if (typeof raw[k] === "boolean") out[k] = raw[k];
        }
        const sc = Number(raw.scale);
        if ([1, 2, 3, 4].includes(sc)) out.scale = sc;
        if (raw.theme === "dark" || raw.theme === "light") out.theme = raw.theme;
        return out;
      }

      // Load saved PNG export preferences from `localStorage` (falls back cleanly if blocked).
      function loadPngExportCfg() {
        try {
          return cleanPngExportCfg(JSON.parse(localStorage.getItem(PNG_CFG_STORAGE_KEY) || "null"));
        } catch (err) {
          return { ...PNG_EXPORT_DEFAULTS };
        }
      }

      // Active mutable PNG export configuration read by both the modal and `pictureBlobV14()`.
      let pngExportCfg = loadPngExportCfg();

      // Persist `pngExportCfg` to `localStorage`.
      function savePngExportCfg() {
        try {
          localStorage.setItem(PNG_CFG_STORAGE_KEY, JSON.stringify(pngExportCfg));
        } catch (err) {}
      }

      // Update one or more fields of `pngExportCfg` safely and persist.
      function setPngExportCfg(patch = {}) {
        pngExportCfg = cleanPngExportCfg({ ...pngExportCfg, ...patch });
        savePngExportCfg();
        return pngExportCfg;
      }

      // Compute relative luminance [0, 1] of a `#rrggbb` hex colour string so orientation letters
      // and location badges always choose a contrasting foreground colour.
      function pngHexLuminance(hexStr) {
        const rgb = typeof hexToRgb === "function" ? hexToRgb(hexStr) : [0, 0, 0];
        return (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
      }

      // Determine the tile background fill colour (CSS hex) for slice rendering inside the PNG:
      // when Global View Mask (`40_viewmask.js`) is ON, use the exact mask fill colour;
      // otherwise use the selected PNG theme's tile background.
      function pngSliceTileBg(pal) {
        if (typeof viewMaskIsOn === "function" && viewMaskIsOn()) {
          return viewMaskUI.color;
        }
        return pal.tileBg;
      }

      // Word-wrap a long text string (such as a deep filesystem path) into multiple lines that
      // fit within `maxWidth` logical pixels for the active `ctx.font`.
      // INPUT: `ctx`, `text` (string), `maxWidth` (number, logical px).
      // OUTPUT: array of line strings.
      function pngWrapLine(ctx, text, maxWidth) {
        const raw = String(text || "");
        if (!raw || ctx.measureText(raw).width <= maxWidth) return [raw];
        const out = [];
        let cur = "";
        for (let i = 0; i < raw.length; i++) {
          const ch = raw[i];
          if (cur && ctx.measureText(cur + ch).width > maxWidth) {
            // Prefer breaking right after a slash, backslash, or space when nearby.
            const breakAt = Math.max(cur.lastIndexOf("/"), cur.lastIndexOf("\\"), cur.lastIndexOf(" "));
            if (breakAt > cur.length * 0.45) {
              out.push(cur.slice(0, breakAt + 1));
              cur = cur.slice(breakAt + 1) + ch;
            } else {
              out.push(cur);
              cur = ch;
            }
          } else {
            cur += ch;
          }
        }
        if (cur) out.push(cur);
        return out;
      }

      // Draw ONE slice view `v` cleanly onto offscreen `ctx` inside logical rectangle `(x, y, w, h)`.
      // MARVIN 1.7 (exact UI capture fix):
      //   Previously this helper recomputed `fit` with `pad = 0` and scaled `panX`/`panY`
      //   independently along X and Y, which shifted or cropped zoomed views whenever the tile
      //   aspect ratio differed from the live on-screen viewport (especially when 1-2 Register rows
      //   were collapsed or a Display view was maximized).
      //   Now we project `computeViewMetrics(v)` 1:1 from live CSS pixels `[0..v.cssW, 0..v.cssH]`
      //   into `(x, y, w, h)` using one uniform scale factor `tileScale`, guaranteeing that the
      //   exact anatomical field-of-view, zoom, pan, crop box, surface outlines, tags, and
      //   landmarks displayed on screen appear in the saved PNG pixel-for-pixel.
      function pngDrawSliceTile(ctx, v, x, y, w, h, cfg, pal) {
        const tileBg = pngSliceTileBg(pal);
        const lightTile = pngHexLuminance(tileBg) > 0.55;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();
        ctx.fillStyle = tileBg;
        ctx.fillRect(x, y, w, h);

        // Ensure `v.base` holds the freshly composited slice (including Global View Mask!).
        if (typeof renderViewBase === "function") renderViewBase(v);
        const sp = v.space || mainSpace;
        const [W, H] = spaceSliceSize(sp, v.axis);
        const [ua, va] = sliceAxes(v.axis);
        const stepLens = axisLengths(sp === mainSpace ? viewStepMatrix() : sp.P);

        let offsetX, offsetY, scaleX, scaleY, drawW, drawH, tileScale, mTile;
        if (v.cssW > 1 && v.cssH > 1 && typeof computeViewMetrics === "function") {
          // Exact 1:1 projection of the live screen viewport `[0..v.cssW, 0..v.cssH]` into `(x, y, w, h)`.
          const liveM = computeViewMetrics(v);
          const sX = w / v.cssW;
          const sY = h / v.cssH;
          tileScale = Math.min(sX, sY);
          const padX = (w - v.cssW * tileScale) * 0.5;
          const padY = (h - v.cssH * tileScale) * 0.5;
          offsetX = x + padX + liveM.offsetX * tileScale;
          offsetY = y + padY + liveM.offsetY * tileScale;
          scaleX = liveM.scaleX * tileScale;
          scaleY = liveM.scaleY * tileScale;
          drawW = liveM.drawW * tileScale;
          drawH = liveM.drawH * tileScale;
          mTile = {
            offsetX,
            offsetY,
            scaleX,
            scaleY,
            drawW,
            drawH,
            axis: v.axis,
            W,
            H,
            scale: liveM.scale * tileScale,
            fit: liveM.fit * tileScale,
          };
        } else {
          // Fallback when a view has not been laid out yet (matches `computeViewMetrics` 4 px margin).
          tileScale = 1;
          const pad = 4;
          const availW = Math.max(10, w - 2 * pad);
          const availH = Math.max(10, h - 2 * pad);
          const fit = Math.min(availW / (W * stepLens[ua]), availH / (H * stepLens[va]));
          const zoom = Number.isFinite(v.zoom) && v.zoom > 0 ? v.zoom : 1;
          const scale = fit * zoom;
          scaleX = scale * stepLens[ua];
          scaleY = scale * stepLens[va];
          drawW = W * scaleX;
          drawH = H * scaleY;
          offsetX = x + (availW - drawW) * 0.5 + pad + (v.panX || 0);
          offsetY = y + (h - drawH) * 0.5 + (v.panY || 0);
          mTile = { offsetX, offsetY, scaleX, scaleY, drawW, drawH, axis: v.axis, W, H, scale, fit };
        }

        if (v.base) {
          ctx.imageSmoothingEnabled = state.filterMode === "linear";
          // Draw the exact visible slice sub-rectangle matching `composeView(v)` so extreme zoom levels stay crisp.
          const u0 = Math.max(0, Math.floor((x - offsetX) / scaleX));
          const u1 = Math.min(W, Math.ceil((x + w - offsetX) / scaleX));
          const r0 = Math.max(0, Math.floor((y - offsetY) / scaleY));
          const r1 = Math.min(H, Math.ceil((y + h - offsetY) / scaleY));
          if (u1 > u0 && r1 > r0) {
            ctx.drawImage(
              v.base,
              u0,
              r0,
              u1 - u0,
              r1 - r0,
              offsetX + u0 * scaleX,
              offsetY + r0 * scaleY,
              (u1 - u0) * scaleX,
              (r1 - r0) * scaleY,
            );
          }
        }

        // Reproduce live on-slice visual annotations (crop box, surface outlines, landmarks, tags, rulers)
        // inside the exact projected tile coordinate frame `mTile`.
        if (sp === mainSpace) {
          if (typeof cropDrawOverlay === "function") cropDrawOverlay(v, ctx, mTile);
          if (typeof surfDrawOutlines === "function") surfDrawOutlines(v, ctx, mTile);
          if (Array.isArray(state.tagMarkers) && state.tagMarkers.length) {
            const sliceIdx = state.cursor[v.axis];
            for (let idx = 0; idx < state.tagMarkers.length; idx++) {
              const mk = state.tagMarkers[idx];
              if (Math.abs(mk.ijk[v.axis] - sliceIdx) > 2) continue;
              const [mu, mv] = voxelToSliceUV(v.axis, mk.ijk[0], mk.ijk[1], mk.ijk[2]);
              const sx = offsetX + (mu + 0.5) * scaleX;
              const sy = offsetY + (mv + 0.5) * scaleY;
              const isAct = idx === state.activeMarkerIdx;
              const rad = isAct ? 5.5 : 4;
              ctx.save();
              ctx.beginPath();
              ctx.arc(sx, sy, rad, 0, Math.PI * 2);
              ctx.fillStyle = mk.color || "#e879f9";
              ctx.fill();
              ctx.lineWidth = isAct ? 2 : 1.3;
              ctx.strokeStyle = "#ffffff";
              ctx.stroke();
              const labelTxt = mk.name || `Tag ${idx + 1}`;
              ctx.font = "600 10px Inter, system-ui, sans-serif";
              ctx.textAlign = "left";
              ctx.textBaseline = "middle";
              ctx.lineWidth = 2.6;
              ctx.strokeStyle = "rgba(0,0,0,0.85)";
              ctx.strokeText(labelTxt, sx + rad + 4, sy);
              ctx.fillStyle = "#f8fafc";
              ctx.fillText(labelTxt, sx + rad + 4, sy);
              ctx.restore();
            }
          }
        } else if (typeof lmDrawOverlays === "function") {
          lmDrawOverlays(v, ctx, mTile);
        }

        // Optional crosshair lines (disabled by default in MARVIN 1.4 per Decision 5A).
        if (cfg.showCrosshair) {
          const cur = sp.cursor || state.cursor;
          const [cu, cv] = spaceVoxelToUV(sp, v.axis, cur[0], cur[1], cur[2]);
          const cx = offsetX + (cu + 0.5) * scaleX;
          const cy = offsetY + (cv + 0.5) * scaleY;
          const x0 = Math.max(x, offsetX);
          const x1 = Math.min(x + w, offsetX + drawW);
          const y0 = Math.max(y, offsetY);
          const y1 = Math.min(y + h, offsetY + drawH);
          ctx.strokeStyle = pal.cross;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(cx, y0);
          ctx.lineTo(cx, y1);
          ctx.moveTo(x0, cy);
          ctx.lineTo(x1, cy);
          ctx.stroke();
        }

        // Orientation letters (`L / R / A / P / S / I`) with guaranteed high contrast halo so
        // letters remain razor-sharp over BOTH dark MRI voxels and white View-Mask backgrounds.
        if (cfg.showOrientLetters && w >= 80 && h >= 64) {
          const dir = viewDirectionLetters(v.axis, sp);
          ctx.font = "700 12px Inter, system-ui, sans-serif";
          ctx.fillStyle = lightTile ? pal.orientLightBg : pal.orientDarkBg;
          ctx.strokeStyle = lightTile ? "rgba(255,255,255,0.92)" : "rgba(0,0,0,0.90)";
          ctx.lineWidth = 2.6;
          ctx.lineJoin = "round";
          const drawOrient = (txt, lx, ly, align, base) => {
            ctx.textAlign = align;
            ctx.textBaseline = base;
            ctx.strokeText(txt, lx, ly);
            ctx.fillText(txt, lx, ly);
          };
          drawOrient(dir.left, x + 5, y + h / 2, "left", "middle");
          drawOrient(dir.right, x + w - 5, y + h / 2, "right", "middle");
          drawOrient(dir.top, x + w / 2, y + 4, "center", "top");
          drawOrient(dir.bottom, x + w / 2, y + h - 4, "center", "bottom");
        }

        // Optional plane & slice location pill at bottom-left of the tile.
        if (cfg.showLocation && w >= 90 && h >= 60) {
          const planeName = ["Sag", "Cor", "Ax"][v.axis] || "";
          const cur = sp.cursor || state.cursor;
          const worldPt = m4Apply(sp === mainSpace ? anchorToWorld() : sp.P, cur);
          const locText = `${planeName} ${cur[v.axis]}/${sp.dims[v.axis] - 1} (${worldPt[v.axis].toFixed(1)} mm)`;
          ctx.font = "600 9.5px 'JetBrains Mono', monospace";
          const tw = ctx.measureText(locText).width + 8;
          const th = 14;
          const bx = x + 4;
          const by = y + h - th - 4;
          ctx.fillStyle = lightTile ? "rgba(255,255,255,0.82)" : "rgba(11,15,23,0.78)";
          ctx.fillRect(bx, by, tw, th);
          ctx.fillStyle = lightTile ? "#0f172a" : "#e2e8f0";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(locText, bx + 4, by + th / 2);
        }

        ctx.restore();
      }

      // Draw ONE per-volume colorbar with numeric range (`Mmin`, `Mmax`), LUT name, and
      // under/over/NaN swatches inside logical rectangle `(x, y, w, h)`.
      // Guaranteed uniform proportions at `1×`, `2×`, `3×`, and `4×` because all dimensions
      // are specified in logical px under `ctx.setTransform(scale, 0, 0, scale, 0, 0)`.
      function pngDrawVolumeColorbar(ctx, L, x, y, w, h, pal) {
        if (!L || L.kind !== "volume") return;
        const d = layerDisp(L);
        const lut = getLUT32(LUT_NAMES[d.lutName] ? d.lutName : "gray", d.lutInvert);
        const padX = 6;
        const barH = 12;
        const barY = y + 4;
        const barX = x + padX;
        const barW = Math.max(32, w - 2 * padX);

        ctx.save();
        // Paint the 256-entry LUT smoothly across `barW` logical pixels.
        const stepW = barW / 256;
        for (let i = 0; i < 256; i++) {
          const packed = lut[i];
          const r = packed & 255;
          const g = (packed >>> 8) & 255;
          const b = (packed >>> 16) & 255;
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.fillRect(barX + i * stepW, barY, stepW + 0.5, barH);
        }
        // Subtle crisp frame around the colour bar.
        ctx.strokeStyle = pal.border;
        ctx.lineWidth = 1;
        ctx.strokeRect(barX - 0.5, barY - 0.5, barW + 1, barH + 1);

        // Numeric Mmin / Mmax labels + LUT name directly below the bar.
        const loText = layerRealText(L, d.lutMin);
        const hiText = layerRealText(L, d.lutMax);
        const lutLabel = `${LUT_NAMES[d.lutName] || d.lutName}${d.lutInvert ? " (inv)" : ""}`;
        const labelY = barY + barH + 10;
        ctx.font = "600 10px 'JetBrains Mono', monospace";
        ctx.fillStyle = pal.text;
        ctx.textBaseline = "middle";
        ctx.textAlign = "left";
        ctx.fillText(loText, barX, labelY);
        ctx.textAlign = "right";
        ctx.fillText(hiText, barX + barW, labelY);
        ctx.font = "500 9.5px Inter, system-ui, sans-serif";
        ctx.fillStyle = pal.muted;
        ctx.textAlign = "center";
        ctx.fillText(lutLabel, barX + barW / 2, labelY);

        // Optional compact swatch badges for custom Under / Over / NaN modes.
        const badges = [];
        if (d.underMode === "color") badges.push({ lbl: "<min", col: d.underColor || "#000000" });
        else if (d.underMode === "transparent" || d.under) badges.push({ lbl: "<min:trans", col: null });
        if (d.overMode === "color") badges.push({ lbl: ">max", col: d.overColor || "#ffffff" });
        else if (d.overMode === "transparent" || d.over) badges.push({ lbl: ">max:trans", col: null });
        if (d.nanMode === "color") badges.push({ lbl: "NaN", col: d.nanColor || "#ff00ff" });
        if (badges.length && h >= 42) {
          let bx = barX;
          const by = labelY + 11;
          ctx.font = "500 8.5px 'JetBrains Mono', monospace";
          ctx.textAlign = "left";
          for (const bd of badges) {
            if (bd.col) {
              ctx.fillStyle = bd.col;
              ctx.fillRect(bx, by - 4, 8, 8);
              ctx.strokeStyle = pal.border;
              ctx.strokeRect(bx, by - 4, 8, 8);
              bx += 11;
            }
            ctx.fillStyle = pal.muted;
            ctx.fillText(bd.lbl, bx, by);
            bx += ctx.measureText(bd.lbl).width + 8;
          }
        }
        ctx.restore();
      }

      // Draw ONE per-volume log-scaled intensity histogram with vertical `Mmin`/`Mmax` lines
      // inside logical rectangle `(x, y, w, h)`.
      function pngDrawVolumeHistogram(ctx, L, x, y, w, h, pal) {
        if (!L || L.kind !== "volume" || !L.data) return;
        const padX = 6;
        const hx = x + padX;
        const hy = y + 3;
        const hw = Math.max(32, w - 2 * padX);
        const hh = Math.max(18, h - 6);

        ctx.save();
        ctx.fillStyle = pal.panel;
        ctx.fillRect(hx, hy, hw, hh);
        ctx.strokeStyle = pal.border;
        ctx.lineWidth = 1;
        ctx.strokeRect(hx - 0.5, hy - 0.5, hw + 1, hh + 1);

        // Reuse MARVIN's cached 1000-bin fine histogram (`dpcFineHist` in `34_canvasplus.js`).
        const fine = typeof dpcFineHist === "function" ? dpcFineHist(L) : null;
        if (fine && fine.length) {
          const bStart = L.dpcHist && L.dpcHist.signed ? 0 : 2;
          const nCols = Math.max(16, Math.round(hw));
          const cols = new Float64Array(nCols);
          for (let b = bStart; b < fine.length; b++) {
            const ci = Math.min(nCols - 1, Math.floor((b / fine.length) * nCols));
            cols[ci] += fine[b];
          }
          let top = 1;
          for (let i = 0; i < nCols; i++) top = Math.max(top, Math.log1p(cols[i]));
          ctx.fillStyle = pal.histBar;
          const colW = hw / nCols;
          for (let i = 0; i < nCols; i++) {
            const barH = (Math.log1p(cols[i]) / top) * (hh - 3);
            if (barH > 0) ctx.fillRect(hx + i * colW, hy + hh - barH, colW + 0.4, barH);
          }
        }
        const d = layerDisp(L);
        ctx.strokeStyle = pal.histLimit;
        ctx.lineWidth = 1.5;
        for (const lim of [d.lutMin, d.lutMax]) {
          const lx = hx + Math.max(0, Math.min(1, lim / 1000)) * hw;
          ctx.beginPath();
          ctx.moveTo(lx, hy);
          ctx.lineTo(lx, hy + hh);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Build the bottom footer lines listing every open volume's full path and (when applicable)
      // the exact Merged / mixed-view formula.
      function pngBuildFooterLines(inRegister, cfg) {
        const lines = [];
        if (cfg.showPathsFooter) {
          let volIdx = 0;
          let labIdx = 0;
          for (const L of layers) {
            if (!L || !L.data) continue;
            const fullPath = L.givenPath || L.fullPath || L.fileName || L.name || "(unnamed)";
            if (L.kind === "volume") {
              volIdx += 1;
              lines.push(`- Volume ${volIdx}: ${fullPath}`);
            } else {
              labIdx += 1;
              lines.push(`- Label ${labIdx}: ${fullPath}`);
            }
          }
          if (typeof viewMaskIsOn === "function" && viewMaskIsOn()) {
            const ml = viewMaskLayer();
            if (ml) {
              lines.push(`- View mask (display only): ${ml.fileName || ml.name} (bg ${viewMaskUI.color}${viewMaskUI.invert ? ", inverted" : ""})`);
            }
          }
        }
        if (inRegister && cfg.showMixInfo && typeof regVolumes === "function" && regVolumes().length > 1) {
          const mixDesc = typeof regMergedMixDescription === "function" ? regMergedMixDescription() : `Merged (${regUI.merged})`;
          lines.push(`- Mixed view: ${mixDesc}`);
        }
        return lines;
      }

      // Compose a high-DPI, theme-independent offscreen PNG canvas for the active workspace
      // (Display or Register) using `options` merged over `pngExportCfg`.
      //
      // INPUT: `options` (optional partial override of `pngExportCfg`).
      // OUTPUT: `HTMLCanvasElement` ready for `.toBlob(..., "image/png")` or preview rendering.
      // DEBUG CHECK: calling `composePictureV14({ scale: 4 })` produces exact `2×` width/height
      //   of `composePictureV14({ scale: 2 })` with identical logical proportions!
      function composePictureV14(options = {}) {
        if (document.body.classList.contains("dp-guide-open")) {
          throw new Error("close Instructions / About first: the views are hidden");
        }
        const cfg = cleanPngExportCfg({ ...pngExportCfg, ...options });
        const pal = PNG_THEMES[cfg.theme] || PNG_THEMES.dark;
        const scale = cfg.scale;
        const inRegister = typeof regActive === "function" && regActive();

        // Ensure view buffers are completely up to date before drawing.
        if (typeof drawViewsNow === "function") drawViewsNow();

        const tileGap = cfg.flushTiles ? 0 : 8;
        const outerPad = 12;

        // Temporary measurement canvas to compute exact wrapped footer height before allocation.
        const measureCanvas = document.createElement("canvas");
        const mCtx = measureCanvas.getContext("2d");

        if (inRegister) {
          // -------------------- REGISTER COLUMNS LAYOUT --------------------
          // MARVIN 1.7 (exact UI capture fix): preserve each column's live width and each active
          // row's live height (including 1-row or 2-row collapsed views and custom row weights)
          // using ONE uniform scale factor `k` across the entire grid so every tile keeps the
          // exact aspect ratio of its on-screen canvas (`tileW / tileH === v.cssW / v.cssH`).
          const spaces = regSpaces();
          const rowAxes = regActiveRows();
          if (!spaces.length || !rowAxes.length) throw new Error("no Register view is shown");
          const nCols = spaces.length;
          const nRows = rowAxes.length;

          const rawColWs = spaces.map((sp) => {
            for (const axis of rowAxes) {
              const vw = sp.views.find((q) => q.axis === axis);
              if (vw && vw.cssW >= 40) return vw.cssW;
            }
            return 260;
          });
          const rawRowHs = rowAxes.map((axis) => {
            for (const sp of spaces) {
              const vw = sp.views.find((q) => q.axis === axis);
              if (vw && vw.cssH >= 40) return vw.cssH;
            }
            return 220;
          });

          const rawSumW = rawColWs.reduce((a, b) => a + b, 0);
          const rawSumH = rawRowHs.reduce((a, b) => a + b, 0);
          // Uniform scale `k` bounded only for extreme canvases so aspect ratio stays 1:1 exact.
          let k = Math.min(1, 1800 / Math.max(1, rawSumW), 1400 / Math.max(1, rawSumH));
          if (rawSumW * k < 260 && rawSumW > 0) k = Math.min(2, 260 / rawSumW);
          const colWs = rawColWs.map((w) => w * k);
          const rowHs = rawRowHs.map((h) => h * k);
          const colXs = [];
          let curX = 0;
          for (let ci = 0; ci < nCols; ci++) {
            colXs.push(curX);
            curX += colWs[ci] + (ci < nCols - 1 ? tileGap : 0);
          }
          const rowYs = [];
          let curY = 0;
          for (let ri = 0; ri < nRows; ri++) {
            rowYs.push(curY);
            curY += rowHs[ri] + (ri < nRows - 1 ? tileGap : 0);
          }

          const titleH = cfg.showTitles ? 22 : 0;
          const hasAnyVol = spaces.some((sp) => sp.kind === "volume");
          const cbarH = cfg.showColorbar && hasAnyVol ? 38 : 0;
          const histH = cfg.showHistogram && hasAnyVol ? 44 : 0;
          const gridW = curX;
          const gridH = curY;
          const contentW = Math.max(360, gridW);

          // Wrap footer lines to fit `contentW`.
          const rawFooter = pngBuildFooterLines(true, cfg);
          mCtx.font = "500 10.5px 'JetBrains Mono', monospace";
          const wrappedFooter = [];
          for (const ln of rawFooter) {
            for (const wl of pngWrapLine(mCtx, ln, contentW - 8)) wrappedFooter.push(wl);
          }
          const footerPadTop = wrappedFooter.length ? 10 : 0;
          const footerH = wrappedFooter.length ? footerPadTop + wrappedFooter.length * 15 + 6 : 0;

          // Round logical outer dims to integers so `scale: 4` is always strictly `2 * scale: 2`.
          const totalLogicalW = Math.round(outerPad * 2 + contentW);
          const totalLogicalH = Math.round(outerPad * 2 + titleH + gridH + cbarH + histH + footerH);

          const out = document.createElement("canvas");
          out.width = totalLogicalW * scale;
          out.height = totalLogicalH * scale;
          const ctx = out.getContext("2d");
          ctx.setTransform(scale, 0, 0, scale, 0, 0);

          // Fill overall figure background (theme-independent).
          ctx.fillStyle = pal.bg;
          ctx.fillRect(0, 0, totalLogicalW, totalLogicalH);

          // Draw column titles, slice tiles, per-column colorbars, and optional histograms.
          const startX = outerPad + (contentW - gridW) * 0.5;
          const tilesTop = outerPad + titleH;

          for (let ci = 0; ci < nCols; ci++) {
            const sp = spaces[ci];
            const colX = startX + colXs[ci];
            const colW = colWs[ci];
            // Column title (base filename, or "Merged").
            if (cfg.showTitles) {
              const titleText = sp.kind === "merged" ? "Merged" : (sp.layer && (sp.layer.fileName || sp.layer.name)) || `Col ${ci + 1}`;
              ctx.font = "700 11.5px Inter, system-ui, sans-serif";
              ctx.fillStyle = pal.text;
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              ctx.fillText(titleText, colX + colW / 2, outerPad + titleH / 2, colW - 8);
            }
            // Slice rows for this column, using each row's exact live height.
            for (let ri = 0; ri < nRows; ri++) {
              const axis = rowAxes[ri];
              const vw = sp.views.find((q) => q.axis === axis);
              const tileY = tilesTop + rowYs[ri];
              if (vw) pngDrawSliceTile(ctx, vw, colX, tileY, colW, rowHs[ri], cfg, pal);
            }
            // Per-column colorbar directly underneath intensity volume columns.
            const underTilesY = tilesTop + gridH;
            if (cbarH > 0) {
              if (sp.kind === "volume" && sp.layer) {
                pngDrawVolumeColorbar(ctx, sp.layer, colX, underTilesY + 2, colW, cbarH - 2, pal);
              } else if (sp.kind === "merged") {
                ctx.font = "600 9.5px Inter, system-ui, sans-serif";
                ctx.fillStyle = pal.muted;
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                const mSum = typeof regMergedMixShort === "function" ? regMergedMixShort() : `Mode: ${regUI.merged}`;
                ctx.fillText(mSum, colX + colW / 2, underTilesY + cbarH / 2, colW - 8);
              } else if (sp.kind === "label" && sp.layer) {
                ctx.font = "600 9.5px Inter, system-ui, sans-serif";
                ctx.fillStyle = pal.muted;
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.fillText("Labels (discrete)", colX + colW / 2, underTilesY + cbarH / 2, colW - 8);
              }
            }
            // Optional per-column histogram underneath the colorbar.
            if (histH > 0 && sp.kind === "volume" && sp.layer) {
              pngDrawVolumeHistogram(ctx, sp.layer, colX, underTilesY + cbarH + 2, colW, histH - 2, pal);
            }
          }

          // Bottom footer: full file paths + exact Merged mix formula.
          if (wrappedFooter.length) {
            const fy = tilesTop + gridH + cbarH + histH + footerPadTop;
            ctx.strokeStyle = pal.border;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(outerPad, fy - 5);
            ctx.lineTo(totalLogicalW - outerPad, fy - 5);
            ctx.stroke();
            ctx.font = "500 10.5px 'JetBrains Mono', monospace";
            ctx.fillStyle = pal.text;
            ctx.textAlign = "left";
            ctx.textBaseline = "top";
            for (let i = 0; i < wrappedFooter.length; i++) {
              ctx.fillText(wrappedFooter[i], outerPad + 4, fy + i * 15);
            }
          }
          return out;
        }

        // -------------------- DISPLAY WORKSPACE LAYOUT --------------------
        // MARVIN 1.7 (exact UI capture fix): measure the actual live visible Display panel(s)
        // (including whichever single panel is maximized via `ui50.maxPanel`) and scale with ONE
        // uniform scalar `k` so every tile keeps its exact on-screen aspect ratio and framing.
        const maxPanel = typeof ui50 === "object" ? ui50.maxPanel : null;
        const singleAxis = maxPanel ? VIEW_IDS.findIndex((d) => d.panelId === maxPanel) : -1;
        const singleFourth = maxPanel === VIEWSTATE_FOURTH_PANEL;

        const measureFourthLive = () => {
          const el =
            state.fourthMode === "3d"
              ? document.getElementById("threeCanvasHost")
              : document.getElementById("canvasProfilePlot");
          if (el && el.clientWidth >= 40 && el.clientHeight >= 40) {
            return [el.clientWidth, el.clientHeight];
          }
          return [360, 300];
        };

        const panelSlots = [
          { id: "panelSagittal", v: views[0] },
          { id: "panelCoronal", v: views[1] },
          { id: "panelAxial", v: views[2] },
          { id: VIEWSTATE_FOURTH_PANEL, fourth: true },
        ];
        const gridEl = document.getElementById("viewGrid");
        const domOrder = gridEl
          ? [...gridEl.children]
              .map((ch) => panelSlots.find((p) => p.id === ch.id))
              .filter(Boolean)
          : panelSlots;

        let dispColWs, dispRowHs;
        if (singleAxis >= 0) {
          const refV = views[singleAxis];
          const rw = refV && refV.cssW >= 40 ? refV.cssW : 560;
          const rh = refV && refV.cssH >= 40 ? refV.cssH : 440;
          dispColWs = [rw];
          dispRowHs = [rh];
        } else if (singleFourth) {
          const [rw, rh] = measureFourthLive();
          dispColWs = [rw];
          dispRowHs = [rh];
        } else {
          // 2x2 Display grid: read each slot's true live CSS width & height.
          const slotSize = (slot) => {
            if (!slot) return [360, 300];
            if (slot.fourth) return measureFourthLive();
            if (slot.v && slot.v.cssW >= 40 && slot.v.cssH >= 40) return [slot.v.cssW, slot.v.cssH];
            return [360, 300];
          };
          const s0 = slotSize(domOrder[0]);
          const s1 = slotSize(domOrder[1]);
          const s2 = slotSize(domOrder[2]);
          const s3 = slotSize(domOrder[3]);
          dispColWs = [Math.max(s0[0], s2[0]), Math.max(s1[0], s3[0])];
          dispRowHs = [Math.max(s0[1], s1[1]), Math.max(s2[1], s3[1])];
        }

        const rawSumW = dispColWs.reduce((a, b) => a + b, 0);
        const rawSumH = dispRowHs.reduce((a, b) => a + b, 0);
        let kDisp = Math.min(1, 1400 / Math.max(1, rawSumW), 1000 / Math.max(1, rawSumH));
        if (rawSumW * kDisp < 360 && rawSumW > 0) kDisp = Math.min(2, 360 / rawSumW);
        const colWsD = dispColWs.map((w) => w * kDisp);
        const rowHsD = dispRowHs.map((h) => h * kDisp);

        const titleH = cfg.showTitles ? 22 : 0;
        const visVols = layers.filter((L) => L && L.kind === "volume" && L.visible && L.data);
        const barVols = visVols.length ? visVols : dispLayer ? [dispLayer] : [];
        const cbarH = cfg.showColorbar && barVols.length ? 38 : 0;
        const histH = cfg.showHistogram && barVols.length ? 46 : 0;
        const gridW = colWsD.reduce((a, b) => a + b, 0) + (colWsD.length - 1) * tileGap;
        const gridH = rowHsD.reduce((a, b) => a + b, 0) + (rowHsD.length - 1) * tileGap;
        const contentW = Math.max(360, gridW);

        // Compute Display location header if requested.
        let locBannerH = 0;
        let locBannerText = "";
        if (cfg.showLocation && anchorLayer) {
          const wPt = m4Apply(anchorToWorld(), state.cursor);
          locBannerText = `Crosshair: (${wPt.map((n) => n.toFixed(1)).join(", ")}) mm · [${state.cursor.join(", ")}]`;
          locBannerH = 18;
        }

        const rawFooter = pngBuildFooterLines(false, cfg);
        mCtx.font = "500 10.5px 'JetBrains Mono', monospace";
        const wrappedFooter = [];
        for (const ln of rawFooter) {
          for (const wl of pngWrapLine(mCtx, ln, contentW - 8)) wrappedFooter.push(wl);
        }
        const footerPadTop = wrappedFooter.length ? 10 : 0;
        const footerH = wrappedFooter.length ? footerPadTop + wrappedFooter.length * 15 + 6 : 0;

        const totalLogicalW = Math.round(outerPad * 2 + contentW);
        const totalLogicalH = Math.round(outerPad * 2 + titleH + locBannerH + gridH + cbarH + histH + footerH);

        const out = document.createElement("canvas");
        out.width = totalLogicalW * scale;
        out.height = totalLogicalH * scale;
        const ctx = out.getContext("2d");
        ctx.setTransform(scale, 0, 0, scale, 0, 0);

        ctx.fillStyle = pal.bg;
        ctx.fillRect(0, 0, totalLogicalW, totalLogicalH);

        // Optional top title row listing base filenames.
        if (cfg.showTitles) {
          const names = layers.filter((L) => L && L.visible).map((L) => L.fileName || L.name).join(" + ") || "MARVIN";
          ctx.font = "700 12px Inter, system-ui, sans-serif";
          ctx.fillStyle = pal.text;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(names, outerPad, outerPad + titleH / 2, contentW);
        }
        if (locBannerH) {
          ctx.font = "500 10.5px 'JetBrains Mono', monospace";
          ctx.fillStyle = pal.muted;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(locBannerText, outerPad, outerPad + titleH + locBannerH / 2, contentW);
        }

        const tilesTop = outerPad + titleH + locBannerH;
        const tilesLeft = outerPad + (contentW - gridW) * 0.5;

        const drawFourthInto = (tx, ty, tw, th) => {
          ctx.save();
          ctx.fillStyle = pal.tileBg;
          ctx.fillRect(tx, ty, tw, th);
          if (state.fourthMode === "3d" && typeof threeRenderer !== "undefined" && threeRenderer && threeScene && threeCamera) {
            if (typeof sync3DSceneFrame === "function") sync3DSceneFrame();
            threeRenderer.render(threeScene, threeCamera);
            const src = threeRenderer.domElement;
            if (src.width > 0 && src.height > 0) {
              // Aspect-preserving draw so 3D view is never stretched even if container resized.
              const s = Math.min(tw / src.width, th / src.height);
              const dw = src.width * s;
              const dh = src.height * s;
              ctx.drawImage(src, tx + (tw - dw) * 0.5, ty + (th - dh) * 0.5, dw, dh);
            }
          } else {
            // MARVIN 1.7 fix: element ID is `#canvasProfilePlot` (was `#canvasProfile`).
            const pc = document.getElementById("canvasProfilePlot");
            if (pc && pc.width > 0 && pc.height > 0) {
              ctx.drawImage(pc, tx, ty, tw, th);
            }
          }
          ctx.restore();
        };

        if (singleAxis >= 0) {
          pngDrawSliceTile(ctx, views[singleAxis], tilesLeft, tilesTop, colWsD[0], rowHsD[0], cfg, pal);
        } else if (singleFourth) {
          drawFourthInto(tilesLeft, tilesTop, colWsD[0], rowHsD[0]);
        } else {
          for (let idx = 0; idx < Math.min(4, domOrder.length); idx++) {
            const slot = domOrder[idx];
            const col = idx % 2;
            const row = Math.floor(idx / 2);
            const tx = tilesLeft + (col === 0 ? 0 : colWsD[0] + tileGap);
            const ty = tilesTop + (row === 0 ? 0 : rowHsD[0] + tileGap);
            const tw = colWsD[col];
            const th = rowHsD[row];
            if (slot.fourth) drawFourthInto(tx, ty, tw, th);
            else if (slot.v) pngDrawSliceTile(ctx, slot.v, tx, ty, tw, th, cfg, pal);
          }
        }

        // Per-volume colorbars & optional histograms below the Display tiles.
        const underTilesY = tilesTop + gridH;
        if ((cbarH > 0 || histH > 0) && barVols.length) {
          const eachW = contentW / barVols.length;
          for (let i = 0; i < barVols.length; i++) {
            const bx = outerPad + i * eachW;
            if (cbarH > 0) pngDrawVolumeColorbar(ctx, barVols[i], bx, underTilesY + 2, eachW, cbarH - 2, pal);
            if (histH > 0) pngDrawVolumeHistogram(ctx, barVols[i], bx, underTilesY + cbarH + 2, eachW, histH - 2, pal);
          }
        }

        // Bottom full-path footer.
        if (wrappedFooter.length) {
          const fy = underTilesY + cbarH + histH + footerPadTop;
          ctx.strokeStyle = pal.border;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(outerPad, fy - 5);
          ctx.lineTo(totalLogicalW - outerPad, fy - 5);
          ctx.stroke();
          ctx.font = "500 10.5px 'JetBrains Mono', monospace";
          ctx.fillStyle = pal.text;
          ctx.textAlign = "left";
          ctx.textBaseline = "top";
          for (let i = 0; i < wrappedFooter.length; i++) {
            ctx.fillText(wrappedFooter[i], outerPad + 4, fy + i * 15);
          }
        }
        return out;
      }

      // Encode `composePictureV14(options)` into a PNG `Blob`.
      function pictureBlobV14(options = {}) {
        const canvas = composePictureV14(options);
        return new Promise((resolve, reject) => {
          canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("the browser could not encode the PNG"))), "image/png");
        });
      }

      // =========================================================================
      // SECTION 2. Interactive PNG Configuration Modal (`#pngExportModal`)
      // =========================================================================

      // Refresh the `#pngExportModal` controls and live preview thumbnail.
      function renderPngExportPreview() {
        const prevCanvas = document.getElementById("pngExportPreview");
        const dimEl = document.getElementById("pngExportDims");
        if (!prevCanvas) return;
        try {
          // Render preview at 1x for fast interactive updates; compute true target px dims at `cfg.scale`.
          const snap1x = composePictureV14({ ...pngExportCfg, scale: 1 });
          const targetW = Math.round(snap1x.width * pngExportCfg.scale);
          const targetH = Math.round(snap1x.height * pngExportCfg.scale);
          if (dimEl) dimEl.textContent = `${targetW} × ${targetH} px (${pngExportCfg.scale}× · ${pngExportCfg.theme} PNG theme${pngExportCfg.flushTiles ? " · flush tiles" : ""})`;
          const maxW = 540;
          const maxH = 260;
          const ratio = Math.min(1, maxW / Math.max(1, snap1x.width), maxH / Math.max(1, snap1x.height));
          prevCanvas.width = Math.max(1, Math.round(snap1x.width * ratio));
          prevCanvas.height = Math.max(1, Math.round(snap1x.height * ratio));
          const pCtx = prevCanvas.getContext("2d");
          pCtx.clearRect(0, 0, prevCanvas.width, prevCanvas.height);
          pCtx.drawImage(snap1x, 0, 0, prevCanvas.width, prevCanvas.height);
        } catch (err) {
          if (dimEl) dimEl.textContent = `Preview unavailable: ${err.message}`;
        }
      }

      // Active tab inside `#pngExportModal`: "current" (exact live UI capture) or "qc" (QC montage).
      let pngModalTab = "current";

      // Switch `#pngExportModal` between "current" (Current View) and "qc" (QC Montage).
      function switchPngExportTab(tab) {
        pngModalTab = tab === "qc" ? "qc" : "current";
        const paneCur = document.getElementById("pngPaneCurrent");
        const paneQc = document.getElementById("pngPaneQc");
        if (paneCur) paneCur.classList.toggle("hidden", pngModalTab !== "current");
        if (paneQc) paneQc.classList.toggle("hidden", pngModalTab !== "qc");
        for (const btn of document.querySelectorAll("[data-png-tab]")) {
          const on = btn.dataset.pngTab === pngModalTab;
          btn.classList.toggle("dp-on", on);
          btn.setAttribute("aria-selected", String(on));
        }
        const saveBtn = document.getElementById("btnPngExportSave");
        if (saveBtn) saveBtn.textContent = pngModalTab === "qc" ? "Save QC Montage PNG…" : "Save PNG…";
        const titleEl = document.getElementById("pngExportTitle");
        if (titleEl) titleEl.textContent = pngModalTab === "qc" ? "QC Montage (PNG)" : "Save picture (PNG)";
        if (pngModalTab === "qc") {
          if (typeof qcRefreshFromActiveLayers === "function") qcRefreshFromActiveLayers(false);
          if (typeof renderQcMontageControls === "function") renderQcMontageControls();
          if (typeof renderQcMontagePreview === "function") renderQcMontagePreview();
        } else {
          renderPngExportPreview();
        }
      }

      // Synchronize `#pngExportModal` inputs with `pngExportCfg` and open the modal on `initialTab`.
      function openPngExportModal(initialTab = "current") {
        if (typeof toggleViewStateMenu === "function") toggleViewStateMenu(false);
        const wantQc = initialTab === "qc";
        if (!anchorLayer || (isDemo && !wantQc)) return showToast("Save picture: open a scan first");
        const setChk = (id, val) => {
          const el = document.getElementById(id);
          if (el) el.checked = !!val;
        };
        setChk("pngOptColorbar", pngExportCfg.showColorbar);
        setChk("pngOptHistogram", pngExportCfg.showHistogram);
        setChk("pngOptLocation", pngExportCfg.showLocation);
        setChk("pngOptCrosshair", pngExportCfg.showCrosshair);
        setChk("pngOptTitles", pngExportCfg.showTitles);
        setChk("pngOptPaths", pngExportCfg.showPathsFooter);
        setChk("pngOptMix", pngExportCfg.showMixInfo);
        setChk("pngOptFlush", pngExportCfg.flushTiles);
        setChk("pngOptOrient", pngExportCfg.showOrientLetters);
        const scaleSel = document.getElementById("pngOptScale");
        if (scaleSel) scaleSel.value = String(pngExportCfg.scale);
        const themeSel = document.getElementById("pngOptTheme");
        if (themeSel) themeSel.value = pngExportCfg.theme;
        // Seed QC montage from current workspace overlay when opening QC directly or first time
        if (wantQc && typeof qcSeedFromWorkspace === "function") qcSeedFromWorkspace();
        openModal("pngExportModal");
        switchPngExportTab(wantQc ? "qc" : "current");
      }

      // Trigger the active tab's high-DPI PNG export from `#pngExportModal` via `safeSaveFile()`.
      async function runPngExportFromModal() {
        closeModal("pngExportModal");
        if (pngModalTab === "qc" && typeof saveQcMontageFile === "function") {
          await saveQcMontageFile();
        } else {
          await savePictureFile(pngExportCfg);
        }
      }

      // Attach listeners for `#pngExportModal` once on start-up.
      function bindPngExportModal() {
        const modal = document.getElementById("pngExportModal");
        if (!modal || modal.dataset.bound) return;
        modal.dataset.bound = "1";
        modal.addEventListener("change", (e) => {
          const t = e.target;
          if (!t) return;
          const mapBool = {
            pngOptColorbar: "showColorbar",
            pngOptHistogram: "showHistogram",
            pngOptLocation: "showLocation",
            pngOptCrosshair: "showCrosshair",
            pngOptTitles: "showTitles",
            pngOptPaths: "showPathsFooter",
            pngOptMix: "showMixInfo",
            pngOptFlush: "flushTiles",
            pngOptOrient: "showOrientLetters",
          };
          if (t.id in mapBool) {
            setPngExportCfg({ [mapBool[t.id]]: !!t.checked });
            renderPngExportPreview();
          } else if (t.id === "pngOptScale") {
            setPngExportCfg({ scale: Number(t.value) });
            renderPngExportPreview();
          } else if (t.id === "pngOptTheme") {
            setPngExportCfg({ theme: t.value });
            renderPngExportPreview();
          }
        });
      }
