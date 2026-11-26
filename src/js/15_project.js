      /*************************************************************************
       * 21. SEGMENTATIONS: "New segmentation" dialog, copying labels in, closing
       *************************************************************************/
      // MARVIN starts as a viewer: nothing can be painted until a segmentation exists.
      // A segmentation always lives on the voxel grid of one volume (the view grid) and is
      // written with that volume's header (same dimensions, voxel size, orientation and
      // origin). Creating one asks for a name, a file format, a colour table, the autosave
      // interval and the folder; the project folder <folder>/<name>/ is then created and
      // kept up to date by the version history (module 12).
      let requireSegTimer = 0;
      // Edit commands call this first. Without a segmentation it opens the dialog (once)
      // and returns false, so the command does nothing.
      function requireSegmentation() {
        if (labelVolume) return true;
        if (!requireSegTimer) {
          requireSegTimer = setTimeout(() => (requireSegTimer = 0), 1500);
          if (!anchorLayer) showToast("Open a scan first (Ctrl/⌘+O)");
          else {
            showToast("MARVIN is a viewer until you create a segmentation: fill in the dialog to start painting");
            openNewSegmentationDialog({});
          }
        }
        return false;
      }
      const SEG_FORMATS = {
        "nii.gz": "NIfTI-1, gzipped (.nii.gz)",
        nii: "NIfTI-1 (.nii)",
        mnc: "MINC 1 (.mnc; opens in every MINC tool)",
        "mnc.gz": "MINC 1, gzipped (.mnc.gz)",
      };
      const newSegUI = {
        ref: null, // volume layer whose grid and header the segmentation uses
        name: "",
        nameTouched: false,
        format: "nii.gz",
        start: "empty", // "empty" | "layer" | "file"
        fromLayer: null, // label layer copied in
        initial: null, // labels read from a file (already on the grid of initialGrid)
        initialName: "",
        initialGrid: null,
        lut: "current", // "neutral" | "current" | "layer" | "file" (MARVIN 1.0: the built-in FreeSurfer table "fs" was removed)
        lutRows: null,
        lutName: "",
        autosave: 10,
        where: "browser", // "folder" | "browser"
        folder: null, // FileSystemDirectoryHandle (the scan's folder normally)
        folderFor: "", // fingerprint of the scan that folder was chosen for
        busy: false,
      };
      function segFormatOfFile(name) {
        const n = String(name || "").toLowerCase();
        if (/\.mnc\.gz$/.test(n)) return "mnc.gz";
        if (/\.mnc$/.test(n)) return "mnc";
        if (/\.nii$/.test(n)) return "nii";
        return "nii.gz";
      }
      // true while the label table is still the built-in example set (names and colours unchanged)
      function isExampleLabelTable() {
        if (labelTable.size !== DEFAULT_LABELS.length + 1) return false;
        return DEFAULT_LABELS.every(([id, name, , color]) => {
          const d = labelTable.get(id);
          return !!d && d.name === name && d.color === color;
        });
      }
      function defaultSegName(L) {
        return `${fileBase(L ? L.fileName || L.name : "scan")}_seg`;
      }
      function openNewSegmentationDialog(o = {}) {
        if (!anchorLayer || isDemo) return showToast("Open a scan first: a segmentation uses the header of a real volume");
        if (newSegUI.busy) return;
        const ref = o.ref && o.ref.kind === "volume" ? o.ref : anchorLayer;
        Object.assign(newSegUI, {
          ref,
          name: defaultSegName(ref), // v4.4: always <scan>_seg, also when it starts from a labels file
          nameTouched: false,
          format: segFormatOfFile(o.initialName || ref.fileName),
          start: o.initial ? "file" : o.from ? "layer" : "empty",
          fromLayer: o.from || layers.find((x) => x.kind === "labels") || null,
          initial: o.initial || null,
          initialName: o.initialName || "",
          initialGrid: o.initial ? anchorLayer : null,
          // v4.5: numbered labels unless a colour table came with the file or the table was changed
          lut: o.lutRows ? "file" : o.from ? "layer" : isExampleLabelTable() ? "neutral" : "current",
          lutRows: o.lutRows || null,
          lutName: o.lutRows ? "colour table opened with the file" : "",
          autosave: History.autosaveMinutes(),
          where: FSA_DIR ? "folder" : "browser",
          folder: (lastScanLocation && lastScanLocation.dir) || (newSegUI.folderFor && newSegUI.folderFor === ref.fingerprint ? newSegUI.folder : null),
        });
        openModal("newSegModal");
        renderNewSegDialog();
        refreshNewSegFolderPath();
      }
      // Full path of the chosen folder, when MARVIN knows where it is (see History.locate)
      async function refreshNewSegFolderPath() {
        const u = newSegUI,
          h = u.folder;
        const full = h ? await History.locate(h) : "";
        if (newSegUI !== u || u.folder !== h) return;
        u.folderPath = full;
        u.folderPathFor = h;
        if (isModalOpen("newSegModal")) renderNewSegDialog();
      }
      function newSegPaths() {
        const s = History.slug(newSegUI.name || "segmentation");
        return { dir: s, file: `${s}.${newSegUI.format}` };
      }
      function renderNewSegDialog() {
        const body = document.getElementById("newSegModalBody");
        if (!body) return;
        const u = newSegUI;
        const vols = volumeLayers();
        const labs = layers.filter((x) => x.kind === "labels");
        const p = newSegPaths();
        const R = u.ref || anchorLayer;
        const vox = axisLengths(R.A).map((v) => v.toFixed(3).replace(/\.?0+$/, "")).join(" × ");
        const opt = (v, text, sel) => `<option value="${escapeHtml(v)}"${sel ? " selected" : ""}>${escapeHtml(text)}</option>`;
        const fileLocked = u.start === "file";
        // the chosen folder: its full path when known, else its name
        const full = u.folder && u.folderPathFor === u.folder ? u.folderPath || "" : "";
        const sep = full ? History.pathSep(full) : "/";
        const folderShown = u.folder ? (full ? (/[\\/]$/.test(full) ? full : full + sep) : `${u.folder.name}/`) : "";
        const folderTxt = !FSA_DIR
          ? `<div class="text-fs11 text-slate-400 leading-relaxed">${
              IS_IPAD ? "On iPad (Safari)" : "In this browser"
            } a web page cannot write into your folders. The segmentation is kept safely in browser storage (every edit is journaled at once, a full version every ${u.autosave} min),
              and <b>Versions ▸ Save project (ZIP)${IS_IPAD ? " to Files" : ""}</b> writes the whole project folder (labels in the chosen format, colour table, versions, history) as one ZIP that you can put next to the scan.</div>`
          : `<div class="flex flex-col gap-1.5 text-fs11 text-slate-300">
              <label class="flex items-center gap-2"><input type="radio" name="nsWhere" data-ns="where" value="folder" ${u.where === "folder" ? "checked" : ""}/>
                Project folder on disk ${u.folder ? `<b class="font-mono-tech text-slate-100 break-all" data-nsp="full">${escapeHtml(folderShown)}<span data-nsp="dir">${escapeHtml(p.dir)}</span>${escapeHtml(sep)}</b>` : "<i>(choose the scan's folder)</i>"}</label>
              <div class="flex flex-wrap items-center gap-2 pl-6"><button type="button" class="dp-btn" data-ns="pickfolder">${u.folder ? "Change folder…" : "Choose the scan's folder…"}</button>
                <span class="text-slate-500">The picker opens in the folder of the scan when the browser knows it; MARVIN creates the sub-folder <span class="font-mono-tech"><span data-nsp="dir">${escapeHtml(p.dir)}</span>/</span> inside.</span></div>
              <label class="flex items-center gap-2"><input type="radio" name="nsWhere" data-ns="where" value="browser" ${u.where === "browser" ? "checked" : ""}/> Browser storage only (save a project ZIP later)</label>
            </div>`;
        // (v5.0d, WP1c: the open files are named with their numbers by place, fileTag in 12_layers.js)
        body.innerHTML = `
          <div class="grid grid-cols-[8.5rem_1fr] gap-x-3 gap-y-2.5 items-center text-xs">
            <span class="text-slate-400">Voxel grid + header</span>
            <span><select class="dp-input w-full" data-ns="ref" ${fileLocked ? "disabled" : ""}>${vols.map((L) => opt(L.id, `${fileTag(L)}${L === anchorLayer ? " (view grid)" : ""}`, L === R)).join("")}</select>
              <span class="block text-fs10 text-slate-500 mt-0.5">${R.dims.join(" × ")} voxels · ${vox} mm · ${escapeHtml(fileTagText(R.fileName, R))}${
                fileLocked ? " · fixed by the label file" : R !== anchorLayer ? " · the views will switch to this grid" : ""
              }</span></span>
            <span class="text-slate-400">Name</span>
            <input class="dp-input w-full" data-ns="name" value="${escapeHtml(u.name)}" maxlength="100" autocomplete="off" spellcheck="false"/>
            <span class="text-slate-400">Labels file format</span>
            <select class="dp-input w-full" data-ns="format">${Object.entries(SEG_FORMATS).map(([k, v]) => opt(k, v, k === u.format)).join("")}</select>
            <span class="text-slate-400">Start from</span>
            <span class="flex flex-col gap-1">
              <label class="flex items-center gap-2"><input type="radio" name="nsStart" data-ns="start" value="empty" ${u.start === "empty" ? "checked" : ""}/> empty (all 0)</label>
              ${
                labs.length
                  ? `<label class="flex items-center gap-2"><input type="radio" name="nsStart" data-ns="start" value="layer" ${u.start === "layer" ? "checked" : ""}/> a copy of the label map
                <select class="dp-input py-0" data-ns="fromLayer">${labs.map((L) => opt(L.id, fileTag(L), L === u.fromLayer)).join("")}</select></label>
                <span class="text-fs10 text-slate-500 pl-6">Copied voxel by voxel when it is on the same grid, otherwise resampled with nearest neighbour (its transform is used).</span>`
                  : ""
              }
              ${u.initial ? `<label class="flex items-center gap-2"><input type="radio" name="nsStart" data-ns="start" value="file" ${u.start === "file" ? "checked" : ""}/> the file ${escapeHtml(u.initialName)}</label>` : ""}
            </span>
            <span class="text-slate-400">Colour table</span>
            <span class="flex flex-wrap items-center gap-2"><select class="dp-input" data-ns="lut">
                ${opt("neutral", `numbered: Label 1 … Label ${NEUTRAL_LABELS.length} (no names)`, u.lut === "neutral")}
                ${opt("current", isExampleLabelTable() ? "the demo's example names (L-Hippocampus, …)" : `current label table (${labelTable.size} labels)`, u.lut === "current")}
                ${u.fromLayer ? opt("layer", `colours of ${fileTag(u.fromLayer)}`, u.lut === "layer") : ""}
                ${u.lutRows || u.lut === "file" ? opt("file", u.lutName || "from file", u.lut === "file") : ""}
              </select>
              <label class="dp-btn dp-file-btn" title="FreeSurfer LUT, ITK-SNAP label file, .tsv or .json">Load colour table…<input type="file" data-ns="lutfile" accept=".txt,.lut,.ctbl,.tsv,.csv,.json"/></label></span>
            <span class="text-slate-400">Save a version every</span>
            <span class="flex items-center gap-2"><input type="number" class="dp-input w-16 text-right" min="1" max="30" step="1" data-ns="autosave" value="${u.autosave}"/> minutes (1 to 30) while there are new edits
              <span class="text-fs10 text-slate-500">· every single edit is stored at once anyway</span></span>
            <span class="text-slate-400 self-start pt-0.5">Where</span>
            ${folderTxt}
          </div>
          <div class="dp-panel text-fs11 text-slate-300 leading-relaxed">
            Creates <span class="font-mono-tech text-slate-100 break-all">${escapeHtml(u.where === "folder" && FSA_DIR && u.folder ? folderShown : "")}<span data-nsp="dir">${escapeHtml(p.dir)}</span>${escapeHtml(u.where === "folder" && FSA_DIR && u.folder ? sep : "/")}</span> with
            <span class="font-mono-tech" data-nsp="file">${escapeHtml(p.file)}</span> (the labels, header of ${escapeHtml(fileTag(R))}), <span class="font-mono-tech"><span data-nsp="dir">${escapeHtml(p.dir)}</span>.lut.txt</span>,
            <span class="font-mono-tech">versions/</span>, <span class="font-mono-tech">transforms/</span>, <span class="font-mono-tech">resampled/</span>, <span class="font-mono-tech">history.jsonl</span> and <span class="font-mono-tech">project.json</span>.
            Memory: ${fmtBytes(R.dims[0] * R.dims[1] * R.dims[2])} (8-bit labels; 16 or 32 bits only when IDs above 255 or 65535 are painted).
            ${labelVolume && !isDemo ? `<br/><b class="text-amber-300">The open segmentation "${escapeHtml(History.segmentationName() || "")}" is saved and closed first.</b>` : ""}
          </div>
          <div class="flex justify-end gap-2">
            <button type="button" class="dp-btn" data-ns="cancel">Cancel</button>
            <button type="button" class="dp-btn dp-btn-primary" data-ns="create" ${u.busy ? "disabled" : ""}>${u.busy ? "Creating…" : "Create segmentation"}</button>
          </div>`;
      }
      async function pickSegFolder() {
        const opts = { id: "mni-displaypad-scans", mode: "readwrite" };
        const start = lastScanLocation ? lastScanLocation.file || lastScanLocation.dir : openUI.folder;
        if (start) opts.startIn = start;
        try {
          newSegUI.folder = await window.showDirectoryPicker(opts);
          newSegUI.folderFor = (newSegUI.ref || anchorLayer).fingerprint || "";
          newSegUI.where = "folder";
          await History.askLocation(newSegUI.folder);
          await refreshNewSegFolderPath();
        } catch (err) {
          if (err && err.name !== "AbortError") showToast(`Folder: ${err.message}`);
        }
        renderNewSegDialog();
      }
      // Labels for the new segmentation on the grid of R (null = empty)
      async function initialLabelsFor(R) {
        const u = newSegUI;
        if (u.start === "file" && u.initial) {
          if (u.initialGrid && u.initialGrid !== R) throw new Error("the label file belongs to the grid it was opened on");
          return u.initial.length === R.dims[0] * R.dims[1] * R.dims[2] ? u.initial : null;
        }
        if (u.start === "layer" && u.fromLayer) {
          const S = u.fromLayer;
          const N = R.dims[0] * R.dims[1] * R.dims[2];
          const same = sameGeom(geomOf(S), geomOf(R)) && m4Close(S.T, R.T, 1e-9);
          if (same) return S.data.slice();
          showLoadProgress(`Resampling ${fileTag(S)} (nearest neighbour)`, 0);
          try {
            const spec = resampleSpec(S, R, "nearest", { memory: true });
            let out = labelArrayFor(spec.max, N);
            const chunk = 1 << 20;
            for (let s = 0; s < N; s += chunk) {
              const m = Math.min(chunk, N - s);
              spec.fill(s, m, out.subarray(s, s + m));
              if (((s / chunk) & 7) === 7) await yieldToUI();
            }
            return out;
          } finally {
            hideLoadProgress();
          }
        }
        return null;
      }
      async function createSegmentationFromDialog() {
        const u = newSegUI;
        if (u.busy) return;
        const name = String(u.name || "").trim();
        if (!name) return showToast("Give the segmentation a name");
        const R = u.ref || anchorLayer;
        let folder = null;
        if (FSA_DIR && u.where === "folder") {
          if (!u.folder) return showToast("Choose the folder for the project (normally the scan's folder), or pick Browser storage only");
          folder = u.folder;
          try {
            let perm = folder.queryPermission ? await folder.queryPermission({ mode: "readwrite" }) : "granted";
            if (perm !== "granted" && folder.requestPermission) perm = await folder.requestPermission({ mode: "readwrite" });
            if (perm !== "granted") return showToast("MARVIN may not write into that folder: allow it, or choose another folder");
          } catch (err) {
            return showToast(`Folder: ${err.message}`);
          }
          // Never overwrite another project: an existing <name>/project.json stops here
          const dirName = newSegPaths().dir;
          try {
            const sub = await folder.getDirectoryHandle(dirName);
            let has = false;
            try {
              await sub.getFileHandle("project.json");
              has = true;
            } catch (e) {}
            if (has) {
              if (confirm(`${folder.name}/${dirName}/ already holds a MARVIN segmentation.\n\nOK = open that one (Continue it)\nCancel = keep this dialog open to choose another name`)) {
                closeModal("newSegModal");
                await History.importProjectFolder(sub);
              }
              return;
            }
          } catch (e) {
            /* the folder does not exist yet: fine */
          }
        }
        u.busy = true;
        renderNewSegDialog();
        try {
          if (labelVolume && !isDemo) await History.closeSegmentation({ quiet: true });
          if (R !== anchorLayer) setAnchorLayer(R);
          if (R !== anchorLayer) throw new Error("the view grid could not be changed");
          const initial = await initialLabelsFor(R);
          // colour table
          let rows = null,
            from = "";
          if (u.lut === "neutral") {
            rows = NEUTRAL_LABELS.map(([id, name, short, color]) => ({ id, name, short, color }));
            from = "numbered labels";
          } else if (u.lut === "layer" && u.fromLayer) {
            rows = [...u.fromLayer.lut.map.values()].map((d) => ({ id: d.id, name: d.name, color: d.color, visible: d.visible }));
            from = u.fromLayer.lut.name;
          } else if (u.lut === "file" && u.lutRows) {
            rows = u.lutRows;
            from = u.lutName;
          }
          if (rows) {
            resetLabelTable(rows.filter((r) => r.id > 0 && r.id <= LABEL_ID_MAX), true);
            labelTableChanged();
          }
          if (initial) {
            // labels present in the volume but not in the table get automatic entries
            for (const id of labelIdsOf(initial)) labelDef(id);
          }
          await History.createSegmentationProject({
            name,
            format: u.format,
            autosaveMin: u.autosave,
            folderHandle: folder,
            folderSelf: false,
            initial,
            initialName: u.start === "file" ? u.initialName : u.start === "layer" && u.fromLayer ? u.fromLayer.name : "",
          });
          if (from) History.logEvent({ type: "colour-table", from, labels: labelTable.size });
          state.showLabels = true;
          labelCountsStale = true;
          renderQuickBar();
          closeModal("newSegModal");
          const fi = History.folderInfo();
          showToast(
            `Segmentation "${name}" created${fi.active ? ` in ${fi.dir}` : " (browser storage)"} · a version every ${History.autosaveMinutes()} min · ${
              initial ? "started from a copy" : "empty"
            }`,
          );
          markViewsDirty(true);
          renderLayersPanelSoon();
        } catch (err) {
          console.error(err);
          showToast(`Segmentation not created: ${err.message}`);
        } finally {
          u.busy = false;
          if (isModalOpen("newSegModal")) renderNewSegDialog();
        }
      }
      function bindNewSegDialog() {
        const body = document.getElementById("newSegModalBody");
        if (!body) return;
        body.addEventListener("click", (e) => {
          const b = e.target.closest("[data-ns]");
          if (!b || b.tagName === "INPUT" || b.tagName === "SELECT") return;
          const f = b.dataset.ns;
          if (f === "cancel") closeModal("newSegModal");
          else if (f === "create") createSegmentationFromDialog();
          else if (f === "pickfolder") pickSegFolder();
        });
        body.addEventListener("input", (e) => {
          const t = e.target;
          if (t.dataset.ns === "name") {
            newSegUI.name = t.value;
            newSegUI.nameTouched = true;
            // only the path preview changes (re-rendering would close the iPad keyboard)
            const p = newSegPaths();
            body.querySelectorAll('[data-nsp="dir"]').forEach((el) => (el.textContent = p.dir));
            body.querySelectorAll('[data-nsp="file"]').forEach((el) => (el.textContent = p.file));
          }
        });
        body.addEventListener("change", async (e) => {
          const t = e.target,
            f = t.dataset.ns,
            u = newSegUI;
          if (f === "ref") {
            u.ref = findLayer(Number(t.value)) || anchorLayer;
            if (!u.nameTouched) u.name = defaultSegName(u.ref);
            u.format = segFormatOfFile(u.ref.fileName);
          } else if (f === "format") u.format = t.value;
          else if (f === "start") {
            u.start = t.value;
            if (u.start === "layer" && (u.lut === "current" || u.lut === "neutral")) u.lut = "layer";
          } else if (f === "fromLayer") u.fromLayer = findLayer(Number(t.value));
          else if (f === "lut") u.lut = t.value;
          else if (f === "autosave") u.autosave = Math.max(1, Math.min(30, Math.round(Number(t.value) || 10)));
          else if (f === "where") u.where = t.value;
          else if (f === "lutfile" && t.files && t.files[0]) {
            const file = t.files[0];
            t.value = "";
            try {
              const rows = parseLabelTableText(await file.text(), file.name).filter((r) => r.id > 0 && r.id <= LABEL_ID_MAX);
              if (!rows.length) throw new Error("no labels found");
              u.lutRows = rows;
              u.lutName = `${file.name} (${rows.length} labels)`;
              u.lut = "file";
              // MARVIN 1.0 (N2, 12_layers.js): kept as the default colour table of label files opened later
              rememberLabelTable(rows, file.name);
            } catch (err) {
              showToast(`Colour table not read: ${err.message}`);
            }
          } else if (f === "name") return;
          renderNewSegDialog();
        });
      }

      // Copies a label volume on the view grid into the open segmentation as ONE edit
      // (undo removes it; it is journaled like a brush stroke). additive: only the voxels
      // where the file has a label are written; otherwise the file replaces everything.
      async function mergeLabelsIntoSegmentation(src, name, additive = true) {
        if (!labelVolume || src.length !== TOTAL_VOXELS) return showToast("The labels do not fit the segmentation grid");
        if (edit.active) commitEdit();
        let max = 0;
        for (let n = 0; n < src.length; n++) if (src[n] > max) max = src[n];
        if (max > LABEL_ID_MAX) return showToast(`${name}: label IDs above ${LABEL_ID_MAX} are not supported`);
        if (max) ensureLabelCapacity(max);
        beginEdit(`Copy labels from ${name}`);
        let count = 0;
        const step = 1 << 21;
        for (let s = 0; s < src.length; s += step) {
          const e = Math.min(src.length, s + step);
          for (let n = s; n < e; n++) {
            const v = src[n];
            if ((additive && v === 0) || labelVolume[n] === v) continue;
            setVoxel(n, v);
            count++;
          }
        }
        for (const id of labelIdsOf(src)) labelDef(id);
        commitEdit();
        labelCountsStale = true;
        labelTableChanged();
        markViewsDirty(true);
        History.logEvent({ type: "labels-copied", from: name, voxels: count, additive });
        showToast(`Copied ${count.toLocaleString()} voxels from ${name} (one undoable edit)`);
        return count;
      }
      function closeSegmentationAsk() {
        if (!labelVolume || isDemo) return;
        if (!confirm(`Save and close the segmentation "${History.segmentationName() || ""}"?\n\nIts files stay where they are; it is offered again when you open this scan.`)) return;
        History.closeSegmentation();
      }
      // Colour table as FreeSurfer LUT text (defs = null: the current label table)
      function labelTableFsText(defs = null) {
        const rows = (defs || labelTableToJSON()).filter((d) => d && d.id > 0).sort((a, b) => a.id - b.id);
        return (
          "#$Id: colour table written by MARVIN (FreeSurferColorLUT format)\n#No. Label Name                                R   G   B   A\n" +
          ["0     Unknown                                    0   0   0   0"]
            .concat(
              rows.map((d) => {
                const [r, g, b] = hexToRgb(d.color || autoLabelColor(d.id));
                const nm = String(d.name || `Label_${d.id}`).replace(/\s+/g, "_");
                return `${String(d.id).padEnd(5)} ${nm.padEnd(42)} ${String(r).padStart(3)} ${String(g).padStart(3)} ${String(b).padStart(3)}   0`;
              }),
            )
            .join("\n") +
          "\n"
        );
      }
