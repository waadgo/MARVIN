// =================================================================================================
// MARVIN 1.5 offline browser test suite (DOC_LEVEL=ULTRA)
// =================================================================================================
//
// PURPOSE:
//   End-to-end browser verification of every MARVIN 1.5 bug fix and new feature using ONLY
//   synthetic test volumes served from `/td/` (`rA.nii.gz`, `rB.nii.gz`, `rC.nii.gz`,
//   `mov_labels.nii.gz`, `mov_labels.lut.txt`, `r_landmarks.json`) — never participant data.
//
// ENTRY POINTS (URL hash):
//   #v15            Standalone offline browser suite verifying:
//                     1. Display Tags (`Tags_for_MarvinDisplay.tag`) vs Register Landmarks
//                        (`Landmarks_for_MarvinRegister.tag`) routing, 2D slice labels, drag/rename/
//                        delete, and lossless Ctrl+Z / Ctrl+Shift+Z Undo/Redo
//                     2. Right Inspector accordion redesign (Dark & Light header contrast vs body
//                        text, all pinned headers visible at once, sticky Collapse all / Show all)
//                     3. Working right-Inspector Files opacity sliders across Display & Register
//                        (Merged overlays & independent label columns)
//                     4. Moved volume's own Register column reflecting live translation, rotation,
//                        and thin-plate spline warps + Moved / Native toggle + exact native-mm tags
//                     5. Simultaneous N-volume Merged opacity overlay (`All (N)` / `Mix…`) and
//                        unambiguous Active Moving distinction (`MOVING` pill/border, `Set moving`,
//                        Merged `Editing: #M -> #T` banner, 3rd-column landmark click guard)
//                     6. Multi-pair Draft isolation, applied chain propagation (`#3 -> #2 -> #1`)
//                        with Undo reversal, pair-aware Landmark Undo, and undoable transform type
//   #v15save        Launcher-connected end-to-end history & safe-save sidecar suite
//                   (`test.html?launcher=dp-test-launcher-key-v15&fresh=1`):
//                     - Post-edit checkpoints (`latest.xfm`, exact `step_count`, Register `.tag`)
//                     - Top-level `#sessionResumeBar` visible even with dock closed (`Minimal`)
//                     - Persisted Undo stack restored across `Continue` (Ctrl+Z works after reload)
//                     - Clearing all landmarks deletes `Landmarks_for_MarvinRegister.tag` on disk
//                     - Display tag auto-save (`*_marvin_tags/Tags_for_MarvinDisplay.tag`) + Continue
//                     - `safeSaveRunCheck` pre-flight catches existing sidecars before batch write
//   #v15shot=<name> Synthetic visual-inspection scenes (`inspector_dark`, `inspector_light`,
//                   `inspector_collapsed`, `register_moved_3vol`) for PNG inspection in
//                   `docs/shots_v15/`.
//
// DEPENDENCIES:
//   Loaded into `test.html` by `src/mktest.py` after `dist.html` and `tests.js`. Uses the test
//   harness `window.V4TESTS` and `window.__T` (`out`, `expect`, `waitFor`).
// =================================================================================================

// Wrap the entire suite in an IIFE so helper functions stay local to this file.
(function () {
  // `T` is the global map of hash-selectable browser test functions created by `tests.js`.
  const T = window.V4TESTS;
  // `H` returns the active test harness handle exposing `out`, `expect`, and `waitFor`.
  const H = () => window.__T;
  // `out` appends one plain-text diagnostic line to the test log posted to `serve.py`.
  const out = (s) => H().out(s);
  // `expect` records one PASS or FAIL assertion with a descriptive diagnostic message.
  const expect = (c, w) => H().expect(!!c, w);
  // `sleep` returns a Promise resolving after `ms` milliseconds for debounced UI timers.
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // `frame` awaits two consecutive `requestAnimationFrame` ticks so rendering finishes cleanly.
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  // `settle` combines two frame pairs around a 240 ms pause so throttled UI rebuilds finish.
  const settle = async () => {
    await frame();
    await sleep(240);
    await frame();
  };
  // `$` selects the first matching DOM element in the document.
  const $ = (s) => document.querySelector(s);
  // `$$` returns a plain Array of all matching DOM elements in the document.
  const $$ = (s) => [...document.querySelectorAll(s)];
  // `rect` returns an element's viewport bounding box (or a zero box when the element is absent).
  const rect = (el) => (el ? el.getBoundingClientRect() : { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });

  // `shown` verifies that `el` is connected, has no hidden ancestor, and has non-zero screen area.
  function shown(el) {
    // Disconnected or null nodes are never visible on screen.
    if (!el || !el.isConnected) return false;
    // Walk up to `document.body` checking computed `display` and `visibility`.
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.visibility === "hidden" || cs.display === "none") return false;
    }
    // Check that the rendered box occupies positive width and height.
    const r = rect(el);
    return r.width > 0.5 && r.height > 0.5;
  }

  // `td` fetches a synthetic test file from `/td/<name>` and wraps its bytes in a browser `File`.
  async function td(name) {
    // Request the file with caching disabled so runs stay reproducible.
    const r = await fetch(`/td/${encodeURIComponent(name)}`, { cache: "no-store" });
    // Fail loudly if the test server cannot serve the fixture.
    if (!r.ok) throw new Error(`fetch /td/${name}: ${r.status}`);
    // Return a `File` carrying the fixture filename for role/extension detection.
    return new File([await r.blob()], name);
  }

  // `grabCanvas` snapshots the RGBA pixel buffer of an HTMLCanvasElement for pixel-diff checks.
  function grabCanvas(c) {
    // Guard against missing or zero-sized canvases before calling `getImageData`.
    if (!c || !c.width || !c.height) return null;
    // Read all RGBA bytes as a `Uint8ClampedArray`.
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    // Return dimensions and raw byte buffer together.
    return { w: c.width, h: c.height, d };
  }

  // `picDiff` counts how many pixels differ by more than `tol` grey levels across any channel.
  function picDiff(a, b, tol = 2) {
    // Mismatched or missing snapshots report `Infinity` so equality checks fail cleanly.
    if (!a || !b || a.w !== b.w || a.h !== b.h) return Infinity;
    // Count changed pixels across the RGBA buffer (4 bytes per pixel).
    let changed = 0;
    for (let i = 0; i < a.d.length; i += 4) {
      const dr = Math.abs(a.d[i] - b.d[i]);
      const dg = Math.abs(a.d[i + 1] - b.d[i + 1]);
      const db = Math.abs(a.d[i + 2] - b.d[i + 2]);
      const da = Math.abs(a.d[i + 3] - b.d[i + 3]);
      if (dr > tol || dg > tol || db > tol || da > tol) changed++;
    }
    // DEBUG CHECK: `changed === 0` proves identical pixel rendering; `changed >= 50` proves visible change.
    return changed;
  }

  // `axialOf` returns the axial (axis 2) canvas of a Register space `sp`.
  function axialOf(sp) {
    // Find the view object whose axis index is `2` (axial).
    const v = sp && sp.views ? sp.views.find((x) => x.axis === 2) : null;
    // Return its canvas element or `null`.
    return v ? v.canvas : null;
  }

  // `sendKey` dispatches a synthetic keyboard event (e.g. Ctrl+Z) on `document.body`.
  function sendKey(key, opts = {}) {
    // Construct a bubbling, cancelable KeyboardEvent matching browser shortcuts.
    const ev = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...opts });
    // Dispatch it onto `document.body` where MARVIN's global key listener catches it.
    document.body.dispatchEvent(ev);
  }

  // `ptr` dispatches a synthetic mouse PointerEvent on `el` at viewport coordinates `(x, y)`.
  function ptr(el, type, x, y, opts = {}) {
    // Construct a primary mouse PointerEvent with explicit button state.
    const ev = new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      pointerId: opts.id ?? 15,
      pointerType: "mouse",
      button: type === "pointermove" ? -1 : (opts.button ?? 0),
      buttons: type === "pointerup" ? 0 : (opts.buttons ?? 1),
      isPrimary: true,
    });
    // Dispatch the pointer event onto the target canvas or control.
    el.dispatchEvent(ev);
  }

  // ===============================================================================================
  // #v15 — Standalone MARVIN 1.5 verification (100% synthetic volumes, zero participant data)
  // ===============================================================================================
  T.v15 = async () => {
    // Stub interactive browser prompts and download triggers so the suite runs non-interactively.
    window.confirm = () => true;
    // Track every exported file blob when legacy stub mode is active.
    const downloads = [];
    const origDownload = window.downloadBlob;
    window.downloadBlob = (blob, name) => downloads.push({ blob, name });

    try {
      // Reset warnings, render mask, and theme to a clean Dark starting state.
      historyWarnClear();
      viewMaskToggle(false);
      setSetting("theme", "dark");

      // Open three synthetic volumes (`rA.nii.gz`, `rB.nii.gz`, `rC.nii.gz`) plus a synthetic label map.
      await openFiles(
        [
          { file: await td("rA.nii.gz"), role: "volume", mode: "full" },
          { file: await td("rB.nii.gz"), role: "volume", mode: "full" },
          { file: await td("rC.nii.gz"), role: "volume", mode: "full" },
          { file: await td("mov_labels.lut.txt"), role: "lut" },
          { file: await td("mov_labels.nii.gz"), role: "labels", mode: "full" },
        ],
        { replace: true },
      );
      await settle();

      // Locate each synthetic layer by filename so indices never depend on ordering quirks.
      const A = layers.find((L) => /rA/.test(L.fileName));
      const B = layers.find((L) => /rB/.test(L.fileName));
      const C = layers.find((L) => /rC/.test(L.fileName));
      const Lab = layers.find((L) => L.kind === "labels");
      // DEBUG CHECK: all four synthetic layers must be loaded before feature assertions run.
      expect(!!(A && B && C && Lab), "[1.5 setup] Opened 3 synthetic volumes (rA, rB, rC) + label map");

      // -------------------------------------------------------------------------------------------
      // 1. Display Tags (`Tags_for_MarvinDisplay.tag`) vs Register Landmarks (`Landmarks_for_MarvinRegister.tag`)
      // -------------------------------------------------------------------------------------------
      {
        // Build minimal 1-volume and 2-volume MNI `.tag` text payloads.
        const dispTagText = 'MNI Tag Point File\nVolumes = 1;\nPoints =\n 0.0 0.0 0.0 "AC"\n 5.0 -4.0 2.0 "PC";\n';
        const regTagText = 'MNI Tag Point File\nVolumes = 2;\nPoints =\n 0.0 0.0 0.0 1.0 0.0 0.0 "L1"\n 6.0 2.0 1.0 7.0 2.0 1.0 "L2";\n';

        // Verify automatic role detection separates 1-volume Display tags from 2-volume Register landmarks.
        const r1 = detectTagRoleFromText(dispTagText, "Tags_for_MarvinDisplay.tag");
        const r2 = detectTagRoleFromText(regTagText, "Landmarks_for_MarvinRegister.tag");
        const r3 = detectTagRoleFromText(dispTagText, "generic_points.tag");
        const r4 = detectTagRoleFromText(regTagText, "generic_pairs.tag");
        expect(
          r1 === "tag_display" && r2 === "tag_register" && r3 === "tag_display" && r4 === "tag_register",
          `[1.5 tags-vs-lm] Role detection separates 1-vol Display vs 2-vol Register (${r1}/${r2}/${r3}/${r4})`,
        );

        // Switch to Display, clear existing tags, and load the 1-volume `.tag` via `openFiles`.
        setWorkspaceMode("display");
        state.tagMarkers = [];
        lmUI.list = [];
        await settle();
        const dispFile = new File([dispTagText], "Tags_for_MarvinDisplay.tag", { type: "text/plain" });
        await openFiles([{ file: dispFile, role: "tag_display" }], { replace: false });
        await settle();
        const loadedDispOk = state.tagMarkers.length === 2 && state.tagMarkers[0].name === "AC" && lmUI.list.length === 0;

        // Verify default export filenames clearly distinguish Display Tags vs Register Landmarks.
        downloads.length = 0;
        await exportMniTagFile();
        const dispExportName = downloads.length ? downloads[downloads.length - 1].name : "";
        const regExportName = lmTagName(A, B);
        expect(
          loadedDispOk &&
            /_Tags_for_MarvinDisplay\.tag$/.test(dispExportName) &&
            /_Landmarks_for_MarvinRegister\.tag$/.test(regExportName),
          `[1.5 tags-vs-lm] 1-vol .tag loaded into Display (${state.tagMarkers.length} tags, 0 lm); export names: ${dispExportName} | ${regExportName}`,
        );

        // Verify Display tag 2D slice labels render visibly on `#canvasAxial` (pixels change vs empty tags).
        const firstTag = state.tagMarkers[0];
        state.cursor = firstTag.ijk.slice();
        markViewsDirty();
        await settle();
        const withTagsPic = grabCanvas($("#canvasAxial"));
        const savedMarkers = state.tagMarkers.slice();
        state.tagMarkers = [];
        markViewsDirty();
        await settle();
        const withoutTagsPic = grabCanvas($("#canvasAxial"));
        state.tagMarkers = savedMarkers;
        markViewsDirty();
        await settle();
        const tagDiffPx = picDiff(withTagsPic, withoutTagsPic, 2);
        // DEBUG CHECK: rendering marker dot + `"AC"` text label must change well over 25 pixels.
        expect(tagDiffPx >= 25, `[1.5 display-tags] Visible Display tag dot & text label drawn on 2D slice (${tagDiffPx} px differ)`);

        // Verify Display tag Undo/Redo across place, drag-move, rename, and delete without loss of progress.
        recResetAll();
        const count0 = state.tagMarkers.length;
        // Step A: drop a new tag at the cursor.
        placeMarkerAtCursor();
        await frame();
        const countAfterAdd = state.tagMarkers.length;
        const addedTag = state.tagMarkers[state.tagMarkers.length - 1];
        const origIjk = addedTag.ijk.slice();

        // Step B: drag that tag point using the Tag tool (`P`) on `#canvasAxial`.
        // `voxelToSliceUV(2, i, j, k)` converts voxel coordinates to axial slice `(u, v)` indices,
        // and `computeViewMetrics(axView)` provides `{ offsetX, offsetY, scaleX, scaleY }` to map
        // slice pixels to canvas-local CSS coordinates.
        pickTool("tag", { quiet: true });
        await frame();
        const axView = views[2];
        const axCanvas = axView.canvas;
        const m = axView.metrics || computeViewMetrics(axView);
        const cr = rect(axCanvas);
        const [origU, origV] = voxelToSliceUV(2, origIjk[0], origIjk[1], origIjk[2]);
        const sx0 = cr.left + m.offsetX + (origU + 0.5) * m.scaleX;
        const sy0 = cr.top + m.offsetY + (origV + 0.5) * m.scaleY;
        ptr(axCanvas, "pointerdown", sx0, sy0, { id: 151 });
        ptr(axCanvas, "pointermove", sx0 + 20, sy0 - 16, { id: 151 });
        ptr(axCanvas, "pointerup", sx0 + 20, sy0 - 16, { id: 151 });
        await frame();
        const movedIjk = state.tagMarkers[state.tagMarkers.length - 1].ijk.slice();
        const dragChangedIjk = movedIjk[0] !== origIjk[0] || movedIjk[1] !== origIjk[1];

        // Step C: undoable Rename via the Objects drawer tag list button (`✎`) with stubbed prompt.
        const origPrompt = window.prompt;
        window.prompt = () => "TargetPoint";
        if ($("#objectsDrawer").classList.contains("hidden")) toggleObjectsDrawer();
        tagsChanged();
        await frame();
        const renameBtns = $$('#tagMarkerList [data-tag-act="rename"]');
        if (renameBtns.length) renameBtns[renameBtns.length - 1].click();
        window.prompt = origPrompt;
        await frame();
        const renamedOk = state.tagMarkers[state.tagMarkers.length - 1].name === "TargetPoint";

        // Step D: undoable Delete via the Objects drawer tag list button (`✕`, `data-tag-act="del"`).
        const delBtns = $$('#tagMarkerList [data-tag-act="del"]');
        if (delBtns.length) delBtns[delBtns.length - 1].click();
        await frame();
        const deletedOk = state.tagMarkers.length === count0;

        // Undo 4 times (Delete -> Rename -> Drag -> Place) and verify exact restoration at each step!
        sendKey("z", { ctrlKey: true });
        await frame();
        const undoDelOk = state.tagMarkers.length === countAfterAdd && state.tagMarkers[state.tagMarkers.length - 1].name === "TargetPoint";
        sendKey("z", { ctrlKey: true });
        await frame();
        const undoRenameOk = state.tagMarkers[state.tagMarkers.length - 1].name !== "TargetPoint";
        sendKey("z", { ctrlKey: true });
        await frame();
        const undoDragIjk = state.tagMarkers[state.tagMarkers.length - 1].ijk;
        const undoDragOk = undoDragIjk[0] === origIjk[0] && undoDragIjk[1] === origIjk[1];
        sendKey("z", { ctrlKey: true });
        await frame();
        const undoAddOk = state.tagMarkers.length === count0;

        // Redo 3 times (Place -> Drag -> Rename) and verify exact forward restoration!
        sendKey("z", { ctrlKey: true, shiftKey: true });
        sendKey("z", { ctrlKey: true, shiftKey: true });
        sendKey("z", { ctrlKey: true, shiftKey: true });
        await frame();
        const redoOk =
          state.tagMarkers.length === countAfterAdd &&
          state.tagMarkers[state.tagMarkers.length - 1].name === "TargetPoint" &&
          state.tagMarkers[state.tagMarkers.length - 1].ijk[0] === movedIjk[0];

        // Close Objects drawer and return to Crosshair tool cleanly.
        if (!$("#objectsDrawer").classList.contains("hidden")) toggleObjectsDrawer();
        pickTool("cross", { quiet: true });
        expect(
          countAfterAdd === count0 + 1 && dragChangedIjk && renamedOk && deletedOk && undoDelOk && undoRenameOk && undoDragOk && undoAddOk && redoOk,
          `[1.5 display-undo] Tag place/drag/rename/delete + 4x Ctrl+Z + 3x Ctrl+Shift+Z lossless (add=${countAfterAdd === count0 + 1}, drag=${dragChangedIjk}, ren=${renamedOk}, del=${deletedOk}, uDel=${undoDelOk}, uRen=${undoRenameOk}, uDrag=${undoDragOk}, uAdd=${undoAddOk}, redo=${redoOk})`,
        );

        // Verify opening a 2-volume `.tag` routes directly into Register landmarks (without adding Display tags).
        const dispCountBeforeRegTag = state.tagMarkers.length;
        const regFile = new File([regTagText], "Landmarks_for_MarvinRegister.tag", { type: "text/plain" });
        await openFiles([{ file: regFile, role: "tag_register" }], { replace: false });
        await settle();
        const routedToReg = ui50.ws === "register" && lmUI.list.length === 2 && state.tagMarkers.length === dispCountBeforeRegTag;
        expect(routedToReg, `[1.5 tags-vs-lm] 2-vol .tag routes directly to Register (${lmUI.list.length} lm, Display tags untouched=${state.tagMarkers.length === dispCountBeforeRegTag})`);
      }

      // -------------------------------------------------------------------------------------------
      // 2. Right Inspector Accordion Redesign (Dark & Light header contrast + Collapse all / Show all)
      // -------------------------------------------------------------------------------------------
      {
        setWorkspaceMode("display");
        dpcApplyPreset("everything", "both");
        await settle();

        // Check that all pinned Display dropdown headers are visible at the same time (no single-tab hiding).
        const dispSecIds = ["sec_cross", "sec_files", "sec_vis", "sec_seg", "sec_rec"];
        const allHeadersShown = dispSecIds.every((id) => shown($(`#${id} > .dp-sec-head`)));
        const colBtn = $('#dpcInsBar [data-ins-collapse-all]');
        const expBtn = $('#dpcInsBar [data-ins-expand-all]');
        const insSticky = getComputedStyle($("#dpcInsBar")).position === "sticky";

        // Verify header color & background are distinctly different from inner dropdown body text in Dark & Light themes.
        const checkHeaderDistinct = async (themeName) => {
          setSetting("theme", themeName);
          await frame();
          const headCs = getComputedStyle($("#sec_files > .dp-sec-head"));
          const bodyCs = getComputedStyle($("#secBody_files"));
          const headBg = headCs.backgroundColor;
          const headCol = headCs.color;
          const bodyCol = bodyCs.color;
          // Non-transparent tinted header background + accent text distinct from body text.
          return headBg !== "rgba(0, 0, 0, 0)" && headBg !== "transparent" && headCol !== bodyCol;
        };
        const darkDistinct = await checkHeaderDistinct("dark");
        const lightDistinct = await checkHeaderDistinct("light");
        setSetting("theme", "dark");
        await frame();

        // Click `Collapse all`: every pinned section collapses while every header stays visible!
        colBtn.click();
        await frame();
        const allCollapsed = dispSecIds.every((id) => $(`#${id}`).classList.contains("dp-sec-closed") && shown($(`#${id} > .dp-sec-head`)));

        // Click `Show all`: every pinned section expands cleanly!
        expBtn.click();
        await frame();
        const allExpanded = dispSecIds.every((id) => !$(`#${id}`).classList.contains("dp-sec-closed") && shown($(`#${id} > .dp-sec-body`)));

        expect(
          allHeadersShown && shown(colBtn) && shown(expBtn) && insSticky && darkDistinct && lightDistinct && allCollapsed && allExpanded,
          `[1.5 inspector] Headers always visible (${allHeadersShown}), sticky bar (${insSticky}), Dark/Light distinct (${darkDistinct}/${lightDistinct}), Collapse all (${allCollapsed}), Show all (${allExpanded})`,
        );
      }

      // -------------------------------------------------------------------------------------------
      // 3. Working Right-Inspector `Files` Opacity Sliders (Display + Register)
      // -------------------------------------------------------------------------------------------
      {
        // In Display: make B visible with a distinct LUT (`hot`) on top of A, then slide B's opacity in Files!
        setWorkspaceMode("display");
        setLeftSection("files", true);
        B.disp.lutName = "hot";
        B.opacity = 1;
        setLayerVisible(Lab, false);
        renderLayersPanel();
        markViewsDirty(true);
        await settle();
        const dispOp100 = grabCanvas($("#canvasAxial"));
        const opSliderDisp = $(`#layersPanelBody [data-layer="${B.id}"] [data-act="opacity"]`);
        opSliderDisp.value = "25";
        opSliderDisp.dispatchEvent(new Event("input", { bubbles: true }));
        await settle();
        const dispOp25 = grabCanvas($("#canvasAxial"));
        const dispValTxt = ($(`#layersPanelBody [data-opval="${B.id}"]`) || {}).textContent || "";
        const dispOpDiff = picDiff(dispOp100, dispOp25, 2);
        // Restore B opacity to 100% and re-enable label layer.
        opSliderDisp.value = "100";
        opSliderDisp.dispatchEvent(new Event("input", { bubbles: true }));
        setLayerVisible(Lab, true);
        await settle();

        // In Register: slide B's opacity in the right Inspector `Files` panel -> MUST visibly change Merged!
        setWorkspaceMode("register");
        setRegisterLayout("columns");
        regSetTarget(A);
        regSetMoving(B);
        await settle();
        const regOp100 = grabCanvas(axialOf(regMergedSpace()));
        const opSliderReg = $(`#layersPanelBody [data-layer="${B.id}"] [data-act="opacity"]`);
        opSliderReg.value = "20";
        opSliderReg.dispatchEvent(new Event("input", { bubbles: true }));
        await settle();
        const regOp20 = grabCanvas(axialOf(regMergedSpace()));
        const regOpDiff = picDiff(regOp100, regOp20, 2);

        // Also test label opacity slider in Inspector `Files` -> visibly changes the dedicated label column!
        const labSp = regUI.spaces.get(Lab.id);
        const labOp100 = grabCanvas(axialOf(labSp));
        const opSliderLab = $(`#layersPanelBody [data-layer="${Lab.id}"] [data-act="opacity"]`);
        opSliderLab.value = "15";
        opSliderLab.dispatchEvent(new Event("input", { bubbles: true }));
        await settle();
        const labOp15 = grabCanvas(axialOf(labSp));
        const labOpDiff = picDiff(labOp100, labOp15, 2);

        // Restore opacities cleanly.
        opSliderReg.value = "100";
        opSliderReg.dispatchEvent(new Event("input", { bubbles: true }));
        opSliderLab.value = "70";
        opSliderLab.dispatchEvent(new Event("input", { bubbles: true }));
        await settle();

        expect(
          dispOpDiff >= 50 && dispValTxt.trim() === "25%" && regOpDiff >= 50 && labOpDiff >= 20,
          `[1.5 opacity-sliders] Inspector Files opacity updates Display (${dispOpDiff} px, label="${dispValTxt.trim()}"), Register Merged (${regOpDiff} px), and Label col (${labOpDiff} px)`,
        );
      }

      // -------------------------------------------------------------------------------------------
      // 4. Moved Volume's OWN Column reflects movement/rotation/TPS + Moved/Native toggle
      // -------------------------------------------------------------------------------------------
      {
        // Hide label column temporarily to keep focus on A, B, C columns.
        setLayerVisible(Lab, false);
        setWorkspaceMode("register");
        setRegisterLayout("columns");
        regSetTarget(A);
        regSetMoving(B);
        alignReset(B);
        alignReset(C);
        await settle();

        // Snapshot B's own column at Identity before moving it.
        const colBeforeMove = grabCanvas(axialOf(regSpaceOf(B)));
        // Translate B by (+8, -6, 0) mm and rotate by 12 deg.
        alignSetParam(B, "tx", 8);
        alignSetParam(B, "ty", -6);
        alignSetParam(B, "rz", 12);
        recFlushPending();
        await settle();
        const colAfterMove = grabCanvas(axialOf(regSpaceOf(B)));
        const moveColDiff = picDiff(colBeforeMove, colAfterMove, 2);

        // Click the `Moved / Native` toggle pill on B's column header -> returns to exact native pixels!
        const viewBtn = $(`[data-reg-colview="${B.id}"]`);
        const showsMovedLabel = !!viewBtn && viewBtn.textContent.trim() === "Moved";
        if (viewBtn) viewBtn.click();
        await settle();
        const colNative = grabCanvas(axialOf(regSpaceOf(B)));
        const nativeDiffFromIdentity = picDiff(colBeforeMove, colNative, 2);
        const viewBtn2 = $(`[data-reg-colview="${B.id}"]`);
        const showsNativeLabel = !!viewBtn2 && viewBtn2.textContent.trim() === "Native";
        if (viewBtn2) viewBtn2.click();
        await settle();

        // Verify TPS warp ALSO visibly warps B's own column!
        alignReset(B);
        await settle();
        const colBeforeTps = grabCanvas(axialOf(regSpaceOf(B)));
        const lmDoc = await (await td("r_landmarks.json")).text().then(JSON.parse);
        lmUI.list = lmDoc.landmarks.slice(0, 6).map((row, idx) => ({
          id: idx + 1,
          name: `L${idx + 1}`,
          on: true,
          pts: { [A.id]: row.rA.slice(), [B.id]: row.rB.slice() },
        }));
        lmUI.seq = 6;
        lmUI.active = 1;
        lmUI.kind = "tps";
        lmChanged();
        lmApply();
        await settle();
        const colAfterTps = grabCanvas(axialOf(regSpaceOf(B)));
        const tpsColDiff = picDiff(colBeforeTps, colAfterTps, 2);

        // Clean up warp via Undo so we verify TPS Undo as well.
        sendKey("z", { ctrlKey: true });
        await settle();
        const warpUndone = !B.warp;

        expect(
          moveColDiff >= 100 && showsMovedLabel && nativeDiffFromIdentity === 0 && showsNativeLabel && tpsColDiff >= 50 && warpUndone,
          `[1.5 moved-column] Own column shows translation/rotation (${moveColDiff} px), Moved/Native toggle restores exact native (${nativeDiffFromIdentity} px), TPS warps own column (${tpsColDiff} px), Undo removes warp (${warpUndone})`,
        );
      }

      // -------------------------------------------------------------------------------------------
      // 5. Simultaneous N-Volume Merged Overlay + Unambiguous Active Moving Distinction
      // -------------------------------------------------------------------------------------------
      {
        A.disp.lutName = "gray";
        B.disp.lutName = "hot";
        C.disp.lutName = "viridis";
        regSetTarget(A);
        regSetMoving(B);
        await settle();

        // Verify Active Moving visual cues: amber `MOVING` pill & `.dp-reg-moving-active` on B,
        // `Set moving` on C, `Editing: #2 ... -> #1 ...` banner in Merged, and `All (3)` button!
        const movColActive = $(`[data-reg-col="${regSpaceOf(B).id}"]`).classList.contains("dp-reg-moving-active");
        const movPillShown = shown($(`[data-reg-active-moving="${B.id}"]`));
        const setMovOnC = shown($(`[data-reg-col="${regSpaceOf(C).id}"] .dp-reg-setmov`));
        const pairBannerTxt = ($("[data-reg-active-pair]") || {}).textContent || "";
        const bannerCorrect = pairBannerTxt.includes(B.name) && pairBannerTxt.includes(A.name);
        const allBtn = $("[data-reg-showall]");

        // Click `All (3)` to overlay ALL 3 volumes simultaneously in Merged!
        const merged2Vol = grabCanvas(axialOf(regMergedSpace()));
        if (allBtn) allBtn.click();
        await settle();
        const enabledCount = regMixEnabledVolumes().length;
        const merged3Vol = grabCanvas(axialOf(regMergedSpace()));
        const diff2vs3 = picDiff(merged2Vol, merged3Vol, 2);

        // Change C's opacity slider in Inspector `Files` while all 3 volumes are overlaid -> Merged updates!
        const opC = $(`#layersPanelBody [data-layer="${C.id}"] [data-act="opacity"]`);
        opC.value = "10";
        opC.dispatchEvent(new Event("input", { bubbles: true }));
        await settle();
        const merged3VolLowC = grabCanvas(axialOf(regMergedSpace()));
        const diffOpacity3rd = picDiff(merged3Vol, merged3VolLowC, 2);
        opC.value = "100";
        opC.dispatchEvent(new Event("input", { bubbles: true }));
        await settle();

        // Clicking `Set moving` on C switches active moving highlight and Merged banner to C!
        const setMovBtnC = $(`[data-reg-col="${regSpaceOf(C).id}"] .dp-reg-setmov`);
        if (setMovBtnC) setMovBtnC.click();
        await settle();
        const switchedToC =
          regMoving() === C &&
          $(`[data-reg-col="${regSpaceOf(C).id}"]`).classList.contains("dp-reg-moving-active") &&
          !$(`[data-reg-col="${regSpaceOf(B).id}"]`).classList.contains("dp-reg-moving-active") &&
          ($("[data-reg-active-pair]") || {}).textContent.includes(C.name);

        // Verify landmark click on the 3rd non-pair column (B, while active pair is C -> A) is REJECTED!
        lmUI.list = [];
        lmChanged();
        pickTool("landmark", { quiet: true });
        await frame();
        const bAx = axialOf(regSpaceOf(B));
        const br = rect(bAx);
        ptr(bAx, "pointerdown", br.left + br.width / 2, br.top + br.height / 2, { id: 152 });
        ptr(bAx, "pointerup", br.left + br.width / 2, br.top + br.height / 2, { id: 152 });
        await frame();
        const rejected3rdCol = lmUI.list.length === 0;
        pickTool("cross", { quiet: true });

        expect(
          movColActive && movPillShown && setMovOnC && bannerCorrect && enabledCount === 3 && diff2vs3 >= 50 && diffOpacity3rd >= 30 && switchedToC && rejected3rdCol,
          `[1.5 merged-nvol] ActiveMoving(${movColActive}/${movPillShown}/${setMovOnC}/${bannerCorrect}), All(3) enabled=${enabledCount} (+${diff2vs3}px), 3rd-vol opacity (+${diffOpacity3rd}px), SetMoving->C(${switchedToC}), 3rd-col lm rejected(${rejected3rdCol})`,
        );
      }

      // -------------------------------------------------------------------------------------------
      // 6. Multi-Pair Draft Isolation, Chain Propagation + Undo, Pair-Aware Landmark Undo & Kind Undo
      // -------------------------------------------------------------------------------------------
      {
        // Reset registrations and transforms cleanly with `B -> A` active so `C` has no prior applied card.
        regSetTarget(A);
        regSetMoving(B);
        regObjResetAll();
        recResetAll();
        alignReset(B);
        alignReset(C);
        await settle();

        // Create applied pair `B -> A` and move B by +5 mm along X.
        const regBA = regObjCreate(B, A, { activate: true });
        alignSetParam(B, "tx", 5);
        recFlushPending();
        await settle();

        // Create competing Draft pair `B -> C`: MUST start at Identity (not inherit B -> A's +5 mm!).
        const regBC = regObjCreate(B, C, { activate: false });
        const draftIsIdentity = regBC && !regBC.applied && m4IsIdentity(regObjEffectiveMatrix(regBC), 1e-6);

        // Create chained applied pair `C -> B` (with C shifted +3 mm relative to B -> world X = +8 mm).
        const regCB = regObjCreate(C, B, { activate: true });
        alignSetParam(C, "tx", 3);
        recFlushPending();
        await settle();
        const cBeforeParentMove = C.T[0][3];

        // Now move parent `B` by an additional +4 mm (from 5 to 9): child `C` MUST propagate rigidly (+4 mm)!
        regObjActivate(regBA.id);
        alignSetParam(B, "tx", 9);
        recFlushPending();
        await settle();
        const cAfterParentMove = C.T[0][3];
        const chainPropagated = Math.abs(cAfterParentMove - (cBeforeParentMove + 4)) < 1e-4;

        // Press Ctrl+Z on `B`: BOTH `B` and chained child `C` MUST move cleanly back!
        sendKey("z", { ctrlKey: true });
        await settle();
        const chainUndone = Math.abs(B.T[0][3] - 5) < 1e-4 && Math.abs(C.T[0][3] - cBeforeParentMove) < 1e-4;

        // Pair-aware Landmark Undo + Transform Type persistence:
        // Place a landmark on Pair `B -> A`, switch Transform Type preview from `rigid` to `affine`
        // (persisted on `regBA.landmarks.kind` without cluttering `Ctrl+Z`), then switch to Pair `C -> B`.
        regObjActivate(regBA.id);
        lmUI.list = [];
        lmUI.kind = "rigid";
        lmChanged();
        lmPushUndo("add L1 on BA");
        lmUI.list.push({ id: 1, name: "L1", on: true, pts: { [A.id]: [1, 2, 3], [B.id]: [2, 2, 3] } });
        lmUI.seq = 1;
        lmChanged();
        await frame();
        const kindSel = $('#lmPanelBody [data-lm="kind"]');
        if (kindSel) {
          kindSel.value = "affine";
          kindSel.dispatchEvent(new Event("change", { bubbles: true }));
        }
        await frame();
        const kindChangedToAffine = lmUI.kind === "affine" && regBA.landmarks.kind === "affine";

        // Switch active pair to `C -> B` (0 landmarks), then press Ctrl+Z ONCE:
        // MUST jump straight to undoing `add L1 on BA` on Pair `B -> A` without touching `C -> B`!
        regObjActivate(regCB.id);
        await frame();
        const cbCountBefore = lmUI.list.length;
        sendKey("z", { ctrlKey: true });
        await frame();
        const lmUndone = regObjActive() === regBA && lmUI.list.length === 0;
        const cbUntouched = regCB.landmarks.list.length === cbCountBefore;

        expect(
          draftIsIdentity && chainPropagated && chainUndone && kindChangedToAffine && lmUndone && cbUntouched,
          `[1.5 multipair-undo] DraftIdentity(${draftIsIdentity}), ChainProp(${chainPropagated}), ChainUndo(${chainUndone}), KindPersisted(${kindChangedToAffine}), PairLmUndo(${lmUndone}, CB untouched=${cbUntouched})`,
        );
      }
    } finally {
      // Restore the original `downloadBlob` reference before exiting.
      window.downloadBlob = origDownload;
    }
  };

  // ===============================================================================================
  // #v15save — Launcher-connected MARVIN 1.5 disk history, Continue+Undo, stale-.tag deletion,
  //            Display tag history, and safeSave sidecar pre-flight verification
  // ===============================================================================================
  T.v15save = async () => {
    // Wait for `serve.py`'s sixth test launcher (`dp-test-launcher-key-v15`) to connect and open rA/rB/rC.
    const loaded = await H().waitFor(() => launcherUI.state === "on" && launcherUI.history && layers.length >= 3, 15000);
    expect(loaded, `[1.5 launcher] Connected with history API enabled (${layers.length} files opened)`);
    if (!loaded) return;

    // Resolve open synthetic volumes and root directory.
    const A = layers.find((L) => /rA/.test(L.fileName));
    const B = layers.find((L) => /rB/.test(L.fileName));
    const baseDir = (launcherUI.roots && launcherUI.roots[0]) || "";
    expect(!!(A && B && baseDir), `[1.5 launcher] Volumes opened under ${baseDir}`);

    // ---------------------------------------------------------------------------------------------
    // 1. Register post-edit checkpoints (post-edit matrix + exact step_count + Landmarks_for_MarvinRegister.tag)
    // ---------------------------------------------------------------------------------------------
    setWorkspaceMode("register");
    setRegisterLayout("columns");
    regSetTarget(A);
    regSetMoving(B);
    await settle();
    const regBA = regObjSyncActivePair(B, A);

    // Add 2 landmarks (paired) and perform two distinct translations so Undo stack has 2+ steps.
    lmPushUndo("add L1+L2");
    lmUI.list = [
      { id: 1, name: "L1", on: true, pts: { [A.id]: [2, 3, 4], [B.id]: [4, 2, 4.5] } },
      { id: 2, name: "L2", on: true, pts: { [A.id]: [-3, 5, 1], [B.id]: [-1, 4, 1.5] } },
    ];
    lmUI.seq = 2;
    lmChanged();
    await sleep(120);

    alignSetParam(B, "tx", 3.5);
    recFlushPending();
    await sleep(200);
    // Start a second distinct step (different parameter `ty`) so Undo has a clear step to revert.
    alignSetParam(B, "ty", -2.5);
    recFlushPending();
    // Wait until all async disk writes settle (`inFlight === 0`).
    await H().waitFor(() => regObjUI.inFlight === 0 && regBA.stepCount >= 2, 10000);
    await sleep(150);

    // Read `registration.json`, `latest.xfm`, and `Landmarks_for_MarvinRegister.tag` back from disk!
    const sessDir = regObjFolderPath(regBA);
    const mfRes = await launcherHistoryRead(sessDir, "registration.json");
    const stepsRes = await launcherHistoryRead(sessDir, "steps.jsonl");
    const xfmRes = await launcherHistoryRead(sessDir, "latest.xfm");
    const tagRes = await launcherHistoryRead(sessDir, REG_LM_FILENAME);
    const mfDoc = mfRes && mfRes.ok ? JSON.parse(await mfRes.blob.text()) : null;
    const stepsLines = stepsRes && stepsRes.ok ? (await stepsRes.blob.text()).trim().split("\n").filter(Boolean) : [];
    const xfmTxt = xfmRes && xfmRes.ok ? await xfmRes.blob.text() : "";
    const tagTxt = tagRes && tagRes.ok ? await tagRes.blob.text() : "";
    const parsedXfm = xfmTxt ? parseXfmText(xfmTxt).M : null;
    const postEditMatrixOk =
      parsedXfm && Math.abs(parsedXfm[0][3] - 3.5) < 1e-4 && Math.abs(parsedXfm[1][3] - -2.5) < 1e-4;
    const exactStepCount = mfDoc && mfDoc.step_count === stepsLines.length && stepsLines.length >= 2;
    expect(
      !!(postEditMatrixOk && exactStepCount && /Volumes = 2;/.test(tagTxt)),
      `[1.5 launcher] Post-edit checkpoint saved exact matrix (${parsedXfm ? `${parsedXfm[0][3]},${parsedXfm[1][3]}` : "none"}), exact step_count (${mfDoc && mfDoc.step_count}==${stepsLines.length}), and ${REG_LM_FILENAME}`,
    );

    // ---------------------------------------------------------------------------------------------
    // 2. Top-level `#sessionResumeBar` visible even with dock closed + Continue restores Undo stack!
    // ---------------------------------------------------------------------------------------------
    dpcApplyPreset("minimal", "both");
    await settle();
    const prevSup = recUI.suppressDisk;
    recUI.suppressDisk = true;
    try {
      regObjResetAll();
      lmUI.list = [];
      lmChanged();
      alignReset(B);
      recResetAll();
    } finally {
      recUI.suppressDisk = prevSup;
    }
    await regObjDiscoverSavedSessions();
    await frame();
    const resumeBarShownWithDockClosed = !shown($("#leftBar")) && shown($("#sessionResumeBar"));
    const contBtn = $('#sessionResumeBar [data-resume-act="reg-continue"]');
    if (contBtn) contBtn.click();
    await H().waitFor(() => regObjUI.list.length > 0 && Math.abs(B.T[0][3] - 3.5) < 1e-4, 8000);
    await settle();

    // Immediately press Ctrl+Z AFTER Continue -> MUST undo `ty = -2.5` back to `ty = 0` while keeping `tx = 3.5`!
    const tyBeforeUndo = B.T[1][3];
    sendKey("z", { ctrlKey: true });
    await settle();
    const tyAfterUndo = B.T[1][3];
    const txAfterUndo = B.T[0][3];
    const undoWorkedAfterContinue = Math.abs(tyBeforeUndo - -2.5) < 1e-4 && Math.abs(tyAfterUndo) < 1e-4 && Math.abs(txAfterUndo - 3.5) < 1e-4;
    expect(
      resumeBarShownWithDockClosed && undoWorkedAfterContinue && lmUI.list.length === 2,
      `[1.5 launcher] Top-level Resume bar shown with dock closed (${resumeBarShownWithDockClosed}); Continue + immediate Ctrl+Z reverted ty (${tyBeforeUndo}->${tyAfterUndo}) keeping tx=${txAfterUndo}`,
    );

    // ---------------------------------------------------------------------------------------------
    // 3. Clearing all landmarks DELETES `Landmarks_for_MarvinRegister.tag` on disk (zero resurrection!)
    // ---------------------------------------------------------------------------------------------
    // Open the Landmarks panel and click the real Clear button so we verify the exact user workflow.
    dpcApplyPreset("everything", "both");
    setLeftSection("lm", true);
    renderLandmarkPanel();
    await frame();
    const clearLmBtn = $('#lmPanelBody [data-lm="clear"]');
    if (clearLmBtn) clearLmBtn.click();
    await H().waitFor(() => regObjUI.inFlight === 0 && lmUI.list.length === 0, 8000);
    await sleep(250);
    const tagAfterClear = await launcherHistoryRead(sessDir, REG_LM_FILENAME);
    const tagDeletedOnDisk = !tagAfterClear || !tagAfterClear.ok;
    expect(tagDeletedOnDisk, `[1.5 launcher] Clearing all landmarks deleted stale ${REG_LM_FILENAME} on disk (status=${tagAfterClear && tagAfterClear.status})`);

    // ---------------------------------------------------------------------------------------------
    // 4. Display Tag auto-save (`*_marvin_tags/Tags_for_MarvinDisplay.tag`) + Continue + Undo!
    // ---------------------------------------------------------------------------------------------
    setWorkspaceMode("display");
    selectLayer(A);
    recResetAll();
    state.tagMarkers = [];
    await settle();
    placeMarkerAtCursor();
    await sleep(120);
    // Rename the placed tag via an undoable step.
    recPush("tags", "renamed tag to AC");
    state.tagMarkers[0].name = "AC";
    tagsChanged();
    await H().waitFor(() => dispTagUI.inFlight === 0 && dispTagUI.diskState === "ok", 10000);
    await sleep(200);
    const tagSessDir = dispTagFolderPath();
    const dispTagFileRes = await launcherHistoryRead(tagSessDir, DISP_TAG_FILENAME);
    const dispTagDiskTxt = dispTagFileRes && dispTagFileRes.ok ? await dispTagFileRes.blob.text() : "";

    // Wipe Display tags & Undo stack to simulate reload, rediscover, click Continue on `#sessionResumeBar`, then Ctrl+Z!
    recUI.suppressDisk = true;
    try {
      state.tagMarkers = [];
      dispTagUI.diskState = "uninitialized";
      recResetAll();
      tagsChanged();
    } finally {
      recUI.suppressDisk = false;
    }
    await regObjDiscoverSavedSessions();
    await frame();
    const tagContBtn = $('#sessionResumeBar [data-resume-act="tag-continue"]');
    const tagResumeShown = !!tagContBtn && shown($("#sessionResumeBar"));
    if (tagContBtn) tagContBtn.click();
    await H().waitFor(() => state.tagMarkers.length === 1 && state.tagMarkers[0].name === "AC", 8000);
    await settle();
    // Press Ctrl+Z right after Continue -> reverts rename from `"AC"` back to `"Tag 1"`!
    sendKey("z", { ctrlKey: true });
    await settle();
    const dispUndoAfterContinue = state.tagMarkers.length === 1 && state.tagMarkers[0].name !== "AC";
    // Redo so final on-disk `Tags_for_MarvinDisplay.tag` remains valid for CLI verification!
    sendKey("z", { ctrlKey: true, shiftKey: true });
    await H().waitFor(() => dispTagUI.inFlight === 0, 8000);
    await sleep(200);
    expect(
      /Volumes = 1;/.test(dispTagDiskTxt) && /"AC"/.test(dispTagDiskTxt) && tagResumeShown && dispUndoAfterContinue,
      `[1.5 launcher] Display tags auto-saved (${DISP_TAG_FILENAME}), Resume bar offered Continue (${tagResumeShown}), and Ctrl+Z worked after reload (${dispUndoAfterContinue})`,
    );

    // ---------------------------------------------------------------------------------------------
    // 5. Safe-save sidecar pre-flight (`safeSaveRunCheck` catches existing sidecars BEFORE writing)
    // ---------------------------------------------------------------------------------------------
    {
      const sideDir = `${baseDir}/sidecar_test`;
      const preRes = await launcherSaveFile(sideDir, "v15_bundle.json", new Blob(['{"old":true}\n'], { type: "application/json" }), true);
      expect(!!(preRes && preRes.ok), "[1.5 safesave] Pre-created existing sidecar v15_bundle.json");
      const prevForce = safeSaveUI.forceModal;
      safeSaveUI.forceModal = true;
      // Launch safeSaveFile asynchronously for a NEW primary file paired with the EXISTING sidecar.
      const savePromise = safeSaveFile(new Blob(["primary-bytes"], { type: "text/plain" }), "v15_bundle.txt", {
        title: "Test sidecar pre-flight",
        defaultDir: sideDir,
        extraFiles: [{ name: "v15_bundle.json", blob: new Blob(['{"new":true}\n'], { type: "application/json" }) }],
      });
      // Wait for pre-flight check to complete.
      await H().waitFor(() => safeSaveUI.lastCheck && safeSaveUI.lastCheck.anyExists === true, 6000);
      await frame();
      const ovShown = !$("#safeSaveOverwriteWrap").classList.contains("hidden");
      const btnBlockedBeforeOv = $("#btnSafeSaveGo").disabled === true;
      const badgeMentionsSidecar = /sidecar/i.test(($("#safeSaveStatusBadge") || {}).textContent || "");
      // Check Overwrite -> enables Verify & Save -> complete save and verify both files succeeded!
      $("#safeSaveOverwrite").checked = true;
      $("#safeSaveOverwrite").dispatchEvent(new Event("change", { bubbles: true }));
      await H().waitFor(() => $("#btnSafeSaveGo").disabled === false, 5000);
      $("#btnSafeSaveGo").click();
      const saveOut = await savePromise;
      safeSaveUI.forceModal = prevForce;
      expect(
        ovShown && btnBlockedBeforeOv && badgeMentionsSidecar && saveOut && saveOut.ok && saveOut.extraSaved && saveOut.extraSaved.length === 1,
        `[1.5 safesave] Sidecar pre-flight caught existing .json (ovShown=${ovShown}, blocked=${btnBlockedBeforeOv}, msgOk=${badgeMentionsSidecar}, savedBoth=${!!(saveOut && saveOut.ok)})`,
      );
    }
  };

  // ===============================================================================================
  // #v15shot=<scene> — 100% synthetic screenshots for visual verification in docs/shots_v15/
  // ===============================================================================================
  T.v15shot = async (which = "inspector_dark") => {
    historyWarnClear();
    viewMaskToggle(false);
    setSetting("theme", which === "inspector_light" ? "light" : "dark");

    // Open synthetic rA, rB, rC volumes cleanly.
    await openFiles(
      [
        { file: await td("rA.nii.gz"), role: "volume", mode: "full" },
        { file: await td("rB.nii.gz"), role: "volume", mode: "full" },
        { file: await td("rC.nii.gz"), role: "volume", mode: "full" },
      ],
      { replace: true },
    );
    await settle();
    const A = layers[0];
    const B = layers[1];
    const C = layers[2];

    if (which === "inspector_dark" || which === "inspector_light" || which === "inspector_collapsed") {
      // Display mode with distinct LUTs, partial opacity on B & C, visible Display tag labels, and all pinned Inspector sections.
      A.disp.lutName = "gray";
      B.disp.lutName = "hot";
      B.opacity = 0.55;
      C.disp.lutName = "viridis";
      C.opacity = 0.35;
      setWorkspaceMode("display");
      dpcApplyPreset("everything", "both");
      selectLayer(B);
      setDispLayer(B);
      state.tagMarkers = [
        { name: "AC", color: "#f43f5e", ijk: [Math.floor(NX / 2), Math.floor(NY / 2), Math.floor(NZ / 2)] },
        { name: "PC", color: "#38bdf8", ijk: [Math.floor(NX / 2) + 8, Math.floor(NY / 2) - 6, Math.floor(NZ / 2)] },
      ];
      state.cursor = state.tagMarkers[0].ijk.slice();
      tagsChanged();
      historyWarnClear();
      renderLayersPanel();
      if (which === "inspector_collapsed") {
        setAllLeftSections(false);
      } else {
        setAllLeftSections(false);
        setLeftSection("files", true);
        setLeftSection("vis", true);
      }
      const lb = $("#leftBar");
      if (lb) lb.scrollTop = 0;
      markViewsDirty(true);
      await settle();
      return;
    }

    if (which === "register_moved_3vol") {
      // Register mode: B moved + rotated so its own column visibly shifts (with Moved pill & amber MOVING badge),
      // C showing Set moving, Merged showing All (3) simultaneous opacity overlay + Editing banner, and Files sliders visible.
      A.disp.lutName = "gray";
      B.disp.lutName = "hot";
      B.opacity = 0.7;
      C.disp.lutName = "viridis";
      C.opacity = 0.45;
      setWorkspaceMode("register");
      setRegisterLayout("columns");
      dpcApplyPreset("everything", "both");
      setAllLeftSections(false);
      setLeftSection("files", true);
      setLeftSection("xfm", true);
      regSetTarget(A);
      regSetMoving(B);
      alignSetParam(B, "tx", 10);
      alignSetParam(B, "ty", -6);
      alignSetParam(B, "rz", 15);
      recFlushPending();
      regMixShowAll();
      regBuild(true);
      renderLayersPanel();
      markViewsDirty(true);
      await settle();
      return;
    }
  };
})();
