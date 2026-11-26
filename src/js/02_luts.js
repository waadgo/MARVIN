
      /*************************************************************************
       * 3B. COLOUR MAPS: MINC Display / minc-toolkit (bicpl), Matplotlib, Turbo (Google)
       *************************************************************************/
      // Piecewise-linear maps: [position, r, g, b] with r, g, b in 0..1.
      // Points copied from bicpl Volumes/colour_coding.c (minc-toolkit). A repeated position is a step.
      // MARVIN 1.0 (LP3b, plan 11.2): the Freeview maps are gone (Heat, GE color, NIH, PET removed; Jet now
      // Matplotlib's table, Turbo now from Google's own file; both are 256-entry tables in 01f_lut_tables.js).
      // bicpl maps (gray, hot, hot_neg, cold, cold_neg, green_metal, lime, red_metal, purple, spectral,
      // red, green, blue, contour): positions and RGB values copied unchanged from bicpl
      // Volumes/colour_coding.c (its alpha and colour-space columns dropped; compared Nov 15 2026),
      // Copyright 1993,1994,1995 David MacDonald, McConnell Brain Imaging Centre, Montreal Neurological
      // Institute, McGill University. SPDX-License-Identifier: LicenseRef-MNI-bicpl
      // (permission notice: src/licenses/bicpl.txt, also in the About tab). MARVIN 1.0, LP2.
      const LUT_POINTS = {
        gray: [[0, 0, 0, 0], [1, 1, 1, 1]],
        hot: [[0, 0, 0, 0], [0.25, 0.5, 0, 0], [0.5, 1, 0.5, 0], [0.75, 1, 1, 0.5], [1, 1, 1, 1]],
        hot_neg: [[0, 1, 1, 1], [0.25, 1, 1, 0.5], [0.5, 1, 0.5, 0], [0.75, 0.5, 0, 0], [1, 0, 0, 0]],
        cold: [[0, 0, 0, 0], [0.25, 0, 0, 0.5], [0.5, 0, 0.5, 1], [0.75, 0.5, 1, 1], [1, 1, 1, 1]],
        cold_neg: [[0, 1, 1, 1], [0.25, 0.5, 1, 1], [0.5, 0, 0.5, 1], [0.75, 0, 0, 0.5], [1, 0, 0, 0]],
        green_metal: [[0, 0, 0, 0], [0.25, 0, 0.5, 0], [0.5, 0, 1, 0.5], [0.75, 0.5, 1, 1], [1, 1, 1, 1]],
        lime: [[0, 0, 0, 0], [0.25, 0, 0.5, 0], [0.5, 0.5, 1, 0], [0.75, 1, 1, 0.5], [1, 1, 1, 1]],
        red_metal: [[0, 0, 0, 0], [0.25, 0.5, 0, 0], [0.5, 1, 0, 0.5], [0.75, 1, 0.5, 1], [1, 1, 1, 1]],
        purple: [[0, 0, 0, 0], [0.25, 0, 0, 0.5], [0.5, 0.5, 0, 1], [0.75, 1, 0.5, 1], [1, 1, 1, 1]],
        spectral: [
          [0, 0, 0, 0], [0.05, 0.4667, 0, 0.5333], [0.1, 0.5333, 0, 0.6], [0.15, 0, 0, 0.6667],
          [0.2, 0, 0, 0.8667], [0.25, 0, 0.4667, 0.8667], [0.3, 0, 0.6, 0.8667], [0.35, 0, 0.6667, 0.6667],
          [0.4, 0, 0.6667, 0.5333], [0.45, 0, 0.6, 0], [0.5, 0, 0.7333, 0], [0.55, 0, 0.8667, 0],
          [0.6, 0, 1, 0], [0.65, 0.7333, 1, 0], [0.7, 0.9333, 0.9333, 0], [0.75, 1, 0.8, 0],
          [0.8, 1, 0.6, 0], [0.85, 1, 0, 0], [0.9, 0.8667, 0, 0], [0.95, 0.8, 0, 0], [1, 0.8, 0.8, 0.8],
        ],
        red: [[0, 0, 0, 0], [1, 1, 0, 0]],
        green: [[0, 0, 0, 0], [1, 0, 1, 0]],
        blue: [[0, 0, 0, 0], [1, 0, 0, 1]],
        contour: [
          [0, 0, 0, 0.3], [0.166, 0, 0, 1], [0.166, 0, 0.3, 0.3], [0.333, 0, 1, 1],
          [0.333, 0, 0.3, 0], [0.5, 0, 1, 0], [0.5, 0.3, 0.3, 0], [0.666, 1, 1, 0],
          [0.666, 0.3, 0, 0], [0.833, 1, 0, 0], [0.833, 0.3, 0.3, 0.3], [1, 1, 1, 1],
        ],
      };
      // Map key → key of its 256-entry table in LUT_TABLES_HEX (01f_lut_tables.js)
      const LUT_HEX_KEYS = {
        jet: "mpl_jet",
        turbo: "google_turbo",
        viridis: "mpl_viridis",
        magma: "mpl_magma",
        inferno: "mpl_inferno",
        plasma: "mpl_plasma",
        cividis: "mpl_cividis",
      };
      const LUT_GROUPS = [
        {
          name: "MINC Display / minc-toolkit",
          items: [
            ["gray", "Gray scale", "D"],
            ["hot", "Hot metal", "F"],
            ["spectral", "Spectral", "S"],
            ["red", "Red", "E"],
            ["green", "Green", "R"],
            ["blue", "Blue", "T"],
            ["contour", "Contour"],
            ["hot_neg", "Hot metal (neg)"],
            ["cold", "Cold metal"],
            ["cold_neg", "Cold metal (neg)"],
            ["green_metal", "Green metal"],
            ["lime", "Lime"],
            ["red_metal", "Red metal"],
            ["purple", "Purple metal"],
          ],
        },
        {
          name: "Other",
          items: [
            ["jet", "Jet"],
            ["turbo", "Turbo"],
          ],
        },
        {
          name: "Matplotlib (perceptually uniform)",
          items: [
            ["viridis", "Viridis"],
            ["magma", "Magma"],
            ["inferno", "Inferno"],
            ["plasma", "Plasma"],
            ["cividis", "Cividis"],
          ],
        },
      ];
      const LUT_NAMES = {};
      LUT_GROUPS.forEach((g) => g.items.forEach(([id, name]) => (LUT_NAMES[id] = name)));
      // MARVIN 1.0 (LP3b, plan 11.2): keys of maps that 5.0d and earlier had, as they can still come back
      // from saved settings and settings files. Each old key → [key used now, note shown once, or ""].
      // Turbo is the same table under a new key, so it needs no note.
      const LUT_OLD_KEYS = {
        fs_jet: ["jet", "Jet now uses Matplotlib's jet table (slightly darker blue and red at the ends)"],
        fs_turbo: ["turbo", ""],
        fs_heat: ["hot", "the Heat colour map was removed: Hot metal is used instead"],
        fs_ge: ["gray", "the GE color colour map was removed: Gray scale is used instead"],
        fs_nih: ["gray", "the NIH colour map was removed: Gray scale is used instead"],
        fs_pet: ["gray", "the PET colour map was removed: Gray scale is used instead"],
      };
      // The key used now for a saved key: an old key becomes its replacement, any other key is returned
      // unchanged (unknown keys are still turned into "gray" by the callers that check LUT_NAMES).
      // Example: lutCurrentKey("fs_jet") → "jet"; lutCurrentKey("viridis") → "viridis".
      function lutCurrentKey(id) {
        return LUT_OLD_KEYS[id] ? LUT_OLD_KEYS[id][0] : id;
      }
      const lutRGBCache = new Map(),
        lut32Cache = new Map();

      function buildPiecewiseRGB(points) {
        const out = new Uint8Array(768);
        for (let n = 0; n < 256; n++) {
          const x = n / 255;
          let a = 0;
          // last segment whose start <= x (so a repeated position acts as a step)
          for (let p = 0; p < points.length - 1; p++) if (points[p][0] <= x) a = p;
          let b = Math.min(points.length - 1, a + 1);
          while (b < points.length - 1 && points[b][0] < x) {
            a = b;
            b++;
          }
          const pa = points[a],
            pb = points[b];
          const span = pb[0] - pa[0];
          const f = span > 0 ? Math.max(0, Math.min(1, (x - pa[0]) / span)) : 1;
          for (let c = 0; c < 3; c++)
            out[n * 3 + c] = Math.round(255 * (pa[c + 1] + (pb[c + 1] - pa[c + 1]) * f));
        }
        return out;
      }
      function lutRGB(id) {
        let t = lutRGBCache.get(id);
        if (t) return t;
        const hexKey = LUT_HEX_KEYS[id];
        if (hexKey && typeof LUT_TABLES_HEX !== "undefined" && LUT_TABLES_HEX[hexKey]) {
          const hex = LUT_TABLES_HEX[hexKey];
          t = new Uint8Array(768);
          for (let n = 0; n < 768; n++) t[n] = parseInt(hex.substr(n * 2, 2), 16);
        } else t = buildPiecewiseRGB(LUT_POINTS[id] || LUT_POINTS.gray);
        lutRGBCache.set(id, t);
        return t;
      }
      // Packed ImageData colours (little-endian ABGR) for 256 levels
      function getLUT32(id = state.lutName, invert = state.lutInvert) {
        const key = id + (invert ? ":inv" : "");
        let t = lut32Cache.get(key);
        if (t) return t;
        const rgb = lutRGB(id);
        t = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
          const s = (invert ? 255 - n : n) * 3;
          t[n] = ((255 << 24) | (rgb[s + 2] << 16) | (rgb[s + 1] << 8) | rgb[s]) >>> 0;
        }
        lut32Cache.set(key, t);
        return t;
      }
      // Kept for older callers: returns [r, g, b] for t in 0..1
      function evaluateLUT(normVal, lutName) {
        const t = Math.max(0, Math.min(1, Number(normVal) || 0));
        const rgb = lutRGB(LUT_NAMES[lutName] ? lutName : "gray");
        const n = Math.round(t * 255) * 3;
        return [rgb[n], rgb[n + 1], rgb[n + 2]];
      }
      function lutGradientCSS(id, invert = false) {
        const rgb = lutRGB(id),
          stops = [];
        for (let s = 0; s <= 16; s++) {
          const n = Math.round(((invert ? 16 - s : s) / 16) * 255) * 3;
          stops.push(`rgb(${rgb[n]},${rgb[n + 1]},${rgb[n + 2]}) ${(s / 16) * 100}%`);
        }
        return `linear-gradient(90deg, ${stops.join(", ")})`;
      }

      function populateLUTSelect() {
        const sel = document.getElementById("selectLUT");
        if (!sel) return;
        sel.textContent = "";
        for (const g of LUT_GROUPS) {
          const og = document.createElement("optgroup");
          og.label = g.name;
          for (const [id, name, key] of g.items) {
            const o = document.createElement("option");
            o.value = id;
            o.textContent = key ? `${name} [${key}]` : name;
            og.appendChild(o);
          }
          sel.appendChild(og);
        }
        sel.value = state.lutName;
      }
      function changeLUT(val, announce = false) {
        // MARVIN 1.0: a key of a removed map (from an older caller) becomes its replacement first
        val = lutCurrentKey(val);
        if (!LUT_NAMES[val]) val = "gray";
        state.lutName = val;
        const sel = document.getElementById("selectLUT");
        if (sel && sel.value !== val) sel.value = val;
        markViewsDirty(true);
        if (isModalOpen("paletteModal")) renderPaletteGrid();
        if (announce) showToast(`Colour coding: ${LUT_NAMES[val]}${state.lutInvert ? " (inverted)" : ""}`);
        History.saveProjectMetaSoon();
      }
      function toggleLUTInvert(force) {
        state.lutInvert = typeof force === "boolean" ? force : !state.lutInvert;
        const b = document.getElementById("btnLutInvert");
        if (b) b.classList.toggle("dp-on", state.lutInvert);
        const chk = document.getElementById("chkPaletteInvert");
        if (chk) chk.checked = state.lutInvert;
        markViewsDirty(true);
        if (isModalOpen("paletteModal")) renderPaletteGrid();
        History.saveProjectMetaSoon();
      }
      // MARVIN 1.2: pack a #rrggbb colour string into a little-endian ABGR Uint32 pixel (alpha 255).
      function packHexABGR(hex, fallback = 0xff000000) {
        const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || "").trim());
        if (!m) return fallback;
        const r = parseInt(m[1], 16),
          g = parseInt(m[2], 16),
          b = parseInt(m[3], 16);
        return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
      }

      // Window on the 2nd and 98th percentile of the voxels above background (or non-zero for signed maps)
      function autoRangeLUT() {
        if (histogramStale) computeVolumeHistogram();
        const src = dispLayer || anchorLayer;
        const rr = (src && src.realRange) || realRange.T1 || [0, 1000];
        const signed = rr[0] < 0 && rr[1] > 0;
        const bStart = signed ? 0 : 2;
        let total = 0;
        for (let b = bStart; b < 1000; b++) total += histogramFine[b];
        if (total < 10) {
          state.lutMin = 0;
          state.lutMax = 1000;
        } else {
          const lowTarget = total * 0.02,
            highTarget = total * 0.98;
          let cum = 0,
            lo = bStart,
            hi = 999;
          for (let b = bStart; b < 1000; b++) {
            cum += histogramFine[b];
            if (cum >= lowTarget) {
              lo = b;
              break;
            }
          }
          cum = 0;
          for (let b = bStart; b < 1000; b++) {
            cum += histogramFine[b];
            if (cum >= highTarget) {
              hi = b + 1;
              break;
            }
          }
          state.lutMin = Math.max(0, Math.min(lo, hi - 5));
          state.lutMax = Math.min(1000, Math.max(hi, state.lutMin + 5));
        }
        markViewsDirty(true);
        showToast(
          `Window set to 2–98 %: ${formatReal(displayToReal("SEL", state.lutMin))} – ${formatReal(displayToReal("SEL", state.lutMax))}`,
        );
      }

      function openPaletteModal() {
        renderPaletteGrid();
        openModal("paletteModal");
      }
      function renderPaletteGrid() {
        const grid = document.getElementById("paletteGrid");
        if (!grid) return;
        grid.textContent = "";
        for (const g of LUT_GROUPS) {
          const h = document.createElement("div");
          h.className = "dp-palette-group";
          h.textContent = g.name;
          grid.appendChild(h);
          const row = document.createElement("div");
          row.className = "dp-palette-row";
          for (const [id, name, key] of g.items) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "dp-palette-card" + (state.lutName === id ? " dp-active" : "");
            const sw = document.createElement("span");
            sw.className = "dp-palette-swatch";
            sw.style.background = lutGradientCSS(id, state.lutInvert);
            const t = document.createElement("span");
            t.textContent = key ? `${name} [${key}]` : name;
            b.append(sw, t);
            b.onclick = () => changeLUT(id, true);
            row.appendChild(b);
          }
          grid.appendChild(row);
        }
      }
