// v5.0 stage B tests
//   #v50grid  5.2 reference-grid rule: a 1 mm and a 0.3 mm file give the same sharp picture in both
//             opening orders (pixel test); the 0.3 mm file sits on whole view pixels; the values
//             under the crosshair are written out (GRIDVAL lines) for check_v50.py, which compares
//             them with nibabel; the readout and the profile at the crosshair agree with them;
//             Crop: view-only box, off = pixel-equal views and byte-equal data, Undo, follows the grid
//   #v50reg   5.3 Register columns: three volumes with different voxel sizes and orientations,
//             each column on its own voxels (REGPIX lines for check_v50.py: pixels against nibabel),
//             linked crosshairs within half a voxel (also through transforms), linked zoom, colour
//             bar per column changes only that column, Merged modes, more than 6 columns scroll
//             with the target in place, row order, profile row = readout, one volume, Merged drags
//   #v50lm    5.4 landmarks: tool K, table, fits with leave-one-out errors, Apply, .tag files
(function () {
  const T = window.V4TESTS;
  const H = () => window.__T;
  const out = (s) => H().out(s);
  const expect = (c, w) => H().expect(c, w);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const settle = async () => {
    await frame();
    await sleep(250);
    await frame();
  };
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  async function td(name) {
    const r = await fetch(`/td/${encodeURIComponent(name)}`);
    if (!r.ok) throw new Error(`fetch ${name}: ${r.status}`);
    return new File([await r.blob()], name);
  }
  function stubDialogs() {
    window.downloadBlob = (blob, name) => (T.lastDownload = { blob, name });
    window.confirm = () => true;
    window.prompt = () => "";
  }
  async function openVols(names, replace = true) {
    const items = [];
    for (const n of names) items.push({ file: await td(n), role: "volume", mode: "full" });
    await openFiles(items, { replace });
    await settle();
    return names.map((n) => layers.find((L) => L.fileName === n || L.name === n || L.name.startsWith(n.replace(/\.nii(\.gz)?$/, ""))));
  }
  const g6 = (x) => (+x).toPrecision(9);
  const realOf = (L, v) => (v === null || v === undefined ? null : L.realRange[0] + (v * (L.realRange[1] - L.realRange[0])) / 1000);
  // a copy of the slice images of the three Display views
  async function displayPictures() {
    markViewsDirty();
    await settle();
    return views.map((v) => ({ W: v.base.width, H: v.base.height, px: v.img32.slice() }));
  }
  const samePics = (a, b) => a.every((p, n) => p.W === b[n].W && p.H === b[n].H && p.px.every((x, q) => x === b[n].px[q]));
  function hashPx(px) {
    let h = 2166136261 >>> 0;
    for (let n = 0; n < px.length; n++) h = Math.imul(h ^ px[n], 16777619) >>> 0;
    return h.toString(16);
  }
  const isIntShift = (M) => [0, 1, 2].every((r) => [0, 1, 2].every((c) => Math.abs(M[r][c] - (r === c ? 1 : 0)) < 1e-9) && Math.abs(M[r][3] - Math.round(M[r][3])) < 1e-6);
  function setWorldCursor(w) {
    const c = m4Apply(m4Inv(anchorToWorld()), w).map(Math.round);
    setCursor(c);
    return c;
  }
  function grayLutLine() {
    const lut = getLUT32("gray", false);
    out(`GRAYLUT ${[...lut].map((c) => c & 255).join(",")}`);
  }

  // ======================================================================================
  T.v50grid = async () => {
    stubDialogs();
    dpSettings.viewGrid = "auto";
    grayLutLine();
    // ---- order 1: 1 mm first, then 0.3 mm (on top)
    let [g1, g3] = await openVols(["g1mm.nii.gz", "g03mm.nii.gz"]);
    expect(g1 && g3 && anchorLayer === g1, `opened g1mm (view-grid file #1) and g03mm`);
    const P1 = anchorToWorld(),
      D1 = viewDims();
    const st1 = axisLengths(P1);
    expect(viewGrid.auto && st1.every((s) => Math.abs(s - 0.3) < 1e-6), `automatic Display grid: steps ${st1.map((s) => s.toFixed(3)).join(" × ")} mm (the 0.3 mm file's), ${D1.join(" × ")} view voxels`);
    const lo = m4Apply(P1, [-0.5, -0.5, -0.5]),
      hi = m4Apply(P1, D1.map((n) => n - 0.5));
    // every view-voxel centre inside the files' area, and the area within half a step of the edge pixels
    expect(lo.every((x, a) => x <= [-48, -56, -48][a] + 0.15 + 1e-6) && hi.every((x, a) => x >= [48, 56, 48][a] - 0.15 - 1e-6), `the grid covers both files (pixel edges ${lo.map((x) => x.toFixed(2))} … ${hi.map((x) => x.toFixed(2))} mm; 1 mm file −48…48, −56…56, −48…48; pixel centres stay inside)`);
    expect(isIntShift(g3.M), `the 0.3 mm file sits on whole view voxels (its matrix is a pure shift: ${g3.M.slice(0, 3).map((r) => r[3].toFixed(6)).join(", ")})`);
    expect(!g1.fast && g1.interp === "linear", `the 1 mm file is drawn resampled onto the finer grid (linear)`);
    const wC = [4.15, 2.15, 1.15]; // the 0.3 mm file's centre
    // the same colour settings for each file in both orders (the defaults depend on the opening order:
    // files opened later show values below Mmin transparent)
    const DISP = { g1: { lutName: "gray", lutInvert: false, lutMin: 0, lutMax: 800, under: false, over: false }, g3: { lutName: "gray", lutInvert: false, lutMin: 100, lutMax: 900, under: true, over: false } };
    const setDisp = (L, d) => {
      if (L === dispLayer) {
        Object.assign(state, { lutName: d.lutName, lutInvert: d.lutInvert, lutMin: d.lutMin, lutMax: d.lutMax, underTransparent: d.under, overTransparent: d.over });
        captureDisp(L);
      } else L.disp = { ...d };
    };
    setDisp(g1, DISP.g1);
    setDisp(g3, DISP.g3);
    setWorldCursor(wC);
    const pic1 = await displayPictures();
    // ---- order 2: 0.3 mm first, then 1 mm; put the 0.3 mm file on top again
    [g3, g1] = await openVols(["g03mm.nii.gz", "g1mm.nii.gz"]);
    expect(anchorLayer === g3, `reverse order: g03mm is file #1 now`);
    setLayerOrder([g1, g3]);
    setDisp(g1, DISP.g1);
    setDisp(g3, DISP.g3);
    const P2 = anchorToWorld(),
      D2 = viewDims();
    const sameGrid = D2.every((n, a) => n === D1[a]) && P2.every((r, i) => r.every((x, j) => Math.abs(x - P1[i][j]) < 1e-9));
    expect(sameGrid, `both opening orders give the same Display grid (${D2.join(" × ")}, origin ${m4Apply(P2, [0, 0, 0]).map((x) => x.toFixed(3))} mm)`);
    setWorldCursor(wC);
    const pic2 = await displayPictures();
    expect(samePics(pic1, pic2), `pixel test: the same picture in both opening orders (hashes ${pic1.map((p) => hashPx(p.px)).join(",")} / ${pic2.map((p) => hashPx(p.px)).join(",")})`);
    // sharp: every pixel of the 0.3 mm file's area shows one of its voxels, unmixed
    {
      const v = views[2],
        W = v.base.width;
      const lut = getLUT32("gray", false);
      const d = layerDisp(g3);
      let bad = 0,
        n = 0;
      const c = state.cursor;
      for (let u = 0; u < W; u += 7)
        for (let r = 0; r < v.base.height; r += 7) {
          const ijk = sliceUVToVoxel(2, u, r, c[2]);
          const q = m4Apply(g3.M, ijk);
          if (q.some((x, a) => x < 0 || x > g3.dims[a] - 1)) continue;
          const val = g3.data[q[0] + q[1] * g3.dims[0] + q[2] * g3.dims[0] * g3.dims[1]] * g3.scale;
          let k = Math.floor(((val - d.lutMin) * 256) / Math.max(1, d.lutMax - d.lutMin));
          k = Math.max(0, Math.min(255, k));
          n++;
          if (v.img32[r * W + u] !== lut[k]) bad++;
        }
      expect(n > 100 && bad === 0, `sharp: ${n} sampled pixels in the 0.3 mm file's area show its own voxel values exactly (${bad} differ)`);
    }
    // ---- values under the crosshair: GRIDVAL lines (check_v50.py compares them with nibabel)
    switchFourthMode("profile");
    const pts = [wC, [-10.3, 8.6, 5.2], [20, -30, -11], [0.55, -1.25, 3.85], [-30.2, 40.4, 20.6]];
    let readoutOK = 0,
      profOK = 0;
    for (const w of pts) {
      const c = setWorldCursor(w);
      await settle();
      const wv = m4Apply(anchorToWorld(), c);
      for (const L of [g1, g3]) {
        const v = layerValueAt(L, c[0], c[1], c[2]);
        out(`GRIDVAL ${L.fileName} ${wv.map(g6).join(" ")} ${v === null ? "outside" : g6(realOf(L, v))}`);
      }
      // readout (Display status bar: the view-grid file) and the profile (the Visualization file)
      const hud = document.getElementById("hudIntensityT1").textContent;
      const va = layerValueAt(anchorLayer, c[0], c[1], c[2]);
      if (hud === (va === null ? "—" : anchorRealText(va))) readoutOK++;
      else out(`readout ${hud} vs ${anchorRealText(va)}`);
      renderIntensityProfilePlot();
      const pc = document.getElementById("canvasProfilePlot").dataset.crossValue;
      const vd = layerValueAt(dispLayer, c[0], c[1], c[2]);
      if (pc === (vd === null ? "outside" : layerRealText(dispLayer, vd))) profOK++;
      else out(`profile ${pc} vs ${layerRealText(dispLayer, vd)}`);
    }
    expect(readoutOK === pts.length, `the status-bar value at the crosshair = the view-grid file's value (${readoutOK}/${pts.length} points)`);
    expect(profOK === pts.length, `the profile's value at the crosshair = the readout of the Visualization file (${profOK}/${pts.length} points, file ${dispLayer.name})`);
    switchFourthMode("3d");

    // ---- Settings ▸ Display grid = file: as v4.6 (grid of file #1)
    dpSettings.viewGrid = "file";
    layersChanged();
    await settle();
    expect(!viewGrid.auto && viewDims().every((n, a) => n === g3.dims[a]), `Settings ▸ Display grid "First or chosen file": the grid is file #1's again (${viewDims().join(" × ")})`);
    dpSettings.viewGrid = "auto";
    layersChanged();
    await settle();
    expect(viewGrid.auto, `back to the automatic grid`);
    if (T.v50crop) await T.v50crop(g1, g3);
  };

  // ======================================================================================
  // Register columns
  const colViews = (L) => regSpaceOf(L).views;
  const mergedViews = () => regMergedSpace().views;
  async function regPictures() {
    for (const v of regViews()) v.baseDirty = true;
    scheduleRender();
    await settle();
    const m = new Map();
    for (const v of regViews()) m.set(`${v.space.id}:${v.axis}`, v.img32 ? hashPx(v.img32) : "none");
    return m;
  }
  // REGPIX lines: pixels of a column view with the FILE world position (before the transform) of the voxel
  function dumpColumnPixels(L, tag) {
    const sp = regSpaceOf(L);
    const d = layerDisp(L);
    out(`REGWIN ${tag} ${L.fileName} ${g6(d.lutMin)} ${g6(d.lutMax)} ${g6(L.realRange[0])} ${g6(L.realRange[1])} ${d.under ? 1 : 0} ${d.over ? 1 : 0} ${d.lutName}${d.lutInvert ? ":inv" : ""}`);
    let n = 0;
    for (const v of sp.views) {
      const [W, Hh] = spaceSliceSize(sp, v.axis);
      if (!v.img32 || v.base.width !== W) continue;
      const su = Math.max(1, Math.floor(W / 13)),
        sr = Math.max(1, Math.floor(Hh / 13));
      for (let u = 1; u < W; u += su)
        for (let r = 1; r < Hh; r += sr) {
          const ijk = spaceUVToVoxel(sp, v.axis, u, r, sp.cursor[v.axis]);
          const w = m4Apply(L.A, ijk);
          const c = v.img32[r * W + u];
          out(`REGPIX ${tag} ${L.fileName} ${v.axis} ${w.map(g6).join(" ")} ${c & 255} ${(c >>> 8) & 255} ${(c >>> 16) & 255}`);
          n++;
        }
    }
    return n;
  }
  function screenOfVoxel(v, ijk) {
    const m = computeViewMetrics(v);
    const [u, r] = spaceVoxelToUV(v.space, v.axis, ...ijk);
    const rc = v.canvas.getBoundingClientRect();
    return [rc.left + m.offsetX + (u + 0.5) * m.scaleX, rc.top + m.offsetY + (r + 0.5) * m.scaleY];
  }
  function ptr(el, type, x, y, o = {}) {
    el.dispatchEvent(
      new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: o.id ?? 7, pointerType: "mouse", button: type === "pointermove" ? -1 : 0, buttons: type === "pointerup" ? 0 : 1, shiftKey: !!o.shift, isPrimary: true }),
    );
  }
  function clickAt(el, x, y) {
    ptr(el, "pointerdown", x, y);
    ptr(el, "pointerup", x, y);
  }
  const halfVoxel = (sp, w) => {
    const q = m4Apply(m4Inv(sp.P), w);
    return Math.max(...q.map((x, a) => Math.abs(x - sp.cursor[a])));
  };

  T.v50reg = async () => {
    stubDialogs();
    dpSettings.viewGrid = "auto";
    grayLutLine();
    const [A, B, C] = await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    expect(A && B && C, `opened rA (1 mm RAS), rB (1.5×1.5×2 mm LPS, int16), rC (0.8 mm oblique PSR)`);
    setWorkspaceMode("register");
    await settle();
    await settle();
    const grid = $("#regGrid");
    expect(regActive() && grid && !grid.classList.contains("hidden") && getComputedStyle($("#viewGrid")).display === "none", `Register shows the columns (the Display views are hidden)`);
    const cols = $$("#regCols .dp-reg-col");
    expect(cols.length === 4 && cols[3].classList.contains("dp-reg-merged"), `4 columns: rA, rB, rC and Merged (${cols.map((c) => c.dataset.regCol).join(", ")})`);
    expect(regTarget() === A && cols[0].querySelector(".dp-reg-badge") && cols[0].classList.contains("dp-reg-target"), `rA is the target (badge TARGET on its column, at the left)`);
    expect(cols.every((c) => c.querySelectorAll(".dp-reg-canvas").length === 3) && $$("[data-reg-cbar]").length === 3, `each column has 3 views (axial, sagittal, coronal), each volume column a colour bar`);
    // own voxels: the base image of each column = its file's voxels (no resampling)
    for (const L of [A, B, C]) {
      const sp = regSpaceOf(L);
      const ok = sp.views.every((v) => {
        const [W, Hh] = spaceSliceSize(sp, v.axis);
        return v.base && v.base.width === W && v.base.height === Hh;
      });
      expect(ok, `column ${L.name}: its views are ${sp.views.map((v) => spaceSliceSize(sp, v.axis).join("×")).join(", ")} pixels = its own voxel grid ${L.dims.join("×")}`);
    }
    const nPix = [A, B, C].map((L) => dumpColumnPixels(L, "own"));
    out(`pixel lines (REGPIX) written: ${nPix.join(", ")} (check_v50.py compares them with nibabel)`);
    // in-page check too: every sampled pixel = LUT(own voxel value)
    for (const L of [A, B, C]) {
      const sp = regSpaceOf(L),
        d = layerDisp(L),
        lut = getLUT32(d.lutName, d.lutInvert);
      let bad = 0,
        n = 0;
      for (const v of sp.views) {
        const [W, Hh] = spaceSliceSize(sp, v.axis);
        for (let u = 0; u < W; u += 5)
          for (let r = 0; r < Hh; r += 5) {
            const ijk = spaceUVToVoxel(sp, v.axis, u, r, sp.cursor[v.axis]);
            const val = L.data[ijk[0] + ijk[1] * L.dims[0] + ijk[2] * L.dims[0] * L.dims[1]] * L.scale;
            let k = Math.floor(((val - d.lutMin) * 256) / Math.max(1, d.lutMax - d.lutMin));
            let want = val < d.lutMin && d.under ? BG_PIXEL : val > d.lutMax && d.over ? BG_PIXEL : lut[Math.max(0, Math.min(255, k))];
            n++;
            if (v.img32[r * W + u] >>> 0 !== want >>> 0) bad++;
          }
      }
      expect(bad === 0, `column ${L.name}: ${n} pixels = its own voxel values through its colour map (${bad} differ)`);
    }

    // ---- Link crosshairs: MARVIN 1.2 starts ON by default; same world point within half a voxel
    expect(regLinkCrossOn() === true, `Link crosshairs starts on by default (MARVIN 1.2)`);
    regUI.linkCross = true;
    const vA = colViews(A)[2]; // axial view of rA (views are indexed by axis: 0 sagittal, 1 coronal, 2 axial)
    const target = [52, 41, 37];
    const [x, y] = screenOfVoxel(vA, [target[0], target[1], regSpaceOf(A).cursor[2]]);
    clickAt(vA.canvas, x, y);
    await settle();
    const wA = regCursorWorld(regSpaceOf(A));
    const dB = halfVoxel(regSpaceOf(B), wA),
      dC = halfVoxel(regSpaceOf(C), wA);
    expect(regSpaceOf(A).cursor[0] === target[0] && regSpaceOf(A).cursor[1] === target[1], `a click in rA's axial view puts its crosshair on the clicked voxel (${regSpaceOf(A).cursor})`);
    expect(dB <= 0.5 + 1e-9 && dC <= 0.5 + 1e-9, `linked crosshairs: rB and rC land on the same world point within half a voxel (${dB.toFixed(3)}, ${dC.toFixed(3)} voxel)`);
    // through transforms: apply the true transforms, a landmark in rA lands on the landmark in rB / rC
    const lmDoc = JSON.parse(await (await td("r_landmarks.json")).text());
    for (const [L, f] of [[B, "rB_true.xfm"], [C, "rC_true.xfm"]]) {
      const { M } = parseXfmText(await (await td(f)).text());
      alignUI.ref = A;
      alignUI.layer = L;
      alignSetMatrix(L, M, "true", "test: true transform");
    }
    await settle();
    expect(regLinkCrossOn() && !m4IsIdentity(B.T, 1e-6), `with transforms the link goes through them`);
    // the true point in rB / rC of the rA crosshair: the object moved by TB, TC (mkdata50.py), i.e.
    // file world of rB = inv(M_true) · rA world, with M_true the .xfm read above
    const Mtrue = new Map();
    for (const [L, f] of [[B, "rB_true.xfm"], [C, "rC_true.xfm"]]) Mtrue.set(L, parseXfmText(await (await td(f)).text()).M);
    let worst = 0,
      worstLm = 0;
    for (const lm of lmDoc.landmarks) {
      const cA = m4Apply(m4Inv(regSpaceOf(A).P), lm.rA).map(Math.round);
      regSetCursor(regSpaceOf(A), cA);
      const wA = m4Apply(A.A, regSpaceOf(A).cursor);
      for (const [L, key] of [[B, "rB"], [C, "rC"]]) {
        const sp = regSpaceOf(L);
        const q = m4Apply(m4Inv(L.A), m4Apply(m4Inv(Mtrue.get(L)), wA)); // true point, in that file's voxels
        worst = Math.max(worst, ...q.map((v, a) => Math.abs(v - sp.cursor[a])));
        const ql = m4Apply(m4Inv(L.A), lm[key]); // the landmark itself (the rA crosshair is rounded to its voxel)
        worstLm = Math.max(worstLm, Math.hypot(...m4Apply(L.A, sp.cursor).map((x, a) => x - lm[key][a])));
        void ql;
      }
    }
    expect(worst <= 0.5 + 1e-6, `through the true transforms the rB and rC crosshairs land within half a voxel of the true point of each of 8 landmarks clicked in rA (largest ${worst.toFixed(3)} voxel; the landmarks themselves within ${worstLm.toFixed(2)} mm, rA voxels being 1 mm)`);
    // exact half-voxel rule against the linked world point
    {
      let w2 = 0;
      for (const lm of lmDoc.landmarks.slice(0, 4)) {
        regSetCursor(regSpaceOf(A), m4Apply(m4Inv(regSpaceOf(A).P), lm.rA).map(Math.round));
        const w = regCursorWorld(regSpaceOf(A));
        w2 = Math.max(w2, halfVoxel(regSpaceOf(B), w), halfVoxel(regSpaceOf(C), w));
      }
      expect(w2 <= 0.5 + 1e-9, `and on the same (moved) world point within half a voxel (${w2.toFixed(3)})`);
    }
    regUI.linkCross = null;

    // ---- Link zoom: same mm per pixel along a row, the crosshair at the same screen point
    regAlignRows(null);
    await settle();
    zoomView(colViews(A)[0], 2.5, colViews(A)[0].cssW / 2, colViews(A)[0].cssH / 2);
    await settle();
    {
      const row = regViews().filter((v) => v.axis === colViews(A)[0].axis);
      const sc = row.map((v) => computeViewMetrics(v).scale);
      const xs = row.map((v) => {
        const m = computeViewMetrics(v);
        const [u, r] = spaceVoxelToUV(v.space, v.axis, ...v.space.cursor);
        return [m.offsetX + (u + 0.5) * m.scaleX, m.offsetY + (r + 0.5) * m.scaleY];
      });
      const ok = sc.every((s) => Math.abs(s - sc[0]) < 1e-6 * sc[0]) && xs.every((p) => Math.hypot(p[0] - xs[0][0], p[1] - xs[0][1]) < 0.51);
      expect(ok, `Link zoom: zooming rA's axial view gives all ${row.length} axial views ${sc[0].toFixed(3)} px per mm, crosshair at the same screen point (${xs.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" | ")})`);
    }

    // ---- colour bar per column: Mmin, Mmax, colour map, invert change only that column
    regUI.merged = "blend";
    const before = await regPictures();
    const changed = (a, b) => [...a.keys()].filter((k) => a.get(k) !== b.get(k));
    const moving = regMoving();
    const other = [A, B, C].find((L) => L !== A && L !== moving);
    for (const [what, patch] of [
      ["Mmin", { lutMin: 200 }],
      ["Mmax", { lutMax: 600 }],
      ["colour map", { lutName: "hot" }],
      ["invert", { lutInvert: true }],
    ]) {
      const b0 = await regPictures();
      regSetDisp(other, patch);
      const b1 = await regPictures();
      const ch = changed(b0, b1);
      const own = ch.every((k) => k.startsWith(regSpaceOf(other).id + ":"));
      expect(ch.length === 3 && own, `${what} of ${other.name} (not in Merged) changes only its own column (${ch.join(", ")})`);
    }
    {
      const b0 = await regPictures();
      regSetDisp(moving, { lutMax: 700 });
      const ch = changed(b0, await regPictures());
      expect(ch.length === 6 && ch.every((k) => k.startsWith(regSpaceOf(moving).id + ":") || k.startsWith("merged:")), `Mmax of the moving volume ${moving.name} changes its column and Merged only (${ch.join(", ")})`);
    }
    // the popover: typed Mmin in file units
    $(`[data-reg-cbar="${other.id}"]`).click();
    await settle();
    const pop = $("#regPop");
    expect(pop && pop.querySelector("[data-pop-hist]") && pop.querySelector("[data-pop-min]"), `the colour bar opens a popover with the histogram, Mmin / Mmax, colour map and invert`);
    if (pop) {
      const inp = pop.querySelector("[data-pop-min]");
      const real = other.realRange[0] + 0.25 * (other.realRange[1] - other.realRange[0]);
      inp.value = String(real);
      inp.dispatchEvent(new Event("change", { bubbles: true }));
      await settle();
      expect(Math.abs(layerDisp(other).lutMin - 250) < 1e-6, `Mmin typed in the file's units (${real.toFixed(2)}) sets that column's window (${layerDisp(other).lutMin.toFixed(3)} of 1000)`);
      regClosePop();
    }
    void before;

    // ---- Merged modes
    const mv = mergedViews()[0];
    const mergedPics = {};
    for (const [mode] of REG_MERGED_MODES) {
      regSetMergedMode(mode);
      await regPictures();
      mergedPics[mode] = hashPx(mv.img32);
    }
    regSetMergedMode("two");
    await regPictures();
    {
      let rb = 0,
        diff = 0,
        n = 0;
      for (let p = 0; p < mv.img32.length; p += 11) {
        const c = mv.img32[p];
        n++;
        if ((c & 255) === ((c >>> 16) & 255)) rb++;
        if ((c & 255) !== ((c >>> 8) & 255)) diff++;
      }
      expect(rb === n && diff > n * 0.05, `Two colours: target in magenta (red = blue), moving in green; ${diff} of ${n} sampled pixels differ in colour`);
    }
    regSetMergedMode("flicker");
    await regPictures();
    const f0 = hashPx(mv.img32);
    let f1 = f0;
    for (let t = 0; t < 12 && f1 === f0; t++) {
      await sleep(300);
      await regPictures();
      f1 = hashPx(mv.img32);
    }
    expect(f0 !== f1, `Flicker alternates the two volumes (${f0} → ${f1})`);
    regSetMergedMode("blend");
    expect(new Set(Object.values(mergedPics)).size >= 3, `Merged modes give different pictures: ${Object.entries(mergedPics).map(([k, v]) => `${k} ${v}`).join(", ")}`);
    await settle();
    // screenshot hook (shots50b.sh): ?shot=… sets the mode and stops
    // ---- Move drag in Merged
    {
      alignSetMode("move");
      const v = mergedViews()[0];
      const p0 = { ...alignUI.layer.xfm.p };
      const rc = v.canvas.getBoundingClientRect();
      const x0 = rc.left + rc.width / 2,
        y0 = rc.top + rc.height / 2;
      ptr(v.canvas, "pointerdown", x0, y0, { id: 9 });
      for (let k = 1; k <= 4; k++) ptr(v.canvas, "pointermove", x0 + 10 * k, y0, { id: 9 });
      ptr(v.canvas, "pointerup", x0 + 40, y0, { id: 9 });
      await settle();
      const p1 = alignUI.layer.xfm.p;
      const moved = Math.hypot(p1.tx - p0.tx, p1.ty - p0.ty, p1.tz - p0.tz);
      const m = computeViewMetrics(v);
      const want = 40 / m.scale;
      expect(Math.abs(moved - want) < 0.05 * want + 0.05, `a Move drag of 40 px in Merged moves ${alignUI.layer.name} by ${moved.toFixed(2)} mm (40 px at ${m.scale.toFixed(2)} px/mm = ${want.toFixed(2)} mm)`);
      alignUndo(alignUI.layer);
    }

    // ---- profile row: the value at the crosshair = the column readout
    regUI.profileRow = true;
    regBuild(true);
    await settle();
    await settle();
    renderIntensityProfilePlot();
    {
      let ok = 0;
      for (const L of [A, B, C]) {
        const pc = $(`[data-reg-prof="${regSpaceOf(L).id}"]`);
        const rd = $(`[data-reg-val="${L.id}"]`);
        if (pc && rd && pc.dataset.crossValue === rd.textContent) ok++;
        else out(`profile ${pc && pc.dataset.crossValue} vs readout ${rd && rd.textContent}`);
      }
      expect(ok === 3, `profile row: in each column the profile's value at the crosshair = the column's readout (${ok}/3)`);
    }
    regUI.profileRow = false;

    // ---- row order
    {
      const sel = $("[data-reg-rows]");
      sel.value = "sca";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      await settle();
      const order = $$(`[data-reg-col="${regSpaceOf(A).id}"] .dp-reg-cell .dp-reg-plane`).map((e) => e.textContent);
      expect(order.join(",") === "Sagittal,Coronal,Axial", `row order selectable: ${order.join(", ")}`);
      sel.value = "asc";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      await settle();
    }

    // ---- target change by clicking a column title
    $(`[data-reg-target="${B.id}"]`).click();
    await settle();
    // (changed for 5.0d, stage D WP1 / decision D2: the columns stand in the order of the Files list, so
    // the target's column keeps its place and only the target mark moves. 5.0c put the target first:
    // the check was "… its column moves to the left".)
    {
      const cols = $$("#regCols .dp-reg-col");
      const marked = cols.filter((c) => c.classList.contains("dp-reg-target") && c.querySelector(".dp-reg-badge"));
      expect(regTarget() === B && cols[0].dataset.regCol === regSpaceOf(A).id && cols[1].dataset.regCol === regSpaceOf(B).id && marked.length === 1 && marked[0] === cols[1], `clicking rB's title makes it the target; its column keeps its place (second) and carries the target mark`);
    }
    regSetTarget(A);
    await settle();

    // ---- more than 6 columns: scroll sideways, the target stays in place
    await openVols(["g1mm.nii.gz", "g03mm.nii.gz", "ref.nii.gz", "mov.nii.gz"], false);
    await settle();
    await settle();
    {
      const box = $("#regCols");
      const tcol = $$("#regCols .dp-reg-col")[0];
      const n = $$("#regCols .dp-reg-col").length;
      const x0 = tcol.getBoundingClientRect().left;
      box.scrollLeft = box.scrollWidth;
      await settle();
      const x1 = tcol.getBoundingClientRect().left;
      const last = $$("#regCols .dp-reg-col")[n - 1].getBoundingClientRect();
      expect(n === 8 && box.scrollWidth > box.clientWidth + 10, `7 volumes: ${n} columns, they scroll sideways (${box.scrollWidth} > ${box.clientWidth} px)`);
      expect(Math.abs(x1 - x0) < 1 && tcol.dataset.regCol === regSpaceOf(A).id, `the target column stays in place while scrolling (left ${x0.toFixed(0)} → ${x1.toFixed(0)} px)`);
      expect(last.right <= box.getBoundingClientRect().right + 1, `the last column (Merged) can be scrolled into view`);
      box.scrollLeft = 0;
    }
    // ---- one volume
    const [A1] = await openVols(["rA.nii.gz"]);
    setWorkspaceMode("register");
    await settle();
    await settle();
    expect(regActive() && $$("#regCols .dp-reg-col").length === 1 && !$("#regCols .dp-reg-merged"), `one volume: one column, no Merged`);
    expect(colViews(A1).every((v) => v.base && v.base.width > 1), `one volume: its views are drawn`);
    // ---- 2 × 2 layout (v4.6 Transform view)
    setRegisterLayout("grid");
    await settle();
    expect(!regActive() && getComputedStyle($("#viewGrid")).display !== "none" && $("#regGrid").classList.contains("hidden"), `Layout "2 × 2" shows the v4.6 Transform view`);
    setRegisterLayout("columns");
    setWorkspaceMode("display");
    await settle();
    expect(getComputedStyle($("#viewGrid")).display !== "none" && $("#regGrid").classList.contains("hidden"), `Display shows the four views again`);
    if (T.v50regShots) await T.v50regShots();
  };

  // ======================================================================================
  // Landmarks (5.4)
  async function upload(rel, blob) {
    const r = await fetch(`/upload?name=${encodeURIComponent(rel)}`, { method: "POST", body: blob });
    if (!r.ok) throw new Error(`upload ${rel}: ${r.status}`);
    return `testout/${rel}`;
  }
  const maxDiffM = (P, Q) => Math.max(...P.slice(0, 3).flatMap((r, i) => r.map((x, j) => Math.abs(x - Q[i][j]))));
  const keyDown = (k, o = {}) => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...o }));
  // a point of file world w of layer L on the screen of view v (a column view of L)
  function screenOfWorld(v, L, w) {
    const m = computeViewMetrics(v);
    const q = m4Apply(m4Inv(L.A), w);
    const [u, r] = spaceVoxelToUV(v.space, v.axis, q[0], q[1], q[2]);
    const rc = v.canvas.getBoundingClientRect();
    return [rc.left + m.offsetX + (u + 0.5) * m.scaleX, rc.top + m.offsetY + (r + 0.5) * m.scaleY];
  }
  function lmLoadDoc(doc, layersByKey, noise = 0) {
    // a fixed pseudo-random sequence: the same noisy points in every run
    let seed = 12345;
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296 - 0.5) * 2;
    lmUI.list = [];
    lmUI.seq = 0;
    lmUI.active = null;
    // v5.0c: the Undo steps are in the step record (27_record.js)
    recUI.steps = [];
    recUI.pos = 0;
    for (const d of doc.landmarks) {
      const lm = lmNew(d.name);
      for (const [key, L] of Object.entries(layersByKey)) {
        const w = d[key].slice();
        if (noise && key !== "rA") for (let a = 0; a < 3; a++) w[a] += noise * rnd();
        lmSetPoint(lm, L, w);
      }
    }
    lmChanged();
  }

  T.v50lm = async () => {
    stubDialogs();
    const downloads = [];
    window.downloadBlob = (blob, filename) => downloads.push({ blob, filename });
    dpSettings.viewGrid = "auto";
    const [A, B, C] = await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    // ---- Display: the profile's value at the crosshair = the readout, for each file as the Visualization file
    //      (rA 1 mm RAS, rB 1.5 x 1.5 x 2 mm LPS, rC 0.8 mm oblique)
    const disp0 = dispLayer;
    switchFourthMode("profile");
    let profN = 0,
      profOK = 0;
    for (const w of [[0, 3, 0], [-14, 10, 6], [15, -8, -4], [7.3, -11.6, 9.2]]) {
      const c = setWorldCursor(w);
      for (const L of [A, B, C]) {
        setDispLayer(L);
        await settle();
        renderIntensityProfilePlot();
        const pc = document.getElementById("canvasProfilePlot").dataset.crossValue;
        const v = layerValueAt(L, c[0], c[1], c[2]);
        const rd = v === null ? "outside" : layerRealText(L, v);
        profN++;
        if (pc === rd) profOK++;
        else out(`Display profile ${L.name}: ${pc} vs readout ${rd}`);
      }
    }
    expect(profN === 12 && profOK === profN, `Display: the profile's value at the crosshair = the readout for rA, rB and rC as the Visualization file (${profOK}/${profN})`);
    if (disp0) setDispLayer(disp0);
    switchFourthMode("3d");
    setWorkspaceMode("register");
    await settle();
    await settle();
    expect(regActive() && regTarget() === A, `Register columns with rA as the target`);
    // ---- tool K
    keyDown("k");
    await settle();
    expect(lmToolOn() && currentTool() === "landmark" && $("#tool_landmark").classList.contains("dp-on"), `K turns the landmark tool on (tool button lit)`);
    const sec = $("#sec_lm");
    expect(sec && getComputedStyle(sec).display !== "none" && $("#lmPanelBody").textContent.includes("Target"), `the Landmarks section shows in the left bar of Register`);
    keyDown("k");
    await settle();
    expect(!lmToolOn() && currentTool() === "cross", `K again: back to the Crosshair`);
    keyDown("k");
    await settle();

    // ---- known transforms are recovered (8 landmarks in rA, rB, rC, from mkdata50.py)
    const doc = JSON.parse(await (await td("r_landmarks.json")).text());
    const Mtrue = new Map();
    for (const [L, f] of [[B, "rB_true.xfm"], [C, "rC_true.xfm"]]) Mtrue.set(L, parseXfmText(await (await td(f)).text()).M);
    lmLoadDoc(doc, { rA: A, rB: B, rC: C });
    regSetMoving(B);
    await settle();
    lmUI.kind = "rigid";
    let f = lmComputeFit();
    expect(f.ok && f.m === B && f.t === A && f.n === 8, `fit pair: moving rB, target rA, 8 landmarks`);
    expect(f.ok && maxDiffM(f.T, Mtrue.get(B)) < 1e-6 && f.rms < 1e-6, `rigid fit of rB recovers the true transform (largest matrix difference ${f.ok ? maxDiffM(f.T, Mtrue.get(B)).toExponential(1) : "-"}, RMS ${f.ok ? f.rms.toExponential(1) : "-"} mm; limit 1e-6)`);
    for (const k of ["sim7", "scale9", "affine"]) {
      lmUI.kind = k;
      const g = lmComputeFit();
      expect(g.ok && maxDiffM(g.T, Mtrue.get(B)) < 1e-6, `${LM_KIND_NAMES[k]} fit of rB (a rigid move) also gives the true transform (${g.ok ? maxDiffM(g.T, Mtrue.get(B)).toExponential(1) : g.reason})`);
    }
    regSetMoving(C);
    await settle();
    lmUI.kind = "affine";
    f = lmComputeFit();
    expect(f.ok && f.m === C && maxDiffM(f.T, Mtrue.get(C)) < 1e-6 && f.rms < 1e-6, `affine fit of rC (rotation + scales 1.05, 1, 0.95) recovers the true transform (largest difference ${f.ok ? maxDiffM(f.T, Mtrue.get(C)).toExponential(1) : f.reason})`);
    lmUI.kind = "rigid";
    const fr = lmComputeFit();
    expect(fr.ok && fr.rms > 0.1, `a rigid fit cannot follow rC's scales: RMS ${fr.ok ? fr.rms.toFixed(3) : "-"} mm (> 0.1)`);

    // ---- the table: rows, errors, leave-one-out, the worst row, RMS
    renderLandmarkPanel();
    await settle();
    {
      const rows = $$("#lmPanelBody [data-lm-row]");
      const errs = rows.map((r) => r.querySelector("[data-lm-err]").textContent.replace(" ▲", ""));
      const loos = rows.map((r) => r.querySelector("[data-lm-loo]").textContent);
      expect(rows.length === 8 && errs.every((t) => /^\d/.test(t)) && loos.every((t) => /^\d/.test(t)), `table: 8 rows, each with its error and leave-one-out error in mm (rigid fit of rC: ${errs.slice(0, 3).join(", ")} …)`);
      const worst = $$("#lmPanelBody tr.dp-lm-worst");
      const wErr = Math.max(...[...fr.err.values()]);
      expect(worst.length === 1 && Math.abs(fr.err.get(Number(worst[0].dataset.lmRow)) - wErr) < 1e-12, `the worst row is marked (${worst[0] && worst[0].querySelector("[data-lm=name]").value}, ${wErr.toFixed(2)} mm)`);
      const rmsCheck = Math.sqrt([...fr.err.values()].reduce((a, b) => a + b * b, 0) / 8);
      expect(Math.abs(rmsCheck - fr.rms) < 1e-9 && $("#lmPanelBody [data-lm-sum]").textContent.includes(lmFmt(fr.rms)), `RMS ${fr.rms.toFixed(3)} mm = root mean square of the row errors; shown under the table with the worst row and the leave-one-out RMS (${$("#lmPanelBody [data-lm-sum]").textContent.trim()})`);
      expect([...fr.looErr.values()].every((x, n) => x >= [...fr.err.values()][n] - 1e-9), `leave-one-out errors ≥ the fit errors (each landmark predicted by the fit made without it)`);
      // on / off: a row switched off is left out of the fit
      const cb = rows[0].querySelector("[data-lm=on]");
      cb.checked = false;
      cb.dispatchEvent(new Event("change", { bubbles: true }));
      await settle();
      const f7 = lmComputeFit();
      expect(f7.ok && f7.n === 7 && Math.abs(f7.rms - fr.rms) > 1e-6 && $$("#lmPanelBody tr.dp-lm-off").length === 1, `switching a row off refits with 7 landmarks (RMS ${f7.rms.toFixed(3)} mm); the off row stays in the table, dimmed, with its error under the new fit`);
      $$("#lmPanelBody [data-lm-row]")[0].querySelector("[data-lm=on]").click();
      await settle();
      expect(lmComputeFit().n === 8, `switched on again: 8 landmarks`);
      // too few: the kind's minimum
      lmUI.kind = "affine";
      for (const lm of lmUI.list.slice(3)) lm.on = false;
      lmChanged();
      await settle();
      const fa = lmComputeFit();
      const reason = $("#lmPanelBody [data-lm-reason]");
      expect(!fa.ok && reason && /needs at least 4/.test(reason.textContent) && $("#lmPanelBody [data-lm=apply]").disabled, `3 landmarks for an affine fit: "${reason && reason.textContent}" (Apply disabled)`);
      for (const lm of lmUI.list) lm.on = true;
      lmChanged();
      await settle();
    }
    // ---- kind select
    {
      const sel = $("#lmPanelBody [data-lm=kind]");
      sel.value = "affine";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      await settle();
      expect(lmUI.kind === "affine" && lmComputeFit().rms < 1e-6, `the Fit menu switches to Affine (12): RMS ${lmComputeFit().rms.toExponential(1)} mm`);
    }
    // ---- Apply into the Transform machinery, Undo
    {
      const T0 = C.T.map((r) => r.slice());
      $("#lmPanelBody [data-lm=apply]").click();
      await settle();
      const fa = lmComputeFit();
      expect(maxDiffM(C.T, m4Mul(A.T, fa.T)) < 1e-12 && lmFitApplied(fa) && $("#lmPanelBody [data-lm-applied]").dataset.lmApplied === "true", `Apply: rC's transform = target transform · fit (the table says "Applied")`);
      expect(C.xfm.source.startsWith("landmarks") && recUI.steps.slice(0, recUI.pos).some((s) => s.area === "xfm" && s.L === C), `rC's Transform base: "${C.xfm.source}"; one Undo step for rC in the step record`);
      await settle();
      // the crosshair link now follows the fit: an rA landmark lands on rC's landmark
      regUI.linkCross = true;
      const lm0 = doc.landmarks[0];
      regSetCursor(regSpaceOf(A), m4Apply(m4Inv(A.A), lm0.rA).map(Math.round));
      const dC = halfVoxel(regSpaceOf(C), regCursorWorld(regSpaceOf(A)));
      expect(dC <= 0.5 + 1e-9, `after Apply the crosshairs link through the fit (rC within ${dC.toFixed(3)} voxel of the rA crosshair's point)`);
      alignUndo(C);
      await settle();
      expect(maxDiffM(C.T, T0) < 1e-12, `Undo in Transform restores rC's earlier transform`);
    }
    // ---- .tag files: write, read back (Volumes = 2: target in volume 1, moving in volume 2)
    {
      const { text, name, n } = lmTagText();
      const parsed = lmParseTag(text);
      const pa = lmPairsFromTag(parsed);
      let worst = 0;
      pa.moving.forEach((p, k) => {
        const lm = lmUI.list[k];
        worst = Math.max(worst, ...p.map((x, a) => Math.abs(x - lm.pts[C.id][a])), ...pa.target[k].map((x, a) => Math.abs(x - lm.pts[A.id][a])));
      });
      // MARVIN 1.5: dedicated 2-volume Register landmarks filename (`_Landmarks_for_MarvinRegister.tag`)
      expect(parsed.volumes === 2 && n === 8 && /^MNI Tag Point File\nVolumes = 2;/.test(text) && name === "rC_nii_gz_to_rA_nii_gz_Landmarks_for_MarvinRegister.tag", `${name}: MNI Tag Point File, Volumes = 2, ${n} points`);
      expect(worst < 1e-9 && pa.labels.join("|") === lmUI.list.map((l) => l.name).join("|"), `read back: the same points (largest difference ${worst.toExponential(1)} mm) and names`);
      expect(parsed.points.every((pt, k) => Math.abs(pt.a[0] - doc.landmarks[k].rA[0]) < 1e-9), `volume 1 holds the target's (rA) points, volume 2 the moving (rC) ones`);
      const before = lmComputeFit();
      lmUI.list = [];
      lmChanged();
      const nRead = lmLoadTagText(text, name);
      const after = lmComputeFit();
      expect(nRead === 8 && after.ok && maxDiffM(after.T, before.T) < 1e-9, `Read .tag: 8 landmarks into the pair rA / rC, the same fit`);
      $("#lmPanelBody [data-lm=savetag]").click();
      await settle();
      const dl = downloads[downloads.length - 1];
      // MARVIN 1.5: dedicated 2-volume Register landmarks filename
      expect(dl && dl.filename === "rC_nii_gz_to_rA_nii_gz_Landmarks_for_MarvinRegister.tag" && (await dl.blob.text()) === lmTagText().text, `Save .tag downloads ${dl && dl.filename}`);
    }

    // ---- placing points with the mouse (tool K): a click in rA, then in rC
    lmUI.list = [];
    lmUI.active = null;
    lmChanged();
    regUI.linkCross = false;
    await settle();
    {
      const lm0 = doc.landmarks[0];
      const vA = colViews(A)[2],
        vC = colViews(C)[2];
      const qA = m4Apply(m4Inv(A.A), lm0.rA);
      regSetCursor(regSpaceOf(A), qA.map(Math.round), { link: false });
      await settle();
      let [x, y] = screenOfWorld(vA, A, lm0.rA);
      clickAt(vA.canvas, x, y);
      await settle();
      expect(lmUI.list.length === 1 && lmUI.list[0].pts[A.id], `a click in rA's axial view places landmark ${lmUI.list[0] && lmUI.list[0].name}`);
      const wA = lmUI.list[0].pts[A.id];
      const qa = m4Apply(m4Inv(A.A), wA);
      const eA = Math.hypot(qa[0] - qA[0], qa[1] - qA[1]);
      expect(eA < 0.02 && Math.abs(qa[2] - regSpaceOf(A).cursor[2]) < 1e-6, `the point is where the click was, between voxel centres too (in the slice ${eA.toFixed(4)} voxel from the aim at ${qA.slice(0, 2).map((x) => x.toFixed(1))}; through the slice: on the shown slice ${+qa[2].toFixed(6)})`);
      // rC: on the slice nearest to the point (through-plane within half a voxel)
      const qC = m4Apply(m4Inv(C.A), lm0.rC);
      regSetCursor(regSpaceOf(C), qC.map(Math.round), { link: false });
      await settle();
      [x, y] = screenOfWorld(vC, C, lm0.rC);
      clickAt(vC.canvas, x, y);
      await settle();
      const wC = lmUI.list[0] && lmUI.list[0].pts[C.id];
      const qc = wC && m4Apply(m4Inv(C.A), wC);
      const inPlane = qc ? Math.hypot(qc[0] - qC[0], qc[1] - qC[1]) : 99;
      expect(lmUI.list.length === 1 && wC && inPlane < 0.02 && Math.abs(qc[2] - Math.round(qC[2])) < 1e-6, `the click in rC's column adds rC's point to the same landmark (in the slice ${inPlane.toFixed(4)} voxel from the aim, on slice ${qc && +qc[2].toFixed(6)})`);
      // a click on an existing point selects it; a drag moves it
      [x, y] = screenOfWorld(vA, A, wA);
      const m = computeViewMetrics(vA);
      ptr(vA.canvas, "pointerdown", x, y);
      ptr(vA.canvas, "pointermove", x + 3 * m.scaleX, y);
      ptr(vA.canvas, "pointerup", x + 3 * m.scaleX, y);
      await settle();
      const wA2 = lmUI.list[0].pts[A.id];
      expect(lmUI.list.length === 1 && Math.abs(wA2[0] - wA[0] - 3) < 0.02 && Math.abs(wA2[1] - wA[1]) < 0.02, `dragging the point 3 voxels to the right moves it by ${(wA2[0] - wA[0]).toFixed(3)} mm in x (rA: 1 mm voxels)`);
      lmUndo();
      await settle();
      expect(Math.hypot(...lmUI.list[0].pts[A.id].map((v, a) => v - wA[a])) < 1e-12, `Undo puts the point back`);
      // a cancelled drag (pointercancel) puts it back too
      [x, y] = screenOfWorld(vA, A, wA);
      ptr(vA.canvas, "pointerdown", x, y);
      ptr(vA.canvas, "pointermove", x + 5 * m.scaleX, y + 2 * m.scaleY);
      ptr(vA.canvas, "pointercancel", x + 5 * m.scaleX, y + 2 * m.scaleY);
      await settle();
      expect(Math.hypot(...lmUI.list[0].pts[A.id].map((v, a) => v - wA[a])) < 1e-12, `a cancelled drag leaves the point where it was`);
      // a click elsewhere in rA (the landmark has rA's point already) starts a new landmark
      [x, y] = screenOfWorld(vA, A, doc.landmarks[2].rA.map((v, a) => (a === 2 ? wA[2] : v)));
      clickAt(vA.canvas, x, y);
      await settle();
      expect(lmUI.list.length === 2 && lmUI.active === lmUI.list[1].id, `a click on a free spot of rA starts landmark ${lmUI.list[1] && lmUI.list[1].name}`);
      // the points are drawn: the landmark overlay runs on the column views and in Merged
      {
        const orig = window.lmDrawOverlays;
        const seen = new Set();
        window.lmDrawOverlays = (v, ctx, m) => {
          seen.add(v.space.kind);
          return orig(v, ctx, m);
        };
        for (const v of regViews()) v.overlayDirty = true;
        scheduleRender();
        await settle();
        window.lmDrawOverlays = orig;
        expect(seen.has("volume") && seen.has("merged"), `the points are drawn on the column views and in Merged (${[...seen].join(", ")})`);
      }
      // Delete removes the selected landmark (tool on)
      keyDown("Delete");
      await settle();
      expect(lmUI.list.length === 1, `Delete removes the selected landmark`);
      $("#lmPanelBody [data-lm=clear]").click();
      await settle();
      const nCleared = lmUI.list.length;
      $("#lmPanelBody [data-lm=undo]").click();
      await settle();
      expect(nCleared === 0 && lmUI.list.length === 1 && lmUI.list[0].name === "L1", `Clear removes all landmarks, Undo brings them back (names L1, L2, … from 1 again after a clear)`);
    }

    // ---- with noise: fits of the 4 kinds, saved for tagtoxfm; Apply + Save moved volume for mincresample
    lmLoadDoc(doc, { rA: A, rC: C }, 0.6);
    regSetMoving(C);
    await settle();
    const files = {};
    for (const k of ["rigid", "sim7", "scale9", "affine"]) {
      lmUI.kind = k;
      lmChanged();
      const g = lmComputeFit();
      const loo = [...g.looErr.values()];
      expect(g.ok && g.n === 8 && loo.every((x) => Number.isFinite(x) && x > 0), `noisy points (±0.6 mm in rC): ${LM_KIND_NAMES[k]} fit RMS ${g.rms.toFixed(3)} mm, leave-one-out RMS ${g.looRms.toFixed(3)} mm`);
      const n0 = downloads.length;
      lmSaveXfm();
      const dl = downloads[n0];
      // MARVIN 1.4 (N1 A): extension-preserving pair filename
      expect(dl && dl.filename === `rC_nii_gz_to_rA_nii_gz_${k}.xfm` && maxDiffM(parseXfmText(await dl.blob.text()).M, g.T) < 1e-9, `Save .xfm: ${dl && dl.filename} holds the fit`);
      if (dl) files[`xfm_${k}`] = await upload(`v50lm/${dl.filename}`, dl.blob);
    }
    {
      const n0 = downloads.length;
      lmSaveTag();
      files.tag = await upload(`v50lm/${downloads[n0].filename}`, downloads[n0].blob);
    }
    lmUI.kind = "affine";
    lmChanged();
    lmApply();
    await settle();
    {
      const fa = lmComputeFit();
      expect(lmFitApplied(fa), `the noisy affine fit is applied to rC`);
      openSaveMovedDialog(C);
      await sleep(50);
      const u = saveMovedUI;
      expect(u.ref === A && u.mode === "ref" && u.interp === "linear", `Save moved volume: reference ${u.ref && u.ref.name}, mode "${u.mode}", ${u.interp} interpolation`);
      if (u.format !== "nii.gz") {
        const s2 = document.querySelector('#saveMovedModalBody select[data-m="format"]');
        s2.value = "nii.gz";
        s2.dispatchEvent(new Event("change", { bubbles: true }));
      }
      u.dest = "download";
      const n0 = downloads.length;
      const name = movedOutName(u);
      document.querySelector('#saveMovedModalBody [data-m="go"]').click();
      const ok = await H().waitFor(() => downloads.some((x, k) => k >= n0 && x.filename === name), 30000);
      await sleep(300);
      expect(ok, `Save moved volume wrote ${name}`);
      const vol = downloads.slice(n0).find((x) => x.filename === name);
      if (vol) files.moved = await upload(`v50lm/${name}`, vol.blob);
      files.xfm_apply = files.xfm_affine;
      files.like = "testdata/rA.nii.gz";
      files.source = "testdata/rC.nii.gz";
      alignUndo(C);
    }
    for (const [k, v] of Object.entries(files)) out(`LMFILE ${k} ${v}`);
    out(`landmark files (LMFILE) written: ${Object.keys(files).length} (check_v50.py runs tagtoxfm and mincresample on them)`);
    if (T.v50lmShots) await T.v50lmShots();
    pickTool("cross");
    setWorkspaceMode("display");
    await settle();
  };

  // ======================================================================================
  // Crop box: view only, movable, resizable, undoable, in every space
  function canvasPixels(v) {
    const c = v.canvas;
    return new Uint32Array(c.getContext("2d").getImageData(0, 0, c.width, c.height).data.buffer);
  }
  async function viewCanvases(list) {
    state.hoverVoxel = null;
    for (const v of list) {
      v.baseDirty = true;
      v.overlayDirty = true;
    }
    markViewsDirty();
    scheduleRender();
    await settle();
    return list.map((v) => ({ W: v.canvas.width, H: v.canvas.height, px: canvasPixels(v) }));
  }
  const sameCanvas = (a, b) => a.length === b.length && a.every((p, n) => p.W === b[n].W && p.H === b[n].H && p.px.length === b[n].px.length && p.px.every((x, q) => x === b[n].px[q]));
  function bytesHash(arr) {
    const u = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
    let h = 2166136261 >>> 0;
    for (let n = 0; n < u.length; n++) h = Math.imul(h ^ u[n], 16777619) >>> 0;
    return `${u.length}:${h.toString(16)}`;
  }
  const dataHashes = () => layers.map((L) => `${L.name}=${bytesHash(L.data)}`).join(" ") + (labelVolume ? ` labels=${bytesHash(labelVolume)}` : "");
  async function gunzipBytes(blob) {
    const s = blob.stream().pipeThrough(new DecompressionStream("gzip"));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  // "Save moved volume" of L onto R: the volume file's bytes (raw and unzipped)
  async function savedMoved(L, R, downloads) {
    openSaveMovedDialog(L);
    await sleep(50);
    const u = saveMovedUI;
    u.ref = R;
    u.mode = "ref";
    u.format = "nii.gz";
    u.dest = "download";
    const n0 = downloads.length;
    const name = movedOutName(u);
    document.querySelector('#saveMovedModalBody [data-m="go"]').click();
    await H().waitFor(() => downloads.some((x, k) => k >= n0 && x.filename === name), 30000);
    await sleep(200);
    const vol = downloads.slice(n0).find((x) => x.filename === name);
    if (!vol) return null;
    const raw = new Uint8Array(await vol.blob.arrayBuffer());
    return { name, raw: bytesHash(raw), data: bytesHash(await gunzipBytes(vol.blob)) };
  }
  function slicePixelOf(v, q) {
    // canvas pixel (device px) of the centre of voxel q of the view's space
    const m = computeViewMetrics(v);
    const [x, y] = cropScreenOfVoxel(v, m, q);
    const d = v.dpr || 1;
    return [Math.floor(x * d), Math.floor(y * d)];
  }
  const fillPx = () => {
    const c = document.createElement("canvas").getContext("2d");
    c.fillStyle = SLICE_FILL;
    c.fillRect(0, 0, 1, 1);
    return new Uint32Array(c.getImageData(0, 0, 1, 1).data.buffer)[0];
  };

  T.v50crop = async (g1, g3) => {
    const downloads = [];
    window.downloadBlob = (blob, filename) => downloads.push({ blob, filename });
    setWorkspaceMode("display");
    pickTool("cross");
    cropWorkspaceReset();
    setWorldCursor([4.15, 2.15, 1.15]);
    await settle();
    const FILL = fillPx();
    const picA = await viewCanvases(views);
    const hashA = dataHashes();
    const saveA = await savedMoved(g3, g1, downloads);
    expect(saveA && saveA.raw, `before the crop: Save moved volume of g03mm onto g1mm (${saveA && saveA.name})`);
    // ---- on: the outside is hidden, the inside unchanged
    $("#btnCropToggle").click();
    await settle();
    const picOn = await viewCanvases(views);
    expect(cropIsOn() && $("#btnCropToggle").textContent.trim() === "Crop: ON", `the Crop button turns the crop on (${$("#btnCropToggle").textContent.trim()})`);
    {
      const v = views[2],
        W = picOn[2].W;
      const D = viewDims();
      const c = state.cursor;
      const [xi, yi] = slicePixelOf(v, [Math.round(D[0] * 0.3), Math.round(D[1] * 0.3), c[2]]); // inside, away from the centre square
      const [xo, yo] = slicePixelOf(v, [Math.round(D[0] * 0.03), Math.round(D[1] * 0.03), c[2]]);
      const inSame = picOn[2].px[yi * W + xi] === picA[2].px[yi * W + xi];
      const outHidden = picOn[2].px[yo * W + xo] === FILL && picA[2].px[yo * W + xo] !== FILL;
      let nDiff = 0;
      for (let n = 0; n < picOn[2].px.length; n++) if (picOn[2].px[n] !== picA[2].px[n]) nDiff++;
      if (!inSame || !outHidden) out(`crop pixels: inside ${picA[2].px[yi * W + xi].toString(16)} → ${picOn[2].px[yi * W + xi].toString(16)}, outside ${picA[2].px[yo * W + xo].toString(16)} → ${picOn[2].px[yo * W + xo].toString(16)}, fill ${FILL.toString(16)}`);
      expect(inSame && outHidden && nDiff > 1000, `crop on: inside the box the view is unchanged, outside it shows the background (${nDiff} pixels hidden in the axial view)`);
    }
    expect(dataHashes() === hashA, `crop on: every file's voxels are byte-equal (${hashA.slice(0, 80)}…)`);
    const saveOn = await savedMoved(g3, g1, downloads);
    expect(saveOn && saveOn.raw === saveA.raw, `crop on: Save moved volume writes the same bytes as without the crop (${saveOn && saveOn.raw} = ${saveA.raw})`);

    // ---- resize by an edge, move by the centre square, Undo
    const v = views[2];
    const M0 = m4Copy(cropUI.M),
      S0 = cropBoxSize(),
      c0 = state.cursor.slice();
    {
      const m = computeViewMetrics(v);
      const poly = cropPolygon(v, m);
      const e = poly.edges.find((x) => x.face && x.face.b === 0 && x.face.hi === 1) || poly.edges.find((x) => x.face && Math.abs(x.p[0] - x.q[0]) < 1e-6 && x.p[0] > poly.centre[0]);
      const rc = v.canvas.getBoundingClientRect();
      const ex = (e.p[0] + e.q[0]) / 2,
        ey = (e.p[1] + e.q[1]) / 2;
      ptr(v.canvas, "pointerdown", rc.left + ex, rc.top + ey);
      ptr(v.canvas, "pointermove", rc.left + ex + 20, rc.top + ey);
      ptr(v.canvas, "pointerup", rc.left + ex + 20, rc.top + ey);
      await settle();
      const S1 = cropBoxSize();
      const grow = 20 / m.scaleX * axisLengths(anchorToWorld())[0];
      const db = S1.map((x, a) => x - S0[a]);
      const face = e.face;
      expect(Math.abs(db[face.b] - grow) < 0.05 && db.every((x, a) => a === face.b || Math.abs(x) < 1e-9), `dragging an edge of the box 20 px resizes it along that axis by ${db[face.b].toFixed(2)} mm (20 px = ${grow.toFixed(2)} mm), the other sides unchanged`);
      // move: the centre square
      const m2 = computeViewMetrics(v);
      const p2 = cropPolygon(v, m2);
      const [cx, cy] = p2.centre;
      const S1M = m4Copy(cropUI.M);
      ptr(v.canvas, "pointerdown", rc.left + cx, rc.top + cy);
      ptr(v.canvas, "pointermove", rc.left + cx + 15, rc.top + cy - 10);
      ptr(v.canvas, "pointerup", rc.left + cx + 15, rc.top + cy - 10);
      await settle();
      const shift = [0, 1, 2].map((r) => cropUI.M[r][3] - S1M[r][3]);
      const want = Math.hypot(15, 10) / m2.scaleX * axisLengths(anchorToWorld())[0];
      const sizeSame = cropBoxSize().every((x, a) => Math.abs(x - S1[a]) < 1e-9);
      expect(sizeSame && Math.abs(Math.hypot(...shift) - want) < 0.05, `dragging the centre square moves the box by ${Math.hypot(...shift).toFixed(2)} mm (${want.toFixed(2)} mm expected), its size unchanged`);
      expect(state.cursor.join() === c0.join(), `the box drags do not move the crosshair (${state.cursor})`);
      cropUndo();
      await settle();
      expect(maxDiffM(cropUI.M, S1M) < 1e-12, `Undo: the box goes back to before the move`);
      cropUndo();
      await settle();
      expect(maxDiffM(cropUI.M, M0) < 1e-12 && cropIsOn(), `Undo again: back to the first box (crop still on)`);
    }
    // ---- off: pixel-equal views, byte-equal data and saved files
    $("#btnCropToggle").click();
    await settle();
    const picOff = await viewCanvases(views);
    expect(!cropIsOn() && sameCanvas(picOff, picA), `crop off: the three views are pixel-equal to before the crop (${picA.map((p) => p.W + "×" + p.H).join(", ")} device pixels)`);
    expect(dataHashes() === hashA, `crop off: every file's voxels are byte-equal`);
    const saveOff = await savedMoved(g3, g1, downloads);
    expect(saveOff && saveOff.raw === saveA.raw && saveOff.data === saveA.data, `crop off: Save moved volume byte-equal too`);
    // Undo after off: the crop comes back
    cropUndo();
    await settle();
    expect(cropIsOn(), `Undo after Crop off turns the crop on again`);
    cropUndo();
    await settle();
    const picU = await viewCanvases(views);
    expect(!cropIsOn() && sameCanvas(picU, picA), `Undo of Crop on: no crop, the views pixel-equal to before`);

    // ---- the box follows each space: Register columns (g1 1 mm, g3 0.3 mm) and Merged
    cropToggle(true);
    // a box turned by 20° about z around the 0.3 mm file's centre (16 × 14 × 12 mm): its cut is a
    // polygon in every view, and it lies inside the part of the columns shown at Link zoom
    {
      const a = (20 * Math.PI) / 180;
      const R = [
        [Math.cos(a), -Math.sin(a), 0, 0],
        [Math.sin(a), Math.cos(a), 0, 0],
        [0, 0, 1, 0],
        [0, 0, 0, 1],
      ];
      const S = [
        [16, 0, 0, -8],
        [0, 14, 0, -7],
        [0, 0, 12, -6],
        [0, 0, 0, 1],
      ];
      const Tc = m4Identity();
      [4.15, 2.15, 1.15].forEach((x, r) => (Tc[r][3] = x));
      cropUI.M = m4Mul(Tc, m4Mul(R, S));
      cropChanged();
    }
    const letters = state.showOrientLetters;
    state.showOrientLetters = false; // the direction letters at the view edges would cover sampled pixels
    setRegisterLayout("columns");
    setWorkspaceMode("register");
    await settle();
    await settle();
    {
      let nOk = 0,
        nBad = 0,
        nIn = 0,
        nOut = 0;
      const B = m4Inv(cropUI.M);
      const list = [...regSpaceOf(g1).views, ...regSpaceOf(g3).views, ...regMergedSpace().views];
      const pics = await viewCanvases(list);
      list.forEach((cv, n) => {
        const sp = cv.space;
        const m = computeViewMetrics(cv);
        const poly = cropPolygon(cv, m);
        // the polygon's corners lie on the box surface, in world mm
        if (poly)
          for (const xy of poly.pts) {
            const q = cropVoxelOfScreen(cv, m, xy[0], xy[1]);
            const c = m4Apply(B, m4Apply(sp.P, q));
            const onFace = c.some((x) => Math.abs(x) < 1e-6 || Math.abs(x - 1) < 1e-6) && c.every((x) => x > -1e-6 && x < 1 + 1e-6);
            if (onFace) nOk++;
            else nBad++;
          }
        // pixels: outside the box in world → background; inside → not hidden by the crop
        const [Wv, Hv] = spaceSliceSize(sp, cv.axis);
        const P = pics[n];
        for (let u = 2; u < Wv; u += Math.max(1, Math.floor(Wv / 9)))
          for (let r = 2; r < Hv; r += Math.max(1, Math.floor(Hv / 9))) {
            const q = spaceUVToVoxel(sp, cv.axis, u, r, sp.cursor[cv.axis]);
            const c = m4Apply(B, m4Apply(sp.P, q));
            const margin = Math.min(...c.map((x) => Math.min(Math.abs(x), Math.abs(1 - x))));
            const inside = c.every((x) => x > 0 && x < 1);
            const [px, py] = slicePixelOf(cv, q);
            if (px < 0 || py < 0 || px >= P.W || py >= P.H) continue;
            const cu = spaceVoxelToUV(sp, cv.axis, ...sp.cursor);
            if (Math.abs(u - cu[0]) <= 1 || Math.abs(r - cu[1]) <= 1) continue; // the crosshair lines
            const got = P.px[py * P.W + px];
            if (margin < 0.02) continue; // within 2 % of a face: the edge line itself
            if (!inside) {
              nOut++;
              if (got !== FILL) nBad++;
            } else nIn++;
          }
      });
      expect(nOk > 12 && nBad === 0 && nOut > 20 && nIn > 20, `the box (turned 20°) follows each space: in the g1mm, g03mm and Merged columns the cut corners lie on the same world box (${nOk} corners), and ${nOut} sampled pixels outside it show the background (${nBad} wrong; ${nIn} inside)`);
    }
    // a drag in a column changes the one box (seen in the Display views too)
    {
      const cv = regSpaceOf(g3).views[2];
      const m = computeViewMetrics(cv);
      const poly = cropPolygon(cv, m);
      const rc = cv.canvas.getBoundingClientRect();
      const [cx, cy] = poly.centre;
      const M1 = m4Copy(cropUI.M);
      ptr(cv.canvas, "pointerdown", rc.left + cx, rc.top + cy);
      ptr(cv.canvas, "pointermove", rc.left + cx + 12, rc.top + cy);
      ptr(cv.canvas, "pointerup", rc.left + cx + 12, rc.top + cy);
      await settle();
      const dx = Math.hypot(...[0, 1, 2].map((r) => cropUI.M[r][3] - M1[r][3]));
      const want = (12 / m.scaleX) * 0.3;
      expect(Math.abs(dx - want) < 0.03, `moving the box in the g03mm column moves the one box by ${dx.toFixed(3)} mm (12 px at ${m.scaleX.toFixed(2)} px per 0.3 mm voxel = ${want.toFixed(3)} mm)`);
      cropUndo();
    }
    cropToggle(false);
    state.showOrientLetters = letters;
    setWorkspaceMode("display");
    await settle();
    expect(!cropIsOn() && dataHashes() === hashA, `crop off at the end; voxels still byte-equal`);
  };

  // ======================================================================================
  // #ui50b=<view>  states for the stage-B screenshots (shots50b.sh):
  //   grid (Display, 1 mm + 0.3 mm on the automatic grid), gridzoom (the same, zoomed on the 0.3 mm file),
  //   reg (Register, 3 volumes), merged=<blend|checker|two|flicker> (rC aligned by a landmark fit),
  //   lm (the landmark table with errors, tool K), crop (Display with the crop box)
  T.ui50b = async (arg) => {
    stubDialogs();
    window.downloadBlob = () => {};
    const [view, mode] = arg.split("=");
    dpSettings.viewGrid = "auto";
    if (view === "grid" || view === "gridzoom" || view === "crop") {
      const [g1, g3] = await openVols(["g1mm.nii.gz", "g03mm.nii.gz"]);
      g1.disp = { lutName: "gray", lutInvert: false, lutMin: 0, lutMax: 800, under: false, over: false };
      if (g3 === dispLayer) {
        Object.assign(state, { lutInvert: false, lutMin: 100, lutMax: 900, underTransparent: true, overTransparent: false });
        changeLUT("hot");
        captureDisp(g3);
      } else g3.disp = { lutName: "hot", lutInvert: false, lutMin: 100, lutMax: 900, under: true, over: false };
      setWorldCursor([4.15, 2.15, 1.15]);
      if (view === "gridzoom") for (const v of views) zoomView(v, 3, v.cssW / 2, v.cssH / 2);
      if (view === "crop") cropToggle(true);
      layersChanged();
      return settle();
    }
    const [A, B, C] = await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    setWorkspaceMode("register");
    await settle();
    if (view === "reg") {
      regSetMoving(C);
      return settle();
    }
    if (view === "rows") {
      // the reshape operation: top and bottom rows taller than the middle one (as by dragging the gaps)
      regSetMoving(C);
      regUI.rowW = [1.3, 0.6, 1.3];
      regApplyRowWeights();
      return settle();
    }
    if (view === "grid2") {
      setRegisterLayout("grid");
      return settle();
    }
    const doc = JSON.parse(await (await td("r_landmarks.json")).text());
    regSetMoving(C);
    lmLoadDoc(doc, { rA: A, rC: C }, view === "lm" ? 0.8 : 0);
    if (view === "merged") {
      lmUI.kind = "affine";
      lmChanged();
      lmApply();
      regUI.linkCross = true;
      regSetMergedMode(mode || "blend");
      if (mode === "flicker") regStopFlicker();
      regSetCursor(regSpaceOf(A), m4Apply(m4Inv(A.A), doc.landmarks[0].rA).map(Math.round));
      return settle();
    }
    if (view === "lm") {
      lmUI.kind = "rigid";
      leftSectionShown("lm", true);
      pickTool("landmark");
      lmUI.active = lmUI.list[0].id;
      lmGoTo(lmUI.list[0]);
      lmChanged();
      await settle();
      const sec = document.getElementById("sec_lm");
      if (sec) sec.scrollIntoView({ block: "start" });
      return settle();
    }
  };

  // ---- v5.0 stage B: the views keep their size and shape when something opens;
  //      a left-bar resize never squeezes a picture; the 2 x 2 layout can go back to Columns
  T.v50stable = async () => {
    stubDialogs();
    dpSettings.viewGrid = "auto";
    const [A, B, C] = await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    const rects = (sel) =>
      $$(sel)
        .map((c) => {
          const r = c.getBoundingClientRect();
          return [r.left, r.top, r.width, r.height].map((x) => x.toFixed(1)).join(",");
        })
        .join(" ");
    const regCells = () => rects("#regCols .dp-reg-cell");
    const dispCells = () => rects("#viewGrid .dp-view-pic");
    const centre = (el) => {
      const r = el.getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    };
    // every canvas's pixels = its box on screen x the device pixel ratio (no stretched picture)
    const unsqueezed = (vs) =>
      vs
        .filter((v) => v.canvas && v.canvas.clientWidth)
        .every((v) => {
          const d = maxDPR();
          return v.canvas.width === Math.round(v.canvas.clientWidth * d) && v.canvas.height === Math.round(v.canvas.clientHeight * d);
        });
    // drag the left bar's edge as a person does (pointer events on the resizer), checking each step after one frame
    async function dragLeftBar(dxs, vs) {
      const h = document.getElementById("leftBarResizer");
      const r = h.getBoundingClientRect();
      const x0 = r.left + r.width / 2,
        y0 = r.top + 200;
      const pe = (type, x) =>
        h.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y0, pointerId: 9, pointerType: "mouse", button: 0, buttons: type === "pointerup" ? 0 : 1, isPrimary: true }));
      pe("pointerdown", x0);
      let ok = 0;
      for (const dx of dxs) {
        pe("pointermove", x0 + dx);
        await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
        if (unsqueezed(vs())) ok++;
      }
      pe("pointerup", x0 + dxs[dxs.length - 1]);
      await settle();
      return ok;
    }
    async function stableUnder(name, cells, acts) {
      const bad = [];
      for (const [what, act] of acts) {
        const before = cells();
        await act();
        await settle();
        const after = cells();
        if (after !== before) {
          bad.push(what);
          out(`${name} / ${what}: ${before}  ->  ${after}`);
        }
      }
      expect(bad.length === 0, `${name}: the views keep their size and place when something opens or changes (${acts.length} actions${bad.length ? `; changed by: ${bad.join(", ")}` : ""})`);
    }
    // (v5.0c: folding a section never changes the workspace, so every section is tried)
    const sections = Object.keys(leftBar.open);
    const sectionActs = sections.flatMap((k) => [
      [`left section ${k} (1)`, () => toggleLeftSection(k)],
      [`left section ${k} (2)`, () => toggleLeftSection(k)],
    ]);

    // ---- Display
    setWorkspaceMode("display");
    await settle();
    const ax = document.getElementById("canvasAxial");
    await stableUnder("Display", dispCells, [
      [
        "pointer over a view",
        () => {
          const [x, y] = centre(ax);
          ptr(ax, "pointermove", x, y);
        },
      ],
      ["pointer leaves", () => ax.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false }))],
      ["fourth view: profile", () => switchFourthMode("profile")],
      ["fourth view: 3D", () => switchFourthMode("3d")],
      ...sectionActs,
      ["toast", () => showToast("a message")],
      ["crop on", () => cropToggle(true)],
      ["crop off", () => cropToggle(false)],
      ["tool ruler", () => pickTool("ruler")],
      ["tool tag", () => pickTool("tag")],
      ["tool crosshair", () => pickTool("cross")],
      ["Visualization file rB", () => setDispLayer(B)],
      ["Visualization file rA", () => setDispLayer(A)],
    ]);
    {
      const w0 = leftBar.width;
      const steps = [20, 50, 90, 140, 90, 30, -40, 0];
      const ok = await dragLeftBar(steps, () => views);
      expect(ok === steps.length && unsqueezed(views), `Display: while the left bar's edge is dragged, every view is redrawn at its new size, never stretched (${ok}/${steps.length} steps)`);
      setLeftBarWidth(w0, false);
      await settle();
    }

    // ---- Register, Columns
    setWorkspaceMode("register");
    await settle();
    await settle();
    expect(regActive() && regViews().length === 12, `Register columns: 3 volumes + Merged, 3 rows`);
    const heads = () => $$("#regCols .dp-reg-head").map((h) => h.getBoundingClientRect().height.toFixed(1));
    expect(new Set(heads()).size === 1, `the column heads have one height, so the rows line up across the columns (${heads().join(", ")} px)`);
    const vA = colViews(A)[0];
    const linkZoom = (on) => {
      const c = $("[data-reg-linkzoom]");
      c.checked = on;
      c.dispatchEvent(new Event("change", { bubbles: true }));
    };
    await stableUnder("Register", regCells, [
      [
        "pointer over a column",
        () => {
          const [x, y] = centre(vA.canvas);
          ptr(vA.canvas, "pointermove", x, y);
        },
      ],
      ["pointer leaves", () => vA.canvas.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false }))],
      ...REG_MERGED_MODES.map(([k]) => [`Merged ${k}`, () => regSetMergedMode(k)]),
      ["Merged blend", () => regSetMergedMode("blend")],
      ["colour popover", () => regOpenPop(B, $(`[data-reg-cbar="${B.id}"]`))],
      ["popover closed", () => regClosePop()],
      ["landmark tool (K)", () => keyDown("k")],
      ["K again", () => keyDown("k")],
      ...sectionActs,
      ["toast", () => showToast("a message")],
      ["crop on", () => cropToggle(true)],
      ["crop off", () => cropToggle(false)],
      ["moving rC", () => regSetMoving(C)],
      ["moving rB", () => regSetMoving(B)],
      ["Link zoom off", () => linkZoom(false)],
      ["Link zoom on", () => linkZoom(true)],
    ]);
    {
      const w0 = leftBar.width;
      const steps = [20, 50, 90, 140, 90, 30, -40, -60, 0];
      const ok = await dragLeftBar(steps, regViews);
      expect(ok === steps.length && unsqueezed(regViews()), `Register: while the left bar's edge is dragged, every column is redrawn at its new size, never squeezed (${ok}/${steps.length} steps)`);
      setLeftBarWidth(w0, false);
      await settle();
      // the picture keeps its shape: the same mm per pixel across and down
      const m = computeViewMetrics(vA);
      const sp = axisLengths(vA.space.P);
      const [ua, va] = sliceAxes(vA.axis);
      expect(Math.abs(m.scaleX / sp[ua] - m.scaleY / sp[va]) < 1e-9, `the picture keeps its shape (${(m.scaleX / sp[ua]).toFixed(4)} = ${(m.scaleY / sp[va]).toFixed(4)} px per mm)`);
    }
    // ---- the rows: the gap between two rows is dragged (the reshape operation); double-click = equal rows
    {
      const colA = vA.canvas.closest(".dp-reg-col");
      const cellsOf = (col) => [...col.querySelectorAll(":scope > .dp-reg-cell")].map((c) => c.getBoundingClientRect());
      const before = cellsOf(colA);
      const yGap = (before[0].bottom + before[1].top) / 2,
        xGap = before[0].left + before[0].width / 2;
      const pe = (type, y) =>
        colA.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: xGap, clientY: y, pointerId: 11, pointerType: "mouse", button: 0, buttons: type === "pointerup" ? 0 : 1, isPrimary: true }));
      pe("pointermove", yGap);
      const cur = colA.style.cursor;
      pe("pointerdown", yGap);
      for (const dy of [10, 25, 40]) {
        pe("pointermove", yGap + dy);
        await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
      }
      pe("pointerup", yGap + 40);
      await settle();
      const after = cellsOf(colA);
      const d0 = after[0].height - before[0].height,
        d1 = after[1].height - before[1].height,
        d2 = after[2].height - before[2].height;
      expect(cur === "row-resize" && Math.abs(d0 - 40) < 1.5 && Math.abs(d1 + 40) < 1.5 && Math.abs(d2) < 0.5, `dragging the gap below the first row by 40 px: first row ${d0.toFixed(1)} px, second ${d1.toFixed(1)} px, third ${d2.toFixed(1)} px (cursor ${cur})`);
      const rowsAlike = $$("#regCols .dp-reg-col").every((col) => cellsOf(col).every((r, k) => Math.abs(r.top - after[k].top) < 0.5 && Math.abs(r.height - after[k].height) < 0.5));
      expect(rowsAlike && unsqueezed(regViews()), `every column has the same rows, each picture redrawn at its size`);
      await stableUnder("Register (rows reshaped)", regCells, [
        [
          "pointer over a column",
          () => {
            const [x, y] = centre(vA.canvas);
            ptr(vA.canvas, "pointermove", x, y);
          },
        ],
        ["Merged checker", () => regSetMergedMode("checker")],
        ["Merged blend", () => regSetMergedMode("blend")],
        ["target rB", () => regSetTarget(B)],
        ["target rA", () => regSetTarget(A)],
      ]);
      const col2 = colViews(A)[0].canvas.closest(".dp-reg-col");
      const g2 = cellsOf(col2);
      col2.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: xGap, clientY: (g2[0].bottom + g2[1].top) / 2 }));
      await settle();
      const reset = cellsOf(colViews(A)[0].canvas.closest(".dp-reg-col"));
      expect(reset.every((r, k) => Math.abs(r.height - before[k].height) < 0.5), `double-click on the gap: equal rows again`);
    }
    // ---- the layout switch stays reachable in 2 x 2
    setRegisterLayout("grid");
    await settle();
    const back = $$('[data-reg-layout="columns"]').find((b) => b.offsetParent !== null);
    expect(!!back, `2 x 2: the Columns button is still on screen`);
    if (back) back.click();
    await settle();
    expect(regUI.layout === "columns" && regActive(), `a click on it goes back to the columns`);
    // the page around the views is the same in Display, Register Columns and Register 2 x 2
    // v5.0d (stage D, WP6, adapted older check): in the Mouse layout the tool strip is the rail of style D, a column
    // whose length follows the tools the workspace has; its corner and its width stay, its height is not compared
    const frameRects = () => {
      const rail = $("#toolStrip").getBoundingClientRect();
      const railText = document.body.classList.contains("dp-mouse") ? [rail.left, rail.top, rail.width].map((v) => v.toFixed(1)).join(",") : rects("#toolStrip");
      return `${railText} ${rects("#workspacePanel")}`;
    };
    const fCols = frameRects();
    setRegisterLayout("grid");
    await settle();
    const fGrid = frameRects();
    setRegisterLayout("columns");
    await settle();
    setWorkspaceMode("display");
    await settle();
    expect(!$$("[data-reg-layout]").some((b) => b.offsetParent !== null), `Display: no layout switch of Register on screen`);
    const fDisp = frameRects();
    expect(fCols === fGrid && fGrid === fDisp, `the tool strip and the work area keep their place in Display, Columns and 2 x 2 (${fCols} | ${fGrid} | ${fDisp})`);

    // ---- Display with a segmentation: labels, tools and the Objects drawer keep the views as they are
    openNewSegmentationDialog({});
    Object.assign(newSegUI, { name: "stable_seg", nameTouched: true, format: "nii.gz", autosave: 10, where: "browser" });
    await createSegmentationFromDialog();
    await sleep(300);
    await settle();
    expect(!!labelVolume, `a segmentation is open`);
    await stableUnder("Display with a segmentation", dispCells, [
      ...[1, 2, 3, 4, 5, 6, 0, 1].map((k) => [`label ${k}`, () => chooseLabel(k)]),
      ["tool brush", () => pickTool("brush")],
      ["tool eraser", () => pickTool("erase")],
      ["tool lasso", () => pickTool("poly")],
      ["tool crosshair", () => pickTool("cross")],
      ["labels hidden", () => toggleShowLabels()],
      ["labels shown", () => toggleShowLabels()],
      ["Objects drawer open", () => toggleObjectsDrawer()],
      ["Objects drawer closed", () => toggleObjectsDrawer()],
      [
        "pointer over a view",
        () => {
          const [x, y] = centre(ax);
          ptr(ax, "pointermove", x, y);
        },
      ],
      ["pointer leaves", () => ax.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false }))],
    ]);
  };

})();
