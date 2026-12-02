      /*************************************************************************
       * 35. KEYS: ONE TABLE OF ACTIONS AND THE USER'S OWN KEYS (Settings ▸ Keys)
       *************************************************************************/
      // v5.0d (stage D, WP1d): every action can be given a key of the user's choice.
      //
      // Up to 5.0c the keys were written into the `if` and `switch` lines of handleGlobalKeydown
      // (05_input.js), the Colour page of the radial menu (07_menu.js) and the Register move keys
      // (14_align.js), and the keyboard sheet was a second, hand-written list. Now:
      //
      //   ACTIONS   one table; each entry = { id, name, group, ws, keys, run, context, phase, prevent }
      //             id       stays the same in later versions (the storage and the export files use it)
      //             name     plain words (the Keys tab, the keyboard sheet, the "is used by" question)
      //             group    a heading of the Keys tab (KEY_GROUPS)
      //             ws       "display", "register" or "both": the workspace where the key acts
      //             keys     the DEFAULT keys as key strings (see keyString); never changed at run time
      //             run(e)   what the 5.0c `if` / `switch` line did (e = the keydown event)
      //             context  "" = the page (default); "move" = Move or Rotate is on in Register (the
      //                      Transform panel's drag modes); "landmark" = the landmark tool is on;
      //                      "colour" = the radial menu's Colour page is open. A key of a context acts
      //                      only there and wins over the same key of the page (as in 5.0c: with Move on
      //                      the arrows move the file instead of the slice); keys of different contexts
      //                      never conflict, so the Colour menu may reuse tool letters (D13).
      //             phase    "always" = a Ctrl key that also works with a dialog open (Undo, Redo, Save
      //                      a version, Open: 5.0c's "shortcuts that work everywhere"); "sheet" = the
      //                      keyboard-sheet key (it also closes the sheet, which is a dialog); none = the
      //                      normal keys (only when no dialog, no Instructions tab and no text field)
      //             prevent  true = the browser's own use of the key is stopped (5.0c did that for Space,
      //                      ?, + − = _, the arrows and the Ctrl keys; letters and digits it left alone)
      //
      //   keysUser  his changes only: { <action id>: [key strings] } (an empty list = "no key"); kept in
      //             the browser under KEYS_STORAGE_KEY as { version: 1, keys: keysUser }, so an action
      //             added in a later version keeps its default key. Not in project.json: keys belong to
      //             the person, not to the data.
      //   keysMap   the keys in use, per action (keysRebuild): his keys where he changed them, else the
      //             defaults minus any default key that one of his changed actions now holds in the same
      //             context and workspace (his choice wins over a default).
      //
      // One key, one action per workspace and context: Settings ▸ Keys asks "Swap / Replace / Cancel" when
      // a new key is already used. Refused keys (KEYS_REFUSED): Esc (always "close and cancel"), Tab, and
      // the keys the browser keeps. Every place that shows a key reads keysMap: the keyboard sheet
      // (KEY_SHEET in 20_ui50.js), the tooltips and aria-descriptions of the buttons with a
      // data-key-action (keysApplyToPage), the Instructions' <kbd data-action>, the radial menu's
      // Colour page, the menus of a view and of a file, the hint pill and the X / N / K toasts.
      // Mouse, touch and Pencil gestures are not keys and stay as they are (D13).

      // the browser storage key (only his changes; see keysSave)
      const KEYS_STORAGE_KEY = "marvin-keys"; // MARVIN 1.0: was "mni-displaypad-keys" (copied once, 00a_storage_names.js)
      // the headings of the Keys tab, in this order
      const KEY_GROUPS = ["Tools", "Views and slices", "Labels", "Files", "Register", "Undo and versions", "Dialogs and menus", "Colour menu"];
      // the words for an action's workspace (the Keys tab and the "is used by" question)
      const KEY_WS_TEXT = { display: "Display", register: "Register", both: "Display and Register" };

      // ---------- the helpers the actions call ----------
      // The step of a slice, nudge or turn key: 10 when Shift is held AND written in the key string
      // (letters and named keys: Shift + ↑, Shift + Q), else 1. "+" and "_" need Shift on most keyboards,
      // so their Shift is not a "×10" (5.0c: + and − always stepped by one slice).
      function keyStepSize(e) {
        if (!e || !e.shiftKey) return 1;
        return keyString(e).includes("Shift+") ? 10 : 1;
      }
      // One slice step of the active view: in the Register columns the view last clicked or scrolled
      // (regStepSlice, 24_register.js; false when no column view is active), else the active view of
      // Display (stepSlice, 05_input.js)
      function keysSliceStep(d) {
        if (typeof regActive === "function" && regActive() && regStepSlice(d)) return;
        stepSlice(state.activeAxis ?? 2, d);
      }
      // A tool picked by its key (D8): the toast names the tool (Move / Rotate / Landmark say it
      // themselves in alignSetMode, 14_align.js)
      function keysPickTool(tool) {
        if ((tool === "move" || tool === "rotate") && !layers.length) return showToast("Open two volumes first");
        pickTool(tool, { toast: tool !== "move" && tool !== "rotate" });
      }
      // The Register column of the selected volume (else of the moving one) one place left or right
      // (regMoveColumn, 24_register.js: the Files list follows). No default key (plan, WP1 / WP1d).
      function keysMoveColumn(delta) {
        if (typeof regActive !== "function" || !regActive()) return showToast("Moving a column needs Register with the volumes in columns");
        const cols = regVolumes();
        const L = cols.includes(selectedLayer) ? selectedLayer : regMoving();
        if (!L) return showToast("Open two volumes first");
        regMoveColumn(L, delta);
      }
      // A Colour-page item of the radial menu (07_menu.js RADIAL_MENUS.colour, found by its id):
      // radialActivate closes the menu and runs the item, as a click on it does
      function keysRadialColour(id) {
        const item = RADIAL_MENUS.colour.items.find((it) => it.id === id);
        if (item) radialActivate(item);
      }

      // ---------- the table of actions ----------
      // Every 5.0c key is here with its 5.0c meaning (the 5.0c line is named where it helps); the new
      // tool keys of D8 (H D P E O F Shift+F W R); "Move column left / right" without a default key.
      const ACTIONS = [
        // Tools (D8: the first letter of the tool's plain name when free; O for lasso because L opens
        // Files; W for move because M shows the rulers, and W sits beside Q, E, R)
        { id: "tool.crosshairToggle", name: "Crosshair ↔ the last tool", group: "Tools", ws: "both", keys: ["n"], run: () => toggleCrosshairTool() },
        { id: "tool.pan", name: "Pan and zoom", group: "Tools", ws: "both", keys: ["h"], run: () => keysPickTool("pan") },
        { id: "tool.measure", name: "Measure (ruler)", group: "Tools", ws: "both", keys: ["d"], run: () => keysPickTool("ruler") },
        { id: "tool.tag", name: "Tag point", group: "Tools", ws: "both", keys: ["p"], run: () => keysPickTool("tag") },
        { id: "tool.brushEraser", name: "Brush ↔ Eraser", group: "Tools", ws: "both", keys: ["x"], run: () => toggleBrushEraser() },
        { id: "tool.erase", name: "Eraser", group: "Tools", ws: "display", keys: ["e"], run: () => keysPickTool("erase") },
        { id: "tool.lasso", name: "Lasso (fill a drawn outline)", group: "Tools", ws: "display", keys: ["o"], run: () => keysPickTool("poly") },
        { id: "tool.fill2d", name: "Fill slice", group: "Tools", ws: "display", keys: ["f"], run: () => keysPickTool("fill2d") },
        { id: "tool.fill3d", name: "Fill 3D", group: "Tools", ws: "display", keys: ["Shift+f"], run: () => keysPickTool("fill3d") },
        { id: "tool.move", name: "Move file", group: "Tools", ws: "register", keys: ["w"], run: () => keysPickTool("move") },
        { id: "tool.rotate", name: "Rotate file", group: "Tools", ws: "register", keys: ["r"], run: () => keysPickTool("rotate") },
        {
          id: "tool.landmark",
          name: "Landmark ↔ Crosshair",
          group: "Tools",
          ws: "both",
          keys: ["k"],
          // 5.0c "case k" (v5.0 stage B): the landmark tool of Register, again: the Crosshair
          run: () => {
            if (!layers.length) return showToast("Open two volumes first");
            pickTool(currentTool() === "landmark" ? "cross" : "landmark");
          },
        },
        { id: "brush.dual", name: "Brush: sphere ↔ 1 voxel", group: "Tools", ws: "both", keys: ["Ctrl+b"], prevent: true, run: () => toggleDualBrush() },
        // Views and slices (5.0c: ↑ ↓ with Shift = 10, + = − _ by one slice)
        { id: "view.sliceNext", name: "Next slice of the active view (Shift + arrow: 10)", group: "Views and slices", ws: "both", keys: ["ArrowUp", "+", "="], prevent: true, run: (e) => keysSliceStep(keyStepSize(e)) },
        { id: "view.slicePrev", name: "Previous slice of the active view (Shift + arrow: 10)", group: "Views and slices", ws: "both", keys: ["ArrowDown", "-", "_"], prevent: true, run: (e) => keysSliceStep(-keyStepSize(e)) },
        { id: "view.fit", name: "Fit the picture in the active view", group: "Views and slices", ws: "both", keys: ["0"], run: () => resetViewZoom(state.activeAxis ?? 2) },
        { id: "view.rulers", name: "Millimetre rulers", group: "Views and slices", ws: "both", keys: ["m", "F10"], run: () => toggleRulers() },
        { id: "view.underTransparent", name: "Values below the minimum: transparent or solid", group: "Views and slices", ws: "both", keys: ["z"], run: () => toggleUnderTransparent() },
        { id: "view.clean", name: "Clean view (hide or restore all viewer bars, sliders, crosshairs and letters)", group: "Views and slices", ws: "both", keys: ["Shift+h"], run: () => toggleCleanView() },
        { id: "view.autoRotate3D", name: "Turn the 3D view slowly", group: "Views and slices", ws: "both", keys: ["a"], run: () => toggleAutoRotate3D() },
        // Labels (5.0c: 1 … 9 = the quick-bar slots, [ ] = previous / next label)
        { id: "seg.toggleShow", name: "Show or hide the segmentation", group: "Labels", ws: "both", keys: ["b"], run: () => toggleShowLabels() },
        { id: "label.slot1", name: "Label of quick-bar slot 1", group: "Labels", ws: "both", keys: ["1"], run: () => chooseQuickBarSlot(0) },
        { id: "label.slot2", name: "Label of quick-bar slot 2", group: "Labels", ws: "both", keys: ["2"], run: () => chooseQuickBarSlot(1) },
        { id: "label.slot3", name: "Label of quick-bar slot 3", group: "Labels", ws: "both", keys: ["3"], run: () => chooseQuickBarSlot(2) },
        { id: "label.slot4", name: "Label of quick-bar slot 4", group: "Labels", ws: "both", keys: ["4"], run: () => chooseQuickBarSlot(3) },
        { id: "label.slot5", name: "Label of quick-bar slot 5", group: "Labels", ws: "both", keys: ["5"], run: () => chooseQuickBarSlot(4) },
        { id: "label.slot6", name: "Label of quick-bar slot 6", group: "Labels", ws: "both", keys: ["6"], run: () => chooseQuickBarSlot(5) },
        { id: "label.slot7", name: "Label of quick-bar slot 7", group: "Labels", ws: "both", keys: ["7"], run: () => chooseQuickBarSlot(6) },
        { id: "label.slot8", name: "Label of quick-bar slot 8", group: "Labels", ws: "both", keys: ["8"], run: () => chooseQuickBarSlot(7) },
        { id: "label.slot9", name: "Label of quick-bar slot 9", group: "Labels", ws: "both", keys: ["9"], run: () => chooseQuickBarSlot(8) },
        { id: "label.prev", name: "Previous label", group: "Labels", ws: "both", keys: ["["], run: () => stepQuickBarLabel(-1) },
        { id: "label.next", name: "Next label", group: "Labels", ws: "both", keys: ["]"], run: () => stepQuickBarLabel(1) },
        { id: "label.surface", name: "3D surface of the active label", group: "Labels", ws: "both", keys: ["g"], run: () => extractActiveLabelIsosurface() },
        // Files
        { id: "file.open", name: "Open files", group: "Files", ws: "both", keys: ["Ctrl+o"], phase: "always", prevent: true, run: () => openFilesDialog() },
        { id: "file.toggleVisible", name: "Show or hide the selected file", group: "Files", ws: "both", keys: ["v"], run: () => toggleSelectedVisibility() },
        { id: "file.checker", name: "Checkerboard of the selected file against the files below", group: "Files", ws: "both", keys: ["c"], run: () => toggleChecker() },
        { id: "file.header", name: "Header of the view-grid volume", group: "Files", ws: "both", keys: ["i"], run: () => toggleHeaderModal() },
        { id: "panel.files", name: "Files section of the left bar", group: "Files", ws: "both", keys: ["l"], run: () => toggleLayersPanel() },
        // Register
        {
          id: "ws.toggle",
          name: "Switch between Display and Register",
          group: "Register",
          ws: "both",
          keys: ["t"],
          run: () => {
            if (!layers.length) return showToast("Open a volume first");
            toggleWorkspaceMode();
          },
        },
        { id: "reg.columnLeft", name: "Column of the selected volume one place left", group: "Register", ws: "register", keys: [], run: () => keysMoveColumn(-1) },
        { id: "reg.columnRight", name: "Column of the selected volume one place right", group: "Register", ws: "register", keys: [], run: () => keysMoveColumn(1) },
        // the Transform panel's Move / Rotate keys (5.0c alignHandleKey, 14_align.js): [right, down,
        // through the slices] in steps of the panel's step (Shift ×10), in the active view
        { id: "reg.nudgeLeft", name: "Move the file left (Move or Rotate on)", group: "Register", ws: "register", context: "move", keys: ["ArrowLeft"], prevent: true, run: (e) => alignKeyNudge(e, [-1, 0, 0]) },
        { id: "reg.nudgeRight", name: "Move the file right (Move or Rotate on)", group: "Register", ws: "register", context: "move", keys: ["ArrowRight"], prevent: true, run: (e) => alignKeyNudge(e, [1, 0, 0]) },
        { id: "reg.nudgeUp", name: "Move the file up (Move or Rotate on)", group: "Register", ws: "register", context: "move", keys: ["ArrowUp"], prevent: true, run: (e) => alignKeyNudge(e, [0, -1, 0]) },
        { id: "reg.nudgeDown", name: "Move the file down (Move or Rotate on)", group: "Register", ws: "register", context: "move", keys: ["ArrowDown"], prevent: true, run: (e) => alignKeyNudge(e, [0, 1, 0]) },
        { id: "reg.nudgeAlongPlus", name: "Move the file through the slices, forward (Move or Rotate on)", group: "Register", ws: "register", context: "move", keys: ["PageUp"], prevent: true, run: (e) => alignKeyNudge(e, [0, 0, 1]) },
        { id: "reg.nudgeAlongMinus", name: "Move the file through the slices, back (Move or Rotate on)", group: "Register", ws: "register", context: "move", keys: ["PageDown"], prevent: true, run: (e) => alignKeyNudge(e, [0, 0, -1]) },
        { id: "reg.spinMinus", name: "Turn the file by a step, one way (Move or Rotate on)", group: "Register", ws: "register", context: "move", keys: ["q"], prevent: true, run: (e) => alignKeySpin(e, -1) },
        { id: "reg.spinPlus", name: "Turn the file by a step, the other way (Move or Rotate on)", group: "Register", ws: "register", context: "move", keys: ["e"], prevent: true, run: (e) => alignKeySpin(e, 1) },
        { id: "lm.deleteActive", name: "Remove the selected landmark (landmark tool on)", group: "Register", ws: "register", context: "landmark", keys: ["Delete", "Backspace"], prevent: true, run: () => lmDeleteActive() },
        // Undo and versions (5.0c: these work with a dialog open; on a Mac Ctrl+Y is not redo)
        { id: "edit.undo", name: "Undo the last step", group: "Undo and versions", ws: "both", keys: ["Ctrl+z"], phase: "always", prevent: true, run: () => recGlobalUndo() },
        { id: "edit.redo", name: "Redo", group: "Undo and versions", ws: "both", keys: IS_APPLE ? ["Ctrl+Shift+z"] : ["Ctrl+y", "Ctrl+Shift+z"], phase: "always", prevent: true, run: () => recGlobalRedo() },
        { id: "file.saveVersion", name: "Save a named version", group: "Undo and versions", ws: "both", keys: ["Ctrl+s"], phase: "always", prevent: true, run: () => History.promptSaveVersion() },
        // Dialogs and menus
        {
          id: "menu.main",
          name: "Main menu (every command)",
          group: "Dialogs and menus",
          ws: "both",
          keys: ["Space"],
          prevent: true,
          // a key held down repeats: the menu opens once (5.0c)
          run: (e) => {
            if (!e || !e.repeat) toggleRadialMenu();
          },
        },
        // v5.0d (stage D, WP6, plan 5.6.1): "\\" hides and shows the dock of pinned cards (34_canvasplus.js);
        // the pins are kept. Not in 5.0c (the key did nothing there).
        { id: "layout.dock", name: "Hide or show the pinned cards", group: "Dialogs and menus", ws: "both", keys: ["\\"], prevent: true, run: () => dpcToggleDock() },
        {
          id: "help.sheet",
          name: "Keyboard sheet",
          group: "Dialogs and menus",
          ws: "both",
          keys: ["?"],
          phase: "sheet",
          prevent: true,
          run: () => {
            if (isModalOpen("shortcutModal")) closeModal("shortcutModal");
            else if (!anyModalOpen()) openShortcutSheet();
          },
        },
        // Colour menu: the radial menu's Colour page (Space ▸ D); only while that page is open
        { id: "colour.gray", name: "Gray scale", group: "Colour menu", ws: "both", context: "colour", keys: ["d"], run: () => keysRadialColour("colour.gray") },
        { id: "colour.hot", name: "Hot metal", group: "Colour menu", ws: "both", context: "colour", keys: ["f"], run: () => keysRadialColour("colour.hot") },
        { id: "colour.spectral", name: "Spectral", group: "Colour menu", ws: "both", context: "colour", keys: ["s"], run: () => keysRadialColour("colour.spectral") },
        { id: "colour.red", name: "Red", group: "Colour menu", ws: "both", context: "colour", keys: ["e"], run: () => keysRadialColour("colour.red") },
        { id: "colour.green", name: "Green", group: "Colour menu", ws: "both", context: "colour", keys: ["r"], run: () => keysRadialColour("colour.green") },
        { id: "colour.blue", name: "Blue", group: "Colour menu", ws: "both", context: "colour", keys: ["t"], run: () => keysRadialColour("colour.blue") },
        { id: "colour.auto", name: "Auto window 2–98 %", group: "Colour menu", ws: "both", context: "colour", keys: ["a"], run: () => keysRadialColour("colour.auto") },
        { id: "colour.invert", name: "Invert the colour map", group: "Colour menu", ws: "both", context: "colour", keys: ["i"], run: () => keysRadialColour("colour.invert") },
        { id: "colour.more", name: "More palettes…", group: "Colour menu", ws: "both", context: "colour", keys: ["m"], run: () => keysRadialColour("colour.more") },
      ];
      // id → action (the storage, the import and the readers look actions up by id)
      const ACTIONS_BY_ID = new Map(ACTIONS.map((a) => [a.id, a]));
      // DEBUG CHECK (in the console): ACTIONS.length (63 in 5.0d), ACTIONS_BY_ID.size (the same: ids are unique)

      // ---------- key strings ----------
      // The names of the modifier keys: pressed alone they make no key string
      const KEY_MODIFIER_NAMES = ["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock", "OS", "Hyper", "Super", "Fn"];
      // A keydown event → its key string: the modifiers in the order Ctrl, Alt, Shift, then the key.
      //   letters in lower case, with Shift written out:      "a", "Shift+a", "Ctrl+Shift+z"
      //   other printed characters as typed, without Shift:   "?", "+", "_", "1", "["
      //   named keys by their name, with Shift written out:   "ArrowUp", "Shift+ArrowUp", "F10", "Delete"
      //   the space bar:                                      "Space"
      //   ⌘ (metaKey) counts as Ctrl, as 5.0c's `mod` did; with Ctrl or Alt the letter or digit comes from
      //   e.code (KeyA, Digit1), because a Mac's Alt + A types "å".
      //   a modifier alone, a dead key (accents) or an unknown key: "" (no key)
      function keyString(e) {
        const raw = e.key || "";
        if (!raw || raw === "Dead" || raw === "Unidentified" || raw === "Process" || KEY_MODIFIER_NAMES.includes(raw)) return "";
        const ctrl = !!(e.ctrlKey || e.metaKey);
        const alt = !!e.altKey;
        let shift = !!e.shiftKey;
        const code = e.code || "";
        let base = raw;
        if (raw === " " || code === "Space") base = "Space";
        else if (raw.length === 1) {
          const lower = raw.toLowerCase();
          if (/^[a-z]$/.test(lower)) base = lower;
          else if ((ctrl || alt) && /^Key[A-Z]$/.test(code)) base = code.slice(3).toLowerCase();
          else if ((ctrl || alt) && /^Digit[0-9]$/.test(code)) base = code.slice(5);
          else {
            // a printed character: Shift is part of it ("?" is Shift + / on a US keyboard)
            base = raw;
            shift = false;
          }
        }
        return `${ctrl ? "Ctrl+" : ""}${alt ? "Alt+" : ""}${shift ? "Shift+" : ""}${base}`;
      }
      // A key string → its parts. The prefixes are taken off in the order Ctrl, Alt, Shift, and only when
      // something follows them, so "Ctrl++" = Ctrl with the key "+" and "+" alone = the key "+".
      function keyParse(ks) {
        let rest = String(ks || "");
        const out = { ctrl: false, alt: false, shift: false, base: "" };
        for (const [word, field] of [
          ["Ctrl+", "ctrl"],
          ["Alt+", "alt"],
          ["Shift+", "shift"],
        ]) {
          if (rest.startsWith(word) && rest.length > word.length) {
            out[field] = true;
            rest = rest.slice(word.length);
          }
        }
        out.base = rest;
        return out;
      }
      // A key string written by hand (an import file, the plan's "Shift+F", "Ctrl+Z") → the form of
      // keyString ("Shift+f", "Ctrl+z"); "" when it is not a key. Modifier words in any letter case.
      function keyNormalize(text) {
        let rest = String(text || "").trim();
        const mods = { ctrl: false, alt: false, shift: false };
        for (;;) {
          const m = /^(ctrl|cmd|alt|option|shift)\+(.+)$/i.exec(rest);
          if (!m) break;
          const w = m[1].toLowerCase();
          mods[w === "cmd" ? "ctrl" : w === "option" ? "alt" : w] = true;
          rest = m[2];
        }
        let base = rest;
        if (!base) return "";
        if (/^space$/i.test(base)) base = "Space";
        else if (/^esc$/i.test(base)) base = "Escape";
        else if (base.length === 1) {
          if (/^[a-z]$/i.test(base)) base = base.toLowerCase();
          else mods.shift = mods.shift && (mods.ctrl || mods.alt) && /^[0-9]$/.test(base);
        } else if (!/^[A-Z][A-Za-z0-9]*$/.test(base)) return "";
        return `${mods.ctrl ? "Ctrl+" : ""}${mods.alt ? "Alt+" : ""}${mods.shift ? "Shift+" : ""}${base}`;
      }
      // The words of a named key on screen (the rest is shown as it is)
      const KEY_BASE_LABELS = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Escape: "Esc", "-": "−" };
      // A key string → its label: "Ctrl+Shift+Z", "Shift+F", "↑", "Space", "?". The Mac's ⌘ is put in by
      // shortcutKeyText (20_ui50.js) where a label is shown.
      function keyLabel(ks) {
        const p = keyParse(ks);
        if (!p.base) return "";
        const base = KEY_BASE_LABELS[p.base] || (p.base.length === 1 ? p.base.toUpperCase() : p.base);
        return `${p.ctrl ? "Ctrl+" : ""}${p.alt ? "Alt+" : ""}${p.shift ? "Shift+" : ""}${base}`;
      }

      // ---------- his keys and the keys in use ----------
      // keysUser: his changes ({ id: [key strings] }); keysMap: the keys in use per action (keysRebuild)
      let keysUser = {};
      let keysMap = {};
      // Do two actions compete for the same keys? Only in the same context and in a workspace they share
      // ("both" shares with either).
      function keysWsHit(a, b) {
        return a === "both" || b === "both" || a === b;
      }
      function keysSameScope(a, b) {
        return (a.context || "") === (b.context || "") && keysWsHit(a.ws, b.ws);
      }
      // keysMap from keysUser: his keys where he changed an action, else the defaults minus the default
      // keys one of his changed actions now holds in the same scope (his choice wins)
      function keysRebuild() {
        const map = {};
        for (const a of ACTIONS) {
          if (keysUser[a.id]) {
            map[a.id] = keysUser[a.id].slice();
            continue;
          }
          map[a.id] = a.keys.filter((ks) => !ACTIONS.some((b) => b !== a && keysUser[b.id] && keysSameScope(a, b) && keysUser[b.id].includes(ks)));
        }
        keysMap = map;
      }
      // The keys of an action now (a copy; [] = no key). An unknown id gives [].
      function actionKeys(id) {
        return (keysMap[id] || []).slice();
      }
      // Is an action's key set different from its default? (the ↺ button of its row)
      function keysIsChanged(id) {
        const a = ACTIONS_BY_ID.get(id);
        return !!a && actionKeys(id).join(" ") !== a.keys.join(" ");
      }
      // The label of an action's first key ("" = no key): tooltips, menus of a view, the hint pill
      function keyHint(id) {
        const k = actionKeys(id)[0];
        return k ? keyLabel(k) : "";
      }
      // The text of a row of keys (the keyboard sheet, the Instructions): the labels of each action's keys
      // (two spaces between), " / " between actions; `compact` = the 5.0c text of a group of actions,
      // used while every action of the group has its default keys ("↑ ↓  + −", "1 … 9")
      function keysText(ids, compact) {
        if (compact && ids.every((id) => !keysIsChanged(id))) return compact;
        const parts = ids.map((id) => actionKeys(id).map(keyLabel).join("  ")).filter(Boolean);
        return parts.join(" / ");
      }

      // ---------- refused keys ----------
      // The keys a page must not take, each with its sentence (D13): Esc always closes and cancels; Tab
      // moves between the buttons; the browser keeps its tab and window keys whatever the page does.
      const KEYS_REFUSED = {
        Escape: "Esc always closes and cancels; it cannot be given to an action.",
        Tab: "Tab moves between the buttons of the page; choose another key.",
        "Ctrl+w": "the browser keeps it (it closes the tab)",
        "Ctrl+Shift+w": "the browser keeps it (it closes the window)",
        "Ctrl+t": "the browser keeps it (it opens a new tab)",
        "Ctrl+Shift+t": "the browser keeps it (it opens the last closed tab again)",
        "Ctrl+n": "the browser keeps it (it opens a new window)",
        "Ctrl+Shift+n": "the browser keeps it (it opens a private window)",
        "Ctrl+Tab": "the browser keeps it (it shows the next tab)",
        "Ctrl+Shift+Tab": "the browser keeps it (it shows the previous tab)",
        "Ctrl+r": "the browser keeps it (it reloads the page)",
        "Ctrl+Shift+r": "the browser keeps it (it reloads the page)",
        "Ctrl+q": "the browser keeps it (it quits the browser)",
        F5: "the browser keeps it (it reloads the page)",
        F11: "the browser keeps it (full screen)",
        F12: "the browser keeps it (the developer tools)",
      };
      // The sentence why a key cannot be given to the action a ("" = allowed)
      function keysRefusal(ks, a) {
        const p = keyParse(ks);
        if (p.base === "Escape") return KEYS_REFUSED.Escape;
        if (p.base === "Tab" && !p.ctrl && !p.alt) return KEYS_REFUSED.Tab;
        const shown = shortcutKeyText(keyLabel(ks));
        if (KEYS_REFUSED[ks]) return `${shown}: ${KEYS_REFUSED[ks]}; choose another key.`;
        // the Colour page: Space, Backspace and ← move in the radial menu itself (07_menu.js)
        if (a && a.context === "colour" && ["Space", "Backspace", "ArrowLeft"].includes(ks)) return `${shown} closes or goes back in the main menu; choose another key for the Colour menu.`;
        return "";
      }
      // The other action that has the key ks in the scope of the action a (null = none)
      function keysConflict(ks, a) {
        return ACTIONS.find((b) => b !== a && keysSameScope(a, b) && actionKeys(b.id).includes(ks)) || null;
      }

      // ---------- storage, import and export ----------
      // A stored or imported { id: [keys] } → { keys, skipped }: unknown actions, entries that are not
      // lists, keys that are not keys, refused keys and keys an earlier entry already took (same scope)
      // are left out and named in `skipped`. An entry whose keys were all left out keeps the default;
      // an empty list stays "no key". Entries equal to the defaults are dropped (only changes are kept).
      function keysClean(raw) {
        const keys = {};
        const skipped = [];
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { keys, skipped: ["the keys are not a list of actions"] };
        for (const id of Object.keys(raw)) if (!ACTIONS_BY_ID.has(id)) skipped.push(`${id} (no such action in this version)`);
        // in table order, so that of two entries with the same key the earlier one keeps it
        for (const a of ACTIONS) {
          if (!Object.prototype.hasOwnProperty.call(raw, a.id)) continue;
          const list = raw[a.id];
          if (!Array.isArray(list)) {
            skipped.push(`${a.name}: not a list of keys`);
            continue;
          }
          const good = [];
          for (const k of list) {
            const ks = typeof k === "string" ? keyNormalize(k) : "";
            if (!ks) {
              skipped.push(`${a.name}: "${String(k)}" is not a key`);
              continue;
            }
            const why = keysRefusal(ks, a);
            if (why) {
              skipped.push(`${a.name}: ${why}`);
              continue;
            }
            const other = ACTIONS.find((b) => b !== a && keys[b.id] && keysSameScope(a, b) && keys[b.id].includes(ks));
            if (other) {
              skipped.push(`${a.name}: ${shortcutKeyText(keyLabel(ks))} is already given to ${other.name}`);
              continue;
            }
            if (!good.includes(ks)) good.push(ks);
          }
          if (list.length && !good.length) continue;
          if (good.join(" ") !== a.keys.join(" ")) keys[a.id] = good;
        }
        return { keys, skipped };
      }
      // keysUser → browser storage, in table order; nothing changed → the stored value is removed
      function keysSave() {
        const keys = {};
        for (const a of ACTIONS) if (keysUser[a.id]) keys[a.id] = keysUser[a.id];
        try {
          if (!Object.keys(keys).length) localStorage.removeItem(KEYS_STORAGE_KEY);
          else localStorage.setItem(KEYS_STORAGE_KEY, JSON.stringify({ version: 1, keys }));
        } catch (e) {}
      }
      // Browser storage → keysUser (at start-up, in step "keys" of 10_boot.js; the tests call it to read
      // the storage again as after a reload). A value that cannot be read gives the defaults and one
      // event-log line ("keys-damaged"); entries no longer valid are skipped with one line
      // ("keys-skipped"); in both cases the cleaned keys are stored back, so the line is written once.
      function keysLoad() {
        let text = null;
        try {
          text = localStorage.getItem(KEYS_STORAGE_KEY);
        } catch (e) {}
        keysUser = {};
        if (text) {
          let doc = null;
          try {
            doc = JSON.parse(text);
          } catch (e) {}
          if (!doc || typeof doc !== "object" || doc.version !== 1 || !doc.keys || typeof doc.keys !== "object") {
            if (typeof History === "object") History.logEvent({ type: "keys-damaged", note: "the stored keys could not be read; the default keys are used" });
            keysSave();
          } else {
            const clean = keysClean(doc.keys);
            keysUser = clean.keys;
            if (clean.skipped.length) {
              if (typeof History === "object") History.logEvent({ type: "keys-skipped", entries: clean.skipped });
              keysSave();
            }
          }
        }
        keysRebuild();
        keysChanged();
      }
      // His keys as a JSON file (Settings ▸ Keys ▸ Export keys…)
      function keysExport() {
        const keys = {};
        for (const a of ACTIONS) if (keysUser[a.id]) keys[a.id] = keysUser[a.id];
        const doc = { app: "MARVIN", kind: "keys", appVersion: APP_VERSION, saved: new Date().toISOString(), version: 1, keys };
        safeSaveFile(new Blob([JSON.stringify(doc, null, 2) + "\n"], { type: "application/json" }), "marvin_keys.json", {
          title: "Export keyboard shortcuts (.json)",
        }).then((res) => {
          if (res && res.method === "test-stub") showToast("Keys saved as marvin_keys.json");
        });
      }
      // A keys file → his keys (the file replaces them all; actions not in the file get their default).
      // Every entry is checked (keysClean); what is left out is listed in the message.
      async function keysImportFile(file) {
        if (!file) return;
        let doc;
        try {
          doc = JSON.parse(await file.text());
        } catch (e) {
          return showToast(`${file.name}: not a JSON file`);
        }
        if (!doc || doc.kind !== "keys" || !doc.keys || typeof doc.keys !== "object") return showToast(`${file.name}: not a MARVIN keys file`);
        const before = JSON.stringify(keysMap);
        const clean = keysClean(doc.keys);
        keysUser = clean.keys;
        keysRebuild();
        keysSave();
        keysChanged();
        const same = before === JSON.stringify(keysMap);
        showToast(`Keys read from ${file.name}${same ? ": nothing changed" : ""}${clean.skipped.length ? `. Left out: ${clean.skipped.join("; ")}` : ""}`);
      }
      // Every key back to its default (Settings ▸ Keys ▸ Reset all keys; `sure` skips the question)
      function keysResetAll(sure) {
        if (!sure && !confirm("Give every action its default key again?")) return;
        keysUser = {};
        keysRebuild();
        keysSave();
        keysChanged();
      }

      // ---------- changing keys (the Keys tab) ----------
      // His keys for one action; a list equal to the defaults removes his entry
      function keysSetUser(id, keys) {
        const a = ACTIONS_BY_ID.get(id);
        if (keys.join(" ") === a.keys.join(" ")) delete keysUser[id];
        else keysUser[id] = keys.slice();
        keysRebuild();
      }
      // Give the key ks to the action a: "change" = ks is its only key, "add" = one more key
      function keysAssign(a, ks, mode) {
        const now = actionKeys(a.id);
        keysSetUser(a.id, mode === "add" ? now.filter((k) => k !== ks).concat(ks) : [ks]);
      }
      // ↺ on a row: the action's default keys, without those another (changed) action holds now
      function keysResetAction(id) {
        const a = ACTIONS_BY_ID.get(id);
        delete keysUser[id];
        keysRebuild();
        const left = a.keys.filter((k) => !actionKeys(id).includes(k));
        keysUI.msg = left.length ? { id, text: `${left.map((k) => shortcutKeyText(keyLabel(k))).join(", ")}: used by ${left.map((k) => keysConflict(k, a)).filter(Boolean).map((b) => b.name).join(", ")}, so left out` } : null;
        keysSave();
        keysChanged();
      }
      // The state of the Keys tab: listen = { id, mode } while the listening box waits for a key;
      // ask = { id, mode, ks, other } while the "is used by" question is shown; msg = { id, text } under a
      // row; search = the search field's text
      const keysUI = { listen: null, ask: null, msg: null, search: "" };
      // A key pressed while the listening box is open (the capture listener of keysInit)
      function keysListenKey(e) {
        const ks = keyString(e);
        // a modifier alone: wait for the key that goes with it
        if (!ks) return;
        const L = keysUI.listen;
        const a = ACTIONS_BY_ID.get(L.id);
        keysUI.msg = null;
        if (ks === "Escape") {
          keysUI.listen = null;
          return renderKeysSettings();
        }
        if (ks === "Backspace") {
          keysUI.listen = null;
          if (L.mode === "change") {
            keysSetUser(a.id, []);
            keysUI.msg = { id: a.id, text: `${a.name}: no key now (↺ gives the default back)` };
            keysSave();
          }
          return keysChanged();
        }
        const why = keysRefusal(ks, a);
        if (why) {
          keysUI.msg = { id: a.id, text: why };
          return renderKeysSettings();
        }
        keysUI.listen = null;
        const other = keysConflict(ks, a);
        if (other) {
          keysUI.ask = { id: a.id, mode: L.mode, ks, other: other.id };
          return renderKeysSettings();
        }
        keysAssign(a, ks, L.mode);
        keysSave();
        keysChanged();
      }
      // The answer to "K is used by …": swap = the other action gets this action's old keys (those still
      // free), replace = the other action loses the key, cancel = nothing changes
      function keysAnswer(answer) {
        const Q = keysUI.ask;
        keysUI.ask = null;
        if (!Q || answer === "cancel") return renderKeysSettings();
        const a = ACTIONS_BY_ID.get(Q.id);
        const b = ACTIONS_BY_ID.get(Q.other);
        const oldA = actionKeys(a.id);
        const restB = actionKeys(b.id).filter((k) => k !== Q.ks);
        // first take the key from the other action, then give it to this one (no moment with two owners)
        keysSetUser(b.id, restB);
        keysAssign(a, Q.ks, Q.mode);
        if (answer === "swap" && Q.mode === "change") {
          const free = oldA.filter((k) => k !== Q.ks && !restB.includes(k) && !keysConflict(k, b));
          keysSetUser(b.id, restB.concat(free));
        }
        keysSave();
        keysChanged();
      }

      // ---------- readers of the keymap ----------
      // After every change: the buttons' tooltips, the Instructions, the open sheet, menu and tab
      function keysChanged() {
        keysApplyToPage();
        if (typeof isModalOpen === "function" && isModalOpen("shortcutModal")) renderShortcutSheet();
        if (typeof radialMenu === "object" && radialMenu.open) renderRadialMenu();
        if (typeof updateHint === "function") updateHint();
        renderKeysSettings();
      }
      // The buttons with a data-key-action (page.html): data-key = the label of the action's first key
      // (the tooltip shows it, and WP6's badges will), aria-description = the tooltip text plus the key
      // in brackets, as bindUi50 (20_ui50.js) writes it; the Instructions' <kbd data-action="ids">
      // (data-compact = the 5.0c text of a group while its keys are the defaults)
      function keysApplyToPage() {
        for (const el of document.querySelectorAll("[data-key-action]")) {
          const k = keyHint(el.dataset.keyAction);
          if (k) el.dataset.key = k;
          else delete el.dataset.key;
          if (el.dataset.tip) el.setAttribute("aria-description", k ? `${el.dataset.tip} (${shortcutKeyText(k)})` : el.dataset.tip);
        }
        // v5.0d (stage D, WP6): the key badges of the tool rail (34_canvasplus.js) from the same keymap
        if (typeof dpcPaintBadges === "function") dpcPaintBadges();
        for (const el of document.querySelectorAll("kbd[data-action]")) {
          const text = shortcutKeyText(keysText(el.dataset.action.split(" "), el.dataset.compact || "")) || "none";
          if (el.textContent !== text) el.textContent = text;
        }
        // MARVIN 1.3 carryover fix: dynamic Move / Rotate tool tooltips reflecting live key bindings
        const mvBtn = document.getElementById("tool_move");
        if (mvBtn) {
          const nudgeK = shortcutKeyText(keysText(["reg.nudgeLeft", "reg.nudgeRight", "reg.nudgeUp", "reg.nudgeDown"], "Arrows")) || "none";
          const alongK = shortcutKeyText(keysText(["reg.nudgeAlongPlus", "reg.nudgeAlongMinus"], "PageUp / PageDown")) || "none";
          mvBtn.dataset.tip = `Move file: drag on a slice moves the selected file; Shift-drag rotates; ${nudgeK} / ${alongK} nudge`;
          const k = keyHint("tool.move");
          mvBtn.setAttribute("aria-description", k ? `${mvBtn.dataset.tip} (${shortcutKeyText(k)})` : mvBtn.dataset.tip);
        }
        const rtBtn = document.getElementById("tool_rotate");
        if (rtBtn) {
          const spinK = shortcutKeyText(keysText(["reg.spinMinus", "reg.spinPlus"], "Q / E")) || "none";
          rtBtn.dataset.tip = `Rotate file: drag around the crosshair rotates the selected file; ${spinK} rotate by steps`;
          const k = keyHint("tool.rotate");
          rtBtn.setAttribute("aria-description", k ? `${rtBtn.dataset.tip} (${shortcutKeyText(k)})` : rtBtn.dataset.tip);
        }
        if (typeof alignUI === "object" && alignUI.open && typeof renderAlignPanel === "function") renderAlignPanel();
      }

      // ---------- Settings ▸ Keys ----------
      // A touch device without a fine pointer (an iPad on its own): no keyboard can be assumed, so the tab
      // says that changing keys needs one (the Change buttons stay: they work once a keyboard is attached)
      function keysNoKeyboard() {
        const fine = window.matchMedia && window.matchMedia("(pointer: fine)").matches;
        return detectTouchDevice() && !fine;
      }
      // The Keys tab (#settingsKeysBody, page.html): a search field, the groups of KEY_GROUPS with a row per
      // action, then Reset all, Export and Import. Drawn again after every change (keysChanged).
      function renderKeysSettings() {
        const body = document.getElementById("settingsKeysBody");
        if (!body || body.classList.contains("hidden")) return;
        const btn = (act, text, extra = "") => `<button type="button" class="dp-btn" data-key-act="${act}"${extra}>${text}</button>`;
        const rowHtml = (a) => {
          const keys = actionKeys(a.id);
          const chips = keys.length ? keys.map((k) => `<kbd>${escapeHtml(shortcutKeyText(keyLabel(k)))}</kbd>`).join("") : '<span class="dp-key-none">no key</span>';
          const changed = keysIsChanged(a.id);
          const defaults = a.keys.length ? a.keys.map((k) => shortcutKeyText(keyLabel(k))).join(", ") : "no key";
          let extra = "";
          if (keysUI.listen && keysUI.listen.id === a.id)
            extra += `<div class="dp-key-listen" data-key-listen role="status">Press the new key${keysUI.listen.mode === "add" ? " to add" : ""}… Esc cancels${
              keysUI.listen.mode === "change" ? "; Backspace removes the key" : ""
            }. ${btn("cancel-listen", "Cancel")}</div>`;
          if (keysUI.ask && keysUI.ask.id === a.id) {
            const o = ACTIONS_BY_ID.get(keysUI.ask.other);
            extra += `<div class="dp-key-ask" data-key-ask role="group" aria-label="The key is used by another action">${escapeHtml(shortcutKeyText(keyLabel(keysUI.ask.ks)))} is used by ${escapeHtml(o.name)} (${KEY_WS_TEXT[o.ws]}). ${
              keysUI.ask.mode === "change" ? btn("swap", "Swap", ` title="${escapeHtml(o.name)} gets the keys of ${escapeHtml(a.name)}"`) : ""
            }${btn("replace", "Replace", ` title="${escapeHtml(o.name)} loses the key"`)}${btn("cancel", "Cancel")}</div>`;
          }
          const msg = keysUI.msg && keysUI.msg.id === a.id ? escapeHtml(keysUI.msg.text) : "";
          return `<div class="dp-key-row" data-key-row="${a.id}">
            <span class="dp-key-name">${escapeHtml(a.name)}</span>
            <span class="dp-key-ws">${KEY_WS_TEXT[a.ws]}</span>
            <span class="dp-key-chips">${chips}</span>
            <span class="dp-key-btns">${btn("change", "Change", ` aria-label="Change the key of ${escapeHtml(a.name)}"`)}${btn("add", "+", ` title="Add a key" aria-label="Add a key to ${escapeHtml(a.name)}"`)}${
              changed ? btn("reset", "↺", ` title="Back to the default (${escapeHtml(defaults)})" aria-label="Back to the default key of ${escapeHtml(a.name)}"`) : ""
            }</span>
            ${extra}<div class="dp-set-note dp-key-msg" data-key-msg>${msg}</div>
          </div>`;
        };
        const groups = KEY_GROUPS.map((g) => {
          const rows = ACTIONS.filter((a) => a.group === g).map(rowHtml).join("");
          const note = g === "Colour menu" ? '<p class="dp-set-note">Only while the main menu’s Colour page is open (Space ▸ D), so these keys may be the same as tool keys.</p>' : "";
          return `<section class="dp-set-sec" data-keys-group="${g}"><h4>${g}</h4>${note}${rows}</section>`;
        }).join("");
        body.innerHTML = `
          <div class="dp-set-row"><label class="dp-set-label" for="keysSearch">Search</label>
            <input id="keysSearch" type="search" data-keys-search class="dp-set-select dp-keys-search" placeholder="an action or a key" value="${escapeHtml(keysUI.search)}" /></div>
          ${keysNoKeyboard() ? '<p class="dp-set-note dp-keys-nokb">Changing keys needs a keyboard (connect one to the iPad). Reset all keys and Import keys work without one.</p>' : ""}
          <p class="dp-set-note">A key acts in the workspace named on its row. A key already used there asks first: Swap, Replace or Cancel. Esc always closes and cancels; Tab and the browser's own keys (Ctrl+W, Ctrl+T, F5 …) cannot be given.</p>
          ${groups}
          <section class="dp-set-sec dp-set-actions">
            ${btn("export", "Export keys…")}${btn("import", "Import keys…")}${btn("resetall", "Reset all keys", ' title="Every action gets its default key again"')}
            <input id="keysImportFile" type="file" accept=".json,application/json" class="hidden" />
            <span class="dp-set-note">Only your changes are kept, by this browser for this address.</span>
          </section>`;
        keysFilterRows();
        const box = body.querySelector("[data-key-listen]");
        if (box) box.scrollIntoView({ block: "nearest" });
      }
      // The search field: rows whose name, group or key labels contain the text (any letter case); a
      // group with no row left is hidden too
      function keysFilterRows() {
        const body = document.getElementById("settingsKeysBody");
        if (!body) return;
        const q = keysUI.search.trim().toLowerCase();
        for (const sec of body.querySelectorAll("[data-keys-group]")) {
          let any = false;
          for (const row of sec.querySelectorAll("[data-key-row]")) {
            const a = ACTIONS_BY_ID.get(row.dataset.keyRow);
            const words = `${a.name} ${a.group} ${actionKeys(a.id).map(keyLabel).join(" ")}`.toLowerCase();
            const hit = !q || words.includes(q);
            row.classList.toggle("hidden", !hit);
            if (hit) any = true;
          }
          sec.classList.toggle("hidden", !any);
        }
      }
      // Start-up (step "keys" of 10_boot.js, after "settings" and before "interface"): his keys from the
      // browser, the clicks and the search of the Keys tab, and the listener that catches the new key
      function keysInit() {
        const body = document.getElementById("settingsKeysBody");
        if (body) {
          body.addEventListener("click", (e) => {
            const b = e.target.closest("[data-key-act]");
            if (!b) return;
            const act = b.dataset.keyAct;
            const row = b.closest("[data-key-row]");
            const id = row ? row.dataset.keyRow : "";
            if (act === "change" || act === "add") {
              keysUI.listen = { id, mode: act };
              keysUI.ask = null;
              keysUI.msg = null;
              return renderKeysSettings();
            }
            if (act === "cancel-listen") {
              keysUI.listen = null;
              return renderKeysSettings();
            }
            if (act === "reset") return keysResetAction(id);
            if (act === "swap" || act === "replace" || act === "cancel") return keysAnswer(act);
            if (act === "export") return keysExport();
            if (act === "import") return document.getElementById("keysImportFile").click();
            if (act === "resetall") return keysResetAll(false);
          });
          body.addEventListener("input", (e) => {
            if (!e.target.matches("[data-keys-search]")) return;
            keysUI.search = e.target.value;
            keysFilterRows();
          });
          body.addEventListener("change", (e) => {
            if (e.target.id !== "keysImportFile") return;
            keysImportFile(e.target.files && e.target.files[0]);
            e.target.value = "";
          });
        }
        // The listening box takes the next key before anything else (capture phase on window, so the
        // page's shortcuts, the Esc chain and the dialog never see it). Closed Settings: listening stops.
        window.addEventListener(
          "keydown",
          (e) => {
            if (!keysUI.listen) return;
            if (!isModalOpen("settingsModal")) {
              keysUI.listen = null;
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            keysListenKey(e);
          },
          true,
        );
        keysLoad();
      }

      // ---------- the key handler's look-up ----------
      // The key strings to look for, in order: the key as pressed; with Shift held, the same key without
      // Shift (5.0c read letters in lower case and used Shift + arrow as the 10-step of the same key);
      // with modifiers on the space bar, Space alone (5.0c opened the menu with any modifier).
      function keysCandidates(e) {
        const ks = keyString(e);
        if (!ks) return [];
        const list = [ks];
        if (ks.includes("Shift+")) list.push(ks.replace("Shift+", ""));
        if (ks !== "Space" && keyParse(ks).base === "Space") list.push("Space");
        return list;
      }
      // The action of a key event in a context ("" = the page) and, when given, a phase, for the
      // workspace shown now (null = none). A context of its own (move, landmark, colour) is asked by its
      // caller only while it is on (05_input.js, 07_menu.js, 14_align.js).
      function keysFind(e, context = "", phase = null) {
        const ws = typeof ui50 === "object" && ui50.ws === "register" ? "register" : "display";
        for (const ks of keysCandidates(e)) {
          for (const a of ACTIONS) {
            if ((a.context || "") !== context) continue;
            if (phase && a.phase !== phase) continue;
            if (!keysWsHit(a.ws, ws)) continue;
            if ((keysMap[a.id] || []).includes(ks)) return a;
          }
        }
        return null;
      }
      // Run an action for a key event: the browser's own use of the key is stopped when the action asks
      // for it, for Ctrl and Alt keys and for named keys (arrows, F10, Delete, Space …); letters, digits
      // and [ ] are left alone, as in 5.0c (the 4.5 checks rely on X not being stopped)
      function keysRun(a, e) {
        const p = keyParse(keyString(e));
        if (a.prevent || p.ctrl || p.alt || p.base.length > 1) e.preventDefault();
        a.run(e);
      }
      // the keymap at load: the defaults (keysLoad reads his keys in step "keys" of the start-up)
      keysRebuild();
