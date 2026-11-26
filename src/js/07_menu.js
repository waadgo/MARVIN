      /*************************************************************************
       * 12. RADIAL MENU (Space / header button): Root, Segmenting and Colour
       *************************************************************************/
      const RADIAL_MENUS = {
        root: {
          title: "Main menu",
          items: [
            { key: "F", label: "Segmenting", sub: "seg", tone: "emerald" },
            { key: "D", label: "Colour", sub: "colour", tone: "sky" },
            { key: "G", label: "Label surface", tone: "indigo", run: () => extractActiveLabelIsosurface() },
            { key: "E", label: "Dilate 3D", tone: "amber", run: () => runMorphology("dilate") },
            { key: "X", label: "Clear slice", tone: "rose", run: () => clearCurrentSliceLabels() },
            { key: "R", label: "Change labels…", tone: "purple", run: () => openModal("remapModal") },
            { key: "C", label: "Centre crosshair", tone: "slate", run: () => centerCrosshairs() },
            { key: "V", label: "Versions", tone: "teal", run: () => History.openModal() },
          ],
        },
        seg: {
          title: "Segmenting",
          items: [
            { key: "A", label: "Add label…", tone: "emerald", run: () => openLabelEditor(null) },
            { key: "E", label: "Edit active label…", tone: "emerald", run: () => openLabelEditor(state.paintLabelID) },
            { key: "L", label: "All labels…", tone: "emerald", run: () => openLabelManager(false) },
            { key: "Q", label: "Quick bar setup…", tone: "emerald", run: () => openLabelManager(true) },
            { key: "B", label: "Brush", tone: "sky", tool: "brush", run: () => pickTool("brush") },
            { key: "X", label: "Eraser", tone: "rose", tool: "erase", run: () => pickTool("erase") },
            { key: "P", label: "Lasso", tone: "sky", tool: "poly", run: () => pickTool("poly") },
            { key: "2", label: "Fill slice", tone: "sky", tool: "fill2d", run: () => pickTool("fill2d") },
            { key: "3", label: "Fill 3D", tone: "sky", tool: "fill3d", run: () => pickTool("fill3d") },
            { key: "D", label: "Dilate 3D", tone: "amber", run: () => runMorphology("dilate") },
            { key: "T", label: "Erode 3D", tone: "amber", run: () => runMorphology("erode") },
          ],
        },
        // v5.0d (stage D, WP1d): the Colour page's keys come from the table of actions (35_keys.js,
        // context "colour"): `id` names the action; `key` is the 5.0c default, kept for reference only
        // (renderRadialMenu and radialMenuHandleKey read the keymap, so the user can change them in
        // Settings ▸ Keys). The root and Segmenting pages keep their fixed item letters.
        colour: {
          title: "Colour",
          items: [
            { id: "colour.gray", key: "D", label: "Gray scale", tone: "slate", lut: "gray", run: () => changeLUT("gray", true) },
            { id: "colour.hot", key: "F", label: "Hot metal", tone: "amber", lut: "hot", run: () => changeLUT("hot", true) },
            { id: "colour.spectral", key: "S", label: "Spectral", tone: "purple", lut: "spectral", run: () => changeLUT("spectral", true) },
            { id: "colour.red", key: "E", label: "Red", tone: "rose", lut: "red", run: () => changeLUT("red", true) },
            { id: "colour.green", key: "R", label: "Green", tone: "emerald", lut: "green", run: () => changeLUT("green", true) },
            { id: "colour.blue", key: "T", label: "Blue", tone: "sky", lut: "blue", run: () => changeLUT("blue", true) },
            { id: "colour.auto", key: "A", label: "Auto 2–98 %", tone: "cyan", run: () => autoRangeLUT() },
            { id: "colour.invert", key: "I", label: "Invert", tone: "slate", run: () => toggleLUTInvert() },
            { id: "colour.more", key: "M", label: "More palettes…", tone: "indigo", run: () => openPaletteModal() },
          ],
        },
      };
      const radialMenu = { open: false, path: ["root"] };

      function toggleRadialMenu() {
        if (radialMenu.open) closeRadialMenu();
        else {
          if (anyModalOpen()) return;
          radialMenu.open = true;
          radialMenu.path = ["root"];
          document.getElementById("radialMenuBackdrop").classList.remove("hidden");
          renderRadialMenu();
        }
      }
      function closeRadialMenu() {
        radialMenu.open = false;
        document.getElementById("radialMenuBackdrop").classList.add("hidden");
      }
      function radialBack() {
        if (radialMenu.path.length > 1) {
          radialMenu.path.pop();
          renderRadialMenu();
        } else closeRadialMenu();
      }
      function radialActivate(item) {
        if (item.sub) {
          radialMenu.path.push(item.sub);
          renderRadialMenu();
          return;
        }
        closeRadialMenu();
        try {
          item.run();
        } catch (err) {
          showToast(`${item.label}: ${err.message}`);
        }
      }
      function renderRadialMenu() {
        const host = document.getElementById("radialMenu");
        const id = radialMenu.path[radialMenu.path.length - 1];
        const menu = RADIAL_MENUS[id];
        const n = menu.items.length;
        const maxR = Math.max(110, Math.min(window.innerWidth, window.innerHeight) / 2 - 64);
        const radius = Math.min(maxR, Math.max(135, (n * 150) / (2 * Math.PI)));
        host.style.width = host.style.height = `${2 * radius + 140}px`;
        const crumbs = radialMenu.path.map((p) => RADIAL_MENUS[p].title).join(" ▸ ");
        let html = `<button type="button" class="dp-radial-hub" data-hub="1" title="${
          radialMenu.path.length > 1 ? "Back (Backspace)" : "Close (Space / Esc)"
        }">
          <span class="dp-radial-brand">MARVIN</span>
          <span class="dp-radial-title">${escapeHtml(menu.title)}</span>
          <span class="dp-radial-crumbs">${escapeHtml(crumbs)}</span>
          <span class="dp-radial-hint">${radialMenu.path.length > 1 ? "◀ Back" : "[Space]"}</span>
        </button>`;
        menu.items.forEach((it, k) => {
          const a = -Math.PI / 2 + (2 * Math.PI * k) / n;
          const x = Math.cos(a) * radius,
            y = Math.sin(a) * radius;
          const active =
            (it.tool && it.tool === currentTool()) ||
            (it.lut && it.lut === state.lutName) ||
            (it.label === "Invert" && state.lutInvert);
          html += `<button type="button" class="dp-radial-item dp-tone-${it.tone}${active ? " dp-on" : ""}" data-k="${k}"
            style="transform: translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)">
            <span class="dp-radial-key">${escapeHtml(radialItemKey(it))}</span>${escapeHtml(it.label)}${it.sub ? " ▸" : ""}</button>`;
        });
        host.innerHTML = html;
      }
      function bindRadialMenu() {
        const back = document.getElementById("radialMenuBackdrop");
        const host = document.getElementById("radialMenu");
        back.addEventListener("click", (e) => {
          if (e.target === back) closeRadialMenu();
        });
        back.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          radialBack();
        });
        host.addEventListener("click", (e) => {
          const b = e.target.closest("button");
          if (!b) {
            if (e.target === host) closeRadialMenu();
            return;
          }
          if (b.dataset.hub) return radialBack();
          const id = radialMenu.path[radialMenu.path.length - 1];
          radialActivate(RADIAL_MENUS[id].items[Number(b.dataset.k)]);
        });
        window.addEventListener("resize", () => radialMenu.open && renderRadialMenu());
      }
      // Keys while the menu is open: the item letters, Backspace = back, Esc / Space = close
      // v5.0d (WP1d): the key shown on an item: the Colour page's keys from the keymap (35_keys.js
      // keyHint; "" when the action has no key), the other pages' fixed letters
      function radialItemKey(it) {
        if (!it.id) return it.key;
        return shortcutKeyText(keyHint(it.id));
      }
      // true = the key was used by the menu (the caller stops the browser's use of it); false = the
      // page's own handler goes on (5.0c: Ctrl / Alt keys and named keys other than the ones below)
      function radialMenuHandleKey(e) {
        const key = e.key || "";
        const page = radialMenu.path[radialMenu.path.length - 1];
        // Esc and Space close, Backspace and ← go back: fixed (refused for the Colour keys in Settings ▸ Keys)
        const fixed = key === "Escape" || key === " " || e.code === "Space" || key === "Backspace" || key === "ArrowLeft";
        // v5.0d (WP1d): the Colour page asks the keymap (context "colour"; any modifiers he chose)
        if (page === "colour" && !fixed) {
          const action = keysFind(e, "colour");
          if (action) {
            keysRun(action, e);
            return true;
          }
        }
        if (e.ctrlKey || e.metaKey || e.altKey) return false;
        if (key === "Escape" || key === " " || e.code === "Space") {
          if (!e.repeat) closeRadialMenu();
          return true;
        }
        if (key === "Backspace" || key === "ArrowLeft") {
          radialBack();
          return true;
        }
        if (key.length !== 1) return false;
        // the Colour page: a letter that is no Colour key is swallowed, as 5.0c did with unknown letters
        if (page === "colour") return true;
        const item = RADIAL_MENUS[page].items.find((it) => it.key.toLowerCase() === key.toLowerCase());
        if (item) radialActivate(item);
        // v5.0d (WP1d): the main menu's own key closes it too when it is not Space (Settings ▸ Keys)
        else {
          const main = keysFind(e, "");
          if (main && main.id === "menu.main" && !e.repeat) closeRadialMenu();
        }
        return true;
      }
