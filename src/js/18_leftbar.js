      /*************************************************************************
       * 21. LEFT BAR: Files / Visualization / Transform / Landmarks / Steps / Segmentation, resizable
       *************************************************************************/
      // Collapsible sections. Files lists every open file with its slot number (top of the
      // list = drawn on top, as in Freeview), Visualization holds the colour coding; both are
      // in the two workspaces. Display adds Segmentation (brush, threshold lock, label overlay),
      // Register adds Transform (alignment tools) and Landmarks; Steps (the Undo / Redo record of
      // transforms, landmarks and tag points) is in both. Which sections are there is
      // decided by the workspace alone (top bar, T); a click on a section's header only folds or
      // unfolds that section (v5.0c, the 5.0c request list item 1: before, folding Transform left
      // Register and unfolding Segmentation left it too). The folded / unfolded state of every
      // section and the width (dragged at the right edge) are kept in this browser.
      // rec = Steps (v5.0c, 27_record.js): the step record of transforms, landmarks and tag points,
      // in both workspaces, folded at first (its header shows how many steps there are)
      // MARVIN 1.3: register cross & labels alongside the 6 classic sections so
      // collapse state and aria-expanded stay consistent everywhere and popovers auto-unfold them.
      // MARVIN 1.7: default right-bar sections ("At the crosshair", "Colour", "Files") start collapsed;
      // Processing Tools stays expanded when the Processing Tools tab is active.
      const leftBar = { open: { proc: true, cross: false, vis: false, files: false, labels: false, xfm: false, lm: false, rec: false, seg: false }, width: 292 }; // (v5.0d, WP6: the dock's width, LEFTBAR_DEFAULT)
      const LEFTBAR_SECTIONS = ["proc", "cross", "vis", "files", "labels", "xfm", "lm", "rec", "seg"];
      const LB_ICO_CLOCK = `<svg class="dp-ico-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>`;
      const LB_ICO_X = `<svg class="dp-ico-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
      const LEFTBAR_KEY = "marvin-leftbar"; // MARVIN 1.0: was "mni-displaypad-leftbar" (copied once, 00a_storage_names.js)
      const LEFTBAR_MIN = 220,
        LEFTBAR_MAX = 560,
        LEFTBAR_DEFAULT = 292; // v5.0d (stage D, WP6): the dock of style D is 292 px wide (5.0c: 320)

      function leftBarLoad() {
        try {
          const s = JSON.parse(localStorage.getItem(LEFTBAR_KEY) || "null");
          if (!s) return;
          if (Number.isFinite(s.width)) leftBar.width = s.width;
          if (s.open) for (const k of LEFTBAR_SECTIONS) if (typeof s.open[k] === "boolean") leftBar.open[k] = s.open[k];
        } catch (err) {
          /* private window or blocked storage: defaults */
        }
      }
      function leftBarSave() {
        try {
          const open = {};
          for (const k of LEFTBAR_SECTIONS) open[k] = !!leftBar.open[k];
          localStorage.setItem(LEFTBAR_KEY, JSON.stringify({ width: leftBar.width, open }));
        } catch (err) {
          /* not kept: fine */
        }
      }
      function paintLeftSection(name) {
        const sec = document.getElementById(`sec_${name}`);
        if (!sec) return;
        const open = !!leftBar.open[name];
        sec.classList.toggle("dp-sec-closed", !open);
        const head = sec.querySelector(".dp-sec-head");
        if (head) head.setAttribute("aria-expanded", String(open));
      }
      function revealLeftSection(name) {
        const sec = document.getElementById(`sec_${name}`);
        if (sec && sec.scrollIntoView) sec.scrollIntoView({ block: "nearest" });
      }
      // Unfolds (open = true) or folds one section and nothing else: no workspace change, no
      // tool change. Used by the header clicks, the L key (Files) and Fine-tune by hand (xfm).
      function setLeftSection(name, open) {
        open = !!open;
        leftBar.open[name] = open;
        if (name === "files") {
          layerUI.open = open;
          if (open) renderLayersPanel();
        }
        paintLeftSection(name);
        if (open) requestAnimationFrame(() => revealLeftSection(name));
        leftBarSave();
        if (typeof dpcRenderInsBar === "function") dpcRenderInsBar();
      }
      // MARVIN 1.5: Collapse all / Show all sections of the active workspace in one click.
      function setAllLeftSections(open) {
        open = !!open;
        const ws = typeof dpcWs === "function" ? dpcWs() : (typeof ui50 === "object" && ui50.ws === "register" ? "register" : "display");
        const targetSecs = typeof dpcCardsOf === "function"
          ? dpcCardsOf(ws).map((c) => c.left).filter(Boolean)
          : LEFTBAR_SECTIONS;
        for (const name of targetSecs) {
          leftBar.open[name] = open;
          if (name === "files") {
            layerUI.open = open;
            if (open) renderLayersPanel();
          }
          paintLeftSection(name);
        }
        leftBarSave();
        if (typeof dpcRenderInsBar === "function") dpcRenderInsBar();
      }
      // (kept for older callers) the same as setLeftSection
      function leftSectionShown(name, open) {
        setLeftSection(name, open);
      }
      function toggleLeftSection(name) {
        setLeftSection(name, !leftBar.open[name]);
      }

      // ---------- section headers and the Segmentation status ----------
      function renderLeftBarInfo() {
        const set = (id, text) => {
          const el = document.getElementById(id);
          if (el && el.textContent !== text) el.textContent = text;
        };
        const n = layers.length;
        set("secInfo_files", isDemo ? "demo" : `${n} file${n === 1 ? "" : "s"}`);
        set("secInfo_xfm", alignUI.open && alignUI.layer ? `#${layerSlot(alignUI.layer)} ${alignUI.layer.name}` : "");
        set("secInfo_seg", isDemo ? "demo labels" : labelVolume ? History.segmentationName() || "open" : "none");
        set("secInfo_vis", dispLayer || anchorLayer ? `#${layerSlot(dispLayer || anchorLayer)}` : "");
        renderSegSection();
        if (typeof procLayersChanged === "function") procLayersChanged();
        if (typeof ui50AfterChange === "function") ui50AfterChange();
        // v5.0d (stage D, WP6): the file chips of the top bar follow the Files list (34_canvasplus.js)
        if (typeof dpcRenderChips === "function") dpcRenderChips();
      }
      // v4.4: where the open segmentation is written, with Copy path / Rename… / Find project folder…
      function segFolderLine() {
        const fi = History.folderInfo();
        const b = (act, label, title, tone = "") => `<button type="button" class="dp-btn ${tone} py-0 text-fs10" data-seg="${act}" title="${escapeHtml(title)}">${label}</button>`;
        const rename = b("rename", "Rename…", "One new name for the segmentation, its project folder, labels file and colour table");
        if (fi.state === "missing")
          return `<div class="text-fs10 text-amber-300" data-seg-folder="missing">Project folder not found: <span class="font-mono-tech break-all">${escapeHtml(fi.dir)}</span>. Edits are safe in this browser.</div>
            <div class="flex flex-wrap gap-1 mt-0.5">${b("find", "Find project folder…", "Point to the project folder where it is now", "dp-btn-primary")}</div>`;
        if (fi.state === "ok")
          return `<div class="text-fs10 text-slate-400" data-seg-folder="ok">Project folder <span class="font-mono-tech text-slate-300 break-all" data-seg-path>${escapeHtml(fi.dir)}</span></div>
            <div class="flex flex-wrap gap-1 mt-0.5">${fi.full ? b("copy-path", "Copy path", "Copy the full path of the project folder") : ""}${rename}</div>`;
        if (fi.state === "permission")
          return `<div class="text-fs10 text-amber-300" data-seg-folder="permission">Project folder <span class="font-mono-tech break-all">${escapeHtml(fi.dir)}</span> needs permission again (Versions ▸ Reconnect folder).</div>`;
        if (fi.state === "busy") return '<div class="text-fs10 text-amber-300" data-seg-folder="busy">Renaming the project folder…</div>';
        return `<div class="text-fs10 text-slate-500" data-seg-folder="none">No project folder: kept in browser storage only (Versions ▸ Choose project folder).</div>
            <div class="flex flex-wrap gap-1 mt-0.5">${rename}</div>`;
      }
      function renderSegSection() {
        const el = document.getElementById("segSectionStatus");
        if (!el) return;
        let html;
        if (isDemo) html = '<div class="text-fs10 text-slate-400">Demo labels on the synthetic phantom (not saved). Open a scan to start a real segmentation.</div>';
        else if (labelVolume)
          html = `<div class="dp-layer-row dp-seg-row"><span class="dp-layer-name"><span class="dp-layer-badge dp-badge-seg">EDITING</span><span class="truncate">${escapeHtml(History.segmentationName() || "Labels")}</span></span>
            <button type="button" class="dp-icon-btn" data-seg="versions" title="Versions, project folder, autosave interval" aria-label="Versions">${LB_ICO_CLOCK}</button>
            <button type="button" class="dp-icon-btn" data-seg="close" title="Save and close the segmentation" aria-label="Close segmentation">${LB_ICO_X}</button></div>
            <div class="text-fs10 text-slate-500">On the voxels of ${anchorLayer ? `#${layerSlot(anchorLayer)} ` : ""}${escapeHtml(anchorLayer ? anchorLayer.name : "—")}; ${
              viewFrame.preview
                ? '<span class="text-amber-300/90" data-seg-frame="transform">Transform is open: the views are fixed in the world, so a moved volume moves on screen with its labels; painting pauses while it is shown moved.</span>'
                : '<span data-seg-frame="paint">the views follow this volume while the segmentation is open (painting view).</span>'
            }</div>
            ${segFolderLine()}`;
        else if (anchorLayer)
          html = `<div class="flex flex-wrap items-center gap-1"><span class="text-fs10 text-slate-400">No segmentation (viewer mode)</span>
            <button type="button" class="dp-btn dp-btn-primary" data-seg="new" title="Create an editable segmentation on the grid of a volume">New segmentation…</button></div>`;
        else html = '<div class="text-fs10 text-slate-400">Open a scan first.</div>';
        if (el.dataset.html !== html) {
          el.dataset.html = html;
          el.innerHTML = html;
        }
      }

      // ---------- width ----------
      // leftBar.width is the chosen width; narrow windows show at most 60 % of their width.
      // v5.0d (stage D, WP6): in style D the left bar is the dock at the right edge (34_canvasplus.js); with
      // the default width a window up to 1,250 px wide shows it 260 px wide (plan 5.6.2, the iPad's width)
      function setLeftBarWidth(w, keep = true) {
        leftBar.width = Math.round(Math.max(LEFTBAR_MIN, Math.min(LEFTBAR_MAX, w)));
        const chosen = leftBar.width === LEFTBAR_DEFAULT && window.innerWidth <= 1250 ? 260 : leftBar.width;
        const shown = Math.max(LEFTBAR_MIN, Math.min(chosen, Math.round(window.innerWidth * 0.6)));
        document.documentElement.style.setProperty("--dp-left-w", `${shown}px`);
        if (keep) leftBarSave();
      }
      function bindLeftBar() {
        leftBarLoad();
        setLeftBarWidth(leftBar.width, false);
        for (const k of Object.keys(leftBar.open)) paintLeftSection(k);
        layerUI.open = leftBar.open.files;
        if (typeof bindRecordPanel === "function") bindRecordPanel(); // the Steps section
        const seg = document.getElementById("segSectionStatus");
        if (seg)
          seg.addEventListener("click", (e) => {
            const t = e.target.closest("[data-seg]");
            if (!t) return;
            if (t.dataset.seg === "new") openNewSegmentationDialog({});
            else if (t.dataset.seg === "versions") History.openModal();
            else if (t.dataset.seg === "close") closeSegmentationAsk();
            else if (t.dataset.seg === "rename") History.promptRename();
            else if (t.dataset.seg === "find") History.findFolder();
            else if (t.dataset.seg === "copy-path") History.copyText(History.folderInfo().dir);
          });
        const h = document.getElementById("leftBarResizer");
        if (h) {
          let drag = null;
          h.addEventListener("pointerdown", (e) => {
            drag = { id: e.pointerId, x0: e.clientX, w0: leftBar.width };
            try {
              h.setPointerCapture(e.pointerId);
            } catch (err) {}
            h.classList.add("dp-resizing");
            e.preventDefault();
          });
          h.addEventListener("pointermove", (e) => {
            if (!drag || e.pointerId !== drag.id) return;
            // v5.0d (stage D, WP6): the handle is at the dock's left edge, so dragging left widens it
            setLeftBarWidth(drag.w0 - (e.clientX - drag.x0), false);
          });
          const end = () => {
            if (!drag) return;
            drag = null;
            h.classList.remove("dp-resizing");
            leftBarSave();
          };
          for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) h.addEventListener(type, end);
          h.addEventListener("dblclick", () => setLeftBarWidth(LEFTBAR_DEFAULT));
        }
        window.addEventListener("resize", () => setLeftBarWidth(leftBar.width, false));
        renderLeftBarInfo();
      }
