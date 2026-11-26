      /*************************************************************************
       * 3. COLOUR LOOKUP TABLES (LUTs) & VOXEL SAMPLING
       *************************************************************************/

      // Sample blended MRI intensity at integer or fractional coordinates

      /*************************************************************************
       * 4. 2D ORTHOGONAL SLICE COORDINATES
       *************************************************************************/

      // Maps (axis, u, v) on slice [0..DIM-1] to 3D voxel [i, j, k]
      // axis 0 = Sagittal (X fixed, u=Y, v=Z inverted)
      // axis 1 = Coronal  (Y fixed, u=X, v=Z inverted)
      // axis 2 = Axial    (Z fixed, u=X, v=Y inverted)
      function sliceUVToVoxel(axis, u, v, sliceIdx) {
        const [width, height] = sliceSize(axis);
        const uu = Math.max(0, Math.min(width - 1, u)),
          vv = Math.max(0, Math.min(height - 1, height - 1 - v));
        if (axis === 0) return [sliceIdx, uu, vv];
        if (axis === 1) return [uu, sliceIdx, vv];
        return [uu, vv, sliceIdx];
      }

      function voxelToSliceUV(axis, i, j, k) {
        const [, ny, nz] = viewDims();
        if (axis === 0) return [j, nz - 1 - k];
        if (axis === 1) return [i, nz - 1 - k];
        return [i, ny - 1 - j];
      }


      /*************************************************************************
       * 5. 4TH PANEL: INTENSITY PROFILE
       *   v5.0: the values of the file shown in Visualization along a line through the crosshair
       *   (left–right, back–front or down–up on the view grid), in the file's own units. The plot
       *   shows the value scale, the position in mm, the window (Mmin / Mmax), the value at the
       *   crosshair and the value under the pointer; a click moves the crosshair along the line.
       *   (v3.0 drew the demo's two contrasts on a fixed 0–1000 scale, without numbers.)
       *************************************************************************/
      const profileUI = { hover: null, bound: false, geom: null };
      const PROFILE_AXES = { X: 0, Y: 1, Z: 2 };
      const PROFILE_ENDS = [["L", "R"], ["P", "A"], ["I", "S"]]; // world − / + ends (RAS)

      function profileNiceStep(span, n) {
        const raw = span / Math.max(1, n);
        const p = Math.pow(10, Math.floor(Math.log10(raw)));
        for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= raw * 0.999) return m * p;
        return 10 * p;
      }
      function profileTicks(lo, hi, step) {
        const t = [];
        for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) t.push(Math.abs(v) < step * 1e-6 ? 0 : v);
        return t;
      }
      // tick text with just the decimals the step needs (500, 2.5, 0.05)
      function profileTickText(v, step) {
        let d = 0;
        while (d < 6 && Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) > 1e-6 * 10 ** d) d++;
        return v.toFixed(d);
      }
      // Value of layer L at voxel p of space sp (display units, null outside the file): in the main
      // space through L.M (as the readouts), in a Register space through that space's matrix of L
      function spaceValueAt(sp, L, p) {
        if (!sp || sp === mainSpace) return layerValueAt(L, p[0], p[1], p[2]);
        const g = sp.geom(L);
        if (!g) return null;
        // (v5.0d, WP5: warpMap = the thin-plate spline map of a warped layer in Merged, else null)
        return layerValueAt({ M: g.M, fast: g.fast, warpMap: g.warpMap || null, dims: L.dims, data: L.data, kind: L.kind, interp: L.interp, scale: L.scale }, p[0], p[1], p[2]);
      }
      // The samples of the line through the crosshair of space sp along its voxel axis `axis`:
      // value (file units, null outside the file) and world position (mm) along the world axis
      // closest to that line (wa: 0 left–right, 1 back–front, 2 down–up)
      function profileDataIn(sp, L, axis) {
        if (!L || !L.data || !sp) return null;
        const DIM = sp.dims[axis];
        const P = sp.P;
        let wa = 0;
        for (let r = 1; r < 3; r++) if (Math.abs(P[r][axis]) > Math.abs(P[wa][axis])) wa = r;
        const [lo, hi] = L.realRange || [0, 1000];
        const toReal = (v) => (L.kind === "labels" ? v : lo + (v * (hi - lo)) / 1000);
        const vals = new Array(DIM),
          disp = new Array(DIM),
          mm = new Array(DIM);
        const c = sp.cursor;
        // v5.0c (plan 6.6, label shadow): the label under each sample, read with segLabelAtView
        // (js/12_layers.js: label at a Display voxel, 0 = no label). Only in the main space,
        // because the segmentation lives on the Display grid; null when the shadow is off
        // (state.profileShadow, the "Label" button under the profile) or nothing is segmented.
        const labels = sp === mainSpace && labelVolume && state.profileShadow !== false ? new Array(DIM) : null;
        for (let s = 0; s < DIM; s++) {
          const p = c.slice();
          p[axis] = s;
          const v = spaceValueAt(sp, L, p);
          disp[s] = v === undefined ? null : v;
          vals[s] = disp[s] === null ? null : toReal(v);
          mm[s] = m4Apply(P, p)[wa];
          if (labels) labels[s] = segLabelAtView(p[0], p[1], p[2]);
        }
        return { L, axis, wa, DIM, vals, disp, mm, toReal, cursor: c[axis], labels };
      }
      function profileData() {
        const L = dispLayer || anchorLayer;
        if (!L || !L.data) return null;
        return profileDataIn(mainSpace, L, PROFILE_AXES[state.profileAxis] ?? 0);
      }

      function renderIntensityProfilePlot() {
        if (typeof regRenderProfiles === "function") regRenderProfiles();
        if (state.fourthMode !== "profile") return;
        const canvas = document.getElementById("canvasProfilePlot");
        if (!canvas) return;
        bindProfileCanvas(canvas);
        profileUI.geom = drawProfileCanvas(canvas, profileData(), { hover: profileUI.hover }, "Open a scan to see its profile");
      }
      // Draws profile P (profileDataIn) on a canvas; returns the plot geometry for the pointer
      // (null when nothing is drawn). opts.hover = sample under the pointer.
      function drawProfileCanvas(canvas, P, opts = {}, emptyText = "Open a scan to see its profile") {
        const W = canvas.clientWidth,
          H = canvas.clientHeight;
        if (!W || !H) return null;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
        const ctx = canvas.getContext("2d");
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = themeRGB("canvas-panel");
        ctx.fillRect(0, 0, W, H);
        const ts = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ts")) || 1;
        const fs = Math.round(10 * ts);
        const font = (w = 400) => `${w} ${fs}px 'JetBrains Mono', monospace`;
        const textC = themeRGB("canvas-text");
        ctx.font = font();
        ctx.textBaseline = "middle";

        const say = (t) => {
          ctx.fillStyle = textC;
          ctx.textAlign = "center";
          ctx.fillText(t, W / 2, H / 2);
          return null;
        };
        if (!P) return say(emptyText || "");
        const { L, axis, DIM, vals, mm } = P;
        const wa = P.wa ?? axis;
        const inside = vals.filter((v) => v !== null);
        if (!inside.length) return say(`The line through the crosshair misses ${fileTag(L)}`); // v5.0d (WP1c): with its number
        // value scale (file units), with a little room above and below
        let yMin = inside.reduce((a, b) => Math.min(a, b), Infinity),
          yMax = inside.reduce((a, b) => Math.max(a, b), -Infinity);
        if (yMax - yMin < 1e-9) {
          const d = Math.max(1, Math.abs(yMax) * 0.1);
          yMin -= d;
          yMax += d;
        }
        const padY = (yMax - yMin) * 0.06;
        yMin -= padY;
        yMax += padY;
        const top = fs * 2 + 8,
          bottom = H - fs - 12;
        const yStep = profileNiceStep(yMax - yMin, Math.max(2, Math.floor((bottom - top) / (fs * 3))));
        const yTicks = profileTicks(yMin, yMax, yStep);
        const yText = yTicks.map((v) => profileTickText(v, yStep));
        const left = 10 + yText.reduce((a, t) => Math.max(a, ctx.measureText(t).width), 0) + 6,
          right = W - 14;
        if (right - left < 40 || bottom - top < 30) return say("Make this view larger to see the profile");
        const X = (s) => left + (s / Math.max(1, DIM - 1)) * (right - left);
        const Y = (v) => bottom - ((v - yMin) / (yMax - yMin)) * (bottom - top);
        const geom = { left, right, top, bottom, DIM, axis };

        // grid and value labels
        ctx.lineWidth = 1;
        ctx.strokeStyle = themeRGB("canvas-grid", 0.16);
        ctx.fillStyle = textC;
        ctx.textAlign = "right";
        yTicks.forEach((v, n) => {
          const y = Math.round(Y(v)) + 0.5;
          ctx.beginPath();
          ctx.moveTo(left, y);
          ctx.lineTo(right, y);
          ctx.stroke();
          ctx.fillText(yText[n], left - 6, y);
        });
        // position in mm along the line, and the anatomical ends
        const mm0 = mm[0],
          mm1 = mm[DIM - 1];
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        if (Math.abs(mm1 - mm0) > 1e-6) {
          const lo = Math.min(mm0, mm1),
            hi = Math.max(mm0, mm1);
          const xStep = profileNiceStep(hi - lo, Math.max(2, Math.floor((right - left) / (fs * 6))));
          for (const v of profileTicks(lo, hi, xStep)) {
            const x = Math.round(X(((v - mm0) / (mm1 - mm0)) * (DIM - 1))) + 0.5;
            ctx.beginPath();
            ctx.moveTo(x, top);
            ctx.lineTo(x, bottom);
            ctx.stroke();
            ctx.fillText(`${v > 0 ? "+" : ""}${profileTickText(v, xStep)} mm`, x, bottom + 4);
          }
        }
        const ends = PROFILE_ENDS[wa],
          up = mm1 >= mm0;
        ctx.font = font(700);
        ctx.fillStyle = themeRGB("canvas-text");
        ctx.textBaseline = "bottom";
        ctx.textAlign = "left";
        ctx.fillText(up ? ends[0] : ends[1], left + 3, bottom - 3);
        ctx.textAlign = "right";
        ctx.fillText(up ? ends[1] : ends[0], right - 3, bottom - 3);
        ctx.font = font();

        // v5.0c (plan 6.6): label shadow. Sample s stands for the stretch X(s - 0.5) .. X(s + 0.5)
        // of the line; the runs of samples that lie inside the current label (state.paintLabelID,
        // the label that painting uses) are shaded in that label's colour, with a solid bar along
        // the top, so its edges on this line can be read against the curve. The canvas keeps the
        // runs as sample numbers ("12-20 31-33") in data-label-shade for the tests.
        const shadeRuns = profileLabelRuns(P.labels, state.paintLabelID);
        canvas.dataset.labelShade = P.labels ? shadeRuns.map(([a, b]) => `${a}-${b}`).join(" ") : "off";
        if (shadeRuns.length) {
          const [r, g, b] = labelDef(state.paintLabelID).rgb;
          for (const [a, e] of shadeRuns) {
            const x0 = Math.max(left, X(a - 0.5)),
              x1 = Math.min(right, X(e + 0.5));
            ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.28)`;
            ctx.fillRect(x0, top, x1 - x0, bottom - top);
            ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
            ctx.fillRect(x0, top, x1 - x0, 4);
          }
        }

        // window (Mmin / Mmax) of a volume shown in Visualization, and the threshold-lock band
        if (L.kind !== "labels") {
          const band = (a, b) => [Y(Math.min(Math.max(a, yMin), yMax)), Y(Math.min(Math.max(b, yMin), yMax))];
          if (state.thresholdLock && L === anchorLayer) {
            const [y1, y0] = band(P.toReal(state.thrMax), P.toReal(state.thrMin));
            ctx.fillStyle = "rgba(16, 185, 129, 0.14)";
            ctx.fillRect(left, y1, right - left, y0 - y1);
          }
          if (L === dispLayer || opts.window) {
            const dd = layerDisp(L);
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = themeRGB("canvas-text", 0.7);
            ctx.fillStyle = textC;
            ctx.textAlign = "right";
            ctx.textBaseline = "bottom";
            for (const [name, v] of [["Mmin", P.toReal(dd.lutMin)], ["Mmax", P.toReal(dd.lutMax)]]) {
              if (v < yMin || v > yMax) continue;
              const y = Math.round(Y(v)) + 0.5;
              ctx.beginPath();
              ctx.moveTo(left, y);
              ctx.lineTo(right, y);
              ctx.stroke();
              ctx.fillText(name, right - 2, y - 2);
            }
            ctx.setLineDash([]);
          }
        }

        // the profile (gaps where the line leaves the file)
        ctx.strokeStyle = themeRGB("canvas-line");
        ctx.lineWidth = 2;
        ctx.lineJoin = "round";
        ctx.beginPath();
        let pen = false;
        for (let s = 0; s < DIM; s++) {
          if (vals[s] === null) {
            pen = false;
            continue;
          }
          if (pen) ctx.lineTo(X(s), Y(vals[s]));
          else ctx.moveTo(X(s), Y(vals[s]));
          pen = true;
        }
        ctx.stroke();

        // crosshair and pointer markers with their values
        // the same text as the readout: file units, "≈" in 8-bit mode, "outside" off the file
        const valText = (s) => (P.disp[s] === null ? "outside" : L.kind === "labels" ? String(Math.round(P.disp[s])) : layerRealText(L, P.disp[s]));
        const mmText = (s) => `${mm[s] > 0 ? "+" : ""}${mm[s].toFixed(1)} mm`;
        const marker = (s, colour, dashed) => {
          const x = Math.round(X(s)) + 0.5;
          ctx.strokeStyle = colour;
          ctx.lineWidth = 1.5;
          ctx.setLineDash(dashed ? [3, 3] : []);
          ctx.beginPath();
          ctx.moveTo(x, top - 2);
          ctx.lineTo(x, bottom);
          ctx.stroke();
          ctx.setLineDash([]);
          if (vals[s] !== null) {
            ctx.fillStyle = colour;
            ctx.beginPath();
            ctx.arc(x, Y(vals[s]), 3.5, 0, Math.PI * 2);
            ctx.fill();
          }
        };
        const cur = P.cursor;
        marker(cur, "#f43f5e", false);
        const hov = opts.hover ?? null;
        if (hov !== null && hov >= 0 && hov < DIM && hov !== cur) marker(hov, themeRGB("canvas-text"), true);

        // header: file and line on the left; value at the crosshair (and under the pointer) on the right
        ctx.textBaseline = "middle";
        const yHead = fs * 0.5 + 6;
        ctx.textAlign = "left";
        ctx.fillStyle = textC;
        const lineName = ["left–right", "back–front", "down–up"][wa];
        // (v5.0d, WP1c: the file with its number by place, fileTag in 12_layers.js)
        ctx.fillText(opts.compact ? `${lineName} line` : `${fileTag(L)} · ${lineName} line through the crosshair`, left, yHead);
        ctx.textAlign = "right";
        ctx.font = font(700);
        ctx.fillStyle = "#f43f5e";
        const curText = `crosshair ${valText(cur)} at ${mmText(cur)}`;
        ctx.fillText(curText, right, yHead);
        canvas.dataset.crossValue = valText(cur);
        if (hov !== null && hov >= 0 && hov < DIM && hov !== cur) {
          ctx.fillStyle = themeRGB("canvas-text");
          ctx.fillText(`pointer ${valText(hov)} at ${mmText(hov)}`, right, yHead + fs + 4);
        }
        // second header line on the left: which label is shaded and how long it is on this line
        if (P.labels) {
          const d = labelDef(state.paintLabelID);
          const n = shadeRuns.reduce((t, [a, e]) => t + e - a + 1, 0);
          ctx.textAlign = "left";
          ctx.font = font();
          ctx.fillStyle = n ? d.color : themeRGB("canvas-text", 0.7);
          ctx.fillText(n ? `■ label ${d.id} ${d.name}: ${n} voxel${n === 1 ? "" : "s"} on this line` : `label ${d.id} ${d.name} is not on this line`, left, yHead + fs + 4);
        }
        ctx.font = font();
        return geom;
      }
      // Runs of consecutive samples whose label is `id`: [[first, last], ...] in sample numbers
      // (empty when labels is null). Example: labels [0, 2, 2, 0, 2], id 2 → [[1, 2], [4, 4]].
      function profileLabelRuns(labels, id) {
        const runs = [];
        if (!labels) return runs;
        let start = -1;
        for (let s = 0; s <= labels.length; s++) {
          const inside = s < labels.length && labels[s] === id;
          if (inside && start < 0) start = s;
          if (!inside && start >= 0) {
            runs.push([start, s - 1]);
            start = -1;
          }
        }
        return runs;
      }
      // The "Label" button under the profile: shade the current label on the line (default on)
      function toggleProfileShadow() {
        state.profileShadow = state.profileShadow === false;
        const b = document.getElementById("btnProfShadow");
        if (b) {
          // same on / off look as the Left–right / Back–front / Down–up buttons (setProfileAxis)
          b.className = state.profileShadow
            ? "ml-2 px-2 py-0.5 rounded bg-sky-500/25 text-sky-300 font-semibold"
            : "ml-2 px-2 py-0.5 rounded bg-slate-800 text-slate-300";
          b.setAttribute("aria-pressed", String(state.profileShadow));
        }
        renderIntensityProfilePlot();
      }
      function bindProfileCanvas(canvas) {
        if (profileUI.bound) return;
        profileUI.bound = true;
        const sAt = (e) => {
          const g = profileUI.geom;
          if (!g) return null;
          const r = canvas.getBoundingClientRect();
          const x = e.clientX - r.left;
          if (x < g.left - 6 || x > g.right + 6) return null;
          return Math.max(0, Math.min(g.DIM - 1, Math.round(((x - g.left) / (g.right - g.left)) * (g.DIM - 1))));
        };
        canvas.addEventListener("pointermove", (e) => {
          const s = sAt(e);
          if (s === profileUI.hover) return;
          profileUI.hover = s;
          renderIntensityProfilePlot();
        });
        canvas.addEventListener("pointerleave", () => {
          if (profileUI.hover === null) return;
          profileUI.hover = null;
          renderIntensityProfilePlot();
        });
        canvas.addEventListener("click", (e) => {
          const s = sAt(e),
            g = profileUI.geom;
          if (s === null || !g) return;
          const c = state.cursor.slice();
          c[g.axis] = s;
          setCursor(c);
        });
      }

      /*************************************************************************
       * 6. INTERACTIVE VERTICAL LUT COLOUR BAR & LIVE HISTOGRAM WIDGET
       *************************************************************************/


      /*************************************************************************
       * 7. SEGMENTATION, ANISOTROPIC 3D BRUSH, FLOOD FILL & MORPHOLOGY ENGINE
       *************************************************************************/





      // Paint with 3D Anisotropic Ellipsoidal Brush at [ci, cj, ck]

      // 2D & 3D Connected Flood Fill (`Fill Slice` / `Fill 3D`)

      // 2D Polygon Contour Fill (`Segmenting -> Poly Lasso`)

      // 3D Mathematical Morphology: `Dilate Labels` & `Erode Labels`

      // Slice-to-Slice Label Cloning (`Translate Labels`)

      /*************************************************************************
       * 8. POINTER / TOUCH / APPLE PENCIL HOVER & STROKE BINDINGS ON SLICES
       *************************************************************************/
