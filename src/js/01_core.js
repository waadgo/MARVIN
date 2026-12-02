      // volumeT1 is the data of the volume whose voxel grid the views show (the "view grid").
      // Full precision: Float32 display units 0..1000. 8-bit compact mode: Uint8 0..255 and
      // volumeScale = 1000/255, so display value = volumeT1[n] * volumeScale in both modes.
      // Real intensity = realRange.T1[0] + display * (realRange.T1[1] - realRange.T1[0]) / 1000.
      // labelVolume is the editable segmentation:
      // null while the app is a viewer; Uint8 at first, promoted to Uint16 / Uint32 the first
      // time a larger ID is written.
      let volumeT1 = new Float32Array(TOTAL_VOXELS);
      let labelVolume = new Uint8Array(TOTAL_VOXELS);
      let volumeScale = 1;
      const realRange = { T1: [0, 1000] }; // .SEL (the Colour panel volume) is a getter, see Layers
      // The version written into the .xfm, .tag, project and keys files the page makes; change it together
      // with VERSION_DATE in build.py and the date in tests_v42.js (v42about). MARVIN 1.0 is the
      // successor of MNI DisplayPad 5.0d ("5.0 stage D (2026-11-15)"); no code compares version numbers.
      const APP_VERSION = "1.6.2 (2026-12-01)"; // MARVIN 1.6.2
      let isDemo = true;
      let workspaceReleased = false; // true while a large load has freed the previous scan
      let loadSequence = 0;
      const histogramBins = new Uint32Array(128);
      const histogramFine = new Float64Array(1000);
      const HOST_LE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
      const IS_APPLE = /Mac|iPhone|iPad|iPod/i.test(
        navigator.platform || navigator.userAgent || "",
      );
      const IS_IPAD =
        /iPad/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

      function displayToReal(slot, v) {
        const [lo, hi] = realRange[slot] || [0, 1000];
        return lo + (v * (hi - lo)) / 1000;
      }
      function formatReal(x) {
        if (!Number.isFinite(x)) return "—";
        const a = Math.abs(x);
        if (a >= 10000) return x.toFixed(0);
        if (a >= 100) return x.toFixed(1);
        if (a >= 1) return x.toFixed(2);
        return a === 0 ? "0" : x.toPrecision(3);
      }
      function escapeHtml(s) {
        return String(s).replace(
          /[&<>"']/g,
          (c) =>
            ({
              "&": "&amp;",
              "<": "&lt;",
              ">": "&gt;",
              '"': "&quot;",
              "'": "&#39;",
            })[c],
        );
      }
      function fmtBytes(n) {
        if (!Number.isFinite(n)) return "?";
        if (n < 1024) return `${n} B`;
        if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
        if (n < 1073741824) return `${(n / 1048576).toFixed(1)} MB`;
        return `${(n / 1073741824).toFixed(2)} GB`;
      }

      /*************************************************************************
       * 1B. LABEL TABLE: any number of labels with names, colours, visibility
       *************************************************************************/
      const LABEL_ID_MAX = 2147483647;
      const labelTable = new Map(); // id -> { id, name, short, color, rgb, visible, auto }
      const DEFAULT_LABELS = [
        [1, "L-Hippocampus", "L-Hipp", "#10b981"],
        [2, "R-Hippocampus", "R-Hipp", "#f59e0b"],
        [3, "Ventricles (CSF)", "Ventr", "#06b6d4"],
        [4, "Cortex GM", "Cortex", "#f43f5e"],
        [5, "White Matter", "WM", "#8b5cf6"],
        [6, "Hyper-Lesion ROI", "Lesion", "#84cc16"],
      ];
      // v4.5: a new segmentation on a real scan starts with numbered labels and no anatomical
      // names (the same colours); the names above stay for the demo volume
      const NEUTRAL_LABELS = DEFAULT_LABELS.map(([id, , , color]) => [id, `Label ${id}`, `L${id}`, color]);
      // Packed ImageData colours (little-endian ABGR) for IDs below 65536.
      // 0 = not yet defined, 1 = defined but hidden (alpha 0).
      const labelColor32 = new Uint32Array(65536);
      let labelTableVersion = 0;

      function hexToRgb(hex) {
        const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "").trim());
        const n = m ? parseInt(m[1], 16) : 0x38bdf8;
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
      }
      function rgbToHex(rgb) {
        return (
          "#" +
          rgb
            .map((v) =>
              Math.max(0, Math.min(255, Math.round(v)))
                .toString(16)
                .padStart(2, "0"),
            )
            .join("")
        );
      }
      function autoLabelColor(id) {
        // Golden-angle hues give neighbouring IDs clearly different colours
        const h = (id * 137.508) % 360,
          s = 0.68,
          l = 0.56;
        const a = s * Math.min(l, 1 - l);
        const f = (n) => {
          const k = (n + h / 30) % 12;
          return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
        };
        return rgbToHex([f(0) * 255, f(8) * 255, f(4) * 255]);
      }
      function packLabelColor(d) {
        if (!d.visible) return 1;
        const [r, g, b] = d.rgb;
        return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
      }
      function shortFromName(name, id) {
        const s = String(name || "").trim();
        return s ? s.slice(0, 10) : `L${id}`;
      }
      function putLabelDef(def, silent = false) {
        const id = Number(def.id);
        if (!Number.isInteger(id) || id < 0 || id > LABEL_ID_MAX) return null;
        const name = String(def.name ?? `Label ${id}`).slice(0, 200);
        const d = {
          id,
          name,
          short: String(def.short || shortFromName(name, id)).slice(0, 24),
          color: rgbToHex(hexToRgb(def.color || autoLabelColor(id))),
          visible: def.visible !== false,
          auto: !!def.auto,
        };
        d.rgb = hexToRgb(d.color);
        labelTable.set(id, d);
        if (id < 65536) labelColor32[id] = id === 0 ? 0 : packLabelColor(d);
        labelTableVersion++;
        if (!silent) labelTableChanged();
        return d;
      }
      function labelDef(id) {
        let d = labelTable.get(id);
        if (!d) {
          d = putLabelDef(
            {
              id,
              name: id === 0 ? "Background (clear)" : `Label ${id}`,
              short: id === 0 ? "Bg" : `L${id}`,
              color: id === 0 ? "#000000" : autoLabelColor(id),
              auto: true,
            },
            true,
          );
          scheduleLabelUI();
        }
        return d;
      }
      const ensureLabel = labelDef; // name used by older code paths
      function resolveLabelColor(id) {
        const d = labelDef(id);
        return id < 65536 ? labelColor32[id] : packLabelColor(d);
      }
      function deleteLabelDef(id) {
        if (!labelTable.has(id) || id === 0) return;
        labelTable.delete(id);
        if (id < 65536) labelColor32[id] = 0;
        state.quickBar.ids = state.quickBar.ids.filter((x) => x !== id);
        labelTableVersion++;
        labelTableChanged();
      }
      function resetLabelTable(defs, silent = false) {
        labelTable.clear();
        labelColor32.fill(0);
        putLabelDef({ id: 0, name: "Background (clear)", short: "Bg", color: "#000000" }, true);
        for (const d of defs)
          putLabelDef(Array.isArray(d) ? { id: d[0], name: d[1], short: d[2], color: d[3] } : d, true);
        labelTableVersion++;
        if (!silent) labelTableChanged();
      }
      function labelTableToJSON() {
        return [...labelTable.values()]
          .filter((d) => d.id > 0)
          .sort((a, b) => a.id - b.id)
          .map(({ id, name, short, color, visible, auto }) => ({
            id,
            name,
            short,
            color,
            visible,
            auto,
          }));
      }
      let labelUITimer = 0;
      function scheduleLabelUI() {
        if (labelUITimer) return;
        labelUITimer = setTimeout(() => {
          labelUITimer = 0;
          renderQuickBar();
          if (isModalOpen("labelManagerModal")) renderLabelManagerRows();
        }, 60);
      }
      function labelTableChanged() {
        markViewsDirty(true);
        scheduleLabelUI();
        History.saveProjectMetaSoon();
      }

      /*************************************************************************
       * 1C. EDIT RECORDING, UNDO / REDO (typed arrays, capped by levels + memory)
       *************************************************************************/
      // An edit records each changed voxel once (touched bitset). Small edits keep
      // a list of voxel indices and old values in typed-array chunks; old values are
      // stored only when they differ (fills, erosion and remaps change voxels of a
      // single old value). When an edit grows beyond N/32 voxels it switches to
      // "paged" form: the bitset itself lists the voxels and old values (if needed)
      // live in 64K-voxel pages, so even a whole-volume edit costs ~N/8 bytes.
      const CHUNK_BITS = 20,
        CHUNK = 1 << CHUNK_BITS,
        CHUNK_MASK = CHUNK - 1;
      const PAGE_BITS = 16,
        PAGE = 1 << PAGE_BITS,
        PAGE_MASK = PAGE - 1;
      const edit = {
        active: false,
        name: "",
        n: 0,
        mode: "list",
        idx: [],
        old: [],
        pages: null,
        oldUniform: true,
        oldConst: 0,
        pageType: Uint16Array,
        touched: null,
        bbox: new Int32Array(6),
        waiters: [],
        aborts: 0,
      };
      let undoByteCap = (IS_IPAD ? 128 : 256) * 1048576;

      function ensureTouched() {
        const need = (TOTAL_VOXELS + 7) >>> 3;
        if (!edit.touched || edit.touched.length !== need) edit.touched = new Uint8Array(need);
      }
      function beginEdit(name) {
        if (edit.active) {
          if (name && /^(Edit|Paint stroke|Erase stroke)$/.test(edit.name)) edit.name = name;
          return;
        }
        ensureTouched();
        edit.active = true;
        edit.name = name || "Edit";
        edit.n = 0;
        edit.mode = "list";
        edit.idx = [];
        edit.old = [];
        edit.pages = null;
        edit.pageType = labelVolume instanceof Uint32Array ? Uint32Array : Uint16Array; // old values fit the type at start
        edit.oldUniform = true;
        edit.oldConst = 0;
        const b = edit.bbox;
        b[0] = b[1] = b[2] = 0x7fffffff;
        b[3] = b[4] = b[5] = -1;
      }
      // Make sure labelVolume can hold `val` (Uint8 -> Uint16 -> Uint32). The old array is not
      // changed, so a snapshot that is still reading it stays consistent.
      function ensureLabelCapacity(val) {
        const b = labelVolume.BYTES_PER_ELEMENT;
        if (val > 65535 && b < 4) {
          labelVolume = new Uint32Array(labelVolume);
          showToast("Label IDs above 65535: the segmentation now uses 32 bits per voxel");
        } else if (val > 255 && b === 1) labelVolume = new Uint16Array(labelVolume);
        else return;
        labelCountsStale = true;
      }
      function upgradeLabelsToUint32() {
        ensureLabelCapacity(65536);
      }
      // Smallest label array type for a maximum ID
      function labelArrayFor(max, n) {
        return max > 65535 ? new Uint32Array(n) : max > 255 ? new Uint16Array(n) : new Uint8Array(n);
      }
      function setVoxel(v, val) {
        const old = labelVolume[v];
        if (old === val) return false;
        if (val > 255 && (labelVolume.BYTES_PER_ELEMENT === 1 || (val > 65535 && labelVolume.BYTES_PER_ELEMENT === 2)))
          ensureLabelCapacity(val);
        if (!edit.active) beginEdit();
        const t = edit.touched,
          byte = v >>> 3,
          bit = 1 << (v & 7);
        if ((t[byte] & bit) === 0) {
          t[byte] |= bit;
          recordTouched(v, old);
        }
        labelVolume[v] = val;
        return true;
      }
      const recordVoxelChange = setVoxel; // name used by older code paths

      function editPage(v) {
        const pi = v >>> PAGE_BITS;
        let pg = edit.pages[pi];
        if (!pg) {
          pg = edit.pages[pi] = new edit.pageType(PAGE);
          if (edit.oldConst) pg.fill(edit.oldConst);
        }
        return pg;
      }
      function switchEditToPaged() {
        edit.mode = "paged";
        edit.pages = new Array(Math.ceil(TOTAL_VOXELS / PAGE)).fill(null);
        if (!edit.oldUniform)
          for (let q = 0; q < edit.n; q++) {
            const v = edit.idx[q >>> CHUNK_BITS][q & CHUNK_MASK];
            editPage(v)[v & PAGE_MASK] = edit.old[q >>> CHUNK_BITS][q & CHUNK_MASK];
          }
        edit.idx = [];
        edit.old = [];
      }
      function recordTouched(v, old) {
        const n = edit.n;
        edit.n = n + 1;
        const i = v % NX,
          r = (v - i) / NX,
          j = r % NY,
          k = (r - j) / NY,
          b = edit.bbox;
        if (i < b[0]) b[0] = i;
        if (i > b[3]) b[3] = i;
        if (j < b[1]) b[1] = j;
        if (j > b[4]) b[4] = j;
        if (k < b[2]) b[2] = k;
        if (k > b[5]) b[5] = k;
        if (edit.mode === "paged") {
          if (edit.oldUniform) {
            if (old === edit.oldConst) return;
            edit.oldUniform = false; // pages are created lazily, pre-filled with oldConst
          }
          editPage(v)[v & PAGE_MASK] = old;
          return;
        }
        const c = n >>> CHUNK_BITS,
          p = n & CHUNK_MASK;
        if (c === edit.idx.length) {
          const size = c === 0 ? 4096 : CHUNK;
          edit.idx.push(new Uint32Array(size));
          if (!edit.oldUniform) edit.old.push(new Uint32Array(size));
        } else if (p === edit.idx[c].length) {
          const size = Math.min(CHUNK, edit.idx[c].length * 2);
          const grown = new Uint32Array(size);
          grown.set(edit.idx[c]);
          edit.idx[c] = grown;
          if (!edit.oldUniform) {
            const g2 = new Uint32Array(size);
            g2.set(edit.old[c]);
            edit.old[c] = g2;
          }
        }
        edit.idx[c][p] = v;
        if (edit.oldUniform) {
          if (n === 0) edit.oldConst = old;
          else if (old !== edit.oldConst) {
            edit.oldUniform = false;
            for (let q = 0; q <= c; q++) edit.old.push(new Uint32Array(edit.idx[q].length).fill(edit.oldConst));
            edit.old[c][p] = old;
          }
        } else edit.old[c][p] = old;
        if (edit.n >= Math.max(65536, TOTAL_VOXELS >>> 5)) switchEditToPaged();
      }

      function waitForEditIdle() {
        return edit.active ? new Promise((resolve) => edit.waiters.push(resolve)) : Promise.resolve();
      }
      function notifyEditIdle() {
        const w = edit.waiters;
        edit.waiters = [];
        w.forEach((fn) => fn());
      }

      function forEachSetBit(mask, fn) {
        let q = 0;
        for (let byte = 0; byte < mask.length; byte++) {
          let b = mask[byte];
          if (b === 0) continue;
          const base = byte * 8;
          while (b) {
            const low = b & -b;
            fn(base + 31 - Math.clz32(low), q++);
            b ^= low;
          }
        }
        return q;
      }
      function editOldAt(v, q) {
        if (edit.oldUniform) return edit.oldConst;
        if (edit.mode === "paged") {
          const pg = edit.pages[v >>> PAGE_BITS];
          return pg ? pg[v & PAGE_MASK] : edit.oldConst;
        }
        return edit.old[q >>> CHUNK_BITS][q & CHUNK_MASK];
      }

      // Finish the active edit: keep voxels whose value really changed, store the
      // compact diff on the undo stack and append it to the version journal.
      function commitEdit() {
        if (!edit.active) return null;
        edit.active = false;
        const L = labelVolume,
          t = edit.touched;
        const ValueArray = L instanceof Uint32Array ? Uint32Array : Uint16Array;
        let m = 0,
          newUniform = true,
          newConst = 0,
          oldUniform = true,
          oldConst = 0,
          maxVal = 0;
        const consider = (ov, nv) => {
          if (m === 0) {
            newConst = nv;
            oldConst = ov;
          } else {
            if (nv !== newConst) newUniform = false;
            if (ov !== oldConst) oldUniform = false;
          }
          if (nv > maxVal) maxVal = nv;
          if (ov > maxVal) maxVal = ov;
          m++;
        };
        const entry = {
          name: edit.name,
          n: 0,
          bbox: Array.from(edit.bbox),
          time: Date.now(),
          form: "list",
          idx: null,
          mask: null,
          old: null,
          oldConst: null,
          nw: null,
          newConst: null,
          maxVal: 0,
          bytes: 0,
        };
        if (edit.mode === "list") {
          const n = edit.n;
          for (let q = 0; q < n; q++) {
            const c = q >>> CHUNK_BITS,
              p = q & CHUNK_MASK;
            const v = edit.idx[c][p];
            t[v >>> 3] &= ~(1 << (v & 7));
            const ov = edit.oldUniform ? edit.oldConst : edit.old[c][p];
            const nv = L[v];
            if (nv === ov) continue;
            const cw = m >>> CHUNK_BITS,
              pw = m & CHUNK_MASK;
            edit.idx[cw][pw] = v;
            if (!edit.oldUniform) edit.old[cw][pw] = ov;
            consider(ov, nv);
          }
          if (m > 0) {
            const chunks = Math.ceil(m / CHUNK);
            const trim = (arr) =>
              arr.slice(0, chunks).map((a, c) => (c === chunks - 1 ? a.slice(0, m - c * CHUNK) : a));
            entry.idx = trim(edit.idx);
            if (!oldUniform) entry.old = trim(edit.old).map((a) => ValueArray.from(a));
            if (!newUniform)
              entry.nw = entry.idx.map((a) => {
                const out = new ValueArray(a.length);
                for (let p = 0; p < a.length; p++) out[p] = L[a[p]];
                return out;
              });
          }
        } else {
          // Paged edit: drop unchanged voxels from the bitset, then store mask or list form
          forEachSetBit(t, (v) => {
            const ov = editOldAt(v),
              nv = L[v];
            if (nv === ov) t[v >>> 3] &= ~(1 << (v & 7));
            else consider(ov, nv);
          });
          if (m > 0 && m >= TOTAL_VOXELS >>> 5) {
            entry.form = "mask";
            entry.mask = t;
            edit.touched = null; // handed to the undo entry; a fresh bitset is made next time
            if (!oldUniform) {
              const ov = new ValueArray(m);
              forEachSetBit(entry.mask, (v, q) => (ov[q] = editOldAt(v)));
              entry.old = ov;
            }
            if (!newUniform) {
              const nw = new ValueArray(m);
              forEachSetBit(entry.mask, (v, q) => (nw[q] = L[v]));
              entry.nw = nw;
            }
          } else if (m > 0) {
            const idx = new Uint32Array(m),
              ov = oldUniform ? null : new ValueArray(m),
              nw = newUniform ? null : new ValueArray(m);
            forEachSetBit(t, (v, q) => {
              idx[q] = v;
              if (ov) ov[q] = editOldAt(v);
              if (nw) nw[q] = L[v];
            });
            t.fill(0);
            entry.idx = [idx];
            entry.old = ov ? [ov] : null;
            entry.nw = nw ? [nw] : null;
          }
        }
        edit.idx = [];
        edit.old = [];
        edit.pages = null;
        edit.mode = "list";
        if (m === 0) {
          notifyEditIdle();
          return null;
        }
        entry.n = m;
        entry.oldConst = oldUniform ? oldConst : null;
        entry.newConst = newUniform ? newConst : null;
        entry.maxVal = maxVal;
        const size = (x) => (!x ? 0 : Array.isArray(x) ? x.reduce((s, a) => s + a.byteLength, 0) : x.byteLength);
        entry.bytes = size(entry.idx) + size(entry.mask) + size(entry.old) + size(entry.nw) + 200;
        pushUndoEntry(entry);
        History.recordOp(entry, "new", entry.name);
        notifyEditIdle();
        updateUndoBadge();
        markLabelsDirty(entry.bbox);
        labelCountsStale = true;
        return entry;
      }
      function commitActiveStrokeToUndo() {
        return commitEdit();
      }

      // Revert the active edit without recording it (cancelled stroke, failed import)
      function abortEdit() {
        if (!edit.active) return;
        const L = labelVolume,
          t = edit.touched;
        if (edit.mode === "list") {
          for (let q = 0; q < edit.n; q++) {
            const c = q >>> CHUNK_BITS,
              p = q & CHUNK_MASK,
              v = edit.idx[c][p];
            L[v] = edit.oldUniform ? edit.oldConst : edit.old[c][p];
            t[v >>> 3] &= ~(1 << (v & 7));
          }
        } else {
          forEachSetBit(t, (v) => (L[v] = editOldAt(v)));
          t.fill(0);
        }
        edit.active = false;
        edit.aborts++;
        edit.idx = [];
        edit.old = [];
        edit.pages = null;
        edit.mode = "list";
        markLabelsDirty(Array.from(edit.bbox));
        notifyEditIdle();
      }

      function undoStackBytes() {
        return [...state.undoStack, ...state.redoStack].reduce(
          (s, e) => s + e.bytes,
          0,
        );
      }
      function pushUndoEntry(entry) {
        // the time of the edit: the page-wide Undo (recGlobalUndo, 27_record.js) takes back the most
        // recent of a label edit and a transform / landmark / tag-point step
        entry.at = performance.now();
        state.undoStack.push(entry);
        state.redoStack = [];
        // a new edit: the undone steps of the step record can no longer be redone (one line of history)
        if (typeof recDropRedo === "function") recDropRedo();
        let bytes = undoStackBytes();
        while (
          state.undoStack.length > 1 &&
          (state.undoStack.length > state.maxUndo || bytes > undoByteCap)
        ) {
          bytes -= state.undoStack.shift().bytes;
        }
        state.undoBytes = bytes;
      }

      function applyEntry(e, which) {
        const cst = which === "old" ? e.oldConst : e.newConst;
        const arr = which === "old" ? e.old : e.nw;
        ensureLabelCapacity(e.maxVal);
        const L = labelVolume;
        if (e.form === "list") {
          for (let c = 0; c < e.idx.length; c++) {
            const ic = e.idx[c],
              vc = arr ? arr[c] : null;
            if (vc) for (let p = 0; p < ic.length; p++) L[ic[p]] = vc[p];
            else for (let p = 0; p < ic.length; p++) L[ic[p]] = cst;
          }
        } else {
          const mask = e.mask;
          let q = 0;
          for (let byte = 0; byte < mask.length; byte++) {
            let b = mask[byte];
            if (b === 0) continue;
            const base = byte * 8;
            while (b) {
              const low = b & -b;
              L[base + 31 - Math.clz32(low)] = arr ? arr[q] : cst;
              q++;
              b ^= low;
            }
          }
        }
      }

      function performUndo() {
        if (edit.active) commitEdit();
        const e = state.undoStack.pop();
        if (!e) return showToast("Nothing to undo");
        applyEntry(e, "old");
        state.redoStack.push(e);
        History.recordOp(e, "old", `Undo: ${e.name}`);
        markLabelsDirty(e.bbox);
        labelCountsStale = true;
        updateUndoBadge();
        showToast(
          `Undid "${e.name}" (${e.n.toLocaleString()} voxels, ${state.undoStack.length} more undo levels)`,
        );
      }

      function performRedo() {
        if (edit.active) commitEdit();
        const e = state.redoStack.pop();
        if (!e) return showToast("Nothing to redo");
        applyEntry(e, "new");
        state.undoStack.push(e);
        History.recordOp(e, "new", `Redo: ${e.name}`);
        markLabelsDirty(e.bbox);
        labelCountsStale = true;
        updateUndoBadge();
        showToast(`Redid "${e.name}" (${e.n.toLocaleString()} voxels)`);
      }

      function updateUndoBadge() {
        // the top-bar count: label edits plus the steps of the step record (27_record.js)
        const el = document.getElementById("lblUndoCount");
        if (el) el.textContent = state.undoStack.length + (typeof recUI === "object" ? recUI.pos : 0);
        // the pop-up tips say what Undo and Redo would take back or do again
        if (typeof recPaintTopBar === "function") recPaintTopBar();
        History.updateStatusChip();
      }

      // Voxel counts per label (cached until the labels change)
      let labelCountsStale = true,
        labelCountsCache = null;
      function countLabelVoxels() {
        if (!labelCountsStale && labelCountsCache) return labelCountsCache;
        const L = labelVolume,
          counts = new Map();
        if (!L) {
          labelCountsCache = counts;
          labelCountsStale = false;
          return counts;
        }
        if (L instanceof Uint8Array) {
          const c8 = new Float64Array(256);
          for (let n = 0; n < L.length; n++) c8[L[n]]++;
          for (let id = 1; id < 256; id++) if (c8[id]) counts.set(id, c8[id]);
        } else if (L instanceof Uint16Array) {
          const c16 = new Uint32Array(65536);
          for (let n = 0; n < L.length; n++) c16[L[n]]++;
          for (let id = 1; id < 65536; id++) if (c16[id]) counts.set(id, c16[id]);
        } else {
          for (let n = 0; n < L.length; n++) {
            const id = L[n];
            if (id) counts.set(id, (counts.get(id) || 0) + 1);
          }
        }
        labelCountsCache = counts;
        labelCountsStale = false;
        return counts;
      }
