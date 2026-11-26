// v5.0c tests (the 5.0c request list: "Bugs and pending features after 5.0b release")
//   #v50c   item 1 (sections per workspace; a header click only folds), item 3 (Fine-tune by hand),
//           item 4 (one step record of transforms, landmarks and tag points, with Undo / Redo and
//           the Steps list; the page-wide Undo order with label edits), item 5 (pop-up tips say
//           whether an action can be undone), item 6 (open from a pasted list of full paths),
//           item 7 (Settings: volumes side by side in Register), item 8 (background voxels kept
//           by default), the Display .tag export (MINC-readable; TAGFILE / TAGPT lines are read
//           by check_v50.py, which runs MINC's transformtags on the file)
// Synthetic data only (testdata/ from mkdata50.py: rA, rB, rC and r_landmarks.json).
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
  async function td(name) {
    const r = await fetch(`/td/${encodeURIComponent(name)}`);
    if (!r.ok) throw new Error(`fetch ${name}: ${r.status}`);
    return new File([await r.blob()], name);
  }
  async function openVols(names, replace = true) {
    const items = [];
    for (const n of names) items.push({ file: await td(n), role: "volume", mode: "full" });
    await openFiles(items, { replace });
    await settle();
    return names.map((n) => layers.find((L) => L.fileName === n || L.name === n || L.name.startsWith(n.replace(/\.nii(\.gz)?$/, ""))));
  }
  function ptr(el, type, x, y, o = {}) {
    el.dispatchEvent(
      new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: o.id ?? 7, pointerType: "mouse", button: type === "pointermove" ? -1 : 0, buttons: type === "pointerup" ? 0 : 1, shiftKey: !!o.shift, isPrimary: true }),
    );
  }
  async function dragAcross(canvas, dx, o = {}) {
    const rc = canvas.getBoundingClientRect();
    const x0 = rc.left + rc.width / 2 + (o.x || 0),
      y0 = rc.top + rc.height / 2 + (o.y || 0);
    ptr(canvas, "pointerdown", x0, y0, { id: 9, shift: o.shift });
    for (let k = 1; k <= 4; k++) ptr(canvas, "pointermove", x0 + (dx * k) / 4, y0 + ((o.dy || 0) * k) / 4, { id: 9, shift: o.shift });
    ptr(canvas, "pointerup", x0 + dx, y0 + (o.dy || 0), { id: 9, shift: o.shift });
    await settle();
  }
  // landmarks of mkdata50.py's r_landmarks.json into lmUI (as tests_v50b.js does; noise added to all but rA)
  function lmLoadDoc(doc, layersByKey, noise = 0) {
    let seed = 12345;
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296 - 0.5) * 2;
    lmUI.list = [];
    lmUI.seq = 0;
    lmUI.active = null;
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
  const pStr = (L) => JSON.stringify(L.xfm.p);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const toastText = () => document.getElementById("toastBanner").textContent;
  const maxDiffM = (P, Q) => Math.max(...P.flatMap((r, i) => r.map((x, j) => Math.abs(x - Q[i][j]))));
  const copyM = (M) => M.map((r) => r.slice());
  function shown(el) {
    if (!el || !el.isConnected) return false;
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.visibility === "hidden" || cs.display === "none") return false;
    }
    return true;
  }
  function stubDialogs() {
    window.downloadBlob = (blob, name) => (T.lastDownload = { blob, name });
    window.confirm = () => true;
    window.prompt = () => "";
  }
  async function newSeg(name) {
    openNewSegmentationDialog({});
    Object.assign(newSegUI, { name, nameTouched: true, format: "nii.gz", autosave: 10, where: "browser" });
    await createSegmentationFromDialog();
    await sleep(300);
  }
  const labelSum = () => {
    if (!labelVolume) return 0;
    let s = 0;
    for (let n = 0; n < labelVolume.length; n++) s = (s + labelVolume[n] * ((n % 9973) + 1)) % 2147483647;
    return s;
  };
  // a key press as the page sees it (Ctrl+Z etc.)
  const key = (k, o = {}) => {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...o }));
    window.dispatchEvent(new KeyboardEvent("keyup", { key: k, bubbles: true }));
  };
  async function upload(rel, blob) {
    const r = await fetch(`/upload?name=${encodeURIComponent(rel)}`, { method: "POST", body: blob });
    if (!r.ok) throw new Error(`upload ${rel}: ${r.status}`);
    return `testout/${rel}`;
  }
  // a folder in the page's own storage (OPFS) with test files, like a folder picked on disk
  async function opfsFolder(name, files) {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(name, { recursive: true }).catch(() => {});
    const home = await root.getDirectoryHandle(name, { create: true });
    for (const [rel, src] of Object.entries(files)) {
      const parts = rel.split("/");
      let d = home;
      for (const sub of parts.slice(0, -1)) d = await d.getDirectoryHandle(sub, { create: true });
      const fh = await d.getFileHandle(parts[parts.length - 1], { create: true });
      const w = await fh.createWritable();
      await w.write(await td(src));
      await w.close();
    }
    return home;
  }
  const waitFor = async (cond, ms = 15000) => {
    const t0 = performance.now();
    while (!cond() && performance.now() - t0 < ms) await sleep(100);
    return cond();
  };
  const lastStep = () => recUI.steps[recUI.pos - 1] || null;
  const doneSteps = () => recUI.pos;

  T.v50c = async () => {
    stubDialogs();
    dpSettings.viewGrid = "auto";

    // =============== item 4 in Display: tag points and label edits, one Undo order ===============
    await openVols(["rA.nii.gz"]);
    await newSeg("v50c_seg");
    setWorkspaceMode("display");
    await settle();
    const n0 = recUI.steps.length;
    placeMarkerAtCursor();
    state.cursor = [state.cursor[0], state.cursor[1], state.cursor[2] + 3];
    placeMarkerAtCursor();
    await settle();
    expect(state.tagMarkers.length === 2 && recUI.steps.length === n0 + 2 && lastStep().area === "tags" && /placed/.test(lastStep().what), `two tag points placed = two steps in the record ("${lastStep() && recStepText(lastStep())}")`);
    const del = tagMenuItems(0).find((it) => it && it.label === "Delete");
    expect(del && /Undo brings it back/.test(del.tip || ""), `the tag menu's Delete says Undo brings it back ("${del && del.tip}")`);
    const tagTip = $('[data-tip^="Tag point"]');
    expect(tagTip && /Undo brings it back/.test(tagTip.dataset.tip), `the Tag point tool's tip says removing can be undone`);
    del.run();
    await settle();
    expect(state.tagMarkers.length === 1 && /removed/.test(lastStep().what), `Delete removes the tag point and is a step ("${recStepText(lastStep())}")`);
    // a label edit after the tag steps
    pickTool("brush");
    const s0 = labelSum();
    const cv = views[2].canvas;
    const rc = cv.getBoundingClientRect();
    const cx = rc.left + rc.width / 2,
      cy = rc.top + rc.height / 2;
    ptr(cv, "pointerdown", cx - 10, cy, { id: 21 });
    for (let k = 1; k <= 4; k++) ptr(cv, "pointermove", cx - 10 + 5 * k, cy, { id: 21 });
    ptr(cv, "pointerup", cx + 10, cy, { id: 21 });
    await settle();
    const s1 = labelSum();
    expect(s1 !== s0, "a brush stroke paints (a label edit)");
    expect(/label edit/.test($("#btnUndo").dataset.tip || ""), `the top-bar Undo names what it takes back: "${$("#btnUndo").dataset.tip}"`);
    key("z", { ctrlKey: true });
    await settle();
    expect(labelSum() === s0 && state.tagMarkers.length === 1, "Ctrl+Z 1: the label edit (the most recent) is taken back, the tag points stay");
    key("z", { ctrlKey: true });
    await settle();
    expect(state.tagMarkers.length === 2 && labelSum() === s0, "Ctrl+Z 2: the removed tag point comes back");
    key("z", { ctrlKey: true });
    await settle();
    expect(state.tagMarkers.length === 1, "Ctrl+Z 3: the second placed tag point goes away");
    key("y", { ctrlKey: true });
    await settle();
    expect(state.tagMarkers.length === 2 && labelSum() === s0, "Ctrl+Y 1: the second tag point is placed again");
    key("z", { ctrlKey: true, shiftKey: true });
    await settle();
    expect(state.tagMarkers.length === 1 && labelSum() === s0, "Ctrl+Shift+Z 2: it is removed again");
    key("y", { ctrlKey: true });
    await settle();
    expect(labelSum() === s1 && state.tagMarkers.length === 1, "Ctrl+Y 3: the label edit is done again (redo in the order of the undos)");
    // a new label edit: undone record steps can no longer be redone
    key("z", { ctrlKey: true });
    key("z", { ctrlKey: true });
    await settle();
    expect(recUI.pos < recUI.steps.length && state.redoStack.length === 1, "two undos: a tag step and a label edit wait for Redo");
    ptr(cv, "pointerdown", cx, cy + 12, { id: 22 });
    ptr(cv, "pointermove", cx + 6, cy + 12, { id: 22 });
    ptr(cv, "pointerup", cx + 6, cy + 12, { id: 22 });
    await settle();
    expect(recUI.pos === recUI.steps.length && state.redoStack.length === 0, "a new label edit drops both redo lists (one line of history)");
    key("z", { ctrlKey: true });
    await settle();
    // the Steps section is in Display too, with a row per step
    setLeftSection("rec", true);
    await settle();
    const rows = $$("#recPanelBody [data-rec-step]");
    expect(shown($("#sec_rec")) && rows.length === recUI.steps.length + 1 && /Tag points/.test($("#recPanelBody").textContent), `Display: the Steps section lists ${rows.length - 1} steps (+ Start)`);
    // a new scan: the tag steps of the old one are dropped
    const [A, B, C] = await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    await settle();
    expect(!recUI.steps.some((s) => s.area === "tags") && state.tagMarkers.length === 0, `a new scan: no tag steps left (${recUI.steps.length} steps)`);

    // =============== item 1: sections per workspace; a header click only folds ===============
    setWorkspaceMode("register");
    await settle();
    expect(shown($("#sec_xfm")) && shown($("#sec_lm")) && shown($("#sec_rec")) && !shown($("#sec_seg")), "Register: Transform, Landmarks and Steps are shown, Segmentation is not");
    const xfmHead = $("#sec_xfm .dp-sec-head");
    const xfmWas = leftBar.open.xfm;
    xfmHead.click();
    await settle();
    expect(ui50.ws === "register" && alignUI.open && leftBar.open.xfm === !xfmWas && shown($("#sec_xfm")), "a click on Transform's header only folds it: still Register, the Transform tools stay on");
    xfmHead.click();
    await settle();
    expect(ui50.ws === "register" && leftBar.open.xfm === xfmWas, "a second click unfolds it, still Register");
    setWorkspaceMode("display");
    await settle();
    expect(shown($("#sec_seg")) && !shown($("#sec_xfm")) && !shown($("#sec_lm")), "Display: Segmentation is shown, Transform and Landmarks are not");
    $("#sec_seg .dp-sec-head").click();
    await settle();
    $("#sec_seg .dp-sec-head").click();
    await settle();
    expect(ui50.ws === "display" && leftBar.open.seg, "folding and unfolding Segmentation stays in Display");
    setWorkspaceMode("register");
    await settle();

    // =============== item 4 in Register: landmarks, Apply, hand steps ===============
    key("k");
    await settle();
    const doc = JSON.parse(await (await td("r_landmarks.json")).text());
    lmLoadDoc(doc, { rA: A, rB: B, rC: C });
    regSetMoving(C);
    lmUI.kind = "affine";
    lmChanged();
    await settle();
    const T0 = copyM(C.T);
    const nLm = lmUI.list.length;
    lmUI.active = lmUI.list[0].id;
    lmDeleteActive();
    await settle();
    expect(lmUI.list.length === nLm - 1 && lastStep().area === "lm" && /removed/.test(lastStep().what), `removing a landmark is a step ("${recStepText(lastStep())}")`);
    $("#lmPanelBody [data-lm=undo]").click();
    await settle();
    expect(lmUI.list.length === nLm, "the Landmarks panel's Undo brings it back");
    $("#lmPanelBody [data-lm=redo]").click();
    await settle();
    expect(lmUI.list.length === nLm - 1, "its Redo removes it again");
    recUndo();
    await settle();
    expect(lmUI.list.length === nLm, "Undo once more: all landmarks");
    // Apply
    $("#lmPanelBody [data-lm=apply]").click();
    await settle();
    const TA = copyM(C.T);
    expect(maxDiffM(TA, T0) > 1e-3 && lastStep().area === "xfm" && lastStep().L === C && /landmark fit/.test(lastStep().what), `Apply is a step of rC ("${recStepText(lastStep())}")`);
    expect(recUI.pos === recUI.steps.length, "Apply after an Undo: the undone landmark step can no longer be redone");

    // =============== item 3: Fine-tune by hand ===============
    alignSetMode("off");
    pickTool("cross");
    await settle();
    $("#lmPanelBody [data-lm=fine]").click();
    await settle();
    expect(alignUI.open && alignUI.layer === C && currentTool() === "move" && leftBar.open.xfm, `Fine-tune by hand: Move on rC, Transform unfolded (tool ${currentTool()}, layer ${alignUI.layer && alignUI.layer.name})`);
    expect(/Merged/.test(toastText()), `its toast says where to drag ("${toastText().slice(0, 80)}")`);
    const merged = regViews().filter((v) => v.space.kind === "merged");
    expect(merged.length > 0 && shown(merged[0].canvas), "the Merged column is on screen");
    let nSteps = recUI.steps.length;
    let p0 = pStr(C);
    await dragAcross(merged[0].canvas, 40);
    expect(pStr(C) !== p0 && recUI.steps.length === nSteps + 1 && lastStep().what === "drag move", `a drag in Merged moves rC (one step "${recStepText(lastStep())}")`);
    const TM = copyM(C.T);
    // a drag in rC's own column does not move it; the toast points to Merged
    nSteps = recUI.steps.length;
    p0 = pStr(C);
    await dragAcross(regSpaceOf(C).views[0].canvas, 40);
    expect(pStr(C) === p0 && recUI.steps.length === nSteps && /Merged/.test(toastText()), `a drag in rC's own column moves nothing and says to drag in Merged ("${toastText().slice(0, 70)}")`);
    // a click without a move adds no step
    {
      const r = merged[0].canvas.getBoundingClientRect();
      ptr(merged[0].canvas, "pointerdown", r.left + r.width / 2, r.top + r.height / 2, { id: 9 });
      ptr(merged[0].canvas, "pointerup", r.left + r.width / 2, r.top + r.height / 2, { id: 9 });
      await settle();
    }
    expect(recUI.steps.length === nSteps && pStr(C) === p0, "a click in Merged without a move adds no step");
    // a cancelled drag puts rC back and adds no step
    {
      const r = merged[0].canvas.getBoundingClientRect();
      const x0 = r.left + r.width / 2,
        y0 = r.top + r.height / 2;
      ptr(merged[0].canvas, "pointerdown", x0, y0, { id: 9 });
      ptr(merged[0].canvas, "pointermove", x0 + 20, y0, { id: 9 });
      ptr(merged[0].canvas, "pointermove", x0 + 30, y0, { id: 9 });
      merged[0].canvas.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, cancelable: true, clientX: x0 + 30, clientY: y0, pointerId: 9, pointerType: "mouse", isPrimary: true }));
      await settle();
    }
    expect(recUI.steps.length === nSteps && pStr(C) === p0, "a cancelled drag puts rC back and adds no step");
    pickTool("rotate");
    await settle();
    await dragAcross(merged[0].canvas, 40, { y: -40 });
    expect(pStr(C) !== p0 && lastStep().what === "drag rotate", `Rotate: a drag in Merged turns rC ("${recStepText(lastStep())}")`);
    // slider moves within 0.8 s are one step
    nSteps = recUI.steps.length;
    const tx0 = C.xfm.p.tx;
    alignSetParam(C, "tx", tx0 + 1);
    alignSetParam(C, "tx", tx0 + 2);
    alignSetParam(C, "tx", tx0 + 3);
    await settle();
    expect(recUI.steps.length === nSteps + 1 && /shift x/.test(lastStep().what), `three quick slider moves = one step ("${recStepText(lastStep())}")`);
    const TS = copyM(C.T);
    // Ctrl+Z goes back through the slider, the rotation, the move and the Apply
    key("z", { ctrlKey: true });
    await settle();
    expect(Math.abs(C.xfm.p.tx - tx0) < 1e-12, "Ctrl+Z 1: the slider step is taken back as a whole");
    key("z", { ctrlKey: true });
    await settle();
    expect(maxDiffM(C.T, TM) < 1e-9, "Ctrl+Z 2: the rotation is taken back");
    key("z", { ctrlKey: true });
    await settle();
    expect(maxDiffM(C.T, TA) < 1e-9, "Ctrl+Z 3: the move is taken back (rC as after Apply)");
    key("z", { ctrlKey: true });
    await settle();
    expect(maxDiffM(C.T, T0) < 1e-9 && !lmFitApplied(lmComputeFit()), "Ctrl+Z 4: the Apply is taken back (rC as before, the table says Not applied)");
    // the Steps list: Start, then the last step
    setLeftSection("rec", true);
    await settle();
    const all = recUI.steps.length;
    $('#recPanelBody [data-rec-step="0"]').click();
    await settle();
    expect(recUI.pos === 0 && maxDiffM(C.T, T0) < 1e-9 && lmUI.list.length === nLm, "Steps ▸ Start: back to before the first step");
    $(`#recPanelBody [data-rec-step="${all}"]`).click();
    await settle();
    expect(recUI.pos === all && maxDiffM(C.T, TS) < 1e-9, "a click on the newest step: everything done again (rC as after the slider)");
    expect($$("#recPanelBody .dp-rec-undone").length === 0 && $$("#recPanelBody .dp-rec-here").length === 1, "the list marks where the page is, nothing undone");
    $(`#recPanelBody [data-rec-step="${all - 2}"]`).click();
    await settle();
    expect(recUI.pos === all - 2 && maxDiffM(C.T, TM) < 1e-9 && $$("#recPanelBody .dp-rec-undone").length === 2, "a click two steps back: rC as after the move, two steps dimmed");
    $(`#recPanelBody [data-rec-step="${all}"]`).click();
    await settle();
    const info = $("#alignPanelBody [data-a=undoinfo]") || $("[data-a=undoinfo]");
    expect(info && /all steps/.test(info.textContent), `the Transform panel counts the steps of the record ("${info && info.textContent}")`);

    // =============== item 5: pop-up tips of actions that cannot be undone ===============
    const lmDel = $("#lmPanelBody [data-lm=del]");
    expect(lmDel && /Undo brings it back/.test(lmDel.title), `a landmark's ✕ says Undo brings it back ("${lmDel && lmDel.title}")`);
    const fileItems = fileMenuItems(B).filter(Boolean);
    const rm = fileItems.find((it) => it.label === "Remove…");
    expect(rm && /Cannot be undone/.test(rm.tip || ""), `a file's Remove… says it cannot be undone ("${rm && rm.tip}")`);
    openCtxMenu(fileItems, 200, 200, "test");
    const rmBtn = $$("#ctxMenu button").find((b) => /Remove/.test(b.textContent));
    expect(rmBtn && /Cannot be undone/.test(rmBtn.title), "the menu shows that tip on the entry");
    closeCtxMenu();
    expect(/cannot be undone/i.test(($("#labelEditDelete") || {}).title || ""), "the label editor's Delete label says what cannot be undone");

    // =============== closing a file: its steps leave the record ===============
    removeLayer(C);
    await settle();
    const left = recUI.steps.filter(recStepValid);
    expect(!left.some((s) => s.L === C) && !$("#recPanelBody").textContent.includes("rC"), `after closing rC its steps are not listed (${left.length} left)`);
    recUndo({ quiet: true });
    expect(true, "Undo after closing rC runs without an error");

    // =============== item 7: volumes side by side in Register (Settings) ===============
    expect(dpSettings.regCols === 6 && regUI.maxCols === 6, `default: ${regUI.maxCols} volume columns side by side`);
    await openVols(["rC.nii.gz", "rB.nii.gz"], false);
    setWorkspaceMode("register");
    await settle();
    const nColsNow = regColumnLayers().length + 1;
    setSetting("regCols", 2);
    await settle();
    const box = $("#regCols");
    expect(regUI.maxCols === 2 && box.style.getPropertyValue("--reg-cols") === "2" && /More than 2 columns/.test($("#regBar").textContent), `Settings ▸ 2 side by side: Register shows 2 of ${nColsNow} columns and says the rest scroll`);
    openSettings();
    await settle();
    const rcIn = $("#setRegCols");
    expect(rcIn && rcIn.value === "2", "the Settings window shows the number");
    rcIn.value = "13";
    rcIn.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
    expect(dpSettings.regCols === 2, "13 is refused (1 to 12)");
    $("#setRegCols").value = "6";
    $("#setRegCols").dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
    expect(dpSettings.regCols === 6 && regUI.maxCols === 6 && box.style.getPropertyValue("--reg-cols") === String(Math.min(6, nColsNow)), "back to 6 in the Settings window");
    closeModal("settingsModal");

    // =============== item 8: background voxels kept by default ===============
    const added = layers.find((L) => L.name.startsWith("rB"));
    expect(added && added.disp.under === false, `a volume opened as a layer shows its voxels below Mmin (under = ${added && added.disp.under})`);
    setSetting("newBackground", "hide");
    const [cmp] = await (async () => {
      await openFiles([{ file: await td("rC.nii.gz"), role: "volume", mode: "compact" }], { replace: false, pct: [1, 99], ignoreZero: openUI.ignoreZero });
      await settle();
      return [layers.find((L) => L.compact)];
    })();
    expect(cmp && cmp.disp.under === true && cmp.compact && cmp.compact.ignoreZero === false, `Settings ▸ Transparent: the next one is see-through (5.0b); 8-bit range counted the zeros (ignoreZero ${cmp && cmp.compact && cmp.compact.ignoreZero})`);
    setSetting("newBackground", "keep");
    openFilesDialog();
    await settle();
    expect(openUI.ignoreZero === false && !$('#openFilesBody [data-f="zero"]').checked, "the Open dialog's ignore zeros (background) starts unticked");
    closeModal("openFilesModal");
    setSetting("openZeros", "ignore");
    openFilesDialog();
    await settle();
    expect(openUI.ignoreZero === true && $('#openFilesBody [data-f="zero"]').checked, "Settings ▸ Left out: it starts ticked");
    closeModal("openFilesModal");
    setSetting("openZeros", "keep");

    // =============== the Display .tag export: MINC-readable ===============
    setWorkspaceMode("display");
    await settle();
    state.tagMarkers = [];
    state.cursor = viewDims().map((n) => Math.floor(n / 2));
    placeMarkerAtCursor();
    state.cursor = [state.cursor[0] + 4, state.cursor[1] - 3, state.cursor[2] + 2];
    placeMarkerAtCursor();
    state.tagMarkers[1].name = 'with "quote" and \\ back';
    T.lastDownload = null;
    exportMniTagFile();
    const tagBlob = T.lastDownload && T.lastDownload.blob;
    const tagText = tagBlob ? await tagBlob.text() : "";
    const ptLines = tagText.split("\n").filter((l) => /^ -?\d/.test(l));
    expect(ptLines.length === 2 && ptLines.every((l) => /^ \S+ \S+ \S+ "[^"]*";?$/.test(l)), `each point line is x y z "label" (no weight / ids): ${JSON.stringify(ptLines[1])}`);
    const worlds = state.tagMarkers.map((m) => voxelToWorldMM(...m.ijk));
    if (tagBlob) {
      const rel = await upload("v50c/display_tags.tag", tagBlob);
      out(`TAGFILE ${rel}`);
      for (const w of worlds) out(`TAGPT ${w.map((v) => v.toFixed(6)).join(" ")}`);
    }
    const before = state.tagMarkers.map((m) => m.ijk.join(","));
    state.tagMarkers = [];
    importTagText(tagText);
    await settle();
    expect(state.tagMarkers.length === 2 && state.tagMarkers.map((m) => m.ijk.join(",")).join("|") === before.join("|"), "the page reads its own .tag back (same voxels)");

    // =============== item 6: open from a pasted list of full paths ===============
    const pl = parsePathList(`path\n/data/my scans/a.nii.gz\n/data/b.nii.gz, /data/c.nii.gz;"/data/with space/d.mnc"\tC:\\scans\\e.nii /data/f.nii /data/g.nii\nfile:///data/h.nii.gz\n/data/b.nii.gz`);
    expect(
      pl.paths.join("|") === "/data/my scans/a.nii.gz|/data/b.nii.gz|/data/c.nii.gz|/data/with space/d.mnc|C:\\scans\\e.nii|/data/f.nii|/data/g.nii|/data/h.nii.gz" && pl.skipped.length === 1,
      `the list is split at new lines, commas, semicolons, tabs and spaces before a new path; quotes and a space inside a path kept; file:// read; repeats and the header left out (${pl.paths.length} paths, ${pl.skipped.length} left out)`,
    );
    expect(commonParentOf(["/x/y/a.nii", "/x/y/z/b.nii"]) === "/x/y" && commonParentOf(["C:\\s\\a.nii", "C:\\S\\t\\b.nii"]) === "C:\\s" && commonParentOf(["/a.nii", "/b/c.nii"]) === "/", "the common parent folder of a list");
    const known = await opfsFolder("v50c_paths", { "sub 1/rA.nii.gz": "rA.nii.gz", "sub2/rA.nii.gz": "rA.nii.gz", "rB.nii.gz": "rB.nii.gz" });
    await History.setLocation(known, "/home/tester/v50c_paths");
    const other = await opfsFolder("v50c_other", { "deep/rC.nii.gz": "rC.nii.gz" });
    openFilesDialog();
    await settle();
    $('#openFilesBody [data-f="pathlist"]').click();
    await settle();
    const ta = $("#pathListText");
    expect(ta && shown(ta), "Open ▸ Paste a list of paths… shows a text box");
    ta.value = `/home/tester/v50c_paths/sub 1/rA.nii.gz\n"/home/tester/v50c_paths/sub2/rA.nii.gz", /home/tester/v50c_paths/rB.nii.gz /home/tester/v50c_paths/none.nii.gz\n/elsewhere/v50c_other/deep/rC.nii.gz`;
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    $('#openFilesBody [data-f="pathgo"]').click();
    await waitFor(() => /of 5 added/.test(pathUI.info));
    await settle();
    const pathRows = openUI.rows.filter((r) => r.path);
    expect(pathRows.length === 3 && pathRows.filter((r) => r.file.name === "rA.nii.gz").length === 2, `three files found in the known folder, the two rA.nii.gz of different folders both kept (${pathRows.map((r) => r.path).join(", ")})`);
    expect(/1 not opened/.test(pathUI.info) && /none\.nii\.gz: not found/.test(pathUI.info) && /1 in a folder MARVIN does not know/.test(pathUI.info), `the dialog reports what was not found ("${pathUI.info}")`);
    expect(pathUI.pending && pathUI.pending.parent === "/elsewhere/v50c_other/deep" && !!$("[data-pathlist-pending]"), `the path outside: the dialog names its folder (${pathUI.pending && pathUI.pending.parent})`);
    // the user picks that folder's parent: its name differs, so its full path is asked once
    window.prompt = () => "/elsewhere/v50c_other";
    await pathFolderPicked(other, pathUI.pending.parent);
    await settle();
    window.prompt = () => "";
    expect(openUI.rows.some((r) => r.path === "/elsewhere/v50c_other/deep/rC.nii.gz") && !pathUI.pending, "after picking the folder once, the last file is added too");
    // the title of a row is its full path
    const rowTitles = $$("#openFilesBody td[title]").map((t) => t.title);
    expect(rowTitles.includes("/home/tester/v50c_paths/sub 1/rA.nii.gz"), "each row shows its full path as its tip");
    // a .csv list (the same files): no repeats
    const nRows = openUI.rows.length;
    await readPathListFile(new File(["file\n/home/tester/v50c_paths/rB.nii.gz\n"], "list.csv"));
    await settle();
    expect(openUI.rows.length === nRows && /0 of 1 added \(1 already listed\)/.test(pathUI.info), `a .csv list is read the same way; a file already listed is not added twice ("${pathUI.info}")`);
    // without folder access (Safari, iPad): the chosen files are picked by name
    pathUI.pending = { paths: ["/x/rA.nii.gz", "/x/rZ.nii.gz"], parent: "/x" };
    openUI.rows = [];
    pathListFilesChosen([await td("rA.nii.gz"), await td("rB.nii.gz")]);
    await settle();
    expect(openUI.rows.length === 1 && openUI.rows[0].path === "/x/rA.nii.gz" && /1 of 2 chosen by name/.test(pathUI.info) && /1 chosen files are not in the list/.test(pathUI.info), `by name: rA taken, rB left out, rZ missing ("${pathUI.info}")`);
    // Open: the files of the list open as layers
    openUI.rows = [];
    pathUI.pending = null;
    ta.value = "/home/tester/v50c_paths/sub 1/rA.nii.gz /home/tester/v50c_paths/rB.nii.gz";
    $("#pathListText").value = ta.value;
    $("#pathListText").dispatchEvent(new Event("input", { bubbles: true }));
    $('#openFilesBody [data-f="pathgo"]').click();
    await waitFor(() => /2 of 2 added/.test(pathUI.info) && openUI.rows.every((r) => r.probe));
    const nLayers = layers.length;
    $('#openFilesBody [data-f="open"]').click();
    await waitFor(() => layers.length === nLayers + 2, 30000);
    expect(layers.length === nLayers + 2, `Open adds the two files of the list as layers (${layers.length - nLayers})`);
  };

  // #ui50c=steps: the screenshot state of the Steps list (shots50c.sh; the other ui50c states are in
  // tests_v50mesh.js): Register with rA, rB, rC, landmarks of rC with noise, a rename, Apply, a
  // keyboard nudge and a slider step; the Steps section open
  T.ui50c_steps = async () => {
    stubDialogs();
    dpSettings.viewGrid = "auto";
    regUI.layout = "columns";
    const [A, , C] = await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    setWorkspaceMode("register");
    await settle();
    regSetMoving(C);
    const doc = JSON.parse(await (await td("r_landmarks.json")).text());
    lmLoadDoc(doc, { rA: A, rC: C }, 0.8);
    lmPushUndo(`renamed ${lmUI.list[0].name} to corner`);
    lmUI.list[0].name = "corner";
    lmUI.kind = "rigid";
    lmChanged();
    lmApply();
    await settle();
    alignNudge(C, 2, 1.5, 0);
    await sleep(900);
    alignSetParam(C, "rz", C.xfm.p.rz + 2);
    await settle();
    leftSectionShown("rec", true);
    renderRecordPanel();
    await settle();
    const sec = document.getElementById("sec_rec");
    if (sec) sec.scrollIntoView({ block: "start" });
    return settle();
  };
})();
