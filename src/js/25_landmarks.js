      /*************************************************************************
       * 27. LANDMARKS (v5.0 stage B, 5.4): tool K in the Register columns, the table in the
       *     left bar, fits (rigid 6, 7, 9, 10 or 12 numbers) with leave-one-out errors, Apply into
       *     the Transform machinery, .tag files with Volumes = 2
       *     v5.0d (stage D, WP4): the "Transform type" menu with MNI register's six types in
       *     register's order (LM_KIND_ORDER / LM_KIND_INFO of 22_lm_math.js), greyed types with
       *     the reason (lmKindProblem) and the note (lmKindNote), the Parameters fold, and the
       *     .xfm comment with register's name and tagtoxfm's flag
       *     v5.0d (stage D, WP5): the sixth type, the thin-plate spline (lmFitTps of 22_lm_math.js):
       *     Apply sets a warp on the moving volume (23_warp.js), which follows the landmarks while
       *     they change; Save .xfm writes the spline (lmWriteTpsXfm); Fine-tune is not possible
       *************************************************************************/
      // A landmark is one anatomical point, marked in two or more volumes:
      //   { id, name, on, pts: { [layer id]: [x, y, z] } }
      // Each position is in that volume's FILE world (millimetres of the file, A · voxel, before
      // any transform), so a point stays on its anatomy when the volume is moved, and the fit
      // gives the matrix M from the moving file's world to the target file's world (the matrix
      // of tagtoxfm, mincresample -transformation, and of the Transform panel).
      // The fit pairs the target (regTarget) with the moving volume of Merged (regMoving).
      // Apply: T_moving = T_target · M (Undo in the Transform panel restores the old one).
      // The short names of the types in messages (reasons, toasts, the Transform base and the step
      // record). The menu shows LM_KIND_INFO's label and detail instead (v5.0d, WP4). The four 5.0c
      // texts are kept as they were, because saved projects' event logs and older checks hold them.
      const LM_KIND_NAMES = {
        rigid: "Rigid (6 numbers)",
        sim7: "Rigid + one scale (7)",
        scale9: "Rigid + three scales (9)",
        lsq10: "Rigid + three scales + X shear (10)",
        affine: "Affine (12)",
        tps: "Thin-plate spline",
      };
      // (v5.0d, WP5: the reason LM_TPS_LATER of WP4, "comes with WP5 …", is gone: the spline is built in)
      // kind = the chosen type: one key of LM_KINDS (22_lm_math.js), or "tps" (v5.0d, WP5).
      // paramsOpen = whether the Parameters fold is open (kept when the panel is drawn again).
      // kindKey / kindStates = the greyed types of the present pairs (lmKindStates), worked out once
      // per change of the landmarks.
      const lmUI = { list: [], seq: 0, kind: "rigid", active: null, drag: null, fit: null, fitKey: "", applied: null, paramsOpen: false, kindKey: "", kindStates: null };

      function lmToolOn() {
        return alignUI.open && alignUI.mode === "landmark" && regActive();
      }
      function lmToolChanged() {
        if (typeof regActive === "function" && regActive()) for (const v of regViews()) v.overlayDirty = true;
        renderLandmarkPanel();
        scheduleRender();
      }
      function lmFind(id) {
        return lmUI.list.find((x) => x.id === id) || null;
      }
      function lmNew(name) {
        let k = 1;
        if (!name) while (lmUI.list.some((x) => x.name === `L${k}`)) k++;
        const lm = { id: ++lmUI.seq, name: name || `L${k}`, on: true, pts: {} };
        lmUI.list.push(lm);
        return lm;
      }
      function lmSnapshot() {
        return JSON.stringify({ list: lmUI.list, seq: lmUI.seq, active: lmUI.active, kind: lmUI.kind });
      }
      // Saves the landmark list before a change as a step of the step record (27_record.js, v5.0c:
      // one list with the transform and tag-point steps, with Undo and Redo). Returns the step.
      function lmPushUndo(what, opts = {}) {
        return recPush("lm", what, null, opts);
      }
      // Undo of the Landmarks panel: the last step of the record (often a landmark step, but an Apply
      // or a drag in Merged made after it is taken back first: one order for all steps)
      function lmUndo() {
        return recUndo();
      }
      // a landmark point changed: new fit, table, overlays
      function lmChanged() {
        lmUI.fitKey = "";
        // v5.0d (stage D, WP5): warps made from landmarks are fitted again first (live; 23_warp.js)
        if (typeof warpFollowLandmarks === "function") warpFollowLandmarks();
        renderLandmarkPanel();
        if (typeof renderRegObjectsPanel === "function") renderRegObjectsPanel();
        if (typeof regActive === "function" && regActive()) for (const v of regViews()) v.overlayDirty = true;
        scheduleRender();
      }
      function lmTargetChanged() {
        lmChanged();
      }
      function lmSetPoint(lm, L, w) {
        lm.pts[L.id] = [w[0], w[1], w[2]];
      }
      function lmDeleteActive() {
        const lm = lmFind(lmUI.active);
        if (!lm) return showToast("Select a landmark first (click its point or its row)");
        lmPushUndo(`removed ${lm.name}`);
        lmUI.list = lmUI.list.filter((x) => x !== lm);
        lmUI.active = null;
        lmChanged();
        showToast(`Removed landmark ${lm.name} (Undo brings it back)`);
      }

      // ---------- the fit of the current pair ----------
      function lmPairNow() {
        return { t: typeof regTarget === "function" ? regTarget() : null, m: typeof regMoving === "function" ? regMoving() : null };
      }
      // rows with a point in both volumes; P = moving points, Q = target points (file worlds)
      function lmRows(t, m) {
        const rows = [];
        if (!t || !m) return rows;
        for (const lm of lmUI.list) {
          const p = lm.pts[m.id],
            q = lm.pts[t.id];
          if (p && q) rows.push({ lm, p, q });
        }
        return rows;
      }
      function lmComputeFit(kind = lmUI.kind) {
        const { t, m } = lmPairNow();
        const key = JSON.stringify([kind, t && t.id, m && m.id, lmUI.list]);
        if (kind === lmUI.kind && key === lmUI.fitKey && lmUI.fit) return lmUI.fit;
        let f;
        if (!t || !m) f = { ok: false, reason: "Open two volumes: a target and a moving one", rows: [] };
        else {
          const all = lmRows(t, m);
          const rows = all.filter((r) => r.lm.on);
          const need = lmMinPoints(kind);
          // v5.0d (stage D, WP5): the thin-plate spline has its own fit (lmTpsFit below)
          if (kind === "tps") f = lmTpsFit(rows, all, t, m);
          else if (rows.length < need) f = { ok: false, reason: `${LM_KIND_NAMES[kind]} needs at least ${need} landmarks marked in both volumes (now ${rows.length})`, rows: all };
          else {
            const P = rows.map((r) => r.p),
              Q = rows.map((r) => r.q);
            const fit = lmFit(P, Q, kind);
            if (!fit.ok) f = { ok: false, reason: `The fit is not possible: ${fit.reason}`, rows: all };
            else {
              const loo = lmLeaveOneOut(P, Q, kind);
              const err = new Map(),
                looErr = new Map();
              rows.forEach((r, n) => {
                err.set(r.lm.id, fit.errors[n]);
                looErr.set(r.lm.id, loo[n]);
              });
              // rows switched off: their error under the fit made without them
              for (const r of all)
                if (!r.lm.on) {
                  const w = m4Apply(fit.T, r.p);
                  err.set(r.lm.id, Math.hypot(w[0] - r.q[0], w[1] - r.q[1], w[2] - r.q[2]));
                }
              const looVals = loo.filter((x) => x !== null);
              const looRms = looVals.length ? Math.sqrt(looVals.reduce((a, b) => a + b * b, 0) / looVals.length) : null;
              let worst = null;
              for (const r of rows) if (!worst || err.get(r.lm.id) > err.get(worst.lm.id)) worst = r;
              // (v5.0d, WP4: params = the fitted numbers of lmFit, lmFitParams in 22_lm_math.js; null for affine)
              f = { ok: true, T: fit.T, rms: fit.rms, err, looErr, looRms, worst: worst && worst.lm.id, n: rows.length, rows: all, t, m, kind, params: fit.params || null };
            }
          }
        }
        if (kind === lmUI.kind) {
          lmUI.fit = f;
          lmUI.fitKey = key;
        }
        return f;
      }
      // v5.0d (stage D, WP5): the fit of the thin-plate spline, in the form of the linear fits:
      //   { ok, kind: "tps", tps, T: null, rms, err, looErr, looRms, worst: null, n, rows, t, m, params: null }
      //   tps     lmFitTps(Q, P) (22_lm_math.js): f maps the target's file world to the moving file world,
      //           f(target landmark) = moving landmark (as tagtoxfm -tps and mincresample use it)
      //   err     |f(q) − p| per landmark in moving mm: zero by construction for the rows switched on
      //           (rounding only, about 1e-13), the real distance for rows switched off
      //   looErr  lmTpsLeaveOneOut (moving mm; null where the spline without that pair is impossible)
      // f.T is null: there is no 4 × 4 matrix (lmFitApplied, lmApply, lmSaveXfm and the panel ask f.kind)
      function lmTpsFit(rows, all, t, m) {
        const need = lmMinPoints("tps");
        if (rows.length < need) return { ok: false, reason: `${LM_KIND_NAMES.tps} needs at least ${need} landmarks marked in both volumes (now ${rows.length})`, rows: all };
        const P = rows.map((r) => r.p),
          Q = rows.map((r) => r.q);
        // (lmFitTps takes the TARGET points first: f goes target -> moving)
        const tps = lmFitTps(Q, P);
        if (!tps.ok) return { ok: false, reason: `The fit is not possible: ${tps.reason}`, rows: all };
        const loo = lmTpsLeaveOneOut(Q, P);
        const err = new Map(),
          looErr = new Map();
        for (const r of all) {
          const y = lmTpsApply(tps, r.q);
          err.set(r.lm.id, Math.hypot(y[0] - r.p[0], y[1] - r.p[1], y[2] - r.p[2]));
        }
        rows.forEach((r, n) => looErr.set(r.lm.id, loo[n]));
        const onErr = rows.map((r) => err.get(r.lm.id));
        const rms = Math.sqrt(onErr.reduce((a, b) => a + b * b, 0) / onErr.length);
        const looVals = loo.filter((x) => x !== null);
        const looRms = looVals.length ? Math.sqrt(looVals.reduce((a, b) => a + b * b, 0) / looVals.length) : null;
        return { ok: true, kind: "tps", tps, T: null, rms, err, looErr, looRms, worst: null, n: rows.length, rows: all, t, m, params: null };
      }
      // is the current fit applied to the moving volume (T_m = T_t · M)?
      // (v5.0d, WP5: for the spline, the moving volume has a warp that follows these landmarks, starts
      // from the target's world and is the same spline: layerWarp and warpSameTps of 23_warp.js)
      function lmFitApplied(f) {
        if (!f || !f.ok) return false;
        if (f.kind === "tps") {
          const w = layerWarp(f.m);
          return !!w && w.follow && w.targetId === f.t.id && warpSameTps(w.tps, f.tps);
        }
        const want = m4Mul(f.t.T, f.T);
        return f.m.T.every((r, i) => r.every((x, j) => Math.abs(x - want[i][j]) < 1e-9));
      }
      function lmApply() {
        const f = lmComputeFit();
        if (!f.ok) return showToast(f.reason);
        const { t, m } = f;
        alignUI.layer = m;
        alignUI.ref = t;
        // v5.0d (stage D, WP5): the spline becomes a warp of m (warpSet, 23_warp.js: one step of the
        // step record; m's 4 × 4 transform is kept, unused while the warp is on)
        if (f.kind === "tps") {
          const source = `landmarks: ${LM_KIND_NAMES.tps}, ${f.n} points`;
          warpSet(m, warpNew(f.tps, t, true, source), `landmark fit (${LM_KIND_NAMES.tps}, ${f.n} points)`);
          if (alignUI.open) renderAlignPanel();
          renderLandmarkPanel();
          showToast(`${fileTag(m)} is drawn on ${fileTag(t)} through a thin-plate spline of ${f.n} landmarks (it follows them while they change; Files: WARPED). Undo takes it back.`, { action: labelGiveOffer(m) });
          return;
        }
        alignSetMatrix(m, f.T, `landmarks: ${LM_KIND_NAMES[f.kind]}, ${f.n} points, RMS ${f.rms.toFixed(2)} mm`, `landmark fit (${LM_KIND_NAMES[f.kind]}, ${f.n} points)`);
        if (typeof viewGridTransformsChanged === "function") viewGridTransformsChanged();
        layersChanged();
        if (alignUI.open) renderAlignPanel();
        renderLandmarkPanel();
        // (v5.0d, WP1c: the files with their numbers by place, fileTag in 12_layers.js)
        // (v5.0d, WP1b: with the offer to give m's label files its new transform, labelGiveOffer in 24_register.js)
        showToast(`${fileTag(m)} moved onto ${fileTag(t)}: ${LM_KIND_NAMES[f.kind]}, RMS ${f.rms.toFixed(2)} mm over ${f.n} landmarks. Undo takes it back.`, { action: labelGiveOffer(m) });
      }
      // Fine-tune by hand (v5.0c, the 5.0c request list item 3): the Move tool on the moving volume of the
      // landmark pair, the Transform section unfolded, and Merged on screen, because Move and
      // Rotate drags act in Merged (the moving volume drawn on the target). The hand steps are
      // added on top of the fit (xfm.T0 = fit, xfm.p = hand steps) and each one can be undone.
      function lmFineTune() {
        const { t, m } = lmPairNow();
        if (!m) return;
        // v5.0d (stage D, WP5): hand steps change the 4 × 4 transform, which a warp replaces (and a
        // hand step would remove the warp): not for the spline (lmFineTuneBlocked)
        const blocked = lmFineTuneBlocked(m);
        if (blocked) return showToast(`Fine-tune by hand: ${blocked}`);
        if (alignUI.layer !== m) regSetMoving(m);
        setLeftSection("xfm", true);
        pickTool("move");
        if (typeof regUI === "object" && regUI.merged === "flicker") regSetMergedMode("blend");
        requestAnimationFrame(() => regRevealMerged());
        showToast(`Fine-tune ${fileTag(m)} on ${t ? fileTag(t) : "the target"}: drag in the Merged column (Shift + drag rotates; arrows and PageUp / PageDown nudge). Undo takes each step back.`);
      }

      // The reason why Fine-tune by hand cannot be used now, or "" (v5.0d, WP5): the chosen type is the
      // thin-plate spline, or the moving volume is drawn through a warp
      function lmFineTuneBlocked(m) {
        if (lmUI.kind === "tps" || (m && typeof warpOfPlaced === "function" && warpOfPlaced(m))) return WARP_NO_HEADER_TEXT;
        return "";
      }

      // ---------- .tag files (MNI): volume 1 = target, volume 2 = moving (tagtoxfm's order) ----------
      function lmTagName(t, m) {
        // MARVIN 1.5: explicit Register landmark filename so Display tags (`Tags_for_MarvinDisplay.tag`)
        // and Register landmarks (`Landmarks_for_MarvinRegister.tag`) are never confused.
        const base = typeof regPairBaseName === "function"
          ? regPairBaseName(m, t)
          : `${fileBase(m.fileName || m.name)}_to_${fileBase(t.fileName || t.name)}`;
        return `${base}_Landmarks_for_MarvinRegister.tag`;
      }
      function lmTagText() {
        const { t, m } = lmPairNow();
        if (!t || !m) throw new Error("Open two volumes first");
        const rows = lmRows(t, m).filter((r) => r.lm.on);
        if (!rows.length) throw new Error(`No landmark is marked in both ${fileTag(t)} and ${fileTag(m)}`);
        const tag = lmTagFromPairs(
          rows.map((r) => r.p),
          rows.map((r) => r.q),
          rows.map((r) => r.lm.name),
        );
        tag.comment = `MARVIN ${APP_VERSION}: Register landmarks of ${m.name} (moving, volume 2) and ${t.name} (target, volume 1)\n${tag.comment}`;
        return { text: lmWriteTag(tag), name: lmTagName(t, m), n: rows.length };
      }
      async function lmSaveTag() {
        try {
          const { t, m } = lmPairNow();
          const { text, name, n } = lmTagText();
          const defaultDir = typeof safeSaveParentDir === "function" && m ? safeSaveParentDir(m.givenPath || "") : "";
          const res = await safeSaveFile(new Blob([text], { type: "text/plain" }), name, {
            title: "Save Register landmarks (.tag)",
            defaultDir,
          });
          if (!res || res.cancelled) return;
          History.logEvent && History.logEvent({ type: "landmarks-saved", file: res.name || name, landmarks: n });
          if (res.method === "test-stub") {
            showToast(`Saved ${name}: ${n} landmarks (volume 1 = target, volume 2 = moving; tagtoxfm reads it)`);
          }
        } catch (err) {
          showToast(err.message);
        }
      }
      // Reads a two-volume .tag file into the current pair (target = volume 1, moving = volume 2).
      // MARVIN 1.5: supports `{ replace: false, silent: false, skipUndo: false }` for clean session restore.
      function lmLoadTagText(text, fileName = "Landmarks_for_MarvinRegister.tag", opts = {}) {
        const { t, m } = lmPairNow();
        if (!t || !m) throw new Error("Open the two volumes first (the target and the moving volume of Merged)");
        const pairs = lmPairsFromTag(lmParseTag(text));
        if (!opts.skipUndo) lmPushUndo(`read ${fileName}`);
        if (opts.replace) {
          lmUI.list = [];
          lmUI.seq = 0;
          lmUI.active = null;
        }
        pairs.moving.forEach((p, n) => {
          const nm = pairs.labels[n] || `L${lmUI.seq + 1}`;
          // a landmark of the same name without points in this pair takes them, else a new one
          let lm = lmUI.list.find((x) => x.name === nm && !x.pts[t.id] && !x.pts[m.id]);
          if (!lm) lm = lmNew(nm);
          lmSetPoint(lm, m, p);
          lmSetPoint(lm, t, pairs.target[n]);
        });
        lmChanged();
        if (!opts.silent) showToast(`Read ${pairs.moving.length} landmarks from ${fileName} (volume 1 → ${t.name}, volume 2 → ${m.name})`);
        return pairs.moving.length;
      }
      function lmPickTagFile() {
        const inp = document.createElement("input");
        inp.type = "file";
        inp.accept = ".tag,text/plain";
        inp.onchange = async () => {
          const f = inp.files && inp.files[0];
          if (!f) return;
          try {
            lmLoadTagText(await f.text(), f.name);
          } catch (err) {
            showToast(err.message);
          }
        };
        inp.click();
      }
      // v5.0d (WP4): the comment names the type as register does and gives tagtoxfm's flag for it
      // ("3 Rot'ns & 3 Transl'ns & 3 Scales & X shear", tagtoxfm -lsq10), then the app's short name
      function lmXfmText(f) {
        const info = LM_KIND_INFO[f.kind];
        // v5.0d (stage D, WP5): the spline as tagtoxfm -tps writes it (lmWriteTpsXfm, 22_lm_math.js):
        // Points = the target landmarks, Invert_Flag = True; no grid file (Displacement_Volume) is needed
        if (f.kind === "tps")
          return lmWriteTpsXfm(f.tps, [
            `MARVIN ${APP_VERSION}: landmark fit "${info.registerName}" (tagtoxfm ${info.flag}), ${f.n} landmarks`,
            `${f.m.name} (moving) -> ${f.t.name} (target): mincresample -transformation this.xfm -like target moving out`,
          ]);
        return writeXfmText(f.T, `MARVIN ${APP_VERSION}: landmark fit "${info.registerName}" (tagtoxfm ${info.flag}; ${LM_KIND_NAMES[f.kind]}), ${f.n} landmarks, RMS ${f.rms.toFixed(4)} mm\n${f.m.name} (moving) world -> ${f.t.name} (target) world (as tagtoxfm; mincresample -transformation this.xfm -like target moving out)`);
      }
      async function lmSaveXfm() {
        const f = lmComputeFit();
        if (!f.ok) return showToast(f.reason);
        const base = typeof regPairBaseName === "function"
          ? regPairBaseName(f.m, f.t)
          : `${fileBase(f.m.fileName || f.m.name)}_to_${fileBase(f.t.fileName || f.t.name)}`;
        const name = `${base}_${f.kind}.xfm`;
        const defaultDir = typeof safeSaveParentDir === "function" && f.m ? safeSaveParentDir(f.m.givenPath || "") : "";
        const res = await safeSaveFile(new Blob([lmXfmText(f)], { type: "text/plain" }), name, {
          title: "Save landmark transform (.xfm)",
          defaultDir,
        });
        if (res && res.method === "test-stub") {
          showToast(f.kind === "tps" ? `Saved ${name}: the thin-plate spline itself (${f.n} points), no grid file needed` : `Saved ${name}`);
        }
      }

      // ---------- pointer in a column view (tool K) ----------
      // fractional voxel of space sp under slice point (fu, fr) of view axis `axis` at slice s
      function lmVoxelOfPointer(sp, axis, fu, fr, s) {
        const d = sp.dims;
        if (axis === 0) return [s, fu - 0.5, d[2] - 0.5 - fr];
        if (axis === 1) return [fu - 0.5, s, d[2] - 0.5 - fr];
        return [fu - 0.5, d[1] - 0.5 - fr, s];
      }
      function lmScreenOf(v, m, L, w) {
        const q = typeof regNativeWorldToSpaceVoxel === "function" ? regNativeWorldToSpaceVoxel(v.space, L, w) : m4Apply(m4Inv(L.A), w);
        if (!q) return { x: -9999, y: -9999, off: 9999 };
        const [u, r] = spaceVoxelToUV(v.space, v.axis, q[0], q[1], q[2]);
        return { x: m.offsetX + (u + 0.5) * m.scaleX, y: m.offsetY + (r + 0.5) * m.scaleY, off: Math.abs(q[v.axis] - v.space.cursor[v.axis]) };
      }
      function lmHit(v, x, y) {
        const L = v.space.layer;
        const m = v.metrics || computeViewMetrics(v);
        let best = null;
        for (const lm of lmUI.list) {
          const w = lm.pts[L.id];
          if (!w) continue;
          const s = lmScreenOf(v, m, L, w);
          if (s.off > 0.5) continue;
          const d = Math.hypot(s.x - x, s.y - y);
          if (d <= 9 && (!best || d < best.d)) best = { lm, d };
        }
        return best && best.lm;
      }
      // A click on a point of this volume selects it (and drags it); elsewhere it places a point:
      // in the selected landmark when that one has no point in this volume yet, else in a new one.
      // Undo: one step per placed or dragged point (a plain selection adds none).
      // MARVIN 1.5: enforces active-pair membership so landmarks are never silently orphaned on a 3rd
      // volume, and commits the disk checkpoint on pointerup AFTER the final point coordinates settle.
      function lmPointerDown(v, pt, e) {
        const sp = v.space,
          L = sp.layer;
        if (!L) return false;
        const { t, m } = lmPairNow();
        if (t && m && L !== t && L !== m) {
          showToast(`${fileTag(L)} is not part of the active pair (${fileTag(m)} → ${fileTag(t)}). Click its M or T badge (or "+ New pair…") to place landmarks on it.`);
          return false;
        }
        const hit = lmHit(v, pt.x, pt.y);
        if (hit) {
          lmUI.active = hit.id;
          // the step is made at the first move (a plain click that selects adds none)
          lmUI.drag = { lm: hit, L, v, step: null, pushed: false };
          lmChanged();
          return true;
        }
        let lm = lmFind(lmUI.active);
        const fresh = !lm || !!lm.pts[L.id];
        const step = lmPushUndo("placed a point", { deferCommit: true });
        if (fresh) lm = lmNew();
        recDescribe(step, `placed ${lm.name} in ${L.name}`);
        const wFile = typeof regSpaceVoxelToNativeWorld === "function"
          ? regSpaceVoxelToNativeWorld(sp, L, lmVoxelOfPointer(sp, v.axis, pt.fu, pt.fr, sp.cursor[v.axis]))
          : m4Apply(L.A, lmVoxelOfPointer(sp, v.axis, pt.fu, pt.fr, sp.cursor[v.axis]));
        if (!wFile) {
          recCancel(step);
          return false;
        }
        lmSetPoint(lm, L, wFile);
        lmUI.active = lm.id;
        lmUI.drag = { lm, L, v, step, pushed: true };
        regSetCursor(sp, pt.ijk, { fromView: v });
        lmChanged();
        return true;
      }
      function lmPointerMove(v, pt) {
        const d = lmUI.drag;
        if (!d || d.v !== v) return;
        if (!d.pushed) {
          d.step = lmPushUndo(`moved ${d.lm.name} in ${d.L.name}`, { deferCommit: true });
          d.pushed = true;
        }
        const sp = v.space;
        const wFile = typeof regSpaceVoxelToNativeWorld === "function"
          ? regSpaceVoxelToNativeWorld(sp, d.L, lmVoxelOfPointer(sp, v.axis, pt.fu, pt.fr, sp.cursor[v.axis]))
          : m4Apply(d.L.A, lmVoxelOfPointer(sp, v.axis, pt.fu, pt.fr, sp.cursor[v.axis]));
        if (!wFile) return;
        lmSetPoint(d.lm, d.L, wFile);
        lmChanged();
      }
      function lmPointerUp(v, cancelled) {
        if (cancelled) return lmDragCancel();
        const d = lmUI.drag;
        lmUI.drag = null;
        if (d && d.pushed && d.step && typeof recCommitStep === "function") {
          recCommitStep(d.step, "done");
        }
      }
      // a cancelled drag (Escape, a second finger): the point goes back
      function lmDragCancel() {
        const d = lmUI.drag;
        lmUI.drag = null;
        if (d && d.pushed) recCancel(d.step); // the point goes back, the step leaves the record
      }

      // ---------- overlays ----------
      // in a volume column: its points (filled on this slice, faint rings within 3 voxels);
      // in Merged: the target points (magenta) and the moving points where the current transform
      // puts them (green), joined by a line: the error of the alignment shown now
      function lmDrawOverlays(v, ctx, m) {
        if (!lmUI.list.length) return;
        const sp = v.space;
        ctx.save();
        ctx.font = "600 10px Inter, system-ui, sans-serif";
        ctx.textBaseline = "bottom";
        const dot = (s, colour, lm, ring) => {
          const active = lm.id === lmUI.active;
          const near = s.off <= 0.5;
          if (s.off > 3) return;
          ctx.globalAlpha = near ? 1 : 0.45;
          ctx.beginPath();
          ctx.arc(s.x, s.y, near ? (active ? 6 : 5) : 3.5, 0, Math.PI * 2);
          ctx.lineWidth = active ? 2.5 : 1.5;
          ctx.strokeStyle = colour;
          if (near && !ring) {
            ctx.fillStyle = colour.replace("1)", "0.35)");
            ctx.fill();
          }
          ctx.stroke();
          if (near) {
            ctx.fillStyle = colour;
            ctx.shadowColor = "rgba(0,0,0,0.9)";
            ctx.shadowBlur = 2;
            ctx.fillText(lm.name, s.x + 7, s.y - 4);
            ctx.shadowBlur = 0;
          }
        };
        if (sp.kind === "volume") {
          const L = sp.layer;
          for (const lm of lmUI.list) {
            const w = lm.pts[L.id];
            if (!w) continue;
            dot(lmScreenOf(v, m, L, w), lm.on ? "rgba(250, 204, 21, 1)" : "rgba(148, 163, 184, 1)", lm, !lm.on);
          }
        } else if (sp.kind === "merged") {
          const { t, m: mv } = lmPairNow();
          if (t && mv) {
            const Pi = m4Inv(sp.P);
            for (const lm of lmUI.list) {
              const q = lm.pts[t.id],
                p = lm.pts[mv.id];
              const toScr = (w) => {
                const g = m4Apply(Pi, w);
                const [u, r] = spaceVoxelToUV(sp, v.axis, g[0], g[1], g[2]);
                return { x: m.offsetX + (u + 0.5) * m.scaleX, y: m.offsetY + (r + 0.5) * m.scaleY, off: Math.abs(g[v.axis] - sp.cursor[v.axis]) };
              };
              // v5.0d (stage D, WP5): a warped moving volume shows its point p where the warp puts it,
              // at the target-world point x with f(x) = p (warpInverseAt, 23_warp.js), then into the
              // view world by the warp target's transform; on the target point itself while the spline
              // goes through this landmark
              const mw = typeof layerWarp === "function" ? layerWarp(mv) : null;
              let mvWorld = null;
              if (p && mw) {
                const x = warpInverseAt(mw, p);
                mvWorld = x ? m4Apply(warpTarget(mw).T || m4Identity(), x) : null;
              } else if (p) mvWorld = m4Apply(mv.T, p);
              const sq = q ? toScr(m4Apply(t.T, q)) : null,
                spp = mvWorld ? toScr(mvWorld) : null;
              if (sq && spp && Math.min(sq.off, spp.off) <= 3) {
                ctx.globalAlpha = 0.8;
                ctx.strokeStyle = "rgba(255,255,255,0.8)";
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(sq.x, sq.y);
                ctx.lineTo(spp.x, spp.y);
                ctx.stroke();
              }
              if (sq) dot(sq, "rgba(236, 72, 153, 1)", lm, false);
              if (spp) dot(spp, "rgba(34, 197, 94, 1)", lm, true);
            }
          }
        }
        ctx.restore();
      }

      // ---------- the table (left bar, Register) ----------
      function lmFmt(x) {
        return x === null || x === undefined || !Number.isFinite(x) ? "—" : x < 0.005 ? x.toExponential(1) : x.toFixed(2);
      }
      // ---------- v5.0d (stage D, WP4): the "Transform type" menu and the Parameters fold ----------
      // What the menu needs for each of register's six types, for the present pair:
      //   [{ kind, info, problem, remedy, disabled }] in LM_KIND_ORDER (rigid, sim7, scale9, lsq10,
      //   affine, tps); info = LM_KIND_INFO[kind] (22_lm_math.js: label, detail, numbers, flag …),
      //   problem = the plain reason why the present landmarks cannot determine the type (the text of
      //   lmKindProblem, 22_lm_math.js, which makes the checks of lmFit without fitting) or "",
      //   remedy = what to do about it, disabled = the entry is greyed.
      // Rules:
      //   - pairs = landmarks marked in both volumes and switched on, as the fit uses them
      //     (P = the moving volume's points, Q = the target's);
      //   - while fewer pairs exist than the smallest minimum (3, LM_MIN_POINTS), nothing is greyed for
      //     "too few": the type can be chosen before the landmarks are marked;
      //   - (v5.0d, WP5) the thin-plate spline follows the same rules (lmKindProblem knows it: 5 pairs,
      //     target points not all near one plane); until WP5 it was always greyed.
      // Worked out once per change of the pair or the landmarks (lmUI.kindKey).
      function lmKindStates(t, m) {
        // (the key holds the file tags too: the reasons name the files with their numbers by place)
        const key = JSON.stringify([t && t.id, m && m.id, t && fileTag(t), m && fileTag(m), lmUI.list]);
        if (key === lmUI.kindKey && lmUI.kindStates) return lmUI.kindStates;
        // the pairs used by the fit (rows with a point in both volumes, switched on)
        const rows = t && m ? lmRows(t, m).filter((r) => r.lm.on) : [];
        const P = rows.map((r) => r.p);
        const Q = rows.map((r) => r.q);
        // the smallest minimum over the linear types (3): below it, "too few" greys nothing
        const smallest = Math.min(...Object.keys(LM_KINDS).map((k) => lmMinPoints(k)));
        // the file names in the reasons, with their numbers by place (fileTag, 12_layers.js)
        const names = t && m ? { moving: fileTag(m), target: fileTag(t) } : null;
        const states = [];
        for (const kind of LM_KIND_ORDER) {
          const info = LM_KIND_INFO[kind];
          let problem = "",
            remedy = "";
          if (t && m && rows.length >= smallest) {
            const found = lmKindProblem(P, Q, kind, names);
            if (found) {
              problem = found.text;
              remedy = lmKindRemedy(found);
            }
          }
          states.push({ kind, info, problem, remedy, disabled: problem !== "" });
        }
        lmUI.kindKey = key;
        lmUI.kindStates = states;
        return states;
      }
      // What the person can do about one problem of lmKindProblem ({ code, need, have }), in a few words
      function lmKindRemedy(problem) {
        const code = problem.code;
        if (code === "too_few") {
          const more = problem.need - problem.have;
          return `mark ${more} more pair${more === 1 ? "" : "s"} in both volumes`;
        }
        if (code === "line" || code === "target_line") return "mark landmarks off that line";
        if (code === "plane") return "mark landmarks in other slices too";
        if (code === "same_place" || code === "target_same_place" || code === "duplicate") return "move the landmarks apart";
        return "";
      }
      // The menu, the second line of the chosen type (with lmKindNote's note) and the greyed types
      // with their reasons, as HTML for renderLandmarkPanel.
      //   select[data-lm="kind"]   one <option> per type: text = info.label, title = info.detail
      //                            (+ the reason when greyed), disabled when greyed; the chosen type
      //                            stays selected even when the landmarks now grey it
      //   [data-lm-kind-detail]    info.detail of the chosen type, then [data-lm-kind-note]
      //   [data-lm-kind-grey]      one line per reason: "9, 10, 12: <reason>: <remedy>"
      function lmKindMenuHtml(states, pairCount) {
        const options = states
          .map((st) => {
            const title = st.problem ? `${st.info.detail} · not possible now: ${st.problem}` : st.info.detail;
            const chosen = st.kind === lmUI.kind ? " selected" : "";
            const grey = st.disabled ? " disabled" : "";
            return `<option value="${st.kind}" title="${escapeHtml(title)}"${grey}${chosen}>${escapeHtml(st.info.label)}</option>`;
          })
          .join("");
        const select = `<label class="dp-lm-kind">Transform type <select data-lm="kind" class="dp-reg-select" aria-label="Transform type">${options}</select></label>`;
        // the second line of the chosen type, and the note for 6 or 7 with exactly 3 pairs
        const chosen = states.find((st) => st.kind === lmUI.kind);
        const note = lmKindNote(lmUI.kind, pairCount);
        const noteHtml = note ? ` · <span class="text-amber-300" data-lm-kind-note>${pairCount} pairs are enough here; ${escapeHtml(note)}</span>` : "";
        const detail = chosen ? `<div class="dp-lm-kind-line text-slate-400" data-lm-kind-detail>${escapeHtml(chosen.info.detail)}${noteHtml}</div>` : "";
        // the greyed types, grouped by their reason (the same reason is written once)
        const groups = [];
        for (const st of states) {
          if (!st.disabled) continue;
          const name = st.info.numbers === null ? "Thin-plate spline" : String(st.info.numbers);
          const group = groups.find((g) => g.problem === st.problem);
          if (group) group.names.push(name);
          else groups.push({ problem: st.problem, remedy: st.remedy, names: [name] });
        }
        const lines = groups.map((g) => `<div>${escapeHtml(g.names.join(", "))}: ${escapeHtml(g.problem)}${g.remedy ? ` (${escapeHtml(g.remedy)})` : ""}.</div>`).join("");
        const grey = lines ? `<div class="dp-lm-kind-line text-slate-500" data-lm-kind-grey>${lines}</div>` : "";
        return select + detail + grey;
      }
      // A number for the Parameters fold: fixed decimals, and never "-0.000"
      function lmParamText(x, decimals) {
        const text = Number(x).toFixed(decimals);
        return Number(text) === 0 ? (0).toFixed(decimals) : text;
      }
      // The Parameters fold under the table (plan WP4 step 6): what the fit found.
      //   rigid, sim7, scale9, lsq10: the numbers of the fit itself (f.params, lmFitParams of
      //     22_lm_math.js), never a decomposition of the matrix: rotations in degrees with
      //     R = Rz·Ry·Rx (x first), translations in mm, the scale(s), the X shear in degrees, so that
      //     T(x) = Rx(shear)·diag(sx, sy, sz)·Rz·Ry·Rx·x + [tx, ty, tz]
      //   affine: m4Describe's summary (11_xfm_math.js; 12 free numbers have no such list)
      // Then the 4 × 4 matrix (moving world → target world, mm) and the direction in words.
      // Each value is <span data-lm-param="<name>">; the fold keeps its open state (lmUI.paramsOpen).
      function lmParamsHtml(f) {
        const p = f.params;
        const v = (name, decimals) => `<span class="font-mono-tech text-slate-200" data-lm-param="${name}">${lmParamText(p[name], decimals)}</span>`;
        let body = "";
        if (p) {
          body += `<div>Rotations (R = Rz·Ry·Rx): x ${v("rx", 3)}°, y ${v("ry", 3)}°, z ${v("rz", 3)}°</div>`;
          body += `<div>Translations: x ${v("tx", 3)}, y ${v("ty", 3)}, z ${v("tz", 3)} mm <span class="text-slate-500">(the shift column of the matrix; register counts from the landmarks' centre, so its numbers differ)</span></div>`;
          if (p.scale !== undefined) body += `<div>Scale: ${v("scale", 5)}</div>`;
          if (p.sx !== undefined) body += `<div>Scales: x ${v("sx", 5)}, y ${v("sy", 5)}, z ${v("sz", 5)}</div>`;
          if (p.shearX !== undefined) body += `<div>X shear: ${v("shearX", 3)}° <span class="text-slate-500">(a turn about x after the scales, as in register)</span></div>`;
        } else body += `<div data-lm-describe>${escapeHtml(m4Describe(f.T).text)}</div>`;
        // the 4 × 4 matrix, one row per line, 4 decimals in columns of 10 characters (fits the left bar;
        // Save .xfm writes all the digits)
        const matrix = f.T.map((row) => row.map((x) => lmParamText(x, 4).padStart(10)).join(" ")).join("\n");
        body += `<pre class="dp-lm-matrix font-mono-tech" data-lm-matrix>${escapeHtml(matrix)}</pre>`;
        body += `<div data-lm-direction>${escapeHtml(fileTag(f.m))} → ${escapeHtml(fileTag(f.t))} <span class="text-slate-500">(moving world → target world, mm)</span></div>`;
        return `<details class="dp-lm-params" data-lm-params${lmUI.paramsOpen ? " open" : ""}><summary>Parameters</summary>${body}</details>`;
      }
      function renderLandmarkPanel() {
        const body = document.getElementById("lmPanelBody");
        const info = document.getElementById("secInfo_lm");
        if (!body) return;
        const { t, m } = lmPairNow();
        const f = lmComputeFit();
        if (info) {
          const txt = lmUI.list.length ? `${lmUI.list.length}${f.ok ? ` · RMS ${f.rms.toFixed(2)} mm` : ""}` : "";
          if (info.textContent !== txt) info.textContent = txt;
        }
        const tool = lmToolOn();
        // v5.0d (WP4): the "Transform type" menu (lmKindMenuHtml) instead of 5.0c's "Fit" menu of four
        const pairCount = t && m ? lmRows(t, m).filter((r) => r.lm.on).length : 0;
        const kindMenu = lmKindMenuHtml(lmKindStates(t, m), pairCount);
        let html = `<div class="dp-lm-top">
            <button type="button" class="dp-btn${tool ? " dp-on" : ""}" data-lm="tool" title="Landmark tool (K): click a point in one column, then the same point in the other columns">${tool ? "Placing landmarks (K)" : "Place landmarks (K)"}</button>
            ${kindMenu}</div>`;
        if (!t || !m) {
          html += `<div class="text-fs10 text-slate-400">Open two volumes. The fit moves the moving volume of Merged onto the target.</div>`;
        } else {
          html += `<div class="text-fs10 text-slate-400">Target <b class="text-amber-300">#${layerSlot(t)} ${escapeHtml(t.name)}</b> · moving <b class="text-emerald-300">#${layerSlot(m)} ${escapeHtml(m.name)}</b> <span class="text-slate-500">(change in Merged or by the column titles)</span></div>`;
          const rows = lmUI.list;
          if (!rows.length) html += `<div class="text-fs10 text-slate-400">${tool ? "Click a point in one column, then the same point in the other column." : "Press K (or Place landmarks), then click a point in one column and the same point in the other."} Or read a .tag file.</div>`;
          else {
            const err = f.ok ? f.err : new Map(),
              loo = f.ok ? f.looErr : new Map();
            // (v5.0d, WP5: for the spline the Error column's tip says why it is zero)
            const errTip = f.ok && f.kind === "tps" ? "Distance after the fit, mm: for the thin-plate spline zero by construction (it passes through every landmark switched on; LOO tells how well it predicts one)" : "Distance after the fit, mm";
            html += `<table class="dp-lm-table" aria-label="Landmarks"><thead><tr><th title="Used in the fit">On</th><th>Name</th><th title="Marked in the target">T</th><th title="Marked in the moving volume">M</th><th title="${escapeHtml(errTip)}">Error</th><th title="Leave one out: the error at this landmark of the fit made without it, mm">LOO</th><th></th></tr></thead><tbody>`;
            for (const lm of rows) {
              const hasT = !!lm.pts[t.id],
                hasM = !!lm.pts[m.id];
              const worst = f.ok && f.worst === lm.id && f.n > 1;
              html += `<tr data-lm-row="${lm.id}" class="${lm.id === lmUI.active ? "dp-lm-active" : ""}${worst ? " dp-lm-worst" : ""}${lm.on ? "" : " dp-lm-off"}">
                <td><input type="checkbox" data-lm="on" ${lm.on ? "checked" : ""} aria-label="Use ${escapeHtml(lm.name)} in the fit"/></td>
                <td><input type="text" data-lm="name" value="${escapeHtml(lm.name)}" class="dp-lm-name" aria-label="Name"/></td>
                <td class="${hasT ? "dp-lm-yes" : "dp-lm-no"}">${hasT ? "●" : "—"}</td><td class="${hasM ? "dp-lm-yes" : "dp-lm-no"}">${hasM ? "●" : "—"}</td>
                <td class="dp-lm-num" data-lm-err="${lm.id}">${hasT && hasM ? lmFmt(err.get(lm.id)) : ""}${worst ? " ▲" : ""}</td>
                <td class="dp-lm-num" data-lm-loo="${lm.id}">${hasT && hasM && lm.on ? lmFmt(loo.get(lm.id)) : ""}</td>
                <td><button type="button" class="dp-view-btn" data-lm="del" title="Remove ${escapeHtml(lm.name)} (Undo brings it back)" aria-label="Remove ${escapeHtml(lm.name)}">✕</button></td></tr>`;
            }
            html += `</tbody></table>`;
            if (f.ok && f.kind === "tps") {
              // v5.0d (stage D, WP5): the spline has no worst landmark and no 4 × 4 matrix or Parameters
              const applied = lmFitApplied(f);
              const w = layerWarp(m);
              const stale = w && w.follow && w.targetId === t.id && w.stale ? `<div class="text-fs10 text-amber-300" data-lm-warp-stale>The warp of ${escapeHtml(fileTag(m))} keeps its last spline: ${escapeHtml(w.stale)}</div>` : "";
              html += `<div class="dp-lm-sum" data-lm-sum>Thin-plate spline through ${f.n} pairs: error zero by construction (largest ${lmFmt(Math.max(...f.rows.filter((r) => r.lm.on).map((r) => f.err.get(r.lm.id))))} mm) · leave-one-out RMS <b>${lmFmt(f.looRms)} mm</b></div>
                <div class="text-fs10 ${applied ? "text-emerald-300" : "text-slate-400"}" data-lm-applied="${applied}">${applied ? "Applied: the moving volume is drawn through this spline and follows the landmarks." : "Not applied yet."} A smooth warp, not a 4 × 4 matrix: Save .xfm writes the spline (no grid file needed).</div>${stale}`;
            } else if (f.ok) {
              const applied = lmFitApplied(f);
              html += `<div class="dp-lm-sum" data-lm-sum>RMS <b>${lmFmt(f.rms)} mm</b> over ${f.n} · worst ${escapeHtml((lmFind(f.worst) || {}).name || "—")} ${lmFmt(f.err.get(f.worst))} mm · leave-one-out RMS <b>${lmFmt(f.looRms)} mm</b></div>
                <div class="text-fs10 ${applied ? "text-emerald-300" : "text-slate-400"}" data-lm-applied="${applied}">${applied ? "Applied: the moving volume uses this fit." : "Not applied yet."} ${escapeHtml(m4Describe(f.T).text)}</div>`;
              // v5.0d (WP4): the fitted numbers, the matrix and the direction (lmParamsHtml)
              html += lmParamsHtml(f);
            } else html += `<div class="text-fs10 text-amber-300" data-lm-reason>${escapeHtml(f.reason)}</div>`;
          }
          // v5.0d (stage D, WP5): the reason why Fine-tune by hand is disabled, or ""
          const fineBlocked = lmFineTuneBlocked(m);
          html += `<div class="dp-lm-btns">
            <button type="button" class="dp-btn dp-btn-primary" data-lm="apply" ${f.ok ? "" : "disabled"} title="Move the moving volume by this fit (Undo takes it back)">Apply</button>
            ${
              fineBlocked
                ? `<button type="button" class="dp-btn" data-lm="fine" disabled title="${escapeHtml(`Not for a thin-plate spline: ${fineBlocked}`)}">Fine-tune by hand</button>`
                : `<button type="button" class="dp-btn" data-lm="fine" title="The Move tool on the moving volume: drag in the Merged column to adjust it by hand after the fit">Fine-tune by hand</button>`
            }
            <button type="button" class="dp-btn" data-lm="loadtag" title="Read a two-volume MNI .tag file (volume 1 = target, volume 2 = moving)">Read .tag…</button>
            <button type="button" class="dp-btn" data-lm="savetag" ${pairCount ? "" : "disabled"} title="Save the active paired landmarks as Landmarks_for_MarvinRegister.tag (volume 1 = target, volume 2 = moving; tagtoxfm reads it)">Save .tag</button>
            <button type="button" class="dp-btn" data-lm="savexfm" ${f.ok ? "" : "disabled"} title="Save this fit as an MNI .xfm (moving world → target world)">Save .xfm</button>
            <button type="button" class="dp-btn" data-lm="undo" ${recUI.pos ? "" : "disabled"} title="Take back the last step of the Steps list: landmark, Apply or transform (Ctrl/Cmd+Z)">Undo</button>
            <button type="button" class="dp-btn" data-lm="redo" ${recUI.pos < recUI.steps.length ? "" : "disabled"} title="Do the next undone step again (Ctrl/Cmd+Shift+Z or Ctrl+Y)">Redo</button>
            <button type="button" class="dp-btn" data-lm="clear" ${lmUI.list.length ? "" : "disabled"} title="Remove all landmarks (Undo brings them back)">Clear</button></div>`;
        }
        if (body.dataset.html === html) return;
        // keep the focus in a name field while typing
        const focused = document.activeElement && body.contains(document.activeElement) && document.activeElement.dataset.lm === "name" ? document.activeElement.closest("[data-lm-row]").dataset.lmRow : null;
        body.dataset.html = html;
        body.innerHTML = html;
        if (focused) {
          const el = body.querySelector(`[data-lm-row="${focused}"] [data-lm=name]`);
          if (el) {
            el.focus();
            el.setSelectionRange(el.value.length, el.value.length);
          }
        }
      }
      function bindLandmarkPanel() {
        const body = document.getElementById("lmPanelBody");
        if (!body || body.dataset.bound) return;
        body.dataset.bound = "1";
        const rowOf = (el) => {
          const r = el.closest("[data-lm-row]");
          return r ? lmFind(Number(r.dataset.lmRow)) : null;
        };
        body.addEventListener("click", (e) => {
          const b = e.target.closest("[data-lm]");
          const a = b && b.dataset.lm;
          if (a === "tool") return pickTool(lmToolOn() ? "cross" : "landmark");
          if (a === "apply") return lmApply();
          if (a === "fine") return lmFineTune();
          if (a === "loadtag") return lmPickTagFile();
          if (a === "savetag") return lmSaveTag();
          if (a === "savexfm") return lmSaveXfm();
          if (a === "undo") return lmUndo();
          if (a === "redo") return recRedo();
          if (a === "clear") {
            lmPushUndo(`cleared ${lmUI.list.length} landmarks`);
            lmUI.list = [];
            lmUI.active = null;
            lmChanged();
            return showToast("All landmarks removed (Undo brings them back)");
          }
          if (a === "del") {
            const lm = rowOf(b);
            if (!lm) return;
            lmUI.active = lm.id;
            return lmDeleteActive();
          }
          if (a === "on" || a === "name") return;
          // a click on a row selects that landmark and brings each column's crosshair to it
          const lm = rowOf(e.target);
          if (lm) {
            lmUI.active = lm.id;
            lmGoTo(lm);
            lmChanged();
          }
        });
        // v5.0d (WP4): the open state of the Parameters fold is kept when the panel is drawn again.
        // A "toggle" event does not bubble, so it is caught on its way down (capture = true).
        body.addEventListener(
          "toggle",
          (e) => {
            if (e.target && e.target.matches && e.target.matches("details[data-lm-params]")) lmUI.paramsOpen = e.target.open;
          },
          true,
        );
        body.addEventListener("change", (e) => {
          const el = e.target;
          if (el.dataset.lm === "kind") {
            // v5.0d (WP4) + MARVIN 1.5: switching the fit preview dropdown persists `transform_type`
            // on the active Registration card (and refreshes `registration.json` when backed on disk)
            // without cluttering the user's `Ctrl+Z` Undo stack with preview-only dropdown flips.
            if (Object.prototype.hasOwnProperty.call(LM_KINDS, el.value) || el.value === "tps") {
              lmUI.kind = el.value;
            } else el.value = lmUI.kind;
            lmChanged();
            if (typeof regObjActive === "function") {
              const curReg = regObjActive();
              if (curReg) {
                if (curReg.landmarks) curReg.landmarks.kind = lmUI.kind;
                if (curReg.diskState === "ok" && typeof regObjCheckpoint === "function" && !(typeof recUI === "object" && recUI.suppressDisk)) {
                  regObjCheckpoint(curReg, `transform type: ${LM_KIND_NAMES[lmUI.kind] || lmUI.kind}`, { area: "lm", what: `transform type: ${LM_KIND_NAMES[lmUI.kind] || lmUI.kind}` });
                }
              }
            }
            return;
          }
          const lm = rowOf(el);
          if (!lm) return;
          if (el.dataset.lm === "on") lmPushUndo(`${el.checked ? "used" : "left out"} ${lm.name} in the fit`);
          if (el.dataset.lm === "name") lmPushUndo(`renamed ${lm.name} to ${el.value.trim() || lm.name}`);
          if (el.dataset.lm === "on") lm.on = el.checked;
          if (el.dataset.lm === "name") lm.name = el.value.trim() || lm.name;
          lmChanged();
        });
      }
      // every column's crosshair to the landmark's point in that volume
      function lmGoTo(lm) {
        if (typeof regActive !== "function" || !regActive()) return;
        for (const L of regVolumes()) {
          const w = lm.pts[L.id];
          if (!w) continue;
          const sp = regSpaceOf(L);
          const q = typeof regNativeWorldToSpaceVoxel === "function" ? regNativeWorldToSpaceVoxel(sp, L, w) : m4Apply(m4Inv(L.A), w);
          if (!q) continue;
          sp.cursor = regClampCursor(sp, q);
          regMarkSpace(sp, true);
        }
        regRefreshReadouts();
        scheduleRender();
      }
