// v5.0 stage A tests
//   #v50ui        the new page: start screen; every v4.6 command reachable in at most 2 taps;
//                 one tool strip (one active tool, pointer shape per tool); the old shortcuts;
//                 clicks and brush strokes beside the slice bar reach the picture (5/10/20/30 px);
//                 Ctrl + left / right drag pans with every tool, two fingers pan; three volumes
//                 and one label map open as gray, gray, gray and the colour table; the Files drag
//                 (grip, drop line, Esc, segmentation row on top) gives the same order on screen,
//                 in the drawing and in project.json; large view; menus on a view, a file, a tag
//                 point (right-click and long press); Esc chain; Touch layout (44 px targets)
//   #v50settings  Settings: every setting applies and is kept; themes (no colour left over from
//                 another theme, text contrast >= 4.5:1); text sizes; reset; export / import
//   #v50xl        run with SIZE=1024,768: XL text in each theme and both layouts neither clips
//                 nor overlaps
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
  const toastText = () => document.getElementById("toastBanner").textContent;
  async function td(name) {
    const r = await fetch(`/td/${encodeURIComponent(name)}`);
    if (!r.ok) throw new Error(`fetch ${name}: ${r.status}`);
    return new File([await r.blob()], name);
  }
  // shown on screen: in the layout, not display:none / visibility:hidden, not under a hidden ancestor
  function shown(el) {
    if (!el || !el.isConnected) return false;
    if (!el.getClientRects().length) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) return false;
    }
    return true;
  }
  function stubDialogs() {
    window.downloadBlob = (blob, name) => (T.lastDownload = { blob, name });
    window.confirm = () => true;
    window.prompt = () => "";
  }
  async function newSeg(name, o = {}) {
    openNewSegmentationDialog({});
    Object.assign(newSegUI, { name, nameTouched: true, format: "nii.gz", autosave: 10, where: "browser", ...o });
    if (o.where === "folder") await refreshNewSegFolderPath();
    await createSegmentationFromDialog();
    await sleep(300);
  }
  const labelSum = () => {
    if (!labelVolume) return 0;
    let s = 0;
    for (let n = 0; n < labelVolume.length; n++) s = (s + labelVolume[n] * ((n % 9973) + 1)) % 2147483647;
    return s;
  };
  // synthetic pointer events (the app reads clientX / clientY, button, buttons, modifiers)
  let pid = 100;
  function ptr(el, type, x, y, o = {}) {
    const e = new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX: x,
      clientY: y,
      pointerId: o.id ?? 1,
      pointerType: o.type || "mouse",
      button: type === "pointermove" ? -1 : (o.button ?? 0),
      buttons: type === "pointerup" ? 0 : o.buttons ?? (o.button === 2 ? 2 : o.button === 1 ? 4 : 1),
      ctrlKey: !!o.ctrl,
      metaKey: !!o.meta,
      shiftKey: !!o.shift,
      altKey: !!o.alt,
      isPrimary: o.primary ?? true,
      pressure: 0.5,
    });
    el.dispatchEvent(e);
    return e;
  }
  function drag(el, x0, y0, x1, y1, o = {}) {
    const id = o.id ?? ++pid;
    ptr(el, "pointerdown", x0, y0, { ...o, id });
    const n = 4;
    for (let k = 1; k <= n; k++) ptr(el, "pointermove", x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, { ...o, id });
    ptr(el, "pointerup", x1, y1, { ...o, id });
    if (o.button === 2) el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x1, clientY: y1, button: 2, ctrlKey: !!o.ctrl }));
  }
  const key = (k, o = {}) => {
    const e = new KeyboardEvent("keydown", { key: k, code: o.code || "", bubbles: true, cancelable: true, ...o });
    (o.target || document.body).dispatchEvent(e);
    window.dispatchEvent(new KeyboardEvent("keyup", { key: k, bubbles: true }));
    return e;
  };
  const canvasOf = (a) => document.getElementById(["canvasSagittal", "canvasCoronal", "canvasAxial"][a]);
  // screen point -> voxel of view a (the same sums as the view's own pointer code)
  function toVoxel(a, cv, x, y) {
    const m = views[a].metrics || computeViewMetrics(views[a]);
    const rc = cv.getBoundingClientRect();
    const u = Math.floor((x - rc.left - m.offsetX) / m.scaleX),
      r = Math.floor((y - rc.top - m.offsetY) / m.scaleY);
    const [W, H] = sliceSize(a);
    if (u < 0 || u >= W || r < 0 || r >= H) return null;
    const [i, j, k] = sliceUVToVoxel(a, u, r, state.cursor[a]);
    return { i, j, k };
  }
  const centreOf = (el) => {
    const r = el.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  };
  async function makeScanFolder(tag) {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(tag, { recursive: true }).catch(() => {});
    const home = await root.getDirectoryHandle(tag, { create: true });
    const t1w = await home.getDirectoryHandle("T1w_template", { create: true });
    const put = async (name) => {
      const fh = await t1w.getFileHandle(name, { create: true });
      const w = await fh.createWritable();
      await w.write(await td(name));
      await w.close();
      return { fh, file: await fh.getFile() };
    };
    return { home, t1w, ref: await put("ref.nii.gz"), mov: await put("mov.nii.gz") };
  }
  async function readJson(dir, sub, name) {
    const d = await dir.getDirectoryHandle(sub);
    return JSON.parse(await (await (await d.getFileHandle(name)).getFile()).text());
  }
  // the visible handler elements of the page (not inside a dialog, a guide tab or a demo-only part)
  function handlerElements() {
    return $$("[onclick], [onchange], [oninput], [data-act], [data-view-act], [data-grip], #toolStrip button, #labelsBar button").filter(
      (el) => !el.closest(".dp-modal, #instructionsPanel, #examplesPanel, #aboutPanel, #ctxMenu, #startScreen, .hidden-by-test") && !el.closest("[id^=modal]"),
    );
  }
  const nameOf = (el) => (el.id ? `#${el.id}` : "") + ` "${(el.getAttribute("aria-label") || el.title || el.textContent || el.getAttribute("onclick") || "").replace(/\s+/g, " ").trim().slice(0, 40)}"`;

  // ======================================================================================
  // a drop-down must really be on screen: a click on the centre of each item reaches that item
  // (v4.6's `header { overflow-x: auto }` clipped the Help menu inside the top bar, and it looked empty)
  async function helpMenuOnScreen(layout) {
    $("#btnHelp").click();
    await settle();
    // v5.0d (stage D, WP6, step 9, adapted older check): the Mouse layout (style D) adds Help > "What is what"
    // (the help layer of plan 5.6.0 rule 9, class dpc-only: not in the Touch layout), so the menu has 5 items
    // there and 4 in Touch; an item the layout does not draw (display none) is not counted
    const items = $$("#helpMenu button").filter((b) => getComputedStyle(b).display !== "none");
    const wantItems = document.body.classList.contains("dp-mouse") ? 5 : 4;
    const hidden = items.filter((b) => {
      const r = b.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !hit || !b.contains(hit);
    });
    expect(shown($("#helpMenu")) && items.length === wantItems && !hidden.length, `${layout}: the Help button opens its menu on screen, all ${items.length} items can be clicked (${hidden.length} hidden${hidden.length ? ": " + hidden.map(nameOf).join(" | ") : ""})`);
    toggleHelpMenu(false);
    await settle();
  }

  T.v50ui = async () => {
    stubDialogs();
    const toasts = [];
    const realToast = window.showToast;
    window.showToast = (m, ...rest) => (toasts.push(String(m)), realToast(m, ...rest));
    // MARVIN 1.0: MARVIN 1.0 and later come after DisplayPad 5.0 (the numbers restart with the new name)
    expect(/^5\.0 /.test(APP_VERSION) || /^MARVIN v/.test(document.title), `APP_VERSION is 5.0 or a MARVIN version (${APP_VERSION})`);

    // ---------------- start screen ----------------
    await settle();
    const ss = $("#startScreen");
    expect(shown(ss), "the start screen is shown when the page opens");
    const tiles = $$("#startScreen [data-start]").map((b) => b.dataset.start);
    expect(["open", "continue", "register", "examples"].every((t) => tiles.includes(t)), `start tiles: ${tiles.join(", ")}`);
    $('#startScreen [data-start="examples"]').click();
    await settle();
    expect(shown($("#examplesPanel")) && !shown(ss), "the Examples tile opens the examples");
    $("#workspaceTab").click();
    await settle();
    $('#startScreen [data-start="demo"]') && !shown(ss) ? null : $('#startScreen [data-start="demo"]').click();
    await settle();
    expect(!shown(ss) && isDemo, "Look around with the demo phantom: the start screen closes, the demo stays");

    // ---------------- three volumes + one label map: gray, gray, gray + colour table ----------------
    await openFiles(
      [
        { file: await td("ref.nii.gz"), role: "volume", mode: "full" },
        { file: await td("mov.nii.gz"), role: "volume", mode: "full" },
        { file: await td("ref_LIA.nii.gz"), role: "volume", mode: "full" },
        { file: await td("mov_labels.nii.gz"), role: "labels" },
      ],
      { replace: true },
    );
    await settle();
    const vols = layers.filter((L) => L.kind === "volume");
    const labs = layers.filter((L) => L.kind === "labels");
    out(`opened: ${layers.map((L) => `${L.name} ${L.kind} ${L.kind === "volume" ? L.disp.lutName : "lut"} ${Math.round(L.opacity * 100)}%`).join(" | ")}`);
    expect(vols.length === 3 && vols.every((L) => L.disp.lutName === "gray" && L.opacity === 1), "three volumes open as gray at 100 %");
    // MARVIN 1.0 (LP3b, L4 and N2): up to 5.0d a label file without its own table got the built-in FreeSurfer
    // table; now it gets the last colour table the user loaded, or "Automatic colours" (no stored table).
    const labLutName = labs[0] && labs[0].lut ? labs[0].lut.name : "";
    expect(labs.length === 1 && labs[0].lut && labs[0].lut.map && (labLutName === "Automatic colours" || / \(last loaded\)$/.test(labLutName)), `the label map gets a colour table: "${labLutName}" (${labs[0] && labs[0].lut && labs[0].lut.map.size} named colours)`);
    // the colour map shown in the Visualization section is gray too
    for (const L of vols) {
      selectLayer(L);
      await frame();
      const sel = $("#selectLUT") || $$("#sec_vis select").find((s) => [...s.options].some((o) => o.value === "gray"));
      expect(sel && sel.value === "gray", `${L.name}: Visualization shows "${sel && sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : "?"}"`);
    }

    // ---------------- one scan + segmentation: the state for the next checks ----------------
    await openFiles([{ file: await td("ref.nii.gz"), role: "volume", mode: "full" }, { file: await td("mov.nii.gz"), role: "volume", mode: "full" }], { replace: true });
    await newSeg("v50 seg");
    await settle();
    expect(document.body.classList.contains("dp-has-seg") && shown($("#tool_brush")) && shown($("#labelsBar")), "segmentation open: the brush tools and the labels bar are shown");

    // ---------------- every v4.6 command in at most 2 taps ----------------
    const reach = new Map(); // element -> taps
    const collect = (taps) => {
      for (const el of handlerElements()) if (shown(el) && !reach.has(el)) reach.set(el, taps);
    };
    collect(1);
    const openers = [
      ["Help", () => toggleHelpMenu(true), () => toggleHelpMenu(false)],
      // MARVIN 1.1 (adapted older check): the top bar's View menu (#btnViewState, js/36_viewstate.js):
      // a tap on View + a tap on Save picture / Save view / Open view = 2 taps
      ["View menu", () => toggleViewStateMenu(true), () => toggleViewStateMenu(false)],
      ["Register", () => setWorkspaceMode("register"), () => setWorkspaceMode("display")],
      ["Intensity profile", () => switchFourthMode("profile"), () => switchFourthMode("3d")],
      ["Objects", () => toggleObjectsDrawer(), () => toggleObjectsDrawer()],
      ...["files", "vis", "seg"].map((s) => [`section ${s}`, () => setLeftSection(s, !leftBar.open[s]), () => setLeftSection(s, !leftBar.open[s])]),
      ["Segmentation off (viewer)", () => (document.body.classList.remove("dp-has-seg"), document.body.classList.add("dp-noseg-test")), () => (document.body.classList.add("dp-has-seg"), document.body.classList.remove("dp-noseg-test"))],
      // v5.0d (stage D, WP6, step 8, adapted older check): in the Mouse layout the buttons of a view head are
      // its hover bar (plan 5.6.8): shown while the pointer is on the view, or after a tap on the view's name
      // (class dpc-hover, 34_canvasplus.js). A tap on the name + a tap on the button = 2 taps.
      ["view hover bars", () => $$("#viewGrid > .viewport-panel").forEach((p) => p.classList.add("dpc-hover")), () => $$("#viewGrid > .viewport-panel").forEach((p) => p.classList.toggle("dpc-hover", false))],
      // v5.0d (stage D, WP6, step 10, adapted older check): the rail's drawer button (#dpDrawerBtn) is drawn only
      // in a window narrower than 1,000 px with a pinned card (body classes dpc-drawer and dpc-drawer-has, set by
      // dpcRefresh of 34_canvasplus.js); this suite runs at 1600 px, so the opener sets the two classes as a
      // narrow window would, and dpcRefresh puts back the classes of the real width
      ["drawer button (below 1,000 px)", () => ["dpc-drawer", "dpc-drawer-has"].forEach((c) => document.body.classList.toggle(c, true)), () => dpcRefresh()],
    ];
    for (const [name, open, close] of openers) {
      open();
      await settle();
      collect(2);
      close();
      await settle();
    }
    // everything a v4.6 static handler did: the names below must each be reachable
    const V46 = [
      // v5.0c: the top-bar Undo / Redo are the page-wide ones (label edits and the step record)
      "openFilesDialog", "recGlobalUndo", "recGlobalRedo", "History.openModal", "toggleRadialMenu", "toggleShowLabels", "toggleRulers", "toggleDualBrush",
      "stepSlice", "switchFourthMode", "extractActiveLabelIsosurface", "toggleAutoRotate3D", "toggleObjectsDrawer", "cloneActiveSliceMask",
      "setProfileAxis", "changeLUT", "toggleLutInvert", "openPaletteModal", "autoWindow", "toggleOverTransparent", "toggleUnderTransparent",
      "openLabelManager", "dilateActive3D", "erodeActive3D", "toggleConnectivity", "toggleHoldErase", "togglePressure", "openFileIoMenu",
      "switchMainTab", "setFilterMode", "toggleCrop", "toggleThresholdLock",
    ];
    const handlerText = (el) => ["onclick", "onchange", "oninput"].map((a) => el.getAttribute(a) || "").join(" ");
    const missing = [];
    for (const fn of V46) {
      const els = $$(`[onclick*="${fn}("], [onchange*="${fn}("], [oninput*="${fn}("]`);
      if (!els.length) {
        out(`  (no static element calls ${fn}: checked by its replacement below)`);
        continue;
      }
      if (fn === "switchMainTab") {
        // the guide tabs show only while the guide is open; Help > Instructions / Examples / About open the same pages
        const help = $$('#helpMenu [onclick^="openHelp("]');
        const t = Math.min(...help.map((el) => reach.get(el) || 9));
        out(`  switchMainTab (guide tabs) = Help ▸ ${help.map((el) => el.textContent.trim()).join(" / ")}: ${t} taps`);
        if (t > 2) missing.push(`${fn} (Help menu items)`);
        continue;
      }
      const taps = Math.min(...els.map((el) => reach.get(el) || 9));
      // v5.0d (stage D, WP6, adapted older check): in the Mouse layout (style D) two 5.0c buttons are hidden
      // duplicates (`dp-dup`, plan 5.6.8): the radial menu opens with Space at the pointer, the rulers from each
      // view's menu (right-click; step 8 adds its "⋯") and with M. Their other way is checked here instead.
      const mouseD = document.body.classList.contains("dp-mouse");
      if (taps > 2 && mouseD && fn === "toggleRadialMenu" && ACTIONS_BY_ID.get("menu.main").keys.includes("Space")) {
        out("  toggleRadialMenu (Mouse layout) = the Space key (menu.main), plan 5.6.8");
        continue;
      }
      if (taps > 2 && mouseD && fn === "toggleRulers" && viewMenuItems(0).some((it) => it && /rulers/.test(it.label || ""))) {
        out("  toggleRulers (Mouse layout) = each view's menu (2 clicks) and M, plan 5.6.8");
        continue;
      }
      // MARVIN 1.3: in Mouse layout #btnOverTrans / #btnUnderTrans are hidden
      // duplicates (`dp-dup`) of the richer #selOverMode / #selUnderMode dropdowns right below them.
      if (taps > 2 && mouseD && fn === "toggleOverTransparent" && (reach.get($("#selOverMode")) || 9) <= 2) {
        out("  toggleOverTransparent (Mouse layout) = #selOverMode (Transparent/Clamped/Custom, 2 taps)");
        continue;
      }
      if (taps > 2 && mouseD && fn === "toggleUnderTransparent" && (reach.get($("#selUnderMode")) || 9) <= 2) {
        out("  toggleUnderTransparent (Mouse layout) = #selUnderMode (Transparent/Clamped/Custom, 2 taps)");
        continue;
      }
      if (taps > 2) missing.push(`${fn} (${els.map(nameOf).join(", ")})`);
    }
    expect(!missing.length, `v4.6 commands by name: all within 2 taps${missing.length ? `; not: ${missing.join("; ")}` : ""}`);
    // v5.0d (adapted older check): `.dp-dup` controls are the hidden twins of a control that stays (plan 5.6 rule 2);
    // their functions are checked by name above
    const far = handlerElements().filter((el) => !reach.has(el) && !el.closest(".dp-seg-only, .dp-noseg-only, .dp-touch-only, .workspace-tabs, .dp-dup") && el.closest("#leftBar, #viewGrid, #toolStrip, #labelsBar, header, #statusLine"));
    out(`page commands: ${reach.size} reachable (${[...reach.values()].filter((t) => t === 1).length} in 1 tap, ${[...reach.values()].filter((t) => t === 2).length} in 2)`);
    out(`not reached in 2 taps: ${far.map(nameOf).join(" | ") || "none"}`);
    expect(far.length === 0, `every command of the page is within 2 taps (${far.length} not)`);
    // the replacements of the v4.6 handlers that no longer exist
    expect(shown($("#tool_cross")) && shown($("#tool_pan")), "Navigate / paint switch (v4.6) = the Crosshair and Pan & zoom tools of the strip (1 tap)");
    expect(shown($("#wsRegister")), "Transform (v4.6) = Register in the top bar (1 tap); Move / Rotate there (2 taps)");
    expect(shown($("#sec_files")), "Layers (v4.6) = the Files section, always in the left bar");
    await helpMenuOnScreen("Mouse");

    // ---------------- one tool strip ----------------
    const tools = ["cross", "pan", "ruler", "tag", "brush", "erase", "poly", "fill2d", "fill3d"];
    for (const t of tools) {
      $(`#tool_${t}`).click();
      await frame();
      const on = $$("#toolStrip .tool-btn.dp-on").map((b) => b.id);
      const cur = getComputedStyle(canvasOf(2)).cursor;
      expect(on.length === 1 && on[0] === `tool_${t}` && currentTool() === t && document.body.dataset.tool === t && (t === "cross" ? cur === "crosshair" : t === "pan" ? /grab/.test(cur) : /url\(/.test(cur)), `${TOOL_NAMES[t]}: the one active tool; pointer = ${t === "cross" || t === "pan" ? "the system" : "its"} icon (${cur.slice(0, 22)}…); hint "${$("#hintLine").textContent.slice(0, 60)}"`);
    }
    setWorkspaceMode("register");
    await settle();
    for (const t of ["move", "rotate"]) {
      $(`#tool_${t}`).click();
      await frame();
      expect(currentTool() === t && $(`#tool_${t}`).classList.contains("dp-on") && alignUI.mode === t, `Register: ${TOOL_NAMES[t]} is a tool of the strip`);
    }
    expect(!shown($("#tool_brush")) && shown($("#tool_cross")), "Register: no painting tools; Crosshair, Pan & zoom, Measure stay");
    setWorkspaceMode("display");
    await settle();
    expect(ui50.ws === "display" && !alignUI.open && currentTool() !== "move", `back to Display: the tool before Register comes back (${currentTool()})`);

    // ---------------- the old shortcuts ----------------
    pickTool("brush");
    const sc = [];
    const check = async (what, k, o, test) => {
      const before = test.before ? test.before() : null;
      key(k, o);
      await settle();
      const ok = test.after(before);
      sc.push(`${what}:${ok ? "ok" : "FAIL"}`);
      expect(ok, `shortcut ${what}`);
      if (test.undo) {
        test.undo();
        await settle();
      }
    };
    setActiveAxis(2);
    await check("↑ next slice", "ArrowUp", {}, { before: () => state.cursor[2], after: (b) => state.cursor[2] === b + 1 });
    await check("↓ previous slice", "ArrowDown", {}, { before: () => state.cursor[2], after: (b) => state.cursor[2] === b - 1 });
    await check("+ next slice", "+", {}, { before: () => state.cursor[2], after: (b) => state.cursor[2] === b + 1 });
    await check("- previous slice", "-", {}, { before: () => state.cursor[2], after: (b) => state.cursor[2] === b - 1 });
    views[2].zoom = 2;
    await check("0 fit", "0", {}, { after: () => views[2].zoom === 1 });
    await check("X brush ↔ eraser", "x", {}, { after: () => currentTool() === "erase", undo: () => pickTool("brush") });
    await check("N crosshair ↔ last tool", "n", {}, { after: () => currentTool() === "cross" });
    await check("N back to the brush", "n", {}, { after: () => currentTool() === "brush" });
    await check("B show / hide the segmentation", "b", {}, { before: () => state.showLabels, after: (b) => state.showLabels === !b, undo: () => toggleShowLabels() });
    await check("M rulers", "m", {}, { before: () => state.showRulers, after: (b) => state.showRulers === !b, undo: () => toggleRulers() });
    await check("F10 rulers", "F10", {}, { before: () => state.showRulers, after: (b) => state.showRulers === !b, undo: () => toggleRulers() });
    await check("] next label", "]", {}, { before: () => state.paintLabelID, after: (b) => state.paintLabelID !== b });
    await check("[ previous label", "[", {}, { before: () => state.paintLabelID, after: (b) => state.paintLabelID !== b });
    selectLayer(layers.find((L) => L.name === "mov.nii.gz"));
    await check("V hide the selected file", "v", {}, { before: () => selectedLayer.visible, after: (b) => selectedLayer.visible === !b, undo: () => key("v") });
    await check("C checkerboard", "c", {}, { before: () => !!selectedLayer.checker, after: (b) => !!selectedLayer.checker === !b, undo: () => key("c") });
    await check("Z values below Mmin", "z", {}, { before: () => state.underTransparent, after: (b) => state.underTransparent === !b, undo: () => key("z") });
    await check("A turn the 3D view", "a", {}, { before: () => autoRotate3D, after: (b) => autoRotate3D === !b, undo: () => toggleAutoRotate3D() });
    await check("Ctrl+B brush sphere ↔ 1 voxel", "b", { ctrlKey: true }, { before: () => state.useSecondaryBrush, after: (b) => state.useSecondaryBrush === !b, undo: () => toggleDualBrush() });
    await check("I header", "i", {}, { after: () => isModalOpen("headerModal"), undo: () => closeModal("headerModal") });
    await check("Esc closes it", "Escape", {}, { before: () => (openModal("headerModal"), 0), after: () => !isModalOpen("headerModal") });
    await check("L Files section", "l", {}, { before: () => leftBar.open.files, after: (b) => leftBar.open.files !== b || shown($("#sec_files")), undo: () => setLeftSection("files", true) });
    await check("Space main menu", " ", { code: "Space" }, { after: () => shown($("#radialMenu")) || shown($("#radialMenuOverlay")) || /menu/i.test(document.body.className), undo: () => key("Escape") });
    await check("? shortcut sheet", "?", {}, { after: () => isModalOpen("shortcutModal") && /Ctrl \+ drag|Ctrl\+O|Ctrl \+/.test($("#shortcutBody").textContent), undo: () => closeModal("shortcutModal") });
    await check("T Register", "t", {}, { after: () => ui50.ws === "register" });
    await check("T back to Display", "t", {}, { after: () => ui50.ws === "display" });
    pickTool("brush");
    const s0 = labelSum();
    const [cx, cy] = centreOf(canvasOf(2));
    drag(canvasOf(2), cx - 10, cy, cx + 10, cy);
    await settle();
    expect(labelSum() !== s0, "brush stroke on the axial view paints");
    await check("Ctrl+Z undo", "z", { ctrlKey: true }, { after: () => labelSum() === s0 });
    await check("Ctrl+Y redo", "y", { ctrlKey: true }, { after: () => labelSum() !== s0 });
    await check("Ctrl+Shift+Z redo", "z", { ctrlKey: true, shiftKey: true }, { before: () => (performUndo(), 0), after: () => labelSum() !== s0 });
    out(`shortcuts: ${sc.join(" ")}`);

    // ---------------- beside the slice bar: the click reaches the picture ----------------
    for (const a of [0, 1, 2]) {
      const cv = canvasOf(a);
      const bar = cv.closest(".viewport-panel").querySelector(".dp-slicebar");
      const rc = cv.getBoundingClientRect(),
        rb = bar.getBoundingClientRect();
      expect(rb.left >= rc.right - 0.5 && rb.width >= 18, `${VIEW_IDS[a].name}: the slice bar sits beside the picture (bar ${rb.left.toFixed(0)}-${rb.right.toFixed(0)} px, picture ends ${rc.right.toFixed(0)} px)`);
    }
    // zoom in so that the slice fills the picture up to its right edge
    for (const a of [0, 1, 2]) {
      views[a].zoom = 4;
      views[a].panX = 0;
      views[a].panY = 0;
    }
    markViewsDirty();
    await settle();
    for (const d of [5, 10, 20, 30]) {
      for (const a of [0, 2]) {
        const cv = canvasOf(a);
        const bar = cv.closest(".viewport-panel").querySelector(".dp-slicebar");
        const rb = bar.getBoundingClientRect();
        const x = rb.left - d,
          y = rb.top + rb.height * 0.42;
        const hit = document.elementFromPoint(x, y);
        pickTool("cross");
        const before = state.cursor.slice();
        ptr(cv, "pointerdown", x, y, { id: ++pid });
        ptr(cv, "pointerup", x, y, { id: pid });
        await frame();
        const pt = toVoxel(a, cv, x, y);
        const movedTo = pt && state.cursor[0] === pt.i && state.cursor[1] === pt.j && state.cursor[2] === pt.k;
        pickTool("brush");
        const s1 = labelSum();
        drag(cv, x, y - 6, x, y + 6);
        await frame();
        expect(hit === cv && movedTo && labelSum() !== s1, `${VIEW_IDS[a].name}, ${d} px left of the slice bar: the point is the picture's, the click moves the crosshair there (${before.join(",")} → ${state.cursor.join(",")}), the brush paints`);
        performUndo();
      }
    }
    resetViewZoom();
    await settle();

    // ---------------- pan: Ctrl + left / right drag with every tool, two fingers ----------------
    const cv2 = canvasOf(2);
    const [px, py] = centreOf(cv2);
    const panCheck = async (tool, button) => {
      const v = views[2];
      const b0 = [v.panX, v.panY],
        c0 = state.cursor.join(),
        s1 = labelSum(),
        n0 = state.callipers.length,
        t0 = state.tagMarkers.length;
      drag(cv2, px, py, px + 30, py + 12, { ctrl: true, button });
      await frame();
      const d = [v.panX - b0[0], v.panY - b0[1]].map((q) => q / (cv2.width / cv2.clientWidth || 1));
      const ok = Math.abs(v.panX - b0[0]) > 5 && state.cursor.join() === c0 && labelSum() === s1 && state.callipers.length === n0 && state.tagMarkers.length === t0 && !shown($("#ctxMenu"));
      closeCtxMenu();
      return { ok, d };
    };
    const panRes = [];
    for (const t of [...tools, "move", "rotate"]) {
      pickTool(t);
      await frame();
      for (const button of [0, 2]) {
        const { ok, d } = await panCheck(t, button);
        panRes.push(`${t}/${button ? "R" : "L"}:${ok ? "ok" : "FAIL"}`);
        expect(ok, `${TOOL_NAMES[t]}: Ctrl + ${button ? "right" : "left"} drag pans (${d.map((q) => q.toFixed(0)).join(", ")} px), nothing else happens`);
      }
    }
    setWorkspaceMode("display");
    pickTool("brush");
    await frame();
    {
      const v = views[2];
      const b0 = v.panX,
        s1 = labelSum();
      ptr(cv2, "pointerdown", px, py, { id: 21, type: "touch", primary: true });
      ptr(cv2, "pointerdown", px + 60, py, { id: 22, type: "touch", primary: false });
      for (let k = 1; k <= 4; k++) {
        ptr(cv2, "pointermove", px + 6 * k, py, { id: 21, type: "touch" });
        ptr(cv2, "pointermove", px + 60 + 6 * k, py, { id: 22, type: "touch" });
      }
      ptr(cv2, "pointerup", px + 24, py, { id: 21, type: "touch" });
      ptr(cv2, "pointerup", px + 84, py, { id: 22, type: "touch" });
      await frame();
      expect(v.panX - b0 > 5 && labelSum() === s1, `two-finger drag pans (${(v.panX - b0).toFixed(0)} canvas px) and paints nothing, also with the Brush`);
    }
    resetViewZoom();

    // ---------------- large view ----------------
    $("#panelCoronal [data-view-act=max]").click();
    await settle();
    expect($("#viewGrid").classList.contains("dp-maxed") && shown($("#panelCoronal")) && !shown($("#panelAxial")), "maximise button: the coronal view alone");
    key("Escape");
    await settle();
    expect(!$("#viewGrid").classList.contains("dp-maxed") && shown($("#panelAxial")), "Esc: back to four views");
    $("#panelAxial .dp-view-head").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await settle();
    expect(ui50.maxPanel === "panelAxial" && shown($("#panelAxial")) && !shown($("#panelSagittal")), "double-click on the title bar enlarges the view");
    $("#panelAxial .dp-view-head").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await settle();
    expect(!ui50.maxPanel, "double-click again: four views");

    // ---------------- intensity profile: the values in the file's units ----------------
    state.hoverVoxel = null;
    switchFourthMode("profile");
    await settle();
    const pc = $("#canvasProfilePlot");
    const PD = profileData();
    const inP = PD ? PD.vals.filter((v) => v !== null) : [];
    const [rlo, rhi] = PD ? PD.L.realRange : [0, 0];
    expect(PD && PD.L === dispLayer && profileUI.geom && inP.length > 10, `profile: the file shown in Visualization (${PD && PD.L.name}), ${inP.length} values on the line, scale drawn`);
    if (PD && inP.length) {
      const pmin = Math.min(...inP),
        pmax = Math.max(...inP);
      expect(pmin >= rlo - 1e-6 && pmax <= rhi + 1e-6 && pmax - pmin > (rhi - rlo) * 0.05, `profile values are in the file's units (${formatReal(pmin)} … ${formatReal(pmax)}; file ${formatReal(rlo)} … ${formatReal(rhi)})`);
      renderLayerValues();
      // (adapted in 5.0d, WP1c: a row of the value list starts with the file's number by place,
      // "#2 mov.nii.gz"; 5.0c showed the name alone. Either form is accepted, so the check still
      // finds the row of this file on 5.0c)
      const rowP = $$("#layerValues .flex").find((r) => {
        const t = r.firstElementChild ? r.firstElementChild.textContent.replace(/\s+/g, " ").trim() : "";
        return t === PD.L.name || t === `#${layers.indexOf(PD.L) + 1} ${PD.L.name}`;
      });
      const cs = state.cursor[PD.axis];
      const pText = layerRealText(PD.L, PD.disp[cs]);
      expect(rowP && rowP.lastElementChild.textContent === pText, `profile at the crosshair = the value in Files (${pText})`);
      // pixels of the curve, the pointer value, a click moves the crosshair along the line
      const g = profileUI.geom;
      const pr = pc.getBoundingClientRect();
      const ctxP = pc.getContext("2d").getImageData(0, 0, pc.width, pc.height).data;
      const lc = themeRGB("canvas-line").match(/\d+/g).map(Number);
      let nLine = 0;
      for (let n = 0; n < ctxP.length; n += 4) if (Math.abs(ctxP[n] - lc[0]) < 30 && Math.abs(ctxP[n + 1] - lc[1]) < 30 && Math.abs(ctxP[n + 2] - lc[2]) < 30) nLine++;
      expect(nLine > 200, `profile curve drawn (${nLine} pixels)`);
      const sT = Math.round((g.DIM - 1) * 0.25);
      const xT = pr.left + g.left + (sT / (g.DIM - 1)) * (g.right - g.left);
      ptr(pc, "pointermove", xT, pr.top + pr.height / 2);
      await frame();
      expect(profileUI.hover === sT, `pointer over the profile: its value is shown (sample ${profileUI.hover})`);
      pc.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: xT, clientY: pr.top + pr.height / 2 }));
      await frame();
      expect(state.cursor[PD.axis] === sT, `click on the profile moves the crosshair along the line (${cs} → ${state.cursor[PD.axis]})`);
      ptr(pc, "pointerleave", 0, 0);
    }
    switchFourthMode("3d");
    await settle();

    // ---------------- menus: right-click and long press ----------------
    pickTool("cross");
    const [mx, my] = centreOf(cv2);
    ptr(cv2, "pointerdown", mx, my, { button: 2, id: ++pid });
    ptr(cv2, "pointerup", mx, my, { button: 2, id: pid });
    cv2.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: mx, clientY: my, button: 2 }));
    await frame();
    expect(shown($("#ctxMenu")) && /Axial view/.test($("#ctxMenu").textContent) && /Make this view large/.test($("#ctxMenu").textContent), `right-click with the Crosshair: the view's menu (${$("#ctxMenu").textContent.slice(0, 80)})`);
    key("Escape");
    await frame();
    expect(!shown($("#ctxMenu")), "Esc closes the menu");
    // Register, Move file: the right button opens the view's menu and leaves the file where it is,
    // the left button still moves it (v4.6: the right button moved the file and opened nothing)
    setWorkspaceMode("register");
    await settle();
    $("#tool_move").click();
    await settle();
    const AL = alignUI.layer;
    if (alignDragEnabled() && AL) {
      const p0 = JSON.stringify(AL.xfm.p);
      drag(cv2, mx, my, mx + 30, my, { button: 2 });
      await frame();
      expect(shown($("#ctxMenu")) && /Axial view/.test($("#ctxMenu").textContent) && JSON.stringify(AL.xfm.p) === p0, `Register, Move file: right-click opens the view's menu, the file stays (${$("#ctxMenu").textContent.slice(0, 50)})`);
      closeCtxMenu();
      drag(cv2, mx, my, mx + 30, my);
      await frame();
      expect(JSON.stringify(AL.xfm.p) !== p0 && !shown($("#ctxMenu")), "Register, Move file: the left button still moves the file, no menu");
      alignUndo(AL);
      expect(JSON.stringify(AL.xfm.p) === p0, "undo puts the file back");
    } else expect(false, "Register: Move file is ready to drag a file");
    setWorkspaceMode("display");
    await settle();
    pickTool("brush");
    const sR = labelSum();
    drag(cv2, mx, my, mx + 8, my, { button: 2 });
    await frame();
    expect(!shown($("#ctxMenu")), "right button with the Brush: no menu (it erases)");
    labelSum() !== sR && performUndo();
    pickTool("cross");
    ptr(cv2, "pointerdown", mx, my, { type: "touch", id: 31 });
    await sleep(800);
    expect(shown($("#ctxMenu")) && /Axial view/.test($("#ctxMenu").textContent), "long press with a finger: the view's menu");
    ptr(cv2, "pointerup", mx, my, { type: "touch", id: 31 });
    closeCtxMenu();
    const row = $$("#layersPanelBody .dp-layer-row[data-layer]").find((r) => r.dataset.layer !== "seg");
    const [rx, ry] = centreOf(row.querySelector(".dp-layer-name") || row);
    row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: rx, clientY: ry }));
    await frame();
    expect(shown($("#ctxMenu")) && /Header…/.test($("#ctxMenu").textContent) && /Transform…/.test($("#ctxMenu").textContent), `right-click on a file: its menu (${$("#ctxMenu").textContent.slice(0, 70)})`);
    closeCtxMenu();
    ptr(row, "pointerdown", rx, ry, { type: "pen", id: 32 });
    await sleep(800);
    expect(shown($("#ctxMenu")) && /Header…/.test($("#ctxMenu").textContent), "long press with the pencil on a file: its menu");
    ptr(row, "pointerup", rx, ry, { type: "pen", id: 32 });
    closeCtxMenu();
    state.tagMarkers.push({ name: "T1", ijk: state.cursor.slice(), color: "#f43f5e" });
    renderObjectDrawerList();
    toggleObjectsDrawer();
    await settle();
    const tagRow = $("#tagMarkerList > *");
    if (tagRow) {
      const [tx, ty] = centreOf(tagRow);
      tagRow.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: tx, clientY: ty }));
      await frame();
      expect(shown($("#ctxMenu")) && /Go to this tag point/.test($("#ctxMenu").textContent), "right-click on a tag point: its menu");
      closeCtxMenu();
    } else expect(false, "a tag point row in the Objects list");
    toggleObjectsDrawer();
    state.tagMarkers.pop();
    renderObjectDrawerList();

    // ---------------- Files drag: screen order = drawing order = project.json ----------------
    History.setFolderPermissionForTest && History.setFolderPermissionForTest(true);
    const S = await makeScanFolder("v50drag");
    await History.askLocation(S.t1w);
    await openFiles(
      [
        { file: S.ref.file, role: "volume", mode: "full", handle: S.ref.fh, dir: S.t1w },
        { file: S.mov.file, role: "volume", mode: "full", handle: S.mov.fh, dir: S.t1w },
      ],
      { replace: true },
    );
    await newSeg("drag seg", { where: "folder", folder: S.t1w });
    await settle();
    const sub = History.slug("drag seg");
    const listOrder = () => $$("#layersPanelBody .dp-layer-row[data-layer]").map((r) => (r.dataset.layer === "seg" ? "seg" : findLayer(Number(r.dataset.layer)).name));
    out(`Files list before: ${listOrder().join(" > ")}; layers bottom→top: ${layers.map((L) => L.name).join(", ")}`);
    expect(listOrder()[0] === "seg", "the segmentation row is on top");
    // drawing order: with both at 100 % the top file covers the other; compare with each alone
    const grabAx = () => {
      const c = canvasOf(2);
      return c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    };
    const showOnly = async (name) => {
      state.showLabels = false;
      for (const L of layers) L.visible = !name || L.name === name;
      markViewsDirty();
      await settle();
      const g = grabAx();
      for (const L of layers) L.visible = true;
      state.showLabels = true;
      markViewsDirty();
      return g;
    };
    const same = (a, b) => {
      let n = 0,
        m = 0;
      for (let i = 0; i < a.length; i += 4) {
        if (a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2]) n++;
        m++;
      }
      return n / m;
    };
    const topDrawn = async () => {
      state.showLabels = false;
      markViewsDirty();
      await settle();
      const both = grabAx();
      const r = await showOnly("ref.nii.gz"),
        m = await showOnly("mov.nii.gz");
      return { ref: same(both, r), mov: same(both, m) };
    };
    const d0 = await topDrawn();
    out(`picture = ref alone ${(d0.ref * 100).toFixed(1)} %, = mov alone ${(d0.mov * 100).toFixed(1)} %`);
    expect(d0.mov > d0.ref, "before: mov (top of the list) is drawn on top");
    // drag ref (bottom row) above mov with the grip
    const rowOf = (name) => $$("#layersPanelBody .dp-layer-row[data-layer]").find((r) => r.dataset.layer !== "seg" && findLayer(Number(r.dataset.layer)).name === name);
    let gr = rowOf("ref.nii.gz").querySelector("[data-grip]");
    let [gx, gy] = centreOf(gr);
    const movTop = rowOf("mov.nii.gz").getBoundingClientRect().top + 3;
    ptr(gr, "pointerdown", gx, gy, { id: 41 });
    ptr(gr, "pointermove", gx, gy - 10, { id: 41 });
    ptr(gr, "pointermove", gx, movTop, { id: 41 });
    await frame();
    const line = $("#filesDropLine");
    expect(shown(line) && document.body.classList.contains("dp-files-dragging"), "while dragging: the drop line is shown");
    key("Escape");
    await settle();
    expect(!filesDrag && listOrder().slice(1).join() === "mov.nii.gz,ref.nii.gz" && !shown(line), "Esc cancels the drag: nothing moves");
    gr = rowOf("ref.nii.gz").querySelector("[data-grip]");
    [gx, gy] = centreOf(gr);
    ptr(gr, "pointerdown", gx, gy, { id: 42 });
    ptr(gr, "pointermove", gx, gy - 10, { id: 42 });
    ptr(gr, "pointermove", gx, rowOf("mov.nii.gz").getBoundingClientRect().top + 3, { id: 42 });
    ptr(gr, "pointerup", gx, rowOf("mov.nii.gz").getBoundingClientRect().top + 3, { id: 42 });
    await sleep(900);
    await settle();
    const after = listOrder();
    const d1 = await topDrawn();
    const pj = await readJson(S.t1w, sub, "project.json");
    const pjOrder = (pj.layers || []).map((r) => r.name);
    out(`after: list ${after.join(" > ")}; layers bottom→top ${layers.map((L) => L.name).join(", ")}; project.json bottom→top ${pjOrder.join(", ")}; picture = ref ${(d1.ref * 100).toFixed(1)} %, = mov ${(d1.mov * 100).toFixed(1)} %`);
    expect(after[0] === "seg" && after.slice(1).join() === "ref.nii.gz,mov.nii.gz", "after the drag: ref is first below the segmentation row");
    expect(layers.map((L) => L.name).join() === "mov.nii.gz,ref.nii.gz" && d1.ref > d1.mov, "the drawing order follows: ref is drawn on top");
    expect(pjOrder.join() === "mov.nii.gz,ref.nii.gz", "project.json has the same order");
    const seg = $('#layersPanelBody .dp-layer-row[data-layer="seg"]');
    expect(!seg || !seg.querySelector("[data-grip]"), "the segmentation row has no grip (it stays on top)");
    // ▲ ▼ go through the same path
    moveLayer(layers.find((L) => L.name === "ref.nii.gz"), -1);
    await sleep(900);
    const pj2 = await readJson(S.t1w, sub, "project.json");
    expect((pj2.layers || []).map((r) => r.name).join() === layers.map((L) => L.name).join() && layers[1].name === "mov.nii.gz", "▼ also updates project.json");

    // ---------------- Esc chain ----------------
    pickTool("poly");
    toggleViewMax("panelAxial");
    openShortcutSheet();
    await frame();
    key("Escape");
    await frame();
    expect(!isModalOpen("shortcutModal") && ui50.maxPanel === "panelAxial", "Esc 1: the dialog closes first");
    key("Escape");
    await frame();
    expect(!ui50.maxPanel, "Esc 2: back to four views");

    // ---------------- Touch layout ----------------
    setSetting("layout", "touch");
    await settle();
    const small = $$("#toolStrip button, header button, .dp-view-head button, #labelsBar button")
      .filter(shown)
      .filter((b) => {
        const r = b.getBoundingClientRect();
        return Math.min(r.width, r.height) < 43.5;
      });
    out(`touch targets below 44 px: ${small.map((b) => `${nameOf(b)} ${b.getBoundingClientRect().width.toFixed(0)}×${b.getBoundingClientRect().height.toFixed(0)}`).join(" | ") || "none"}`);
    expect(!small.length, `Touch: every button of the top bar, the tool strip, the view heads and the labels bar is at least 44 × 44 px (${small.length} smaller)`);
    const strip = $("#toolStrip").getBoundingClientRect(),
      grid = $("#viewGrid").getBoundingClientRect();
    expect(strip.top >= grid.bottom - 1, "Touch: the tool strip is at the bottom");
    const toolSizes = $$("#toolStrip .tool-btn").filter(shown).map((b) => b.getBoundingClientRect().height);
    expect(toolSizes.every((h) => h >= 44), `Touch: tools are at least 44 px (${Math.min(...toolSizes).toFixed(0)} px)`);
    expect(!shown($("#leftBar")) || $("#leftBar").getBoundingClientRect().right <= 1, "Touch: the left bar is hidden (slides in)");
    $("#btnPanels").click();
    await settle();
    expect(shown($("#leftBar")) && $("#leftBar").getBoundingClientRect().left >= -1 && shown($("#leftScrim")), "Panels: the left bar slides over the views");
    const smallLeft = $$("#leftBar button, #leftBar select").filter(shown).filter((b) => {
      const r = b.getBoundingClientRect();
      return r.width > 0 && Math.min(r.width, r.height) < 43.5;
    });
    out(`left bar targets below 44 px: ${smallLeft.slice(0, 12).map((b) => `${nameOf(b)} ${b.getBoundingClientRect().width.toFixed(0)}×${b.getBoundingClientRect().height.toFixed(0)}`).join(" | ") || "none"}`);
    expect(!smallLeft.length, `Touch: every button of the left bar is at least 44 × 44 px (${smallLeft.length} smaller)`);
    ptr($("#leftScrim"), "pointerdown", grid.right - 20, grid.top + 50, { type: "touch", id: 51 });
    await settle();
    expect(!ui50.leftOverlay, "a tap beside it closes it");
    await helpMenuOnScreen("Touch");
    setSetting("layout", "mouse");
    await settle();
    // v5.0d (stage D, WP6, adapted older check): the tool strip is the rail of style D, a column at the left under
    // the floating top bar (5.0c: a row between the top bar and the views)
    const railR = $("#toolStrip").getBoundingClientRect();
    expect(document.body.classList.contains("dp-mouse") && railR.top >= $("#topBar").getBoundingClientRect().bottom - 1 && railR.left < 40 && railR.height > railR.width, "Mouse: the tool strip is under the top bar");
    window.showToast = realToast;
  };

  // ======================================================================================
  // colour helpers for the theme checks
  const parseRGB = (s) => {
    const m = String(s).match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const lin = (c) => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const Y = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  const ratio = (a, b) => (Math.max(Y(a), Y(b)) + 0.05) / (Math.min(Y(a), Y(b)) + 0.05);
  const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  // the colour behind an element: its own and its ancestors' backgrounds, composited
  function backdrop(el) {
    const stack = [];
    for (let e = el; e; e = e.parentElement) {
      const c = parseRGB(getComputedStyle(e).backgroundColor);
      if (c && c.a > 0) stack.push(c);
      if (c && c.a >= 1) break;
    }
    let col = parseRGB(getComputedStyle(document.body).backgroundColor) || { r: 0, g: 0, b: 0, a: 1 };
    if (col.a < 1) col = { r: 0, g: 0, b: 0, a: 1 };
    for (let n = stack.length - 1; n >= 0; n--) col = over(stack[n], col);
    return col;
  }
  // leaf elements with their own visible text
  function textElements(root = document.body) {
    const outEls = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
    const seen = new Set();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || seen.has(el)) continue;
      seen.add(el);
      if (el.closest("script, style, option, optgroup, canvas, svg, .sr-only, [aria-hidden=true]")) continue;
      if (!shown(el)) continue;
      outEls.push(el);
    }
    return outEls;
  }
  // colours a theme defines (its variables), as "r g b"
  function themeTriples() {
    const cs = getComputedStyle(document.documentElement);
    const set = new Set();
    for (const sheet of document.styleSheets) {
      let rules;
      try {
        rules = sheet.cssRules;
      } catch (e) {
        continue;
      }
      for (const r of rules) if (r.style) for (const p of r.style) if (p.startsWith("--")) {
        const v = cs.getPropertyValue(p).trim();
        if (/^\d+ \d+ \d+$/.test(v)) set.add(v);
      }
    }
    return set;
  }
  // every colour on screen that is not one of the theme's: [element, property, value]
  function leftovers(scope) {
    const allowed = themeTriples();
    const bad = [];
    for (const el of $$(scope)) {
      if (!shown(el) || el.matches('input[type="range"]') || el.closest("canvas, svg, .dp-theme-sw, [data-free-color], .dp-swatch, .dp-label-chip, #labelsBar [style], #layersPanelBody [style*=background]") || el.style.background || el.style.backgroundColor) continue;
      const cs = getComputedStyle(el);
      for (const prop of ["color", "backgroundColor", "borderTopColor"]) {
        if (prop === "borderTopColor" && parseFloat(cs.borderTopWidth) === 0) continue;
        if (prop === "color" && !textElements(el).includes(el)) continue;
        const c = parseRGB(cs[prop]);
        if (!c || c.a === 0) continue;
        const t = `${Math.round(c.r)} ${Math.round(c.g)} ${Math.round(c.b)}`;
        if (!allowed.has(t)) bad.push([el, prop, cs[prop]]);
      }
    }
    return bad;
  }
  function contrastFailures(root = document.body) {
    const bad = [];
    for (const el of textElements(root)) {
      if (el.closest("button:disabled, [disabled], #startScreen.hidden") || el.closest("canvas")) continue;
      const cs = getComputedStyle(el);
      if (Number(cs.opacity) < 1) continue;
      const fg = parseRGB(cs.color);
      if (!fg) continue;
      const bg = backdrop(el);
      const r = ratio(over(fg, bg), bg);
      if (r < 4.5) bad.push([el, r, cs.color]);
    }
    return bad;
  }

  T.v50settings = async () => {
    stubDialogs();
    localStorage.removeItem(SETTINGS_KEY);
    dpSettings = { ...SETTINGS_DEFAULTS };
    applySettings();
    await openFiles([{ file: await td("ref.nii.gz"), role: "volume", mode: "full" }, { file: await td("mov.nii.gz"), role: "volume", mode: "full" }], { replace: true });
    await newSeg("v50 settings seg");
    await settle();
    openSettings();
    await settle();
    const body = $("#settingsBody");
    expect(isModalOpen("settingsModal") && /Theme/.test(body.textContent) && /Text size/.test(body.textContent) && /Layout/.test(body.textContent), "Settings opens with Theme, Text size, Layout");
    const groups = $$("#settingsBody .dp-seg").map((g) => g.getAttribute("aria-labelledby"));
    expect(["setl_theme", "setl_textSize", "setl_layout", "setl_wheel"].every((g) => groups.includes(g)), `choice groups: ${groups.join(", ")}`);
    const click = (k, v) => $(`#settingsBody [data-set="${k}"][data-val="${v}"]`).click();
    const stored = () => JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");

    // ---------------- themes ----------------
    const themeRes = [];
    for (const th of ["dark", "light", "contrast", "dim"]) {
      click("theme", th);
      await settle();
      const root = document.documentElement;
      expect(root.dataset.theme === th && stored().theme === th, `theme ${th}: set on the page and kept`);
      const bodyBg = parseRGB(getComputedStyle(document.body).backgroundColor);
      expect(th === "light" ? Y(bodyBg) > 0.6 : Y(bodyBg) < 0.05, `theme ${th}: page background ${getComputedStyle(document.body).backgroundColor}`);
      // with the dialog closed (the page) and open (the Settings window)
      for (const where of ["page", "settings"]) {
        if (where === "page") closeModal("settingsModal");
        else openSettings();
        await settle();
        const left = leftovers(where === "page" ? "header *, #toolStrip *, #leftBar *, .dp-view-head *, #editingFooter *, #statusLine *" : "#settingsModal *");
        const lowC = contrastFailures(where === "page" ? document.body : $("#settingsModal"));
        const worst = lowC.sort((a, b) => a[1] - b[1]).slice(0, 6);
        out(`${th}/${where}: colours not from the theme ${left.length}${left.length ? ": " + left.slice(0, 6).map(([e, p, v]) => `${nameOf(e)} ${p} ${v}`).join(" | ") : ""}`);
        out(`${th}/${where}: text below 4.5:1 ${lowC.length}${worst.length ? ": " + worst.map(([e, r, c]) => `${nameOf(e)} ${r.toFixed(2)} (${c})`).join(" | ") : ""}`);
        expect(left.length === 0, `theme ${th}, ${where}: no colour left over from another theme`);
        expect(lowC.length === 0, `theme ${th}, ${where}: every text has contrast >= 4.5:1 (lowest ${worst.length ? worst[0][1].toFixed(2) : "ok"})`);
        themeRes.push(`${th}/${where}: ${left.length} left, ${lowC.length} low`);
      }
      // the slice background stays dark in every theme
      const c = canvasOf(0).getContext("2d").getImageData(2, 2, 1, 1).data;
      expect(c[0] < 20 && c[1] < 20 && c[2] < 30, `theme ${th}: the slice background stays dark (${c[0]},${c[1]},${c[2]})`);
    }
    closeModal("settingsModal");
    await settle();

    // ---------------- every dialog, menu and page in every theme ----------------
    // the page's own start-screen refresh while the "Start screen" pane holds it off (see that pane)
    let keptStartScreen = null;
    const panes = [
      ["Open dialog", async () => (openFilesDialog([await td("ref.nii.gz")]), await sleep(700)), () => closeModal("openFilesModal"), "#openFilesModal"],
      ["New segmentation", () => openNewSegmentationDialog({}), () => closeModal("newSegModal"), "#newSegModal"],
      ["Versions", () => History.openModal(), () => closeModal("historyModal"), "#historyModal"],
      ["All labels", () => openLabelManager(), () => closeModal("labelManagerModal"), "#labelManagerModal"],
      ["Label editor", () => openLabelEditor(), () => closeModal("labelEditModal"), "#labelEditModal"],
      ["Change labels", () => openModal("remapModal"), () => closeModal("remapModal"), "#remapModal"],
      ["File I/O", () => toggleFileModal(), () => closeModal("fileModal"), "#fileModal"],
      ["Header", () => toggleHeaderModal(), () => closeModal("headerModal"), "#headerModal"],
      ["Palettes", () => openPaletteModal(), () => closeModal("paletteModal"), "#paletteModal"],
      ["Resample", () => openResampleDialog(layers.find((L) => L.name === "mov.nii.gz")), () => closeModal("resampleModal"), "#resampleModal"],
      ["Save moved", () => openSaveMovedDialog(layers.find((L) => L.name === "mov.nii.gz")), () => closeModal("saveMovedModal"), "#saveMovedModal"],
      ["Shortcut sheet", () => openShortcutSheet(), () => closeModal("shortcutModal"), "#shortcutModal"],
      ["Help menu", () => toggleHelpMenu(true), () => toggleHelpMenu(false), "#helpMenu"],
      ["View menu", () => { const r = canvasOf(2).getBoundingClientRect(); openViewMenu(2, r.left + r.width * 0.4, r.top + r.height * 0.4, null); }, () => closeCtxMenu(), "#ctxMenu"],
      ["File menu", () => { const r = $("#layersPanelBody .dp-layer-row").getBoundingClientRect(); openFileMenu(layers[layers.length - 1], r.left + 60, r.bottom - 4); }, () => closeCtxMenu(), "#ctxMenu"],
      ["Main menu", () => toggleRadialMenu(), () => toggleRadialMenu(), "#radialMenu"],
      ["Objects", () => toggleObjectsDrawer(), () => toggleObjectsDrawer(), "#objectsDrawer"],
      ["Profile", () => switchFourthMode("profile"), () => switchFourthMode("3d"), "#panelFourth"],
      ["Register", () => setWorkspaceMode("register"), () => setWorkspaceMode("display"), "#leftBar, #toolStrip, #panelAxial"],
      ["Instructions", () => openHelp("instructions"), () => switchMainTab("workspace"), "#instructionsPanel, .workspace-tabs"],
      ["Examples", () => openHelp("examples"), () => switchMainTab("workspace"), "#examplesPanel"],
      ["About", () => openHelp("about"), () => switchMainTab("workspace"), "#aboutPanel"],
      // v5.0d (stage D, adapted older check): the start screen is forced open here although a scan is
      // open, and the page's own 15 s History tick (09_history.js: tick → updateStatusChip →
      // renderLeftBarInfo → ui50AfterChange → updateStartScreen) closes it again whenever it fires
      // inside this pane (1 full run in 3 on Nov 13). The pane now holds that refresh off while the
      // screen is shown; what is checked (its colours and contrast in each theme) is unchanged.
      [
        "Start screen",
        () => {
          keptStartScreen = window.updateStartScreen;
          window.updateStartScreen = () => {};
          $("#startScreen").classList.remove("hidden");
        },
        () => {
          window.updateStartScreen = keptStartScreen;
          $("#startScreen").classList.add("hidden");
        },
        "#startScreen",
      ],
    ];
    const paneBad = [];
    for (const th of ["dark", "light", "contrast", "dim"]) {
      setSetting("theme", th);
      await settle();
      for (const [name, open, close, scope] of panes) {
        await open();
        await settle();
        const roots = $$(scope).filter(shown);
        const left = roots.length ? leftovers(scope.split(",").map((q) => `${q.trim()} *`).join(", ")) : [];
        const lowC = roots.flatMap((r) => contrastFailures(r));
        if (!roots.length || left.length || lowC.length)
          paneBad.push(`${th}/${name}: ${roots.length ? "" : "NOT SHOWN "}${left.length} left${left.length ? " (" + left.slice(0, 3).map(([e, p, v]) => `${nameOf(e)} ${p} ${v}`).join(" | ") + ")" : ""}, ${lowC.length} low${lowC.length ? " (" + lowC.sort((x, y) => x[1] - y[1]).slice(0, 3).map(([e, r, c]) => `${nameOf(e)} ${r.toFixed(2)} ${c}`).join(" | ") + ")" : ""}`);
        await close();
        await settle();
      }
    }
    out(`dialogs, menus and pages × 4 themes: ${panes.length * 4} states, ${paneBad.length} with a problem`);
    for (const l of paneBad) out(`  ${l}`);
    expect(paneBad.length === 0, `every dialog, menu and page (${panes.length}) in every theme: no colour left over, text contrast >= 4.5:1 (${paneBad.length} not)`);
    setSetting("theme", "dark");
    await settle();
    openSettings();
    await settle();

    // ---------------- text size ----------------
    for (const [k, f] of Object.entries(TEXT_SIZES)) {
      click("textSize", k);
      await settle();
      const ts = Number(getComputedStyle(document.documentElement).getPropertyValue("--ts"));
      const hint = parseFloat(getComputedStyle($("#hintLine")).fontSize);
      const tool = parseFloat(getComputedStyle($("#tool_cross")).fontSize);
      expect(Math.abs(ts - f) < 1e-6 && Math.abs(hint - 11 * f) < 0.06 && Math.abs(tool - 12 * f) < 0.06 && stored().textSize === k, `text size ${k}: ${f * 100} % (hint ${hint.toFixed(2)} px, tool ${tool.toFixed(2)} px)`);
    }
    click("textSize", "M");

    // ---------------- layout ----------------
    click("layout", "touch");
    await settle();
    expect(document.body.classList.contains("dp-touch") && stored().layout === "touch", "layout Touch");
    click("layout", "mouse");
    await settle();
    expect(document.body.classList.contains("dp-mouse") && stored().layout === "mouse", "layout Mouse");
    click("layout", "auto");
    await settle();
    expect(document.body.classList.contains(detectTouchDevice() ? "dp-touch" : "dp-mouse"), `layout from the device (${detectTouchDevice() ? "Touch" : "Mouse"})`);

    // ---------------- crosshair colour, thickness, gap ----------------
    closeModal("settingsModal");
    const cv = canvasOf(2);
    const crossPx = () => {
      const g = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data;
      let n = 0;
      for (let i = 0; i < g.length; i += 4) if (g[i] > 200 && g[i + 1] < 60 && g[i + 2] > 200) n++;
      return n;
    };
    setSetting("crossColor", "#ff00ff");
    setSetting("crossOpacity", 100);
    await settle();
    const n1 = crossPx();
    setSetting("crossWidth", 3);
    await settle();
    const n3 = crossPx();
    setSetting("crossGap", 40);
    await settle();
    const ng = crossPx();
    out(`magenta crosshair pixels: width 1 ${n1}, width 3 ${n3}, width 3 + gap 40 ${ng}`);
    expect(n1 > 100, "crosshair colour: drawn magenta");
    expect(n3 > 2.2 * n1, "crosshair thickness 3 px: about three times the pixels");
    expect(ng < n3 - 40, "gap at the centre: fewer pixels");
    // ---------------- slice background ----------------
    setSetting("sliceBg", "white");
    await settle();
    const w = canvasOf(0).getContext("2d").getImageData(2, 2, 1, 1).data;
    expect(w[0] === 255 && w[1] === 255 && w[2] === 255, `slice background white (${w[0]},${w[1]},${w[2]})`);
    // ---------------- colour map of new volumes ----------------
    setSetting("defaultLut", "hot");
    await openFiles([{ file: await td("ref_LIA.nii.gz"), role: "volume", mode: "full" }], { replace: false });
    await settle();
    const nl = layers.find((L) => L.name === "ref_LIA.nii.gz");
    expect(nl && nl.disp.lutName === "hot" && nl.opacity === 1, `a new volume opens with the chosen map (${nl && nl.disp.lutName})`);
    // ---------------- wheel ----------------
    setSetting("wheel", "slice");
    await settle();
    setActiveAxis(2);
    const k0 = state.cursor[2],
      z0 = views[2].zoom;
    const [wx, wy] = centreOf(cv);
    cv.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, clientX: wx, clientY: wy, deltaY: -100, deltaMode: 0 }));
    await frame();
    expect(state.cursor[2] !== k0 && views[2].zoom === z0, `wheel = slice: one notch changes the slice (${k0} → ${state.cursor[2]}), no zoom`);
    cv.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, clientX: wx, clientY: wy, deltaY: -100, deltaMode: 0, ctrlKey: true }));
    await frame();
    expect(views[2].zoom !== z0, "wheel = slice: Ctrl + wheel still zooms");
    setSetting("wheel", "zoom");
    resetViewZoom();
    // ---------------- minutes between versions ----------------
    openSettings();
    await settle();
    const vm = $("#setVersionMin");
    vm.value = "7";
    vm.dispatchEvent(new Event("change", { bubbles: true }));
    await sleep(400);
    expect(History.autosaveMinutes() === 7, `minutes between versions: ${History.autosaveMinutes()}`);
    // ---------------- keyboard in a choice group ----------------
    const dark = $('#settingsBody [data-set="theme"][data-val="dark"]');
    dark.focus();
    dark.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    await settle();
    expect(dpSettings.theme === "light" && document.activeElement && document.activeElement.dataset.val === "light", "arrow keys move inside a choice group");
    click("theme", "dark");
    // ---------------- export / import ----------------
    T.lastDownload = null;
    $('#settingsBody [data-set-act="export"]').click();
    await sleep(100);
    const doc = T.lastDownload && JSON.parse(await T.lastDownload.blob.text());
    expect(doc && doc.kind === "settings" && doc.settings.crossColor === "#ff00ff" && doc.versionMinutes === 7 && T.lastDownload.name === "marvin_settings.json", `export: ${T.lastDownload && T.lastDownload.name} with the settings and the minutes`);
    // ---------------- reset ----------------
    await resetSettings();
    await settle();
    expect(JSON.stringify(dpSettings) === JSON.stringify(SETTINGS_DEFAULTS) && History.autosaveMinutes() === 10 && document.documentElement.dataset.theme === "dark", "Reset to defaults: every setting and 10 minutes");
    // import the exported file back (one invalid value: kept as before)
    doc.settings.textSize = "XXL";
    doc.settings.theme = "dim";
    await importSettingsFile(new File([JSON.stringify(doc)], "mine.json", { type: "application/json" }));
    await settle();
    expect(dpSettings.theme === "dim" && dpSettings.crossColor === "#ff00ff" && dpSettings.textSize === "M" && History.autosaveMinutes() === 7 && /textSize/.test(toastText()), `import: applied, the invalid value named (${toastText().slice(0, 100)})`);
    await importSettingsFile(new File(["{}"], "other.json"));
    expect(/not a MARVIN settings file/.test(toastText()) && dpSettings.theme === "dim", "a JSON file that is not a settings file is refused");
    await resetSettings();
    // ---------------- kept per address ----------------
    setSetting("theme", "light");
    expect(stored().theme === "light" && cleanSettings(stored()).theme === "light", `kept in localStorage "${SETTINGS_KEY}"`);
    await resetSettings();
    closeModal("settingsModal");
  };

  // ======================================================================================
  // run with SIZE=1024,768: XL text, each theme, both layouts: nothing clipped, nothing overlapping
  // the part of an element that can be seen: its box cut by every ancestor that clips or scrolls its overflow
  function visRect(el) {
    const r = el.getBoundingClientRect();
    let L = r.left, R = r.right, T = r.top, B = r.bottom;
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const ac = getComputedStyle(a);
      if (ac.overflowX === "visible" && ac.overflowY === "visible") continue;
      const ar = a.getBoundingClientRect();
      L = Math.max(L, ar.left);
      R = Math.min(R, ar.right);
      T = Math.max(T, ar.top);
      B = Math.min(B, ar.bottom);
    }
    return { left: L, right: R, top: T, bottom: B, empty: R - L < 1 || B - T < 1 };
  }
  function clipsAndOverlaps(scopes) {
    const clipped = [],
      overlaps = [];
    for (const sel of scopes) {
      for (const root of $$(sel)) {
        if (!shown(root)) continue;
        const els = textElements(root);
        for (const el of els) {
          const cs = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          // clipped by its own box (no ellipsis on purpose) or by an ancestor that hides overflow
          if (cs.textOverflow !== "ellipsis" && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2) && cs.overflow !== "visible" && cs.display !== "inline") clipped.push([el, "own box"]);
          for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
            const ac = getComputedStyle(a);
            if (ac.overflowX === "visible" && ac.overflowY === "visible") continue;
            if (ac.overflowX === "auto" || ac.overflowX === "scroll" || ac.overflowY === "auto" || ac.overflowY === "scroll") break; // scrolls: reachable
            const ar = a.getBoundingClientRect();
            if (r.right > ar.right + 1 || r.left < ar.left - 1 || r.bottom > ar.bottom + 1 || r.top < ar.top - 1) {
              if (getComputedStyle(el).textOverflow !== "ellipsis" && !a.matches(".dp-hint")) clipped.push([el, `by ${nameOf(a)}`]);
            }
            break;
          }
        }
        // a bar that scrolls sideways hides some of its buttons: count it as clipped (nothing shows they are there)
        for (const sc of [root, ...root.querySelectorAll("*")]) {
          if (!shown(sc) || !sc.closest(".dp-view-head, #toolStrip, header")) continue;
          const sx = getComputedStyle(sc).overflowX;
          if ((sx === "auto" || sx === "scroll" || sx === "hidden") && sc.scrollWidth > sc.clientWidth + 1 && !sc.matches(".dp-hint, .dp-view-head > div:first-child") && !(sx === "hidden" && sc.matches(".dp-view-head")))
            clipped.push([sc, `hides ${sc.scrollWidth - sc.clientWidth} px sideways`]);
        }
        // overlaps: text and controls (icon-only buttons too)
        const ctl = [...root.querySelectorAll("button, select, input:not([type=hidden]), [role=button]")].filter((e) => shown(e) && visRect(e).right - visRect(e).left > 1);
        const all = [...new Set([...els, ...ctl])];
        for (let i = 0; i < all.length; i++)
          for (let j = i + 1; j < all.length; j++) {
            if (all[i].contains(all[j]) || all[j].contains(all[i])) continue;
            const a = visRect(all[i]),
              b = visRect(all[j]);
            if (a.empty || b.empty) continue;
            const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left),
              oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (ox > 1.5 && oy > 1.5) overlaps.push([all[i], all[j]]);
          }
      }
    }
    return { clipped, overlaps };
  }
  T.v50xl = async () => {
    stubDialogs();
    expect(window.innerWidth === 1024 && window.innerHeight === 768, `page area ${window.innerWidth}×${window.innerHeight} px (needs 1024×768: SIZE=$DP_XL_SIZE from env.sh, 1040,919 for Windows Chrome)`);
    await openFiles([{ file: await td("ref.nii.gz"), role: "volume", mode: "full" }, { file: await td("mov.nii.gz"), role: "volume", mode: "full" }], { replace: true });
    await newSeg("v50 xl seg");
    const scopes = ["header", "#toolStrip", "#leftBar", ".dp-view-head", "#editingFooter", "#statusLine"];
    // XL in every theme, and the other text sizes in the dark theme (a problem at M is a problem too)
    const cases = [];
    for (const layout of ["mouse", "touch"]) {
      for (const th of ["dark", "light", "contrast", "dim"]) cases.push([layout, th, "XL"]);
      for (const ts of ["S", "M", "L"]) cases.push([layout, "dark", ts]);
    }
    for (const [layout, th, ts] of cases) {
      {
        dpSettings = { ...SETTINGS_DEFAULTS, theme: th, textSize: ts, layout };
        saveSettings();
        applySettings();
        if (layout === "touch") setLeftBarOverlay(true);
        await settle();
        await settle();
        const { clipped, overlaps } = clipsAndOverlaps(scopes);
        out(`${layout}/${th}/${ts}: clipped ${clipped.length}${clipped.length ? ": " + clipped.slice(0, 8).map(([e, w]) => `${nameOf(e)} ${w}`).join(" | ") : ""}`);
        out(`${layout}/${th}/${ts}: overlapping ${overlaps.length}${overlaps.length ? ": " + overlaps.slice(0, 6).map(([a, b]) => `${nameOf(a)} × ${nameOf(b)}`).join(" | ") : ""}`);
        expect(!clipped.length && !overlaps.length, `${layout}, theme ${th}, text ${ts} at ${window.innerWidth}×${window.innerHeight}: no text clipped (${clipped.length}), none overlapping (${overlaps.length})`);
        if (layout === "touch") setLeftBarOverlay(false);
      }
    }
    // the Settings window and the shortcut sheet at XL
    dpSettings = { ...SETTINGS_DEFAULTS, textSize: "XL" };
    applySettings();
    for (const id of ["settingsModal", "shortcutModal"]) {
      id === "settingsModal" ? openSettings() : openShortcutSheet();
      await settle();
      const { clipped, overlaps } = clipsAndOverlaps([`#${id}`]);
      out(`${id}/XL: clipped ${clipped.length}, overlapping ${overlaps.length}${overlaps.length ? ": " + overlaps.slice(0, 4).map(([a, b]) => `${nameOf(a)} × ${nameOf(b)}`).join(" | ") : ""}`);
      expect(!clipped.length && !overlaps.length, `${id} at XL: no text clipped or overlapping`);
      closeModal(id);
    }
    localStorage.removeItem(SETTINGS_KEY);
  };
})();
