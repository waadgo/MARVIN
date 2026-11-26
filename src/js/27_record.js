      /*************************************************************************
       * 29. STEP RECORD: one list of the transform, landmark and tag-point steps,
       *     with Undo / Redo and a click on a step to go back or forward to it
       *************************************************************************/
      // v5.0c, the 5.0c request list item 4 ("Tag placement, application of transforms after tag
      // placement, and in general transform operations should keep a record as well and should
      // be able to go back and forward"). Before 5.0c each part kept its own undo list (the
      // Transform panel one per file, the Landmarks panel one without Redo, tag points none).
      //
      // The record is one ordered list of steps, oldest first:
      //   recUI.steps[0 .. pos-1]  done (Undo takes back steps[pos-1])
      //   recUI.steps[pos .. ]     undone (Redo does steps[pos] again); a new step drops them
      // A step = { id, at (performance.now() ms), time (Date.now()), area, L, file, what, before, after }
      //   area   "xfm"  the transform of one file L (sliders, drags, keys, matrices, Apply of a fit,
      //                 Reset, Bake, Invert, loaded transform files, copies)
      //          "lm"   the landmark list (place, drag, remove, rename, on / off, Read .tag, Clear)
      //          "tags" the Display tag points (place, remove, rename, import)
      //          "colours" every volume's colours (v5.0d, stage D, WP6: "Use these colours for all volumes",
      //                 34_canvasplus.js dpcUseColoursForAll; a JSON text of each volume's L.disp by id)
      //   before the state of that area just before the step (recSnapshot)
      //   after  the state just after it, taken when the step is undone (so a step that grew while a
      //          slider was dragged, coalesced in alignPushUndo, keeps its final state)
      // Undo restores `before`, Redo restores `after`. Steps of a file that was closed are left out.
      //
      // Label edits (painting) keep their own undo list (state.undoStack, with the version history of
      // the segmentation). recGlobalUndo / recGlobalRedo, used by Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y and the
      // top-bar buttons, take back the most recent step of either list (by the time it was made), so
      // there is one order of Undo for everything on the page.
      const recUI = { steps: [], pos: 0, seq: 0 };
      const REC_MAX = 500; // oldest steps are forgotten beyond this
      const REC_AREA_NAMES = { xfm: "Transform", lm: "Landmarks", tags: "Tag points", colours: "Colours" };

      // ---------- the state of one area ----------
      function recSnapshot(area, L) {
        if (area === "xfm") {
          const x = L.xfm;
          // v5.0d (stage D, WP5): with the layer's thin-plate spline warp, or null (warpCopy, 23_warp.js)
          return { T0: m4Copy(x.T0), p: { ...x.p }, c: x.c.slice(), source: x.source || "", warp: typeof warpCopy === "function" ? warpCopy(L.warp) : null };
        }
        if (area === "lm") return lmSnapshot();
        if (area === "tags") return JSON.stringify({ list: state.tagMarkers, active: state.activeMarkerIdx });
        if (area === "colours") return dpcColourSnapshot();
        throw new Error(`recSnapshot: unknown area ${area}`);
      }
      function recRestore(area, L, s, how) {
        if (area === "xfm") {
          L.xfm.T0 = m4Copy(s.T0);
          L.xfm.p = { ...s.p };
          L.xfm.c = s.c.slice();
          L.xfm.source = s.source;
          L.xfm.lastWhat = null; // the next change starts a new step
          // v5.0d (stage D, WP5): the warp of that state (none in steps saved without one); set before
          // alignChanged, whose updateLayerMatrices makes the warp's map
          L.warp = s.warp && typeof warpCopy === "function" ? warpCopy(s.warp) : null;
          alignChanged(L, how);
          if (typeof viewGridTransformsChanged === "function") viewGridTransformsChanged();
          if (alignUI.open) renderAlignPanel();
          if (typeof renderLandmarkPanel === "function") renderLandmarkPanel(); // "Applied" follows
          return;
        }
        if (area === "lm") {
          const o = JSON.parse(s);
          lmUI.list = o.list;
          lmUI.seq = o.seq;
          lmUI.active = o.active;
          lmUI.drag = null;
          lmChanged();
          return;
        }
        if (area === "colours") return dpcColourRestore(s);
        if (area === "tags") {
          const o = JSON.parse(s);
          state.tagMarkers = o.list;
          state.activeMarkerIdx = Math.max(0, Math.min(o.active, o.list.length - 1));
          tagsChanged();
        }
      }
      // after any change of the tag points: 3D spheres, the list, the slice overlays, the project file
      function tagsChanged() {
        if (typeof rebuild3DTagMarkers === "function") rebuild3DTagMarkers();
        if (typeof renderObjectDrawerList === "function") renderObjectDrawerList();
        markOverlayDirty();
        if (typeof History === "object" && History.saveProjectMetaSoon) History.saveProjectMetaSoon();
      }

      // ---------- adding steps ----------
      // Call BEFORE the change. Returns the step (a cancelled drag hands it to recCancel).
      function recPush(area, what, L = null) {
        // undone steps can no longer be redone once something new is done (one line of history)
        recUI.steps.length = recUI.pos;
        if (typeof state === "object" && state.redoStack && state.redoStack.length) state.redoStack = [];
        const step = {
          id: ++recUI.seq,
          at: performance.now(),
          time: Date.now(),
          area,
          L,
          file: L ? L.name : "",
          what,
          before: recSnapshot(area, L),
          after: null,
        };
        recUI.steps.push(step);
        recUI.pos = recUI.steps.length;
        if (recUI.steps.length > REC_MAX) {
          recUI.steps.shift();
          recUI.pos--;
        }
        recLog(step, "done");
        if (typeof regObjRecordStep === "function") regObjRecordStep(step, "done");
        recChanged();
        return step;
      }
      // the last done step, when it is of this area (and file): used to merge a burst of slider moves
      function recLastIs(area, L = null) {
        const s = recUI.steps[recUI.pos - 1];
        return !!s && s.area === area && s.L === L && recUI.pos === recUI.steps.length;
      }
      // Gives a step a better description once it is known (alignChanged knows "landmark fit …")
      function recDescribe(step, what) {
        if (step && what) step.what = what;
        recChanged();
      }
      // A step that did not happen after all (a cancelled drag): its state comes back, it leaves the list
      function recCancel(step) {
        const n = recUI.steps.indexOf(step);
        if (n < 0) return;
        recRestore(step.area, step.L, step.before, "cancelled");
        recUI.steps.splice(n, 1);
        recUI.pos = Math.min(recUI.pos, recUI.steps.length);
        recChanged();
      }
      // A label edit is a new step too: the undone record steps can no longer be redone (01_core.js)
      function recDropRedo() {
        if (recUI.pos < recUI.steps.length) {
          recUI.steps.length = recUI.pos;
          recChanged();
        }
      }
      // The tag points of another scan (a new volume, a restored project): their old steps are dropped
      function recForgetArea(area) {
        const done = recUI.steps.slice(0, recUI.pos).filter((s) => s.area !== area).length;
        recUI.steps = recUI.steps.filter((s) => s.area !== area);
        recUI.pos = done;
        recChanged();
      }
      // The view grid changed (12_layers.js): the tag points move to the new voxel grid, and so do
      // the ones kept in the record. conv(ijk) gives the voxel of the new grid.
      function recConvertTags(conv) {
        const move = (snap) => {
          if (!snap) return snap;
          const o = JSON.parse(snap);
          for (const mk of o.list) mk.ijk = conv(mk.ijk);
          return JSON.stringify(o);
        };
        for (const s of recUI.steps) {
          if (s.area !== "tags") continue;
          s.before = move(s.before);
          s.after = move(s.after);
        }
      }
      // A file was closed (12_layers.js removeLayer): its steps are dropped
      function recForgetLayer(L) {
        const done = recUI.steps.slice(0, recUI.pos).filter((s) => s.L !== L).length;
        recUI.steps = recUI.steps.filter((s) => s.L !== L);
        recUI.pos = done;
        recChanged();
      }
      // a step whose file was closed cannot be undone or redone
      function recStepValid(s) {
        return !s.L || layers.includes(s.L);
      }

      // ---------- Undo, Redo, go to a step ----------
      function recUndo(opts = {}) {
        while (recUI.pos > 0 && !recStepValid(recUI.steps[recUI.pos - 1])) {
          recUI.steps.splice(recUI.pos - 1, 1);
          recUI.pos--;
        }
        if (recUI.pos === 0) {
          if (!opts.quiet) showToast("Nothing to undo in the steps of Transform, Landmarks and tag points");
          recChanged();
          return false;
        }
        const s = recUI.steps[recUI.pos - 1];
        s.after = recSnapshot(s.area, s.L);
        recRestore(s.area, s.L, s.before, "undo");
        recUI.pos--;
        recLog(s, "undone");
        if (typeof regObjRecordStep === "function") regObjRecordStep(s, "undone");
        recChanged();
        if (!opts.quiet) showToast(`Undo: ${recStepText(s)}`);
        return true;
      }
      function recRedo(opts = {}) {
        while (recUI.pos < recUI.steps.length && !recStepValid(recUI.steps[recUI.pos])) recUI.steps.splice(recUI.pos, 1);
        if (recUI.pos >= recUI.steps.length) {
          if (!opts.quiet) showToast("Nothing to redo in the steps of Transform, Landmarks and tag points");
          recChanged();
          return false;
        }
        const s = recUI.steps[recUI.pos];
        recRestore(s.area, s.L, s.after, "redo");
        recUI.pos++;
        recLog(s, "redone");
        if (typeof regObjRecordStep === "function") regObjRecordStep(s, "redone");
        recChanged();
        if (!opts.quiet) showToast(`Redo: ${recStepText(s)}`);
        return true;
      }
      // Back or forward to just after step number n of the list (n = 0: before the first step)
      function recGoTo(n) {
        n = Math.max(0, Math.min(recUI.steps.length, n));
        let guard = REC_MAX + 2;
        while (recUI.pos > n && guard-- > 0) if (!recUndo({ quiet: true })) break;
        while (recUI.pos < n && guard-- > 0) if (!recRedo({ quiet: true })) break;
        showToast(n === 0 ? "Back to before the first step" : `At step ${n}: ${recStepText(recUI.steps[n - 1])}`);
      }

      // ---------- Undo / Redo for the whole page (label edits and the record, by time) ----------
      // the most recent done label edit or record step is taken back; Redo does the most recently
      // undone one again (that is the oldest of the two candidates, since Undo goes back in time)
      function recGlobalUndo() {
        if (typeof edit === "object" && edit.active) commitEdit();
        const lab = state.undoStack[state.undoStack.length - 1];
        const rec = recUI.steps[recUI.pos - 1];
        if (lab && (!rec || (lab.at || 0) > rec.at)) return performUndo();
        if (rec) return recUndo();
        return performUndo(); // says "Nothing to undo"
      }
      function recGlobalRedo() {
        if (typeof edit === "object" && edit.active) commitEdit();
        const lab = state.redoStack[state.redoStack.length - 1];
        const rec = recUI.steps[recUI.pos];
        if (lab && (!rec || (lab.at || 0) < rec.at)) return performRedo();
        if (rec) return recRedo();
        return performRedo();
      }
      // what the top-bar buttons would do now (their pop-up tips)
      function recGlobalTips() {
        const lab = state.undoStack[state.undoStack.length - 1],
          rec = recUI.steps[recUI.pos - 1];
        const labR = state.redoStack[state.redoStack.length - 1],
          recR = recUI.steps[recUI.pos];
        const u = lab && (!rec || (lab.at || 0) > rec.at) ? `label edit "${lab.name}"` : rec ? recStepText(rec) : "";
        const r = labR && (!recR || (labR.at || 0) < recR.at) ? `label edit "${labR.name}"` : recR ? recStepText(recR) : "";
        return { undo: u ? `Undo: ${u}` : "Undo (nothing to undo)", redo: r ? `Redo: ${r}` : "Redo (nothing to redo)" };
      }

      // ---------- text, log, panel ----------
      // v5.0d (WP1c): on screen (toasts, tips, the Steps list) the file of a step carries its present
      // number (fileTag) while it is open, and the file names inside the step's text too (fileTagText,
      // both in 12_layers.js); the step itself keeps the plain names, as the event log does (recLog)
      function recStepFile(s) {
        if (!s.file) return "";
        return s.L && layers.includes(s.L) ? fileTag(s.L) : fileTagText(s.file);
      }
      function recStepWhat(s) {
        return fileTagText(s.what, s.L && layers.includes(s.L) ? s.L : null);
      }
      function recStepText(s) {
        const file = recStepFile(s);
        return `${REC_AREA_NAMES[s.area]}${file ? ` ${file}` : ""}: ${recStepWhat(s)}`;
      }
      // every step also goes to the project's event log (Versions ▸ the project), as transforms already did
      function recLog(s, how) {
        if (typeof History !== "object" || !History.logEvent) return;
        try {
          History.logEvent({ type: "step", how, area: s.area, file: s.file, what: s.what });
        } catch (err) {
          /* no project: nothing to log */
        }
      }
      let recPaintPending = false;
      function recChanged() {
        if (recPaintPending) return;
        recPaintPending = true;
        requestAnimationFrame(() => {
          recPaintPending = false;
          renderRecordPanel();
          updateUndoBadge(); // the count and the tips of the top-bar Undo / Redo (01_core.js)
          // the Undo / Redo buttons and counts of the Transform and Landmarks panels follow
          if (typeof alignPanelRefresh === "function" && alignUI.open) alignPanelRefresh();
          if (typeof renderLandmarkPanel === "function") renderLandmarkPanel();
        });
      }
      function recPaintTopBar() {
        const t = recGlobalTips();
        const u = document.getElementById("btnUndo"),
          r = document.getElementById("btnRedo");
        // v5.0d (stage D, WP6, step 9): in the Mouse layout the count beside the Undo arrow is not drawn
        // (plan 5.6.8, css/ui50.css); the tip says it
        const count = document.getElementById("lblUndoCount");
        const n = count ? Number(count.textContent) || 0 : 0;
        const undoTip = n ? `${t.undo} (${n} ${n === 1 ? "step" : "steps"} to undo)` : t.undo;
        if (u && u.dataset.tip !== undoTip) u.dataset.tip = undoTip;
        if (r && r.dataset.tip !== t.redo) r.dataset.tip = t.redo;
      }
      function recClock(ms) {
        const d = new Date(ms);
        const two = (n) => String(n).padStart(2, "0");
        return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
      }
      // The Steps section of the left bar (both workspaces, folded at first): newest first; undone
      // steps are dimmed; a click on a step goes back or forward to just after it
      function renderRecordPanel() {
        const body = document.getElementById("recPanelBody");
        const info = document.getElementById("secInfo_rec");
        const steps = recUI.steps.filter(recStepValid);
        if (info) info.textContent = steps.length ? `${recUI.steps.slice(0, recUI.pos).filter(recStepValid).length} / ${steps.length}` : "";
        if (!body) return;
        let html = `<div class="dp-rec-btns">
            <button type="button" class="dp-btn" data-rec="undo" ${recUI.pos ? "" : "disabled"} title="Take back the last step (Ctrl/⌘+Z)">Undo</button>
            <button type="button" class="dp-btn" data-rec="redo" ${recUI.pos < recUI.steps.length ? "" : "disabled"} title="Do the next undone step again (Ctrl/⌘+Shift+Z or Ctrl+Y)">Redo</button>
            <span class="text-fs10 text-slate-500">Click a step: back or forward to it</span></div>`;
        if (!recUI.steps.length) html += `<div class="text-fs10 text-slate-400" data-rec-empty>No steps yet. Moving a file, landmarks and tag points are listed here.</div>`;
        else {
          html += `<ol class="dp-rec-list" reversed>`;
          for (let n = recUI.steps.length - 1; n >= 0; n--) {
            const s = recUI.steps[n];
            if (!recStepValid(s)) continue;
            const done = n < recUI.pos;
            const here = n === recUI.pos - 1;
            html += `<li><button type="button" class="dp-rec-step${done ? "" : " dp-rec-undone"}${here ? " dp-rec-here" : ""}" data-rec-step="${n + 1}" title="${done ? "Done" : "Undone (Redo or a click brings it back)"}: ${escapeHtml(recStepText(s))}">
                <span class="dp-rec-time">${recClock(s.time)}</span><span class="dp-rec-area">${REC_AREA_NAMES[s.area]}</span><span class="dp-rec-what">${escapeHtml(s.file ? `${recStepFile(s)}: ${recStepWhat(s)}` : recStepWhat(s))}</span></button></li>`;
          }
          html += `</ol>`;
          html += `<button type="button" class="dp-rec-step dp-rec-start${recUI.pos === 0 ? " dp-rec-here" : ""}" data-rec-step="0" title="Back to before the first step">Start (before the first step)</button>`;
        }
        if (body.dataset.html === html) return;
        body.dataset.html = html;
        body.innerHTML = html;
      }
      function bindRecordPanel() {
        const body = document.getElementById("recPanelBody");
        if (!body || body.dataset.bound) return;
        body.dataset.bound = "1";
        body.addEventListener("click", (e) => {
          const b = e.target.closest("[data-rec],[data-rec-step]");
          if (!b) return;
          if (b.dataset.rec === "undo") return recUndo();
          if (b.dataset.rec === "redo") return recRedo();
          if (b.dataset.recStep !== undefined) recGoTo(Number(b.dataset.recStep));
        });
        renderRecordPanel();
      }
