// v4 tests: layers + transforms (#v4xfm), files made by FreeSurfer tools (#v4xfmload),
// segmentation projects in a folder (#v4proj=nii.gz|mnc), 8-bit compact loading of a
// 500^3 volume (#v4big). Files the page writes are POSTed to /upload (saved in testout/)
// so FreeSurfer and MINC tools can check them afterwards.
(function () {
  const T = (window.V4TESTS = {});
  const H = () => window.__T;
  const out = (s) => H().out(s);
  const expect = (c, w) => H().expect(c, w);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const secs = (t0) => ((performance.now() - t0) / 1000).toFixed(2);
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
  const chip = () => document.getElementById("historyText").textContent;
  // the test matrix: rotation 7 deg about (1,2,3) through a point, 4 deg about x, 3 % stretch in y, shift
  const TEST_M = () => m4Mul(m4Translate([3.5, -2.25, 5]), m4AxisRotation([1, 2, 3], 7, [10, -5, 8]), m4AxisRotation([1, 0, 0], -4), m4Diag([1, 1.03, 1]));
  async function specBlob(spec, fmt) {
    return specToBlob(spec, fmt.startsWith("mnc") ? "mnc" : "nii", fmt.endsWith(".gz"));
  }
  function fillAll(spec) {
    const N = spec.dims[0] * spec.dims[1] * spec.dims[2];
    const a = new Float64Array(N);
    const chunk = 1 << 18;
    const tmp = new Float64Array(chunk);
    for (let s = 0; s < N; s += chunk) {
      const m = Math.min(chunk, N - s);
      spec.fill(s, m, tmp);
      a.set(tmp.subarray(0, m), s);
    }
    return a;
  }
  async function openRefMov(mode = "full") {
    await openFiles(
      [
        { file: await td("ref.nii.gz"), role: "volume", mode },
        { file: await td("mov.nii.gz"), role: "volume", mode },
      ],
      { replace: true },
    );
    const R = layers.find((x) => x.name === "ref.nii.gz"),
      L = layers.find((x) => x.name === "mov.nii.gz");
    return { R, L };
  }
  async function openLabelsLayer() {
    await openFiles([
      { file: await td("mov_labels.nii.gz"), role: "labels" },
      { file: await td("mov_labels.lut.txt"), role: "lut" },
    ]);
    return layers.find((x) => x.kind === "labels" && x.name === "mov_labels.nii.gz");
  }

  // ---------------- #v4xfm: layers, transforms, resampling ----------------
  T.v4xfm = async () => {
    window.downloadBlob = () => {};
    let t0 = performance.now();
    const { R, L } = await openRefMov();
    out(`opened ref + mov in ${secs(t0)} s`);
    expect(R && L && anchorLayer === R, "the first file (ref) is the view grid, mov is a layer");
    expect(labelVolume === null && !History.project, `viewer mode after opening: no segmentation (chip "${chip()}")`);
    expect(/Viewer/.test(chip()), "status chip says Viewer");
    expect(L && !L.fast && L.dims.join("x") === "80x80x64", `mov is resampled for display (other grid ${L && L.dims.join("x")})`);
    // display path = resample path, at identity
    const M = TEST_M();
    alignSetMatrix(L, M, "test matrix", "test");
    expect(maxDiff(rel(L, R), M) < 1e-12, `alignSetMatrix: layer matrix relative to ref = M (max diff ${maxDiff(rel(L, R), M).toExponential(1)})`);
    // values shown in the views (layerValueAt) equal the resampled file values
    const spec = resampleSpec(L, R, "linear");
    const res = fillAll(spec);
    let worst = 0,
      tested = 0;
    for (let q = 1; tested < 400 && q < 200000; q++) {
      const n = Math.floor((q * 2654435761) % (NX * NY * NZ));
      const i = n % NX,
        j = Math.floor(n / NX) % NY,
        k = Math.floor(n / (NX * NY));
      const v = layerValueAt(L, i, j, k);
      if (v === null) continue;
      const real = L.realRange[0] + (v * (L.realRange[1] - L.realRange[0])) / 1000;
      worst = Math.max(worst, Math.abs(real - res[n]));
      tested++;
    }
    expect(tested > 100 && worst < 0.05, `display value = resampled value at ${tested} voxels (max diff ${worst.toFixed(4)})`);
    // write every format; parse back; load back through the panel's loader
    for (const kind of ["xfm", "lta", "itk", "fsl"]) {
      const text = alignTransformText(L, R, kind);
      const name = alignFileName(L, R, kind);
      await upload(`xfm/${name}`, new Blob([text]));
      const r = parseTransformFile(name, new TextEncoder().encode(text), geomOf(L), geomOf(R));
      const d1 = maxDiff(r.M, M);
      alignReset(L);
      await loadTransformFile(new File([text], name), L, R);
      const d2 = maxDiff(rel(L, R), M);
      expect(d1 < 1e-6 && d2 < 1e-6, `${kind}: ${name} parses back (${d1.toExponential(1)}) and loads back (${d2.toExponential(1)})`);
    }
    // an .lta written the other way round (ref -> mov) is detected and inverted
    const back = writeLtaText(m4Inv(M), geomOf(R), geomOf(L), "reverse");
    alignReset(L);
    await loadTransformFile(new File([back], "ref_to_mov.lta"), L, R);
    expect(maxDiff(rel(L, R), M) < 1e-6 && /inverted/.test(toastText()), `reverse .lta is inverted (${toastText().slice(0, 90)})`);
    // undo / redo of transform steps
    alignReset(L);
    alignSetMatrix(L, M, "test matrix", "test");
    alignNudge(L, 2, 0, 0, 1.5);
    const afterNudge = rel(L, R);
    alignUndo(L);
    const u1 = maxDiff(rel(L, R), M);
    alignUndo(L, true);
    const u2 = maxDiff(rel(L, R), afterNudge);
    expect(u1 < 1e-9 && u2 < 1e-9 && maxDiff(afterNudge, M) > 0.5, `transform undo/redo (undo ${u1.toExponential(1)}, redo ${u2.toExponential(1)})`);
    alignUndo(L);
    // invert twice = same
    alignInvert(L);
    alignInvert(L);
    expect(maxDiff(rel(L, R), M) < 1e-9, "invert twice gives the matrix back");
    // resampled files for the CLI comparison
    for (const fmt of ["nii.gz", "mnc"]) {
      t0 = performance.now();
      const blob = await specBlob(resampleSpec(L, R, "linear"), fmt);
      await upload(`xfm/mov_in_ref_dp.${fmt}`, blob);
      out(`resampled mov -> ref grid (${fmt}) in ${secs(t0)} s, ${blob.size} bytes`);
    }
    // labels layer with its colour table, moved with the same transform
    const Lab = await openLabelsLayer();
    expect(!!Lab, "label map opened as a layer");
    if (!Lab) return;
    const d = Lab.lut.map.get(1035);
    expect(d && d.name === "ctx-lh-insula" && Lab.lut.map.size >= 6, `label map uses the LUT file (1035 = ${d && d.name}, ${Lab.lut.map.size} entries)`);
    expect(/rgb\(255, 192, 32\)|#ffc020/i.test(String(d && d.color)), `LUT colour of 1035: ${d && d.color}`);
    alignCopyTo(L, [Lab]);
    expect(maxDiff(rel(Lab, R), M) < 1e-12, "transform copied to the label layer");
    for (const fmt of ["nii.gz", "mnc"]) {
      const blob = await specBlob(resampleSpec(Lab, R, "nearest"), fmt);
      await upload(`xfm/mov_labels_in_ref_dp.${fmt}`, blob);
    }
    out(`commands:\n${alignCommands(L, R)}`);
    // the transform panel opens and shows the matrix
    openAlignPanel(L);
    await sleep(300);
    const body = document.getElementById("alignPanelBody").textContent;
    expect(/mov\.nii\.gz/.test(body) && /ref\.nii\.gz/.test(body), "Transform panel opens for mov with ref as reference");
    closeAlignPanel();
    // write the matrix itself for the CLI side
    await upload("xfm/M.json", new Blob([JSON.stringify(M)]));
  };

  // ---------------- #v4xfmload: transforms written by FreeSurfer / ANTs tools ----------------
  T.v4xfmload = async () => {
    window.downloadBlob = () => {};
    const { R, L } = await openRefMov();
    const r = await fetch("/td/M.json");
    const M = await r.json();
    for (const name of ["fs_mov_to_ref.lta", "fs_mov_to_ref.xfm", "fs_mov_to_ref_itk.txt", "fs_mov_to_ref.mat", "fs_ref_to_mov.lta"]) {
      alignReset(L);
      const f = await td(name).catch(() => null);
      if (!f) {
        out(`SKIP ${name} (not made)`);
        continue;
      }
      await loadTransformFile(f, L, R);
      const dd = maxDiff(rel(L, R), M);
      expect(dd < 1e-4, `${name} (made by lta_convert) loads as M (max diff ${dd.toExponential(1)}): ${toastText().slice(0, 80)}`);
    }
  };

  // ---------------- #v4proj=<format>: segmentation project in a folder ----------------
  async function listTree(dir, prefix = "") {
    const outl = [];
    for await (const [name, h] of dir.entries()) {
      if (h.kind === "directory") outl.push(...(await listTree(h, `${prefix}${name}/`)));
      else outl.push({ path: `${prefix}${name}`, h });
    }
    return outl.sort((a, b) => (a.path < b.path ? -1 : 1));
  }
  async function readBack(fileHandle, name) {
    const f = await fileHandle.getFile();
    const { labels } = await loadLabelArray(new File([f], name));
    return labels;
  }
  T.v4proj = async (fmt = "nii.gz") => {
    const downloads = [];
    window.downloadBlob = (blob, filename) => downloads.push({ blob, filename });
    window.confirm = () => true;
    const root = await navigator.storage.getDirectory();
    await root.removeEntry("scanfolder", { recursive: true }).catch(() => {});
    const dir = await root.getDirectoryHandle("scanfolder", { create: true });
    let t0 = performance.now();
    const { R, L } = await openRefMov();
    const M = TEST_M();
    alignSetMatrix(L, M, "test matrix", "test");
    // painting without a segmentation opens the dialog and changes nothing
    expect(requireSegmentation() === false && isModalOpen("newSegModal"), "painting in viewer mode opens New segmentation and paints nothing");
    closeModal("newSegModal");
    const Lab = await openLabelsLayer();
    alignCopyTo(L, [Lab]);
    // the dialog, filled as a user would
    openNewSegmentationDialog({});
    await sleep(200);
    expect(newSegUI.ref === R && newSegUI.name === "ref_seg", `dialog defaults: grid of ${newSegUI.ref && newSegUI.ref.name}, name ${newSegUI.name}`);
    Object.assign(newSegUI, { name: "Test seg", nameTouched: true, format: fmt, autosave: 1, where: "folder", folder: dir, start: "layer", fromLayer: Lab, lut: "layer" });
    renderNewSegDialog();
    const preview = [...document.querySelectorAll('#newSegModalBody [data-nsp="dir"]')].map((e) => e.textContent).join(" ");
    out(`dialog preview: ${preview}`);
    out(`session events before creating: ${History._sessionEvents().map((e) => e.type).join(",")}`);
    t0 = performance.now();
    await createSegmentationFromDialog();
    const p = History.project;
    out(`project events after creating: ${p && p.events.map((e) => e.type).join(",")}`);
    expect(!!p && p.name === "Test seg", `segmentation created in ${secs(t0)} s (${p && p.segFile})`);
    if (!p) return;
    expect(p.autosaveMin === 1 && History.autosaveMinutes() === 1, "autosave interval 1 min stored with the project");
    // initial labels = the label layer resampled (nearest) onto ref
    const exp = fillAll(resampleSpec(Lab, R, "nearest"));
    let same = labelVolume.length === exp.length;
    for (let n = 0; same && n < exp.length; n++) if (labelVolume[n] !== exp[n]) same = false;
    let nz = 0;
    for (let n = 0; n < labelVolume.length; n++) if (labelVolume[n]) nz++;
    expect(same && nz > 1000, `segmentation starts from the moved label map (${nz} labelled voxels, ${labelVolume.constructor.name})`);
    expect(labelTable.get(1035) && labelTable.get(1035).name === "ctx-lh-insula", "segmentation label table from the label layer's LUT");
    await sleep(500);
    let files = await listTree(dir);
    out(`folder after create: ${files.map((f) => f.path).join(", ")}`);
    const sub = History.slug("Test seg");
    const need = [`${sub}/${sub}.${fmt}`, `${sub}/${sub}.lut.txt`, `${sub}/history.jsonl`, `${sub}/project.json`, `${sub}/README.txt`];
    expect(need.every((n) => files.some((f) => f.path === n)), "project folder has labels, LUT, history.jsonl, project.json, README.txt");
    expect(files.some((f) => f.path.startsWith(`${sub}/versions/v0001_`) && f.path.endsWith(".labels.nii.gz")), "first version v0001 in versions/");
    // edits, a named version, the current labels file follows
    const c = [Math.floor(NX / 2), Math.floor(NY / 2), Math.floor(NZ / 2)];
    const n0 = c[0] + NX * (c[1] + NY * c[2]);
    chooseLabel(4, true);
    for (const [k, val] of [
      [0, 4],
      [1, 5],
      [2, 1035],
    ]) {
      beginEdit(`proj paint ${val}`);
      for (let n = 0; n < 3000; n++) setVoxel(n0 + k * 4000 + n, val);
      commitEdit();
    }
    expect(p.head.seq === 3, `3 edits journaled (seq ${p.head.seq})`);
    t0 = performance.now();
    const rec = await History.snapshot("manual", "T checkpoint");
    out(`named version v${rec && rec.num} in ${secs(t0)} s`);
    await sleep(800);
    files = await listTree(dir);
    const cur = files.find((f) => f.path === `${sub}/${sub}.${fmt}`);
    const back = cur && (await readBack(cur.h, `${sub}.${fmt}`));
    expect(sameArr(back, labelVolume), `current labels file ${sub}.${fmt} = the labels in memory (read back with the app's reader)`);
    const vers = files.filter((f) => /versions\/.*\.labels\.nii\.gz$/.test(f.path));
    const lastV = vers[vers.length - 1];
    const vback = lastV && (await readBack(lastV.h, "v.nii.gz"));
    expect(vers.length === 2 && sameArr(vback, labelVolume), `${vers.length} versions in versions/, the newest equals the labels`);
    // autosave every minute (the clock jumps 61 s)
    await History.setAutosaveMinutes(1);
    const v0 = p.nextVersion;
    beginEdit("autosave edit");
    for (let n = 0; n < 500; n++) setVoxel(n0 + 20000 + n, 5);
    commitEdit();
    const realNow = Date.now.bind(Date);
    Date.now = () => realNow() + 61000;
    t0 = performance.now();
    const auto = await H().waitFor(() => p.nextVersion > v0, 40000);
    Date.now = realNow;
    expect(auto, `automatic version ${secs(t0)} s after the clock passed 1 min (v${p.nextVersion - 1})`);
    expect((await History.setAutosaveMinutes(0.2)) === 1 && (await History.setAutosaveMinutes(45)) === 30, "autosave interval is kept between 1 and 30 min");
    await History.setAutosaveMinutes(10);
    // transform and resample go into the project folder
    await saveLayerTransform("lta", L, R);
    await saveLayerTransform("xfm", L, R);
    resampleUI.src = L;
    resampleUI.target = R;
    resampleUI.format = fmt;
    resampleUI.sidecar = true;
    await runResample();
    await sleep(1500);
    files = await listTree(dir);
    // MARVIN 1.4 (N1 A): extension-preserving unambiguous pair filenames
    expect(files.some((f) => f.path === `${sub}/transforms/mov_nii_gz_to_ref_nii_gz.lta`) && files.some((f) => f.path === `${sub}/transforms/mov_nii_gz_to_ref_nii_gz.xfm`), "transforms/ holds the saved .lta and .xfm");
    expect(files.some((f) => f.path === `${sub}/resampled/mov_nii_gz_to_ref_nii_gz_resampled.${fmt}`) && files.some((f) => f.path === `${sub}/resampled/mov_nii_gz_to_ref_nii_gz_resampled.json`), "resampled/ holds the file and its .json record");
    // close, reopen, continue
    const final = labelVolume.slice();
    out(`events before closing: ${p.events.map((e) => e.type).join(",")}`);
    await History.closeSegmentation();
    expect(labelVolume === null && !History.project && /Viewer/.test(chip()), `closed: back to viewer (${chip()})`);
    t0 = performance.now();
    const again = await openRefMov();
    const asked = await H().waitFor(() => document.querySelector('[data-act="b-continue"]'), 20000);
    expect(asked && /Segmentation found/.test(chip()), `reopening ref offers the segmentation (${chip()})`);
    expect(maxDiff(rel(again.L, again.R), m4Identity()) < 1e-12, "the reopened mov starts at its file position");
    if (asked) {
      document.querySelector('[data-act="b-continue"]').click();
      const ok = await H().waitFor(() => History.project && sameArr(labelVolume, final), 30000);
      expect(ok, `Continue restores the labels exactly (${secs(t0)} s)`);
      expect(maxDiff(rel(again.L, again.R), M) < 1e-9, `Continue restores the mov transform (${toastText().slice(0, 100)})`);
    }
    out(`events after continue: ${History.project && History.project.events.map((e) => e.type).join(",")}`);
    // history.jsonl tells the story
    await History.snapshot("manual", "before checks");
    await sleep(800);
    files = await listTree(dir);
    const hj = files.find((f) => f.path === `${sub}/history.jsonl`);
    const lines = (await (await hj.h.getFile()).text()).trim().split("\n").map((l) => JSON.parse(l));
    const types = new Set(lines.map((l) => l.type));
    out(`history.jsonl: ${lines.length} lines, types ${[...types].join(",")}`);
    for (const t of ["segmentation-created", "layer-added", "transform", "edit", "version", "transform-saved", "resample", "segmentation-closed", "segmentation-continued"])
      expect(types.has(t), `history.jsonl has "${t}" events`);
    const pj = JSON.parse(await (await files.find((f) => f.path === `${sub}/project.json`).h.getFile()).text());
    out(`project.json: format ${pj.format}, segmentationFile ${pj.segmentationFile}, layers ${JSON.stringify((pj.layers || []).map((x) => x.name))}`);
    expect(Array.isArray(pj.layers) && pj.layers.some((x) => x.name === "mov.nii.gz" && x.transform && maxDiff(m4Mul(m4Inv(pj.layers.find((y) => y.name === "ref.nii.gz").transform), x.transform), M) < 1e-9), "project.json records the mov transform");
    // ZIP export → import
    await History.exportZip();
    const z = downloads.find((dd) => /\.zip$/.test(dd.filename));
    expect(!!z, `ZIP exported (${z && z.filename}, ${z && z.blob.size} bytes)`);
    if (z) await upload(`proj_${fmt}/${z.filename}`, z.blob);
    // every folder file goes to testout/ for the FreeSurfer / MINC checks
    for (const f of files) await upload(`proj_${fmt}/${f.path}`, await f.h.getFile());
    // a segmentation on the grid of the moved scan (mov): its header is mov's header
    await History.closeSegmentation({ quiet: true });
    setAnchorLayer(again.L);
    expect(anchorLayer === again.L && NX === 80, `Use as view grid: views on mov's grid (${NX}x${NY}x${NZ})`);
    openNewSegmentationDialog({});
    Object.assign(newSegUI, { name: "mov seg", nameTouched: true, format: fmt, autosave: 5, where: "folder", folder: dir, start: "empty", lut: "current" });
    await createSegmentationFromDialog();
    const p2 = History.project;
    expect(p2 && p2.dims.join("x") === "80x80x64", `segmentation on mov's grid (${p2 && p2.dims.join("x")})`);
    beginEdit("mov paint");
    for (let n = 0; n < 2000; n++) setVoxel(40 + 80 * (40 + 80 * 30) + n, 2);
    commitEdit();
    await History.snapshot("manual", "mov version");
    await sleep(800);
    files = await listTree(dir);
    for (const f of files.filter((x) => x.path.startsWith(`${History.slug("mov seg")}/`))) await upload(`proj_${fmt}/${f.path}`, await f.h.getFile());
    out(`mov_seg files: ${files.filter((x) => x.path.startsWith(`${History.slug("mov seg")}/`)).map((x) => x.path).join(", ")}`);
    // creating a second project with the same name in the same folder never overwrites it
    await History.closeSegmentation({ quiet: true });
    let asked2 = "";
    window.confirm = (m) => ((asked2 = m), false);
    openNewSegmentationDialog({});
    Object.assign(newSegUI, { name: "mov seg", nameTouched: true, format: fmt, where: "folder", folder: dir, start: "empty" });
    await createSegmentationFromDialog();
    expect(/already holds a MARVIN segmentation/.test(asked2) && !History.project, "same name in the same folder: asks, does not overwrite");
    closeModal("newSegModal");
    window.confirm = () => true;
    // import the folder back (as on another computer): reconnects
    const subH = await dir.getDirectoryHandle(sub);
    await History.importProjectFolder(subH);
    await sleep(800);
    out(`folder import: ${toastText()}`);
  };

  // ---------------- #v4big=<file>: 8-bit compact vs full loading of a 500^3 volume ----------------
  T.v4big = async (name = "big500.nii.gz") => {
    window.downloadBlob = () => {};
    window.confirm = () => true;
    const f = await td(name);
    out(`fetched ${name}: ${(f.size / 1048576).toFixed(0)} MB ${H().mem()}`);
    const res = {};
    for (const mode of ["compact", "full"]) {
      if (History.project) await History.closeSegmentation({ quiet: true });
      const t0 = performance.now();
      await openFiles([{ file: f, role: "volume", mode }], { replace: true });
      const L = anchorLayer;
      const dt = secs(t0);
      res[mode] = { L, dt, fp: L.fingerprint, range: L.realRange.slice(), bytes: L.data.byteLength, type: L.data.constructor.name };
      out(`${mode}: ${dt} s, ${L.data.constructor.name} ${(L.data.byteLength / 1048576).toFixed(0)} MB, range ${L.realRange.map((v) => +v.toFixed(2))}, fp ${String(L.fingerprint).slice(0, 16)}, ${H().mem()}`);
      if (mode === "full") {
        const asked = await H().waitFor(() => document.querySelector('[data-act="b-continue"]'), 15000);
        expect(asked, "the full-precision load of the same file offers the segmentation made in compact mode (same fingerprint)");
        if (asked) {
          document.querySelector('[data-act="b-continue"]').click();
          const ok = await H().waitFor(() => History.project && labelVolume && labelVolume[res.n0 + 10] === 3, 60000);
          expect(ok, "Continue in full mode restores the labels painted in compact mode");
        }
        break;
      }
      expect(L.data instanceof Uint8Array && L.data.length === 125e6, `compact: one byte per voxel (${L.data.constructor.name}, ${L.data.length})`);
      out(`COMPACT_RANGE ${JSON.stringify(L.realRange)}`);
      // segmentation in browser storage on the compact grid
      let t1 = performance.now();
      await History.createSegmentationProject({ name: "big seg", format: "nii.gz", autosaveMin: 10 });
      out(`segmentation created (browser storage) in ${secs(t1)} s, ${labelVolume.constructor.name} ${(labelVolume.byteLength / 1048576).toFixed(0)} MB`);
      const c = state.cursor;
      const n0 = c[0] + NX * (c[1] + NY * c[2]);
      res.n0 = n0;
      t1 = performance.now();
      beginEdit("big stroke");
      for (let n = 0; n < 250000; n++) setVoxel(n0 + n, 3);
      commitEdit();
      out(`250,000-voxel edit in ${secs(t1)} s`);
      t1 = performance.now();
      performUndo();
      performRedo();
      out(`undo + redo in ${secs(t1)} s`);
      t1 = performance.now();
      const rec = await History.snapshot("manual", "big version");
      out(`version v${rec && rec.num} (${rec && rec.bytes} bytes) in ${secs(t1)} s ${H().mem()}`);
      // the 3D view and the views keep working
      markViewsDirty(true);
      await sleep(1500);
      out(`views after load: ${views.map((v) => v.canvasId + " " + (v.base ? v.base.width + "x" + v.base.height : "-")).join(", ")}`);
      // the HUD value is approximate in compact mode
      const v = volumeT1[n0];
      out(`HUD text at the cursor: ${anchorRealText(v * volumeScale)}`);
    }
    if (res.full) {
      expect(res.full.fp === res.compact.fp, "compact and full loads have the same fingerprint");
      expect(res.full.bytes === 4 * res.compact.bytes, `full uses 4x the memory of compact (${(res.full.bytes / 1048576).toFixed(0)} vs ${(res.compact.bytes / 1048576).toFixed(0)} MB)`);
    }
    out(`memory budget used by the app: ${(memoryBudgetBytes() / 1048576).toFixed(0)} MB`);
  };
})();

// ---------------- #v4mnc: 8-bit compact loading through the MINC path and the NIfTI path ----------------
window.V4TESTS.v4mnc = async () => {
  const { out, expect } = window.__T;
  const get = async (n) => new File([await (await fetch(`/td/${n}`)).blob()], n);
  const r = {};
  for (const name of ["mov.nii.gz", "mov.mnc"]) {
    for (const mode of ["compact", "full"]) {
      await openFiles([{ file: await get(name), role: "volume", mode }], { replace: true });
      const L = anchorLayer;
      // the next load releases this layer's voxels: keep a copy
      r[`${name} ${mode}`] = { data: L.data.slice(), realRange: L.realRange.slice(), fingerprint: L.fingerprint };
      out(`${name} ${mode}: ${L.data.constructor.name}, range ${L.realRange.map((v) => +v.toFixed(3))}, fp ${L.fingerprint.slice(0, 40)}`);
    }
  }
  const a = r["mov.nii.gz compact"],
    b = r["mov.mnc compact"];
  expect(a.data instanceof Uint8Array && b.data instanceof Uint8Array, "both compact loads are 8-bit");
  expect(Math.abs(a.realRange[0] - b.realRange[0]) < 1 && Math.abs(a.realRange[1] - b.realRange[1]) < 1, `NIfTI and MINC compact ranges agree (${a.realRange} vs ${b.realRange})`);
  let diff = 0;
  for (let n = 0; n < a.data.length; n += 7) diff = Math.max(diff, Math.abs(a.data[n] - b.data[n]));
  expect(diff <= 1, `NIfTI and MINC compact voxels agree within 1 grey level (max ${diff})`);
  expect(a.fingerprint === r["mov.nii.gz full"].fingerprint, "NIfTI: compact and full share the fingerprint");
  expect(b.fingerprint === r["mov.mnc full"].fingerprint, "MINC: compact and full share the fingerprint");
  out(`RANGES ${JSON.stringify({ nii: a.realRange, mnc: b.realRange })}`);
};

// ---------------- #ui4=<view>: states for screenshots ----------------
window.V4TESTS.ui4 = async (view) => {
  const get = async (n) => new File([await (await fetch(`/td/${n}`)).blob()], n);
  if (view === "openfiles") {
    openFilesDialog([await get("ref.nii.gz"), await get("mov.nii.gz"), await get("mov_labels.nii.gz"), await get("mov_labels.lut.txt"), await get("fs_mov_to_ref.lta")]);
    return;
  }
  await openFiles(
    [
      { file: await get("ref.nii.gz"), role: "volume", mode: "full" },
      { file: await get("mov.nii.gz"), role: "volume", mode: "full" },
      { file: await get("mov_labels.nii.gz"), role: "labels" },
      { file: await get("mov_labels.lut.txt"), role: "lut" },
    ],
    { replace: true },
  );
  const R = layers.find((x) => x.name === "ref.nii.gz"),
    L = layers.find((x) => x.name === "mov.nii.gz"),
    Lab = layers.find((x) => x.kind === "labels");
  const M = m4Mul(m4Translate([3.5, -2.25, 5]), m4AxisRotation([1, 2, 3], 7, [10, -5, 8]));
  alignSetMatrix(L, M, "demo", "demo");
  alignCopyTo(L, [Lab]);
  if (view === "layers") toggleLayersPanel(true);
  else if (view === "align") {
    openAlignPanel(L);
  } else if (view === "checker") {
    openAlignPanel(L);
    toggleChecker(L);
  } else if (view === "newseg") {
    toggleLayersPanel(true);
    openNewSegmentationDialog({});
  } else if (view === "resample") openResampleDialog(L);
  else if (view === "savemoved") {
    openAlignPanel(L);
    openSaveMovedDialog(L);
  } else if (view === "seg") {
    await History.createSegmentationProject({ name: "demo seg", format: "nii.gz", autosaveMin: 10 });
    setLeftSection("seg", true);
  } else if (view === "lia") {
    await openFiles([{ file: await get("ref_LIA.nii.gz"), role: "volume", mode: "full" }], { replace: true });
    toggleLayersPanel(true);
    selectLayer(anchorLayer);
    renderLayersPanel();
  }
  else if (view.startsWith("guide")) {
    switchMainTab("instructions");
    const sec = view.split(":")[1];
    if (sec) {
      const h = [...document.querySelectorAll("#instructionsPanel h2, #instructionsPanel h3")].find((x) => x.textContent.toLowerCase().includes(sec.toLowerCase()));
      if (h) h.scrollIntoView();
    }
  }
};

// ---------------- #v4ipad (open test_ipad.html with an iPad user agent): Safari limits, Apple Pencil ----------------
window.V4TESTS.v4ipad = async () => {
  const { out, expect, sleep, waitFor } = window.__T;
  const get = async (n) => new File([await (await fetch(`/td/${n}`)).blob()], n);
  expect(IS_IPAD, "iPad detected from the user agent");
  expect(memoryBudgetBytes() === 1300 * 1048576, `memory budget on iPad: ${(memoryBudgetBytes() / 1048576).toFixed(0)} MB`);
  expect(!History.folderInfo().supported && !FSA_DIR, "no folder access in this browser (as Safari): browser storage + share sheet");
  await openFiles([{ file: await get("ref.nii.gz"), role: "volume", mode: "compact" }], { replace: true });
  expect(anchorLayer.data instanceof Uint8Array, "scan opened in 8-bit compact mode");
  selectTool("brush");
  await sleep(600);
  const cv = document.getElementById(views[2].canvasId);
  const pe = (type, fx, fy, o = {}) => {
    const r = cv.getBoundingClientRect();
    cv.dispatchEvent(
      new PointerEvent(type, {
        pointerId: o.id || 11,
        pointerType: o.type || "pen",
        isPrimary: true,
        clientX: r.left + fx * r.width,
        clientY: r.top + fy * r.height,
        button: type === "pointermove" ? -1 : 0,
        buttons: type === "pointerup" ? 0 : 1,
        pressure: type === "pointerup" ? 0 : o.pressure ?? 0.5,
        bubbles: true,
        cancelable: true,
      }),
    );
  };
  const stroke = (y, o) => {
    pe("pointerdown", 0.35, y, o);
    for (let t = 1; t <= 12; t++) pe("pointermove", 0.35 + (0.3 * t) / 12, y, o);
    pe("pointerup", 0.65, y, o);
  };
  const count = () => {
    let c = 0;
    if (labelVolume) for (let n = 0; n < labelVolume.length; n++) if (labelVolume[n]) c++;
    return c;
  };
  // v5.0: without a segmentation the tool is the Crosshair: a Pencil stroke moves it, no dialog
  const cur0 = state.cursor.join();
  stroke(0.5);
  await sleep(300);
  expect(labelVolume === null && !isModalOpen("newSegModal") && state.cursor.join() !== cur0 && currentTool() === "cross", `v5.0, viewer mode: the Pencil moves the crosshair (${cur0} → ${state.cursor.join()})`);
  // a painting tool chosen before any segmentation exists (N, Space ▸ F): the stroke opens the dialog and paints nothing
  state.interactionMode = "paint";
  stroke(0.5);
  await sleep(300);
  expect(labelVolume === null && isModalOpen("newSegModal"), "Pencil stroke in viewer mode opens New segmentation");
  renderNewSegDialog();
  const body = document.getElementById("newSegModalBody").textContent;
  expect(newSegUI.where === "browser" || !document.querySelector('#newSegModalBody input[value="folder"]:not([disabled])'), "the dialog offers browser storage only (no folder picker on iPad)");
  out(`dialog text (iPad): ${body.replace(/\s+/g, " ").slice(0, 300)}`);
  Object.assign(newSegUI, { name: "ipad seg", nameTouched: true, where: "browser" });
  await createSegmentationFromDialog();
  expect(!!History.project, `segmentation created in browser storage (${History.project && History.project.name})`);
  chooseLabel(2, true);
  state.interactionMode = "paint";
  stroke(0.45);
  const c1 = count();
  expect(c1 > 20, `a Pencil stroke paints (${c1} voxels)`);
  // palm rejection: after the Pencil, a single finger navigates
  stroke(0.55, { type: "touch", id: 21 });
  const c2 = count();
  expect(c2 === c1, `a finger stroke after the Pencil paints nothing (${c2 - c1} new voxels)`);
  // hold to erase: a finger of the other hand on the button, the Pencil erases
  const hb = document.getElementById("btnHoldErase");
  hb.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 31, pointerType: "touch", isPrimary: false, bubbles: true, cancelable: true }));
  expect(eraseHold === true, "Hold to erase is active while the finger is on the button");
  stroke(0.45);
  const c3 = count();
  hb.dispatchEvent(new PointerEvent("pointerup", { pointerId: 31, pointerType: "touch", bubbles: true }));
  expect(c3 < c1 * 0.2 && eraseHold === false, `the Pencil erased the stroke while the button was held (${c1} -> ${c3}); released: ${!eraseHold}`);
  // pressure: light strokes are thinner
  togglePressure(true);
  const b0 = count();
  stroke(0.35, { pressure: 0.05 });
  const light = count() - b0;
  const b1 = count();
  stroke(0.62, { pressure: 1 });
  const firm = count() - b1;
  expect(light > 0 && firm > light, `with Pressure on, a light stroke paints less than a firm one (${light} vs ${firm} voxels)`);
  togglePressure(false);
  // two fingers zoom / pan and never paint
  const b2 = count();
  const r = cv.getBoundingClientRect();
  const t = (type, id, fx) => cv.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: "touch", clientX: r.left + fx * r.width, clientY: r.top + 0.7 * r.height, button: type === "pointermove" ? -1 : 0, buttons: type === "pointerup" ? 0 : 1, bubbles: true, cancelable: true }));
  t("pointerdown", 41, 0.4);
  t("pointerdown", 42, 0.6);
  t("pointermove", 41, 0.3);
  t("pointermove", 42, 0.7);
  t("pointerup", 41, 0.3);
  t("pointerup", 42, 0.7);
  expect(count() === b2, "two-finger pinch paints nothing");
  // saving on iPad goes through the share sheet
  await History.snapshot("manual", "ipad version");
  await History.exportZip();
  History.downloadCurrent();
  await waitFor(() => window.__shared.length >= 2, 15000);
  out(`shared: ${JSON.stringify(window.__shared)}`);
  expect(window.__shared.some((f) => /\.zip$/.test(f.name)) && window.__shared.some((f) => /ipad_seg.*\.nii\.gz$/.test(f.name)), "project ZIP and labels go to the share sheet (Save to Files)");
};
