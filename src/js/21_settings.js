      /*************************************************************************
       * 24. SETTINGS: theme, text size, layout, crosshair, slice background,
       *     colour map of new volumes, wheel, minutes between versions, volumes side by side in
       *     Register, the background of new volumes
       *************************************************************************/
      // Kept by this browser (localStorage, one set for every MARVIN page opened from the
      // same address); Export / Import move them to another browser as one JSON file. The
      // minutes between versions live with the versions themselves (History, IndexedDB).
      const SETTINGS_KEY = "marvin-settings"; // MARVIN 1.0: was "mni-displaypad-settings" (copied once, 00a_storage_names.js)
      const SETTINGS_DEFAULTS = {
        theme: "dark", // dark | light | dim | contrast
        textSize: "L", // S | M | L | XL (MARVIN 1.7 default: L)
        layout: "auto", // auto (from the device) | touch | mouse
        crossColor: "#38bdf8",
        crossOpacity: 55, // %
        crossWidth: 1, // px
        crossGap: 0, // px of empty space around the crosshair centre
        sliceBg: "default",
        defaultLut: "gray",
        wheel: "zoom", // zoom | slice
        viewGrid: "auto", // auto (sharpest visible file, all files) | file (first or chosen file, as in v4.6)
        // v5.0c, the 5.0c request list item 7: how many volume columns Register shows side by side before
        // it scrolls sideways (the Merged column counts as one)
        regCols: 6, // 1 … 12
        // v5.0c, the 5.0c request list item 8 ("By default, do not ignore background voxels when opening a new one"):
        //   newBackground "keep": a new volume shows its voxels below Mmin (they are not transparent)
        //                 "hide": they are transparent, so the files below show through (5.0b and earlier)
        //   openZeros     "keep": the 8-bit range (percentiles) of the Open dialog counts the zero voxels too
        //                 "ignore": zeros are left out of it (5.0b and earlier); the dialog's checkbox starts so
        newBackground: "keep",
        openZeros: "keep",
        // v5.0c, plan 6.4 (item 11): label surfaces in 3D are rebuilt after each saved version when their
        // label changed ("version"), or only when asked ("request"); see section 32
        meshUpdate: "version",
        // MARVIN 1.3: synchronized readout mode across Inspector, bottom strip & Register headers.
        //   "both" (default): show Crosshair and Pointer simultaneously (unlinked Register columns show "—").
        //   "crosshair": always crosshair only.  "pointer": live pointer across all linked volumes.
        readoutMode: "both",
      };
      const TEXT_SIZES = { S: 0.875, M: 1, L: 1.15, XL: 1.3 };
      const THEME_LIST = [
        ["dark", "Dark"],
        ["light", "Light"],
        ["contrast", "High contrast"],
        ["dim", "Dim"],
      ];
      // fill = outside the volume, under = voxels below Mmin shown as transparent (RGB)
      const SLICE_BGS = {
        default: { name: "Near black (default)", fill: [5, 7, 10], under: [8, 12, 22] },
        black: { name: "Black", fill: [0, 0, 0], under: [4, 6, 12] },
        dark: { name: "Dark gray", fill: [32, 34, 38], under: [40, 43, 50] },
        gray: { name: "Mid gray", fill: [96, 98, 102], under: [108, 111, 118] },
        white: { name: "White", fill: [255, 255, 255], under: [236, 240, 246] },
      };
      const settingsValid = {
        theme: (v) => THEME_LIST.some(([k]) => k === v),
        textSize: (v) => v in TEXT_SIZES,
        layout: (v) => ["auto", "touch", "mouse"].includes(v),
        crossColor: (v) => /^#[0-9a-f]{6}$/i.test(v),
        crossOpacity: (v) => Number.isFinite(v) && v >= 10 && v <= 100,
        crossWidth: (v) => Number.isFinite(v) && v >= 1 && v <= 4,
        crossGap: (v) => Number.isFinite(v) && v >= 0 && v <= 40,
        sliceBg: (v) => v in SLICE_BGS,
        defaultLut: (v) => typeof v === "string" && !!LUT_NAMES[v],
        wheel: (v) => v === "zoom" || v === "slice",
        viewGrid: (v) => v === "auto" || v === "file",
        regCols: (v) => Number.isInteger(v) && v >= 1 && v <= 12,
        newBackground: (v) => v === "keep" || v === "hide",
        openZeros: (v) => v === "keep" || v === "ignore",
        meshUpdate: (v) => v === "version" || v === "request",
        readoutMode: (v) => v === "crosshair" || v === "pointer" || v === "both",
      };
      // MARVIN 1.0 (LP3b, plan 11.2): notes about colour maps of 5.0d that were replaced while the settings
      // were read ("the Heat colour map was removed: …"); shown once by the caller, then emptied.
      let settingsLutNotes = [];
      function cleanSettings(s) {
        const out = { ...SETTINGS_DEFAULTS };
        if (s && typeof s === "object")
          for (const k of Object.keys(SETTINGS_DEFAULTS)) {
            let v = s[k];
            if (typeof SETTINGS_DEFAULTS[k] === "number") v = Number(v);
            // An old colour-map key (fs_jet, fs_heat, …; LUT_OLD_KEYS in 02_luts.js) becomes the map used
            // now, with its note, instead of falling back to the default without a word
            if (k === "defaultLut" && typeof v === "string" && LUT_OLD_KEYS[v]) {
              const note = LUT_OLD_KEYS[v][1];
              if (note) settingsLutNotes.push(`Colour map of new volumes: ${note}`);
              v = lutCurrentKey(v);
            }
            if (v !== undefined && settingsValid[k](v)) out[k] = v;
          }
        return out;
      }
      function loadSettings() {
        try {
          return cleanSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null"));
        } catch (e) {
          return { ...SETTINGS_DEFAULTS }; // private window or blocked storage
        }
      }
      function saveSettings() {
        try {
          localStorage.setItem(SETTINGS_KEY, JSON.stringify(dpSettings));
        } catch (e) {
          /* not kept: fine */
        }
      }
      let dpSettings = loadSettings();
      let themeRGBCache = {};

      // ---------- read by the rest of the app ----------
      function settingsWheelIsSlice() {
        return dpSettings.wheel === "slice";
      }
      function settingsDefaultLut() {
        return dpSettings.defaultLut;
      }
      // true: voxels below Mmin of a newly opened volume are transparent (Settings ▸ Files)
      function settingsNewBackgroundHidden() {
        return dpSettings.newBackground === "hide";
      }
      function hexToRGB(h) {
        return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
      }
      function crosshairStyle() {
        const [r, g, b] = hexToRGB(dpSettings.crossColor);
        return { stroke: `rgba(${r}, ${g}, ${b}, ${dpSettings.crossOpacity / 100})`, width: dpSettings.crossWidth, gap: dpSettings.crossGap };
      }
      // "R G B" theme variables for the canvas code: themeRGB("canvas-panel", 0.5)
      function themeRGB(name, alpha = 1) {
        let v = themeRGBCache[name];
        if (v === undefined) {
          v = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim().split(/\s+/).map(Number);
          if (v.length !== 3 || v.some((x) => !Number.isFinite(x))) v = [128, 128, 128];
          themeRGBCache[name] = v;
        }
        return alpha >= 1 ? `rgb(${v[0]}, ${v[1]}, ${v[2]})` : `rgba(${v[0]}, ${v[1]}, ${v[2]}, ${alpha})`;
      }
      const abgr = ([r, g, b]) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;

      // ---------- apply ----------
      // Theme and text size go on <html> at once (also before the app starts: no flash)
      function applyPageSettings() {
        const root = document.documentElement;
        root.dataset.theme = dpSettings.theme;
        root.classList.toggle("dark", dpSettings.theme !== "light");
        root.style.setProperty("--ts", String(TEXT_SIZES[dpSettings.textSize]));
        const bg = SLICE_BGS[dpSettings.sliceBg];
        root.style.setProperty("--slice-bg", `rgb(${bg.fill.join(" ")})`);
        themeRGBCache = {};
      }
      function applySettings() {
        applyPageSettings();
        // the Register column heads get their height again (text size)
        if (typeof regFitHeads === "function")
          requestAnimationFrame(() => {
            try {
              regFitHeads();
            } catch (err) {}
          });
        const bg = SLICE_BGS[dpSettings.sliceBg];
        setSliceBackground(bg.fill, bg.under);
        if (typeof applyLayoutPreset === "function" && document.body.dataset.ws) applyLayoutPreset(dpSettings.layout);
        // Register: the number of volume columns side by side
        if (typeof regUI === "object" && regUI.maxCols !== dpSettings.regCols) {
          regUI.maxCols = dpSettings.regCols;
          if (typeof regActive === "function" && regActive()) regBuild(true);
        }
        if (typeof updateHint === "function") updateHint();
        markViewsDirty();
        request3D();
      }
      function setSetting(key, value) {
        const next = cleanSettings({ ...dpSettings, [key]: value });
        if (next[key] !== (typeof SETTINGS_DEFAULTS[key] === "number" ? Number(value) : value)) return showToast("That value is not allowed here");
        dpSettings = next;
        saveSettings();
        applySettings();
        renderSettings();
      }
      async function resetSettings() {
        if (!confirm("Reset every setting to its default? (Files, segmentations and versions are not touched.)")) return;
        dpSettings = { ...SETTINGS_DEFAULTS };
        saveSettings();
        try {
          await History.setAutosaveMinutes(10);
        } catch (e) {}
        applySettings();
        renderSettings();
        showToast("Settings reset to the defaults");
      }
      function exportSettings() {
        const doc = {
          app: "MARVIN",
          kind: "settings",
          appVersion: APP_VERSION,
          saved: new Date().toISOString(),
          settings: dpSettings,
          versionMinutes: History.autosaveMinutes(),
        };
        safeSaveFile(new Blob([JSON.stringify(doc, null, 2) + "\n"], { type: "application/json" }), "marvin_settings.json", {
          title: "Export MARVIN settings (.json)",
        }).then((res) => {
          if (res && res.method === "test-stub") showToast("Settings saved as marvin_settings.json");
        });
      }
      async function importSettingsFile(file) {
        if (!file) return;
        let doc;
        try {
          doc = JSON.parse(await file.text());
        } catch (e) {
          return showToast(`${file.name}: not a JSON file`);
        }
        if (!doc || doc.kind !== "settings" || !doc.settings) return showToast(`${file.name}: not a MARVIN settings file`);
        const before = JSON.stringify(dpSettings);
        dpSettings = cleanSettings(doc.settings);
        // MARVIN 1.0: an old colour-map key that was replaced (fs_jet → jet) counts as read, not as skipped
        const asRead = (k) => (k === "defaultLut" ? lutCurrentKey(doc.settings[k]) : typeof SETTINGS_DEFAULTS[k] === "number" ? Number(doc.settings[k]) : doc.settings[k]);
        const skipped = Object.keys(doc.settings).filter((k) => k in SETTINGS_DEFAULTS && JSON.stringify(dpSettings[k]) !== JSON.stringify(asRead(k)));
        saveSettings();
        if (Number.isFinite(Number(doc.versionMinutes))) {
          try {
            await History.setAutosaveMinutes(Number(doc.versionMinutes));
          } catch (e) {}
        }
        applySettings();
        renderSettings();
        // MARVIN 1.0: a replaced colour map (settingsLutNotes, filled by cleanSettings) is named in the same message
        const lutNote = settingsLutNotes.length ? `. ${settingsLutNotes.join("; ")}` : "";
        settingsLutNotes = [];
        showToast(
          `Settings read from ${file.name}${skipped.length ? ` (not valid, kept as before: ${skipped.join(", ")})` : ""}${before === JSON.stringify(dpSettings) ? ": nothing changed" : ""}${lutNote}`,
        );
      }

      // ---------- the Settings window ----------
      // v5.0d (stage D, WP1d): two tabs, General (#settingsBody, as in 5.0c) and Keys (#settingsKeysBody,
      // drawn by renderKeysSettings in 35_keys.js). The dialog opens on General unless asked otherwise;
      // a listening box or an open question of the Keys tab does not survive closing the dialog.
      function openSettings(tab = "general") {
        renderSettings();
        if (typeof keysUI === "object") {
          keysUI.listen = null;
          keysUI.ask = null;
          keysUI.msg = null;
        }
        settingsShowTab(tab);
        openModal("settingsModal");
      }
      // Show one tab of the Settings dialog: the tab buttons' state (dp-on, aria-selected) and which body
      // is shown; the Keys body is drawn when it is shown
      function settingsShowTab(tab) {
        const keys = tab === "keys";
        for (const b of document.querySelectorAll("[data-set-tab]")) {
          const on = b.dataset.setTab === (keys ? "keys" : "general");
          b.classList.toggle("dp-on", on);
          b.setAttribute("aria-selected", String(on));
        }
        const general = document.getElementById("settingsBody");
        const keysBody = document.getElementById("settingsKeysBody");
        if (general) general.classList.toggle("hidden", keys);
        if (keysBody) keysBody.classList.toggle("hidden", !keys);
        if (keys && typeof renderKeysSettings === "function") renderKeysSettings();
      }
      function renderSettings() {
        const body = document.getElementById("settingsBody");
        if (!body) return;
        const S = dpSettings;
        const seg = (key, opts, label) =>
          `<div class="dp-set-row"><span class="dp-set-label" id="setl_${key}">${label}</span><div class="dp-seg" role="radiogroup" aria-labelledby="setl_${key}">${opts
            .map(([v, t, extra = ""]) => `<button type="button" role="radio" aria-checked="${S[key] === v}" class="${S[key] === v ? "dp-on" : ""}" data-set="${key}" data-val="${escapeHtml(String(v))}">${extra}${escapeHtml(t)}</button>`)
            .join("")}</div></div>`;
        const swatch = (th) => `<span class="dp-theme-sw dp-theme-sw-${th}" aria-hidden="true"></span>`;
        const lutOpts = LUT_GROUPS.map(
          (g) => `<optgroup label="${escapeHtml(g.name)}">${g.items.map(([id, name]) => `<option value="${id}"${id === S.defaultLut ? " selected" : ""}>${escapeHtml(name)}</option>`).join("")}</optgroup>`,
        ).join("");
        const device = detectTouchDevice() ? "Touch" : "Mouse";
        body.innerHTML = `
          <section class="dp-set-sec"><h4>Look</h4>
            ${seg("theme", THEME_LIST.map(([k, t]) => [k, t, swatch(k)]), "Theme")}
            ${seg("textSize", [["S", "S"], ["M", "M"], ["L", "L"], ["XL", "XL"]], "Text size")}
            <p class="dp-set-note">S, M, L, XL = 87.5, 100, 115, 130 % of the normal size. The slice views stay dark in every theme.</p>
          </section>
          <section class="dp-set-sec"><h4>Layout</h4>
            ${seg("layout", [["auto", `From the device (${device})`], ["touch", "Touch"], ["mouse", "Mouse and keyboard"]], "Layout")}
            <!-- v5.0d (stage D, WP6, extra): the Show menu of the rail, mirrored (34_canvasplus.js dpcRenderSetShow) -->
            <div class="dp-set-row dpc-only"><span class="dp-set-label">Pinned cards</span><div id="dpcSetShow" class="dpc-setshow" role="group" aria-label="Pinned cards, as in the Show menu"></div></div>
            <p class="dp-set-note">Touch: larger buttons, the tool strip at the bottom, the left bar slides over the views, long press for menus. Mouse: compact, the tool strip under the top bar, right-click menus, tooltips with the shortcut.</p>
          </section>
          <section class="dp-set-sec"><h4>Views</h4>
            <div class="dp-set-row"><label class="dp-set-label" for="setCrossColor">Crosshair colour</label>
              <div class="flex items-center gap-2"><input id="setCrossColor" type="color" value="${S.crossColor}" data-set-input="crossColor" class="dp-set-color" />
              <label class="flex items-center gap-1">Opacity <input type="range" min="10" max="100" step="5" value="${S.crossOpacity}" data-set-input="crossOpacity" aria-label="Crosshair opacity" /><span class="dp-set-num">${S.crossOpacity} %</span></label></div></div>
            <div class="dp-set-row"><label class="dp-set-label" for="setCrossWidth">Crosshair thickness</label>
              <div class="flex items-center gap-2"><input id="setCrossWidth" type="range" min="1" max="4" step="1" value="${S.crossWidth}" data-set-input="crossWidth" /><span class="dp-set-num">${S.crossWidth} px</span></div></div>
            <div class="dp-set-row"><label class="dp-set-label" for="setCrossGap">Gap at the crosshair centre</label>
              <div class="flex items-center gap-2"><input id="setCrossGap" type="range" min="0" max="40" step="2" value="${S.crossGap}" data-set-input="crossGap" /><span class="dp-set-num">${S.crossGap} px</span></div></div>
            <div class="dp-set-row"><label class="dp-set-label" for="setSliceBg">Slice background</label>
              <select id="setSliceBg" data-set-input="sliceBg" class="dp-set-select">${Object.entries(SLICE_BGS).map(([k, b]) => `<option value="${k}"${k === S.sliceBg ? " selected" : ""}>${b.name}</option>`).join("")}</select></div>
            ${seg("wheel", [["zoom", "Zoom"], ["slice", "Slice"]], "Mouse wheel")}
            <p class="dp-set-note">With "Slice", ${PAN_KEY} + wheel (or a pinch) still zooms.</p>
            ${seg("viewGrid", [["auto", "Sharpest file, all files"], ["file", "First or chosen file"]], "Display grid")}
            <p class="dp-set-note">Sharpest file: the picture has the finest voxel size of the visible files and shows all of them; the first file (or the one chosen with "Use as view grid") gives the direction of the slices. First or chosen file: that file's own voxels, as in v4.6. With a segmentation open the grid is always the segmented volume's.</p>
          </section>
          <section class="dp-set-sec"><h4>3D view</h4>
            ${seg("meshUpdate", [["version", "With each version"], ["request", "Only on request"]], "Label surfaces are rebuilt")}
            <p class="dp-set-note">With each version: when a version is saved (automatically every few minutes, or named), the surfaces whose label changed are made again, unless their “Auto-update” is off (Objects ▸ ⋯). Only on request: with Rebuild or “+ Label surface”.</p>
          </section>
          <section class="dp-set-sec"><h4>Files and versions</h4>
            <div class="dp-set-row"><label class="dp-set-label" for="setDefaultLut">Colour map of new volumes</label>
              <select id="setDefaultLut" data-set-input="defaultLut" class="dp-set-select">${lutOpts}</select></div>
            <p class="dp-set-note">Every volume opens at 100 % opacity with this map (gray unless changed); label maps keep their colour table.</p>
            ${seg("newBackground", [["keep", "Shown"], ["hide", "Transparent"]], "Voxels below Mmin in a new volume")}
            <p class="dp-set-note">Shown (default): a newly opened volume covers the ones below it, background included; turn its opacity down or switch "values below Mmin" off per file. Transparent: its background is see-through, as in 5.0b.</p>
            ${seg("openZeros", [["keep", "Counted"], ["ignore", "Left out"]], "Zero voxels in the 8-bit range")}
            <p class="dp-set-note">How the Open dialog starts its "ignore zeros (background)" box: the 1–99 % range of an 8-bit volume counts the zero voxels (default) or leaves them out.</p>
            <div class="dp-set-row"><label class="dp-set-label" for="setRegCols">Volumes side by side in Register</label>
              <div class="flex items-center gap-2"><input id="setRegCols" type="number" min="1" max="12" step="1" value="${S.regCols}" data-set-input="regCols" class="dp-set-select w-20" /><span class="dp-set-num">1 to 12 columns (Merged counts as one); more scroll sideways</span></div></div>
            <div class="dp-set-row"><label class="dp-set-label" for="setVersionMin">Minutes between automatic versions</label>
              <div class="flex items-center gap-2"><input id="setVersionMin" type="number" min="1" max="30" step="1" value="${History.autosaveMinutes()}" class="dp-set-select w-20" /><span class="dp-set-num">1 to 30</span></div></div>
          </section>
          <section class="dp-set-sec dp-set-actions">
            <button type="button" class="dp-btn" data-set-act="export">Export settings…</button>
            <button type="button" class="dp-btn" data-set-act="import">Import settings…</button>
            <button type="button" class="dp-btn" data-set-act="reset" title="Every setting back to its default. Cannot be undone (files, segmentations and versions are not touched).">Reset to defaults</button>
            <input id="setImportFile" type="file" accept=".json,application/json" class="hidden" />
            <span class="dp-set-note">Kept by this browser for this address.</span>
          </section>`;
        // v5.0d (stage D, WP6, extra): fill the mirror of the Show menu (Mouse layout only, 34_canvasplus.js)
        if (typeof dpcRenderSetShow === "function") dpcRenderSetShow();
      }
      function bindSettings() {
        const body = document.getElementById("settingsBody");
        if (!body) return;
        // v5.0d (WP1d): the General / Keys tab buttons (page.html, above the two bodies)
        for (const b of document.querySelectorAll("[data-set-tab]")) b.addEventListener("click", () => settingsShowTab(b.dataset.setTab));
        body.addEventListener("click", (e) => {
          // v5.0d (extra): a row of the mirrored Show menu acts as in the Show menu (34_canvasplus.js)
          if (e.target.closest("#dpcSetShow [data-dpc-show]") && typeof dpcShowMenuClick === "function") return dpcShowMenuClick(e);
          const b = e.target.closest("[data-set]");
          if (b) return setSetting(b.dataset.set, b.dataset.val);
          const a = e.target.closest("[data-set-act]");
          if (!a) return;
          if (a.dataset.setAct === "export") exportSettings();
          else if (a.dataset.setAct === "reset") resetSettings();
          else if (a.dataset.setAct === "import") document.getElementById("setImportFile").click();
        });
        body.addEventListener("input", (e) => {
          const t = e.target;
          if (!t.dataset.setInput || t.type !== "range") return;
          const num = t.parentElement.querySelector(".dp-set-num");
          if (num) num.textContent = `${t.value}${t.dataset.setInput === "crossOpacity" ? " %" : " px"}`;
          dpSettings = cleanSettings({ ...dpSettings, [t.dataset.setInput]: Number(t.value) });
          markOverlayDirty();
        });
        body.addEventListener("change", (e) => {
          const t = e.target;
          if (t.id === "setImportFile") {
            importSettingsFile(t.files && t.files[0]);
            t.value = "";
            return;
          }
          if (t.id === "setVersionMin") {
            History.setAutosaveMinutes(t.value).then((v) => (t.value = v));
            return;
          }
          if (t.dataset.setInput) setSetting(t.dataset.setInput, t.type === "range" || t.type === "number" ? Number(t.value) : t.value);
        });
        // keyboard: arrows move inside a group of choices
        body.addEventListener("keydown", (e) => {
          const b = e.target.closest("[data-set]");
          if (!b || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
          const all = [...b.parentElement.querySelectorAll("[data-set]")];
          const n = all.indexOf(b) + (e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1);
          const next = all[(n + all.length) % all.length];
          e.preventDefault();
          setSetting(next.dataset.set, next.dataset.val);
          const again = document.querySelector(`#settingsBody [data-set="${next.dataset.set}"][data-val="${next.dataset.val}"]`);
          if (again) again.focus();
        });
        applySettings();
        // MARVIN 1.0: settings saved by 5.0d that named a removed colour map: one note, after the start-up
        // messages (2 s), and saved at once so it is shown only this one time
        if (settingsLutNotes.length) {
          const note = settingsLutNotes.join("; ");
          settingsLutNotes = [];
          saveSettings();
          setTimeout(() => showToast(note), 2000);
        }
      }
      applyPageSettings();
