// v4.6 tests
//   #v46        while the Transform section is open the views are fixed in the world ("Transform
//               view"): every control (− / +, slider, typed number, arrow button, hand drag) moves
//               the selected file on screen, also the segmented volume, whose labels move with it;
//               painting pauses while the segmented volume is shown moved; closing Transform brings
//               back the painting view (the views follow the segmented volume, its move is kept);
//               with two files the moved one moves and the other stays. Checked on the canvas pixels.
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
  async function td(name) {
    const r = await fetch(`/td/${encodeURIComponent(name)}`);
    if (!r.ok) throw new Error(`fetch ${name}: ${r.status}`);
    return new File([await r.blob()], name);
  }
  const IDS = ["canvasSagittal", "canvasCoronal", "canvasAxial"];
  const grabOne = (id) => {
    const c = document.getElementById(id);
    return { w: c.width, h: c.height, d: c.getContext("2d").getImageData(0, 0, c.width, c.height).data };
  };
  const grab = () => IDS.map(grabOne);
  // pixels that differ by more than 2 colour levels (out of 255): the crosshair lines can be
  // redrawn 1 level apart, which nobody can see
  const changedOne = (a, b) => {
    if (a.w !== b.w || a.h !== b.h) return Infinity;
    let n = 0;
    for (let i = 0; i < a.d.length; i += 4)
      if (Math.abs(a.d[i] - b.d[i]) > 2 || Math.abs(a.d[i + 1] - b.d[i + 1]) > 2 || Math.abs(a.d[i + 2] - b.d[i + 2]) > 2) n++;
    return n;
  };
  // expected screen shift (canvas px, along screen-right) of what sits at view voxel c when
  // layer L is moved: it is drawn at view voxel inv(L.M) · c (coronal and axial: right = +i)
  const expectedShift = (q, L, c) => {
    const v = m4Apply(m4Inv(L.M), c);
    const m = computeViewMetrics(views[q]);
    const cv = document.getElementById(IDS[q]);
    return (v[0] - c[0]) * m.scaleX * (cv.width / cv.clientWidth);
  };
  // labels shown moved are resampled with nearest neighbour on the view grid: their edges snap to a voxel,
  // so their centre may be off by up to half a voxel (v5.0: the views are larger than in v4.6, 1 px was too tight)
  const labTol = (q) => {
    const m = computeViewMetrics(views[q]);
    const cv = document.getElementById(IDS[q]);
    return Math.max(1, 0.5 * m.scaleX * (cv.width / cv.clientWidth));
  };
  const changed = (a, b) => a.map((x, q) => changedOne(x, b[q]));
  // centroid (canvas px) of the pixels that pass a colour test: [x, y, count]
  const centroid = (g, test) => {
    let sx = 0,
      sy = 0,
      n = 0;
    for (let y = 0; y < g.h; y++)
      for (let x = 0; x < g.w; x++) {
        const i = 4 * (y * g.w + x);
        if (test(g.d[i], g.d[i + 1], g.d[i + 2])) {
          sx += x;
          sy += y;
          n++;
        }
      }
    return n ? [sx / n, sy / n, n] : [NaN, NaN, 0];
  };
  const isScan = (r, g, b) => r > 60 && r === g && g === b;
  let labRGB = [0, 0, 0];
  const isLab = (r, g, b) => r === labRGB[0] && g === labRGB[1] && b === labRGB[2];
  const f1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : String(v));
  const pstep = (key, dir = 1) => document.querySelector(`#alignPanelBody [data-a="pstep"][data-p-key="${key}"][data-v="${dir}"]`);
  const slider = (key, v) => {
    const sl = document.querySelector(`#alignPanelBody input[type=range][data-p="${key}"]`);
    sl.value = String(v);
    sl.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const typed = (key, v) => {
    const el = document.querySelector(`#alignPanelBody input[type=number][data-p="${key}"]`);
    el.value = String(v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const handDrag = (axis, dx) => {
    alignDragStart(axis, { shiftKey: false }, 100, 100);
    alignDragMove(axis, { shiftKey: false }, 100 + dx, 100);
    alignDragEnd(false);
  };
  const labelSum = () => {
    let s = 0;
    for (let n = 0; n < labelVolume.length; n++) s = (s + labelVolume[n] * ((n % 9973) + 1)) % 2147483647;
    return s;
  };
  const maxDiff = (A, B) => Math.max(...A.flatMap((r, i) => r.map((v, j) => Math.abs(v - B[i][j]))));
  async function newSeg(name) {
    openNewSegmentationDialog({});
    Object.assign(newSegUI, { name, nameTouched: true, format: "nii.gz", autosave: 10, where: "browser" });
    await createSegmentationFromDialog();
    await sleep(300);
  }
  // a 13-voxel cube of label 1 around a view-grid voxel
  function labelBlock(c) {
    beginEdit("test block");
    for (let k = c[2] - 6; k <= c[2] + 6; k++)
      for (let j = c[1] - 6; j <= c[1] + 6; j++) for (let i = c[0] - 6; i <= c[0] + 6; i++) setVoxel(idx3D(i, j, k), 1);
    commitEdit();
    markViewsDirty();
  }

  T.v46 = async () => {
    window.confirm = () => true;
    window.prompt = () => "";
    window.downloadBlob = () => {};
    const toasts = [];
    const realToast = window.showToast;
    window.showToast = (m, ...rest) => (toasts.push(String(m)), realToast(m, ...rest));
    expect(/^\d+\.\d+( stage [A-Z])? \(\d{4}-\d\d-\d\d\)$/.test(APP_VERSION) && (parseFloat(APP_VERSION) >= 4.6 || /^MARVIN v/.test(document.title)), `APP_VERSION is 4.6 or later (${APP_VERSION})`); // MARVIN 1.0: every MARVIN version (1.0 on) comes after DisplayPad 5.0d
    const badge = document.querySelector(".dp-copy");
    const bt = badge && badge.parentElement.textContent.replace(/\s+/g, " ").trim();
    expect(bt === `v${APP_VERSION.split(" ")[0]} · © 2026 Walter Adame Gonzalez`, `version badge: "${bt}"`);

    // ================= one scan, no segmentation =================
    await openFiles([{ file: await td("ref.nii.gz"), role: "volume", mode: "full" }], { replace: true });
    await settle();
    const R = layers.find((x) => x.name === "ref.nii.gz");
    openAlignPanel(R);
    await settle();
    const g0 = grab();
    const controls = [
      ["one + click on shift x", () => pstep("tx").click()],
      ["one − click on shift z", () => pstep("tz", -1).click()],
      ["slider shift y to 3 mm", () => slider("ty", 3)],
      ["typed 4 in shift z", () => typed("tz", 4)],
      ["arrow button →", () => document.querySelector('#alignPanelBody [data-a="nudge"][data-v="1,0,0"]').click()],
      ["hand drag on the axial view", () => handDrag(2, 40)],
    ];
    async function tryControls(tag, base) {
      for (const [what, act] of controls) {
        act();
        await settle();
        const c = changed(base, grab());
        expect(c.filter((n) => n > 300).length >= 2, `${tag}: ${what} moves the scan on screen (changed px ${c.join(" / ")})`);
        alignReset(R);
        await settle();
      }
      const back = changed(base, grab());
      expect(back.every((n) => n === 0), `${tag}: Reset brings back the first picture exactly (${back.join(" / ")})`);
    }
    await tryControls("no segmentation", g0);
    // reference: how far a 12 mm shift in x moves the scan on screen without a segmentation
    slider("tx", 12);
    await settle();
    const g12 = grab();
    const refShift = [1, 2].map((q) => centroid(g12[q], isScan)[0] - centroid(g0[q], isScan)[0]);
    expect(refShift.every((d) => Math.abs(d) > 5), `no segmentation: 12 mm moves the scan ${refShift.map(f1).join(" / ")} px (coronal / axial)`);
    alignReset(R);
    closeAlignPanel();
    await settle();

    // ================= one scan + segmentation (the case of the bug) =================
    // v5.0: Register (opened by Transform) hides the labels bar, so the views would grow; the
    // footer is kept the same height here, so that the pictures can be compared pixel by pixel
    const keepFooter = document.createElement("style");
    keepFooter.textContent = "#labelsBar{display:none!important}";
    document.head.appendChild(keepFooter);
    await settle();
    await newSeg("v46 seg");
    const C = state.cursor.slice();
    labelBlock(C);
    state.labelOpacity = 1;
    state.segOutline = false;
    const hex = labelTable.get(1).color;
    labRGB = [1, 3, 5].map((o) => parseInt(hex.slice(o, o + 2), 16));
    await settle();
    const sum0 = labelSum();
    const s0 = grab();
    expect(viewFrameFollowsScan() && R.fast, "segmentation open, Transform closed: painting view (the views follow ref)");
    expect(document.querySelector('#segSectionStatus [data-seg-frame="paint"]'), "Segmentation section: painting view");
    const lab0 = [1, 2].map((q) => centroid(s0[q], isLab));
    expect(lab0.every((c) => c[2] > 50), `the label block is on screen (${lab0.map((c) => c[2]).join(" / ")} px)`);

    toasts.length = 0;
    openAlignPanel(null);
    await settle();
    expect(alignUI.layer === R && !viewFrameFollowsScan(), "Transform opened on ref: the views are fixed in the world (Transform view)");
    const note = document.querySelector('#alignPanelBody [data-a="framenote"]');
    expect(note && /fixed in the world/.test(note.textContent) && /together with its labels/.test(note.textContent), `the Transform section says so: ${note ? note.textContent.slice(0, 90) : "(no note)"}`);
    expect(document.querySelector('#segSectionStatus [data-seg-frame="transform"]'), "Segmentation section: Transform is open");
    const p0 = grab();
    const c0 = changed(s0, p0);
    expect(c0.every((n) => n === 0), `opening Transform with ref not moved changes nothing on screen (${c0.join(" / ")})`);
    expect(!segmentationShownMoved() && !segEditBlocked(true), "not moved: painting is not paused");
    // painting still works with Transform open while ref is not moved (Align by hand: Off)
    alignSetMode("off");
    const far = [C[0], C[1], Math.min(NZ - 2, C[2] + 12)];
    const undo0 = state.undoStack.length;
    chooseLabel(2, true);
    paint3DBrushAt(...far, 2, false);
    commitEdit();
    expect(labelVolume[idx3D(...far)] === 2, "Transform open, ref not moved: the brush paints");
    performUndo();
    expect(labelVolume[idx3D(...far)] === 0 && state.undoStack.length === undo0 && labelSum() === sum0, "(undone)");
    alignSetMode("move");
    await settle();

    await tryControls("segmentation open", p0);
    // 12 mm: the scan moves as without a segmentation, and its labels move with it
    slider("tx", 12);
    await settle();
    const p12 = grab();
    expect(!R.fast && segmentationShownMoved(), "ref is shown moved (drawn through its matrix)");
    for (const q of [1, 2]) {
      const ds = centroid(p12[q], isScan)[0] - centroid(p0[q], isScan)[0];
      const dl = centroid(p12[q], isLab)[0] - centroid(p0[q], isLab)[0];
      const want = refShift[q - 1],
        exact = expectedShift(q, R, C);
      expect(Math.abs(ds - want) < 1.5, `${IDS[q]}: the scan moves ${f1(ds)} px, as without a segmentation (${f1(want)} px)`);
      expect(Math.abs(exact) > 5 && Math.abs(dl - exact) < labTol(q), `${IDS[q]}: its labels move ${f1(dl)} px (expected ${f1(exact)} ± ${f1(labTol(q))} px, half a voxel)`);
    }
    expect(labelSum() === sum0, "no label voxel changed by moving ref");
    // the label under the crosshair follows the moved labels
    const vMoved = m4Apply(m4Inv(R.M), C).map(Math.round);
    expect(segLabelAtView(...vMoved) === 1, `segLabelAtView at the moved block: ${segLabelAtView(...vMoved)}`);
    updateStatusHUD(...vMoved);
    const hudIn = document.getElementById("hudLabelVal").textContent;
    let vLeft = null;
    for (let i = C[0] - 6; i <= C[0] + 6 && !vLeft; i++) {
      const v = [i, C[1], C[2]];
      if (labelVolume[idx3D(...v)] === 1 && segLabelAtView(...v) === 0) vLeft = v;
    }
    let hudOut = "(no such voxel)";
    if (vLeft) {
      updateStatusHUD(...vLeft);
      hudOut = document.getElementById("hudLabelVal").textContent;
    }
    expect(/^1 /.test(hudIn) && hudOut === "0 (Bg)", `status bar label: "${hudIn}" on the moved block, "${hudOut}" where it was`);

    // (v5.0: the Oblique panel was removed, and its check with it)

    // painting pauses while ref is shown moved; edits that do not use the screen still work
    alignSetMode("off");
    toasts.length = 0;
    const undo1 = state.undoStack.length;
    paint3DBrushAt(...vMoved, 2, false);
    if (edit.active) commitEdit();
    executeFloodFill(...vMoved, 2, false);
    state.polyAxis = 2;
    state.polyPoints = [
      { u: 10, v: 10 },
      { u: 40, v: 10 },
      { u: 40, v: 40 },
    ];
    fillPolygonLasso(2, vMoved[2]);
    cloneActiveSliceMask(1);
    clearCurrentSliceLabels();
    // a Pencil stroke on the axial view
    selectTool("brush");
    if (state.interactionMode !== "paint") toggleInteractionMode();
    const cv = document.getElementById("canvasAxial");
    const pe = (type, fx) => {
      const r = cv.getBoundingClientRect();
      cv.dispatchEvent(
        new PointerEvent(type, { pointerId: 61, pointerType: "pen", isPrimary: true, clientX: r.left + fx * r.width, clientY: r.top + 0.5 * r.height, button: type === "pointermove" ? -1 : 0, buttons: type === "pointerup" ? 0 : 1, pressure: 0.5, bubbles: true, cancelable: true }),
      );
    };
    pe("pointerdown", 0.4);
    for (let t = 1; t <= 8; t++) pe("pointermove", 0.4 + 0.02 * t);
    pe("pointerup", 0.56);
    await settle();
    expect(labelSum() === sum0 && state.undoStack.length === undo1 && !edit.active, "shown moved: brush, fill, lasso, clone slice, clear slice and a Pencil stroke change no voxel");
    // (adapted in 5.0d, WP1c: a toast names a file with its number by place, "#1 ref.nii.gz"; the
    // optional "(#\d+ )?" = "#", one or more digits and a space, so the 5.0c text still matches)
    expect(toasts.some((m) => /^Painting is paused while (#\d+ )?ref\.nii\.gz is shown moved/.test(m)), `a message says why: ${(toasts.find((m) => /paused/.test(m)) || toasts.join(" | ")).slice(0, 110)}`);
    const n12 = relabelVoxels(1, 3, "test relabel");
    expect(n12 > 0 && labelVolume[idx3D(...C)] === 3, `relabel (not done through the screen) still works (${n12} voxels)`);
    performUndo();
    expect(labelSum() === sum0, "(undone)");
    alignSetMode("move");

    // closing Transform: the painting view comes back, the move is kept
    const w0 = voxelToWorldMM(...state.cursor);
    toasts.length = 0;
    closeAlignPanel();
    await settle();
    const w1 = voxelToWorldMM(...state.cursor);
    const sp = Math.max(...axisLengths(R.A));
    expect(viewFrameFollowsScan() && R.fast && R.xfm.p.tx === 12, `Transform closed: painting view again (ref unresampled), its move kept (shift x ${R.xfm.p.tx} mm)`);
    const msg = toasts.find((m) => /^Painting view/.test(m));
    // (adapted in 5.0d, WP1c: the file with its number, "#1 ref.nii.gz"; 5.0c's text still matches)
    expect(!!msg && /follow (#\d+ )?ref\.nii\.gz again/.test(msg) && /x \+12\.0 mm/.test(msg), `a message says so: ${(msg || toasts.join(" | ")).slice(0, 140)}`);
    const dw = Math.hypot(w1[0] - w0[0], w1[1] - w0[1], w1[2] - w0[2]);
    expect(dw <= sp, `the crosshair keeps its world position (${dw.toFixed(2)} mm, voxel ${sp.toFixed(2)} mm)`);
    const s1 = grab();
    const labC = centroid(s1[1], isLab);
    expect(Math.abs(labC[0] - lab0[0][0]) < 0.6 && Math.abs(labC[1] - lab0[0][1]) < 0.6, `painting view: the labels are drawn at the file position again (coronal ${f1(labC[0])} vs ${f1(lab0[0][0])} px)`);
    expect(!segEditBlocked(true), "painting is no longer paused");
    chooseLabel(2, true);
    paint3DBrushAt(...far, 2, false);
    commitEdit();
    expect(labelVolume[idx3D(...far)] === 2, "the brush paints the voxel under it again");
    performUndo();
    expect(labelSum() === sum0, "(undone)");
    expect(document.querySelector('#segSectionStatus [data-seg-frame="paint"]'), "Segmentation section: painting view");

    // opening Transform again shows the kept move at once
    openAlignPanel(R);
    await settle();
    const p12b = grab();
    const labB = centroid(p12b[1], isLab),
      labA = centroid(p12[1], isLab);
    expect(!viewFrameFollowsScan() && Math.abs(labB[0] - labA[0]) < 0.6, `Transform opened again: shown moved at once (labels at ${f1(labB[0])} px, before ${f1(labA[0])} px)`);

    // outline mode in the Transform view
    state.segOutline = true;
    markViewsDirty();
    await settle();
    const po = grab();
    const lo = centroid(po[1], isLab);
    expect(lo[2] > 0 && lo[2] < labA[2] && Math.abs(lo[0] - labA[0]) < 1.5, `outline mode: the outline moves too (${lo[2]} px vs ${labA[2]} filled, x ${f1(lo[0])})`);
    state.segOutline = false;

    // the segmentation closed and opened while Transform is open: the view stays the Transform view
    await History.closeSegmentation({ quiet: true });
    await settle();
    expect(!viewFrameFollowsScan() && !R.fast, "segmentation closed with Transform open: still fixed in the world, ref still moved");
    await newSeg("v46 seg 2");
    await settle();
    expect(!viewFrameFollowsScan() && segmentationShownMoved(), "segmentation created with Transform open: Transform view, shown moved");
    await History.closeSegmentation({ quiet: true });
    closeAlignPanel();
    alignReset(R);
    await settle();
    expect(R.fast, "ref back at its file position");

    // ================= two scans + segmentation =================
    await openFiles([{ file: await td("mov.nii.gz"), role: "volume", mode: "full" }], {});
    await settle();
    const Mv = layers.find((x) => x.name === "mov.nii.gz");
    Mv.opacity = 0.5;
    await newSeg("v46 two");
    const C2 = state.cursor.slice();
    labelBlock(C2);
    await settle();
    openAlignPanel(null);
    await settle();
    expect(alignUI.layer === Mv && !viewFrameFollowsScan(), "two files: Transform picks mov, Transform view");
    const t0 = grab();
    const RM0 = R.M.map((r) => r.slice()),
      MM0 = Mv.M.map((r) => r.slice());
    const tl0 = centroid(t0[1], isLab);
    slider("tx", 12);
    await settle();
    const t1 = grab();
    const tl1 = centroid(t1[1], isLab);
    const tc = changed(t0, t1);
    expect(tc.every((n) => n > 300) && maxDiff(Mv.M, MM0) > 1e-3, `moving mov: mov moves on screen (${tc.join(" / ")} px)`);
    expect(maxDiff(R.M, RM0) < 1e-12 && Math.abs(tl1[0] - tl0[0]) < 0.01, "… ref and the labels stay where they are");
    alignReset(Mv);
    openAlignPanel(R);
    await settle();
    slider("tx", 12);
    await settle();
    const t2 = grab();
    const tl2 = centroid(t2[1], isLab);
    expect(maxDiff(Mv.M, MM0) < 1e-12, "moving ref: mov stays where it is (its screen matrix is unchanged)");
    const ex2 = expectedShift(1, R, C2);
    expect(Math.abs(ex2) > 5 && Math.abs(tl2[0] - tl0[0] - ex2) < labTol(1), `… ref's labels move with ref (${f1(tl2[0] - tl0[0])} px, expected ${f1(ex2)} ± ${f1(labTol(1))})`);
    closeAlignPanel();
    alignReset(R);
    await History.closeSegmentation({ quiet: true });

    // ================= Instructions =================
    const guide = document.getElementById("instructionsPanel").textContent.replace(/\s+/g, " ");
    expect(/Transform view and painting view/.test(guide) && /in Register the views are fixed in the world/.test(guide), "the Instructions explain the Transform view and the painting view");
    expect(!/Oblique/.test(guide), "v5.0: the Instructions no longer mention an Oblique panel");
    window.showToast = realToast;
  };
})();
