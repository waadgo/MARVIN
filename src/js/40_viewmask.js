      /*************************************************************************
       * 40. MARVIN 1.4: GLOBAL VIEW-ONLY FOREGROUND / BACKGROUND RENDER MASK
       *************************************************************************/
      // PURPOSE
      //   Applies a non-destructive, world-space foreground/background render mask
      //   across EVERY open 2D slice view (Display intensity volumes, Display label
      //   layers, painted segmentations, Register volume columns, Register label
      //   columns, Register Merged, and offscreen PNG export).
      //
      // DATA INTEGRITY GUARANTEE
      //   This module NEVER mutates any layer's voxel buffer (`L.data`), `volumeT1`,
      //   `labelVolume`, intensity readout (`layerValueAt` / `regValueAt`), or saved
      //   NIfTI/MINC files. Pixels outside the foreground mask are simply painted
      //   with the user-selected fixed background colour (default: pure white
      //   `#ffffff`) inside `v.img32` right before `putImageData` in `03_render.js`.
      //
      // USAGE & CONTROLS
      //   Lives inside the Colour section (`#viewMaskBlock`) right below `#cropBlock`:
      //     - Enable / Disable toggle (`#btnViewMaskToggle`)
      //     - Mask layer selector (`#selViewMaskLayer` — lists ALL open layers,
      //       including layers whose own visibility eye is OFF so the mask can stay
      //       hidden as an overlay while still masking all views)
      //     - Rule selector (`#selViewMaskMode`: `nonzero` vs `ids`) + ID input +
      //       Invert checkbox (`#chkViewMaskInvert`)
      //     - Background colour presets (White / Black / Gray) and custom colour
      //       picker (`#colViewMaskColor`)
      //
      // DEPENDENCIES
      //   Reads globals from `01_core.js`, `03_render.js`, `11_xfm_math.js`,
      //   `12_layers.js`, and `24_register.js`: `layers`, `mainSpace`, `SLICE_FILL`,
      //   `slicePlane`, `m4Identity`, `m4Mul`, `m4Inv`, `m4Apply`, `m4IsIdentity`,
      //   `hexToRgb`, `markViewsDirty`, `scheduleRender`, `escapeHtml`, `fileTag`.
      //   Documentation level: ULTRA (AGENTS.md §6).

      // Global mutable state object for the view-only foreground mask.
      // `on` is Boolean (false by default so MARVIN starts unmodified).
      // `layerId` is the numeric `L.id` of the chosen mask layer, or `null`.
      // `mode` is `"nonzero"` (voxel > 0 / non-zero label) or `"ids"` (explicit IDs).
      // `labelIds` is the raw text entered by the user when `mode === "ids"`.
      // `invert` flips foreground and background when true.
      // `color` is a 6-digit hex string (`"#ffffff"` by default).
      // `rgb` is `[R, G, B]` (0..255 integers) derived from `color`.
      // `pixel` is the little-endian ABGR Uint32 value written directly into `v.img32`.
      // DEBUG CHECK: after `viewMaskSetColor("#ffffff")`, `viewMaskUI.pixel === 0xffffffff`.
      const viewMaskUI = {
        on: false,
        layerId: null,
        mode: "nonzero",
        labelIds: "",
        invert: false,
        color: "#ffffff",
        rgb: [255, 255, 255],
        pixel: 0xffffffff,
      };

      // Convert a `#rrggbb` hex colour string into `{ hex, rgb, pixel }` where `pixel`
      // is an unsigned 32-bit integer in little-endian ABGR order (`0xAABBGGRR`),
      // matching `ImageData` / `Uint32Array` canvas memory layout on x86/ARM hosts.
      // INPUT: `hexText` (string, e.g. `"#ffffff"` or `"#000000"`).
      // OUTPUT: object `{ hex: string, rgb: [r, g, b], pixel: uint32 }`.
      function viewMaskParseColor(hexText) {
        // Normalize the input string and verify 6 hex digits; fall back to white.
        const raw = String(hexText || "").trim();
        const valid = /^#[0-9a-fA-F]{6}$/.test(raw) ? raw.toLowerCase() : "#ffffff";
        // `hexToRgb` (defined in `01_core.js`) splits `#rrggbb` into `[r, g, b]` integers 0..255.
        const rgb = hexToRgb(valid);
        // Pack opaque alpha (255) in bits 24..31, blue in 16..23, green in 8..15, red in 0..7.
        // `>>> 0` converts the signed JS bitwise result into an unsigned 32-bit integer.
        const pixel = ((255 << 24) | (rgb[2] << 16) | (rgb[1] << 8) | rgb[0]) >>> 0;
        return { hex: valid, rgb, pixel };
      }

      // Parse a comma- or whitespace-separated list of integer label IDs into a `Set<number>`.
      // INPUT: `text` (string, e.g. `"1, 2, 17"`).
      // OUTPUT: `Set` containing only finite integers (e.g. `Set { 1, 2, 17 }`).
      function viewMaskParseIds(text) {
        // Create an empty Set for O(1) per-pixel membership lookup during slice rendering.
        const idSet = new Set();
        // Split on commas, semicolons, or whitespace so both `"1,2"` and `"1 2"` work.
        const tokens = String(text || "").split(/[\s,;]+/);
        // Iterate through every token and keep valid integer numbers.
        for (let i = 0; i < tokens.length; i++) {
          const tok = tokens[i].trim();
          if (!tok) continue;
          const num = Number(tok);
          if (Number.isInteger(num)) idSet.add(num);
        }
        return idSet;
      }

      // Return the live `layer` object currently selected as the global view mask, or `null`
      // when no matching layer with voxel data is open in `layers`.
      // REASON: layers can be closed at any time, so we always resolve by `layerId` live.
      function viewMaskLayer() {
        // Guard against boot/empty workspace when `layers` is empty or no ID is chosen.
        if (!Array.isArray(layers) || viewMaskUI.layerId === null || viewMaskUI.layerId === undefined) {
          return null;
        }
        // Find the layer whose numeric `.id` matches `viewMaskUI.layerId` and still holds data.
        const found = layers.find((L) => L && L.id === viewMaskUI.layerId && L.data);
        return found || null;
      }

      // Return `true` when the global view-only foreground mask is actively enabled AND
      // points to a live layer containing voxel data.
      // DEBUG CHECK: returns `false` on start-up or if the mask layer was removed.
      function viewMaskIsOn() {
        return !!(viewMaskUI.on && viewMaskLayer());
      }

      // Return the CSS fill colour string for the slice viewport surround (outside the image box).
      // When the view mask is active, the viewport surround matches the fixed mask background
      // colour seamlessly so the entire brain sits cleanly on a uniform canvas (e.g. pure white).
      // Otherwise returns MARVIN's normal `SLICE_FILL` setting.
      function viewMaskFillStyle() {
        return viewMaskIsOn() ? viewMaskUI.color : SLICE_FILL;
      }

      // Compute whether the active slice background is visually light (ITU-R BT.709 relative
      // luminance > 0.55). Used by `drawOrientationLetters` in `03_render.js` and offscreen PNG
      // export so orientation labels (`L/R/A/P/S/I`) automatically switch to crisp dark ink on
      // white or light-grey backgrounds instead of low-contrast yellow text.
      function viewMaskIsLightBg() {
        if (viewMaskIsOn()) {
          const r = viewMaskUI.rgb[0];
          const g = viewMaskUI.rgb[1];
          const b = viewMaskUI.rgb[2];
          // Weighted luminance formula normalized to [0, 1].
          const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
          return lum > 0.55;
        }
        // Also respect Settings -> Slice background = "white" when mask is off.
        if (typeof dpSettings === "object" && dpSettings && dpSettings.sliceBg === "white") {
          return true;
        }
        return false;
      }

      // Evaluate whether a single raw stored voxel value from mask layer `ML` counts as
      // foreground before applying `viewMaskUI.invert`.
      // INPUT:
      //   `ML`      - mask layer object (`kind: "labels" | "volume"`, `scale`, `realRange`, `nanMask`)
      //   `idx`     - flat 1D voxel index into `ML.data`
      //   `idSet`   - `Set<number>` when `mode === "ids"`, else `null`
      // OUTPUT: Boolean (`true` = foreground voxel, `false` = background voxel).
      function viewMaskSampleForeground(ML, idx, idSet) {
        // Check NaN bitmask first (MARVIN 1.2 stores IEEE NaN positions in a compact 1-bit/voxel mask).
        if (ML.nanMask && (ML.nanMask[idx >> 3] & (1 << (idx & 7)))) {
          return false;
        }
        // Read the stored numeric value at flat index `idx`.
        const raw = ML.data[idx];
        // NaN values are never foreground.
        if (raw !== raw) return false;
        // Branch 1: label layer stores exact integer label IDs directly in `ML.data`.
        if (ML.kind === "labels") {
          const intVal = Math.round(raw);
          if (idSet) return idSet.has(intVal);
          return intVal !== 0;
        }
        // Branch 2: intensity volume stores display units `0..1000` (scaled by `ML.scale`);
        // convert back to real file units via `ML.realRange` so a binary 0/1 mask or statistical
        // map works accurately even if the file contains negative values.
        const dispVal = raw * (ML.scale || 1);
        const range = Array.isArray(ML.realRange) && ML.realRange.length === 2 ? ML.realRange : [0, 1000];
        const realVal = range[0] + (dispVal * (range[1] - range[0])) / 1000;
        if (idSet) return idSet.has(Math.round(realVal));
        // Default foreground rule for continuous intensity masks: strictly positive real value.
        return realVal > 0;
      }

      // Apply the active global view-only foreground mask directly onto a rendered 2D slice
      // pixel buffer `out` (`Uint32Array` of length `W * H`, top-to-bottom row order) right
      // before `v.baseCtx.putImageData(v.img, 0, 0)` in `03_render.js`.
      //
      // COORDINATE TRANSFORM
      //   Every pixel `(u, r)` on slice `s` of axis `axis` in view space `sp` corresponds to
      //   view voxel `p = p0 + u*eu + r*er` (from `slicePlane(axis, s, H)` in `12_layers.js`),
      //   which lies at world position `w = sp.P * p` (mm, RAS).
      //   The mask layer's voxel coordinate at world position `w` is:
      //       q = inv(ML.T * ML.A) * w = M * p,   where M = inv(ML.T * ML.A) * sp.P.
      //   Sampling uses strict nearest-neighbor lookup so discrete mask boundaries stay razor
      //   sharp without halo artifacts.
      //
      // INPUT:
      //   `v`    - view object (contains `v.axis` and `v.space`)
      //   `out`  - `Uint32Array` pixel buffer of size `W * H` (mutated in place for display only)
      //   `W, H` - slice width and height in pixels
      //   `axis` - slice axis (0 = Sagittal, 1 = Coronal, 2 = Axial)
      //   `s`    - integer slice index along `axis`
      //   `sp`   - view space (`mainSpace` in Display, or a Register column / Merged space)
      // OUTPUT: none (replaces background pixels in `out` with `viewMaskUI.pixel`).
      function viewMaskApplyToSlice(v, out, W, H, axis, s, sp) {
        // Fast exit when masking is disabled or no valid mask layer exists.
        if (!viewMaskUI.on) return;
        const ML = viewMaskLayer();
        if (!ML || !ML.data || !sp || !sp.P) return;

        // Gather mask geometry and rule settings once per slice.
        const [nx, ny, nz] = ML.dims;
        const nxy = nx * ny;
        const bgPixel = viewMaskUI.pixel;
        const invert = !!viewMaskUI.invert;
        const idSet = viewMaskUI.mode === "ids" ? viewMaskParseIds(viewMaskUI.labelIds) : null;

        // Compute the 4x4 matrix `M` mapping view-space voxels directly to mask-layer voxels:
        //   M = inv(ML.T * ML.A) * sp.P
        let M;
        try {
          const maskWorld = m4Mul(ML.T || m4Identity(), ML.A);
          M = m4Mul(m4Inv(maskWorld), sp.P);
        } catch (err) {
          // Singular transform matrix: cannot evaluate mask safely, leave slice untouched.
          return;
        }

        // Fast path: when view grid dimensions match mask dimensions and `M` is the identity
        // matrix, step directly through `ML.data` without floating-point matrix increments.
        const sameGrid = sp.dims && sp.dims[0] === nx && sp.dims[1] === ny && sp.dims[2] === nz && m4IsIdentity(M, 1e-6);
        if (sameGrid) {
          let off, su, sv;
          if (axis === 0) {
            off = s;
            su = nx;
            sv = nxy;
          } else if (axis === 1) {
            off = s * nx;
            su = 1;
            sv = nxy;
          } else {
            off = s * nxy;
            su = 1;
            sv = nx;
          }
          for (let r = 0; r < H; r++) {
            let idx = off + (H - 1 - r) * sv;
            let p = r * W;
            for (let u = 0; u < W; u++, idx += su, p++) {
              const fg = viewMaskSampleForeground(ML, idx, idSet);
              const keep = invert ? !fg : fg;
              if (!keep) out[p] = bgPixel;
            }
          }
          return;
        }

        // General world-space path: step along each row `(u, r)` via 3 scalar additions per pixel.
        // `slicePlane(axis, s, H)` returns `[p0, eu, er]` in view voxel coordinates.
        const [p0, eu, er] = slicePlane(axis, s, H);
        // Helper to apply the linear 3x3 top-left part of `M` to a direction vector `e`.
        const lin = (e) => [
          M[0][0] * e[0] + M[0][1] * e[1] + M[0][2] * e[2],
          M[1][0] * e[0] + M[1][1] * e[1] + M[1][2] * e[2],
          M[2][0] * e[0] + M[2][1] * e[1] + M[2][2] * e[2],
        ];
        const q0 = m4Apply(M, p0);
        const du = lin(eu);
        const dr = lin(er);
        const xm = nx - 0.5;
        const ym = ny - 0.5;
        const zm = nz - 0.5;

        // Loop over every slice row `r` (top-to-bottom) and column `u` (left-to-right).
        for (let r = 0; r < H; r++) {
          let x = q0[0] + r * dr[0];
          let y = q0[1] + r * dr[1];
          let z = q0[2] + r * dr[2];
          let p = r * W;
          for (let u = 0; u < W; u++, p++, x += du[0], y += du[1], z += du[2]) {
            // Voxels outside the mask volume's bounding box count as non-foreground (0).
            let fg = false;
            if (x >= -0.5 && y >= -0.5 && z >= -0.5 && x < xm && y < ym && z < zm) {
              const ix = (x + 0.5) | 0;
              const iy = (y + 0.5) | 0;
              const iz = (z + 0.5) | 0;
              fg = viewMaskSampleForeground(ML, ix + iy * nx + iz * nxy, idSet);
            }
            const keep = invert ? !fg : fg;
            if (!keep) out[p] = bgPixel;
          }
        }
      }

      // Mark every Display and Register view dirty and trigger a fresh render pass whenever
      // any view-mask parameter changes.
      function viewMaskRefreshViews() {
        if (typeof markViewsDirty === "function") markViewsDirty(true);
        if (typeof regActive === "function" && regActive() && typeof regSpaces === "function") {
          for (const sp of regSpaces()) {
            if (typeof regMarkSpace === "function") regMarkSpace(sp, true);
          }
        }
        if (typeof scheduleRender === "function") scheduleRender();
        renderViewMaskControls();
      }

      // Pick a sensible default mask layer if none is chosen yet: prefer the top-most label
      // layer (most masks open as labels), falling back to the top-most open layer.
      function viewMaskPickDefaultLayer() {
        if (!Array.isArray(layers) || !layers.length) return null;
        for (let i = layers.length - 1; i >= 0; i--) {
          if (layers[i] && layers[i].kind === "labels" && layers[i].data) return layers[i];
        }
        for (let i = layers.length - 1; i >= 0; i--) {
          if (layers[i] && layers[i].data) return layers[i];
        }
        return null;
      }

      // Enable or disable the global view-only foreground mask.
      // INPUT: `on` (optional boolean; toggles current state if omitted).
      function viewMaskToggle(on) {
        const want = typeof on === "boolean" ? on : !viewMaskUI.on;
        if (want && !viewMaskLayer()) {
          const def = viewMaskPickDefaultLayer();
          if (!def) {
            viewMaskUI.on = false;
            if (typeof showToast === "function") showToast("Foreground mask: open a mask or label volume first");
            renderViewMaskControls();
            return false;
          }
          viewMaskUI.layerId = def.id;
        }
        viewMaskUI.on = want;
        viewMaskRefreshViews();
        return viewMaskUI.on;
      }

      // Set the mask source layer by layer ID (number or string) or layer object.
      function viewMaskSetLayer(layerOrId) {
        const id = layerOrId && typeof layerOrId === "object" ? layerOrId.id : Number(layerOrId);
        viewMaskUI.layerId = Number.isFinite(id) && id > 0 ? id : null;
        if (!viewMaskLayer()) viewMaskUI.on = false;
        viewMaskRefreshViews();
      }

      // Set the fixed background fill colour (`#rrggbb`) for masked-out pixels & viewport surround.
      function viewMaskSetColor(hexText) {
        const parsed = viewMaskParseColor(hexText);
        viewMaskUI.color = parsed.hex;
        viewMaskUI.rgb = parsed.rgb;
        viewMaskUI.pixel = parsed.pixel;
        viewMaskRefreshViews();
      }

      // Set the foreground selection mode (`"nonzero"` or `"ids"`), optional ID list, and invert flag.
      function viewMaskSetRule({ mode, labelIds, invert } = {}) {
        if (mode === "nonzero" || mode === "ids") viewMaskUI.mode = mode;
        if (typeof labelIds === "string") viewMaskUI.labelIds = labelIds;
        if (typeof invert === "boolean") viewMaskUI.invert = invert;
        viewMaskRefreshViews();
      }

      // Synchronize `#viewMaskBlock` controls in `#sec_vis` with current `viewMaskUI` state
      // and the currently open `layers` list. Safe to call after any layer open/close/reorder.
      function renderViewMaskControls() {
        const block = document.getElementById("viewMaskBlock");
        if (!block) return;
        // If the previously selected layer was removed, turn masking off cleanly.
        if (viewMaskUI.layerId !== null && !viewMaskLayer()) {
          viewMaskUI.layerId = null;
          viewMaskUI.on = false;
        }
        const active = viewMaskIsOn();
        const btn = document.getElementById("btnViewMaskToggle");
        if (btn) {
          btn.textContent = active ? "Mask: ON" : "Mask: OFF";
          btn.setAttribute("aria-pressed", String(active));
          btn.classList.toggle("dp-crop-on", active);
        }
        const sel = document.getElementById("selViewMaskLayer");
        if (sel) {
          const openList = Array.isArray(layers) ? layers.filter((L) => L && L.data) : [];
          let opts = `<option value="">Choose mask / label layer…</option>`;
          for (let i = openList.length - 1; i >= 0; i--) {
            const L = openList[i];
            const visNote = L.visible ? "" : " (hidden)";
            const kindTag = L.kind === "labels" ? " [LBL]" : "";
            const selected = L.id === viewMaskUI.layerId ? " selected" : "";
            opts += `<option value="${L.id}"${selected}>${escapeHtml(fileTag(L))}${kindTag}${visNote}</option>`;
          }
          if (sel.dataset.html !== opts) {
            sel.dataset.html = opts;
            sel.innerHTML = opts;
          }
          sel.value = viewMaskUI.layerId ? String(viewMaskUI.layerId) : "";
        }
        const modeSel = document.getElementById("selViewMaskMode");
        if (modeSel && modeSel.value !== viewMaskUI.mode) modeSel.value = viewMaskUI.mode;
        const idsWrap = document.getElementById("viewMaskIdsWrap");
        if (idsWrap) idsWrap.classList.toggle("hidden", viewMaskUI.mode !== "ids");
        const idsInp = document.getElementById("inpViewMaskIds");
        if (idsInp && document.activeElement !== idsInp && idsInp.value !== viewMaskUI.labelIds) {
          idsInp.value = viewMaskUI.labelIds;
        }
        const invChk = document.getElementById("chkViewMaskInvert");
        if (invChk) invChk.checked = !!viewMaskUI.invert;
        const colInp = document.getElementById("colViewMaskColor");
        if (colInp && document.activeElement !== colInp) colInp.value = viewMaskUI.color;
        for (const sw of block.querySelectorAll("[data-vm-preset]")) {
          const isMatch = sw.dataset.vmPreset.toLowerCase() === viewMaskUI.color.toLowerCase();
          sw.classList.toggle("dp-on", isMatch);
        }
      }

      // Bind delegated event listeners for `#viewMaskBlock` once on start-up.
      function bindViewMaskControls() {
        const block = document.getElementById("viewMaskBlock");
        if (!block || block.dataset.bound) return;
        block.dataset.bound = "1";
        block.addEventListener("click", (e) => {
          const preset = e.target.closest("[data-vm-preset]");
          if (preset) {
            viewMaskSetColor(preset.dataset.vmPreset);
            return;
          }
        });
        block.addEventListener("change", (e) => {
          const t = e.target;
          if (!t) return;
          if (t.id === "selViewMaskLayer") {
            const val = t.value ? Number(t.value) : null;
            viewMaskUI.layerId = val;
            if (val && !viewMaskUI.on) viewMaskUI.on = true;
            if (!val) viewMaskUI.on = false;
            viewMaskRefreshViews();
          } else if (t.id === "selViewMaskMode") {
            viewMaskSetRule({ mode: t.value });
          } else if (t.id === "chkViewMaskInvert") {
            viewMaskSetRule({ invert: !!t.checked });
          } else if (t.id === "colViewMaskColor") {
            viewMaskSetColor(t.value);
          }
        });
        block.addEventListener("input", (e) => {
          const t = e.target;
          if (!t) return;
          if (t.id === "inpViewMaskIds") {
            viewMaskSetRule({ labelIds: t.value });
          } else if (t.id === "colViewMaskColor") {
            viewMaskSetColor(t.value);
          }
        });
        renderViewMaskControls();
      }
