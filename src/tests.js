// In-page tests for MNI DisplayPad. Selected with the URL hash: #basic, #big=<file>, #label=<scan>|<labels>
(function () {
  // log lines are posted one after the other so they arrive in order
  let postChain = Promise.resolve();
  // v5.0: a failed post is tried again (a lost line could hide a FAIL), and the page counts its own PASS / FAIL
  // lines so that the runner can see whether any line was lost (the COUNT line before DONE)
  const post = (s) =>
    (postChain = postChain.then(async () => {
      for (let t = 0; t < 4; t++) {
        try {
          const r = await fetch("/log", { method: "POST", body: String(s) });
          if (r.ok) return;
        } catch (e) {}
        await new Promise((r) => setTimeout(r, 250));
      }
    }));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const lines = [];
  const count = { pass: 0, fail: 0 };
  const out = (s) => {
    lines.push(s);
    if (/^PASS /.test(s)) count.pass++;
    else if (/^FAIL /.test(s)) count.fail++;
    post(s);
  };
  const expect = (cond, what) => out(`${cond ? "PASS" : "FAIL"} ${what}`);
  const waitFor = async (fn, ms = 20000) => {
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      try {
        if (fn()) return true;
      } catch (e) {}
      await sleep(50);
    }
    return false;
  };
  const fetchFile = async (name) => {
    const r = await fetch(`/data/${encodeURIComponent(name)}`);
    if (!r.ok) throw new Error(`fetch ${name}: ${r.status}`);
    const b = await r.blob();
    return new File([b], name);
  };
  const mem = () =>
    performance.memory ? `${(performance.memory.usedJSHeapSize / 1048576).toFixed(0)} MB heap` : "";
  window.__T = { out, expect, waitFor, sleep, mem }; // shared with tests_v4.js

  async function basic() {
    expect(labelTable.size >= 6, `label table has ${labelTable.size} labels`);
    expect(document.querySelectorAll("#quickBarStrip .dp-chip").length === 6, "quick bar shows 6 chips");
    // MARVIN 1.0 (LP3b, decision L4): 25 up to 5.0d; the Freeview maps Heat, GE color, NIH and PET were removed
    // (Jet and Turbo stay, now from Matplotlib and Google), so 21.
    expect(document.getElementById("selectLUT").options.length === 21, `LUT list has ${document.getElementById("selectLUT").options.length} palettes`);
    // palettes
    // MARVIN 1.0 (LP3b): jet and turbo replace the removed Freeview maps fs_ge and fs_jet
    for (const id of ["viridis", "magma", "jet", "turbo", "hot", "spectral", "cold"]) {
      changeLUT(id);
      const t = getLUT32(id, false);
      expect(t && t.length === 256 && t[255] !== t[0], `palette ${id} builds a 256-entry table`);
    }
    const v = evaluateLUT(1, "viridis");
    expect(Math.abs(v[0] - 253) <= 2 && Math.abs(v[1] - 231) <= 2, `viridis top colour ${v}`);
    changeLUT("gray");
    toggleLUTInvert();
    expect(state.lutInvert === true, "invert on");
    toggleLUTInvert();
    // labels
    putLabelDef({ id: 70000, name: "Big ID label", color: "#123456", visible: true, auto: false });
    chooseLabel(70000, true);
    beginEdit("test paint big id");
    setVoxel(10 + 64 * (10 + 64 * 10), 70000);
    commitEdit();
    expect(labelVolume instanceof Uint32Array && labelVolume[10 + 64 * (10 + 64 * 10)] === 70000, "label above 65535 upgrades to Uint32");
    performUndo();
    expect(labelVolume[10 + 64 * (10 + 64 * 10)] !== 70000, "undo restores");
    performRedo();
    expect(labelVolume[10 + 64 * (10 + 64 * 10)] === 70000, "redo re-applies");
    toggleQuickBarLabel(70000, true);
    expect(quickBarIds().includes(70000), "label added to quick bar");
    setQuickBarVisible(3);
    expect(document.getElementById("quickBarStrip").style.maxWidth === "288px", "quick bar width follows visible count");
    setQuickBarVisible(8);
    openLabelManager(false);
    expect(document.querySelectorAll("#labelManagerRows tr").length >= 7, `label manager lists ${document.querySelectorAll("#labelManagerRows tr").length} rows`);
    closeModal("labelManagerModal");
    openLabelEditor(null);
    expect(isModalOpen("labelEditModal"), "label editor opens");
    closeTopModal();
    // radial menu
    toggleRadialMenu();
    expect(radialMenu.open && document.querySelectorAll("#radialMenu .dp-radial-item").length === 8, "radial root has 8 items (v5.0: no Oblique View)");
    radialMenuHandleKey({ key: "f", code: "KeyF" });
    expect(document.querySelectorAll("#radialMenu .dp-radial-item").length === 11, "F opens Segmenting (11 items)");
    radialMenuHandleKey({ key: "Backspace" });
    radialMenuHandleKey({ key: "Escape" });
    expect(!radialMenu.open, "Esc closes the menu");
    // isosurface
    const r = buildLabelBinIsosurface(1);
    expect(r && r.faces > 100, `isosurface label 1: ${r && r.faces} faces, step ${r && r.step}`);
    // round trips
    for (const [f, gz] of [
      ["mnc", false],
      ["mnc", true],
      ["nii", false],
      ["nii", true],
    ]) {
      await runFormatRoundTripTest(f, gz);
      const s = document.getElementById("lblSelfTestStatus").textContent;
      expect(/^PASS/.test(s), `round trip ${f}${gz ? ".gz" : ""}: ${s}`);
    }
    // history
    await waitFor(() => History.storage !== "starting", 8000);
    out(`history storage = ${History.storage}; chip = ${document.getElementById("historyText").textContent}`);
    const p = History.project;
    expect(!p && /Demo/.test(document.getElementById("historyText").textContent), "demo phantom is not tracked (by design)");
    // journal codec self-test on real undo entries (list form and paged/mask form)
    const N = TOTAL_VOXELS;
    const eq = (x, y) => x.length === y.length && x.every((v, i) => v === y[i]);
    for (const [what, count, val] of [
      ["small", 700, 9],
      ["large", 120000, 4],
    ]) {
      const pre = new Uint32Array(labelVolume);
      beginEdit(`codec ${what}`);
      for (let q = 0, n = 3; q < count; q++, n = (n + 2) % N) setVoxel(n, val);
      commitEdit();
      const e = state.undoStack[state.undoStack.length - 1];
      const post = new Uint32Array(labelVolume);
      const fwd = pre.slice();
      History._applyOpBytes(History._encodeOp(e, "new"), fwd);
      const back = post.slice();
      History._applyOpBytes(History._encodeOp(e, "old"), back);
      expect(eq(fwd, post) && eq(back, pre), `journal codec (${what}, form ${e.form}, n ${e.n}) round-trips`);
    }
    History.openModal();
    await sleep(600);
    expect(/demo phantom is not tracked/.test(document.getElementById("historyModalBody").textContent), "Versions dialog explains the demo");
    closeModal("historyModal");
    // render stats
    out(`views: ${views.map((v) => v.canvasId + " " + (v.base ? v.base.width + "x" + v.base.height : "nobase")).join(", ")}`);
    out(`3D renderer: ${typeof threeRenderer !== "undefined" && threeRenderer ? "ok" : "none"}`);
  }

  async function big(name) {
    out(`loading ${name} … ${mem()}`);
    const f = await fetchFile(name);
    out(`fetched ${(f.size / 1048576).toFixed(1)} MB ${mem()}`);
    const t0 = performance.now();
    await loadNeuroFile(f, "volume", "T1");
    const dt = ((performance.now() - t0) / 1000).toFixed(1);
    out(`loaded in ${dt} s: dims ${state.volumeMeta.dims} (${TOTAL_VOXELS.toLocaleString()} voxels) range ${realRange.T1} labels=${labelVolume.constructor.name} ${mem()}`);
    expect(state.volumeMeta.filename === name, "workspace holds the new scan");
    await sleep(1500);
    // paint a stroke and undo (paged edit)
    const c = state.cursor;
    beginEdit("big test");
    let n0 = (c[2] * NY + c[1]) * NX;
    for (let n = 0; n < Math.min(NX * NY * 4, TOTAL_VOXELS); n++) setVoxel(n0 + n, 3);
    commitEdit();
    expect(labelVolume[n0 + 5] === 3, "big edit applied");
    performUndo();
    expect(labelVolume[n0 + 5] === 0, "big edit undone");
    performRedo();
    await waitFor(() => History.project && History.project.filename === name, 10000);
    out(`history: ${document.getElementById("historyText").textContent}`);
    await History.snapshot("manual", "big test version");
    out(`snapshot done ${mem()}`);
    const r = buildLabelBinIsosurface(3);
    out(`isosurface: ${r ? r.faces + " faces step " + r.step : "none"}`);
    // export round trip of labels through NIfTI
    await runFormatRoundTripTest("nii", true);
    out(`label round trip: ${document.getElementById("lblSelfTestStatus").textContent} ${mem()}`);
  }

  // Version history on a real scan: journal, named version, restore, restore-to-step, reopen + recover, ZIP export/import
  async function hist(name) {
    const chip = () => document.getElementById("historyText").textContent;
    const toast = () => document.getElementById("toastBanner").textContent;
    const same = (a, b) => {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
      return true;
    };
    const downloads = [];
    window.downloadBlob = (blob, filename) => downloads.push({ blob, filename }); // keep test files out of Downloads
    const f = await fetchFile(name);
    let t0 = performance.now();
    await loadNeuroFile(f, "volume", "T1");
    out(`loaded ${name} in ${((performance.now() - t0) / 1000).toFixed(1)} s: dims ${state.volumeMeta.dims} ${mem()}`);
    if (!(await waitFor(() => History.project && History.project.filename === name, 30000))) {
      const b = document.querySelector('[data-act="decide-new"]');
      if (b) b.click();
      await waitFor(() => History.project, 30000);
    }
    const p = History.project;
    expect(!!p, `project opened for the scan (${p && p.filename})`);
    if (!p) return;
    await waitFor(() => /^Saved/.test(chip()), 30000);
    out(`chip after open: ${chip()} · first version v${p.nextVersion - 1}`);
    const n0 = (state.cursor[2] * NY + state.cursor[1]) * NX;
    const seq0 = p.head.seq;
    const states = [labelVolume.slice()];
    for (const [k, val] of [
      [0, 2],
      [1, 3],
      [2, 4],
    ]) {
      beginEdit(`hist paint ${val}`);
      for (let n = 0; n < 20000; n++) setVoxel(n0 + k * 7000 + n, val);
      commitEdit();
      states.push(labelVolume.slice());
    }
    expect(p.head.seq === seq0 + 3, `3 edits journaled (head ${seq0} -> ${p.head.seq})`);
    out(`chip after edits: ${chip()}`);
    t0 = performance.now();
    const rec = await History.snapshot("manual", "T checkpoint");
    out(`named version v${rec && rec.num} in ${((performance.now() - t0) / 1000).toFixed(1)} s (${rec && rec.bytes} bytes, ${rec && rec.labelled} labelled voxels)`);
    expect(rec && rec.kind === "manual", "named version saved");
    const atCk = labelVolume.slice();
    beginEdit("hist erase 3");
    for (let n = 0; n < TOTAL_VOXELS; n++) if (labelVolume[n] === 3) setVoxel(n, 0);
    commitEdit();
    const afterErase = labelVolume.slice();
    History.openModal();
    await sleep(1000);
    const body = document.getElementById("historyModalBody").textContent;
    expect(/T checkpoint/.test(body), "Versions dialog lists the named version");
    expect(document.querySelectorAll('[data-act="restore-s"]').length >= 4, `journal rows: ${document.querySelectorAll('[data-act="restore-s"]').length}`);
    closeModal("historyModal");
    await History.restoreVersion(rec.num);
    expect(same(labelVolume, atCk), `restore v${rec.num} gives the checkpoint labels (${toast()})`);
    performUndo();
    expect(same(labelVolume, afterErase), "Undo after a restore returns to the state before it");
    await History.restoreToStep(seq0 + 1);
    expect(same(labelVolume, states[1]), `restore to edit ${seq0 + 1} = version + journal replay (${toast()})`);
    performUndo();
    expect(same(labelVolume, afterErase), "Undo again");
    // reopen the same scan: the app must offer to restore the annotations
    const final = labelVolume.slice();
    t0 = performance.now();
    await loadNeuroFile(await fetchFile(name), "volume", "T1");
    const asked = await waitFor(() => document.querySelector('[data-act="decide-restore"]'), 30000);
    expect(asked, `reopening the scan offers to restore (chip: ${chip()})`);
    expect(labelVolume.every((v) => v === 0) || !same(labelVolume, final), "labels start empty after reopening");
    if (asked) {
      document.querySelector('[data-act="decide-restore"]').click();
      const back = await waitFor(() => History.project && same(labelVolume, final), 30000);
      expect(back, `restored annotations equal the last state (${toast()})`);
      out(`reopen + restore: ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    }
    closeModal("historyModal");
    // ZIP export and import
    await History.exportZip();
    const z = downloads.find((d) => /\.zip$/.test(d.filename));
    expect(!!z, `project ZIP exported (${z && z.filename}, ${z && z.blob.size} bytes)`);
    if (z) {
      await History.importZip(new File([z.blob], z.filename));
      await sleep(1000);
      out(`import: ${toast()}`);
      const btn = document.querySelector('#historyModalBody [data-act="load-into"]');
      expect(!!btn, "imported project offers Load into this scan");
      if (btn) {
        beginEdit("hist wipe");
        for (let n = 0; n < TOTAL_VOXELS; n++) if (labelVolume[n]) setVoxel(n, 0);
        commitEdit();
        await sleep(300);
        document.querySelector('#historyModalBody [data-act="load-into"]').click();
        const ok = await waitFor(() => same(labelVolume, final), 30000);
        expect(ok, `labels loaded from the imported ZIP equal the last state (${toast()})`);
      }
    }
    out(`final chip: ${chip()} ${mem()}`);
  }

  // #load=file[@role[@slot]]|file2…  loads files in order and reports timing, geometry, memory, label counts
  async function loadMany(spec) {
    for (const item of spec.split("|")) {
      const [name, role = "volume", slot = "T1"] = item.split("@");
      const f = await fetchFile(name);
      const t0 = performance.now();
      await loadNeuroFile(f, role, role === "volume" ? slot : null);
      const dt = ((performance.now() - t0) / 1000).toFixed(1);
      const m = state.volumeMeta;
      if (role === "label") {
        let nz = 0;
        const ids = new Set();
        for (let n = 0; n < TOTAL_VOXELS; n++)
          if (labelVolume[n]) {
            nz++;
            if (ids.size < 5000) ids.add(labelVolume[n]);
          }
        out(`labels ${name} in ${dt} s: ${nz.toLocaleString()} labelled voxels, ${ids.size} IDs, ${labelVolume.constructor.name}, table ${labelTable.size} ${mem()}`);
        expect(nz > 0, "label file put labels on the grid");
      } else {
        out(`${slot} ${name} in ${dt} s: dims ${m.dims} range ${realRange[slot]} ${mem()}`);
        if (slot === "T1") {
          const vol = volumeT1, pts = [];
          for (let q = 1; pts.length < 8 && q < 4000; q++) {
            const n = Math.floor((q * 2654435761) % TOTAL_VOXELS);
            if (vol[n] > 50) pts.push([n % NX, Math.floor(n / NX) % NY, Math.floor(n / (NX * NY)), +displayToReal("T1", vol[n]).toPrecision(6)]);
          }
          out(`SAMPLES ${JSON.stringify({ name, dims: [NX, NY, NZ], affine: m.affine4x4, pts })}`);
        }
        expect(slot !== "T1" || m.filename === name, `${slot} loaded`);
      }
      await sleep(800);
    }
    out(`toast: ${document.getElementById("toastBanner").textContent}`);
    out(`history: ${document.getElementById("historyText").textContent}`);
  }

  // #ui=<view>: put the UI in a state for a screenshot (used with --screenshot)
  async function ui(view) {
    if (view === "radial") {
      toggleRadialMenu();
      radialMenuHandleKey({ key: "f", code: "KeyF" });
    } else if (view === "labels") openLabelManager(false);
    else if (view === "edit") openLabelEditor(1);
    else if (view === "palette") openPaletteModal();
    else if (view === "history") History.openModal();
    else if (view === "viridis") changeLUT("viridis");
    else if (view === "guide") {
      const b = [...document.querySelectorAll("button")].find((x) => /guide|help/i.test(x.title || x.textContent));
      if (b) b.click();
    }
  }

  // #autosave=<file>: an edit, then the clock jumps 11 min ahead: the 30 s timer must save an automatic version
  async function autosave(name) {
    await loadNeuroFile(await fetchFile(name), "volume", "T1");
    await waitFor(() => History.project && History.project.filename === name, 30000);
    const p = History.project;
    await waitFor(() => /^Saved/.test(document.getElementById("historyText").textContent), 30000);
    const v0 = p.nextVersion;
    beginEdit("autosave test");
    for (let n = 0; n < 5000; n++) setVoxel(1000 + n, 2);
    commitEdit();
    out(`chip after edit: ${document.getElementById("historyText").textContent}`);
    const realNow = Date.now.bind(Date);
    Date.now = () => realNow() + 11 * 60000;
    const t0 = performance.now();
    const ok = await waitFor(() => p.nextVersion > v0, 45000);
    Date.now = realNow;
    expect(ok, `automatic version saved ${((performance.now() - t0) / 1000).toFixed(0)} s after the clock passed 10 min (v${p.nextVersion - 1})`);
    await sleep(500);
    out(`chip: ${document.getElementById("historyText").textContent}`);
  }

  async function run() {
    await sleep(300);
    out(`UA ${navigator.userAgent}`);
    out(`boot log: ${JSON.stringify(window.__log)}`);
    const hash = decodeURIComponent(location.hash.slice(1));
    // v5.0 stage B: the suites written before it assume the Display grid of the first file and the
    // v4.6 Transform view in Register; the stage-B suites (v50grid, v50reg, v50lm) and the stage-B
    // screenshots (ui50b, and the 5.0c screenshots ui50c) use the new defaults
    if (!/^(v50(grid|reg|lm|stable)|ui50b|ui50c|v17|v17proc)$/.test(hash.split("=")[0])) {
      if (typeof dpSettings === "object" && dpSettings) dpSettings.viewGrid = "file";
      if (typeof regUI === "object") regUI.layout = "grid";
    }
    // v5.0d (stage D, WP6): the suites written before style D assume 5.0c's left bar with all its sections:
    // in style D that is the preset "Everything" (every card pinned in the dock, 34_canvasplus.js);
    // v50dui and v17/v17proc start from the layout of a new browser and test the real defaults.
    // (step 7) The column colour cards stay closed for these suites: 5.0c's column heads had none, so the
    // pictures keep the size those suites were written for.
    const suiteName = hash.split("=")[0];
    if (suiteName !== "v50dui" && suiteName !== "v17" && suiteName !== "v17proc" && hash !== "v11=launcher" && typeof dpcApplyPreset === "function") {
      dpcApplyPreset("everything", "both");
      dpcLayout.register.columnColour = false;
    }
    try {
      if (hash === "basic" || !hash) await basic();
      else if (hash.startsWith("big=")) await big(hash.slice(4));
      else if (hash.startsWith("hist=")) await hist(hash.slice(5));
      else if (hash.startsWith("load=")) await loadMany(hash.slice(5));
      else if (hash.startsWith("ui=")) await ui(hash.slice(3));
      else if (hash.startsWith("autosave=")) await autosave(hash.slice(9));
      else if (window.V4TESTS && V4TESTS[hash.split("=")[0]]) await V4TESTS[hash.split("=")[0]](hash.split("=").slice(1).join("="));
      else out(`FAIL unknown test ${hash}`);
    } catch (e) {
      out(`EXCEPTION ${e && e.stack}`);
    }
    out(`late log: ${JSON.stringify(window.__log)}`);
    out(`COUNT ${count.pass} pass, ${count.fail} fail (counted in the page)`);
    out("DONE");
    await postChain;
  }
  window.addEventListener("load", () => setTimeout(run, 100));
})();
