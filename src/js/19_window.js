      /*************************************************************************
       * 22. v4.4: TYPED INTENSITY WINDOW (Mmin / Mmax) AND THE MEMORY TEXT
       *************************************************************************/
      // The window is kept in display units 0..1000 (0 = the scan's lowest value, 1000 = its
      // highest, see displayToReal). Mmin and Mmax are now text boxes: click, type a value in
      // the file's units, Enter applies it, ↑ / ↓ nudge it (Shift: ×10), Esc cancels. Values
      // beyond the scan's range are allowed (display units below 0 or above 1000); the colour
      // bar then spans the wider range, with dashed lines at the scan's own lowest and highest
      // values. Dragging on the colour bar still moves Mmax, Mmin or the whole window, within
      // the range the bar shows when the drag starts.

      function realToDisplay(slot, x) {
        const [lo, hi] = realRange[slot] || [0, 1000];
        return hi === lo ? 0 : ((x - lo) * 1000) / (hi - lo);
      }
      // The values the colour bar shows: the scan's range, widened to hold the window
      function lutAxis() {
        return [Math.min(0, state.lutMin), Math.max(1000, state.lutMax)];
      }
      // A round step of about 1 % of the scan's range, in the file's units (1, 2 or 5 × 10^n)
      function lutNudgeStep(slot) {
        const [lo, hi] = realRange[slot] || [0, 1000];
        const x = Math.abs(hi - lo) / 100 || 1;
        const p = Math.pow(10, Math.floor(Math.log10(x)));
        return x >= 5 * p ? 5 * p : x >= 2 * p ? 2 * p : p;
      }
      // The numbers in the boxes; a box being typed in keeps what is typed
      function showLutNumbers() {
        const slot = windowSlot();
        for (const [id, v] of [
          ["lblLutMax", state.lutMax],
          ["lblLutMin", state.lutMin],
        ]) {
          const el = document.getElementById(id);
          if (!el) continue;
          const text = formatReal(displayToReal(slot, v));
          if ("value" in el && el.tagName === "INPUT") {
            if (document.activeElement !== el && el.value !== text) el.value = text;
          } else if (el.textContent !== text) el.textContent = text;
        }
      }
      // Sets Mmin or Mmax from a value in the file's units; false (and a message) when refused
      function setLutBound(which, real) {
        const slot = windowSlot();
        if (!Number.isFinite(real)) {
          showToast("Type a number, for example 120 or -3.5");
          return false;
        }
        const v = realToDisplay(slot, real);
        if (!Number.isFinite(v) || Math.abs(v) > 1e9) {
          showToast("That value is too far from the scan's range");
          return false;
        }
        if (which === "max" && v <= state.lutMin) {
          showToast(`Mmax must be above Mmin (${formatReal(displayToReal(slot, state.lutMin))})`);
          return false;
        }
        if (which === "min" && v >= state.lutMax) {
          showToast(`Mmin must be below Mmax (${formatReal(displayToReal(slot, state.lutMax))})`);
          return false;
        }
        if (which === "max") state.lutMax = v;
        else state.lutMin = v;
        renderFlags.lut = true;
        refreshAllViews();
        return true;
      }
      function parseLutText(text) {
        const t = String(text || "")
          .trim()
          .replace(/\s+/g, "")
          .replace(/,(?=\d*$)/, "."); // 3,5 = 3.5
        return t === "" || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t) ? NaN : Number(t);
      }
      function bindLutInputs() {
        for (const [id, which] of [
          ["lblLutMax", "max"],
          ["lblLutMin", "min"],
        ]) {
          const el = document.getElementById(id);
          if (!el || el.tagName !== "INPUT" || el.dataset.bound) continue;
          el.dataset.bound = "1";
          const current = () => formatReal(displayToReal(windowSlot(), which === "max" ? state.lutMax : state.lutMin));
          el.addEventListener("focus", () => {
            el.dataset.before = el.value = current();
            requestAnimationFrame(() => el.select());
          });
          // the pointer on a box does not start a drag on the colour bar or a stroke
          el.addEventListener("pointerdown", (e) => e.stopPropagation());
          el.addEventListener("keydown", (e) => {
            const k = e.key;
            if (k === "Enter") {
              e.preventDefault();
              if (setLutBound(which, parseLutText(el.value))) el.dataset.before = current();
              el.blur();
            } else if (k === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              el.dataset.cancel = "1";
              el.value = el.dataset.before || current();
              el.blur();
            } else if (k === "ArrowUp" || k === "ArrowDown") {
              e.preventDefault();
              e.stopPropagation();
              const typed = parseLutText(el.value);
              const base = Number.isFinite(typed) ? typed : displayToReal(windowSlot(), which === "max" ? state.lutMax : state.lutMin);
              const st = lutNudgeStep(windowSlot()) * (e.shiftKey ? 10 : 1);
              // to the next round value above or below (the values stay on the step grid)
              const next = k === "ArrowUp" ? (Math.floor(base / st + 1e-9) + 1) * st : (Math.ceil(base / st - 1e-9) - 1) * st;
              if (setLutBound(which, Number(next.toPrecision(12)))) el.value = current();
              el.dataset.before = current();
            }
          });
          // clicking elsewhere applies a changed number too; Esc does not
          el.addEventListener("blur", () => {
            const cancelled = el.dataset.cancel === "1";
            el.dataset.cancel = "";
            if (!cancelled && el.value.trim() !== (el.dataset.before || "")) setLutBound(which, parseLutText(el.value));
            el.value = current();
          });
        }
      }

      function bindLUTBarEvents() {
        const canvas = document.getElementById("lutHistogramCanvas");
        bindLutInputs();
        if (!canvas) return;
        let drag = null; // { mode: 'min' | 'max' | 'level', y0, min0, max0, a0, a1 }
        canvas.addEventListener("pointerdown", (e) => {
          try {
            canvas.setPointerCapture(e.pointerId);
          } catch (err) {}
          const rect = canvas.getBoundingClientRect();
          const [a0, a1] = lutAxis(); // fixed for the whole drag
          const span = a1 - a0;
          const val = a1 - ((e.clientY - rect.top) / rect.height) * span;
          const near = 0.085 * span;
          drag = { id: e.pointerId, y0: e.clientY, min0: state.lutMin, max0: state.lutMax, a0, a1, h: rect.height || 1 };
          if (Math.abs(val - state.lutMax) < near) drag.mode = "max";
          else if (Math.abs(val - state.lutMin) < near) drag.mode = "min";
          else drag.mode = "level";
        });
        canvas.addEventListener("pointermove", (e) => {
          if (!drag || e.pointerId !== drag.id) return;
          const { a0, a1 } = drag;
          const span = a1 - a0,
            gap = 0.02 * span;
          const delta = -((e.clientY - drag.y0) / drag.h) * span;
          if (drag.mode === "max") state.lutMax = Math.max(state.lutMin + gap, Math.min(a1, drag.max0 + delta));
          else if (drag.mode === "min") state.lutMin = Math.max(a0, Math.min(state.lutMax - gap, drag.min0 + delta));
          else {
            const width = drag.max0 - drag.min0;
            const lo = Math.max(a0, Math.min(a1 - width, drag.min0 + delta));
            state.lutMin = lo;
            state.lutMax = lo + width;
          }
          renderFlags.lut = true;
          refreshAllViews();
        });
        const end = () => {
          drag = null;
        };
        for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) canvas.addEventListener(type, end);
      }

      // ---------- memory text (tab bar): MARVIN's own count ----------
      // The typed arrays MARVIN holds: scans, label files, the segmentation, the undo steps
      // and the 3D surfaces. Each buffer is counted once (the view-grid scan's data is also
      // volumeT1). The browser itself uses more (code, canvases, WebGL), which no page can measure
      // exactly, so the limit shown is MARVIN's budget for this device (memoryBudgetBytes).
      function memoryParts() {
        const seen = new Set();
        const add = (a) => {
          if (!a || !a.buffer || seen.has(a.buffer)) return 0;
          seen.add(a.buffer);
          return a.buffer.byteLength;
        };
        let scans = 0,
          labelFiles = 0;
        for (const L of layers) {
          if (L.kind === "labels") labelFiles += add(L.data);
          else scans += add(L.data);
        }
        scans += add(volumeT1);
        const seg = add(labelVolume);
        const undo = state.undoBytes || 0;
        let mesh = 0;
        try {
          for (const m of extractedLabelMeshes.values()) {
            const g = m.mesh && m.mesh.geometry;
            if (!g) continue;
            for (const k of Object.keys(g.attributes || {})) mesh += (g.attributes[k].array || { byteLength: 0 }).byteLength;
            if (g.index && g.index.array) mesh += g.index.array.byteLength;
          }
        } catch (e) {}
        return { scans, labelFiles, seg, undo, mesh, total: scans + labelFiles + seg + undo + mesh };
      }
      const GB = 1073741824;
      function fmtGB(n) {
        return `${(n / GB).toFixed(n >= 10 * GB ? 1 : n < 0.095 * GB ? 3 : 2)} GB`;
      }
      function updateMemoryText() {
        const el = document.getElementById("memUse");
        if (!el) return;
        const m = memoryParts();
        const budget = memoryBudgetBytes();
        const text = `Memory ${fmtGB(m.total)}`;
        if (el.textContent !== text) el.textContent = text;
        el.classList.toggle("dp-mem-high", m.total > 0.8 * budget);
        let heap = "";
        try {
          if (performance.memory && performance.memory.jsHeapSizeLimit) heap = `\nBrowser JavaScript heap: ${fmtGB(performance.memory.usedJSHeapSize)} used, limit ${fmtGB(performance.memory.jsHeapSizeLimit)}`;
        } catch (e) {}
        el.title =
          `MARVIN's own memory use (each buffer counted once):\n` +
          `  scans ${fmtBytes(m.scans)}\n  label files ${fmtBytes(m.labelFiles)}\n  segmentation ${fmtBytes(m.seg)}\n` +
          `  undo steps ${fmtBytes(m.undo)}\n  3D surfaces ${fmtBytes(m.mesh)}\n` +
          `Limit for this device: about ${fmtGB(budget)} (what MARVIN expects a page may use here; the Open dialog warns above it)${heap}\n` +
          `The text turns amber above 80 % of the limit. The browser itself uses more (code, views, 3D).`;
      }
      function startMemoryMeter() {
        updateMemoryText();
        setInterval(updateMemoryText, 2000);
      }
