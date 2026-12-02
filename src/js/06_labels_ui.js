      /*************************************************************************
       * 11B. DIALOGS: open / close helpers shared by every modal window
       *************************************************************************/
      const MODAL_IDS = [
        "remapModal",
        "fileModal",
        "headerModal",
        "labelManagerModal",
        "labelEditModal",
        "paletteModal",
        "historyModal",
        "openFilesModal",
        "newSegModal",
        "resampleModal",
        "saveMovedModal",
        "volCalcModal",
        "safeSaveModal",
        "pngExportModal",
        "settingsModal",
        "shortcutModal",
      ];
      let modalOrder = [];
      function isModalOpen(id) {
        const el = document.getElementById(id);
        return !!el && !el.classList.contains("hidden");
      }
      function anyModalOpen() {
        return MODAL_IDS.some(isModalOpen);
      }
      function openModal(id) {
        const el = document.getElementById(id);
        if (!el) return;
        if (radialMenu.open) closeRadialMenu();
        el.classList.remove("hidden");
        modalOrder = modalOrder.filter((x) => x !== id).concat(id);
      }
      function closeModal(id) {
        const el = document.getElementById(id);
        if (el) el.classList.add("hidden");
        modalOrder = modalOrder.filter((x) => x !== id);
        if (id === "historyModal") History.modalClosed();
        if (id === "safeSaveModal" && typeof safeSaveUI === "object" && safeSaveUI.job) {
          const job = safeSaveUI.job;
          safeSaveUI.job = null;
          if (typeof job.resolve === "function") job.resolve({ ok: false, cancelled: true, verified: false });
        }
      }
      function toggleModal(id) {
        isModalOpen(id) ? closeModal(id) : openModal(id);
      }
      function closeTopModal() {
        const open = modalOrder.filter(isModalOpen);
        const id = open.length ? open[open.length - 1] : MODAL_IDS.find(isModalOpen);
        if (!id) return false;
        closeModal(id);
        return true;
      }
      function toggleRemapModal() {
        toggleModal("remapModal");
      }
      function toggleFileModal() {
        toggleModal("fileModal");
      }
      function toggleHeaderModal() {
        if (!isModalOpen("headerModal")) renderHeaderInspectorModal();
        toggleModal("headerModal");
      }
      function bindModalBackdrops() {
        for (const id of MODAL_IDS) {
          const el = document.getElementById(id);
          if (!el) continue;
          el.addEventListener("pointerdown", (e) => {
            if (e.target === el) el._downOnBackdrop = true;
          });
          el.addEventListener("click", (e) => {
            if (e.target === el && el._downOnBackdrop) closeModal(id);
            el._downOnBackdrop = false;
          });
        }
      }

      /*************************************************************************
       * 11C. PAINT LABEL: active label, quick bar, label manager, label tables
       *************************************************************************/
      function chooseLabel(value, quiet = false) {
        const id = Number(value);
        if (!Number.isInteger(id) || id < 1 || id > LABEL_ID_MAX) {
          showToast(`Choose an integer label between 1 and ${LABEL_ID_MAX}`);
          document.getElementById("inputPaintID").value = state.paintLabelID;
          return;
        }
        state.paintLabelID = id;
        const d = labelDef(id);
        document.getElementById("inputPaintID").value = id;
        document.getElementById("inputLabelColor").value = d.color;
        renderQuickBar();
        renderIntensityProfilePlot(); // v5.0c: the profile shades the label chosen here
        if (!quiet) showToast(`Paint label ${id}: ${d.name}`);
      }
      function updateActiveLabelColor(hex) {
        const d = labelDef(state.paintLabelID);
        putLabelDef({ ...d, color: hex, auto: false });
      }
      function setEraseLabelID(id) {
        id = Number(id);
        if (Number.isInteger(id) && id >= 0 && id <= LABEL_ID_MAX) {
          labelDef(id);
          state.eraseLabelID = id;
        }
        const el = document.getElementById("selectEraseLabel");
        if (el) el.value = state.eraseLabelID;
      }
      function renderLabelSwatches() {
        renderQuickBar();
      }

      function quickBarIds() {
        const qb = state.quickBar;
        qb.ids = qb.ids.filter((id, n, a) => id > 0 && a.indexOf(id) === n);
        return qb.ids;
      }
      function chooseQuickBarSlot(n) {
        const ids = quickBarIds();
        if (n < ids.length) chooseLabel(ids[n]);
      }
      function stepQuickBarLabel(delta) {
        const ids = quickBarIds();
        if (!ids.length) return;
        const at = ids.indexOf(state.paintLabelID);
        const next = at < 0 ? (delta > 0 ? 0 : ids.length - 1) : (at + delta + ids.length) % ids.length;
        chooseLabel(ids[next]);
      }
      function setQuickBarVisible(n) {
        state.quickBar.visible = Math.max(1, Math.min(30, Math.round(Number(n) || 8)));
        renderQuickBar();
        History.saveProjectMetaSoon();
      }
      function toggleQuickBarLabel(id, on) {
        const ids = quickBarIds();
        const at = ids.indexOf(id);
        if (on && at < 0) ids.push(id);
        else if (!on && at >= 0) ids.splice(at, 1);
        renderQuickBar();
        History.saveProjectMetaSoon();
      }
      function moveQuickBarLabel(id, delta) {
        const ids = quickBarIds(),
          at = ids.indexOf(id),
          to = at + delta;
        if (at < 0 || to < 0 || to >= ids.length) return;
        ids.splice(at, 1);
        ids.splice(to, 0, id);
        renderQuickBar();
        if (isModalOpen("labelManagerModal")) renderLabelManagerRows();
        History.saveProjectMetaSoon();
      }
      function scrollQuickBar(pages) {
        const strip = document.getElementById("quickBarStrip");
        if (!strip) return;
        strip.scrollBy({ left: pages * strip.clientWidth, behavior: "smooth" });
      }

      const QUICK_CHIP_W = 96; // px, incl. gap: the strip shows `visible` chips at once
      function labelChip(d, { active, slot, pinned }) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `dp-chip${active ? " dp-active" : ""}${pinned ? " dp-pinned" : ""}${d.visible ? "" : " dp-hidden-label"}`;
        b.title = `${d.id}: ${d.name}${slot ? `  [key ${slot}]` : ""}\nTap to paint · double-tap, long-press or right-click to edit`;
        b.innerHTML =
          `<span class="dp-dot" style="background:${d.color}"></span>` +
          `<span class="dp-chip-text">${d.id}:${escapeHtml(d.short)}</span>` +
          (slot ? `<span class="dp-slot">${slot}</span>` : "");
        b.addEventListener("click", () => chooseLabel(d.id, true));
        b.addEventListener("dblclick", () => openLabelEditor(d.id));
        b.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          openLabelEditor(d.id);
        });
        let timer = 0;
        b.addEventListener("pointerdown", (e) => {
          if (e.pointerType === "mouse") return;
          timer = setTimeout(() => {
            timer = 0;
            openLabelEditor(d.id);
          }, 550);
        });
        const clear = () => {
          if (timer) clearTimeout(timer);
          timer = 0;
        };
        b.addEventListener("pointerup", clear);
        b.addEventListener("pointercancel", clear);
        b.addEventListener("pointerleave", clear);
        return b;
      }

      function renderQuickBar() {
        const strip = document.getElementById("quickBarStrip");
        if (!strip) return;
        const ids = quickBarIds();
        const pin = document.getElementById("quickBarPinned");
        const scroll = strip.scrollLeft;
        strip.innerHTML = "";
        ids.forEach((id, n) => {
          const d = labelDef(id);
          strip.appendChild(labelChip(d, { active: id === state.paintLabelID, slot: n < 9 ? n + 1 : 0 }));
        });
        if (!ids.length) {
          const empty = document.createElement("span");
          empty.className = "dp-chip-empty";
          empty.textContent = "Quick bar empty: ☰ to choose labels";
          strip.appendChild(empty);
        }
        strip.style.maxWidth = `${state.quickBar.visible * QUICK_CHIP_W}px`;
        strip.scrollLeft = scroll;
        // The active label stays visible even when it is not in the quick bar
        pin.innerHTML = "";
        if (!ids.includes(state.paintLabelID)) {
          const d = labelDef(state.paintLabelID);
          pin.appendChild(labelChip(d, { active: true, pinned: true }));
          const add = document.createElement("button");
          add.type = "button";
          add.className = "dp-icon-btn";
          add.title = "Add the active label to the quick bar";
          add.textContent = "+★";
          add.onclick = () => toggleQuickBarLabel(state.paintLabelID, true);
          pin.appendChild(add);
        }
        const over = ids.length > state.quickBar.visible;
        document.getElementById("quickBarPrev").disabled = !over;
        document.getElementById("quickBarNext").disabled = !over;
        document.getElementById("inputPaintID").value = state.paintLabelID;
        document.getElementById("inputLabelColor").value = labelDef(state.paintLabelID).color;
        const er = document.getElementById("selectEraseLabel");
        if (er && document.activeElement !== er) er.value = state.eraseLabelID;
        // Keep the active chip in view
        const act = strip.querySelector(".dp-active");
        if (act) {
          const l = act.offsetLeft - strip.offsetLeft,
            r = l + act.offsetWidth;
          if (l < strip.scrollLeft) strip.scrollLeft = l;
          else if (r > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = r - strip.clientWidth;
        }
      }
      function bindQuickBar() {
        const strip = document.getElementById("quickBarStrip");
        if (!strip) return;
        strip.addEventListener(
          "wheel",
          (e) => {
            const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
            if (!d) return;
            e.preventDefault();
            strip.scrollLeft += d * (e.deltaMode === 1 ? 33 : 1);
          },
          { passive: false },
        );
      }

      // ---------- label editor (add a label or change one) ----------
      let labelEditTarget = null; // null = new label
      function nextFreeLabelId() {
        let id = 1;
        const used = countLabelVoxels();
        while (labelTable.has(id) && !labelTable.get(id).auto) id++;
        while ((labelTable.has(id) && !labelTable.get(id).auto) || used.has(id)) id++;
        return id;
      }
      function openLabelEditor(id = null) {
        labelEditTarget = id;
        const isNew = id === null;
        const d = isNew
          ? { id: nextFreeLabelId(), name: "", short: "", color: null, visible: true }
          : labelDef(id);
        const newId = d.id;
        document.getElementById("labelEditTitle").textContent = isNew ? "Add label" : `Edit label ${id}`;
        document.getElementById("labelEditID").value = newId;
        document.getElementById("labelEditName").value = isNew ? "" : d.name;
        document.getElementById("labelEditShort").value = isNew ? "" : d.short;
        document.getElementById("labelEditColor").value = d.color || autoLabelColor(newId);
        document.getElementById("labelEditVisible").checked = d.visible !== false;
        document.getElementById("labelEditQuick").checked = isNew || quickBarIds().includes(id);
        document.getElementById("labelEditPaint").checked = isNew || state.paintLabelID === id;
        document.getElementById("labelEditDelete").style.display = isNew ? "none" : "";
        const count = isNew ? 0 : countLabelVoxels().get(id) || 0;
        document.getElementById("labelEditCount").textContent = isNew
          ? "New label: pick any free ID (1 – 2147483647)."
          : `${count.toLocaleString()} voxels have this label.`;
        document.getElementById("labelEditRelabelRow").style.display = "none";
        document.getElementById("labelEditRelabel").checked = true;
        openModal("labelEditModal");
        setTimeout(() => document.getElementById(isNew ? "labelEditName" : "labelEditName").focus(), 30);
      }
      function labelEditIdChanged() {
        if (labelEditTarget === null) {
          const id = Number(document.getElementById("labelEditID").value);
          if (Number.isInteger(id) && id > 0 && !document.getElementById("labelEditName").value)
            document.getElementById("labelEditColor").value = labelTable.has(id)
              ? labelTable.get(id).color
              : autoLabelColor(id);
          return;
        }
        const id = Number(document.getElementById("labelEditID").value);
        const show = Number.isInteger(id) && id !== labelEditTarget;
        const row = document.getElementById("labelEditRelabelRow");
        row.style.display = show ? "" : "none";
        if (show) {
          const n = countLabelVoxels().get(labelEditTarget) || 0;
          const exists = labelTable.has(id) && !labelTable.get(id).auto;
          document.getElementById("labelEditRelabelText").textContent =
            `Also change the ${n.toLocaleString()} voxels of label ${labelEditTarget} to ${id} (undoable)` +
            (exists ? `. Label ${id} already exists: its name and colour will be replaced.` : "");
        }
      }
      function saveLabelEditor() {
        const id = Number(document.getElementById("labelEditID").value);
        if (!Number.isInteger(id) || id < 1 || id > LABEL_ID_MAX)
          return showToast(`Label ID must be an integer from 1 to ${LABEL_ID_MAX}`);
        const name = document.getElementById("labelEditName").value.trim() || `Label ${id}`;
        const def = {
          id,
          name,
          short: document.getElementById("labelEditShort").value.trim() || shortFromName(name, id),
          color: document.getElementById("labelEditColor").value,
          visible: document.getElementById("labelEditVisible").checked,
          auto: false,
        };
        const old = labelEditTarget;
        if (old !== null && old !== id) {
          if (document.getElementById("labelEditRelabel").checked) {
            const n = relabelVoxels(old, id, `Change label ID ${old} → ${id}`);
            showToast(`Changed ${n.toLocaleString()} voxels from ${old} to ${id}`);
          }
          const ids = quickBarIds(),
            at = ids.indexOf(old);
          if (at >= 0) ids[at] = id;
          if (state.paintLabelID === old) state.paintLabelID = id;
          if (state.eraseLabelID === old) state.eraseLabelID = id;
          if (!(countLabelVoxels().get(old) > 0)) deleteLabelDef(old);
        }
        putLabelDef(def);
        toggleQuickBarLabel(id, document.getElementById("labelEditQuick").checked);
        if (document.getElementById("labelEditPaint").checked) chooseLabel(id, true);
        closeModal("labelEditModal");
        renderQuickBar();
        if (isModalOpen("labelManagerModal")) renderLabelManagerRows();
        showToast(`${old === null ? "Added" : "Saved"} label ${id}: ${def.name}`);
      }
      function deleteLabelFromEditor() {
        const id = labelEditTarget;
        if (id === null) return;
        const n = countLabelVoxels().get(id) || 0;
        const msg = n
          ? `Delete label ${id} (${labelDef(id).name})?\n\nIts ${n.toLocaleString()} voxels are set to 0 (background). Ctrl/Cmd+Z undoes the voxel change.`
          : `Delete label ${id} (${labelDef(id).name}) from the table?`;
        if (!confirm(msg)) return;
        if (n) relabelVoxels(id, 0, `Delete label ${id}`);
        if (state.paintLabelID === id) state.paintLabelID = quickBarIds().find((x) => x !== id) || 1;
        if (state.eraseLabelID === id) state.eraseLabelID = 0;
        deleteLabelDef(id);
        closeModal("labelEditModal");
        renderQuickBar();
        if (isModalOpen("labelManagerModal")) renderLabelManagerRows();
        showToast(`Deleted label ${id}`);
      }

      // ---------- label manager (all labels; choose the quick-bar labels) ----------
      const labelManager = { filter: "all", search: "", limit: 400 };
      function openLabelManager(focusQuickBar = false) {
        labelCountsStale = labelCountsStale || !labelCountsCache;
        document.getElementById("qbVisibleInput").value = state.quickBar.visible;
        labelManager.limit = 400;
        openModal("labelManagerModal");
        renderLabelManagerRows();
        if (focusQuickBar) {
          labelManager.filter = "quick";
          document.getElementById("lmFilter").value = "quick";
          renderLabelManagerRows();
          document.getElementById("qbVisibleInput").focus();
        }
      }
      function renderLabelManagerRows() {
        const body = document.getElementById("labelManagerRows");
        if (!body) return;
        const counts = countLabelVoxels();
        const ids = new Set([...labelTable.keys()].filter((id) => id > 0));
        counts.forEach((_, id) => ids.add(id));
        const quick = quickBarIds();
        const q = labelManager.search.trim().toLowerCase();
        let list = [...ids].map((id) => labelDef(id));
        if (labelManager.filter === "used") list = list.filter((d) => counts.get(d.id));
        else if (labelManager.filter === "quick") list = quick.map((id) => labelDef(id));
        else if (labelManager.filter === "unused") list = list.filter((d) => !counts.get(d.id));
        if (q)
          list = list.filter(
            (d) => String(d.id) === q || d.name.toLowerCase().includes(q) || d.short.toLowerCase().includes(q),
          );
        if (labelManager.filter !== "quick") list.sort((a, b) => a.id - b.id);
        const total = list.length;
        list = list.slice(0, labelManager.limit);
        const rows = list.map((d) => {
          const n = counts.get(d.id) || 0;
          const inQ = quick.includes(d.id);
          const act = d.id === state.paintLabelID;
          return `<tr class="${act ? "dp-row-active" : ""}" data-id="${d.id}">
            <td><input type="checkbox" data-act="quick" ${inQ ? "checked" : ""} title="Show in the quick bar"></td>
            <td><input type="color" data-act="color" value="${d.color}" title="Colour"></td>
            <td class="dp-mono">${d.id}</td>
            <td><input type="text" data-act="name" value="${escapeHtml(d.name)}" maxlength="200" class="dp-input dp-w-name"></td>
            <td><input type="text" data-act="short" value="${escapeHtml(d.short)}" maxlength="24" class="dp-input dp-w-short"></td>
            <td class="dp-mono dp-right">${n ? n.toLocaleString() : "–"}</td>
            <td><input type="checkbox" data-act="visible" ${d.visible ? "checked" : ""} title="Visible in the views"></td>
            <td class="dp-nowrap">
              <button data-act="paint" class="dp-mini ${act ? "dp-on" : ""}" title="Paint with this label">Paint</button>
              <button data-act="edit" class="dp-mini" title="Change ID, name, colour or delete">Edit</button>
              ${labelManager.filter === "quick" ? `<button data-act="up" class="dp-mini" title="Move left in the quick bar">◀</button><button data-act="down" class="dp-mini" title="Move right in the quick bar">▶</button>` : ""}
            </td></tr>`;
        });
        body.innerHTML = rows.join("") || `<tr><td colspan="8" class="dp-empty">No labels match.</td></tr>`;
        const more = document.getElementById("lmMore");
        more.style.display = total > list.length ? "" : "none";
        more.textContent = `Show more (${(total - list.length).toLocaleString()} hidden)`;
        const nDef = [...labelTable.values()].filter((d) => d.id > 0 && !d.auto).length;
        document.getElementById("lmSummary").textContent =
          `${nDef.toLocaleString()} named labels · ${counts.size.toLocaleString()} in use · ${quick.length} in quick bar`;
      }
      function bindLabelManager() {
        const body = document.getElementById("labelManagerRows");
        if (!body) return;
        const rowId = (el) => Number(el.closest("tr").dataset.id);
        body.addEventListener("change", (e) => {
          const el = e.target,
            act = el.dataset.act;
          if (!act) return;
          const id = rowId(el),
            d = labelDef(id);
          if (act === "quick") return toggleQuickBarLabel(id, el.checked);
          if (act === "color") putLabelDef({ ...d, color: el.value, auto: false });
          if (act === "name") putLabelDef({ ...d, name: el.value.trim() || `Label ${id}`, auto: false });
          if (act === "short") putLabelDef({ ...d, short: el.value.trim() || shortFromName(d.name, id), auto: false });
          if (act === "visible") putLabelDef({ ...d, visible: el.checked });
        });
        body.addEventListener("click", (e) => {
          const el = e.target.closest("button");
          if (!el) return;
          const id = rowId(el),
            act = el.dataset.act;
          if (act === "paint") {
            chooseLabel(id, true);
            renderLabelManagerRows();
          } else if (act === "edit") openLabelEditor(id);
          else if (act === "up") moveQuickBarLabel(id, -1);
          else if (act === "down") moveQuickBarLabel(id, 1);
        });
        document.getElementById("lmSearch").addEventListener("input", (e) => {
          labelManager.search = e.target.value;
          labelManager.limit = 400;
          renderLabelManagerRows();
        });
        document.getElementById("lmFilter").addEventListener("change", (e) => {
          labelManager.filter = e.target.value;
          renderLabelManagerRows();
        });
        document.getElementById("lmMore").addEventListener("click", () => {
          labelManager.limit += 1000;
          renderLabelManagerRows();
        });
        document.getElementById("lmImportFile").addEventListener("change", (e) => {
          const f = e.target.files && e.target.files[0];
          e.target.value = "";
          if (f) importLabelTableFile(f);
        });
      }
      function quickBarAddInUse() {
        const counts = countLabelVoxels();
        const ids = quickBarIds();
        [...counts.keys()].sort((a, b) => a - b).forEach((id) => ids.includes(id) || ids.push(id));
        renderQuickBar();
        renderLabelManagerRows();
        History.saveProjectMetaSoon();
      }
      function quickBarClear() {
        state.quickBar.ids = [];
        renderQuickBar();
        renderLabelManagerRows();
        History.saveProjectMetaSoon();
      }
      function quickBarSortById() {
        state.quickBar.ids = quickBarIds().slice().sort((a, b) => a - b);
        renderQuickBar();
        renderLabelManagerRows();
        History.saveProjectMetaSoon();
      }

      // ---------- label tables: FreeSurfer LUT, ITK-SNAP, BIDS dseg.tsv, CSV, JSON ----------
      function parseLabelTableText(text, filename = "") {
        const out = [];
        const t = text.replace(/^﻿/, "");
        const trimmed = t.trim();
        if (/\.json$/i.test(filename) || trimmed.startsWith("[") || trimmed.startsWith("{")) {
          const j = JSON.parse(trimmed);
          const arr = Array.isArray(j) ? j : j.labels || j.labelTable || [];
          for (const r of arr) {
            const id = Number(r.id ?? r.index ?? r.value);
            if (!Number.isInteger(id)) continue;
            let color = r.color || r.colour || r.hex;
            if (Array.isArray(color)) color = rgbToHex(color);
            out.push({ id, name: r.name ?? r.label, short: r.short ?? r.abbreviation, color, visible: r.visible !== false });
          }
          return out;
        }
        const lines = t.split(/\r?\n/);
        // Delimited table with a header row (BIDS dseg.tsv, CSV exports)
        const first = lines.find((l) => l.trim() && !l.trim().startsWith("#")) || "";
        const delim = first.includes("\t") ? "\t" : first.includes(",") ? "," : null;
        if (delim && /(^|[\t,])\s*"?(index|id|label|value)"?\s*([\t,]|$)/i.test(first)) {
          const split = (l) => {
            const cells = [];
            let cur = "",
              quoted = false;
            for (let n = 0; n < l.length; n++) {
              const ch = l[n];
              if (quoted) {
                if (ch === '"' && l[n + 1] === '"') {
                  cur += '"';
                  n++;
                } else if (ch === '"') quoted = false;
                else cur += ch;
              } else if (ch === '"') quoted = true;
              else if (ch === delim) {
                cells.push(cur.trim());
                cur = "";
              } else cur += ch;
            }
            cells.push(cur.trim());
            return cells;
          };
          const head = split(first).map((h) => h.toLowerCase());
          const col = (...names) => head.findIndex((h) => names.includes(h));
          const ci = col("index", "id", "label", "value"),
            cn = col("name", "label_name", "description"),
            cs = col("abbreviation", "short", "abbrev"),
            cc = col("color", "colour", "hex"),
            cr = col("r", "red"),
            cg = col("g", "green"),
            cb = col("b", "blue");
          for (const l of lines.slice(lines.indexOf(first) + 1)) {
            if (!l.trim() || l.trim().startsWith("#")) continue;
            const c = split(l);
            const id = Number(c[ci]);
            if (!Number.isInteger(id)) continue;
            let color = cc >= 0 ? c[cc] : null;
            if (!color && cr >= 0) color = rgbToHex([+c[cr], +c[cg], +c[cb]]);
            if (color && !color.startsWith("#") && /^[0-9a-f]{6}$/i.test(color)) color = "#" + color;
            out.push({ id, name: cn >= 0 ? c[cn] : undefined, short: cs >= 0 ? c[cs] : undefined, color });
          }
          return out;
        }
        for (const raw of lines) {
          const l = raw.trim();
          if (!l || l.startsWith("#") || l.startsWith("%")) continue;
          // ITK-SNAP: IDX R G B A VIS MSH "LABEL"
          let m = l.match(/^(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+([\d.eE+-]+)\s+(\d)\s+(\d)\s+"(.*)"\s*$/);
          if (m) {
            out.push({
              id: +m[1],
              name: m[8],
              color: rgbToHex([+m[2], +m[3], +m[4]]),
              visible: +m[6] !== 0 && +m[5] > 0,
            });
            continue;
          }
          // FreeSurfer LUT: id name r g b a
          m = l.match(/^(\d+)\s+(\S+)\s+(\d+)\s+(\d+)\s+(\d+)(?:\s+(\d+))?/);
          if (m) {
            out.push({ id: +m[1], name: m[2], color: rgbToHex([+m[3], +m[4], +m[5]]) });
            continue;
          }
          // "id name" or "id,name"
          m = l.match(/^(\d+)[\s,;:]+(.+)$/);
          if (m) out.push({ id: +m[1], name: m[2].replace(/^"|"$/g, "") });
        }
        return out;
      }
      async function importLabelTableFile(file) {
        try {
          const text = await file.text();
          const rows = parseLabelTableText(text, file.name).filter((r) => r.id > 0 && r.id <= LABEL_ID_MAX);
          if (!rows.length) return showToast("No labels found in that file");
          const replace = document.getElementById("lmImportReplace").checked;
          if (replace) resetLabelTable([], true);
          for (const r of rows) {
            const d = labelTable.get(r.id);
            putLabelDef(
              {
                id: r.id,
                name: r.name || (d && d.name) || `Label ${r.id}`,
                short: r.short || undefined,
                color: r.color || (d && d.color) || autoLabelColor(r.id),
                visible: r.visible !== false,
                auto: false,
              },
              true,
            );
          }
          labelTableVersion++;
          labelTableChanged();
          renderLabelManagerRows();
          showToast(`Imported ${rows.length.toLocaleString()} labels from ${file.name}`);
        } catch (err) {
          showToast(`Could not read the label table: ${err.message}`);
        }
      }
      function exportLabelTable(kind) {
        const defs = labelTableToJSON().filter((d) => !d.auto || (countLabelVoxels().get(d.id) || 0) > 0);
        const base = (state.volumeMeta.filename || "labels").replace(/\.(nii|mnc)(\.gz)?$/i, "");
        let text, ext;
        if (kind === "fs") {
          text =
            "#$Id: label colour table exported by MARVIN\n#No. Label Name                                R   G   B   A\n" +
            ["0   Unknown                                   0   0   0   0"]
              .concat(
                defs.map((d) => {
                  const [r, g, b] = hexToRgb(d.color);
                  const nm = d.name.replace(/\s+/g, "_");
                  return `${String(d.id).padEnd(5)} ${nm.padEnd(40)} ${String(r).padStart(3)} ${String(g).padStart(3)} ${String(b).padStart(3)}   0`;
                }),
              )
              .join("\n");
          ext = "_FreeSurferColorLUT.txt";
        } else if (kind === "itk") {
          text =
            "################################################\n# ITK-SnAP Label Description File (MARVIN export)\n# Columns: IDX -R- -G- -B- -A-- VIS MSH LABEL\n################################################\n" +
            ['    0     0    0    0        0  0  0    "Clear Label"']
              .concat(
                defs.map((d) => {
                  const [r, g, b] = hexToRgb(d.color);
                  return `${String(d.id).padStart(5)} ${String(r).padStart(5)}${String(g).padStart(5)}${String(b).padStart(5)}        1  ${d.visible ? 1 : 0}  1    "${d.name.replace(/"/g, "'")}"`;
                }),
              )
              .join("\n");
          ext = "_itksnap_labels.txt";
        } else if (kind === "tsv") {
          text =
            "index\tname\tabbreviation\tcolor\n" +
            defs.map((d) => `${d.id}\t${d.name.replace(/\t/g, " ")}\t${d.short.replace(/\t/g, " ")}\t${d.color}`).join("\n");
          ext = "_dseg.tsv";
        } else {
          text = JSON.stringify({ app: "MARVIN", labels: defs, quickBar: state.quickBar }, null, 1);
          ext = "_labels.json";
        }
        const outName = base + ext;
        safeSaveFile(new Blob([text + "\n"], { type: "text/plain" }), outName, {
          title: "Export colour table",
        }).then((res) => {
          if (res && res.method === "test-stub") {
            showToast(`Label table saved as ${outName} to ${History.DOWNLOADS_PLACE}`);
          }
        });
      }
