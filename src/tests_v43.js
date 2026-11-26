// v4.3 tests
//   #v43        the mouse wheel zooms (a notch = one ×1.25 step, at once; trackpad momentum is
//               dropped) and never changes the slice; slices step only with arrow up / down
//               and + / −; full paths: a picked folder's location is asked once, then the
//               project folder, versions, files and dialogs show full paths
//   #ui43=<view> states for screenshots with shot_live.sh (versions, newseg, toast)
(function () {
  const T = window.V4TESTS;
  const H = () => window.__T;
  const out = (s) => H().out(s);
  const expect = (c, w) => H().expect(c, w);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const toastText = () => document.getElementById("toastBanner").textContent;
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  async function td(name) {
    const r = await fetch(`/td/${encodeURIComponent(name)}`);
    if (!r.ok) throw new Error(`fetch ${name}: ${r.status}`);
    return new File([await r.blob()], name);
  }
  async function listTree(dir, prefix = "") {
    const outl = [];
    for await (const [name, h] of dir.entries()) {
      if (h.kind === "directory") outl.push(...(await listTree(h, `${prefix}${name}/`)));
      else outl.push({ path: `${prefix}${name}`, h });
    }
    return outl;
  }
  const BASE = "C:\\Users\\tester\\Downloads";

  // An OPFS folder tree that stands for C:\Users\tester\Downloads\T1w_template, holding ref.nii.gz
  async function makeScanFolder() {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry("v43home", { recursive: true }).catch(() => {});
    const home = await root.getDirectoryHandle("v43home", { create: true });
    const t1w = await home.getDirectoryHandle("T1w_template", { create: true });
    const other = await home.getDirectoryHandle("other", { create: true });
    const f = await td("ref.nii.gz");
    const fh = await t1w.getFileHandle("ref.nii.gz", { create: true });
    const w = await fh.createWritable();
    await w.write(f);
    await w.close();
    return { home, t1w, other, fh, file: await fh.getFile() };
  }

  T.v43 = async () => {
    expect(/^\d+\.\d+( stage [A-Z])? \(\d{4}-\d\d-\d\d\)$/.test(APP_VERSION) && (parseFloat(APP_VERSION) >= 4.3 || /^MARVIN v/.test(document.title)), `APP_VERSION is 4.3 or later (${APP_VERSION})`); // MARVIN 1.0: every MARVIN version (1.0 on) comes after DisplayPad 5.0d
    const downloads = [];
    window.downloadBlob = (blob, filename) => downloads.push({ blob, filename });
    window.confirm = () => true;
    const prompts = [];
    let answer = () => null;
    window.prompt = (msg, def) => {
      prompts.push(String(msg));
      return answer(String(msg), def);
    };

    // ---------------- wheel = zoom, never the slice ----------------
    const S = await makeScanFolder();
    await openFiles([{ file: S.file, role: "volume", mode: "full", handle: S.fh, dir: S.t1w }], { replace: true });
    await frame();
    const axis = 2;
    const v = views[axis];
    const canvas = document.getElementById(v.canvasId);
    // a point at 40 % / 55 % of the view, from the canvas position at the time of the event
    const at = () => {
      const r = canvas.getBoundingClientRect();
      return [r.left, r.top, Math.round(r.left + r.width * 0.4), Math.round(r.top + r.height * 0.55)]; // events carry whole pixels
    };
    const wheel = (o) => {
      const [, , cx, cy] = at();
      const e = new WheelEvent("wheel", { clientX: cx, clientY: cy, bubbles: true, cancelable: true, deltaMode: 0, ...o });
      canvas.dispatchEvent(e);
      return e;
    };
    const imgPoint = () => {
      const [l, t, cx, cy] = at();
      const m = computeViewMetrics(v);
      return [(cx - l - m.offsetX) / m.scaleX, (cy - t - m.offsetY) / m.scaleY];
    };
    resetViewZoom(axis);
    await frame();
    state.cursor[axis] = Math.floor([NX, NY, NZ][axis] / 2);
    const slice0 = state.cursor[axis];
    const z0 = v.zoom;
    await sleep(300);
    const p0 = imgPoint();
    let e = wheel({ deltaY: -100 });
    const p1 = imgPoint();
    await frame();
    expect(e.defaultPrevented, "the wheel event is taken by the view (no page scroll)");
    expect(state.cursor[axis] === slice0, `a wheel notch does not change the slice (${state.cursor[axis]} = ${slice0})`);
    expect(Math.abs(v.zoom / z0 - 1.25) < 1e-9, `a wheel notch zooms in by exactly ×1.25, at once (${(v.zoom / z0).toFixed(4)})`);
    expect(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) < 1e-6, `the point under the pointer stays put (moved ${Math.hypot(p1[0] - p0[0], p1[1] - p0[1]).toExponential(1)} px)`);
    wheel({ deltaY: 3, deltaMode: 1 }); // 3 lines = one notch in Firefox
    await frame();
    expect(Math.abs(v.zoom / z0 - 1) < 1e-9, `a notch in line units zooms back out (×${(v.zoom / z0).toFixed(4)})`);
    for (let n = 0; n < 6; n++) wheel({ deltaY: -100 }); // fast spinning: every notch counts, no momentum filter
    await frame();
    expect(Math.abs(v.zoom / z0 - Math.pow(1.25, 6)) < 1e-6, `6 quick notches zoom ×1.25^6 (×${(v.zoom / z0).toFixed(3)})`);
    wheel({ deltaY: -100, shiftKey: true });
    wheel({ deltaX: 100, deltaY: 0, shiftKey: true });
    await frame();
    expect(state.cursor[axis] === slice0, "Shift + wheel does not change the slice either");
    resetViewZoom(axis);
    await frame();

    // trackpad: small deltas zoom in proportion; the momentum tail is dropped
    const st = { t: 0, prev: 0, peak: 0, falls: 0, tail: false };
    const mags = [2, 4, 8, 12, 12, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
    let t = 1000;
    const fs = mags.map((m) => wheelZoomFactor({ deltaY: -m, deltaX: 0, deltaMode: 0 }, st, (t += 8)));
    out(`trackpad factors: ${fs.map((f) => f.toFixed(4)).join(" ")}`);
    expect(Math.abs(fs[0] - Math.exp(2 * 0.004)) < 1e-12, `small trackpad delta zooms in proportion (×${fs[0].toFixed(4)} for 2 px)`);
    expect(fs.slice(0, 10).every((f) => f > 1), "the gesture zooms while the fingers move (first 10 events)");
    expect(fs.slice(10).every((f) => f === 1), "the momentum tail after the fingers stop is dropped (last 5 events)");
    expect(wheelZoomFactor({ deltaY: -6, deltaX: 0, deltaMode: 0 }, st, (t += 8)) > 1, "the fingers speeding up again zoom again");
    t += 300;
    expect(wheelZoomFactor({ deltaY: 3, deltaX: 0, deltaMode: 0 }, st, t) < 1, "after a pause, a new gesture zooms at once");
    const pinch = wheelZoomFactor({ deltaY: -10, deltaX: 0, deltaMode: 0, ctrlKey: true }, st, (t += 8));
    expect(Math.abs(pinch - Math.exp(0.1)) < 1e-12, `pinch (Ctrl + wheel) zooms ×${pinch.toFixed(4)} for 10 px`);
    expect(wheelZoomFactor({ deltaY: -100000, deltaX: 0, deltaMode: 0 }, st, (t += 8)) === Math.pow(1.25, 3), "one huge event is at most 3 notches");

    // ---------------- keys: only arrow up / down and + / − step slices ----------------
    const key = (k, o = {}) => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...o }));
    document.activeElement && document.activeElement.blur && document.activeElement.blur();
    setActiveAxis(axis);
    state.cursor[axis] = slice0;
    const steps = [
      ["ArrowUp", {}, 1],
      ["ArrowDown", {}, -1],
      ["ArrowUp", { shiftKey: true }, 10],
      ["ArrowDown", { shiftKey: true }, -10],
      ["+", {}, 1],
      ["=", {}, 1],
      ["-", {}, -1],
      ["_", {}, -1],
      ["ArrowLeft", {}, 0],
      ["ArrowRight", {}, 0],
      ["PageUp", {}, 0],
      ["PageDown", {}, 0],
    ];
    for (const [k, o, d] of steps) {
      const before = state.cursor[axis];
      key(k, o);
      const got = state.cursor[axis] - before;
      expect(got === d, `${o.shiftKey ? "Shift + " : ""}${k} steps the slice by ${d} (${got})`);
    }

    // ---------------- full paths ----------------
    expect(History.cleanPath('  "C:\\Users\\x y\\data\\"  ') === "C:\\Users\\x y\\data", `quotes and the last \\ are removed (${History.cleanPath('"C:\\Users\\x y\\data\\"')})`);
    expect(History.cleanPath("file:///C:/Users/x%20y/data/") === "C:\\Users\\x y\\data", `a file:/// address becomes a Windows path (${History.cleanPath("file:///C:/Users/x%20y/data/")})`);
    expect(History.cleanPath("/Users/me/scans/") === "/Users/me/scans", "a Mac path keeps its slashes");
    expect(History.joinPath("C:\\a", "b/c.nii") === "C:\\a\\b\\c.nii" && History.joinPath("/a", ["b", "c"]) === "/a/b/c", "paths are joined with the separator of the computer");

    // the folder picked with the scans: asked once
    answer = (msg) => (msg.includes('"T1w_template"') ? `"${BASE}\\T1w_template\\"` : "");
    const got = await History.askLocation(S.t1w);
    expect(got === `${BASE}\\T1w_template` && prompts.length === 1, `the full path of a picked folder is asked once (${got})`);
    out(`question: ${prompts[0].split("\n")[0]}`);
    expect((await History.askLocation(S.t1w)) === `${BASE}\\T1w_template` && prompts.length === 1, "asked again: not asked, the stored path is used");
    expect((await History.locate(S.fh)) === `${BASE}\\T1w_template\\ref.nii.gz`, "a file inside it gets its full path");
    expect((await History.locate(S.home)) === BASE, "the folder that holds it gets its full path too");
    const nested = await S.t1w.getDirectoryHandle("deeper", { create: true });
    expect((await History.askLocation(nested)) === `${BASE}\\T1w_template\\deeper` && prompts.length === 1, "a folder inside it is not asked");
    let threw = "";
    try {
      await History.setLocation(S.t1w, "C:\\Users\\tester\\Downloads\\wrong_name");
    } catch (err) {
      threw = err.message;
    }
    expect(/does not end with the folder name/.test(threw), `a path that does not end with the folder's name is refused (${threw})`);
    threw = "";
    try {
      await History.setLocation(S.t1w, "Downloads\\T1w_template");
    } catch (err) {
      threw = err.message;
    }
    expect(/not a full path/.test(threw), `a relative path is refused (${threw})`);
    expect((await History.locate(S.t1w)) === `${BASE}\\T1w_template`, "a refused path keeps the stored one");
    // skipping: asked once, then never again for that folder
    const n0 = prompts.length;
    expect((await History.askLocation(S.other)) === "" && prompts.length === n0 + 1, "an empty answer skips the folder");
    expect((await History.askLocation(S.other)) === "" && prompts.length === n0 + 1, "a skipped folder is not asked again");
    // stored in browser storage
    const stored = await new Promise((res) => {
      const rq = indexedDB.open("mni-displaypad-history");
      rq.onsuccess = () => {
        const g = rq.result.transaction("settings").objectStore("settings").get("folderLocations");
        g.onsuccess = () => res(g.result);
        g.onerror = () => res(null);
      };
      rq.onerror = () => res(null);
    });
    expect(stored && stored.list && stored.list.some((l) => l.path === `${BASE}\\T1w_template`), `the folder paths are kept in browser storage (${stored ? stored.list.length : 0} entries)`);

    // the Files list shows the scan's full path
    await History.refreshLayerPaths();
    const R = layers.find((x) => x.name === "ref.nii.gz");
    expect(R && R.fullPath === `${BASE}\\T1w_template\\ref.nii.gz`, `the open scan knows its full path (${R && R.fullPath})`);
    toggleLayersPanel(true);
    selectedLayer = R;
    renderLayersPanel();
    const lp = document.querySelector("[data-layer-path]");
    expect(lp && lp.textContent === `${BASE}\\T1w_template\\ref.nii.gz`, `Files shows the full path (${lp && lp.textContent})`);

    // New segmentation: the dialog, the toast, the project
    openNewSegmentationDialog({});
    Object.assign(newSegUI, { name: "Path seg", nameTouched: true, format: "nii.gz", autosave: 1, where: "folder", folder: S.t1w });
    await refreshNewSegFolderPath();
    const sub = History.slug("Path seg");
    const dlgFull = document.querySelector('#newSegModalBody [data-nsp="full"]');
    expect(dlgFull && dlgFull.textContent === `${BASE}\\T1w_template\\${sub}\\`, `the dialog shows the full project folder (${dlgFull && dlgFull.textContent})`);
    await createSegmentationFromDialog();
    const projDir = `${BASE}\\T1w_template\\${sub}`;
    expect(History.folderInfo().full === projDir && History.folderInfo().dir === `${projDir}\\`, `folderInfo has the full path (${History.folderInfo().full})`);
    expect(toastText().includes(`created in ${projDir}\\`), `the created toast names the full folder (${toastText().slice(0, 120)})`);
    expect(History.folderInfo().rel === `T1w_template/${sub}`, `the relative name is kept for the log (${History.folderInfo().rel})`);

    // a checkpoint says where its file is, and the file is there
    answer = (msg, def) => (msg.startsWith("Name for this version") ? "Checkpoint test" : "");
    await History.promptSaveVersion();
    const tt = toastText();
    out(`checkpoint toast: ${tt}`);
    const m = /as (C:\\.+\\versions\\(v\d{4}_\d{8}-\d{6}_manual\.labels\.nii\.gz))$/.exec(tt);
    expect(!!m && m[1].startsWith(`${projDir}\\versions\\`), "the checkpoint toast gives the full path of the version file");
    const files = await listTree(S.t1w);
    expect(!!m && files.some((f) => f.path === `${sub}/versions/${m[2]}`), `that file is in the project folder (${m && m[2]})`);
    const bt = document.getElementById("toastBanner");
    expect(getComputedStyle(bt).overflowWrap === "anywhere", "long toasts wrap");

    // the Versions window
    History.openModal();
    await sleep(400);
    const fp = document.querySelector('#historyModalBody [data-hist="folder-path"]');
    expect(fp && fp.textContent === `${projDir}\\`, `Versions shows the full project folder (${fp && fp.textContent})`);
    const vp = [...document.querySelectorAll('#historyModalBody [data-hist="vpath"]')].map((x) => x.textContent);
    expect(vp.length >= 2 && vp.every((x) => x.startsWith(`${projDir}\\versions\\v000`)), `every version row has its full path (${vp.length} rows, ${vp[0]})`);
    const body = document.getElementById("historyModalBody").textContent;
    expect(body.includes(`${projDir}\\${sub}.nii.gz`), "Versions shows the full path of the current labels file");
    expect(!!document.querySelector('#historyModalBody [data-act="copy-path"]') && !!document.querySelector('#historyModalBody [data-act="folder-path"]'), "Copy path and Change full path… buttons");
    await sleep(500);
    History.updateStatusChip();
    const chipTitle = (document.getElementById("btnHistory") || {}).title || "";
    expect(chipTitle.includes(`${projDir}\\`), `the status chip's tooltip has the full path (${chipTitle.slice(0, 120)})`);

    // change the full path by hand (Versions ▸ Change full path…)
    answer = () => "D:\\data\\T1w_template";
    await History.promptLocation();
    expect(History.folderInfo().full === `D:\\data\\T1w_template\\${sub}`, `Change full path… updates every path (${History.folderInfo().full})`);
    answer = () => `${BASE}\\T1w_template`;
    await History.promptLocation();

    // Save moved volume and downloads say where
    const dests = movedDestinations();
    expect(dests[0][1] === `Project folder (${projDir}\\moved\\)`, `Save moved: project folder destination with full path (${dests[0][1]})`);
    expect(dests.some((d) => d[0] === "download" && /download folder/.test(d[1])), "Save moved: downloads say where they go");
    await History.downloadCurrent();
    expect(/downloaded to your browser's download folder/.test(toastText()) && downloads.length > 0, `a download says where it goes (${toastText()})`);

    // continuing the project later: the path is known at once (no question)
    const nq = prompts.length;
    await History.closeSegmentation({ quiet: true });
    const proj = (await (async () => {
      const rq = indexedDB.open("mni-displaypad-history");
      return new Promise((res) => {
        rq.onsuccess = () => {
          const g = rq.result.transaction("projects").objectStore("projects").getAll();
          g.onsuccess = () => res(g.result);
        };
      });
    })()).find((p) => p.name === "Path seg");
    await History.continueProject(proj);
    await sleep(300);
    expect(prompts.length === nq && History.folderInfo().full === projDir, `Continue: full path known without asking (${History.folderInfo().full})`);
    expect(toastText().includes(`Files: ${projDir}\\`), `the restored toast says where the files are (${toastText().slice(0, 140)})`);

    // toasts stay longer when they are long
    showToast("x".repeat(220));
    await sleep(3200);
    expect(bt.style.opacity === "1", "a long toast is still shown after 3 s");
    showToast("short");
    await sleep(2700);
    expect(bt.style.opacity === "0", "a short toast is gone after 2.7 s");
    closeModal("historyModal");
  };

  // #ui43=<view>: states for screenshots
  T.ui43 = async (view) => {
    window.prompt = (msg) => (msg.includes('"T1w_template"') ? `${BASE}\\T1w_template` : msg.startsWith("Name") ? "Checkpoint 10/11/2026, 15:09:07" : "");
    window.downloadBlob = () => {};
    const S = await makeScanFolder();
    await History.askLocation(S.t1w);
    await openFiles([{ file: S.file, role: "volume", mode: "full", handle: S.fh, dir: S.t1w }], { replace: true });
    openNewSegmentationDialog({});
    Object.assign(newSegUI, { name: "Template seg", nameTouched: true, format: "mnc", autosave: 5, where: "folder", folder: S.t1w });
    await refreshNewSegFolderPath();
    if (view === "newseg") return;
    await createSegmentationFromDialog();
    await History.promptSaveVersion();
    toggleLayersPanel(true);
    selectedLayer = layers[0];
    renderLayersPanel();
    if (view === "toast") {
      const msg = toastText(); // the checkpoint message, kept on screen for the screenshot
      setInterval(() => showToast(msg), 1500);
      return;
    }
    History.openModal();
  };
})();
