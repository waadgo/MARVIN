// v4.1 tests
//   #v41orient  files in other voxel orders (LIA, PSR, LAS, MINC, oblique) are shown in the
//               standard orientation, with the right letters and the same values as the RAS file
//   #v41ui      file slots, Files order, collapsible sections, resizable bar, tab outline,
//               plane names, − / + step buttons, the world-fixed view frame
//   #v41moved   Save moved volume (3 modes, RAS and non-RAS files), transform files and record
//   #v41seg     a segmentation on an LIA reference: written in the file's own voxel order,
//               closed, reopened and continued
//   #v41ipad    Save moved volume on an iPad (test_ipad.html): one share sheet with all files
// Files written by the page go to testout/v41/ (POST /upload) for check_v41.py.
(function () {
  const T = window.V4TESTS;
  const H = () => window.__T;
  const out = (s) => H().out(s);
  const expect = (c, w) => H().expect(c, w);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function td(name) {
    const r = await fetch(`/td/${encodeURIComponent(name)}`);
    if (!r.ok) throw new Error(`fetch ${name}: ${r.status}`);
    return new File([await r.blob()], name);
  }
  async function upload(rel, blob) {
    const r = await fetch(`/upload?name=${encodeURIComponent(rel)}`, { method: "POST", body: blob });
    if (!r.ok) throw new Error(`upload ${rel}: ${r.status}`);
  }
  const maxDiff = (A, B) => {
    let d = 0;
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(A[r][c] - B[r][c]));
    return d;
  };
  const rel = (L, R) => m4Mul(m4Inv(R.T), L.T);
  const sameArr = (a, b) => {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  };
  const toastText = () => document.getElementById("toastBanner").textContent;
  const realOf = (L, v) => L.realRange[0] + (v * (L.realRange[1] - L.realRange[0])) / 1000;
  const TEST_M = () => m4Mul(m4Translate([3.5, -2.25, 5]), m4AxisRotation([1, 2, 3], 7, [10, -5, 8]), m4AxisRotation([1, 0, 0], -4), m4Diag([1, 1.03, 1]));
  // view voxel n → [i, j, k]
  const ijkOf = (n) => [n % NX, Math.floor(n / NX) % NY, Math.floor(n / (NX * NY))];
  // pseudo-random view voxels (the same list for grids of the same size)
  function sampleVoxels(count) {
    const s = [];
    for (let q = 1; s.length < count && q < 1e6; q++) s.push(ijkOf(Math.floor((q * 2654435761) % (NX * NY * NZ))));
    return s;
  }
  // letters at the left, right, top and bottom of each view
  const lettersOf = (axis) => {
    const t = viewDirectionLetters(axis);
    return `${t.left} ${t.right} ${t.top} ${t.bottom}`;
  };
  const STD_LETTERS = ["P A S I", "L R S I", "L R A P"]; // sagittal, coronal, axial

  // ---------------- #v41orient ----------------
  T.v41orient = async () => {
    window.downloadBlob = () => {};
    window.confirm = () => true;
    const files = [
      ["ref.nii.gz", "RAS"],
      ["ref_LIA.nii.gz", "LIA"],
      ["ref_PSR.nii.gz", "PSR"],
      // MINC names its axes (xspace, yspace, zspace): the file order is read by name, so the
      // P-S-R stored copy is x→R, y→P (negative step), z→S
      ["ref_PSR.mnc", "RPS"],
      ["ref_obl.nii.gz", "SPL"],
      ["mov_LAS.nii.gz", "LAS"],
    ];
    let base = null;
    for (const [name, code] of files) {
      const t0 = performance.now();
      await openFiles([{ file: await td(name), role: "volume", mode: "full" }], { replace: true });
      const L = anchorLayer;
      const o = orientOf(L);
      const fg = fileGridOf(L);
      out(`${name}: file ${fg.dims.join("x")} ${o.code} → shown ${L.dims.join("x")} (${((performance.now() - t0) / 1000).toFixed(2)} s)`);
      expect(o.code === code, `${name}: file axes read as ${o.code} (expected ${code})`);
      const letters = [0, 1, 2].map(lettersOf);
      expect(
        letters.every((s, a) => s === STD_LETTERS[a]),
        `${name}: standard orientation, letters left right top bottom: sagittal ${letters[0]} · coronal ${letters[1]} · axial ${letters[2]}`,
      );
      // every canonical axis points along +R, +A, +S (the largest component of each column)
      const ok = [0, 1, 2].every((a) => {
        const col = [0, 1, 2].map((r) => L.A[r][a]);
        let c = 0;
        for (let r = 1; r < 3; r++) if (Math.abs(col[r]) > Math.abs(col[c])) c = r;
        return c === a && col[a] > 0;
      });
      expect(ok, `${name}: memory axes x→R, y→A, z→S`);
      if (name === "ref_obl.nii.gz") expect(L.dims.join("x") === "90x100x72", `oblique 72x100x90 S-P-L file shown as ${L.dims.join("x")} (90x100x72 expected)`);
      // the same object as ref.nii.gz: identical grid and voxels in memory
      if (/^ref(_LIA|_PSR)?\.(nii\.gz|mnc)$/.test(name)) {
        const real = Float64Array.from(L.data, (v) => realOf(L, v * L.scale));
        if (!base) base = { dims: L.dims.slice(), A: L.A.map((r) => r.slice()), real };
        else {
          let d = 0;
          for (let n = 0; n < real.length; n++) d = Math.max(d, Math.abs(real[n] - base.real[n]));
          const dA = maxDiff(L.A, base.A);
          expect(L.dims.join("x") === base.dims.join("x") && dA < 1e-3 && d < 1e-3, `${name} = ref.nii.gz voxel for voxel in memory (grid ${L.dims.join("x")}, affine diff ${dA.toExponential(1)}, value diff ${d.toExponential(1)})`);
        }
      }
      // HUD world position of the cursor = canonical affine · cursor
      const c = state.cursor;
      const w = voxelToWorldMM(...c);
      expect(Math.hypot(...w.map((v, r) => v - m4Apply(L.A, c)[r])) < 1e-9, `${name}: status bar world position from the shown grid`);
      // probes for check_v41.py: canonical voxel, world mm, value (checked against nibabel)
      const probes = [];
      for (const [i, j, k] of sampleVoxels(400)) {
        const v = layerValueAt(L, i, j, k);
        if (v === null) continue;
        probes.push({ c: [i, j, k], w: m4Apply(L.A, [i, j, k]), v: realOf(L, v) });
      }
      await upload(`v41/orient/${name}.json`, new Blob([JSON.stringify({ name, code: o.code, dims: L.dims, nativeDims: fg.dims, probes })]));
    }
    // layers on non-RAS grids show the same values as their RAS twins
    const shown = {};
    for (const set of [
      ["ref.nii.gz", "mov.nii.gz", "mov_labels.nii.gz"],
      ["ref_LIA.nii.gz", "mov_LAS.nii.gz", "mov_labels_LAS.nii.gz"],
    ]) {
      await openFiles(
        [
          { file: await td(set[0]), role: "volume", mode: "full" },
          { file: await td(set[1]), role: "volume", mode: "full" },
          { file: await td(set[2]), role: "labels" },
        ],
        { replace: true },
      );
      const R = layers[0],
        L = layers[1],
        Lab = layers[2];
      alignSetMatrix(L, TEST_M(), "test matrix", "test");
      alignCopyTo(L, [Lab]);
      const vox = sampleVoxels(3000);
      shown[set[0]] = {
        mov: vox.map(([i, j, k]) => layerValueAt(L, i, j, k)).map((v) => (v === null ? null : realOf(L, v))),
        lab: vox.map(([i, j, k]) => layerValueAt(Lab, i, j, k)),
      };
    }
    const a = shown["ref.nii.gz"],
      b = shown["ref_LIA.nii.gz"];
    let dm = 0,
      nm = 0,
      lm = 0,
      nl = 0;
    for (let q = 0; q < a.mov.length; q++) {
      if ((a.mov[q] === null) !== (b.mov[q] === null)) dm = Infinity;
      else if (a.mov[q] !== null) {
        dm = Math.max(dm, Math.abs(a.mov[q] - b.mov[q]));
        nm++;
      }
      if (a.lab[q] !== b.lab[q]) lm++;
      if (a.lab[q]) nl++;
    }
    // the LIA / LAS headers are stored in float32 after reorienting: world positions differ by
    // ~3e-6 mm, which changes values at the object's edges by a few thousandths
    expect(nm > 500 && dm < 0.01, `moved LAS scan on the LIA view grid shows the same values as mov on ref (${nm} voxels, max diff ${dm.toExponential(1)})`);
    expect(nl > 100 && lm === 0, `moved LAS label map shows the same labels as the RAS one (${nl} labelled of ${a.lab.length}, ${lm} differ)`);
  };

  // ---------------- #v41ui ----------------
  T.v41ui = async () => {
    window.downloadBlob = () => {};
    window.confirm = () => true;
    const txt = document.body.textContent;
    expect(["Sagittal · YZ", "Coronal · XZ", "Axial · XY"].every((s) => txt.includes(s)), "views are named Sagittal · YZ, Coronal · XZ, Axial · XY");
    // tab outline: the active tab and the area under it share a contour
    const tab = document.getElementById("workspaceTab");
    const ts = getComputedStyle(tab);
    const after = getComputedStyle(document.getElementById("workspacePanel"), "::after");
    expect(ts.borderTopWidth === "2px" && ts.borderTopColor !== "rgba(0, 0, 0, 0)" && after.borderLeftWidth === "2px" && after.borderRightWidth === "2px", `active tab outlined (${ts.borderTopWidth} ${ts.borderTopColor}) and the workstation outlined (${after.borderLeftWidth})`);
    switchMainTab("instructions");
    const ins = document.getElementById("instructionsPanel");
    expect(document.getElementById("instructionsTab").getAttribute("aria-selected") === "true" && /inset/.test(getComputedStyle(ins).boxShadow) && ins.offsetHeight > 100, "Instructions tab: outlined tab and outlined panel");
    switchMainTab("workspace");

    // ---- slots and the Files list ----
    await openFiles([{ file: await td("ref.nii.gz"), role: "volume", mode: "full" }], { replace: true });
    await openFiles([{ file: await td("mov.nii.gz"), role: "volume", mode: "full" }]);
    await openFiles([
      { file: await td("mov_labels.nii.gz"), role: "labels" },
      { file: await td("mov_labels.lut.txt"), role: "lut" },
    ]);
    const R = layers.find((x) => x.name === "ref.nii.gz"),
      L = layers.find((x) => x.name === "mov.nii.gz"),
      Lab = layers.find((x) => x.name === "mov_labels.nii.gz");
    expect(R && L && Lab && anchorLayer === R, "three files open, the first one is the view grid");
    expect(layerSlot(R) === 1 && layerSlot(L) === 2 && layerSlot(Lab) === 3, `slots #${layerSlot(R)} #${layerSlot(L)} #${layerSlot(Lab)} in opening order`);
    // the File I/O "Open a volume" path adds a file too (it used to replace slot 1)
    await handleUniversalFileUpload(await td("ref_LIA.nii.gz"), "volume-add");
    const L4 = layers.find((x) => x.name === "ref_LIA.nii.gz");
    expect(layers.length === 4 && L4 && layerSlot(L4) === 4 && anchorLayer === R, `File I/O "Open a volume" adds the file as #${L4 && layerSlot(L4)} (the others stay)`);
    setLeftSection("files", true);
    renderLayersPanel();
    const rowIds = () => [...document.querySelectorAll("#layersPanelBody .dp-layer-row[data-layer]")].map((e) => e.dataset.layer).filter((x) => x !== "seg").map(Number);
    const order = rowIds();
    expect(order.join() === [L4, Lab, L, R].map((x) => x.id).join(), "Files list: the newest file at the top (drawn on top), the first at the bottom");
    expect(layers[layers.length - 1] === L4, "the file at the top of the list is drawn last (on top)");
    const firstSlot = document.querySelector("#layersPanelBody .dp-layer-row[data-layer] .dp-layer-slot");
    expect(firstSlot && firstSlot.textContent.trim() === "#4", `the top row shows its slot (${firstSlot && firstSlot.textContent})`);
    // ▼ on the top row: it goes under the next file and is drawn under it
    document.querySelector(`#layersPanelBody .dp-layer-row[data-layer="${L4.id}"] [data-act="down"]`).click();
    await sleep(100);
    renderLayersPanel();
    expect(rowIds().join() === [Lab, L4, L, R].map((x) => x.id).join() && layers.indexOf(L4) < layers.indexOf(Lab), "▼ moves a file down the list and under the file above it; slots stay");
    // (adapted in 5.0d, WP1c, decision D12: the number of a file is its place in the Files list, #1 = the
    // bottom row, so the file moved one row down gets the number of that place, #3. 5.0c kept the slot
    // a file got when it was opened, #4. The page's version is told by fileTag, which came with WP1c;
    // each version must give its own number, so the check is as strict as before on both)
    const slotsByPlace = typeof fileTag === "function";
    const slotWanted = slotsByPlace ? layers.indexOf(L4) + 1 : 4;
    expect(layerSlot(L4) === slotWanted, `${slotsByPlace ? "a file moved in the list gets the number of its new place" : "a file keeps its slot when moved in the list"} (#${layerSlot(L4)}, expected #${slotWanted})`);
    // visibility and opacity from the row
    document.querySelector(`#layersPanelBody .dp-layer-row[data-layer="${L.id}"] [data-act="vis"]`).click();
    expect(L.visible === false, "the eye button hides a file");
    document.querySelector(`#layersPanelBody .dp-layer-row[data-layer="${L.id}"] [data-act="vis"]`).click();
    renderLayersPanel();
    const op = document.querySelector(`#layersPanelBody .dp-layer-row[data-layer="${L.id}"] input[type=range]`);
    if (op) {
      op.value = "40";
      op.dispatchEvent(new Event("input", { bubbles: true }));
    }
    expect(L.visible === true && op && Math.abs(L.opacity - 0.4) < 1e-9, `the row slider sets the opacity (${L.opacity})`);
    removeLayer(L4);
    expect(layers.length === 3 && layerSlot(Lab) === 3, "closing a file frees its slot");

    // ---- sections ----
    const closed = (k) => document.getElementById(`sec_${k}`).classList.contains("dp-sec-closed");
    setLeftSection("files", false);
    expect(closed("files") && document.getElementById("secBody_files").offsetHeight === 0, "Files section collapses");
    document.querySelector("#sec_files .dp-sec-head").click();
    expect(!closed("files") && document.getElementById("secBody_files").offsetHeight > 50, "clicking its header opens it again");
    document.querySelector("#sec_vis .dp-sec-head").click();
    const visClosed = closed("vis");
    document.querySelector("#sec_vis .dp-sec-head").click();
    expect(visClosed && !closed("vis"), "Visualization section collapses and opens");
    selectLayer(L);
    // v5.0c (the 5.0c request list item 1): the workspace decides the sections; a header only folds / unfolds
    const shownSec = (k) => getComputedStyle(document.getElementById(`sec_${k}`)).display !== "none";
    setWorkspaceMode("register");
    expect(alignUI.open && alignUI.layer === L && alignUI.mode === "move" && !closed("xfm"), `Register starts hand alignment of mov (mode ${alignUI.mode}) with the Transform section unfolded`);
    expect(shownSec("xfm") && shownSec("lm") && !shownSec("seg"), "Register shows Transform and Landmarks, not Segmentation");
    expect(/mov\.nii\.gz/.test(document.getElementById("alignPanelBody").textContent), "the Transform section shows mov's transform");
    document.querySelector("#sec_xfm .dp-sec-head").click();
    expect(closed("xfm") && ui50.ws === "register" && alignUI.open && alignUI.mode === "move", `folding Transform only folds it: still Register, still Move (${ui50.ws}, ${alignUI.mode})`);
    document.querySelector("#sec_xfm .dp-sec-head").click();
    expect(!closed("xfm") && ui50.ws === "register", "unfolding it again: still Register");
    if (state.interactionMode === "paint") toggleInteractionMode();
    setWorkspaceMode("display");
    expect(!alignUI.open && alignUI.mode === "off" && ui50.ws === "display" && shownSec("seg") && !shownSec("xfm") && !shownSec("lm"), `Display: alignment stopped, Segmentation shown, Transform and Landmarks not (tool ${currentTool()})`);
    document.querySelector("#sec_seg .dp-sec-head").click();
    const segFolded = closed("seg") && ui50.ws === "display";
    document.querySelector("#sec_seg .dp-sec-head").click();
    expect(segFolded && !closed("seg") && ui50.ws === "display", "folding and unfolding Segmentation keeps Display");
    expect(/New segmentation/.test(document.getElementById("segSectionStatus").textContent), "Segmentation section offers New segmentation… in viewer mode");

    // ---- resizable bar ----
    const bar = document.getElementById("leftBar");
    const hnd = document.getElementById("leftBarResizer");
    setLeftBarWidth(300);
    await sleep(50);
    const w0 = bar.getBoundingClientRect().width;
    const r0 = hnd.getBoundingClientRect();
    const x0 = r0.left + r0.width / 2,
      y0 = r0.top + 100;
    const pe = (type, x) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, clientX: x, clientY: y0, pointerType: "mouse", isPrimary: true });
    // v5.0d (stage D, WP6, adapted older check): the bar is the dock at the right of the pictures, its handle is
    // at its left edge, so the drag goes left (5.0c: the bar was at the left, the drag went right)
    hnd.dispatchEvent(pe("pointerdown", x0));
    hnd.dispatchEvent(pe("pointermove", x0 - 40));
    hnd.dispatchEvent(pe("pointermove", x0 - 90));
    hnd.dispatchEvent(pe("pointerup", x0 - 90));
    await sleep(50);
    const w1 = bar.getBoundingClientRect().width;
    expect(Math.abs(w1 - w0 - 90) <= 2, `dragging the bar edge 90 px widens it (${w0.toFixed(0)} → ${w1.toFixed(0)} px)`);
    let kept = null;
    try {
      kept = JSON.parse(localStorage.getItem("marvin-leftbar"));
    } catch (err) {}
    expect(kept && kept.width === 390, `the width is kept in this browser (${kept && kept.width})`);
    setLeftBarWidth(9999);
    expect(leftBar.width === 560, "the width is limited to 560 px");
    hnd.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await sleep(50);
    // v5.0d (adapted older check): the default width is the dock's 292 px (LEFTBAR_DEFAULT; 5.0c: 320 px)
    expect(Math.abs(bar.getBoundingClientRect().width - LEFTBAR_DEFAULT) <= 2, `double-click resets the width (${bar.getBoundingClientRect().width.toFixed(0)} px)`);

    // ---- − / + step buttons: applied at once ----
    openAlignPanel(L);
    alignUI.step = 0.5;
    renderAlignPanel();
    await sleep(50);
    const p0 = { ...L.xfm.p };
    const T0 = m4Copy(L.T);
    const btn = (key, v) => document.querySelector(`#alignPanelBody [data-a="pstep"][data-p-key="${key}"][data-v="${v}"]`);
    expect(["tx", "ty", "tz", "rx", "ry", "rz", "sx"].every((k) => btn(k, 1) && btn(k, -1)), "− and + buttons next to every slider");
    btn("tx", 1).click();
    const moved = maxDiff(L.T, T0) > 0.4;
    expect(Math.abs(L.xfm.p.tx - (p0.tx + 0.5)) < 1e-9 && moved, `+ on x shift: ${p0.tx} → ${L.xfm.p.tx} mm, applied to the layer at once`);
    btn("rz", -1).dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
    expect(Math.abs(L.xfm.p.rz - (p0.rz - 5)) < 1e-9, `Shift + − on z rotation: ${p0.rz} → ${L.xfm.p.rz}° (10 steps)`);
    renderAlignPanel();
    btn("sx", 1).click();
    expect(Math.abs(Math.abs(L.xfm.p.sx) - 1.01) < 1e-9, `+ on x scale: ${L.xfm.p.sx}`);
    const sl = document.querySelector('#alignPanelBody input[type=range][data-p="ty"]');
    sl.value = "3";
    sl.dispatchEvent(new Event("input", { bubbles: true }));
    expect(L.xfm.p.ty === 3, "dragging a slider moves the layer while dragging (input event)");
    alignReset(L);

    // ---- world-fixed view frame ----
    closeAlignPanel();
    expect(!viewFrameFollowsScan() && maxDiff(anchorToWorld(), R.A) < 1e-12, "viewer mode: the views are fixed in the world (frame = ref's grid)");
    const LM0 = L.M.map((r) => r.slice());
    const vox = sampleVoxels(4000).filter(([i]) => i >= 2);
    const before = vox.map(([i, j, k]) => layerValueAt(R, i - 2, j, k));
    // move ref by exactly two voxels along its first axis
    const d = [0, 1, 2].map((r) => 2 * R.A[r][0]);
    alignSetMatrix(R, m4Translate(d), "two voxels", "test");
    expect(maxDiff(anchorToWorld(), R.A) < 1e-12 && R.fast === false, "moving the view-grid volume (ref, #1) keeps the frame and draws ref resampled");
    let diff = 0;
    vox.forEach(([i, j, k], q) => {
      const v = layerValueAt(R, i, j, k);
      if (v !== null && before[q] !== null) diff = Math.max(diff, Math.abs(v - before[q]));
    });
    expect(diff < 1e-6, `ref moves on screen by two voxels (max diff ${diff.toExponential(1)} at ${vox.length} voxels)`);
    expect(maxDiff(L.M, LM0) < 1e-12, "the other files stay where they are on screen");
    const c = [40, 50, 40];
    updateStatusHUD(...c);
    const hud = document.getElementById("hudIntensityT1").textContent;
    const want = layerRealText(R, layerValueAt(R, ...c));
    expect(hud === want && hud !== layerRealText(R, volumeT1[idx3D(...c)] * volumeScale), `status bar value follows the moved ref (${hud})`);
    // with a segmentation open the views follow ref (the labels live on its voxels)
    const toasts = [];
    const realToast = window.showToast;
    window.showToast = (m, ...rest) => (toasts.push(String(m)), realToast(m, ...rest));
    await History.createSegmentationProject({ name: "frame seg", format: "nii.gz", autosaveMin: 10 });
    await sleep(100);
    expect(viewFrameFollowsScan() && maxDiff(anchorToWorld(), m4Mul(R.T, R.A)) < 1e-12 && R.fast === true, "segmentation open: the views follow ref (frame = T · A, ref drawn unresampled)");
    const note = toasts.find((m) => /follow/.test(m));
    expect(!!note, `a note says so: ${(note || toasts.join(" | ")).slice(0, 120)}`);
    expect(/the views follow/.test(document.getElementById("segSectionStatus").textContent), "Segmentation section names the volume the views follow");
    await History.closeSegmentation({ quiet: true });
    await sleep(100);
    expect(!viewFrameFollowsScan() && maxDiff(anchorToWorld(), R.A) < 1e-12 && R.fast === false, "segmentation closed: back to the world-fixed frame");
    expect(toasts.some((m) => /back in the world frame/.test(m)), "a note says the views are back in the world frame");
    window.showToast = realToast;
    alignReset(R);
    expect(R.fast === true, "ref back at its file position: drawn unresampled again");
  };

  // ---------------- #v41moved ----------------
  T.v41moved = async () => {
    const downloads = [];
    window.downloadBlob = (blob, filename) => downloads.push({ blob, filename });
    window.confirm = () => true;
    for (const [set, refName, movName, labName] of [
      ["ras", "ref.nii.gz", "mov.nii.gz", "mov_labels.nii.gz"],
      ["lia", "ref_LIA.nii.gz", "mov_LAS.nii.gz", "mov_labels_LAS.nii.gz"],
    ]) {
      await openFiles(
        [
          { file: await td(refName), role: "volume", mode: "full" },
          { file: await td(movName), role: "volume", mode: "full" },
          { file: await td(labName), role: "labels" },
        ],
        { replace: true },
      );
      const R = layers[0],
        L = layers[1],
        Lab = layers[2];
      const M = TEST_M();
      alignSetMatrix(L, M, "test matrix", "test");
      alignCopyTo(L, [Lab]);
      const stemOf = (n) => n.replace(/\.(nii|mnc)(\.gz)?$/, "");
      const jobs = [
        [L, "ref", "nii.gz"],
        [L, "own", "nii.gz"],
        [L, "header", "nii.gz"],
        [Lab, "ref", "nii.gz"],
        [Lab, "header", "nii.gz"],
      ];
      if (set === "ras") jobs.push([L, "own", "mnc"]);
      for (const [X, mode, fmt] of jobs) {
        openSaveMovedDialog(X);
        await sleep(50);
        const u = saveMovedUI;
        expect(u.ref === R && (mode !== "ref" || u.mode === "ref"), `${set} ${X.name}: dialog opens with ${u.ref && u.ref.name} as reference, default "${u.mode}"`);
        const radio = document.querySelector(`#saveMovedModalBody input[name="smMode"][value="${mode}"]`);
        radio.click();
        radio.dispatchEvent(new Event("change", { bubbles: true }));
        if (fmt !== u.format) {
          const f = document.querySelector('#saveMovedModalBody select[data-m="format"]');
          f.value = fmt;
          f.dispatchEvent(new Event("change", { bubbles: true }));
        }
        u.dest = "download";
        const n0 = downloads.length;
        const name = movedOutName(u);
        document.querySelector('#saveMovedModalBody [data-m="go"]').click();
        const nf = 1 + 5; // volume + .xfm .lta _itk.txt .mat + .json
        const ok = await H().waitFor(() => downloads.length >= n0 + nf, 20000);
        const got = downloads.slice(n0).map((x) => x.filename);
        const stem = stemOf(name);
        const want = [name, `${stem}.xfm`, `${stem}.lta`, `${stem}_itk.txt`, `${stem}.mat`, `${stem}.json`];
        expect(ok && want.every((w) => got.includes(w)), `${set} ${mode}: ${got.join(", ")}`);
        for (const x of downloads.slice(n0)) await upload(`v41/moved/${set}/${x.filename}`, x.blob);
        const rec = JSON.parse(await downloads.slice(n0).find((x) => x.filename === `${stem}.json`).blob.text());
        expect(rec.source.original_file_changed === false && rec.source.file === X.fileName && maxDiff(rec.transform_moving_to_reference_world, M) < 1e-9, `${stem}.json: source ${rec.source.file} unchanged, matrix = M, mode "${rec.mode}"`);
        expect(X.xfm.log.some((e) => e.what === `saved moved volume ${name}`), "the save is in the layer's transform log");
      }
      const ev = History._sessionEvents().filter((e) => e.type === "moved-volume-saved");
      expect(ev.length >= jobs.length, `session log has ${ev.length} "moved-volume-saved" events`);
      // the in-memory layers did not change
      expect(maxDiff(rel(L, R), M) < 1e-12, "the moved layer keeps its transform after saving");
    }
    // a name that would replace the source is never the default
    expect(downloads.every((x) => !["mov.nii.gz", "mov_LAS.nii.gz", "mov_labels.nii.gz"].includes(x.filename)), "no written file has the source's name");
  };

  // ---------------- #v41ipad (test_ipad.html) ----------------
  T.v41ipad = async () => {
    window.downloadBlob = () => {};
    await openFiles(
      [
        { file: await td("ref.nii.gz"), role: "volume", mode: "full" },
        { file: await td("mov.nii.gz"), role: "volume", mode: "full" },
      ],
      { replace: true },
    );
    const L = layers[1];
    alignSetMatrix(L, TEST_M(), "test matrix", "test");
    openSaveMovedDialog(L);
    await sleep(50);
    const dests = movedDestinations();
    expect(IS_IPAD && dests.length === 1 && dests[0][0] === "download" && /Share sheet/.test(dests[0][1]), `iPad: the only destination is the share sheet (${dests.map((d) => d[1]).join(", ")})`);
    window.__shared.length = 0;
    document.querySelector('#saveMovedModalBody [data-m="go"]').click();
    const ok = await H().waitFor(() => window.__shared.length >= 6, 20000);
    expect(ok, `one share sheet with ${window.__shared.length} files: ${window.__shared.map((f) => f.name).join(", ")}`);
  };

  // ---------------- #v41seg ----------------
  async function listTree(dir, prefix = "") {
    const outl = [];
    for await (const [name, h] of dir.entries()) {
      if (h.kind === "directory") outl.push(...(await listTree(h, `${prefix}${name}/`)));
      else outl.push({ path: `${prefix}${name}`, h });
    }
    return outl.sort((a, b) => (a.path < b.path ? -1 : 1));
  }
  T.v41seg = async () => {
    const downloads = [];
    window.downloadBlob = (blob, filename) => downloads.push({ blob, filename });
    window.confirm = () => true;
    const root = await navigator.storage.getDirectory();
    await root.removeEntry("v41folder", { recursive: true }).catch(() => {});
    const dir = await root.getDirectoryHandle("v41folder", { create: true });
    const open = async () => {
      await openFiles(
        [
          { file: await td("ref_LIA.nii.gz"), role: "volume", mode: "full" },
          { file: await td("mov_LAS.nii.gz"), role: "volume", mode: "full" },
        ],
        { replace: true },
      );
      return { R: layers[0], L: layers[1] };
    };
    const { R, L } = await open();
    const M = TEST_M();
    alignSetMatrix(L, M, "test matrix", "test");
    openNewSegmentationDialog({});
    await sleep(200);
    Object.assign(newSegUI, { name: "LIA seg", nameTouched: true, format: "nii.gz", autosave: 10, where: "folder", folder: dir, start: "empty", lut: "current" });
    renderNewSegDialog();
    await createSegmentationFromDialog();
    const p = History.project;
    expect(!!p && labelVolume && labelVolume.length === 96 * 112 * 80, `segmentation on ref_LIA (shown ${NX}x${NY}x${NZ})`);
    if (!p) return;
    // an asymmetric block per label, so a flipped or swapped axis is caught
    const blocks = [
      [4, [10, 30], [20, 26], [5, 12]],
      [5, [60, 64], [70, 100], [30, 34]],
      [1035, [40, 44], [40, 44], [60, 75]],
    ];
    const probes = [];
    for (const [val, [i0, i1], [j0, j1], [k0, k1]] of blocks) {
      beginEdit(`block ${val}`);
      for (let k = k0; k < k1; k++)
        for (let j = j0; j < j1; j++)
          for (let i = i0; i < i1; i++) {
            setVoxel(i + NX * (j + NY * k), val);
            if ((i + j + k) % 7 === 0) probes.push({ c: [i, j, k], w: m4Apply(R.A, [i, j, k]), v: val });
          }
      commitEdit();
    }
    await History.snapshot("manual", "blocks");
    await sleep(800);
    const final = labelVolume.slice();
    // exports from the File menu: labels and the scan, in the file's own voxel order
    for (const [fmt, gz, target, n] of [
      ["nii", true, "labels", "export_labels.nii.gz"],
      ["mnc", false, "labels", "export_labels.mnc"],
      ["nii", true, "volume", "export_volume.nii.gz"],
    ]) {
      const { blob } = await buildExportBlob(fmt, gz, target);
      await upload(`v41/seg/${n}`, blob);
    }
    await upload("v41/seg/probes.json", new Blob([JSON.stringify({ probes, M })]));
    let files = await listTree(dir);
    for (const f of files) await upload(`v41/seg/folder/${f.path}`, await f.h.getFile());
    out(`project folder: ${files.map((f) => f.path).join(", ")}`);
    // close, reopen ref_LIA + mov_LAS, continue
    await History.closeSegmentation();
    const again = await open();
    const asked = await H().waitFor(() => document.querySelector('[data-act="b-continue"]'), 20000);
    expect(!!asked, "reopening ref_LIA offers the segmentation");
    if (asked) {
      document.querySelector('[data-act="b-continue"]').click();
      const ok = await H().waitFor(() => History.project && sameArr(labelVolume, final), 30000);
      expect(ok, "Continue restores the labels on the LIA grid exactly");
      expect(maxDiff(rel(again.L, again.R), M) < 1e-9, "Continue restores the transform of the LAS scan");
    }
    // the folder imported back: the project is already in this browser, so the folder is reconnected
    await History.closeSegmentation({ quiet: true });
    await open();
    const subH = await dir.getDirectoryHandle(History.slug("LIA seg"));
    await History.importProjectFolder(subH);
    await sleep(500);
    out(`folder import: ${toastText()}`);
  };
})();
