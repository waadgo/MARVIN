      /*************************************************************************
       * 23. v5.0 INTERFACE: workspaces, tool strip, hint line, start screen, Help,
       *     menus on views / files / tag points, large view, Touch and Mouse layouts
       *************************************************************************/
      // Two workspaces share the open files: Display (look, segment, 3D) and Register (the
      // Transform tools in stage A). One tool strip with one active tool: the crosshair and
      // pan are tools like the brush. Internally the v4 state stays: state.interactionMode
      // "nav" = Crosshair or Pan & zoom (ui50.navTool), "paint" = state.activeTool, and in
      // Register the Move / Rotate modes of the Transform panel (alignUI.mode).
      const ui50 = {
        ws: "display",
        navTool: "cross", // tool of the "nav" mode: "cross" | "pan"
        displayTool: null, // tool to return to when leaving Register
        autoCross: false, // the Crosshair was chosen because the segmentation closed
        hadSeg: null,
        startDismissed: false,
        maxPanel: null,
        preset: "mouse",
        leftOverlay: false,
        // MARVIN 1.7: Clean view hides all surrounding bars, sliders, crosshairs, and letters,
        // leaving pure slice/3D content plus one floating "Show UI" restore button.
        cleanView: false,
      };
      const SEG_TOOL_RE = /^(brush|erase|poly|fill2d|fill3d)$/;
      const TOOL_NAMES = {
        cross: "Crosshair",
        pan: "Pan & zoom",
        ruler: "Measure",
        tag: "Tag point",
        move: "Move file",
        rotate: "Rotate file",
        landmark: "Landmark",
        brush: "Brush",
        erase: "Eraser",
        poly: "Lasso",
        fill2d: "Fill slice",
        fill3d: "Fill 3D",
      };
      const PAN_KEY = IS_APPLE ? "⌘" : "Ctrl";
      const dpEl = (id) => document.getElementById(id);

      // ---------- workspaces ----------
      function setWorkspaceMode(ws, opts = {}) {
        // MARVIN 1.5: flush any in-progress drag or debounced slider step before switching workspaces.
        if (typeof recFlushPending === "function") recFlushPending();
        // MARVIN 1.6: accept "process" (Processing Tools) only when the terminal launcher enabled it.
        const procAllowed =
          typeof procTabVisible === "function" ? procTabVisible() : typeof procIsEnabled === "function" && procIsEnabled();
        if (ws === "process" && !procAllowed) ws = "display";
        ws = ws === "register" ? "register" : ws === "process" ? "process" : "display";
        const was = ui50.ws;
        if (was !== "register" && ws === "register") ui50.displayTool = currentTool();
        ui50.ws = ws;
        document.body.dataset.ws = ws;
        for (const [id, w] of [
          ["wsDisplay", "display"],
          ["wsRegister", "register"],
          ["wsProcess", "process"],
        ]) {
          const b = dpEl(id);
          if (b) b.setAttribute("aria-selected", String(w === ws));
        }
        if (!opts.fromAlign) {
          if (ws === "register" && !alignUI.open && layers.length) openAlignPanel();
          if (ws !== "register" && alignUI.open) closeAlignPanel();
        }
        if (ws === "register" || ws === "process") dismissStartScreen();
        if (ws !== "register" && was === "register") {
          const t = ui50.displayTool;
          ui50.displayTool = null;
          if (t && t !== "move" && t !== "rotate" && (!SEG_TOOL_RE.test(t) || labelVolume)) pickTool(t, { quiet: true });
          else if (state.interactionMode !== "nav") pickTool("cross", { quiet: true });
        }
        updateToolStrip();
        updateStartScreen();
        if (typeof regLayoutChanged === "function") regLayoutChanged();
        if (was !== ws) {
          renderWorkspaceGuide();
          markViewsDirty();
        }
        // v5.0d (stage D, WP6): each workspace has its own pinned cards (34_canvasplus.js)
        if (typeof dpcWorkspaceChanged === "function") dpcWorkspaceChanged();
        // MARVIN 1.6: entering Processing Tools ensures the panel is open and refreshes hardware/catalog state.
        if (ws === "process" && typeof procWorkspaceActivated === "function") procWorkspaceActivated();
      }
      function toggleWorkspaceMode() {
        setWorkspaceMode(ui50.ws === "register" ? "display" : ui50.ws === "process" ? "display" : "register");
      }
      // Guiding text at the top of the Transform section while Register has too few files
      function renderWorkspaceGuide() {
        const el = dpEl("registerGuide");
        if (!el) return;
        const vols = layers.filter((L) => L.kind === "volume").length;
        let html = "";
        if (isDemo) html = "Open two or more volumes (Open in the top bar), then move and rotate one onto the other here. The demo phantom can be moved too.";
        else if (vols < 2) html = "Open a second volume to line it up with the first: Open in the top bar, or drop the file on the page.";
        if (el.dataset.html !== html) {
          el.dataset.html = html;
          el.innerHTML = html ? `<i data-lucide="info" class="w-3.5 h-3.5 shrink-0"></i><span>${html}</span>` : "";
          el.classList.toggle("hidden", !html);
          if (html && window.lucide && lucide.createIcons) lucide.createIcons({ nameAttr: "data-lucide", root: el });
        }
      }

      // ---------- one active tool ----------
      function currentTool() {
        if (state.interactionMode === "nav") return ui50.navTool;
        if (alignUI.open && alignUI.mode !== "off") return alignUI.mode;
        return state.activeTool;
      }
      function pickTool(name, opts = {}) {
        if (name === "cross" || name === "pan") {
          ui50.navTool = name;
          ui50.autoCross = !!opts.auto;
          if (alignUI.open && alignUI.mode !== "off") alignSetMode("off");
          if (state.interactionMode !== "nav") toggleInteractionMode();
        } else if (name === "move" || name === "rotate" || name === "landmark") {
          if (!alignUI.open) {
            if (!layers.length) return showToast("Open a volume first");
            setWorkspaceMode("register");
          }
          // landmarks are placed in the Register columns (each volume on its own voxels)
          if (name === "landmark" && typeof regUI === "object" && regUI.layout !== "columns") setRegisterLayout("columns");
          if (state.interactionMode !== "paint") toggleInteractionMode();
          if (alignUI.mode !== name) alignSetMode(name);
        } else {
          if (SEG_TOOL_RE.test(name) && !labelVolume) {
            requireSegmentation();
            return updateToolStrip();
          }
          ui50.autoCross = false;
          if (alignUI.open && alignUI.mode !== "off") alignSetMode("off");
          if (state.interactionMode !== "paint") toggleInteractionMode();
          selectTool(name);
        }
        updateToolStrip();
        if (!opts.quiet && opts.toast) showToast(TOOL_NAMES[name] || name);
      }
      // Move / Rotate switched in the Transform panel. Leaving them in Register gives the
      // Crosshair (the painting tools are not part of Register)
      function ui50AlignModeChanged(mode) {
        if (mode === "off" && ui50.ws === "register" && state.interactionMode === "paint") {
          ui50.navTool = "cross";
          state.interactionMode = "nav";
        }
        updateToolStrip();
      }
      function newSegmentationFromStrip() {
        if (!anchorLayer || isDemo) return showToast("Open a scan first (Open in the top bar): a segmentation is made on the voxel grid of a scan");
        openNewSegmentationDialog({});
      }
      // The brush tools exist only while a segmentation is open: when it closes, the
      // Crosshair becomes the tool; when one opens after that, the Brush comes back
      function ui50SyncSeg() {
        const has = !!labelVolume;
        if (has === ui50.hadSeg) return;
        const first = ui50.hadSeg === null;
        ui50.hadSeg = has;
        if (first) return;
        if (!has && state.interactionMode === "paint" && SEG_TOOL_RE.test(state.activeTool) && !(alignUI.open && alignUI.mode !== "off"))
          pickTool("cross", { quiet: true, auto: true });
        else if (has && ui50.autoCross && state.interactionMode === "nav" && ui50.ws === "display") pickTool("brush", { quiet: true });
        else updateToolStrip();
      }
      // MARVIN 1.7: Clean view toggle — hides/restores all surrounding UI bars, panels, slice headers,
      // sliders, crosshairs, rulers, and orientation letters in one click (or Shift+H / Esc).
      function setCleanView(on) {
        const next = !!on;
        if (next === ui50.cleanView) return;
        ui50.cleanView = next;
        document.body.classList.toggle("dp-clean-view", next);
        const btn = dpEl("btnCleanView");
        if (btn) {
          btn.classList.toggle("dp-on", next);
          btn.setAttribute("aria-pressed", String(next));
        }
        if (next) {
          if (typeof dpcClosePop === "function") dpcClosePop();
          if (typeof dpcToggleShowMenu === "function") dpcToggleShowMenu(false);
          if (typeof dpcToggleRailPosMenu === "function") dpcToggleRailPosMenu(false);
          if (typeof dpcCloseRegBar === "function") dpcCloseRegBar();
          if (typeof toggleViewStateMenu === "function") toggleViewStateMenu(false);
          if (typeof toggleHelpMenu === "function") toggleHelpMenu(false);
          if (typeof closeCtxMenu === "function") closeCtxMenu();
        }
        markViewsDirty(true);
        if (typeof refreshAllViews === "function") refreshAllViews();
        if (typeof regLayoutChanged === "function" && ui50.ws === "register") regLayoutChanged();
        if (typeof dpcPlaceCornerTexts === "function") requestAnimationFrame(dpcPlaceCornerTexts);
        if (typeof request3D === "function") request3D();
      }
      function toggleCleanView() {
        setCleanView(!ui50.cleanView);
      }

      // MARVIN 1.7: Keep the tool bar's Mode indicator sign (#dpcModeBadge) synced with the active workspace
      // and segmentation state, with a detailed hover explanation of which tools are enabled vs unavailable.
      function updateToolStripModeBadge() {
        const badge = dpEl("dpcModeBadge");
        if (!badge) return;
        const shortEl = dpEl("dpcModeShort");
        const longEl = dpEl("dpcModeLong");
        let mode = "display";
        let shortText = "DISP";
        let longText = "Display";
        let tip =
          "Mode: Display (viewing). Enabled: Crosshair, Pan & zoom, Measure, Tag point, New segmentation. " +
          "Unavailable in Display: Move, Rotate, and Landmarks (switch to Register tab) and Brush/Eraser/Lasso/Fill (open or create a segmentation first).";
        if (ui50.ws === "register") {
          mode = "register";
          shortText = "REG";
          longText = "Register";
          tip =
            "Mode: Register (alignment). Enabled: Crosshair, Pan & zoom, Measure, Tag point, Move file, Rotate file, Landmark, Columns / 2×2, Rows, Link. " +
            "Unavailable in Register: Brush, Eraser, Lasso, and Fill tools (switch to Display tab to edit segmentations).";
        } else if (ui50.ws === "process") {
          mode = "process";
          shortText = "PROC";
          longText = "Processing";
          tip =
            "Mode: Processing Tools (containers). Enabled: Crosshair, Pan & zoom, Measure, Tag point, and local Apptainer methods in the right panel. " +
            "Unavailable here: Move, Rotate, and Landmarks (switch to Register tab).";
        } else if (typeof labelVolume !== "undefined" && labelVolume) {
          mode = "segment";
          shortText = "SEG";
          longText = "Segment";
          tip =
            "Mode: Display · Segmentation active. Enabled: Crosshair, Pan & zoom, Measure, Tag point, Brush, Eraser, Lasso, Fill slice, Fill 3D. " +
            "Unavailable here: Move, Rotate, and Landmarks (switch to Register tab).";
        }
        badge.dataset.mode = mode;
        badge.dataset.tip = tip;
        badge.title = tip;
        badge.setAttribute("aria-label", tip);
        if (shortEl && shortEl.textContent !== shortText) shortEl.textContent = shortText;
        if (longEl && longEl.textContent !== longText) longEl.textContent = longText;
      }

      function updateToolStrip() {
        const b = document.body;
        if (!b) return;
        const tool = currentTool();
        for (const btn of document.querySelectorAll("#toolStrip .tool-btn")) {
          const on = btn.id === `tool_${tool}`;
          btn.classList.toggle("dp-on", on);
          btn.setAttribute("aria-pressed", String(on));
        }
        b.classList.toggle("dp-has-seg", !!labelVolume);
        b.dataset.tool = tool;
        updateToolStripModeBadge();
        const set = (id, on) => {
          const el = dpEl(id);
          if (!el) return;
          el.classList.toggle("dp-on", !!on);
          el.setAttribute("aria-pressed", String(!!on));
        };
        set("btnToggleLabels", state.showLabels);
        set("btnToggleRulers", state.showRulers);
        set("btnDualBrush", state.useSecondaryBrush);
        // v5.0d (stage D, WP6): the file chips of the top bar (the eye of the segmentation chip follows B)
        if (typeof dpcRenderChips === "function") dpcRenderChips();
        if (typeof dpcPaletteShown === "function") dpcPaletteShown();
        updateHint();
      }

      // ---------- hint line: what the inputs do now ----------
      // v5.0d (stage D, WP1d): the keys named here are the keys in use (35_keys.js); hk(id) = the label
      // of the action's first key with Ctrl written as on this computer ("" = no key, the part is left
      // out). With the default keys the text is the one of 5.0c.
      function hintKey(id) {
        const k = keyHint(id);
        return k.replace(/^Ctrl\+/, `${PAN_KEY}+`);
      }
      // "Arrows, PageUp / PageDown" while the six move keys are the defaults, else their labels
      function hintNudgeKeys() {
        const ids = ["reg.nudgeLeft", "reg.nudgeRight", "reg.nudgeUp", "reg.nudgeDown", "reg.nudgeAlongPlus", "reg.nudgeAlongMinus"];
        if (ids.every((id) => !keysIsChanged(id))) return "Arrows, PageUp / PageDown";
        return ids.map(hintKey).filter(Boolean).join(" ");
      }
      function hintText() {
        const hk = hintKey;
        // "K: part" when the action has a key, else "" (filtered out below)
        const keyed = (id, words) => (hk(id) ? `${hk(id)}: ${words}` : "");
        const tool = currentTool();
        const touch = ui50.preset === "touch";
        const lbl = state.paintLabelID;
        const er = state.eraseLabelID;
        const parts = [];
        const nav = touch ? "Two fingers: pan and zoom" : `${PAN_KEY} + drag: pan · Wheel: ${settingsWheelIsSlice() ? "slice" : "zoom"}`;
        const menu = touch ? "Long press: menu" : "Right-click: menu";
        const regCols = typeof regActive === "function" && regActive();
        const movingName = regCols && regMoving() ? fileTag(regMoving()) : "the moving volume"; // v5.0d (WP1c): with its number
        const openKey = hk("file.open");
        if (ui50.ws === "register" && !alignUI.open) return touch || !openKey ? "Register: open two volumes, then move one onto the other" : `Register: open two volumes (${openKey}), then move one onto the other`;
        const sliceKeys = [hk("view.sliceNext"), hk("view.slicePrev")].filter(Boolean).join(" ");
        if (tool === "cross") parts.push(touch ? "Tap or drag: move the crosshair" : "Click or drag: move the crosshair", nav, menu, touch || !sliceKeys ? "" : `${sliceKeys}: slice`);
        else if (tool === "pan") parts.push(touch ? "Drag: pan · Pinch: zoom" : "Drag: pan · Wheel: zoom", "Double-click: enlarge the view", touch ? menu : keyed("view.fit", "fit"), touch ? "" : menu);
        else if (tool === "brush") parts.push(touch ? `Pencil or finger: paint label ${lbl}` : `Left: paint label ${lbl}`, touch ? "Hold to erase: erase" : `Right or Shift: erase to ${er}`, nav, keyed("tool.brushEraser", "eraser"));
        else if (tool === "erase") parts.push(touch ? `Pencil or finger: erase to label ${er}` : `Left: erase to label ${er}`, nav, keyed("tool.brushEraser", "brush"));
        else if (tool === "poly") parts.push("Drag a closed outline: the inside is filled when you let go", touch ? "" : "Right: erase inside", "Esc: cancel", nav);
        else if (tool === "fill2d") parts.push(touch ? `Tap: fill the connected area of this slice with label ${lbl}` : `Click: fill the connected area of this slice with label ${lbl}`, touch ? "" : "Right: fill with the erase label", nav);
        else if (tool === "fill3d") parts.push(touch ? `Tap: fill the connected region in 3D with label ${lbl}` : `Click: fill the connected region in 3D with label ${lbl}`, touch ? "" : "Right: fill with the erase label", nav);
        else if (tool === "ruler") parts.push("Drag: measure a distance in mm (up to 3 lines)", touch ? "" : "Right-click on a line: remove it", nav);
        else if (tool === "tag") parts.push(touch ? "Tap: drop a tag point" : "Click: drop a tag point", touch ? "" : "Right-click near a tag point: remove it", nav);
        // in the Register columns the drags act in Merged only (24_register.js)
        else if (tool === "move") parts.push(regCols ? `Drag in Merged: move ${movingName}` : "Drag: move the selected file", touch ? "" : "Shift + drag: rotate", touch ? "" : menu, touch || !hintNudgeKeys() ? "" : `${hintNudgeKeys()}: nudge`, nav);
        else if (tool === "rotate") {
          const spin = [hk("reg.spinMinus"), hk("reg.spinPlus")].filter(Boolean).join(" / ");
          parts.push(regCols ? `Drag around the crosshair in Merged: rotate ${movingName}` : "Drag around the crosshair: rotate the selected file", touch ? "" : menu, touch || !spin ? "" : `${spin}: rotate by steps`, nav);
        } else if (tool === "landmark") parts.push(touch ? "Tap a point in one column, then the same point in the others" : "Click a point in one column, then the same point in the other columns", "Drag a point: move it", touch ? "" : keyed("lm.deleteActive", "remove the selected landmark"), nav, touch ? "" : keyed("tool.landmark", "Crosshair"));
        if (!touch) parts.push(keyed("help.sheet", "shortcuts"));
        let t = parts.filter(Boolean).join(" · ");
        if (SEG_TOOL_RE.test(tool) && !labelVolume) t = `${TOOL_NAMES[tool]} needs a segmentation: New segmentation… in the tool strip${hk("tool.crosshairToggle") ? ` · ${hk("tool.crosshairToggle")}: Crosshair` : ""}`;
        return t;
      }
      function updateHint() {
        const el = dpEl("hintLine");
        if (!el) return;
        const t = hintText();
        if (el.textContent !== t) el.textContent = t;
        // v5.0d (stage D, WP6, step 9): the hint pill of the Mouse layout shows its first parts (34_canvasplus.js)
        if (typeof dpcRenderHint === "function") dpcRenderHint();
      }

      // ---------- pointer shape per tool ----------
      // A small cross marks the exact point; the tool's icon sits beside it
      function lucideNode(names) {
        const L = window.lucide;
        if (!L) return null;
        for (const n of names) {
          const node = (L.icons && L.icons[n]) || L[n];
          if (Array.isArray(node)) return node;
        }
        return null;
      }
      function nodeToSvg(node, stroke, width) {
        const kids = Array.isArray(node[2]) ? node[2] : node;
        return kids
          .filter((k) => Array.isArray(k) && typeof k[0] === "string")
          .map(([tag, attrs]) => `<${tag} ${Object.entries(attrs || {}).map(([k, v]) => `${k}="${String(v).replace(/"/g, "&quot;")}"`).join(" ")}/>`)
          .join("")
          .replace(/^/, `<g fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">`)
          .concat("</g>");
      }
      function toolCursorCSS() {
        const icons = {
          brush: ["PaintbrushVertical", "Paintbrush2"],
          erase: ["Eraser"],
          poly: ["Lasso"],
          fill2d: ["PaintBucket"],
          fill3d: ["BoxSelect", "SquareDashed"],
          ruler: ["Ruler"],
          tag: ["MapPin"],
          rotate: ["RotateCw"],
        };
        const rules = [];
        for (const [tool, names] of Object.entries(icons)) {
          const node = lucideNode(names);
          if (!node) continue;
          const icon = `<g transform="translate(13 1) scale(0.75)">${nodeToSvg(node, "#000", 4.5)}${nodeToSvg(node, "#fff", 2)}</g>`;
          const cross = '<path d="M6 21v10M1 26h10" stroke="#000" stroke-width="3.5" stroke-linecap="round"/><path d="M6 21v10M1 26h10" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>';
          const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">${cross}${icon}</svg>`;
          rules.push(`body[data-tool="${tool}"] .dp-view-pic canvas { cursor: url("data:image/svg+xml,${encodeURIComponent(svg)}") 6 26, crosshair; }`);
        }
        rules.push('body[data-tool="cross"] .dp-view-pic canvas { cursor: crosshair; }');
        rules.push('body[data-tool="pan"] .dp-view-pic canvas { cursor: grab; }');
        rules.push('body[data-tool="move"] .dp-view-pic canvas { cursor: move; }');
        return rules.join("\n");
      }
      function installToolCursors() {
        let st = dpEl("dpToolCursors");
        if (!st) {
          st = document.createElement("style");
          st.id = "dpToolCursors";
          document.head.appendChild(st);
        }
        st.textContent = toolCursorCSS();
      }

      // ---------- start screen ----------
      function startScreenWanted() {
        return isDemo && !ui50.startDismissed && ui50.ws === "display";
      }
      function updateStartScreen() {
        const el = dpEl("startScreen");
        if (!el) return;
        const show = startScreenWanted();
        if (el.classList.contains("hidden") === !show) return;
        el.classList.toggle("hidden", !show);
        document.body.classList.toggle("dp-start-open", show);
        if (show) renderStartRecent();
      }
      function dismissStartScreen() {
        ui50.startDismissed = true;
        updateStartScreen();
      }
      async function renderStartRecent() {
        const list = dpEl("startRecentList"),
          txt = dpEl("startRecentText");
        if (!list || !History.recentProjects) return;
        let rec = [];
        try {
          rec = await History.recentProjects(5);
        } catch (e) {}
        if (txt) txt.textContent = rec.length ? `${rec.length} kept in this browser: open the same scan to continue one` : "None kept in this browser yet: open a scan, then New segmentation…";
        // v5.0d (stage D, WP6, step 9): the Mouse layout shows this text as the tile's tip
        const tile = txt ? txt.closest(".dp-tile") : null;
        if (tile && txt) tile.dataset.tip = txt.textContent;
        list.innerHTML = rec.length
          ? `<div class="dp-start-recent-head">Recent segmentations</div>` +
            rec
              .map(
                (p) => `<button type="button" class="dp-start-proj" data-proj="${escapeHtml(p.id)}" title="Open ${escapeHtml(p.filename)} to continue this segmentation">
                  <b>${escapeHtml(p.name || p.filename)}</b><span>on ${escapeHtml(p.filename)} · ${p.head.seq.toLocaleString()} edits · ${new Date(p.updated).toLocaleString()}</span></button>`,
              )
              .join("")
          : "";
      }
      function bindStartScreen() {
        const el = dpEl("startScreen");
        if (!el) return;
        el.addEventListener("click", (e) => {
          const t = e.target.closest("[data-start], [data-proj]");
          if (!t) return;
          if (t.dataset.proj) {
            const name = t.querySelector("b") ? t.querySelector("b").textContent : "";
            showToast(`Open the scan of "${name}" to continue it: MARVIN finds the segmentation by the scan`);
            return openFilesDialog();
          }
          const a = t.dataset.start;
          if (a === "open") openFilesDialog();
          else if (a === "continue") History.openModal();
          else if (a === "register") {
            setWorkspaceMode("register");
            openFilesDialog();
          } else if (a === "examples") openHelp("examples");
          else if (a === "demo") {
            dismissStartScreen();
            showToast("Demo phantom: synthetic data to try the tools. Open your own files with Open in the top bar.");
          }
        });
      }

      // ---------- Help menu and the shortcut sheet ----------
      function toggleHelpMenu(force) {
        const m = dpEl("helpMenu"),
          b = dpEl("btnHelp");
        if (!m) return;
        const open = typeof force === "boolean" ? force : m.classList.contains("hidden");
        if (open && b) {
          // fixed to the button: the top bar scrolls sideways (overflow-x: auto), which would clip a menu
          // placed inside it
          const r = b.getBoundingClientRect();
          m.style.top = `${Math.round(r.bottom + 4)}px`;
          m.style.right = `${Math.max(4, Math.round(window.innerWidth - r.right))}px`;
          m.style.maxHeight = `${Math.max(120, Math.round(window.innerHeight - r.bottom - 12))}px`;
        }
        m.classList.toggle("hidden", !open);
        if (b) b.setAttribute("aria-expanded", String(open));
        if (open) {
          closeCtxMenu();
          if (typeof toggleViewStateMenu === "function") toggleViewStateMenu(false);
          const first = m.querySelector("button");
          if (first) first.focus({ preventScroll: true });
        }
      }
      function helpMenuOpen() {
        const m = dpEl("helpMenu");
        return !!m && !m.classList.contains("hidden");
      }
      function openHelp(which) {
        toggleHelpMenu(false);
        if (which === "shortcuts") return openShortcutSheet();
        // v5.0d (stage D, WP6, step 9): "What is what", the help layer of the Mouse layout (34_canvasplus.js)
        if (which === "whatis") return dpcHelpLayer(true);
        switchMainTab(which);
      }
      // v5.0d (stage D, WP1d): the keyboard sheet is a view of the table of actions (35_keys.js). Each row:
      // ids = the actions it shows (their keys in use), words = what they do, compact = the 5.0c key text
      // while every action of the row has its default keys ("↑ ↓  + −", "1 … 9"), fixed = a key that is
      // not an action (Esc). A row whose actions have no key is left out; an action with a key that no
      // row of either workspace shows is listed under "More keys" (so a key he gives is never hidden).
      // 5.0c's row "Alt + arrows: rotate the selected file" is gone: 5.0c had no code for it.
      const KEY_SHEET = {
        common: [
          { ids: ["menu.main"], words: "Main menu (every command)" },
          { ids: ["help.sheet"], words: "This sheet" },
          { ids: ["ws.toggle"], words: "Switch between Display and Register" },
          { ids: ["panel.files"], words: "Files section of the inspector bar" },
          { ids: ["file.header"], words: "Header of the view-grid volume" },
          { ids: ["file.open"], words: "Open files" },
          { ids: ["edit.undo"], words: "Undo the last step" },
          { ids: ["edit.redo"], words: "Redo" },
          { ids: ["file.saveVersion"], words: "Save a named version" },
          { ids: ["view.sliceNext", "view.slicePrev"], words: "Slice of the active view (Shift: 10 slices)", compact: "↑ ↓  + −" },
          { ids: ["view.fit"], words: "Fit the picture in the active view" },
          { ids: ["file.toggleVisible"], words: "Show or hide the selected file" },
          { ids: ["file.checker"], words: "Checkerboard of the selected file against the files below" },
          { ids: ["view.underTransparent"], words: "Values below the minimum: transparent or solid" },
          { ids: ["view.clean"], words: "Clean view: hide or show all bars, sliders, crosshairs and letters" },
          { ids: ["view.rulers"], words: "Millimetre rulers" },
          { fixed: "Esc", words: "Close a dialog or menu, cancel a drawing, leave Move / Rotate, back to four views" },
          {
            ids: ["colour.gray", "colour.hot", "colour.spectral", "colour.red", "colour.green", "colour.blue", "colour.auto", "colour.invert", "colour.more"],
            words: "In the main menu's Colour page (Space ▸ D): gray, hot metal, spectral, red, green, blue, auto window, invert, more palettes",
            compact: "D F S E R T A I M",
          },
        ],
        display: [
          { ids: ["tool.crosshairToggle"], words: "Crosshair ↔ the last painting tool" },
          { ids: ["tool.brushEraser"], words: "Brush ↔ Eraser" },
          { ids: ["seg.toggleShow"], words: "Show or hide the segmentation" },
          { ids: ["label.slot1", "label.slot2", "label.slot3", "label.slot4", "label.slot5", "label.slot6", "label.slot7", "label.slot8", "label.slot9"], words: "Paint label from the quick bar", compact: "1 … 9" },
          { ids: ["label.prev", "label.next"], words: "Previous / next label", compact: "[  ]" },
          { ids: ["brush.dual"], words: "Brush: sphere ↔ 1 voxel" },
          { ids: ["label.surface"], words: "3D surface of the active label" },
          { ids: ["view.autoRotate3D"], words: "Turn the 3D view slowly" },
        ],
        // v5.0d (D8): the tool keys of each workspace
        displayTools: ["tool.pan", "tool.measure", "tool.tag", "tool.erase", "tool.lasso", "tool.fill2d", "tool.fill3d", "tool.landmark"],
        register: [
          { ids: ["reg.nudgeLeft", "reg.nudgeRight", "reg.nudgeUp", "reg.nudgeDown"], words: "Move the selected file (Shift: ×10)", compact: "Arrows" },
          { ids: ["reg.nudgeAlongPlus", "reg.nudgeAlongMinus"], words: "Move along the third axis", compact: "PageUp / PageDown" },
          { ids: ["reg.spinMinus", "reg.spinPlus"], words: "Rotate by steps", compact: "Q  E" },
          { ids: ["edit.undo"], words: "Undo the last transform change" },
          { ids: ["lm.deleteActive"], words: "Remove the selected landmark (landmark tool)" },
          { ids: ["reg.columnLeft", "reg.columnRight"], words: "Column of the selected volume one place left / right" },
        ],
        registerTools: ["tool.crosshairToggle", "tool.pan", "tool.measure", "tool.tag", "tool.move", "tool.rotate", "tool.landmark"],
      };
      // the mouse, trackpad and touch rows (not keys: they cannot be changed, D13)
      const MOUSE_ROWS = [
        [`${PAN_KEY} + drag`, "Pan (left or right button, every tool)"],
        ["Wheel", "Zoom around the pointer (Settings: or slice)"],
        ["Middle button, Alt + drag", "Move the crosshair"],
        ["Right button, Shift", "Erase variant of the active tool"],
        ["Double-click", "Title bar of a view: make it large; again: four views"],
        ["Right-click", "Menu of a view (Crosshair, Pan, Move file, Rotate file), a file, a tag point"],
      ];
      function shortcutKeyText(k) {
        return IS_APPLE ? k.replace(/Ctrl\+/g, "⌘").replace(/^Ctrl$/, "⌘") : k;
      }
      // The rows of one list of the sheet as <tr>: data-key-ids = the actions of the row (the tests and
      // a future search find a row by its action)
      function sheetRowsHtml(list) {
        const out = [];
        for (const r of list) {
          const row = typeof r === "string" ? { ids: [r], words: ACTIONS_BY_ID.get(r).name } : r;
          const keys = row.fixed || keysText(row.ids, row.compact);
          if (!keys) continue;
          const ids = row.ids ? ` data-key-ids="${row.ids.join(" ")}"` : "";
          out.push(`<tr${ids}><td><kbd>${escapeHtml(shortcutKeyText(keys))}</kbd></td><td>${escapeHtml(row.words)}</td></tr>`);
        }
        return out.join("");
      }
      function renderShortcutSheet() {
        const body = dpEl("shortcutBody");
        if (!body) return;
        const ws = ui50.ws === "register" ? "register" : "display";
        const lists = [KEY_SHEET.common, KEY_SHEET.display, KEY_SHEET.register, KEY_SHEET.displayTools, KEY_SHEET.registerTools];
        const shown = new Set();
        for (const list of lists) for (const r of list) for (const id of typeof r === "string" ? [r] : r.ids || []) shown.add(id);
        // actions with a key in this workspace that no row shows (only after a change in Settings ▸ Keys)
        const more = ACTIONS.filter((a) => !shown.has(a.id) && actionKeys(a.id).length && keysWsHit(a.ws, ws)).map((a) => a.id);
        const tools = ws === "register" ? KEY_SHEET.registerTools : KEY_SHEET.displayTools;
        body.innerHTML = `<p class="mb-3 text-slate-400">Workspace: <b class="text-slate-200">${ws === "register" ? "Register" : "Display"}</b>. Shortcuts pause while you type in a box. Settings ▸ Keys changes them.</p>
          <div class="dp-keys-grid">
            <div><h4>${ws === "register" ? "Register" : "Display"}</h4><table class="dp-keys">${sheetRowsHtml(KEY_SHEET[ws])}</table>
              <h4>Tools</h4><table class="dp-keys">${sheetRowsHtml(tools)}</table>
              ${more.length ? `<h4>More keys</h4><table class="dp-keys">${sheetRowsHtml(more)}</table>` : ""}
              <h4>Mouse, trackpad, touch</h4><table class="dp-keys">${MOUSE_ROWS.map(([k, w]) => `<tr><td><kbd>${escapeHtml(shortcutKeyText(k))}</kbd></td><td>${escapeHtml(w)}</td></tr>`).join("")}<tr><td><kbd>Two fingers</kbd></td><td>Pan and zoom (touch)</td></tr><tr><td><kbd>Long press</kbd></td><td>Menu (touch)</td></tr></table></div>
            <div><h4>Everywhere</h4><table class="dp-keys">${sheetRowsHtml(KEY_SHEET.common)}</table></div>
          </div>`;
      }
      function openShortcutSheet() {
        renderShortcutSheet();
        openModal("shortcutModal");
      }
      function toggleShortcutSheet() {
        if (isModalOpen("shortcutModal")) closeModal("shortcutModal");
        else openShortcutSheet();
      }

      // ---------- menus on a view, a file and a tag point ----------
      const ctx = { open: false, onClose: null };
      function openCtxMenu(items, x, y, title = "") {
        const m = dpEl("ctxMenu");
        if (!m) return;
        toggleHelpMenu(false);
        if (typeof toggleViewStateMenu === "function") toggleViewStateMenu(false);
        const list = items.filter(Boolean);
        m.innerHTML =
          (title ? `<div class="dp-menu-title">${escapeHtml(title)}</div>` : "") +
          list
            .map((it, n) =>
              it.sep
                ? '<div class="dp-menu-sep" role="separator"></div>'
                : `<button type="button" role="menuitem" data-n="${n}"${it.disabled ? " disabled" : ""}${it.tip ? ` title="${escapeHtml(it.tip)}"` : ""}><span>${escapeHtml(it.label)}</span>${it.key ? `<kbd>${escapeHtml(shortcutKeyText(it.key))}</kbd>` : ""}</button>`,
            )
            .join("");
        m.onclick = (e) => {
          const b = e.target.closest("button[data-n]");
          if (!b || b.disabled) return;
          const it = list[Number(b.dataset.n)];
          closeCtxMenu();
          if (it && it.run) it.run();
        };
        m.classList.remove("hidden");
        ctx.open = true;
        const r = m.getBoundingClientRect();
        const W = window.innerWidth,
          H = window.innerHeight;
        m.style.left = `${Math.max(4, Math.min(x, W - r.width - 4))}px`;
        m.style.top = `${Math.max(4, Math.min(y, H - r.height - 4))}px`;
        const first = m.querySelector("button:not([disabled])");
        if (first) first.focus({ preventScroll: true });
      }
      function closeCtxMenu() {
        const m = dpEl("ctxMenu");
        if (!m || !ctx.open) return false;
        m.classList.add("hidden");
        ctx.open = false;
        return true;
      }
      // v5.0d (WP1d): the keys on the menu items are the keys in use (35_keys.js keyHint; "" = none shown)
      function viewMenuItems(axis, pt) {
        const maxed = ui50.maxPanel === VIEW_IDS[axis].panelId;
        const here = pt ? [pt.i, pt.j, pt.k] : null;
        const w = m4Apply(anchorToWorld(), here || state.cursor);
        const xyz = w.map((v) => v.toFixed(1)).join(", ");
        return [
          { label: maxed ? "Show all four views" : "Make this view large", run: () => toggleViewMax(VIEW_IDS[axis].panelId) },
          { label: "Fit the picture", key: keyHint("view.fit"), run: () => resetViewZoom(axis) },
          here && { label: "Move the crosshair here", run: () => setCursor(here) },
          { label: "Centre the crosshair in the volume", run: () => centerCrosshairs() },
          { sep: true },
          here && { label: "Drop a tag point here", run: () => { setCursor(here); placeMarkerAtCursor(); } },
          { label: `Copy coordinates (${xyz} mm)`, run: () => History.copyText(xyz) },
          { sep: true },
          labelVolume && { label: state.showLabels ? "Hide the segmentation" : "Show the segmentation", key: keyHint("seg.toggleShow"), run: () => toggleShowLabels() },
          { label: state.showRulers ? "Hide the rulers" : "Show the rulers", key: keyHint("view.rulers"), run: () => toggleRulers() },
          { label: ui50.navTool === "pan" && state.interactionMode === "nav" ? "Tool: Crosshair" : "Tool: Pan & zoom", run: () => pickTool(ui50.navTool === "pan" && state.interactionMode === "nav" ? "cross" : "pan") },
          // MARVIN 1.1 / 1.4: the items of the top bar's View menu (js/36_viewstate.js + js/41_pngexport.js)
          { sep: true },
          { label: "Save picture (PNG)…", run: () => (typeof openPngExportModal === "function" ? openPngExportModal("current") : savePictureFile()) },
          { label: "Save QC montage (PNG)…", run: () => (typeof openQcMontageModal === "function" ? openQcMontageModal() : openPngExportModal("qc")) },
          { label: "Save view…", run: () => saveViewFile() },
          { label: "Open view…", run: () => openViewFileDialog() },
          { label: "Volume calculator…", run: () => openVolCalcModal() },
        ];
      }
      function openViewMenu(axis, x, y, pt) {
        openCtxMenu(viewMenuItems(axis, pt), x, y, `${VIEW_IDS[axis].name} view`);
      }
      function fileMenuItems(L) {
        if (L === "seg")
          return [
            { label: state.showLabels ? "Hide the segmentation" : "Show the segmentation", key: keyHint("seg.toggleShow"), run: () => toggleShowLabels() },
            !isDemo && { label: "Versions…", run: () => History.openModal() },
            !isDemo && { label: "Save and close the segmentation…", run: () => closeSegmentationAsk() },
          ];
        const n = layers.indexOf(L);
        const vol = L.kind === "volume";
        // v5.0d (stage D, WP5): drawn through a thin-plate spline warp (its own, or its host's for a
        // label file; warpOfPlaced, 23_warp.js): "Save moved volume…" is disabled with the reason, and
        // a layer with its own warp gets "Remove the warp" (one step; Undo brings the warp back)
        const warped = typeof warpOfPlaced === "function" && !!warpOfPlaced(L);
        const ownWarp = typeof layerWarp === "function" && !!layerWarp(L);
        return [
          { label: L.visible ? "Hide" : "Show", key: keyHint("file.toggleVisible"), run: () => setLayerVisible(L, !L.visible) },
          { label: "Header…", run: () => openHeaderFor(L) },
          { label: "Transform…", key: keyHint("ws.toggle"), run: () => openAlignPanel(L) },
          vol && L !== anchorLayer && { label: "Use as view grid", run: () => setAnchorLayer(L) },
          vol && { label: L.checker ? "Checkerboard off" : "Checkerboard against the files below", key: keyHint("file.checker"), run: () => toggleChecker(L) },
          { sep: true },
          { label: "Move up (drawn over the next file)", disabled: n >= layers.length - 1, run: () => moveLayer(L, 1) },
          { label: "Move down", disabled: n <= 0, run: () => moveLayer(L, -1) },
          { sep: true },
          vol && { label: "New segmentation on this grid…", run: () => openNewSegmentationDialog({ ref: L }) },
          !vol && { label: "Edit as segmentation…", run: () => openNewSegmentationDialog({ from: L }) },
          warped
            ? { label: "Save moved volume…", disabled: true, tip: `Not for a warped layer: ${WARP_NO_HEADER_TEXT}`, run: () => openSaveMovedDialog(L) }
            : { label: "Save moved volume…", run: () => openSaveMovedDialog(L) },
          vol && L !== anchorLayer && { label: "Resample & save…", run: () => openResampleDialog(L) },
          ownWarp && { label: "Remove the warp", tip: "It is drawn with its 4 × 4 transform again (Undo brings the warp back)", run: () => warpRemove(L) },
          { label: "Remove…", tip: "Closes this file in the page (the file on disk is not changed). Cannot be undone: its transform steps are lost; open the file again to get it back.", run: () => { if (confirm(`Remove the layer "${fileTag(L)}"? (The file on disk is not changed.)`)) removeLayer(L); } },
        ];
      }
      function openFileMenu(L, x, y) {
        openCtxMenu(fileMenuItems(L), x, y, L === "seg" ? fileTag("seg") : fileTag(L));
      }
      function tagMenuItems(idx) {
        const m = state.tagMarkers[idx];
        if (!m) return [];
        return [
          { label: "Go to this tag point", run: () => { state.activeMarkerIdx = idx; setCursor([...m.ijk]); renderObjectDrawerList(); } },
          // Rename and Delete are steps of the step record (27_record.js): Undo takes them back
          { label: "Rename…", run: () => { const t = prompt("Name of the tag point", m.name); if (t && t.trim()) { recPush("tags", `renamed "${m.name}" to "${t.trim()}"`); m.name = t.trim(); tagsChanged(); } } },
          { label: "Delete", tip: "Removes the tag point (Undo brings it back)", run: () => { recPush("tags", `removed "${m.name}"`); state.tagMarkers.splice(idx, 1); state.activeMarkerIdx = Math.max(0, Math.min(state.activeMarkerIdx, state.tagMarkers.length - 1)); tagsChanged(); showToast(`Removed tag "${m.name}" (Undo brings it back)`); } },
        ];
      }
      // Long press with a finger or pen: cb(x, y) after 550 ms without moving more than 8 px
      function bindLongPress(el, cb, accept = () => true) {
        let lp = null;
        const clear = () => {
          if (lp) clearTimeout(lp.timer);
          lp = null;
        };
        el.addEventListener("pointerdown", (e) => {
          if (lp) return clear(); // a second finger: pinch, not a long press
          if (e.pointerType === "mouse" || !accept(e)) return;
          const x = e.clientX,
            y = e.clientY,
            target = e.target;
          lp = { x, y, id: e.pointerId, timer: setTimeout(() => { lp = null; cb(x, y, target); }, 550) };
        });
        el.addEventListener("pointermove", (e) => {
          if (lp && e.pointerId === lp.id && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 8) clear();
        });
        for (const t of ["pointerup", "pointercancel", "pointerleave"]) el.addEventListener(t, (e) => lp && e.pointerId === lp.id && clear());
      }
      function openHeaderFor(L) {
        if (L && L !== anchorLayer && L.meta) {
          renderHeaderInspectorModal(L.meta, fileTag(L), L); // v5.0d (WP1c): the title with the file's number; (WP2) its path
          openModal("headerModal");
        } else {
          renderHeaderInspectorModal();
          openModal("headerModal");
        }
      }
      function bindFileMenus() {
        const body = dpEl("layersPanelBody");
        if (body) {
          const layerAt = (t) => {
            const row = t && t.closest && t.closest("[data-layer]");
            if (!row) return null;
            return row.dataset.layer === "seg" ? "seg" : findLayer(Number(row.dataset.layer));
          };
          body.addEventListener("contextmenu", (e) => {
            const L = layerAt(e.target);
            if (!L || e.target.closest("input, select")) return;
            e.preventDefault();
            openFileMenu(L, e.clientX, e.clientY);
          });
          bindLongPress(
            body,
            (x, y, t) => {
              const L = layerAt(t);
              if (L) openFileMenu(L, x, y);
            },
            (e) => !e.target.closest("input, select, [data-grip]") && !!layerAt(e.target),
          );
        }
        const tags = dpEl("tagMarkerList");
        if (tags) {
          const idxAt = (t) => [...tags.children].indexOf(t.closest("#tagMarkerList > *"));
          tags.addEventListener("contextmenu", (e) => {
            const n = idxAt(e.target);
            if (n < 0) return;
            e.preventDefault();
            openCtxMenu(tagMenuItems(n), e.clientX, e.clientY, "Tag point");
          });
          bindLongPress(tags, (x, y, t) => {
            const n = idxAt(t);
            if (n >= 0) openCtxMenu(tagMenuItems(n), x, y, "Tag point");
          });
        }
        document.addEventListener(
          "pointerdown",
          (e) => {
            if (ctx.open && !e.target.closest("#ctxMenu")) closeCtxMenu();
            const hm = dpEl("helpMenu");
            if (hm && !hm.classList.contains("hidden") && !e.target.closest("#helpMenu, #btnHelp")) toggleHelpMenu(false);
          },
          true,
        );
        window.addEventListener("resize", () => {
          closeCtxMenu();
          if (helpMenuOpen()) toggleHelpMenu(false);
          if (typeof viewStateMenuOpen === "function" && viewStateMenuOpen()) toggleViewStateMenu(false);
        });
      }

      // ---------- one view large ----------
      function toggleViewMax(panelId) {
        const grid = dpEl("viewGrid");
        if (!grid) return;
        const next = !panelId || ui50.maxPanel === panelId ? null : panelId;
        ui50.maxPanel = next;
        grid.classList.toggle("dp-maxed", !!next);
        for (const p of grid.querySelectorAll(".viewport-panel")) {
          const on = p.id === next;
          p.classList.toggle("dp-max", on);
          const b = p.querySelector('[data-view-act="max"]');
          if (b) b.title = on ? "Back to four views (double-click the title bar, or Esc)" : "Make this view large (double-click the title bar)";
        }
        const a = VIEW_IDS.findIndex((d) => d.panelId === next);
        if (a >= 0) setActiveAxis(a);
        markViewsDirty();
        request3D();
        requestAnimationFrame(() => {
          markViewsDirty();
          request3D();
        });
      }
      function bindViewHeads() {
        for (const p of document.querySelectorAll("#viewGrid .viewport-panel")) {
          const head = p.querySelector(".dp-view-head");
          if (head)
            head.addEventListener("dblclick", (e) => {
              if (e.target.closest("button, input, select")) return;
              toggleViewMax(p.id);
            });
          p.addEventListener("click", (e) => {
            const b = e.target.closest("[data-view-act]");
            if (!b) return;
            const a = Number(p.dataset.view);
            if (b.dataset.viewAct === "max") toggleViewMax(p.id);
            else if (b.dataset.viewAct === "menu") {
              const r = b.getBoundingClientRect();
              openViewMenu(a, r.left, r.bottom + 2, null);
            }
          });
        }
        const host = dpEl("threeCanvasHost");
        if (host) host.addEventListener("dblclick", () => toggleViewMax("panelFourth"));
      }

      // ---------- Touch and Mouse layouts ----------
      function detectTouchDevice() {
        const mm = (q) => window.matchMedia && window.matchMedia(q).matches;
        return IS_IPAD || /iPhone|iPod|Android/.test(navigator.userAgent) || (mm("(pointer: coarse)") && !mm("(pointer: fine)"));
      }
      function applyLayoutPreset(choice) {
        const p = choice === "touch" || (choice !== "mouse" && detectTouchDevice()) ? "touch" : "mouse";
        ui50.preset = p;
        document.body.classList.toggle("dp-touch", p === "touch");
        document.body.classList.toggle("dp-mouse", p === "mouse");
        if (p === "mouse") setLeftBarOverlay(false);
        // v5.0d (stage D, WP6): style D is the Mouse layout; a pop-over goes back to the dock (34_canvasplus.js)
        if (typeof dpcLayoutChanged === "function") dpcLayoutChanged();
        updateHint();
        markViewsDirty();
        request3D();
      }
      function setLeftBarOverlay(open) {
        ui50.leftOverlay = !!open;
        document.body.classList.toggle("dp-left-open", ui50.leftOverlay);
        const b = dpEl("btnPanels");
        if (b) {
          b.classList.toggle("dp-on", ui50.leftOverlay);
          b.setAttribute("aria-pressed", String(ui50.leftOverlay));
        }
      }
      function toggleLeftBarOverlay() {
        setLeftBarOverlay(!ui50.leftOverlay);
      }

      // ---------- tooltips with the shortcut (Mouse layout) ----------
      function bindTips() {
        const box = dpEl("tipBox");
        if (!box) return;
        let timer = 0,
          cur = null;
        const hide = () => {
          clearTimeout(timer);
          cur = null;
          box.classList.add("hidden");
        };
        document.addEventListener("pointerover", (e) => {
          if (e.pointerType !== "mouse" || ui50.preset !== "mouse") return;
          const t = e.target.closest("[data-tip]");
          if (t === cur) return;
          hide();
          if (!t) return;
          cur = t;
          const delayMs = t.id === "dpcModeBadge" ? 150 : 450;
          timer = setTimeout(() => {
            if (cur !== t) return;
            const key = t.dataset.key ? `<kbd>${escapeHtml(shortcutKeyText(t.dataset.key))}</kbd>` : "";
            box.innerHTML = `<span>${escapeHtml(t.dataset.tip)}</span>${key}`;
            box.classList.remove("hidden");
            const r = t.getBoundingClientRect(),
              b = box.getBoundingClientRect();
            let y = r.bottom + 6;
            if (y + b.height > window.innerHeight - 4) y = r.top - b.height - 6;
            box.style.left = `${Math.max(4, Math.min(r.left, window.innerWidth - b.width - 4))}px`;
            box.style.top = `${Math.max(4, y)}px`;
          }, delayMs);
        });
        document.addEventListener("pointerdown", hide, true);
        window.addEventListener("blur", hide);
        // the text is also the accessible name's description
        for (const t of document.querySelectorAll("[data-tip]")) if (!t.getAttribute("aria-description")) t.setAttribute("aria-description", t.dataset.key ? `${t.dataset.tip} (${shortcutKeyText(t.dataset.key)})` : t.dataset.tip);
      }

      // Called whenever files, the segmentation or the demo state change (renderLeftBarInfo)
      function ui50AfterChange() {
        if (!document.body.dataset.ws) return; // before bindUi50
        ui50SyncSeg();
        updateToolStrip();
        updateStartScreen();
        renderWorkspaceGuide();
        // v5.0d (stage D, WP6): pins, dock, Show menu, file chips, key badges (34_canvasplus.js)
        if (typeof bindCanvasPlus === "function") bindCanvasPlus();
      }

      // ---------- start-up ----------
      function bindUi50() {
        document.body.dataset.ws = ui50.ws;
        applyLayoutPreset(typeof dpSettings === "object" ? dpSettings.layout : "auto");
        installToolCursors();
        bindStartScreen();
        bindViewHeads();
        if (typeof bindRegister === "function") bindRegister();
        bindFileMenus();
        bindTips();
        VIEW_IDS.forEach((d, a) => {
          const c = dpEl(d.canvasId);
          if (c) bindLongPress(c, (x, y) => openViewMenu(a, x, y, null), () => state.interactionMode === "nav");
        });
        const scrim = dpEl("leftScrim");
        if (scrim) scrim.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          setLeftBarOverlay(false);
        });
        document.addEventListener("keydown", (e) => {
          if (e.key === "Escape" && ui50.cleanView && !(typeof anyModalOpen === "function" && anyModalOpen())) {
            setCleanView(false);
          }
        });
        ui50SyncSeg();
        updateToolStrip();
        updateStartScreen();
        renderWorkspaceGuide();
      }
