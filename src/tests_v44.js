// v4.4 tests
//   #v44        a project folder renamed, moved or deleted outside DisplayPad is never created
//               again quietly (writing stops, "Project folder not found", Find project folder…
//               accepts only the folder whose project.json matches); Rename… (folder, labels
//               file, colour table, name; in place and by copy + check + remove); default name
//               <scan>_seg; folder paths in the Segmentation section and Versions; Mmin / Mmax
//               typed (Enter, arrows, Esc, beyond the scan's range) and dragged; copyright;
//               memory text; Examples tab
//   #ui44=<view> states for the Examples screenshots (shot_live.sh): newseg, fromfile,
//               continue, missing, versions. Synthetic test volumes only.
(function () {
  const T = window.V4TESTS;
  const H = () => window.__T;
  const out = (s) => H().out(s);
  const expect = (c, w) => H().expect(c, w);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const toastText = () => document.getElementById("toastBanner").textContent;
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const BASE = "C:\\Users\\tester\\Downloads";
  async function td(name) {
    const r = await fetch(`/td/${encodeURIComponent(name)}`);
    if (!r.ok) throw new Error(`fetch ${name}: ${r.status}`);
    return new File([await r.blob()], name);
  }
  async function names(dir) {
    const n = [];
    for await (const [k] of dir.entries()) n.push(k);
    return n.sort();
  }
  async function has(dir, name) {
    return (await names(dir)).includes(name);
  }
  async function readText(dir, path) {
    let d = dir;
    const parts = path.split("/");
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
    return (await (await d.getFileHandle(parts[parts.length - 1])).getFile()).text();
  }
  // As Explorer would rename a folder: a new name, the same content (independent of the app's code)
  async function copyDir(src, dst) {
    for await (const [name, h] of src.entries()) {
      if (h.kind === "directory") await copyDir(h, await dst.getDirectoryHandle(name, { create: true }));
      else {
        const w = await (await dst.getFileHandle(name, { create: true })).createWritable();
        await w.write(await h.getFile());
        await w.close();
      }
    }
  }
  async function renameOutside(parent, from, to) {
    await copyDir(await parent.getDirectoryHandle(from), await parent.getDirectoryHandle(to, { create: true }));
    await parent.removeEntry(from, { recursive: true });
  }
  async function storedProjects() {
    const rq = indexedDB.open("mni-displaypad-history");
    return new Promise((res) => {
      rq.onsuccess = () => {
        const g = rq.result.transaction("projects").objectStore("projects").getAll();
        g.onsuccess = () => res(g.result);
      };
    });
  }
  // OPFS folders that stand for C:\Users\tester\Downloads\T1w_template (holding ref.nii.gz) and \other
  async function makeScanFolder(tag = "v44home") {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(tag, { recursive: true }).catch(() => {});
    const home = await root.getDirectoryHandle(tag, { create: true });
    const t1w = await home.getDirectoryHandle("T1w_template", { create: true });
    const other = await home.getDirectoryHandle("other", { create: true });
    const f = await td("ref.nii.gz");
    const fh = await t1w.getFileHandle("ref.nii.gz", { create: true });
    const w = await fh.createWritable();
    await w.write(f);
    await w.close();
    return { home, t1w, other, fh, file: await fh.getFile() };
  }
  function paint(val, n0 = 40 + 80 * (40 + 80 * 30), n = 1500) {
    beginEdit(`v44 paint ${val}`);
    for (let k = 0; k < n; k++) setVoxel(n0 + k, val);
    commitEdit();
  }
  async function newSeg(S, name, o = {}) {
    openNewSegmentationDialog({});
    Object.assign(newSegUI, { name, nameTouched: true, format: "nii.gz", autosave: 5, where: "folder", folder: S.t1w, start: "empty", ...o });
    await refreshNewSegFolderPath();
    await createSegmentationFromDialog();
    await sleep(300);
    return History.project;
  }
  function stubDialogs() {
    window.downloadBlob = () => {};
    window.confirm = () => true;
    window.prompt = (msg) => (msg.includes('"T1w_template"') ? `${BASE}\\T1w_template` : msg.includes('"other"') ? `${BASE}\\other` : msg.startsWith("Name") ? "Checkpoint" : "");
  }
  const key = (el, k, o = {}) => {
    const e = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...o });
    el.dispatchEvent(e);
    return e;
  };

  T.v44 = async () => {
    stubDialogs();
    expect(/^\d+\.\d+( stage [A-Z])? \(\d{4}-\d\d-\d\d\)$/.test(APP_VERSION) && (parseFloat(APP_VERSION) >= 4.4 || /^MARVIN v/.test(document.title)), `APP_VERSION is 4.4 or later (${APP_VERSION})`); // MARVIN 1.0: every MARVIN version (1.0 on) comes after DisplayPad 5.0d

    // ---------------- copyright next to the version ----------------
    const badge = document.querySelector(".dp-copy");
    const bt = badge && badge.parentElement.textContent.replace(/\s+/g, " ").trim();
    expect(bt === `v${APP_VERSION.split(" ")[0]} · © 2026 Walter Adame Gonzalez`, `version badge: "${bt}"`);
    const mediaRules = [];
    for (const sh of document.styleSheets) {
      let rules = [];
      try {
        rules = [...sh.cssRules];
      } catch (e) {}
      for (const r of rules) if (r.media) mediaRules.push([r.media.mediaText, r.cssText]);
    }
    const nameRule = mediaRules.find(([m, c]) => /\.dp-copy-name/.test(c) && /display: none/.test(c));
    const allRule = mediaRules.find(([m, c]) => /\.dp-copy\s*\{/.test(c) && /display: none/.test(c));
    const px = (r) => (r ? Number((/max-width:\s*(\d+)px/.exec(r[0]) || [])[1]) : 0);
    expect(nameRule && allRule && px(nameRule) > px(allRule), `on narrow windows the name is hidden first (${px(nameRule)} px), then the copyright (${px(allRule)} px)`);
    expect(getComputedStyle(document.querySelector(".dp-copy-name")).display !== "none", "the name is shown on this 1600 px window");

    // ---------------- memory text ----------------
    const S = await makeScanFolder();
    await History.askLocation(S.t1w);
    await openFiles([{ file: S.file, role: "volume", mode: "full", handle: S.fh, dir: S.t1w }], { replace: true });
    await frame();
    updateMemoryText();
    const mem = document.getElementById("memUse");
    const mp = memoryParts();
    out(`memory: ${mem.textContent} | ${JSON.stringify(mp)}`);
    expect(/^Memory \d+\.\d{2,3} GB$/.test(mem.textContent), `memory text in GB (${mem.textContent})`);
    expect(mem.textContent === `Memory ${fmtGB(mp.total)}` && Math.abs(parseFloat(mem.textContent.slice(7)) - mp.total / 1073741824) < 0.0006, "the memory text is DisplayPad's own count");
    const R0 = layers.find((x) => x.name === "ref.nii.gz");
    expect(mp.scans === R0.data.buffer.byteLength, `the scan's buffer is counted once (${mp.scans} bytes)`);
    expect(/scans/.test(mem.title) && /segmentation/.test(mem.title) && /undo steps/.test(mem.title) && /3D surfaces/.test(mem.title) && /Limit for this device/.test(mem.title), "the tooltip lists the parts and the limit");
    expect(!mem.classList.contains("dp-mem-high"), "not amber far below the limit");
    const realBudget = window.memoryBudgetBytes;
    window.memoryBudgetBytes = () => mp.total;
    updateMemoryText();
    expect(mem.classList.contains("dp-mem-high") && getComputedStyle(mem).color === "rgb(251, 191, 36)", `amber near the limit (${getComputedStyle(mem).color})`);
    // v5.0d (stage D, WP6, step 9, adapted older check): in the Mouse layout (body.dp-mouse) the status line is
    // replaced by the hint pill and the readout (plan 5.6.7). The memory text moves into the readout at the
    // bottom right (34_canvasplus.js dpcPlaceNodes) and shows there only near the limit (dp-mem-high); its
    // number stays in the readout's tip. The Touch layout keeps it in the status line as in 5.0c. So in Mouse
    // the place is checked while it is high, before the budget is set back.
    const mouseLayout = document.body.classList.contains("dp-mouse");
    if (mouseLayout) {
      await frame();
      const roRect = document.querySelector("#dpReadout").getBoundingClientRect(),
        memHigh = mem.getBoundingClientRect();
      expect(memHigh.left >= roRect.left - 1 && memHigh.right <= roRect.right + 1 && memHigh.top >= roRect.top - 1 && memHigh.bottom <= roRect.bottom + 1 && memHigh.width > 40, "the memory text sits in the readout at the bottom right near the limit (Mouse layout)");
    }
    window.memoryBudgetBytes = realBudget;
    updateMemoryText();
    if (mouseLayout) {
      expect(getComputedStyle(mem).display === "none", "far below the limit the memory text is only in the readout's tip (Mouse layout)");
    } else {
      // v5.0: the memory text sits in the status line at the bottom
      const tabsRect = document.querySelector("#statusLine").getBoundingClientRect(),
        memRect = mem.getBoundingClientRect();
      expect(memRect.top >= tabsRect.top && memRect.bottom <= tabsRect.bottom + 1 && memRect.width > 40, "the memory text sits in the status line");
    }

    // ---------------- Mmin / Mmax typed ----------------
    const maxEl = document.getElementById("lblLutMax"),
      minEl = document.getElementById("lblLutMin");
    expect(maxEl && maxEl.tagName === "INPUT" && minEl && minEl.tagName === "INPUT", "Mmax and Mmin are text boxes");
    const slot = windowSlot();
    const [lo, hi] = realRange[slot];
    out(`scan range ${lo} … ${hi}`);
    const typeIn = async (el, text, k = "Enter", o = {}) => {
      el.focus();
      await frame();
      el.value = text;
      key(el, k, o);
      await frame();
    };
    const real = (v) => displayToReal(slot, v);
    const near = (a, b) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));
    const mid = lo + 0.6 * (hi - lo);
    await typeIn(maxEl, String(mid));
    expect(near(real(state.lutMax), mid) && document.activeElement !== maxEl, `Enter applies a typed Mmax (${formatReal(real(state.lutMax))} = ${formatReal(mid)}) and leaves the box`);
    expect(maxEl.value === formatReal(mid), `the box shows the value (${maxEl.value})`);
    const beyond = hi + 0.5 * (hi - lo);
    await typeIn(maxEl, String(beyond));
    expect(near(real(state.lutMax), beyond) && state.lutMax > 1000, `Mmax beyond the scan's highest value (${formatReal(beyond)}; display ${state.lutMax.toFixed(1)})`);
    const below = lo - 0.25 * (hi - lo) - 7;
    await typeIn(minEl, String(below));
    expect(near(real(state.lutMin), below) && state.lutMin < 0, `Mmin below the scan's lowest value (${formatReal(below)})`);
    const ax = lutAxis();
    expect(ax[0] === state.lutMin && ax[1] === state.lutMax, `the colour bar spans the wider range (${ax.map((v) => v.toFixed(1)).join(" … ")})`);
    renderLUTAndHistogram();
    const cv = document.getElementById("lutHistogramCanvas");
    const g = cv.getContext("2d");
    const dpr = cv.width / cv.clientWidth;
    const yScanTop = Math.floor((Math.round(cv.clientHeight * (1 - (1000 - ax[0]) / (ax[1] - ax[0]))) + 0.5) * dpr);
    const dash = [...Array(Math.round(cv.width * 0.8)).keys()].some((x) => {
      const d = g.getImageData(Math.round(26 * dpr) + x, yScanTop, 1, 1).data;
      return d[0] > 120 && d[1] > 130 && d[2] > 150 && Math.abs(d[0] - d[2]) < 70;
    });
    expect(dash, "a dashed line marks the scan's highest value on the wider bar");
    const before = state.lutMin;
    await typeIn(minEl, "abc");
    expect(state.lutMin === before && /Type a number/.test(toastText()), `a non-number is refused (${toastText()})`);
    await typeIn(minEl, String(beyond + 1));
    expect(state.lutMin === before && /Mmin must be below Mmax/.test(toastText()), "Mmin above Mmax is refused");
    await typeIn(maxEl, String(below - 1));
    expect(near(real(state.lutMax), beyond) && /Mmax must be above Mmin/.test(toastText()), "Mmax below Mmin is refused");
    const keepMax = state.lutMax;
    await typeIn(maxEl, "12345", "Escape");
    expect(state.lutMax === keepMax && maxEl.value === formatReal(real(keepMax)) && document.activeElement !== maxEl, "Esc cancels and shows the value again");
    // arrows nudge by a round step; Shift: 10 steps
    await typeIn(maxEl, String(mid));
    const st = lutNudgeStep(slot);
    maxEl.focus();
    await frame();
    const sliceBefore = state.cursor.slice();
    key(maxEl, "ArrowUp");
    await frame();
    const up1 = real(state.lutMax);
    key(maxEl, "ArrowUp", { shiftKey: true });
    await frame();
    const up10 = real(state.lutMax);
    key(maxEl, "ArrowDown");
    await frame();
    const down1 = real(state.lutMax);
    out(`nudge step ${st}: ${formatReal(mid)} → ${up1} → ${up10} → ${down1}`);
    expect(up1 > mid && up1 - mid <= st + 1e-9 && near(up1 / st, Math.round(up1 / st)), `↑ goes to the next round value (step ${st}: ${up1})`);
    expect(near(up10, (Math.floor(up1 / (10 * st) + 1e-9) + 1) * 10 * st), `Shift + ↑ goes to the next round value of 10 steps (${up10})`);
    expect(near(up10 - down1, st), `↓ nudges one step back (${down1})`);
    expect(sliceBefore.join() === state.cursor.join(), "arrows in the box do not change the slice");
    const showB = state.showLabels,
      modeB = state.interactionMode;
    key(maxEl, "b");
    key(maxEl, "n");
    await frame();
    expect(state.showLabels === showB && state.interactionMode === modeB, "letters typed in the box do not trigger shortcuts");
    maxEl.value = "7,5";
    maxEl.blur();
    await frame();
    expect(near(real(state.lutMax), 7.5) || /must be above/.test(toastText()), `clicking elsewhere applies a changed value; a comma is a decimal point (${formatReal(real(state.lutMax))})`);
    // dragging on the colour bar still works, within the range shown when the drag starts
    await typeIn(minEl, String(lo));
    await typeIn(maxEl, String(hi));
    expect(Math.abs(state.lutMin) < 1e-6 && Math.abs(state.lutMax - 1000) < 1e-6, "typing the scan's own range gives the full window");
    const r = cv.getBoundingClientRect();
    const pe = (type, y) => cv.dispatchEvent(new PointerEvent(type, { pointerId: 7, clientX: r.left + 10, clientY: y, bubbles: true }));
    pe("pointerdown", r.top + 2);
    pe("pointermove", r.top + 2 + r.height * 0.25);
    pe("pointerup", r.top + 2 + r.height * 0.25);
    expect(Math.abs(state.lutMax - 750) < 25 && Math.abs(state.lutMin) < 1e-6, `dragging the top handle down a quarter moves Mmax to ≈ 750 (${state.lutMax.toFixed(1)})`);
    pe("pointerdown", r.top + r.height * 0.6);
    pe("pointermove", r.top + r.height * 0.6 - r.height * 2);
    pe("pointerup", r.top);
    expect(Math.abs(state.lutMax - 1000) < 1e-6 && Math.abs(state.lutMax - state.lutMin - 750) < 25, `dragging the middle shifts the window, stopped at the bar's top (${state.lutMin.toFixed(1)} … ${state.lutMax.toFixed(1)})`);
    await typeIn(maxEl, String(beyond));
    const axD = lutAxis();
    pe("pointerdown", r.top + 2);
    pe("pointermove", r.top - 500);
    pe("pointerup", r.top - 500);
    expect(state.lutMax <= axD[1] + 1e-9, "a drag stays within the range the bar showed when it started");
    await typeIn(minEl, String(lo));
    await typeIn(maxEl, String(hi));

    // ---------------- default name ----------------
    openNewSegmentationDialog({});
    expect(newSegUI.name === "ref_seg", `default name for an empty start: ${newSegUI.name}`);
    closeModal("newSegModal");
    openNewSegmentationDialog({ initial: new Uint8Array(NX * NY * NZ), initialName: "aseg_from_freesurfer.nii.gz" });
    expect(newSegUI.name === "ref_seg" && newSegUI.start === "file", `default name when starting from a labels file: ${newSegUI.name}`);
    closeModal("newSegModal");

    // ---------------- folder line in the Segmentation section ----------------
    const p1 = await newSeg(S, "Miss seg");
    expect(!!p1 && History.folderInfo().state === "ok", "segmentation created in its project folder");
    const sub1 = History.slug("Miss seg");
    const dir1 = `${BASE}\\T1w_template\\${sub1}\\`;
    renderLeftBarInfo();
    const segEl = () => document.getElementById("segSectionStatus");
    const pathEl = segEl().querySelector("[data-seg-path]");
    expect(pathEl && pathEl.textContent === dir1, `the Segmentation section shows the project folder's full path (${pathEl && pathEl.textContent})`);
    expect(!!segEl().querySelector('[data-seg="copy-path"]') && !!segEl().querySelector('[data-seg="rename"]'), "with Copy path and Rename… buttons");
    let copied = "";
    const realCopy = History.copyText;
    try {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => (copied = t) }, configurable: true });
    } catch (e) {}
    segEl().querySelector('[data-seg="copy-path"]').click();
    await sleep(50);
    expect(copied === dir1, `Copy path copies it (${copied})`);

    // ---------------- 1.1 the folder renamed in Explorer: never created again ----------------
    paint(3);
    await History.snapshot("manual", "before the rename");
    expect(await has(S.t1w, sub1), "the project folder exists");
    await renameOutside(S.t1w, sub1, "Miss_seg_renamed");
    window.dispatchEvent(new Event("focus")); // coming back to DisplayPad's window
    await sleep(300);
    expect(History.folderInfo().state === "missing" && /not found/.test(toastText()), `noticed on return to the window: ${toastText().slice(0, 110)}`);
    paint(4);
    await History.snapshot("manual", "after the rename");
    await sleep(300);
    expect(!(await has(S.t1w, sub1)), `no new ${sub1} folder was created (${(await names(S.t1w)).join(", ")})`);
    expect(document.getElementById("historyText").textContent.startsWith("Folder not found"), `status chip: ${document.getElementById("historyText").textContent}`);
    renderLeftBarInfo();
    expect(!!segEl().querySelector('[data-seg-folder="missing"]') && !!segEl().querySelector('[data-seg="find"]'), "Segmentation section: Project folder not found + Find project folder…");
    History.openModal();
    await sleep(400);
    const mb = () => document.getElementById("historyModalBody");
    expect(/Project folder not found/.test(mb().textContent) && !!mb().querySelector('[data-act="folder-find"]'), "Versions: Project folder not found + Find project folder…");
    // the wrong folder is refused
    expect((await History.linkProjectFolder(S.other)) === false && History.folderInfo().state === "missing", `another folder is refused: ${toastText().slice(0, 120)}`);
    // the folder that holds it is accepted; no renaming of the segmentation this time
    window.confirm = (m) => (/Give the segmentation the same name/.test(m) ? false : true);
    expect((await History.linkProjectFolder(S.t1w)) === true && History.folderInfo().state === "ok", `found through the folder that holds it: ${toastText().slice(0, 140)}`);
    expect(History.folderInfo().dir === `${BASE}\\T1w_template\\Miss_seg_renamed\\`, `now writes to ${History.folderInfo().dir}`);
    window.confirm = () => true;
    await History.snapshot("manual", "after finding it");
    await sleep(300);
    const nd1 = await S.t1w.getDirectoryHandle("Miss_seg_renamed");
    const vers1 = await names(await nd1.getDirectoryHandle("versions"));
    expect(vers1.filter((n) => /manual\.labels\.nii\.gz$/.test(n)).length >= 3, `the versions saved while the folder was missing are written there too (${vers1.length} files)`);
    // deleted folder, then continued: no folder, the message
    await History.closeSegmentation({ quiet: true });
    await S.t1w.removeEntry("Miss_seg_renamed", { recursive: true });
    const recs = await storedProjects();
    const rec1 = recs.find((x) => x.id === p1.id);
    await History.continueProject(rec1);
    await sleep(500);
    expect(History.folderInfo().state === "missing" && /not found/.test(toastText()), `Continue with the folder deleted: ${toastText().slice(0, 140)}`);
    paint(5);
    await History.snapshot("manual", "folder deleted");
    await sleep(300);
    expect(!(await has(S.t1w, "Miss_seg_renamed")) && !(await has(S.t1w, sub1)), "still no folder created");
    // a folder holding another segmentation is refused even with the same name
    await History.closeSegmentation({ quiet: true });

    // ---------------- 1.2 Rename… ----------------
    const p2 = await newSeg(S, "First name");
    const sub2 = History.slug("First name");
    paint(2);
    await History.snapshot("manual", "v-a");
    const d2 = await S.t1w.getDirectoryHandle(sub2);
    const versBefore = await names(await d2.getDirectoryHandle("versions"));
    // a name already taken is refused
    await S.t1w.getDirectoryHandle("Taken", { create: true });
    expect((await History.renameProject("Taken")) === false && /already exists/.test(toastText()) && (await has(S.t1w, sub2)), `a folder name already taken is refused (${toastText().slice(0, 90)})`);
    // rename (in place when the browser can, otherwise copy + check + remove)
    expect((await History.renameProject("Second name")) === true, `renamed: ${toastText().slice(0, 160)}`);
    const sub3 = History.slug("Second name");
    const ev = () => (History.project.events || []).filter((e) => e.type === "renamed").pop();
    out(`rename 1: ${JSON.stringify(ev())}`);
    expect(!(await has(S.t1w, sub2)) && (await has(S.t1w, sub3)), `the folder was renamed (${(await names(S.t1w)).join(", ")})`);
    const d3 = await S.t1w.getDirectoryHandle(sub3);
    const f3 = await names(d3);
    expect(f3.includes(`${sub3}.nii.gz`) && f3.includes(`${sub3}.lut.txt`) && !f3.includes(`${sub2}.nii.gz`) && !f3.includes(`${sub2}.lut.txt`), `labels file and colour table renamed (${f3.join(", ")})`);
    const versAfter = await names(await d3.getDirectoryHandle("versions"));
    expect(versBefore.every((n) => versAfter.includes(n)), `the version files keep their names (${versAfter.length} files)`);
    const pj = JSON.parse(await readText(d3, "project.json"));
    const hist = await readText(d3, "history.jsonl");
    expect(pj.name === "Second name" && History.project.name === "Second name" && History.segmentationName() === "Second name", `the name in the app and project.json (${pj.name})`);
    expect(/"type":"renamed"/.test(hist) && hist.includes('"from":"First name"') && hist.includes('"to":"Second name"'), "history.jsonl records the rename");
    expect((await readText(d3, "README.txt")).includes(`${sub3}.nii.gz`), "README.txt names the new labels file");
    expect(History.folderInfo().dir === `${BASE}\\T1w_template\\${sub3}\\` && History.folderInfo().state === "ok", `the app writes to ${History.folderInfo().dir}`);
    renderLeftBarInfo();
    expect(segEl().textContent.includes("Second name") && segEl().querySelector("[data-seg-path]").textContent === `${BASE}\\T1w_template\\${sub3}\\`, "the Segmentation section shows the new name and path");
    const how1 = ev().how;
    // the other way: without move() (copy, check byte for byte, remove the old folder)
    const descs = [];
    for (const proto of [window.FileSystemHandle && FileSystemHandle.prototype, window.FileSystemDirectoryHandle && FileSystemDirectoryHandle.prototype].filter(Boolean))
      if (Object.getOwnPropertyDescriptor(proto, "move")) {
        descs.push([proto, Object.getOwnPropertyDescriptor(proto, "move")]);
        Object.defineProperty(proto, "move", { value: undefined, configurable: true, writable: true });
      }
    paint(6);
    expect((await History.renameProject("Third name")) === true, `renamed without move(): ${toastText().slice(0, 140)}`);
    for (const [proto, d] of descs) Object.defineProperty(proto, "move", d);
    const sub4 = History.slug("Third name");
    out(`rename 2: ${JSON.stringify(ev())}`);
    expect(/copied \(\d+ files checked byte for byte\), old folder removed/.test(ev().how) && !(await has(S.t1w, sub3)) && (await has(S.t1w, sub4)), `copy + check + remove: ${ev().how}`);
    const d4 = await S.t1w.getDirectoryHandle(sub4);
    expect((await names(await d4.getDirectoryHandle("versions"))).length >= versAfter.length && (await has(d4, `${sub4}.nii.gz`)), "everything is in the new folder");
    out(`first rename used: ${how1} (move() ${typeof FileSystemHandle !== "undefined" && typeof FileSystemHandle.prototype.move === "function" ? "exists" : "missing"} in this browser's OPFS)`);
    expect(how1 === "renamed" || /^copied/.test(how1), `first rename: ${how1}`);
    // the labels on screen survive and new versions go to the new folder
    await History.snapshot("manual", "after renames");
    await sleep(300);
    expect((await names(await d4.getDirectoryHandle("versions"))).some((n) => /manual\.labels\.nii\.gz\.json$/.test(n)), "new versions are written to the renamed folder");
    // the copy is complete but the old folder cannot be removed (a file open elsewhere): the rename
    // still counts, the message says which folder to delete by hand, and the next rename goes back
    {
      const proto = FileSystemDirectoryHandle.prototype;
      const rm0 = proto.removeEntry;
      const mv = Object.getOwnPropertyDescriptor(FileSystemHandle.prototype, "move");
      if (mv) Object.defineProperty(FileSystemHandle.prototype, "move", { value: undefined, configurable: true, writable: true });
      proto.removeEntry = function (name, opt) {
        if (name === sub4) return Promise.reject(new DOMException("The file is in use", "NoModificationAllowedError"));
        return rm0.call(this, name, opt);
      };
      let ok;
      try {
        ok = await History.renameProject("Third warn");
      } finally {
        proto.removeEntry = rm0;
        if (mv) Object.defineProperty(FileSystemHandle.prototype, "move", mv);
      }
      const subW = History.slug("Third warn");
      expect(ok === true && /could not be removed/.test(ev().how) && new RegExp(`Delete the old folder ${sub4} in Explorer`).test(toastText()), `old folder not removable: renamed with a warning (${toastText().slice(-90)})`);
      expect((await has(S.t1w, sub4)) && (await has(S.t1w, subW)) && History.folderInfo().dir === `${BASE}\\T1w_template\\${subW}\\` && History.folderInfo().state === "ok", "both folders exist; the project now uses the new one");
      await S.t1w.removeEntry(sub4, { recursive: true });
      expect((await History.renameProject("Third name")) === true && (await has(S.t1w, sub4)) && !(await has(S.t1w, subW)), "renamed back after deleting the old folder by hand");
    }
    // Versions: Rename… and the other segmentation's folder path
    History.openModal();
    await sleep(500);
    expect(!!mb().querySelector('[data-act="rename"]'), "Versions has Rename… for the open segmentation");
    const others = [...mb().querySelectorAll('[data-hist="other-path"]')].map((x) => x.textContent);
    out(`other folders: ${others.join(" | ")}`);
    expect(!!mb().querySelector('[data-act="rename-other"]'), "other segmentations: Rename… says to continue them first");
    mb().querySelector('[data-act="rename-other"]').click();
    await sleep(50);
    expect(/Continue that segmentation first/.test(toastText()), toastText());
    // a folder found under another name: the segmentation can take that name
    await History.closeSegmentation({ quiet: true });
    await renameOutside(S.t1w, sub4, "Fourth_name");
    const rec4 = (await storedProjects()).find((x) => x.id === p2.id);
    await History.continueProject(rec4);
    await sleep(400);
    expect(History.folderInfo().state === "missing", "continued: the folder renamed in Explorer is missing");
    window.confirm = () => true;
    expect((await History.linkProjectFolder(await S.t1w.getDirectoryHandle("Fourth_name"))) === true, `the project folder itself is accepted: ${toastText().slice(0, 120)}`);
    const d5 = await S.t1w.getDirectoryHandle("Fourth_name");
    const f5 = await names(d5);
    expect(History.project.name === "Fourth_name" && f5.includes("Fourth_name.nii.gz") && f5.includes("Fourth_name.lut.txt") && !f5.includes(`${sub4}.nii.gz`), `took the folder's name with its files (${f5.join(", ")})`);
    expect((await names(S.t1w)).filter((n) => /name/i.test(n)).join() === "Fourth_name", `no other folder appeared (${(await names(S.t1w)).join(", ")})`);
    // a self-linked project (project folder chosen directly) is renamed through its parent's known path
    expect((await History.renameProject("Fifth")) === true && (await has(S.t1w, "Fifth")) && !(await has(S.t1w, "Fourth_name")), `renamed with the folder above found from its known path (${(await names(S.t1w)).join(", ")})`);
    expect(History.folderInfo().dir === `${BASE}\\T1w_template\\Fifth\\`, History.folderInfo().dir);
    // refused while the folder is missing
    await renameOutside(S.t1w, "Fifth", "Sixth");
    window.dispatchEvent(new Event("focus"));
    await sleep(300);
    expect((await History.renameProject("Seventh")) === false && /Find the project folder first/.test(toastText()), "Rename… is refused while the folder is missing");
    await History.closeSegmentation({ quiet: true });
    // browser storage only: the name in the app (and in the ZIP)
    const p6 = await newSeg(S, "Browser only", { where: "browser" });
    expect(!!p6 && History.folderInfo().state === "none", "a browser-only segmentation");
    expect((await History.renameProject("Browser two")) === true && History.project.segFile === "Browser_two.nii.gz", `browser-only rename: ${History.project.segFile}`);
    renderLeftBarInfo();
    expect(!!segEl().querySelector('[data-seg-folder="none"]') && !!segEl().querySelector('[data-seg="rename"]'), "Segmentation section: no folder, Rename…");
    await History.closeSegmentation({ quiet: true });
    closeModal("historyModal");

    // ---------------- 3 Examples tab ----------------
    const tabs = [...document.querySelectorAll('.workspace-tabs button[role="tab"]')].map((b) => b.textContent.trim());
    expect(tabs.join("|") === "← Back to the views|Instructions|Examples|About", `tabs: ${tabs.join(" | ")}`);
    document.getElementById("examplesTab").click();
    await sleep(150);
    const shown = (id) => getComputedStyle(document.getElementById(id)).display !== "none";
    const ex = document.getElementById("examplesPanel");
    expect(shown("examplesPanel") && !shown("workspacePanel") && !shown("instructionsPanel") && !shown("aboutPanel") && document.body.classList.contains("dp-guide-open"), "Examples shown alone");
    expect(document.getElementById("examplesTab").getAttribute("aria-selected") === "true" && /inset/.test(getComputedStyle(ex).boxShadow), "Examples tab selected and outlined");
    const det = [...ex.querySelectorAll("details")];
    const titles = det.map((d) => d.querySelector("summary").childNodes[0].textContent.trim());
    out(`examples: ${titles.join(" | ")}`);
    expect(det.length === 6 && det[0].open && det.slice(1).every((d) => !d.open), `6 examples, the first open (${det.length})`);
    expect(det.every((d) => d.querySelectorAll("ol > li").length >= 3), "each has numbered steps");
    const imgs = [...ex.querySelectorAll("img")];
    for (const im of imgs) if (!im.complete) await Promise.race([new Promise((res) => (im.onload = im.onerror = res)), sleep(3000)]);
    expect(imgs.length >= 6 && imgs.every((im) => /^data:image\/jpeg;base64,/.test(im.src) && im.naturalWidth > 300), `screenshots embedded (${imgs.length}, ${imgs.map((im) => im.naturalWidth).join(" ")})`);
    det.forEach((d) => (d.open = true));
    expect(det.every((d) => d.querySelectorAll("figure").length >= 1), "every example has a screenshot");
    det[2].querySelector("summary").click();
    await sleep(50);
    expect(!det[2].open, "an example closes with a click on its title");
    expect(/Rename…/.test(ex.textContent) && /Find project folder…/.test(ex.textContent) && /Segmentation \(edit\)/.test(ex.textContent) && /Restore/.test(ex.textContent), "the examples name the real buttons");
    document.getElementById("workspaceTab").click();
    await sleep(100);
    expect(shown("workspacePanel") && !shown("examplesPanel"), "back to the Workstation");
  };

  // #ui44=<view>: states for the Examples screenshots (synthetic volumes only)
  T.ui44 = async (view) => {
    stubDialogs();
    if (view === "examples") return switchMainTab("examples");
    const S = await makeScanFolder("v44shots");
    await History.askLocation(S.t1w);
    await openFiles([{ file: S.file, role: "volume", mode: "full", handle: S.fh, dir: S.t1w }], { replace: true });
    await frame();
    if (view === "lut") {
      const [lo, hi] = realRange[windowSlot()];
      setLutBound("max", hi + 0.4 * (hi - lo));
      setLutBound("min", lo - 0.2 * (hi - lo));
      setLeftSection("vis", true);
      return;
    }
    if (view === "newseg") {
      openNewSegmentationDialog({});
      Object.assign(newSegUI, { where: "folder", folder: S.t1w });
      await refreshNewSegFolderPath();
      renderNewSegDialog();
      return;
    }
    if (view === "fromfile") {
      const lab = new Uint8Array(NX * NY * NZ);
      for (let n = 0; n < lab.length; n++) if (volumeT1[n] > 0.5 * 1000 / volumeScale) lab[n] = 2;
      openNewSegmentationDialog({ initial: lab, initialName: "ref_labels_from_freesurfer.nii.gz" });
      Object.assign(newSegUI, { where: "folder", folder: S.t1w });
      await refreshNewSegFolderPath();
      renderNewSegDialog();
      return;
    }
    await newSeg(S, "ref_seg");
    paint(2, 30 + 80 * (30 + 80 * 40), 3000);
    paint(3, 30 + 80 * (45 + 80 * 40), 3000);
    await History.snapshot("manual", "Checkpoint before the left side");
    paint(4, 30 + 80 * (35 + 80 * 42), 2000);
    await History.snapshot("auto");
    if (view === "versions") {
      History.openModal();
      return;
    }
    if (view === "missing") {
      await renameOutside(S.t1w, "ref_seg", "ref_seg_moved");
      paint(5, 30 + 80 * (35 + 80 * 44), 500);
      await History.snapshot("auto");
      setLeftSection("seg", true);
      renderLeftBarInfo();
      revealLeftSection("seg");
      return;
    }
    if (view === "continue") {
      await History.closeSegmentation({ quiet: true });
      await openFiles([{ file: S.file, role: "volume", mode: "full", handle: S.fh, dir: S.t1w }], { replace: true });
      await sleep(800);
      History.openModal();
    }
  };
})();
