// v5.0d tests, WP1d (stage D):
// the user's own keys.
//   #v50dkeys   part A (5.0c behaviour; passes on 5.0c and on 5.0d): every key of the 5.0c keyboard sheet
//               still does what the sheet says, in Display and in Register (Move on: the move and turn
//               keys; the landmark tool: Delete and Backspace); keys typed in a text field, a select or a
//               dialog do nothing; with the radial menu open, Space ▸ D ▸ D F S E R T pick colour maps.
//               part B (new in 5.0d): the table of actions of src/js/35_keys.js (ACTIONS, keyString,
//               actionKeys): the key strings; every 5.0c key is the default key of the action with its 5.0c
//               meaning; the defaults give one action per key; every key of every action runs it in its
//               workspace and context and runs nothing else (a spy on every `run`); the new tool keys of D8
//               pick their tools; Settings ▸ Keys: change Pan from H to J (J picks Pan, H does nothing, the
//               keyboard sheet, the tooltip and the Instructions say J), the Swap / Replace / Cancel
//               question (each answer leaves one action per key), refused keys (Ctrl+W, Tab, Esc, F5),
//               Backspace (no key), "+" (a second key), ↺ (back to the default), the search field, the
//               no-keyboard note; kept in this browser (storage key marvin-keys, read again as after
//               a reload); Reset all keys; export then import gives the same keymap; an import with an
//               unknown action and a refused key lists and skips them; a damaged storage value gives the
//               defaults and one event-log line; the Colour menu's D can change without changing the tool D;
//               the radial menu, the hint pill and the menus of a view read the keymap.
//   #v50dkeys=shot    a state for a screenshot (no checks): Settings ▸ Keys with the question "K is used by …"
//   #v50dkeys=sheet   a state for a screenshot (no checks): the keyboard sheet of Display
//
// How to read the result lines: as in tests_v50d.js, a check whose text starts with "[new in 5.0d]" describes
// behaviour that 5.0c does not have and must FAIL on the unchanged 5.0c page; every other check passes on
// both pages.
//
// Synthetic data only (testdata/ from mkdata50.py: rA.nii.gz, rB.nii.gz).
(function () {
  const T = window.V4TESTS;
  const H = () => window.__T;
  const out = (s) => H().out(s);
  const expect = (c, w) => H().expect(!!c, w);
  // a check that fails on 5.0c by design (see the header)
  const NEW = "[new in 5.0d] ";
  const expectNew = (c, w) => H().expect(!!c, NEW + w);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const settle = async () => {
    await frame();
    await sleep(250);
    await frame();
  };
  // after one key press: two frames and the 30 ms timer of the Files list
  const short = async () => {
    await frame();
    await sleep(40);
  };
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const toastText = () => (document.getElementById("toastBanner") || {}).textContent || "";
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
  async function newSeg(name) {
    openNewSegmentationDialog({});
    Object.assign(newSegUI, { name, nameTouched: true, format: "nii.gz", autosave: 10, where: "browser" });
    await createSegmentationFromDialog();
    await sleep(300);
  }
  function stubDialogs() {
    window.downloadBlob = (blob, name) => (T.lastDownload = { blob, name });
    window.confirm = () => true;
    window.prompt = () => "";
  }
  function shown(el) {
    if (!el || !el.isConnected) return false;
    if (!el.getClientRects().length) return false;
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.visibility === "hidden" || cs.display === "none") return false;
    }
    return true;
  }
  // a key press as the page sees it; o.target: the element that has the focus (default: the page)
  const key = (k, o = {}) => {
    const init = { key: k, code: o.code || "", bubbles: true, cancelable: true, ...o };
    delete init.target;
    const e = new KeyboardEvent("keydown", init);
    (o.target || document.body).dispatchEvent(e);
    window.dispatchEvent(new KeyboardEvent("keyup", { key: k, code: o.code || "", bubbles: true }));
    return e;
  };
  // the KeyboardEvent fields of a key string of 35_keys.js ("Ctrl+Shift+z", "Shift+f", "Space", "?"),
  // written here independently of the page's own parser: Ctrl, Alt, Shift in this order, then the key
  function keyInit(ks) {
    let rest = ks;
    const o = { ctrlKey: false, altKey: false, shiftKey: false };
    for (const [word, field] of [
      ["Ctrl+", "ctrlKey"],
      ["Alt+", "altKey"],
      ["Shift+", "shiftKey"],
    ]) {
      if (rest.startsWith(word) && rest.length > word.length) {
        o[field] = true;
        rest = rest.slice(word.length);
      }
    }
    if (rest === "Space") return { ...o, key: " ", code: "Space" };
    if (/^[a-z]$/.test(rest)) return { ...o, key: o.shiftKey ? rest.toUpperCase() : rest, code: `Key${rest.toUpperCase()}` };
    if (/^[0-9]$/.test(rest)) return { ...o, key: rest, code: `Digit${rest}` };
    // the symbols that need Shift on a US keyboard come with shiftKey, as from a real keyboard
    if (["?", "+", "_"].includes(rest)) return { ...o, key: rest, shiftKey: true };
    return { ...o, key: rest };
  }
  const press = (ks, target) => key(keyInit(ks).key, { ...keyInit(ks), target });
  // the event log of the page (the open segmentation's events, else the session's)
  const events = () => (History.project ? History.project.events || [] : History._sessionEvents());
  // spies: a global function of the page replaced for a moment (the page calls it by its name)
  function spyGlobal(name, ret) {
    const orig = window[name];
    let n = 0;
    window[name] = () => {
      n++;
      return ret;
    };
    return { count: () => n, restore: () => (window[name] = orig) };
  }

  // ======================================================================================
  // Part A: the 5.0c keys keep their meaning (written against the 5.0c sheet, SHORTCUTS of 20_ui50.js)
  // ======================================================================================
  async function partA(A, B) {
    const done = [];
    // one 5.0c key: what = the sheet's words, k / o = the key, t = { before, after, undo }
    const check = async (what, k, o, t) => {
      const before = t.before ? t.before() : null;
      const e = key(k, o);
      await short();
      const ok = t.after(before, e);
      done.push(`${what}:${ok ? "ok" : "FAIL"}`);
      expect(ok, `5.0c key ${what}: does what the 5.0c sheet says`);
      if (t.undo) {
        t.undo();
        await short();
      }
    };
    // ---------- Display ----------
    setWorkspaceMode("display");
    selectLayer(A);
    pickTool("cross");
    setActiveAxis(2);
    await settle();
    await check("↑ next slice", "ArrowUp", {}, { before: () => state.cursor[2], after: (b) => state.cursor[2] === b + 1 });
    await check("Shift+↑ ten slices", "ArrowUp", { shiftKey: true }, { before: () => state.cursor[2], after: (b) => state.cursor[2] === b + 10 });
    await check("↓ previous slice", "ArrowDown", {}, { before: () => state.cursor[2], after: (b) => state.cursor[2] === b - 1 });
    await check("Shift+↓ ten slices back", "ArrowDown", { shiftKey: true }, { before: () => state.cursor[2], after: (b) => state.cursor[2] === b - 10 });
    await check("+ next slice", "+", { shiftKey: true }, { before: () => state.cursor[2], after: (b) => state.cursor[2] === b + 1 });
    await check("= next slice", "=", {}, { before: () => state.cursor[2], after: (b) => state.cursor[2] === b + 1 });
    await check("- previous slice", "-", {}, { before: () => state.cursor[2], after: (b) => state.cursor[2] === b - 1 });
    await check("_ previous slice", "_", { shiftKey: true }, { before: () => state.cursor[2], after: (b) => state.cursor[2] === b - 1 });
    views[2].zoom = 2;
    await check("0 fit", "0", {}, { after: () => views[2].zoom === 1 });
    pickTool("brush");
    await check("X brush ↔ eraser (no preventDefault, toast)", "x", {}, { after: (b, e) => currentTool() === "erase" && e.defaultPrevented === false && /^Eraser \(X switches back\)/.test(toastText()) });
    await check("X back to the brush", "x", {}, { after: () => currentTool() === "brush" });
    await check("N crosshair ↔ last tool", "n", {}, { after: () => currentTool() === "cross" });
    await check("N back to the brush", "n", {}, { after: () => currentTool() === "brush" });
    pickTool("cross");
    await check("B show / hide the segmentation", "b", {}, { before: () => state.showLabels, after: (b) => state.showLabels === !b, undo: () => toggleShowLabels() });
    await check("Shift+B as B", "B", { shiftKey: true }, { before: () => state.showLabels, after: (b) => state.showLabels === !b, undo: () => toggleShowLabels() });
    await check("M rulers", "m", {}, { before: () => state.showRulers, after: (b) => state.showRulers === !b, undo: () => toggleRulers() });
    await check("F10 rulers", "F10", {}, { before: () => state.showRulers, after: (b, e) => state.showRulers === !b && e.defaultPrevented, undo: () => toggleRulers() });
    await check("] next label", "]", {}, { before: () => state.paintLabelID, after: (b) => state.paintLabelID !== b });
    await check("[ previous label", "[", {}, { before: () => state.paintLabelID, after: (b) => state.paintLabelID !== b });
    const slots = quickBarIds();
    if (slots.length >= 2) {
      await check("2 label of slot 2", "2", {}, { after: () => state.paintLabelID === slots[1] });
      await check("1 label of slot 1", "1", {}, { after: () => state.paintLabelID === slots[0] });
    } else expect(false, `the quick bar has two labels to test 1 and 2 (it has ${slots.length})`);
    // V and C act on the selected file; the checkerboard needs a volume above another one (B, not A)
    selectLayer(layers.indexOf(B) > 0 ? B : A);
    await check("V hide the selected file", "v", {}, { before: () => selectedLayer.visible, after: (b) => selectedLayer.visible === !b, undo: () => key("v") });
    await check("C checkerboard", "c", {}, { before: () => !!selectedLayer.checker, after: (b) => !!selectedLayer.checker === !b, undo: () => key("c") });
    await check("Z values below Mmin", "z", {}, { before: () => state.underTransparent, after: (b) => state.underTransparent === !b, undo: () => key("z") });
    await check("A turn the 3D view", "a", {}, { before: () => autoRotate3D, after: (b) => autoRotate3D === !b, undo: () => toggleAutoRotate3D() });
    await check("Ctrl+B brush sphere ↔ 1 voxel", "b", { ctrlKey: true }, { before: () => state.useSecondaryBrush, after: (b) => state.useSecondaryBrush === !b, undo: () => toggleDualBrush() });
    await check("I header", "i", {}, { after: () => isModalOpen("headerModal") });
    await check("Esc closes it", "Escape", {}, { after: () => !isModalOpen("headerModal") });
    await check("L Files section", "l", {}, { before: () => leftBar.open.files, after: (b) => leftBar.open.files !== b, undo: () => setLeftSection("files", true) });
    await check("Space main menu", " ", { code: "Space" }, { after: (b, e) => radialMenu.open && e.defaultPrevented, undo: () => closeRadialMenu() });
    await check("? keyboard sheet", "?", { shiftKey: true }, { after: () => isModalOpen("shortcutModal"), undo: () => closeModal("shortcutModal") });
    // the commands with large side effects: a spy on the page function the key calls
    for (const [what, k, o, fn, ret] of [
      ["Ctrl+Z undo", "z", { ctrlKey: true }, "recGlobalUndo"],
      ["Ctrl+Y redo", "y", { ctrlKey: true }, "recGlobalRedo"],
      ["Ctrl+Shift+Z redo", "Z", { ctrlKey: true, shiftKey: true }, "recGlobalRedo"],
      ["Ctrl+O open files", "o", { ctrlKey: true }, "openFilesDialog"],
      ["G 3D surface of the active label", "g", {}, "extractActiveLabelIsosurface"],
    ]) {
      const spy = spyGlobal(fn, ret);
      await check(what, k, o, { after: () => spy.count() === 1 });
      spy.restore();
    }
    {
      const orig = History.promptSaveVersion;
      let n = 0;
      History.promptSaveVersion = () => n++;
      await check("Ctrl+S save a named version", "s", { ctrlKey: true }, { after: (b, e) => n === 1 && e.defaultPrevented });
      History.promptSaveVersion = orig;
    }
    // Ctrl+Z also works with a dialog open (5.0c: "Shortcuts that work everywhere")
    {
      openModal("settingsModal");
      const spy = spyGlobal("recGlobalUndo");
      await check("Ctrl+Z with the Settings dialog open", "z", { ctrlKey: true }, { after: () => spy.count() === 1 });
      spy.restore();
      closeModal("settingsModal");
    }
    // ---------- keys typed in a text field, a select or a dialog do nothing ----------
    const snap = () => JSON.stringify([currentTool(), selectedLayer.visible, ui50.ws, state.showLabels, state.showRulers, radialMenu.open, autoRotate3D]);
    const typed = ["x", "v", "t", "b", "m", "a", "n", "h", "w", "e", "d", "k", "1", " "];
    for (const [what, make] of [
      ["a text field", () => Object.assign(document.createElement("input"), { type: "text" })],
      ["a select", () => {
        const s = document.createElement("select");
        s.innerHTML = "<option>a</option><option>b</option>";
        return s;
      }],
    ]) {
      const el = make();
      document.body.appendChild(el);
      el.focus();
      const s0 = snap();
      for (const k of typed) key(k, { target: el, code: k === " " ? "Space" : "" });
      await short();
      expect(snap() === s0, `keys typed in ${what} do nothing (${typed.join(" ")})`);
      el.remove();
    }
    openModal("settingsModal");
    {
      const s0 = snap();
      for (const k of typed) key(k, { code: k === " " ? "Space" : "" });
      await short();
      expect(snap() === s0 && isModalOpen("settingsModal"), "keys pressed while a dialog is open do nothing");
    }
    closeModal("settingsModal");
    // ---------- the radial menu's Colour page: Space ▸ D ▸ a letter ----------
    selectLayer(A);
    for (const [k, lut] of [
      ["f", "hot"],
      ["s", "spectral"],
      ["e", "red"],
      ["r", "green"],
      ["t", "blue"],
      ["d", "gray"],
    ]) {
      key(" ", { code: "Space" });
      key("d");
      key(k);
      await short();
      expect(state.lutName === lut && !radialMenu.open, `Space ▸ D ▸ ${k.toUpperCase()}: colour map ${lut} (got ${state.lutName}), the menu closes`);
    }
    // ---------- Register ----------
    setWorkspaceMode("register");
    await settle();
    const L = alignUI.layer;
    expect(alignUI.open && alignUI.mode === "move" && !!L, `Register opens with Move on (5.0c): mode ${alignUI.mode}`);
    const pNum = () => Object.values(L.xfm.p).map(Number);
    const pDiff = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
    {
      const p0 = pNum();
      await check("→ moves the moving file", "ArrowRight", {}, { after: () => pDiff(pNum(), p0) > 0 });
      const d1 = pDiff(pNum(), p0);
      const p1 = pNum();
      await check("Shift+→ ten times as far", "ArrowRight", { shiftKey: true }, { after: () => Math.abs(pDiff(pNum(), p1) / d1 - 10) < 1e-6 });
    }
    for (const [what, k] of [
      ["← moves it", "ArrowLeft"],
      ["↑ moves it", "ArrowUp"],
      ["↓ moves it", "ArrowDown"],
      ["PageUp moves it along the third axis", "PageUp"],
      ["PageDown moves it back", "PageDown"],
      ["Q turns it by a step", "q"],
      ["E turns it by a step", "e"],
    ]) {
      await check(what, k, {}, { before: () => JSON.stringify(L.xfm.p), after: (b, e) => JSON.stringify(L.xfm.p) !== b && e.defaultPrevented });
    }
    await check("Esc leaves Move", "Escape", {}, { after: () => alignUI.mode === "off" });
    {
      const spy = spyGlobal("regStepSlice", true);
      await check("↑ in Register (Move off): the slice of the active column", "ArrowUp", {}, { after: () => spy.count() === 1 });
      spy.restore();
    }
    await check("K landmark tool", "k", {}, { after: () => currentTool() === "landmark" && lmToolOn() });
    {
      const spy = spyGlobal("lmDeleteActive");
      await check("Delete removes the selected landmark", "Delete", {}, { after: () => spy.count() === 1 });
      await check("Backspace removes the selected landmark", "Backspace", {}, { after: () => spy.count() === 2 });
      spy.restore();
    }
    await check("K back to the crosshair", "k", {}, { after: () => currentTool() === "cross" });
    {
      const spy = spyGlobal("recGlobalUndo");
      await check("Ctrl+Z in Register", "z", { ctrlKey: true }, { after: () => spy.count() === 1 });
      spy.restore();
    }
    await check("T back to Display", "t", {}, { after: () => ui50.ws === "display" });
    await check("T Register", "t", {}, { after: () => ui50.ws === "register" });
    setWorkspaceMode("display");
    pickTool("cross");
    await settle();
    out(`5.0c keys: ${done.join(" ")}`);
  }

  // ======================================================================================
  // Part B: the table of actions and the user's own keys (new in 5.0d)
  // ======================================================================================
  // the 5.0c keys and the action that now carries each one by default: [key string, context, action id]
  // (context "" = the page; "move" = Move or Rotate on in Register; "landmark" = the landmark tool;
  // "colour" = the radial menu's Colour page). Every 5.0c key worked in both workspaces.
  const KEYS_50C = [
    ["Space", "", "menu.main"],
    ["?", "", "help.sheet"],
    ["t", "", "ws.toggle"],
    ["l", "", "panel.files"],
    ["i", "", "file.header"],
    ["Ctrl+o", "", "file.open"],
    ["Ctrl+z", "", "edit.undo"],
    ["Ctrl+Shift+z", "", "edit.redo"],
    ["Ctrl+y", "", "edit.redo"],
    ["Ctrl+s", "", "file.saveVersion"],
    ["ArrowUp", "", "view.sliceNext"],
    ["+", "", "view.sliceNext"],
    ["=", "", "view.sliceNext"],
    ["ArrowDown", "", "view.slicePrev"],
    ["-", "", "view.slicePrev"],
    ["_", "", "view.slicePrev"],
    ["0", "", "view.fit"],
    ["v", "", "file.toggleVisible"],
    ["c", "", "file.checker"],
    ["z", "", "view.underTransparent"],
    ["m", "", "view.rulers"],
    ["F10", "", "view.rulers"],
    ["n", "", "tool.crosshairToggle"],
    ["x", "", "tool.brushEraser"],
    ["b", "", "seg.toggleShow"],
    ["[", "", "label.prev"],
    ["]", "", "label.next"],
    ["Ctrl+b", "", "brush.dual"],
    ["g", "", "label.surface"],
    ["a", "", "view.autoRotate3D"],
    ["k", "", "tool.landmark"],
    ["1", "", "label.slot1"],
    ["2", "", "label.slot2"],
    ["3", "", "label.slot3"],
    ["4", "", "label.slot4"],
    ["5", "", "label.slot5"],
    ["6", "", "label.slot6"],
    ["7", "", "label.slot7"],
    ["8", "", "label.slot8"],
    ["9", "", "label.slot9"],
    ["ArrowLeft", "move", "reg.nudgeLeft"],
    ["ArrowRight", "move", "reg.nudgeRight"],
    ["ArrowUp", "move", "reg.nudgeUp"],
    ["ArrowDown", "move", "reg.nudgeDown"],
    ["PageUp", "move", "reg.nudgeAlongPlus"],
    ["PageDown", "move", "reg.nudgeAlongMinus"],
    ["q", "move", "reg.spinMinus"],
    ["e", "move", "reg.spinPlus"],
    ["Delete", "landmark", "lm.deleteActive"],
    ["Backspace", "landmark", "lm.deleteActive"],
    ["d", "colour", "colour.gray"],
    ["f", "colour", "colour.hot"],
    ["s", "colour", "colour.spectral"],
    ["e", "colour", "colour.red"],
    ["r", "colour", "colour.green"],
    ["t", "colour", "colour.blue"],
    ["a", "colour", "colour.auto"],
    ["i", "colour", "colour.invert"],
    ["m", "colour", "colour.more"],
  ];
  // D8: the new tool keys, [key string, workspace, tool of pickTool]
  const KEYS_D8 = [
    ["h", "both", "pan"],
    ["d", "both", "ruler"],
    ["p", "both", "tag"],
    ["e", "display", "erase"],
    ["o", "display", "poly"],
    ["f", "display", "fill2d"],
    ["Shift+f", "display", "fill3d"],
    ["w", "register", "move"],
    ["r", "register", "rotate"],
  ];
  const GROUPS = ["Tools", "Views and slices", "Files", "Labels", "Register", "Colour menu", "Dialogs and menus", "Undo and versions"];
  const wsHit = (aws, ws) => aws === "both" || ws === "both" || aws === ws;
  const ctxOf = (a) => a.context || "";
  // the names of the part B checks: on 5.0c (no ACTIONS) each of them is written as one failing line
  const PART_B = [
    "35_keys.js gives ACTIONS, keyString and actionKeys",
    "keyString: Ctrl, Alt, Shift, then the key (letters in lower case, Shift written out; Space; no Shift for ? + _)",
    "every action has an id, a name, a group, a workspace, default keys and a run",
    "every 5.0c key is the default key of the action with its 5.0c meaning",
    "the defaults give one action per key in each workspace and context",
    "every key of every action runs it in its workspace and context, and nothing else (6 setups)",
    "the D8 tool keys pick their tools in their workspaces",
    "Settings ▸ Keys: change Pan from H to J",
    "J picks Pan, H does nothing; the sheet, the tooltip and the Instructions say J",
    "the Swap / Replace / Cancel question",
    "refused keys: Ctrl+W, Tab, F5, Esc",
    "Backspace, + and ↺ in Settings ▸ Keys",
    "kept in this browser (storage key marvin-keys), read again as after a reload",
    "export, Reset all keys, import: the same keymap",
    "a damaged storage value: the defaults and one event-log line",
    "the Colour menu's D changes without changing the tool D",
    "the hint pill, the radial menu and the menus of a view read the keymap",
    "search and the no-keyboard note in Settings ▸ Keys",
  ];

  // ---------- helpers that use the page's keymap (only called when it exists) ----------
  const allKeys = () => JSON.stringify(ACTIONS.map((a) => [a.id, actionKeys(a.id)]));
  const defaultKeys = () => JSON.stringify(ACTIONS.map((a) => [a.id, a.keys]));
  // pairs of actions that share a key in an overlapping workspace and the same context (current keys)
  function keyClashes() {
    const bad = [];
    for (let i = 0; i < ACTIONS.length; i++)
      for (let j = i + 1; j < ACTIONS.length; j++) {
        const a = ACTIONS[i],
          b = ACTIONS[j];
        if (ctxOf(a) !== ctxOf(b) || !wsHit(a.ws, b.ws)) continue;
        for (const k of actionKeys(a.id)) if (actionKeys(b.id).includes(k)) bad.push(`${k}: ${a.id} + ${b.id}`);
      }
    return bad;
  }
  function openKeysTab() {
    openSettings();
    const tab = $('[data-set-tab="keys"]');
    if (tab) tab.click();
    return tab;
  }
  const row = (id) => $(`[data-key-row="${id}"]`);
  const rowAct = (id, act) => row(id) && row(id).querySelector(`[data-key-act="${act}"]`);
  const listening = () => $("[data-key-listen]");
  const askBox = () => $("[data-key-ask]");
  const msgOf = (id) => (row(id) && row(id).querySelector("[data-key-msg]") ? row(id).querySelector("[data-key-msg]").textContent : "");
  async function changeTo(id, ks, act = "change") {
    const b = rowAct(id, act);
    if (!b) return false;
    b.click();
    await short();
    press(ks);
    await short();
    return true;
  }
  // a fixed context for the spy table: { ws, ctx }
  function ensureSetup(S) {
    if (isModalOpen("shortcutModal")) closeModal("shortcutModal");
    if (ui50.ws !== S.ws) setWorkspaceMode(S.ws);
    if (S.ctx === "colour") {
      const page = radialMenu.open ? radialMenu.path[radialMenu.path.length - 1] : "";
      if (page !== "colour") {
        // Move off and the Crosshair first: a named key the menu does not use goes on to the page
        // (5.0c), and Move's PageUp must not act while the Colour keys are tested
        if (radialMenu.open) closeRadialMenu();
        if (alignUI.mode !== "off" || currentTool() !== "cross") pickTool("cross");
        if (!radialMenu.open) toggleRadialMenu();
        radialMenu.path = ["root", "colour"];
        renderRadialMenu();
      }
      return;
    }
    if (radialMenu.open) closeRadialMenu();
    if (S.ctx === "move" && !alignDragEnabled()) pickTool("move");
    else if (S.ctx === "landmark" && !lmToolOn()) pickTool("landmark");
    else if (S.ctx === "" && (alignUI.mode !== "off" || currentTool() !== "cross")) pickTool("cross");
  }

  async function partB(A, B) {
    const has = typeof ACTIONS !== "undefined" && typeof keyString === "function" && typeof actionKeys === "function";
    expectNew(has, PART_B[0]);
    if (!has) {
      for (const w of PART_B.slice(1)) expectNew(false, `${w} (no table of actions in this page)`);
      return;
    }
    try {
      localStorage.removeItem("marvin-keys");
    } catch (e) {}
    keysLoad();

    // ---------- keyString ----------
    {
      const cases = [
        [{ key: "a" }, "a"],
        [{ key: "A" }, "a"],
        [{ key: "A", shiftKey: true }, "Shift+a"],
        [{ key: "F", shiftKey: true }, "Shift+f"],
        [{ key: "?", shiftKey: true }, "?"],
        [{ key: "+", shiftKey: true }, "+"],
        [{ key: " ", code: "Space" }, "Space"],
        [{ key: " ", code: "Space", shiftKey: true }, "Shift+Space"],
        [{ key: "z", ctrlKey: true }, "Ctrl+z"],
        [{ key: "z", metaKey: true }, "Ctrl+z"],
        [{ key: "Z", ctrlKey: true, shiftKey: true }, "Ctrl+Shift+z"],
        [{ key: "ArrowUp", shiftKey: true }, "Shift+ArrowUp"],
        [{ key: "ArrowUp", altKey: true }, "Alt+ArrowUp"],
        [{ key: "X", ctrlKey: true, altKey: true, shiftKey: true }, "Ctrl+Alt+Shift+x"],
        [{ key: "å", altKey: true, code: "KeyA" }, "Alt+a"],
        [{ key: "F10" }, "F10"],
        [{ key: "Delete" }, "Delete"],
        [{ key: "Shift", shiftKey: true }, ""],
        [{ key: "Control", ctrlKey: true }, ""],
        [{ key: "Alt", altKey: true }, ""],
        [{ key: "Meta", metaKey: true }, ""],
        [{ key: "Dead" }, ""],
      ];
      const bad = cases.filter(([init, want]) => keyString(new KeyboardEvent("keydown", init)) !== want).map(([init, want]) => `${JSON.stringify(init)} -> "${keyString(new KeyboardEvent("keydown", init))}" (want "${want}")`);
      expectNew(bad.length === 0, `${PART_B[1]} (${bad.length ? bad.slice(0, 4).join("; ") : `${cases.length} cases`})`);
    }
    // ---------- the table ----------
    {
      const ids = ACTIONS.map((a) => a.id);
      const bad = [];
      if (new Set(ids).size !== ids.length) bad.push("ids not unique");
      for (const a of ACTIONS) {
        if (!/^[a-z]+\.[A-Za-z0-9]+$/.test(a.id)) bad.push(`id ${a.id}`);
        if (!a.name) bad.push(`${a.id}: no name`);
        if (!GROUPS.includes(a.group)) bad.push(`${a.id}: group ${a.group}`);
        if (!["display", "register", "both"].includes(a.ws)) bad.push(`${a.id}: ws ${a.ws}`);
        if (!Array.isArray(a.keys)) bad.push(`${a.id}: keys`);
        if (typeof a.run !== "function") bad.push(`${a.id}: run`);
      }
      for (const want of ["reg.columnLeft", "reg.columnRight"]) if (!ids.includes(want)) bad.push(`${want} missing`);
      expectNew(bad.length === 0 && KEYS_STORAGE_KEY === "marvin-keys", `${PART_B[2]} (${ACTIONS.length} actions; storage key ${KEYS_STORAGE_KEY}${bad.length ? `; ${bad.slice(0, 5).join("; ")}` : ""})`);
    }
    {
      const bad = [];
      for (const [ks, ctx, id] of KEYS_50C) {
        const a = ACTIONS.find((x) => x.id === id);
        if (!a) {
          bad.push(`${id} missing`);
          continue;
        }
        if (!a.keys.includes(ks) || ctxOf(a) !== ctx) bad.push(`${ks} → ${id} (keys ${a.keys.join(" ")}, context "${ctxOf(a)}")`);
        // every 5.0c key worked in both workspaces; the move, landmark keys only exist in Register
        if (ctx === "" || ctx === "colour") if (a.ws !== "both") bad.push(`${id}: workspace ${a.ws}`);
      }
      expectNew(bad.length === 0, `${PART_B[3]} (${KEYS_50C.length} keys${bad.length ? `; ${bad.slice(0, 5).join("; ")}` : ""})`);
    }
    {
      const bad = keyClashes();
      expectNew(bad.length === 0, `${PART_B[4]} (${bad.length ? bad.slice(0, 5).join("; ") : "none shared"})`);
    }
    // ---------- the spy table: every key of every action, in six setups ----------
    {
      const fired = [];
      const runs = new Map();
      for (const a of ACTIONS) {
        runs.set(a.id, a.run);
        a.run = () => fired.push(a.id);
      }
      const setups = [
        { name: "Display", ws: "display", ctx: "" },
        { name: "Register", ws: "register", ctx: "" },
        { name: "Register, Move on", ws: "register", ctx: "move" },
        { name: "Register, landmark tool", ws: "register", ctx: "landmark" },
        { name: "Display, Colour menu", ws: "display", ctx: "colour" },
        { name: "Register, Colour menu", ws: "register", ctx: "colour" },
      ];
      const lines = [];
      try {
        for (const S of setups) {
          const bad = [];
          let n = 0;
          for (const a of ACTIONS)
            for (const ks of actionKeys(a.id)) {
              const mine = ctxOf(a) === S.ctx;
              // a page action (context "") in a context setup may be covered by the context's own keys: skipped
              if (!mine && ctxOf(a) === "") continue;
              ensureSetup(S);
              fired.length = 0;
              press(ks);
              const want = mine && wsHit(a.ws, S.ws);
              n++;
              if (want && !(fired.length === 1 && fired[0] === a.id)) bad.push(`${ks}: ${a.id} wanted, ran [${fired.join(", ")}]`);
              if (!want && fired.includes(a.id)) bad.push(`${ks}: ${a.id} ran (${a.ws}, "${ctxOf(a)}")`);
            }
          lines.push(`${S.name}: ${n} keys${bad.length ? `, ${bad.length} wrong: ${bad.slice(0, 4).join("; ")}` : ", all right"}`);
          if (bad.length) out(`SPY ${S.name}: ${bad.join(" | ")}`);
        }
      } finally {
        for (const a of ACTIONS) a.run = runs.get(a.id);
        if (radialMenu.open) closeRadialMenu();
      }
      expectNew(lines.every((l) => /all right$/.test(l)), `${PART_B[5]}: ${lines.join(" · ")}`);
      setWorkspaceMode("display");
      pickTool("cross");
      await settle();
    }
    // ---------- D8: the new tool keys ----------
    {
      const bad = [];
      for (const ws of ["display", "register"]) {
        setWorkspaceMode(ws);
        await settle();
        for (const [ks, kws, tool] of KEYS_D8) {
          pickTool("cross");
          await short();
          press(ks);
          await short();
          const want = wsHit(kws, ws) ? tool : "cross";
          if (currentTool() !== want) bad.push(`${ws} ${ks}: ${currentTool()} (want ${want})`);
        }
      }
      // in Register with Move on, E keeps its 5.0c meaning: rotate by a step
      pickTool("move");
      await short();
      const L = alignUI.layer;
      const p0 = JSON.stringify(L.xfm.p);
      press("e");
      await short();
      if (JSON.stringify(L.xfm.p) === p0 || currentTool() !== "move") bad.push("Register, Move on: E did not turn the file");
      setWorkspaceMode("display");
      pickTool("cross");
      await settle();
      expectNew(bad.length === 0, `${PART_B[6]} (${bad.length ? bad.join("; ") : "H D P E O F Shift+F in Display, H D P W R in Register; E turns with Move on"})`);
    }
    // ---------- Settings ▸ Keys: Pan from H to J ----------
    {
      const tab = openKeysTab();
      await settle();
      const body = $("#settingsKeysBody");
      const ok1 = !!tab && shown(body) && !shown($("#settingsBody")) && $$("[data-key-row]").length === ACTIONS.length;
      const okRow = row("tool.pan") && /Pan/.test(row("tool.pan").textContent) && /Display and Register/.test(row("tool.pan").textContent);
      const b = rowAct("tool.pan", "change");
      if (b) b.click();
      await short();
      const okListen = shown(listening()) && /Press the new key/.test(listening().textContent);
      press("j");
      await short();
      const stored = (() => {
        try {
          return JSON.parse(localStorage.getItem("marvin-keys"));
        } catch (e) {
          return null;
        }
      })();
      const okKeys = JSON.stringify(actionKeys("tool.pan")) === '["j"]' && !listening() && /\bJ\b/.test(row("tool.pan").textContent);
      const okStore = !!stored && stored.version === 1 && JSON.stringify(stored.keys) === '{"tool.pan":["j"]}';
      expectNew(ok1 && okRow && okListen && okKeys && okStore, `${PART_B[7]}: the Keys tab (${ok1}), the row (${!!okRow}), the listening box (${okListen}), Pan = ${JSON.stringify(actionKeys("tool.pan"))}, stored ${JSON.stringify(stored)}`);
      closeModal("settingsModal");
      await short();
      pickTool("cross");
      press("j");
      await short();
      const jPicks = currentTool() === "pan";
      pickTool("cross");
      press("h");
      await short();
      const hNothing = currentTool() === "cross";
      press("?");
      await short();
      const sheetRow = $$("#shortcutBody tr").find((tr) => (tr.dataset.keyIds || "").split(" ").includes("tool.pan"));
      const sheetJ = !!sheetRow && sheetRow.querySelector("kbd").textContent === "J";
      closeModal("shortcutModal");
      const tip = $("#tool_pan");
      const tipJ = tip.dataset.key === "J" && /\(J\)$/.test(tip.getAttribute("aria-description") || "");
      const instr = $$('#tabInstructions [data-action], [data-action]').find((k) => k.dataset.action.split(" ").includes("tool.pan"));
      const instrJ = !!instr && instr.textContent === "J";
      expectNew(jPicks && hNothing && sheetJ && tipJ && instrJ, `${PART_B[8]} (J picks Pan ${jPicks}, H nothing ${hNothing}, sheet ${sheetRow ? sheetRow.textContent.trim() : "no row"}, tooltip ${tip.dataset.key} / ${tip.getAttribute("aria-description")}, Instructions ${instr ? instr.textContent : "none"})`);
    }
    // ---------- the question: K is used by … (in Register) ----------
    {
      setWorkspaceMode("register");
      await settle();
      openKeysTab();
      await short();
      const parts = [];
      await changeTo("tool.pan", "k");
      const q1 = askBox();
      const q1ok = !!q1 && /K is used by Landmark/.test(q1.textContent) && ["swap", "replace", "cancel"].every((a) => q1.querySelector(`[data-key-act="${a}"]`));
      parts.push(`question ${q1 ? q1.textContent.replace(/\s+/g, " ").trim() : "none"}`);
      if (q1) q1.querySelector('[data-key-act="cancel"]').click();
      await short();
      const afterCancel = actionKeys("tool.pan").join() === "j" && actionKeys("tool.landmark").join() === "k" && !askBox();
      parts.push(`Cancel ${afterCancel}`);
      await changeTo("tool.pan", "k");
      if (askBox()) askBox().querySelector('[data-key-act="swap"]').click();
      await short();
      const afterSwap = actionKeys("tool.pan").join() === "k" && actionKeys("tool.landmark").join() === "j" && keyClashes().length === 0;
      parts.push(`Swap ${afterSwap} (Pan ${actionKeys("tool.pan")}, Landmark ${actionKeys("tool.landmark")})`);
      await changeTo("tool.measure", "k");
      const q2 = askBox();
      const q2ok = !!q2 && /K is used by Pan/.test(q2.textContent);
      if (q2) q2.querySelector('[data-key-act="replace"]').click();
      await short();
      const afterReplace = actionKeys("tool.measure").join() === "k" && actionKeys("tool.pan").length === 0 && keyClashes().length === 0;
      parts.push(`Replace ${afterReplace} (Measure ${actionKeys("tool.measure")}, Pan ${JSON.stringify(actionKeys("tool.pan"))})`);
      // ↺ on each: back to the defaults (Measure first, so K and H are free again)
      for (const id of ["tool.measure", "tool.pan", "tool.landmark"]) {
        const r = rowAct(id, "reset");
        if (r) r.click();
        await short();
      }
      const back = actionKeys("tool.measure").join() === "d" && actionKeys("tool.pan").join() === "h" && actionKeys("tool.landmark").join() === "k" && !rowAct("tool.pan", "reset");
      parts.push(`↺ ${back}`);
      expectNew(q1ok && afterCancel && afterSwap && q2ok && afterReplace && back && keyClashes().length === 0, `${PART_B[9]}: ${parts.join("; ")}`);
    }
    // ---------- refused keys ----------
    {
      const parts = [];
      rowAct("tool.pan", "change").click();
      await short();
      press("Ctrl+w");
      await short();
      const w = /Ctrl\+W/.test(msgOf("tool.pan")) && /browser/i.test(msgOf("tool.pan")) && !!listening();
      parts.push(`Ctrl+W: ${msgOf("tool.pan")}`);
      press("Tab");
      await short();
      const tab = /Tab/.test(msgOf("tool.pan")) && !!listening();
      parts.push(`Tab: ${msgOf("tool.pan")}`);
      press("F5");
      await short();
      const f5 = /F5/.test(msgOf("tool.pan")) && !!listening();
      key("Control", { ctrlKey: true });
      await short();
      const mod = !!listening() && actionKeys("tool.pan").join() === "h";
      press("Escape");
      await short();
      const esc = !listening() && actionKeys("tool.pan").join() === "h" && isModalOpen("settingsModal");
      parts.push(`F5 ${f5}, Ctrl alone ${mod}, Esc cancels and the dialog stays ${esc}`);
      // the refusal itself, for the browser's keys and Esc
      const refusedAll = ["Ctrl+w", "Ctrl+t", "Ctrl+n", "Ctrl+Tab", "Ctrl+Shift+t", "Ctrl+r", "F5", "F11", "F12", "Escape", "Tab"].every((k) => !!keysRefusal(k, ACTIONS.find((a) => a.id === "tool.pan")));
      expectNew(w && tab && f5 && mod && esc && refusedAll, `${PART_B[10]}: ${parts.join("; ")}; the list refused ${refusedAll}`);
    }
    // ---------- Backspace, "+", ↺ ----------
    {
      const parts = [];
      await changeTo("tool.tag", "Backspace");
      const none = actionKeys("tool.tag").length === 0 && !$("#tool_tag").dataset.key;
      parts.push(`Backspace: Tag point ${JSON.stringify(actionKeys("tool.tag"))}, badge ${$("#tool_tag").dataset.key || "none"}`);
      rowAct("tool.tag", "reset").click();
      await short();
      const back = actionKeys("tool.tag").join() === "p" && $("#tool_tag").dataset.key === "P";
      await changeTo("tool.pan", "u", "add");
      const two = actionKeys("tool.pan").join() === "h,u";
      parts.push(`+: Pan ${actionKeys("tool.pan")}`);
      closeModal("settingsModal");
      setWorkspaceMode("display");
      pickTool("cross");
      press("u");
      await short();
      const uPicks = currentTool() === "pan";
      pickTool("cross");
      openKeysTab();
      await short();
      rowAct("tool.pan", "reset").click();
      await short();
      expectNew(none && back && two && uPicks && actionKeys("tool.pan").join() === "h", `${PART_B[11]}: ${parts.join("; ")}; ↺ ${back}; U picks Pan ${uPicks}`);
    }
    // ---------- kept in the browser ----------
    {
      await changeTo("tool.pan", "j");
      await changeTo("colour.gray", "g");
      const before = allKeys();
      const stored = JSON.parse(localStorage.getItem("marvin-keys") || "null");
      keysLoad();
      const again = allKeys();
      expectNew(before === again && !!stored && JSON.stringify(stored.keys) === '{"tool.pan":["j"],"colour.gray":["g"]}', `${PART_B[12]} (stored ${JSON.stringify(stored)}; the same keymap after reading it again: ${before === again})`);
    }
    // ---------- export, Reset all keys, import ----------
    {
      const changed = allKeys();
      T.lastDownload = null;
      const ex = $('#settingsKeysBody [data-key-act="export"]');
      if (ex) ex.click();
      await short();
      const dl = T.lastDownload;
      const text = dl ? await dl.blob.text() : "";
      let doc = null;
      try {
        doc = JSON.parse(text);
      } catch (e) {}
      const rs = $('#settingsKeysBody [data-key-act="resetall"]');
      if (rs) rs.click();
      await short();
      const reset = allKeys() === defaultKeys() && !rowAct("tool.pan", "reset");
      await keysImportFile(new File([text], "displaypad_keys.json", { type: "application/json" }));
      await short();
      const same = allKeys() === changed;
      // an import with an unknown action and a refused key: listed and skipped, the rest read
      const bad = { app: "MNI DisplayPad", kind: "keys", version: 1, keys: { "no.such": ["y"], "tool.tag": ["Ctrl+w"], "tool.measure": ["y"] } };
      await keysImportFile(new File([JSON.stringify(bad)], "bad_keys.json", { type: "application/json" }));
      await short();
      const t2 = toastText();
      const skipped = actionKeys("tool.measure").join() === "y" && actionKeys("tool.tag").join() === "p" && /no\.such/.test(t2) && /Ctrl\+W/.test(t2);
      expectNew(
        !!dl && dl.name === "marvin_keys.json" && !!doc && doc.version === 1 && doc.kind === "keys" && reset && same && skipped,
        `${PART_B[13]} (file ${dl ? dl.name : "none"}, version ${doc && doc.version}, reset to the defaults ${reset}, same keymap after import ${same}; bad file: ${t2.slice(0, 120)})`,
      );
      rs && rs.click();
      await short();
    }
    // ---------- a damaged storage value ----------
    {
      const n0 = events().filter((e) => /^keys-/.test(e.type)).length;
      localStorage.setItem("marvin-keys", "{this is not JSON");
      keysLoad();
      const n1 = events().filter((e) => /^keys-/.test(e.type)).length;
      const defaults = allKeys() === defaultKeys();
      // an entry no longer valid (an action that is gone): skipped with one line, the others read
      localStorage.setItem("marvin-keys", JSON.stringify({ version: 1, keys: { "tool.pan": ["j"], "no.longer": ["u"] } }));
      keysLoad();
      const n2 = events().filter((e) => /^keys-/.test(e.type)).length;
      const pan = actionKeys("tool.pan").join() === "j";
      expectNew(defaults && n1 === n0 + 1 && pan && n2 === n1 + 1, `${PART_B[14]} (defaults ${defaults}, event-log lines ${n0} → ${n1}; one entry gone: Pan ${actionKeys("tool.pan")}, lines → ${n2})`);
      localStorage.removeItem("marvin-keys");
      keysLoad();
    }
    // ---------- the Colour menu's D and the tool D ----------
    {
      await changeTo("colour.gray", "g");
      const sep = actionKeys("colour.gray").join() === "g" && actionKeys("tool.measure").join() === "d" && !askBox();
      closeModal("settingsModal");
      setWorkspaceMode("display");
      selectLayer(A);
      changeLUT("hot", true);
      key(" ", { code: "Space" });
      key("d");
      await short();
      const keyOnItem = $$("#radialMenu .dp-radial-item").find((b) => /Gray scale/.test(b.textContent));
      const shows = !!keyOnItem && keyOnItem.querySelector(".dp-radial-key").textContent === "G";
      key("g");
      await short();
      const picks = state.lutName === "gray" && !radialMenu.open;
      pickTool("cross");
      key("d");
      await short();
      const toolD = currentTool() === "ruler";
      pickTool("cross");
      expectNew(sep && shows && picks && toolD, `${PART_B[15]} (no question ${sep}, the menu shows G ${shows}, G picks gray ${picks}, D still Measure ${toolD})`);
      openKeysTab();
      await short();
      rowAct("colour.gray", "reset").click();
      await short();
    }
    // ---------- the hint pill, the radial menu, the menus of a view ----------
    {
      await changeTo("tool.landmark", "u");
      await changeTo("view.fit", "y");
      closeModal("settingsModal");
      setWorkspaceMode("register");
      await settle();
      pickTool("landmark");
      await short();
      updateHint();
      const hint = $("#hintLine").textContent;
      const hintU = /U: Crosshair/.test(hint) && !/K: Crosshair/.test(hint);
      press("u");
      await short();
      const uBack = currentTool() === "cross";
      setWorkspaceMode("display");
      pickTool("cross");
      await settle();
      const items = viewMenuItems(2).filter(Boolean);
      const fit = items.find((it) => /Fit the picture/.test(it.label || ""));
      const menuY = !!fit && fit.key === "Y";
      expectNew(hintU && uBack && menuY, `${PART_B[16]} (hint "${hint.slice(0, 160)}", U back to the crosshair ${uBack}, view menu "Fit the picture" key ${fit && fit.key})`);
      openKeysTab();
      await short();
      for (const id of ["tool.landmark", "view.fit"]) {
        const r = rowAct(id, "reset");
        if (r) r.click();
        await short();
      }
    }
    // ---------- search and the no-keyboard note ----------
    {
      const s = $("[data-keys-search]");
      if (s) {
        s.value = "lasso";
        s.dispatchEvent(new Event("input", { bubbles: true }));
      }
      await short();
      const shownRows = $$("[data-key-row]").filter((r) => shown(r));
      const found = !!s && shownRows.length >= 1 && shownRows.every((r) => /lasso/i.test(r.textContent)) && shownRows.some((r) => r.dataset.keyRow === "tool.lasso");
      if (s) {
        s.value = "";
        s.dispatchEvent(new Event("input", { bubbles: true }));
      }
      await short();
      const all = $$("[data-key-row]").filter((r) => shown(r)).length === ACTIONS.length;
      const orig = window.keysNoKeyboard;
      window.keysNoKeyboard = () => true;
      renderKeysSettings();
      const kb = $("#settingsKeysBody").textContent;
      const note = /Changing keys needs a keyboard/.test(kb) && !!$('#settingsKeysBody [data-key-act="resetall"]') && !!$('#settingsKeysBody [data-key-act="import"]');
      window.keysNoKeyboard = orig;
      renderKeysSettings();
      expectNew(found && all && note, `${PART_B[17]} ("lasso": ${shownRows.length} rows, ${found}; all rows again ${all}; the note with reset and import ${note})`);
    }
    closeModal("settingsModal");
    // the end: every key back to its default, nothing left in the browser
    keysResetAll(true);
    expect(allKeys() === defaultKeys() && localStorage.getItem("marvin-keys") === null, "after the suite every key is back to its default and nothing is stored");
  }

  // ======================================================================================
  T.v50dkeys = async (arg) => {
    stubDialogs();
    dpSettings.viewGrid = "auto"; // the 5.0 default (the runner sets the 4.6 values for the older suites)
    regUI.layout = "columns";
    const [A, B] = await openVols(["rA.nii.gz", "rB.nii.gz"]);
    selectLayer(A);
    await newSeg("keys_seg");
    await settle();
    if (arg === "shot") {
      // Settings ▸ Keys with the question "K is used by Landmark …" (synthetic files only)
      openKeysTab();
      await short();
      await changeTo("tool.pan", "k");
      out("KEYSHOT settings ready");
      return;
    }
    if (arg === "sheet") {
      setWorkspaceMode("display");
      key("?", { shiftKey: true });
      await settle();
      out("KEYSHOT sheet ready");
      return;
    }
    await partA(A, B);
    await partB(A, B);
  };
})();
