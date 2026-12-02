      /*************************************************************************
       * 43. MARVIN 1.7: QC-STYLE 3-AXIS MULTI-SLICE PNG MONTAGE MODE
       *************************************************************************/
      // PURPOSE
      //   Generates publication- and QC-ready multi-slice montage PNGs cutting across
      //   Axial, Coronal, and Sagittal axes (either every N slices or N evenly spaced
      //   slices per axis) using ONLY the currently active open files in MARVIN.
      //
      //   By default, the montage mirrors the active workspace overlay configuration:
      //     - In Register mode (or when Register's Merged column has an active mix):
      //       mirrors Merged's exact reference grid, enabled volumes, blend / opacity /
      //       checkerboard / two-colour mode, active rigid/affine transforms (`L.T`),
      //       thin-plate-spline nonlinear warps (`warpMap`), and enabled label maps.
      //     - In Display mode: mirrors the active Display grid, visible volumes and
      //       their opacity/checker settings, plus any open label maps and the editable
      //       segmentation (`labelVolume`).
      //
      //   Each active mask / label layer or segmentation can be overlaid as:
      //     - Outline only (default for crisp registration / skull-strip / segmentation QC)
      //     - Fill only (translucent solid overlay)
      //     - Fill + Outline
      //   with either a user-chosen custom hex colour OR the layer's discrete label LUT,
      //   plus an exact configurable outline linewidth (0.5 - 8 px) rendered as crisp
      //   resolution-independent vector contour segments along voxel boundaries.
      //
      // DEPENDENCIES
      //   Uses `01_core.js`, `02_luts.js`, `03_render.js`, `12_layers.js`, `23_warp.js`,
      //   `24_register.js`, `36_viewstate.js`, `38_safesave.js`, `40_viewmask.js`,
      //   `41_pngexport.js`.
      //   Documentation level: ULTRA (AGENTS.md §6).

      // High-contrast default QC outline palette assigned cyclically to active masks/labels.
      const QC_OUTLINE_PALETTE = ["#22d3ee", "#f43f5e", "#22c55e", "#facc15", "#a855f7", "#fb923c"];

      // Axis display metadata in standard neuroimaging QC top-to-bottom order (Axial, Coronal, Sagittal).
      const QC_AXIS_ORDER = [2, 1, 0];
      const QC_AXIS_NAMES = { 0: "Sagittal", 1: "Coronal", 2: "Axial" };
      const QC_AXIS_SHORT = { 0: "x", 1: "y", 2: "z" };

      // Live mutable state for the QC Montage tab inside `#pngExportModal`.
      const qcState = {
        seeded: false,
        seededFrom: "display", // "register" | "display"
        refLayerId: null, // null -> auto (Merged target in Register, else anchorLayer)
        axes: [true, true, true], // indexed by axis [0: Sag, 1: Cor, 2: Ax]
        sampleMode: "count", // "count" (N slices per axis) | "step" (every N slices)
        slicesPerAxis: 6,
        sliceStep: 8,
        trimEmpty: true,
        rangeStartPct: 10,
        rangeEndPct: 90,
        cols: 0, // 0 = auto (one row per axis, wrapping cleanly at max 8 cols)
        tileSize: 180, // logical tile height in px (width follows exact physical mm aspect)
        volumeMode: "opacity", // "opacity" | "weighted" | "checker" | "two"
        checkerTile: 20,
        twoScheme: "mag_green", // "mag_green" | "red_cyan" | "amber_blue"
        volumes: [], // [{ layerId, enabled, opacity (0..100), weight (0..100) }]
        masks: [], // [{ key, kind: "layer"|"seg", layerId, name, enabled, style, colorMode, color, lineWidth, fillOpacity }]
        showSliceLabels: true,
        showOrientLetters: true,
        showAxisHeaders: true,
        showColorbar: true,
        showPathsFooter: true,
        title: "",
        theme: "dark", // "dark" | "light"
        scale: 2, // 1 | 2 | 3 | 4
      };

      // Build a lightweight geometry-aware rendering space anchored to the chosen reference volume
      // (or Register Merged target / Display mainSpace), supporting rigid/affine transforms (`L.T`),
      // label-host transform inheritance, and nonlinear thin-plate-spline warps (`warpMap`).
      // INPUT: `cfg` (merged QC configuration).
      // OUTPUT: `{ dims, P, refLayer, isMain, geom(L) }`.
      function qcBuildReferenceSpace(cfg) {
        const refL =
          cfg.refLayerId != null && typeof findLayer === "function"
            ? findLayer(Number(cfg.refLayerId))
            : null;
        const inReg = typeof regActive === "function" && regActive();
        const target = refL && refL.kind === "volume" && refL.data ? refL : inReg && typeof regTarget === "function" ? regTarget() : null;

        // When no explicit Register target or alternate reference volume is selected, use Display's `mainSpace`.
        if (!target) {
          return {
            dims: viewDims().slice(),
            P: anchorToWorld(),
            refLayer: anchorLayer || null,
            isMain: true,
            geom(X) {
              if (!X) return null;
              return mainSpace.geom(X);
            },
          };
        }

        // Reference space aligned to `target`'s exact voxel grid (`target.dims`) and world frame (`target.T * target.A`).
        const P = m4Mul(target.T || m4Identity(), target.A);
        const dims = target.dims.slice();
        return {
          dims,
          P,
          refLayer: target,
          isMain: false,
          geom(X) {
            if (!X || !X.data) return null;
            if (X === target) return { M: m4Identity(), fast: true };
            // Label maps hosted on a volume follow their host's transform in registration QC (matching Merged).
            let T = X.T || m4Identity();
            if (X.kind === "labels" && typeof labelHost === "function") {
              const host = labelHost(X);
              if (host) T = host.T || m4Identity();
            }
            let M;
            try {
              M = m4Mul(m4Inv(X.A), m4Inv(T), P);
            } catch (err) {
              return null;
            }
            // Nonlinear thin-plate-spline warp (23_warp.js) for moving volumes & hosted masks.
            const owner = X.kind === "labels" && typeof labelHost === "function" ? labelHost(X) : X;
            const warp = owner && owner !== target && typeof layerWarp === "function" ? layerWarp(owner) : null;
            if (warp && typeof warpTarget === "function" && typeof warpMap === "function") {
              try {
                const pre = m4Mul(m4Inv(warpTarget(warp).T || m4Identity()), P);
                return { M, fast: false, warpMap: warpMap(warp, pre, m4Inv(X.A)) };
              } catch (err) {
                return null;
              }
            }
            return { M, fast: X.dims.every((n, a) => n === dims[a]) && m4IsIdentity(M, 1e-6) };
          },
        };
      }

      // Seed `qcState` directly from the live workspace overlay:
      //   - Register workspace -> exact Merged column configuration (target grid, enabled volumes,
      //     blend/opacity/checkerboard/two-colour mode, weights/opacities, enabled label overlays).
      //   - Display workspace  -> current Display grid, visible volumes and their opacities, plus
      //     visible label maps and active editable segmentation.
      function qcSeedFromWorkspace() {
        const inReg = typeof regActive === "function" && regActive();
        const openVols = layers.filter((L) => L && L.kind === "volume" && L.data);
        const openLabs = layers.filter((L) => L && L.kind === "labels" && L.data);
        qcState.seeded = true;
        qcState.seededFrom = inReg ? "register" : "display";
        qcState.theme = (typeof pngExportCfg === "object" && pngExportCfg.theme) || "dark";
        qcState.scale = (typeof pngExportCfg === "object" && pngExportCfg.scale) || 2;

        if (inReg && typeof regTarget === "function") {
          const tgt = regTarget();
          qcState.refLayerId = tgt ? tgt.id : null;
          const enVols = typeof regMixEnabledVolumes === "function" ? regMixEnabledVolumes() : [];
          const enVolMap = new Map(enVols.map((x) => [x.L.id, x]));
          const enLabs = typeof regMixEnabledLabels === "function" ? regMixEnabledLabels() : [];
          const enLabIds = new Set(enLabs.map((x) => x.id));

          // Mirror Register Merged composite mode into QC volumeMode.
          const mMode = typeof regUI === "object" ? regUI.merged : "blend";
          if (mMode === "checker") {
            qcState.volumeMode = "checker";
            qcState.checkerTile = Math.max(4, Math.min(128, Math.round((regUI && regUI.checkerTile) || 20)));
          } else if (mMode === "two") {
            qcState.volumeMode = "two";
            qcState.twoScheme = "mag_green";
          } else if (typeof regUI === "object" && regUI.mixBlendMode === "opacity") {
            qcState.volumeMode = "opacity";
          } else if (mMode === "flicker") {
            qcState.volumeMode = "opacity";
          } else {
            qcState.volumeMode = "weighted";
          }

          qcState.volumes = openVols.map((V) => {
            const hit = enVolMap.get(V.id);
            const pct = hit ? Math.max(0, Math.min(100, Math.round(hit.weight))) : Math.round(Math.max(0, Math.min(1, Number(V.opacity ?? 1))) * 100);
            return {
              layerId: V.id,
              enabled: !!hit,
              opacity: pct,
              weight: pct,
            };
          });

          // Ensure at least one volume is enabled if any volume is open.
          if (qcState.volumes.length && !qcState.volumes.some((x) => x.enabled)) {
            qcState.volumes[0].enabled = true;
            if (qcState.volumes[0].opacity <= 0) qcState.volumes[0].opacity = 100;
            if (qcState.volumes[0].weight <= 0) qcState.volumes[0].weight = 100;
          }

          // Seed active open label maps + editable segmentation (defaulting to crisp Outline mode).
          let colorIdx = 0;
          const nextMasks = [];
          for (const LB of openLabs) {
            nextMasks.push({
              key: `layer:${LB.id}`,
              kind: "layer",
              layerId: LB.id,
              name: LB.fileName || LB.name || `Labels #${layerSlot(LB)}`,
              enabled: enLabIds.has(LB.id) || (openLabs.length === 1 && LB.visible),
              style: LB.outline ? "outline" : "outline",
              colorMode: "custom",
              color: QC_OUTLINE_PALETTE[colorIdx++ % QC_OUTLINE_PALETTE.length],
              lineWidth: 2,
              fillOpacity: Math.round(Math.max(0.1, Math.min(1, Number(LB.opacity ?? 0.35))) * 100),
            });
          }
          if (labelVolume && !isDemo) {
            nextMasks.push({
              key: "seg",
              kind: "seg",
              layerId: null,
              name: (typeof History === "object" && History.segmentationName && History.segmentationName()) || "Active Segmentation",
              enabled: !!state.showLabels,
              style: "outline",
              colorMode: "lut",
              color: QC_OUTLINE_PALETTE[colorIdx++ % QC_OUTLINE_PALETTE.length],
              lineWidth: 2,
              fillOpacity: Math.round(Math.max(0.1, Math.min(1, Number(state.labelOpacity ?? 0.35))) * 100),
            });
          }
          qcState.masks = nextMasks;
          return qcState;
        }

        // -------------------- Display workspace seeding --------------------
        qcState.refLayerId = anchorLayer ? anchorLayer.id : null;
        const visVols = openVols.filter((V) => V.visible && V.opacity > 0);
        const anyChecker = visVols.some((V, idx) => idx > 0 && V.checker);
        qcState.volumeMode = anyChecker ? "checker" : "opacity";
        qcState.volumes = openVols.map((V) => {
          const pct = Math.round(Math.max(0, Math.min(1, Number(V.opacity ?? 1))) * 100);
          return {
            layerId: V.id,
            enabled: !!(V.visible && pct > 0),
            opacity: pct,
            weight: pct,
          };
        });
        if (qcState.volumes.length && !qcState.volumes.some((x) => x.enabled)) {
          qcState.volumes[0].enabled = true;
          qcState.volumes[0].opacity = 100;
          qcState.volumes[0].weight = 100;
        }

        let colorIdx = 0;
        const nextMasks = [];
        for (const LB of openLabs) {
          nextMasks.push({
            key: `layer:${LB.id}`,
            kind: "layer",
            layerId: LB.id,
            name: LB.fileName || LB.name || `Labels #${layerSlot(LB)}`,
            enabled: !!(LB.visible && LB.opacity > 0),
            style: "outline",
            colorMode: "custom",
            color: QC_OUTLINE_PALETTE[colorIdx++ % QC_OUTLINE_PALETTE.length],
            lineWidth: 2,
            fillOpacity: Math.round(Math.max(0.1, Math.min(1, Number(LB.opacity ?? 0.35))) * 100),
          });
        }
        if (labelVolume && (!isDemo || !openLabs.length)) {
          nextMasks.push({
            key: "seg",
            kind: "seg",
            layerId: null,
            name: (typeof History === "object" && History.segmentationName && History.segmentationName()) || (isDemo ? "Demo labels" : "Active Segmentation"),
            enabled: !!state.showLabels && !isDemo,
            style: "outline",
            colorMode: "lut",
            color: QC_OUTLINE_PALETTE[colorIdx++ % QC_OUTLINE_PALETTE.length],
            lineWidth: 2,
            fillOpacity: Math.round(Math.max(0.1, Math.min(1, Number(state.labelOpacity ?? 0.35))) * 100),
          });
        }
        qcState.masks = nextMasks;
        return qcState;
      }

      // Reconcile `qcState.volumes` and `qcState.masks` with currently active open files
      // (removing closed layers, adding newly opened active layers, preserving user custom colours/widths).
      function qcRefreshFromActiveLayers(reset = false) {
        if (reset || !qcState.seeded) return qcSeedFromWorkspace();
        const openVols = layers.filter((L) => L && L.kind === "volume" && L.data);
        const openLabs = layers.filter((L) => L && L.kind === "labels" && L.data);
        const prevVolMap = new Map(qcState.volumes.map((v) => [v.layerId, v]));
        qcState.volumes = openVols.map((V) => {
          const old = prevVolMap.get(V.id);
          if (old) return old;
          const pct = Math.round(Math.max(0, Math.min(1, Number(V.opacity ?? 1))) * 100);
          return { layerId: V.id, enabled: !!(V.visible && pct > 0), opacity: pct, weight: pct };
        });
        if (qcState.refLayerId != null && !openVols.some((V) => V.id === Number(qcState.refLayerId))) {
          qcState.refLayerId = openVols[0] ? openVols[0].id : null;
        }

        const prevMaskMap = new Map(qcState.masks.map((m) => [m.key, m]));
        let colorIdx = qcState.masks.length;
        const nextMasks = [];
        for (const LB of openLabs) {
          const key = `layer:${LB.id}`;
          const old = prevMaskMap.get(key);
          if (old) {
            old.name = LB.fileName || LB.name || old.name;
            nextMasks.push(old);
          } else {
            nextMasks.push({
              key,
              kind: "layer",
              layerId: LB.id,
              name: LB.fileName || LB.name || `Labels #${layerSlot(LB)}`,
              enabled: !!(LB.visible && LB.opacity > 0),
              style: "outline",
              colorMode: "custom",
              color: QC_OUTLINE_PALETTE[colorIdx++ % QC_OUTLINE_PALETTE.length],
              lineWidth: 2,
              fillOpacity: Math.round(Math.max(0.1, Math.min(1, Number(LB.opacity ?? 0.35))) * 100),
            });
          }
        }
        if (labelVolume && (!isDemo || !openLabs.length)) {
          const oldSeg = prevMaskMap.get("seg");
          if (oldSeg) {
            nextMasks.push(oldSeg);
          } else {
            nextMasks.push({
              key: "seg",
              kind: "seg",
              layerId: null,
              name: (typeof History === "object" && History.segmentationName && History.segmentationName()) || (isDemo ? "Demo labels" : "Active Segmentation"),
              enabled: !!state.showLabels && !isDemo,
              style: "outline",
              colorMode: "lut",
              color: QC_OUTLINE_PALETTE[colorIdx++ % QC_OUTLINE_PALETTE.length],
              lineWidth: 2,
              fillOpacity: Math.round(Math.max(0.1, Math.min(1, Number(state.labelOpacity ?? 0.35))) * 100),
            });
          }
        }
        qcState.masks = nextMasks;
        return qcState;
      }

      // Estimate the non-empty slice index bounds `[lo, hi]` along `axis` in `refSpace` so
      // auto-trimming skips empty air/zero slices at the borders of the volume.
      // Scans the reference volume's data directly (strided for speed on large 3D scans).
      function qcEstimateAxisBounds(refSpace, axis) {
        const D = refSpace.dims;
        const maxIdx = Math.max(0, D[axis] - 1);
        const refL = refSpace.refLayer;
        if (!refL || !refL.data || !refL.dims.every((n, a) => n === D[a])) {
          return [0, maxIdx];
        }
        const data = refL.data;
        const [nx, ny, nz] = D;
        const nxy = nx * ny;
        // Sample background level from the 8 corners of the 3D volume to handle non-zero backgrounds.
        const corners = [
          data[0],
          data[nx - 1],
          data[(ny - 1) * nx],
          data[(ny - 1) * nx + nx - 1],
          data[(nz - 1) * nxy],
          data[(nz - 1) * nxy + nx - 1],
          data[(nz - 1) * nxy + (ny - 1) * nx],
          data[nz * nxy - 1],
        ].filter((v) => Number.isFinite(v));
        corners.sort((a, b) => a - b);
        const bgVal = corners.length ? corners[Math.floor(corners.length / 2)] : 0;
        const disp = layerDisp(refL);
        const tol = Math.max(1e-5, Math.abs(disp.lutMax - disp.lutMin) * 0.015 / Math.max(1e-9, refL.scale || 1));

        // Subsample in-plane pixels (~24x24 grid) so even a 512^3 volume scans in < 2 ms.
        const sx = Math.max(1, Math.floor(nx / 24));
        const sy = Math.max(1, Math.floor(ny / 24));
        const sz = Math.max(1, Math.floor(nz / 24));
        let lo = maxIdx;
        let hi = 0;

        for (let s = 0; s <= maxIdx; s++) {
          let nonEmpty = false;
          if (axis === 0) {
            for (let k = 0; k < nz && !nonEmpty; k += sz) {
              const rowK = k * nxy + s;
              for (let j = 0; j < ny; j += sy) {
                const v = data[rowK + j * nx];
                if (Number.isFinite(v) && Math.abs(v - bgVal) > tol) {
                  nonEmpty = true;
                  break;
                }
              }
            }
          } else if (axis === 1) {
            const baseJ = s * nx;
            for (let k = 0; k < nz && !nonEmpty; k += sz) {
              const row = k * nxy + baseJ;
              for (let i = 0; i < nx; i += sx) {
                const v = data[row + i];
                if (Number.isFinite(v) && Math.abs(v - bgVal) > tol) {
                  nonEmpty = true;
                  break;
                }
              }
            }
          } else {
            const baseK = s * nxy;
            for (let j = 0; j < ny && !nonEmpty; j += sy) {
              const row = baseK + j * nx;
              for (let i = 0; i < nx; i += sx) {
                const v = data[row + i];
                if (Number.isFinite(v) && Math.abs(v - bgVal) > tol) {
                  nonEmpty = true;
                  break;
                }
              }
            }
          }
          if (nonEmpty) {
            if (s < lo) lo = s;
            if (s > hi) hi = s;
          }
        }
        if (lo > hi) return [0, maxIdx];
        return [lo, hi];
      }

      // Compute the exact sorted list of slice indices to cut along `axis` for `cfg`.
      // Supports BOTH `"count"` (N evenly spaced slices per axis) and `"step"` (every N slices).
      // DEBUG CHECK: Every returned index satisfies `0 <= idx <= D[axis] - 1` with no duplicates.
      function qcCollectSliceIndices(refSpace, axis, cfg) {
        const D = refSpace.dims;
        const maxIdx = Math.max(0, D[axis] - 1);
        if (maxIdx === 0) return [0];
        let [lo, hi] = cfg.trimEmpty ? qcEstimateAxisBounds(refSpace, axis) : [0, maxIdx];
        const span = Math.max(0, hi - lo);
        const startPct = Math.max(0, Math.min(95, Number(cfg.rangeStartPct ?? 0)));
        const endPct = Math.max(startPct + 1, Math.min(100, Number(cfg.rangeEndPct ?? 100)));
        const iStart = Math.max(0, Math.min(maxIdx, Math.round(lo + (span * startPct) / 100)));
        const iEnd = Math.max(iStart, Math.min(maxIdx, Math.round(lo + (span * endPct) / 100)));

        const out = [];
        if (cfg.sampleMode === "step") {
          const step = Math.max(1, Math.min(200, Math.round(Number(cfg.sliceStep) || 8)));
          for (let s = iStart; s <= iEnd; s += step) {
            out.push(s);
            if (out.length >= 48) break; // guard extreme canvas allocation on ultra-high-res scans
          }
          if (!out.length) out.push(Math.round((iStart + iEnd) / 2));
          return out;
        }

        // `"count"` mode: pick `N` evenly spaced unique slices across `[iStart, iEnd]`.
        const want = Math.max(1, Math.min(36, Math.round(Number(cfg.slicesPerAxis) || 6)));
        if (want === 1 || iStart === iEnd) return [Math.round((iStart + iEnd) / 2)];
        const seen = new Set();
        for (let k = 0; k < want; k++) {
          const frac = k / (want - 1);
          const s = Math.round(iStart + frac * (iEnd - iStart));
          if (!seen.has(s)) {
            seen.add(s);
            out.push(s);
          }
        }
        return out;
      }

      // Extract exact voxel-boundary contour segments for a 2D slice label buffer `ids` (`W * H`).
      // Grouping edge segments `[u0, r0, u1, r1]` by hex colour allows `ctx.stroke()` to draw
      // razor-sharp vector outlines with true sub-pixel `lineWidth` (0.5 - 8 px) at any DPI scale.
      // INPUT: `ids` (Uint32Array), `W`, `H`, `colorMode` ("custom"|"lut"), `customColor`, `hexOfId(id)`.
      // OUTPUT: `Map<hexColorString, number[]>` (flat `[u0, r0, u1, r1, ...]` coordinates in slice pixels).
      function qcExtractMaskContourSegments(ids, W, H, colorMode, customColor, hexOfId) {
        const groups = new Map();
        const useCustom = colorMode === "custom";
        const pushSeg = (col, u0, r0, u1, r1) => {
          let arr = groups.get(col);
          if (!arr) {
            arr = [];
            groups.set(col, arr);
          }
          arr.push(u0, r0, u1, r1);
        };
        let lastId = -1;
        let lastCol = customColor;
        for (let r = 0, p = 0; r < H; r++) {
          for (let u = 0; u < W; u++, p++) {
            const id = ids[p];
            if (id === 0) continue;
            let col;
            if (useCustom) {
              col = customColor;
            } else if (id === lastId) {
              col = lastCol;
            } else {
              col = hexOfId(id);
              lastId = id;
              lastCol = col;
            }
            if (!col) continue;
            // Emit boundary segments where any 4-neighbour belongs to a different label (or outside the slice).
            if (u === 0 || ids[p - 1] !== id) pushSeg(col, u, r, u, r + 1);
            if (u === W - 1 || ids[p + 1] !== id) pushSeg(col, u + 1, r, u + 1, r + 1);
            if (r === 0 || ids[p - W] !== id) pushSeg(col, u, r, u + 1, r);
            if (r === H - 1 || ids[p + W] !== id) pushSeg(col, u, r + 1, u + 1, r + 1);
          }
        }
        return groups;
      }

      // Convert a packed little-endian ABGR 32-bit colour (as returned by `lutColor` / `segColor`) to `#rrggbb`.
      function qcPackedAbgrToHex(packed) {
        if (!packed || packed === 1) return null; // 1 = hidden label sentinel
        const r = packed & 255;
        const g = (packed >>> 8) & 255;
        const b = (packed >>> 16) & 255;
        return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
      }

      // Render one composited QC slice (all enabled active volumes + optional Global View Mask +
      // enabled mask fills) into an offscreen pixel canvas, and return per-mask label ID buffers
      // for subsequent crisp vector contour stroking on the high-DPI montage canvas.
      function qcRenderSingleSlice(refSpace, axis, sliceIdx, cfg, scratch) {
        const D = refSpace.dims;
        const [W, H] = spaceSliceSize(refSpace, axis);
        const nPix = W * H;
        const NXY = D[0] * D[1];
        let off, su, sv;
        if (axis === 0) {
          off = sliceIdx;
          su = D[0];
          sv = NXY;
        } else if (axis === 1) {
          off = sliceIdx * D[0];
          su = 1;
          sv = NXY;
        } else {
          off = sliceIdx * NXY;
          su = 1;
          sv = D[0];
        }

        if (!scratch.canvas || scratch.canvas.width !== W || scratch.canvas.height !== H) {
          scratch.canvas = document.createElement("canvas");
          scratch.canvas.width = W;
          scratch.canvas.height = H;
          scratch.ctx = scratch.canvas.getContext("2d");
          scratch.img = scratch.ctx.createImageData(W, H);
          scratch.img32 = new Uint32Array(scratch.img.data.buffer);
        }
        const out = scratch.img32;
        out.fill(BG_PIXEL, 0, nPix);

        // Resolve active enabled volumes in drawing order.
        const activeVols = [];
        for (const vc of cfg.volumes || []) {
          if (!vc.enabled) continue;
          const L = typeof findLayer === "function" ? findLayer(Number(vc.layerId)) : null;
          if (!L || L.kind !== "volume" || !L.data) continue;
          const g = refSpace.geom(L);
          if (!g) continue;
          activeVols.push({ L, g, opacity: Math.max(0, Math.min(100, Number(vc.opacity ?? 100))), weight: Math.max(0, Math.min(100, Number(vc.weight ?? vc.opacity ?? 100))) });
        }

        const mode = cfg.volumeMode || "opacity";
        const getTmpBuf = (idx) => {
          if (!scratch.bufs) scratch.bufs = [];
          if (!scratch.bufs[idx] || scratch.bufs[idx].length < nPix) scratch.bufs[idx] = new Uint32Array(nPix);
          return scratch.bufs[idx];
        };

        if (activeVols.length > 0) {
          if (mode === "two" && activeVols.length >= 2) {
            // Two-colour registration QC: volume A in channel pair 1, volume B in channel pair 2.
            const aItem = activeVols[0];
            const bItem = activeVols[1];
            const grayDisp = (X) => ({ ...layerDisp(X), lutName: "gray", lutInvert: false, opacity: 1, checker: false, under: false, over: false });
            const bufA = getTmpBuf(0);
            const bufB = getTmpBuf(1);
            bufA.fill(0xff000000, 0, nPix);
            bufB.fill(0xff000000, 0, nPix);
            drawVolumeLayer(aItem.L, bufA, W, H, off, su, sv, axis, sliceIdx, true, aItem.g, grayDisp(aItem.L));
            drawVolumeLayer(bItem.L, bufB, W, H, off, su, sv, axis, sliceIdx, true, bItem.g, grayDisp(bItem.L));
            const scheme = cfg.twoScheme || "mag_green";
            for (let p = 0; p < nPix; p++) {
              const a = bufA[p] & 255;
              const b = bufB[p] & 255;
              if (scheme === "red_cyan") {
                // Red = A, Cyan (G+B) = B -> aligned greyscale where A == B
                out[p] = 0xff000000 | (b << 16) | (b << 8) | a;
              } else if (scheme === "amber_blue") {
                // Amber (R + 0.75*G) = A, Blue (B + 0.25*G) = B
                const rr = a;
                const gg = Math.min(255, ((a * 192 + b * 64) >> 8));
                const bb = b;
                out[p] = 0xff000000 | (bb << 16) | (gg << 8) | rr;
              } else {
                // Magenta (R+B) = A, Green (G) = B (matches Register Two colours!)
                out[p] = 0xff000000 | (a << 16) | (b << 8) | a;
              }
            }
          } else if (mode === "checker" && activeVols.length >= 2) {
            // Generalized N-volume checkerboard matching Register's Merged checkerboard.
            const N = activeVols.length;
            const tile = Math.max(4, Math.min(128, Math.round(Number(cfg.checkerTile) || 20)));
            const bufs = [];
            for (let k = 0; k < N; k++) {
              const b = getTmpBuf(k);
              b.fill(BG_PIXEL, 0, nPix);
              drawVolumeLayer(activeVols[k].L, b, W, H, off, su, sv, axis, sliceIdx, true, activeVols[k].g, { ...layerDisp(activeVols[k].L), opacity: 1, checker: false });
              bufs.push(b);
            }
            for (let r = 0, p = 0; r < H; r++) {
              const tr = (r / tile) | 0;
              for (let u = 0; u < W; u++, p++) {
                const tu = (u / tile) | 0;
                const idx = N === 4 ? ((tr & 1) << 1) | (tu & 1) : (tu + tr) % N;
                out[p] = bufs[idx][p];
              }
            }
          } else if (mode === "weighted" && activeVols.length >= 2) {
            // Normalized weighted RGB blend matching Register Merged Blend.
            const positive = activeVols.filter((x) => x.weight > 0);
            const list = positive.length ? positive : activeVols;
            const sumW = list.reduce((acc, x) => acc + (x.weight > 0 ? x.weight : 1), 0) || 1;
            const bufs = [];
            const wts = [];
            for (let k = 0; k < list.length; k++) {
              const b = getTmpBuf(k);
              b.fill(BG_PIXEL, 0, nPix);
              drawVolumeLayer(list[k].L, b, W, H, off, su, sv, axis, sliceIdx, true, list[k].g, { ...layerDisp(list[k].L), opacity: 1, checker: false });
              bufs.push(b);
              wts.push((list[k].weight > 0 ? list[k].weight : 1) / sumW);
            }
            for (let p = 0; p < nPix; p++) {
              let rr = 0,
                gg = 0,
                bb = 0;
              for (let k = 0; k < bufs.length; k++) {
                const c = bufs[k][p];
                const wt = wts[k];
                rr += (c & 255) * wt;
                gg += ((c >>> 8) & 255) * wt;
                bb += ((c >>> 16) & 255) * wt;
              }
              out[p] = 0xff000000 | (Math.min(255, bb | 0) << 16) | (Math.min(255, gg | 0) << 8) | Math.min(255, rr | 0);
            }
          } else {
            // Standard per-volume opacity overlay stack (bottom to top).
            for (let k = 0; k < activeVols.length; k++) {
              const alpha = activeVols[k].opacity / 100;
              if (alpha <= 0) continue;
              drawVolumeLayer(activeVols[k].L, out, W, H, off, su, sv, axis, sliceIdx, k === 0, activeVols[k].g, {
                ...layerDisp(activeVols[k].L),
                opacity: alpha,
                checker: false,
              });
            }
          }
        }

        // Respect Global View-Only Foreground Mask (`40_viewmask.js`) when active.
        if (typeof viewMaskApplyToSlice === "function") {
          viewMaskApplyToSlice({ axis }, out, W, H, axis, sliceIdx, refSpace);
        }

        // Sample active enabled masks/labels, apply any requested Fill, and collect contour specs.
        const contourSpecs = [];
        let maskBufIdx = 0;
        for (const mc of cfg.masks || []) {
          if (!mc.enabled) continue;
          let ids = null;
          let colorOfPacked = null;
          let hexOfId = null;

          if (mc.kind === "seg" && labelVolume) {
            if (!scratch.maskBufs) scratch.maskBufs = [];
            if (!scratch.maskBufs[maskBufIdx] || scratch.maskBufs[maskBufIdx].length < nPix) {
              scratch.maskBufs[maskBufIdx] = new Uint32Array(nPix);
            }
            ids = scratch.maskBufs[maskBufIdx++];
            ids.fill(0, 0, nPix);
            if (!refSpace.isMain) {
              const g = anchorLayer ? refSpace.geom(anchorLayer) : null;
              if (g) labelSliceIds({ data: labelVolume, dims: [NX, NY, NZ] }, ids, W, H, off, su, sv, axis, sliceIdx, g);
            } else if (typeof segmentationShownMoved === "function" && segmentationShownMoved() && anchorLayer) {
              labelSliceIds({ data: labelVolume, dims: [NX, NY, NZ] }, ids, W, H, off, su, sv, axis, sliceIdx, {
                M: anchorLayer.M,
                fast: false,
                warpMap: anchorLayer.warpMap || null,
              });
            } else {
              for (let r = 0; r < H; r++) {
                let idx = off + (H - 1 - r) * sv;
                let p = r * W;
                for (let u = 0; u < W; u++, idx += su, p++) ids[p] = labelVolume[idx];
              }
            }
            colorOfPacked = (id) => segColor(id);
            hexOfId = (id) => qcPackedAbgrToHex(segColor(id));
          } else if (mc.kind === "layer") {
            const L = typeof findLayer === "function" ? findLayer(Number(mc.layerId)) : null;
            if (!L || L.kind !== "labels" || !L.data) continue;
            const g = refSpace.geom(L);
            if (!g) continue;
            if (!scratch.maskBufs) scratch.maskBufs = [];
            if (!scratch.maskBufs[maskBufIdx] || scratch.maskBufs[maskBufIdx].length < nPix) {
              scratch.maskBufs[maskBufIdx] = new Uint32Array(nPix);
            }
            ids = scratch.maskBufs[maskBufIdx++];
            ids.fill(0, 0, nPix);
            labelSliceIds(L, ids, W, H, off, su, sv, axis, sliceIdx, g);
            const lut = L.lut;
            colorOfPacked = (id) => lutColor(lut, id);
            hexOfId = (id) => qcPackedAbgrToHex(lutColor(lut, id));
          }
          if (!ids) continue;

          const customHex = mc.color || "#22d3ee";
          const customPacked = packHexABGR(customHex, 0xffeed322);
          const style = mc.style || "outline";
          const useCustom = mc.colorMode === "custom";
          const fillAlpha = Math.max(0, Math.min(1, Number(mc.fillOpacity ?? 35) / 100));

          // Composite translucent fill directly into slice pixels when Fill or Fill+Outline is chosen.
          if ((style === "fill" || style === "both") && fillAlpha > 0) {
            blendLabelIds(out, ids, W, H, fillAlpha, false, useCustom ? () => customPacked : colorOfPacked);
          }

          // Extract vector contour segments when Outline or Fill+Outline is chosen.
          if (style === "outline" || style === "both") {
            const segs = qcExtractMaskContourSegments(ids, W, H, mc.colorMode || "custom", customHex, hexOfId);
            contourSpecs.push({
              segs,
              lineWidth: Math.max(0.5, Math.min(8, Number(mc.lineWidth) || 2)),
            });
          }
        }

        scratch.ctx.putImageData(scratch.img, 0, 0);
        return { canvas: scratch.canvas, W, H, contourSpecs };
      }

      // Compose a complete high-DPI, theme-independent QC-style 3-axis montage PNG canvas.
      // INPUT: optional `overrides` merged shallowly over `qcState`.
      // OUTPUT: `HTMLCanvasElement` (also attaches `.qcMeta` with slice counts and layout stats for tests).
      // DEBUG CHECK: `composeQcMontage({ scale: 2 }).width === composeQcMontage({ scale: 1 }).width * 2`.
      function composeQcMontage(overrides = {}) {
        qcRefreshFromActiveLayers(false);
        const cfg = {
          ...qcState,
          ...overrides,
          axes: Array.isArray(overrides.axes) ? overrides.axes.slice() : qcState.axes.slice(),
          volumes: Array.isArray(overrides.volumes) ? overrides.volumes : qcState.volumes,
          masks: Array.isArray(overrides.masks) ? overrides.masks : qcState.masks,
        };
        const pal = PNG_THEMES[cfg.theme] || PNG_THEMES.dark;
        const tileBg = pngSliceTileBg(pal);
        const lightTile = pngHexLuminance(tileBg) > 0.55;
        const scale = [1, 2, 3, 4].includes(Number(cfg.scale)) ? Number(cfg.scale) : 2;
        const refSpace = qcBuildReferenceSpace(cfg);
        const stepLens = axisLengths(refSpace.isMain ? viewStepMatrix() : refSpace.P);

        // Gather enabled axes in Axial -> Coronal -> Sagittal order and compute each axis's cuts.
        const enabledAxes = QC_AXIS_ORDER.filter((a) => !!cfg.axes[a]);
        if (!enabledAxes.length) throw new Error("select at least one axis (Axial, Coronal, or Sagittal)");

        const tileH = Math.max(80, Math.min(360, Math.round(Number(cfg.tileSize) || 180)));
        const tileGap = 3;
        const outerPad = 14;
        const axisHdrH = cfg.showAxisHeaders ? 20 : 0;
        const axisGap = 10;

        const sections = [];
        let maxRowW = 420;
        let totalSlices = 0;

        for (const axis of enabledAxes) {
          const cuts = qcCollectSliceIndices(refSpace, axis, cfg);
          const [W, H] = spaceSliceSize(refSpace, axis);
          const [ua, va] = sliceAxes(axis);
          const physAspect = (W * stepLens[ua]) / Math.max(1e-6, H * stepLens[va]);
          const tileW = Math.max(64, Math.min(Math.round(tileH * 2.2), Math.round(tileH * physAspect)));
          const userCols = Math.max(0, Math.round(Number(cfg.cols) || 0));
          const colsHere = userCols > 0 ? Math.min(userCols, Math.max(1, cuts.length)) : Math.min(8, Math.max(1, cuts.length));
          const rowsHere = Math.ceil(cuts.length / colsHere);
          const secW = colsHere * tileW + (colsHere - 1) * tileGap;
          const secH = axisHdrH + rowsHere * tileH + (rowsHere - 1) * tileGap;
          maxRowW = Math.max(maxRowW, secW);
          totalSlices += cuts.length;
          sections.push({ axis, cuts, W, H, tileW, tileH, cols: colsHere, rows: rowsHere, secW, secH });
        }

        const contentW = Math.ceil(maxRowW);

        // Build title, recipe subtitle, colourbar, mask legend, and footer lines.
        const enabledVolLayers = [];
        for (const vc of cfg.volumes) {
          if (!vc.enabled) continue;
          const L = typeof findLayer === "function" ? findLayer(Number(vc.layerId)) : null;
          if (L && L.kind === "volume" && L.data) enabledVolLayers.push({ L, vc });
        }
        const enabledMasks = (cfg.masks || []).filter((m) => m.enabled);

        const autoTitle =
          enabledVolLayers.map((x) => x.L.fileName || x.L.name).join(" + ") ||
          (refSpace.refLayer && (refSpace.refLayer.fileName || refSpace.refLayer.name)) ||
          "MARVIN QC Montage";
        const titleText = (cfg.title || "").trim() || `QC Montage — ${autoTitle}`;

        const volModeLabels = {
          opacity: "Opacity overlay",
          weighted: "Weighted blend",
          checker: `Checkerboard (${cfg.checkerTile} px)`,
          two: `Two colours (${cfg.twoScheme === "red_cyan" ? "Red/Cyan" : cfg.twoScheme === "amber_blue" ? "Amber/Blue" : "Magenta/Green"})`,
        };
        const samplingLabel = cfg.sampleMode === "step" ? `every ${cfg.sliceStep} slices` : `${cfg.slicesPerAxis} slices/axis`;
        const subtitleText = `${enabledAxes.map((a) => QC_AXIS_NAMES[a]).join(" · ")} (${samplingLabel}, ${totalSlices} total) · ${volModeLabels[cfg.volumeMode] || "Overlay"}`;

        const titleBlockH = 38;
        const bodyH = sections.reduce((acc, s, idx) => acc + s.secH + (idx > 0 ? axisGap : 0), 0);
        const cbarH = cfg.showColorbar && enabledVolLayers.length ? 38 : 0;
        const maskLegendH = enabledMasks.length ? 22 : 0;

        // Measure wrapped footer lines cleanly.
        const measureCanvas = document.createElement("canvas");
        const mCtx = measureCanvas.getContext("2d");
        mCtx.font = "500 10px 'JetBrains Mono', monospace";
        const rawFooter = [];
        if (cfg.showPathsFooter) {
          enabledVolLayers.forEach((x, idx) => {
            const p = x.L.givenPath || x.L.fullPath || x.L.fileName || x.L.name;
            const pctStr = cfg.volumeMode === "weighted" ? `${x.vc.weight}%` : `${x.vc.opacity}%`;
            rawFooter.push(`- Volume ${idx + 1} (${pctStr}): ${p}`);
          });
          enabledMasks.forEach((m, idx) => {
            const L = m.kind === "layer" && typeof findLayer === "function" ? findLayer(Number(m.layerId)) : null;
            const p = L ? L.givenPath || L.fullPath || L.fileName || L.name : m.name;
            const styleStr = m.style === "fill" ? `fill ${m.fillOpacity}%` : m.style === "both" ? `fill ${m.fillOpacity}% + outline ${m.lineWidth}px` : `outline ${m.lineWidth}px`;
            const colStr = m.colorMode === "custom" ? m.color : "LUT colours";
            rawFooter.push(`- Mask ${idx + 1} (${styleStr}, ${colStr}): ${p}`);
          });
        }
        const wrappedFooter = [];
        for (const ln of rawFooter) {
          for (const wl of pngWrapLine(mCtx, ln, contentW - 8)) wrappedFooter.push(wl);
        }
        const footerPadTop = wrappedFooter.length ? 10 : 0;
        const footerH = wrappedFooter.length ? footerPadTop + wrappedFooter.length * 14 + 6 : 0;

        const totalLogicalW = Math.round(outerPad * 2 + contentW);
        const totalLogicalH = Math.round(outerPad * 2 + titleBlockH + bodyH + (cbarH ? cbarH + 6 : 0) + (maskLegendH ? maskLegendH + 4 : 0) + footerH);

        const out = document.createElement("canvas");
        out.width = totalLogicalW * scale;
        out.height = totalLogicalH * scale;
        const ctx = out.getContext("2d");
        ctx.setTransform(scale, 0, 0, scale, 0, 0);

        // Overall figure background.
        ctx.fillStyle = pal.bg;
        ctx.fillRect(0, 0, totalLogicalW, totalLogicalH);

        // Top title & QC recipe subtitle.
        ctx.font = "700 13px Inter, system-ui, sans-serif";
        ctx.fillStyle = pal.text;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(titleText, outerPad, outerPad, contentW);
        ctx.font = "500 10.5px Inter, system-ui, sans-serif";
        ctx.fillStyle = pal.muted;
        ctx.fillText(subtitleText, outerPad, outerPad + 18, contentW);

        // Render each axis section and its tiles.
        let curY = outerPad + titleBlockH;
        const scratch = {};

        for (let si = 0; si < sections.length; si++) {
          const sec = sections[si];
          const [ua, va] = sliceAxes(sec.axis);
          if (cfg.showAxisHeaders) {
            ctx.fillStyle = pal.panel;
            ctx.fillRect(outerPad, curY, contentW, axisHdrH - 3);
            ctx.font = "700 10.5px Inter, system-ui, sans-serif";
            ctx.fillStyle = pal.text;
            ctx.textAlign = "left";
            ctx.textBaseline = "middle";
            ctx.fillText(`${QC_AXIS_NAMES[sec.axis]} (${sec.cuts.length} slices)`, outerPad + 6, curY + (axisHdrH - 3) / 2);
            curY += axisHdrH;
          }

          const dirLetters = viewDirectionLetters(sec.axis, refSpace);
          for (let ci = 0; ci < sec.cuts.length; ci++) {
            const sliceIdx = sec.cuts[ci];
            const col = ci % sec.cols;
            const row = Math.floor(ci / sec.cols);
            const tx = outerPad + col * (sec.tileW + tileGap);
            const ty = curY + row * (sec.tileH + tileGap);
            const tw = sec.tileW;
            const th = sec.tileH;

            const rendered = qcRenderSingleSlice(refSpace, sec.axis, sliceIdx, cfg, scratch);

            ctx.save();
            ctx.beginPath();
            ctx.rect(tx, ty, tw, th);
            ctx.clip();
            ctx.fillStyle = tileBg;
            ctx.fillRect(tx, ty, tw, th);

            // Fit slice cleanly inside `(tx, ty, tw, th)` preserving exact physical mm aspect ratio.
            const fit = Math.min(tw / (rendered.W * stepLens[ua]), th / (rendered.H * stepLens[va]));
            const scaleX = fit * stepLens[ua];
            const scaleY = fit * stepLens[va];
            const drawW = rendered.W * scaleX;
            const drawH = rendered.H * scaleY;
            const ox = tx + (tw - drawW) * 0.5;
            const oy = ty + (th - drawH) * 0.5;

            ctx.imageSmoothingEnabled = state.filterMode === "linear";
            ctx.drawImage(rendered.canvas, 0, 0, rendered.W, rendered.H, ox, oy, drawW, drawH);

            // Stroke crisp vector mask outlines at exact `lineWidth` logical px!
            for (const cSpec of rendered.contourSpecs) {
              ctx.lineWidth = cSpec.lineWidth;
              ctx.lineCap = "round";
              ctx.lineJoin = "round";
              for (const [hexCol, segArr] of cSpec.segs.entries()) {
                if (!segArr.length) continue;
                ctx.strokeStyle = hexCol;
                ctx.beginPath();
                for (let q = 0; q < segArr.length; q += 4) {
                  ctx.moveTo(ox + segArr[q] * scaleX, oy + segArr[q + 1] * scaleY);
                  ctx.lineTo(ox + segArr[q + 2] * scaleX, oy + segArr[q + 3] * scaleY);
                }
                ctx.stroke();
              }
            }

            // Orientation letters (drawn on the first tile of each axis row, or all tiles when room allows).
            if (cfg.showOrientLetters && tw >= 76 && th >= 68) {
              ctx.font = "700 10px Inter, system-ui, sans-serif";
              ctx.fillStyle = lightTile ? pal.orientLightBg : pal.orientDarkBg;
              ctx.strokeStyle = lightTile ? "rgba(255,255,255,0.92)" : "rgba(0,0,0,0.90)";
              ctx.lineWidth = 2.2;
              ctx.lineJoin = "round";
              const drawOri = (txt, lx, ly, al, bl) => {
                ctx.textAlign = al;
                ctx.textBaseline = bl;
                ctx.strokeText(txt, lx, ly);
                ctx.fillText(txt, lx, ly);
              };
              drawOri(dirLetters.left, tx + 3, ty + th / 2, "left", "middle");
              drawOri(dirLetters.right, tx + tw - 3, ty + th / 2, "right", "middle");
              drawOri(dirLetters.top, tx + tw / 2, ty + 3, "center", "top");
              drawOri(dirLetters.bottom, tx + tw / 2, ty + th - 3, "center", "bottom");
            }

            // Slice index + physical mm coordinate pill.
            if (cfg.showSliceLabels && tw >= 64) {
              const midIjk = [Math.floor(refSpace.dims[0] / 2), Math.floor(refSpace.dims[1] / 2), Math.floor(refSpace.dims[2] / 2)];
              midIjk[sec.axis] = sliceIdx;
              const worldPt = m4Apply(refSpace.P, midIjk);
              const pill = `${QC_AXIS_SHORT[sec.axis]}=${sliceIdx} (${worldPt[sec.axis].toFixed(1)}mm)`;
              ctx.font = "600 8.5px 'JetBrains Mono', monospace";
              const pw = ctx.measureText(pill).width + 6;
              const ph = 12;
              ctx.fillStyle = lightTile ? "rgba(255,255,255,0.82)" : "rgba(11,15,23,0.78)";
              ctx.fillRect(tx + 3, ty + th - ph - 3, pw, ph);
              ctx.fillStyle = lightTile ? "#0f172a" : "#e2e8f0";
              ctx.textAlign = "left";
              ctx.textBaseline = "middle";
              ctx.fillText(pill, tx + 6, ty + th - ph / 2 - 3);
            }

            ctx.restore();
          }

          curY += sec.rows * sec.tileH + (sec.rows - 1) * tileGap + axisGap;
        }

        // Optional per-volume colourbars below the montage.
        let footY = outerPad + titleBlockH + bodyH;
        if (cbarH > 0 && enabledVolLayers.length) {
          footY += 6;
          const eachW = contentW / enabledVolLayers.length;
          for (let i = 0; i < enabledVolLayers.length; i++) {
            pngDrawVolumeColorbar(ctx, enabledVolLayers[i].L, outerPad + i * eachW, footY, eachW, cbarH, pal);
          }
          footY += cbarH;
        }

        // Compact colour-swatch legend for overlaid masks/outlines.
        if (maskLegendH > 0 && enabledMasks.length) {
          footY += 4;
          let lx = outerPad + 4;
          const ly = footY + maskLegendH / 2;
          ctx.font = "600 10px Inter, system-ui, sans-serif";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          for (const m of enabledMasks) {
            const swatchCol = m.colorMode === "custom" ? m.color || "#22d3ee" : "#38bdf8";
            if (m.style === "outline") {
              ctx.strokeStyle = swatchCol;
              ctx.lineWidth = Math.max(1.5, Math.min(3.5, Number(m.lineWidth) || 2));
              ctx.strokeRect(lx, ly - 5, 10, 10);
            } else {
              ctx.fillStyle = swatchCol;
              ctx.fillRect(lx, ly - 5, 10, 10);
              if (m.style === "both") {
                ctx.strokeStyle = pal.text;
                ctx.lineWidth = 1;
                ctx.strokeRect(lx, ly - 5, 10, 10);
              }
            }
            lx += 14;
            const lbl = `${m.name} (${m.style === "fill" ? "fill" : `${m.style} ${m.lineWidth}px`}${m.colorMode === "lut" ? ", LUT" : ""})`;
            ctx.fillStyle = pal.text;
            ctx.fillText(lbl, lx, ly);
            lx += ctx.measureText(lbl).width + 14;
            if (lx > outerPad + contentW - 40) break;
          }
          footY += maskLegendH;
        }

        // Bottom full-paths footer.
        if (wrappedFooter.length) {
          const fy = footY + footerPadTop;
          ctx.strokeStyle = pal.border;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(outerPad, fy - 5);
          ctx.lineTo(totalLogicalW - outerPad, fy - 5);
          ctx.stroke();
          ctx.font = "500 10px 'JetBrains Mono', monospace";
          ctx.fillStyle = pal.text;
          ctx.textAlign = "left";
          ctx.textBaseline = "top";
          for (let i = 0; i < wrappedFooter.length; i++) {
            ctx.fillText(wrappedFooter[i], outerPad + 4, fy + i * 14);
          }
        }

        out.qcMeta = {
          totalSlices,
          axes: sections.map((s) => ({ axis: s.axis, name: QC_AXIS_NAMES[s.axis], cuts: s.cuts.slice() })),
          volumeMode: cfg.volumeMode,
          enabledVolumes: enabledVolLayers.length,
          enabledMasks: enabledMasks.length,
          scale,
          theme: cfg.theme,
        };
        return out;
      }

      // Encode `composeQcMontage(overrides)` into a PNG `Blob`.
      function qcMontageBlob(overrides = {}) {
        const canvas = composeQcMontage(overrides);
        return new Promise((resolve, reject) => {
          canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("the browser could not encode the QC montage PNG"))), "image/png");
        });
      }

      // Save `<scan>_qc_montage.png` safely via MARVIN's unified `safeSaveFile()`.
      async function saveQcMontageFile(overrides = {}) {
        if (typeof toggleViewStateMenu === "function") toggleViewStateMenu(false);
        if (!anchorLayer) return showToast("QC montage: open a scan first");
        try {
          const blob = await qcMontageBlob(overrides);
          const name = `${viewStateBaseName()}_qc_montage.png`;
          const res = await safeSaveFile(blob, name, {
            title: "Save QC montage (PNG)",
          });
          if (res && res.method === "test-stub") {
            showToast(`QC montage saved as ${name} (${fmtBytes(blob.size)})`);
          }
        } catch (err) {
          showToast(`QC montage: ${err.message}`);
        }
      }

      // Open `#pngExportModal` directly on the QC Montage tab, freshly seeded from the live workspace.
      function openQcMontageModal() {
        if (typeof openPngExportModal === "function") openPngExportModal("qc");
      }

      // =========================================================================
      // SECTION 2. QC Montage Modal Controls & Live Preview
      // =========================================================================

      // Populate all interactive QC Montage form controls from `qcState`.
      function renderQcMontageControls() {
        qcRefreshFromActiveLayers(false);
        const setChk = (id, val) => {
          const el = document.getElementById(id);
          if (el) el.checked = !!val;
        };
        const setVal = (id, val) => {
          const el = document.getElementById(id);
          if (el) el.value = String(val);
        };

        const seedBadge = document.getElementById("qcSeedBadge");
        if (seedBadge) {
          seedBadge.textContent =
            qcState.seededFrom === "register"
              ? "Defaulted from Register Merged column (active open files only)"
              : "Defaulted from Display overlay stack (active open files only)";
        }

        setChk("qcAx0", qcState.axes[0]);
        setChk("qcAx1", qcState.axes[1]);
        setChk("qcAx2", qcState.axes[2]);
        setVal("qcSampleMode", qcState.sampleMode);
        setVal("qcSlicesPerAxis", qcState.slicesPerAxis);
        setVal("qcSliceStep", qcState.sliceStep);
        setChk("qcTrimEmpty", qcState.trimEmpty);
        setVal("qcRangeStart", qcState.rangeStartPct);
        setVal("qcRangeEnd", qcState.rangeEndPct);
        setVal("qcCols", qcState.cols);
        setVal("qcTileSize", qcState.tileSize);
        setVal("qcScale", qcState.scale);
        setVal("qcTheme", qcState.theme);
        setChk("qcShowSliceLbl", qcState.showSliceLabels);
        setChk("qcShowOrient", qcState.showOrientLetters);
        setChk("qcShowAxisHdr", qcState.showAxisHeaders);
        setChk("qcShowCbar", qcState.showColorbar);
        setChk("qcShowPaths", qcState.showPathsFooter);
        setVal("qcTitle", qcState.title);
        setVal("qcVolMode", qcState.volumeMode);
        setVal("qcCheckerTile", qcState.checkerTile);
        setVal("qcTwoScheme", qcState.twoScheme);

        const countWrap = document.getElementById("qcCountWrap");
        const stepWrap = document.getElementById("qcStepWrap");
        if (countWrap) countWrap.classList.toggle("hidden", qcState.sampleMode !== "count");
        if (stepWrap) stepWrap.classList.toggle("hidden", qcState.sampleMode !== "step");
        const chkWrap = document.getElementById("qcCheckerWrap");
        const twoWrap = document.getElementById("qcTwoWrap");
        if (chkWrap) chkWrap.classList.toggle("hidden", qcState.volumeMode !== "checker");
        if (twoWrap) twoWrap.classList.toggle("hidden", qcState.volumeMode !== "two");

        // Reference grid picker (active open intensity volumes only).
        const refSel = document.getElementById("qcRefGrid");
        if (refSel) {
          const openVols = layers.filter((L) => L && L.kind === "volume" && L.data);
          refSel.innerHTML =
            `<option value="">Auto (${qcState.seededFrom === "register" ? "Merged target" : "Display view grid"})</option>` +
            openVols
              .map(
                (V) =>
                  `<option value="${V.id}"${Number(qcState.refLayerId) === V.id ? " selected" : ""}>#${layerSlot(V)} ${escapeHtml(V.fileName || V.name)} (${V.dims.join("×")})</option>`,
              )
              .join("");
        }

        // Active open volumes overlay list.
        const volBox = document.getElementById("qcVolumeList");
        if (volBox) {
          if (!qcState.volumes.length) {
            volBox.innerHTML = `<div class="text-fs10 text-slate-400">No active intensity volumes open.</div>`;
          } else {
            const isWeighted = qcState.volumeMode === "weighted";
            const hideSlider = qcState.volumeMode === "checker" || qcState.volumeMode === "two";
            volBox.innerHTML = qcState.volumes
              .map((vc, idx) => {
                const L = typeof findLayer === "function" ? findLayer(Number(vc.layerId)) : null;
                if (!L) return "";
                const pct = isWeighted ? vc.weight : vc.opacity;
                return `<div class="flex items-center gap-1.5 text-fs10 bg-slate-900/80 border border-slate-800 rounded px-1.5 py-1">
                  <input type="checkbox" data-qc-vol-en="${idx}" ${vc.enabled ? "checked" : ""} aria-label="Include ${escapeHtml(L.name)}" />
                  <span class="truncate flex-1 text-slate-200" title="${escapeHtml(L.fileName || L.name)}">#${layerSlot(L)} ${escapeHtml(L.fileName || L.name)}</span>
                  ${
                    hideSlider
                      ? ""
                      : `<input type="range" min="0" max="100" value="${pct}" data-qc-vol-pct="${idx}" class="w-16 accent-sky-400" aria-label="${isWeighted ? "Weight" : "Opacity"} of ${escapeHtml(L.name)}" />
                         <span class="font-mono-tech text-slate-300 w-7 text-right">${pct}%</span>`
                  }
                </div>`;
              })
              .join("");
          }
        }

        // Active open masks / label maps / editable segmentation list.
        const maskBox = document.getElementById("qcMaskList");
        if (maskBox) {
          if (!qcState.masks.length) {
            maskBox.innerHTML = `<div class="text-fs10 text-slate-400">No active mask or label map open. Open a mask/label file or create a segmentation to overlay outlines.</div>`;
          } else {
            maskBox.innerHTML = qcState.masks
              .map((mc, idx) => {
                const isCustom = mc.colorMode === "custom";
                const showFill = mc.style === "fill" || mc.style === "both";
                const showLine = mc.style === "outline" || mc.style === "both";
                return `<div class="space-y-1 bg-slate-900/80 border border-slate-800 rounded p-1.5 text-fs10">
                  <div class="flex items-center gap-1.5">
                    <input type="checkbox" data-qc-mask-en="${idx}" ${mc.enabled ? "checked" : ""} aria-label="Overlay ${escapeHtml(mc.name)}" />
                    <span class="truncate flex-1 font-medium text-slate-200" title="${escapeHtml(mc.name)}">${escapeHtml(mc.name)}</span>
                    <select data-qc-mask-style="${idx}" class="dpc-field py-0 text-fs10" aria-label="Mask draw style">
                      <option value="outline"${mc.style === "outline" ? " selected" : ""}>Outline</option>
                      <option value="both"${mc.style === "both" ? " selected" : ""}>Fill + Outline</option>
                      <option value="fill"${mc.style === "fill" ? " selected" : ""}>Fill</option>
                    </select>
                  </div>
                  <div class="flex flex-wrap items-center gap-1.5 pl-4">
                    <select data-qc-mask-colmode="${idx}" class="dpc-field py-0 text-fs10" aria-label="Mask colour source">
                      <option value="custom"${isCustom ? " selected" : ""}>Custom</option>
                      <option value="lut"${!isCustom ? " selected" : ""}>Label LUT</option>
                    </select>
                    ${isCustom ? `<input type="color" value="${escapeHtml(mc.color || "#22d3ee")}" data-qc-mask-color="${idx}" class="dpc-rc-col" aria-label="Custom outline colour" />` : ""}
                    ${
                      showLine
                        ? `<label class="inline-flex items-center gap-1 text-slate-400">Width
                            <input type="number" min="0.5" max="8" step="0.5" value="${mc.lineWidth}" data-qc-mask-lw="${idx}" class="dpc-field w-12 py-0 font-mono-tech text-fs10" aria-label="Outline linewidth px" />px</label>`
                        : ""
                    }
                    ${
                      showFill
                        ? `<label class="inline-flex items-center gap-1 text-slate-400">Fill
                            <input type="number" min="5" max="100" step="5" value="${mc.fillOpacity}" data-qc-mask-fill="${idx}" class="dpc-field w-12 py-0 font-mono-tech text-fs10" aria-label="Fill opacity percent" />%</label>`
                        : ""
                    }
                  </div>
                </div>`;
              })
              .join("");
          }
        }
      }

      // Render a fast 1x live preview of the QC Montage inside `#qcExportPreview` and display target dims.
      let qcPreviewTimer = 0;
      function scheduleQcPreview() {
        clearTimeout(qcPreviewTimer);
        qcPreviewTimer = setTimeout(renderQcMontagePreview, 60);
      }
      function renderQcMontagePreview() {
        const prevCanvas = document.getElementById("qcExportPreview");
        const dimEl = document.getElementById("qcExportDims");
        const sumEl = document.getElementById("qcSummaryText");
        if (!prevCanvas) return;
        try {
          const snap1x = composeQcMontage({ scale: 1 });
          const sc = Number(qcState.scale) || 2;
          const targetW = snap1x.width * sc;
          const targetH = snap1x.height * sc;
          if (dimEl) dimEl.textContent = `${targetW} × ${targetH} px (${sc}× · ${qcState.theme})`;
          if (sumEl && snap1x.qcMeta) {
            const m = snap1x.qcMeta;
            sumEl.textContent = `${m.totalSlices} slices · ${m.enabledVolumes} vol${m.enabledVolumes === 1 ? "" : "s"} · ${m.enabledMasks} mask${m.enabledMasks === 1 ? "" : "s"}`;
          }
          const maxW = 680;
          const maxH = 250;
          const ratio = Math.min(1, maxW / Math.max(1, snap1x.width), maxH / Math.max(1, snap1x.height));
          prevCanvas.width = Math.max(1, Math.round(snap1x.width * ratio));
          prevCanvas.height = Math.max(1, Math.round(snap1x.height * ratio));
          const pCtx = prevCanvas.getContext("2d");
          pCtx.clearRect(0, 0, prevCanvas.width, prevCanvas.height);
          pCtx.drawImage(snap1x, 0, 0, prevCanvas.width, prevCanvas.height);
        } catch (err) {
          if (dimEl) dimEl.textContent = "";
          if (sumEl) sumEl.textContent = `Preview unavailable: ${err.message}`;
        }
      }

      // Bind event listeners on `#pngPaneQc` once at start-up.
      function bindQcMontageModal() {
        const pane = document.getElementById("pngPaneQc");
        if (!pane || pane.dataset.bound) return;
        pane.dataset.bound = "1";

        const handleControl = (t, isInputOnly) => {
          if (!t) return;
          const id = t.id;
          if (id === "qcAx0") qcState.axes[0] = !!t.checked;
          else if (id === "qcAx1") qcState.axes[1] = !!t.checked;
          else if (id === "qcAx2") qcState.axes[2] = !!t.checked;
          else if (id === "qcSampleMode") {
            qcState.sampleMode = t.value === "step" ? "step" : "count";
            renderQcMontageControls();
          } else if (id === "qcSlicesPerAxis") qcState.slicesPerAxis = Math.max(1, Math.min(36, parseInt(t.value, 10) || 6));
          else if (id === "qcSliceStep") qcState.sliceStep = Math.max(1, Math.min(200, parseInt(t.value, 10) || 8));
          else if (id === "qcTrimEmpty") qcState.trimEmpty = !!t.checked;
          else if (id === "qcRangeStart") qcState.rangeStartPct = Math.max(0, Math.min(95, parseInt(t.value, 10) || 0));
          else if (id === "qcRangeEnd") qcState.rangeEndPct = Math.max(5, Math.min(100, parseInt(t.value, 10) || 100));
          else if (id === "qcRefGrid") qcState.refLayerId = t.value ? Number(t.value) : null;
          else if (id === "qcCols") qcState.cols = Math.max(0, parseInt(t.value, 10) || 0);
          else if (id === "qcTileSize") qcState.tileSize = Math.max(80, Math.min(360, parseInt(t.value, 10) || 180));
          else if (id === "qcScale") qcState.scale = [1, 2, 3, 4].includes(Number(t.value)) ? Number(t.value) : 2;
          else if (id === "qcTheme") qcState.theme = t.value === "light" ? "light" : "dark";
          else if (id === "qcShowSliceLbl") qcState.showSliceLabels = !!t.checked;
          else if (id === "qcShowOrient") qcState.showOrientLetters = !!t.checked;
          else if (id === "qcShowAxisHdr") qcState.showAxisHeaders = !!t.checked;
          else if (id === "qcShowCbar") qcState.showColorbar = !!t.checked;
          else if (id === "qcShowPaths") qcState.showPathsFooter = !!t.checked;
          else if (id === "qcTitle") qcState.title = t.value;
          else if (id === "qcVolMode") {
            qcState.volumeMode = t.value;
            renderQcMontageControls();
          } else if (id === "qcCheckerTile") qcState.checkerTile = Math.max(4, Math.min(128, parseInt(t.value, 10) || 20));
          else if (id === "qcTwoScheme") qcState.twoScheme = t.value;
          else if (t.dataset.qcVolEn !== undefined) {
            const v = qcState.volumes[Number(t.dataset.qcVolEn)];
            if (v) v.enabled = !!t.checked;
          } else if (t.dataset.qcVolPct !== undefined) {
            const v = qcState.volumes[Number(t.dataset.qcVolPct)];
            const pct = Math.max(0, Math.min(100, parseInt(t.value, 10) || 0));
            if (v) {
              if (qcState.volumeMode === "weighted") v.weight = pct;
              else v.opacity = pct;
              const lbl = t.nextElementSibling;
              if (lbl) lbl.textContent = `${pct}%`;
            }
          } else if (t.dataset.qcMaskEn !== undefined) {
            const m = qcState.masks[Number(t.dataset.qcMaskEn)];
            if (m) m.enabled = !!t.checked;
          } else if (t.dataset.qcMaskStyle !== undefined) {
            const m = qcState.masks[Number(t.dataset.qcMaskStyle)];
            if (m) {
              m.style = t.value;
              renderQcMontageControls();
            }
          } else if (t.dataset.qcMaskColmode !== undefined) {
            const m = qcState.masks[Number(t.dataset.qcMaskColmode)];
            if (m) {
              m.colorMode = t.value === "lut" ? "lut" : "custom";
              renderQcMontageControls();
            }
          } else if (t.dataset.qcMaskColor !== undefined) {
            const m = qcState.masks[Number(t.dataset.qcMaskColor)];
            if (m) m.color = t.value;
          } else if (t.dataset.qcMaskLw !== undefined) {
            const m = qcState.masks[Number(t.dataset.qcMaskLw)];
            if (m) m.lineWidth = Math.max(0.5, Math.min(8, parseFloat(t.value) || 2));
          } else if (t.dataset.qcMaskFill !== undefined) {
            const m = qcState.masks[Number(t.dataset.qcMaskFill)];
            if (m) m.fillOpacity = Math.max(5, Math.min(100, parseInt(t.value, 10) || 35));
          } else {
            return;
          }

          if (isInputOnly) scheduleQcPreview();
          else renderQcMontagePreview();
        };

        pane.addEventListener("change", (e) => handleControl(e.target, false));
        pane.addEventListener("input", (e) => {
          const t = e.target;
          if (!t) return;
          if (t.type === "range" || t.type === "color" || t.type === "text" || t.type === "number") {
            handleControl(t, true);
          }
        });
      }
