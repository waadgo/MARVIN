      /*************************************************************************
       * 17. TRANSFORM PANEL: align a layer by hand, load / save / copy / apply transforms
       *************************************************************************/
      // A layer's transform is T = D(p, c) · T0 (see 15):
      //   T0  the base matrix (identity, a loaded file, or "baked" adjustments)
      //   D   the adjustment of the sliders: translation (mm), rotation (degrees, about the
      //       centre c), scale; drags and arrow keys change the same numbers.
      // Matrices shown, saved and loaded are RELATIVE to a reference layer R:
      //   M = inv(T_R) · T_L  maps world points of layer L to world points of R.
      // Every change can be undone (Ctrl/Cmd+Z while the panel is open) and is written to
      // the project log (history.jsonl) with the full matrix.
      const alignUI = {
        open: false,
        layer: null,
        ref: null,
        mode: "off", // "off" | "move" | "rotate": pointer drags and arrow keys move the layer
        step: 0.5, // mm (and degrees) for arrow keys; Shift = ×10
        drag: null,
        flicker: 0,
      };

      function alignOtherVolumes(L) {
        return layers.filter((x) => x !== L && x.kind === "volume");
      }
      function alignDefaultRef(L) {
        if (L !== anchorLayer && anchorLayer) return anchorLayer;
        const others = alignOtherVolumes(L);
        return others.find((x) => m4IsIdentity(x.T, 1e-9)) || others[0] || null;
      }
      function alignRefT() {
        return alignUI.ref ? alignUI.ref.T : m4Identity();
      }
      // Matrix of L relative to the reference layer
      function alignRelative(L = alignUI.layer) {
        return m4Mul(m4Inv(alignRefT()), L.T);
      }
      // Grid as stored in the file (FSL .mat and .lta volume info refer to the file's voxels)
      function geomOf(L) {
        return { ...fileGridOf(L), filename: L.fileName || L.name };
      }
      // Saves the state before a change as a step of the step record (27_record.js, v5.0c);
      // repeated changes of the same kind within 0.8 s (slider drags, held keys) are one step,
      // as long as nothing else was done in between. `what` is the kind (the same kind merges;
      // kinds with a time in them never merge), `label` the text of the step in the list.
      // Returns the step (a drag keeps it, to drop it when the drag is cancelled).
      function alignPushUndo(L, what, label = alignStepLabel(what, L), opts = {}) {
        const x = L.xfm,
          now = performance.now();
        if (x.lastWhat === what && now - (x.lastAt || 0) < 800 && recLastIs("xfm", L)) {
          x.lastAt = now;
          const existing = recUI.steps[recUI.pos - 1];
          if (opts.deferCommit && typeof recTouchPending === "function") recTouchPending(existing, 350);
          return existing;
        }
        x.lastWhat = what;
        x.lastAt = now;
        const step = recPush("xfm", label, L, opts);
        // v5.0d (stage D, WP5): a change of the transform replaces a thin-plate spline warp of L (the
        // step above saved it, so Undo brings it back; warpDropForTransform, 23_warp.js)
        if (typeof warpDropForTransform === "function") warpDropForTransform(L, what);
        return step;
      }
      // the text of a transform step in the Steps list: "slider: shift x", "keyboard move", …
      const ALIGN_PARAM_NAMES = { tx: "shift x", ty: "shift y", tz: "shift z", rx: "rotate about x", ry: "rotate about y", rz: "rotate about z", sx: "scale x", sy: "scale y", sz: "scale z" };
      function alignStepLabel(what, L) {
        const kind = what.replace(/ \d+(\.\d+)?$/, ""); // "reset 12345.6" -> "reset"
        if (kind.startsWith("set ")) return `slider: ${ALIGN_PARAM_NAMES[kind.slice(4)] || kind.slice(4)}`;
        const names = { nudge: "keyboard move", spin: "keyboard rotate", matrix: "new matrix", reset: "reset to the file position", bake: "bake", centre: "rotation centre", copy: "copied transform", drag: "drag" };
        return names[kind] || kind;
      }
      function alignChanged(L, what, { log = true, skipChain = false } = {}) {
        const prevT = L && L.T ? m4Copy(L.T) : null;
        updateLayerMatrices();
        if (!skipChain && L && prevT && typeof regObjPropagateChain === "function") {
          regObjPropagateChain(L, prevT);
        }
        markViewsDirty();
        renderLayersPanelSoon();
        alignPanelRefresh();
        if (log) alignScheduleLog(L, what);
      }
      // One log entry per burst of changes, with the resulting matrix
      function alignScheduleLog(L, what) {
        // one timer per layer: a change of another layer never swallows this one's entry
        clearTimeout(L.xfm.logTimer);
        L.xfm.logTimer = setTimeout(() => {
          L.xfm.logTimer = 0;
          const R = alignUI.ref && alignUI.layer === L ? alignUI.ref : alignDefaultRef(L);
          const M = R ? m4Mul(m4Inv(R.T), L.T) : L.T;
          const entry = { at: new Date().toISOString(), what, matrix: M.map((r) => r.map((v) => +v.toPrecision(12))), ref: R ? R.name : "world" };
          L.xfm.log.push(entry);
          History.logEvent({ type: "transform", layer: L.name, file: L.fileName, what, reference: entry.ref, matrix: entry.matrix, summary: m4Describe(M).text });
          alignWriteToProjectSoon(L, R);
        }, 1200);
      }
      // With a project folder (Chrome / Edge), the current transform is also kept as a file
      function alignWriteToProjectSoon(L, R) {
        if (!History.folderInfo().active) return;
        clearTimeout(L.xfm.folderTimer);
        L.xfm.folderTimer = setTimeout(() => {
          L.xfm.folderTimer = 0;
          // MARVIN 1.4 / 1.5: use alignTransformText so thin-plate spline warps write the real spline .xfm.
          const pairBase = typeof regPairBaseName === "function" ? regPairBaseName(L, R) : `${fileBase(L.fileName || L.name)}_to_${fileBase(R ? R.fileName || R.name : "world")}`;
          const name = `transforms/${pairBase}.xfm`;
          let text;
          try {
            text = alignTransformText(L, R, "xfm");
          } catch (err) {
            const M = R ? m4Mul(m4Inv(R.T), L.T) : L.T;
            text = writeXfmText(M, `${L.fileName} -> ${R ? R.fileName : "world"}`);
          }
          History.writeProjectFile(name, new Blob([text], { type: "text/plain" })).catch(() => {});
        }, 1500);
      }

      // ---------- the operations ----------
      function alignSetParam(L, key, value) {
        if (!Number.isFinite(value)) return;
        const step = alignPushUndo(L, `set ${key}`, alignStepLabel(`set ${key}`, L), { deferCommit: true });
        if (/^s[xyz]$/.test(key) && Math.abs(value) < 1e-3) value = value < 0 ? -1e-3 : 1e-3;
        L.xfm.p[key] = value;
        if (/^s[xyz]$/.test(key) && alignUI.uniform) for (const k of ["sx", "sy", "sz"]) L.xfm.p[k] = Math.sign(L.xfm.p[k] || 1) * Math.abs(value);
        alignChanged(L, "slider");
        if (typeof recTouchPending === "function") recTouchPending(step, 350);
      }
      // World translation (reference mm): D(x) + d  ⇔  t += d
      function alignTranslateParams(p, d) {
        return { ...p, tx: p.tx + d[0], ty: p.ty + d[1], tz: p.tz + d[2] };
      }
      // Rotation by deg about the world axis n through point q, applied after D:
      //   R' = Rq · R,  t' = Rq·(c + t − q) + q − c ; Euler angles from R' (R = Rz·Ry·Rx)
      function alignRotateParams(p, c, n, deg, q) {
        const Rq = m4AxisRotation(n, deg);
        const R = m4Rotation(p.rx, p.ry, p.rz);
        const R2 = m4Mul(Rq, R);
        const ry = Math.asin(Math.max(-1, Math.min(1, -R2[2][0])));
        let rx, rz;
        if (Math.abs(Math.cos(ry)) > 1e-6) {
          rx = Math.atan2(R2[2][1], R2[2][2]);
          rz = Math.atan2(R2[1][0], R2[0][0]);
        } else {
          rx = 0;
          rz = Math.atan2(-R2[0][1], R2[1][1]);
        }
        const v = [c[0] + p.tx - q[0], c[1] + p.ty - q[1], c[2] + p.tz - q[2]];
        const w = m4Apply(Rq, v);
        const deg_ = (a) => (a * 180) / Math.PI;
        return { ...p, rx: deg_(rx), ry: deg_(ry), rz: deg_(rz), tx: w[0] + q[0] - c[0], ty: w[1] + q[1] - c[1], tz: w[2] + q[2] - c[2] };
      }
      // Screen directions of a slice view in reference-world mm
      // (P = voxel → world of the view's grid: the Display grid, or a Register column's grid)
      function alignViewFrame(axis, P = anchorToWorld()) {
        const [, eu, er] = slicePlane(axis, 0, 1);
        const lin = (e) => [0, 1, 2].map((r) => P[r][0] * e[0] + P[r][1] * e[1] + P[r][2] * e[2]);
        const u = lin(eu),
          r = lin(er);
        const n = [u[1] * r[2] - u[2] * r[1], u[2] * r[0] - u[0] * r[2], u[0] * r[1] - u[1] * r[0]];
        const nn = Math.hypot(...n) || 1;
        const ax = [0, 0, 0];
        ax[axis] = 1;
        const through = lin(ax);
        const tn = Math.hypot(...through) || 1;
        return { u, r, n: n.map((v) => v / nn), through: through.map((v) => v / tn), P };
      }
      // the grid and crosshair the keyboard moves act in: the Display views, or Merged in the
      // Register columns (v5.0 stage B; MARVIN 1.5 fix: check regVolumes().length > 1 so 1 volume + 1 label
      // doesn't target a non-existent Merged column).
      function alignKeySpace() {
        return typeof regActive === "function" && regActive() && regVolumes().length > 1 ? regMergedSpace() : mainSpace;
      }
      function alignCrosshairWorld() {
        const sp = alignKeySpace();
        return m4Apply(sp.P, sp.cursor);
      }
      function alignNudge(L, axis, du, dr, dn = 0) {
        const f = alignViewFrame(axis, alignKeySpace().P);
        const lu = Math.hypot(...f.u) || 1,
          lr = Math.hypot(...f.r) || 1;
        // du, dr, dn in mm along screen-right, screen-down and the view normal
        const d = [0, 1, 2].map((a) => (f.u[a] / lu) * du + (f.r[a] / lr) * dr + f.through[a] * dn);
        const step = alignPushUndo(L, "nudge", alignStepLabel("nudge", L), { deferCommit: true });
        L.xfm.p = alignTranslateParams(L.xfm.p, d);
        alignChanged(L, "keyboard move");
        if (typeof recTouchPending === "function") recTouchPending(step, 350);
      }
      function alignSpin(L, axis, deg) {
        const f = alignViewFrame(axis, alignKeySpace().P);
        const step = alignPushUndo(L, "spin", alignStepLabel("spin", L), { deferCommit: true });
        L.xfm.p = alignRotateParams(L.xfm.p, L.xfm.c, f.n, deg, alignCrosshairWorld());
        alignChanged(L, "keyboard rotate");
        if (typeof recTouchPending === "function") recTouchPending(step, 350);
      }
      function alignSetMatrix(L, M, source, what) {
        alignPushUndo(L, `matrix ${performance.now()}`, what || source);
        const R = alignUI.layer === L && alignUI.ref ? alignUI.ref : alignDefaultRef(L);
        L.xfm.T0 = R ? m4Mul(R.T, M) : m4Copy(M);
        L.xfm.p = xfmParamsIdentity();
        L.xfm.source = source;
        alignChanged(L, what);
      }
      function alignReset(L) {
        alignPushUndo(L, `reset ${performance.now()}`);
        L.xfm.T0 = m4Identity();
        L.xfm.p = xfmParamsIdentity();
        L.xfm.c = m4Apply(L.A, L.dims.map((n) => (n - 1) / 2));
        L.xfm.source = "";
        alignChanged(L, "reset to the file position");
      }
      // Bake: the current matrix becomes the base, sliders return to zero
      function alignBake(L, quiet = false) {
        if (!quiet) alignPushUndo(L, `bake ${performance.now()}`);
        L.xfm.T0 = layerTransform(L);
        L.xfm.p = xfmParamsIdentity();
        if (!quiet) alignChanged(L, "bake", { log: false });
      }
      function alignSetCentre(L, where) {
        alignPushUndo(L, `centre ${performance.now()}`);
        alignBake(L, true);
        L.xfm.c = where === "crosshair" ? alignCrosshairWorld() : m4Apply(L.T, m4Apply(L.A, L.dims.map((n) => (n - 1) / 2)));
        alignUI.centre = where;
        alignChanged(L, "centre", { log: false });
      }
      function alignInvert(L) {
        const M = alignRelative(L);
        let Mi;
        try {
          Mi = m4Inv(M);
        } catch (err) {
          return showToast("This matrix cannot be inverted");
        }
        alignSetMatrix(L, Mi, `inverse of ${L.xfm.source || "the previous transform"}`, "invert");
      }
      function alignCopyTo(L, targets) {
        for (const D of targets) {
          alignPushUndo(D, `copy ${performance.now()}`, `copied from ${L.name}`);
          D.xfm.T0 = m4Copy(L.T);
          D.xfm.p = xfmParamsIdentity();
          D.xfm.source = `copied from ${L.name}`;
          alignChanged(D, `copied from ${L.name}`);
        }
        // (v5.0d, WP1c: the files with their numbers; the stored source text above stays plain and gets
        // its numbers when it is shown, fileTagText)
        showToast(`Transform of ${fileTag(L)} copied to ${targets.map((t) => fileTag(t)).join(", ")}`);
      }
      // Undo / Redo of the Transform panel (and Ctrl+Z while it is open): since v5.0c the steps of
      // every file, of the landmarks and of the tag points are one record (27_record.js), so this takes
      // back the last step of the record, whichever file it moved (the toast names it). L is kept for
      // the callers; it is not needed any more.
      function alignUndo(L, redo = false) {
        return redo ? recRedo() : recUndo();
      }

      // ---------- transform files ----------
      function sameGeom(a, b, tol = 1e-3) {
        return a && b && a.dims.every((n, k) => n === b.dims[k]) && m4Close(a.A, b.A, tol);
      }
      async function loadTransformFile(file, L = alignUI.layer || selectedLayer, R = null) {
        if (!L) return showToast("Select the layer to move first");
        R = R || (alignUI.layer === L && alignUI.ref) || alignDefaultRef(L);
        try {
          const u8 = new Uint8Array(await file.arrayBuffer());
          // v5.0d (stage D, WP5): an MNI .xfm holding a thin-plate spline (tagtoxfm -tps, or the page's
          // own Save .xfm) becomes a warp of L relative to R (warpLoadXfmText, 23_warp.js); parseXfmText
          // below refuses non-linear files, so it is read here first
          if (/\.xfm$/i.test(file.name)) {
            const text = new TextDecoder().decode(u8);
            if (warpIsTpsXfmText(text)) {
              const tps = warpLoadXfmText(text, file.name, L, R);
              showToast(`Thin-plate spline ${file.name} (${tps.n} points) applied to ${fileTag(L)}, relative to ${fileTag(R)}: it is drawn through the warp (Files: WARPED)`);
              return;
            }
          }
          const r = parseTransformFile(file.name, u8, geomOf(L), R ? geomOf(R) : null);
          let M = r.M,
            note = "";
          if (r.src && r.dst) {
            const gl = geomOf(L),
              gr = R ? geomOf(R) : null;
            const srcIsL = sameGeom(r.src, gl, 1e-2),
              srcIsR = sameGeom(r.src, gr, 1e-2),
              dstIsL = sameGeom(r.dst, gl, 1e-2);
            if (srcIsR && dstIsL && !srcIsL) {
              M = m4Inv(M);
              note = " (the .lta went from the reference to this layer: inverted)";
            } else if (!srcIsL) note = " (the volume info in the .lta does not match this layer: used as moving → reference)";
          }
          if (!m4Valid(M)) throw new Error("not an affine matrix");
          alignSetMatrix(L, M, `${file.name} (${r.format})`, `loaded ${file.name}`);
          // (v5.0d, WP1b plan rule 4: when L has label files whose transform now differs from L's, the
          // message offers to give them L's transform: labelGiveOffer in 24_register.js)
          showToast(`Transform ${file.name} (${r.format}) applied to ${fileTag(L)}${R ? `, relative to ${fileTag(R)}` : ""}${note}`, { action: labelGiveOffer(L) });
        } catch (err) {
          showToast(`Transform ${file.name}: ${err.message}`);
        }
      }
      const XFM_FORMATS = {
        xfm: { ext: ".xfm", label: "MINC .xfm" },
        lta: { ext: ".lta", label: "FreeSurfer .lta" },
        itk: { ext: ".txt", label: "ITK / ANTs .txt" },
        fsl: { ext: ".mat", label: "FSL .mat" },
      };
      function alignTransformText(L, R, kind) {
        const M = R ? m4Mul(m4Inv(R.T), L.T) : L.T;
        const comment = `${L.fileName} -> ${R ? R.fileName : "world"} (${new Date().toISOString()})`;
        // v5.0d (stage D, WP5): while L is drawn through its own thin-plate spline, the file holds the
        // spline (an MNI .xfm relative to the warp's target; lmWriteTpsXfm, 22_lm_math.js); the other
        // formats cannot hold one, and the 4 × 4 matrix alone would not be what is shown
        const warp = typeof layerWarp === "function" ? layerWarp(L) : null;
        if (warp) {
          const wt = warpTarget(warp);
          if (kind !== "xfm" || R !== wt) throw new Error(`${fileTag(L)} is drawn through a thin-plate spline: only a MINC .xfm relative to ${fileTag(wt)} can hold it (choose that reference, or Remove the warp first)`);
          return lmWriteTpsXfm(warp.tps, [comment, `thin-plate spline: ${warp.source}`]);
        }
        if (kind === "xfm") return writeXfmText(M, comment);
        if (kind === "lta") return writeLtaText(M, geomOf(L), geomOf(R || L), comment);
        if (kind === "itk") return writeItkText(M);
        if (kind === "fsl") {
          if (!R) throw new Error("An FSL .mat needs a reference volume");
          return writeFslMatText(tToFsl(M, geomOf(L), geomOf(R)));
        }
        throw new Error(`unknown format ${kind}`);
      }
      function alignFileName(L, R, kind) {
        // MARVIN 1.4 (N1 A): unambiguous extension-preserving pair name (<moving>_to_<target>.<ext>)
        const base = typeof regPairBaseName === "function"
          ? regPairBaseName(L, R)
          : `${fileBase(L.fileName || L.name)}_to_${fileBase(R ? R.fileName || R.name : "world")}`;
        return `${base}${XFM_FORMATS[kind].ext}`;
      }
      async function saveLayerTransform(kind, L = alignUI.layer, R = alignUI.ref) {
        if (!L) return;
        try {
          const text = alignTransformText(L, R, kind);
          const name = alignFileName(L, R, kind);
          const blob = new Blob([text], { type: "text/plain" });
          const defaultDir = typeof safeSaveParentDir === "function" ? safeSaveParentDir(L.givenPath || "") : "";
          const res = await safeSaveFile(blob, name, {
            title: `Save transform (${XFM_FORMATS[kind].label})`,
            defaultDir,
            projectSubdir: "transforms",
          });
          if (!res || res.cancelled) return;
          if (res.method === "test-stub") {
            let where = `downloaded to ${History.DOWNLOADS_PLACE}`;
            if (History.folderInfo().active) {
              await History.writeProjectFile(`transforms/${name}`, blob);
              where = `saved as ${History.projectPath(`transforms/${name}`)} and downloaded to ${History.DOWNLOADS_PLACE}`;
            }
            showToast(`${XFM_FORMATS[kind].label} ${name} ${where}`);
          }
          History.logEvent({ type: "transform-saved", layer: L.name, reference: R ? R.name : "world", file: res.name || name, format: XFM_FORMATS[kind].label });
        } catch (err) {
          showToast(`Transform not saved: ${err.message}`);
        }
      }
      function alignCommands(L, R) {
        if (!L || !R) return "";
        const mov = L.fileName || "moving.nii.gz",
          ref = R.fileName || "reference.nii.gz";
        const b = (k) => alignFileName(L, R, k);
        const out = `${fileBase(mov)}_in_${fileBase(ref)}`;
        // MINC tools read only MINC: NIfTI inputs are converted first (nii2mnc)
        const isMnc = (f) => /\.mnc(\.gz)?$/i.test(f);
        const mncOf = (f) => (isMnc(f) ? f : `${fileBase(f)}.mnc`);
        const conv = [mov, ref].filter((f) => !isMnc(f)).map((f) => `nii2mnc ${f} ${mncOf(f)} && `).join("");
        return [
          `${conv}mincresample -transformation ${b("xfm")} -like ${mncOf(ref)} ${mncOf(mov)} ${out}.mnc`,
          `mri_vol2vol --mov ${mov} --targ ${ref} --lta ${b("lta")} --o ${out}.nii.gz`,
          `antsApplyTransforms -i ${mov} -r ${ref} -t ${b("itk")} -o ${out}.nii.gz`,
          `flirt -in ${mov} -ref ${ref} -applyxfm -init ${b("fsl")} -out ${out}.nii.gz`,
          "(labels: mincresample -nearest_neighbour / mri_vol2vol --interp nearest / antsApplyTransforms -n NearestNeighbor / flirt -interp nearestneighbour)",
        ].join("\n");
      }

      // ---------- drags on the slice views ----------
      function alignDragEnabled() {
        return alignUI.open && (alignUI.mode === "move" || alignUI.mode === "rotate") && !!alignUI.layer;
      }
      function alignScreenOfVoxel(axis, v, view = views[axis]) {
        const m = view.metrics || computeViewMetrics(view);
        const [u, r] = spaceVoxelToUV(view.space || mainSpace, axis, v[0], v[1], v[2]);
        return [m.offsetX + (u + 0.5) * m.scaleX, m.offsetY + (r + 0.5) * m.scaleY];
      }
      // view = the view dragged in: a Display view, or a Register Merged view (its own grid and crosshair)
      function alignDragStart(axis, e, x, y, view = views[axis]) {
        const L = alignUI.layer;
        const m = view.metrics || computeViewMetrics(view);
        if (!L || !m) return;
        const step = alignPushUndo(L, `drag ${performance.now()}`, alignStepLabel("drag", L), { deferCommit: true });
        const sp = view.space || mainSpace;
        const c = alignScreenOfVoxel(axis, sp.cursor, view);
        alignUI.drag = {
          axis,
          x0: x,
          y0: y,
          p0: { ...L.xfm.p },
          step, // the step of the record (dropped when the drag is cancelled or moved nothing)
          rotate: alignUI.mode === "rotate" || e.shiftKey,
          cx: c[0],
          cy: c[1],
          a0: Math.atan2(y - c[1], x - c[0]),
          q: m4Apply(sp.P, sp.cursor),
          P: sp.P,
          m,
        };
      }
      function alignDragMove(axis, e, x, y) {
        const d = alignUI.drag,
          L = alignUI.layer;
        if (!d || !L || d.axis !== axis) return;
        if (d.rotate) {
          let a = Math.atan2(y - d.cy, x - d.cx) - d.a0;
          if (a > Math.PI) a -= 2 * Math.PI;
          if (a < -Math.PI) a += 2 * Math.PI;
          const f = alignViewFrame(axis, d.P);
          L.xfm.p = alignRotateParams(d.p0, L.xfm.c, f.n, (a * 180) / Math.PI, d.q);
        } else {
          const du = (x - d.x0) / d.m.scaleX,
            dr = (y - d.y0) / d.m.scaleY; // grid voxels along screen-right / screen-down
          const f = alignViewFrame(axis, d.P);
          const w = [0, 1, 2].map((a) => f.u[a] * du + f.r[a] * dr);
          L.xfm.p = alignTranslateParams(d.p0, w);
        }
        const prevT = L && L.T ? m4Copy(L.T) : null;
        updateLayerMatrices();
        if (prevT && typeof regObjPropagateChain === "function") regObjPropagateChain(L, prevT);
        markViewsDirty();
        alignPanelRefreshSoon();
      }
      function alignDragEnd(cancelled) {
        const d = alignUI.drag,
          L = alignUI.layer;
        alignUI.drag = null;
        if (!d || !L) return;
        // the parameters did not change (a click without a move): no step in the record
        const moved = Object.keys(d.p0).some((k) => L.xfm.p[k] !== d.p0[k]);
        if (cancelled || !moved) {
          L.xfm.p = d.p0;
          recCancel(d.step); // the state from before the drag comes back; the step leaves the list
          L.xfm.lastWhat = null;
          alignChanged(L, "drag cancelled", { log: false });
          return;
        }
        L.xfm.lastWhat = null;
        recDescribe(d.step, d.rotate ? "drag rotate" : "drag move");
        alignChanged(L, d.rotate ? "drag rotate" : "drag move");
        if (typeof recCommitStep === "function") recCommitStep(d.step, "done");
      }
      // Arrow keys (move in the view plane), PageUp / PageDown (through the slices),
      // Q / E (rotate in the view plane about the crosshair); Shift = ×10
      // v5.0d (stage D, WP1d): the move and turn keys come from the table of actions (35_keys.js,
      // context "move": reg.nudgeLeft … reg.spinPlus, defaults ← → ↑ ↓ PageUp PageDown Q E as in 5.0c),
      // so the user can change them in Settings ▸ Keys. true = a key of Move / Rotate was used.
      function alignHandleKey(e) {
        if (!alignDragEnabled()) return false;
        const action = keysFind(e, "move");
        if (!action) return false;
        keysRun(action, e);
        return true; // Escape is handled by the global key handler (it leaves Move / Rotate)
      }
      // The view the keys act in: the Register column view last clicked or scrolled, else the active view
      function alignKeyAxis() {
        const rv = typeof regActive === "function" && regActive() ? regUI.activeView : null;
        return rv ? rv.axis : state.activeAxis ?? 2;
      }
      // One key step of the moving file (actions reg.nudge*): d = [right, down, through the slices] in
      // units of the panel's step (alignUI.step, mm), ×10 with Shift (35_keys.js keyStepSize)
      function alignKeyNudge(e, d) {
        const L = alignUI.layer;
        if (!L) return;
        const s = alignUI.step * keyStepSize(e);
        alignNudge(L, alignKeyAxis(), d[0] * s, d[1] * s, d[2] * s);
      }
      // One key turn of the moving file (actions reg.spin*): sign −1 = 5.0c's Q, +1 = 5.0c's E
      function alignKeySpin(e, sign) {
        const L = alignUI.layer;
        if (!L) return;
        alignSpin(L, alignKeyAxis(), sign * alignUI.step * keyStepSize(e));
      }
      function alignSetMode(mode) {
        alignUI.mode = mode;
        document.body.classList.toggle("dp-align-active", mode !== "off");
        // v5.0: Move and Rotate are tools of the one tool strip; drags need the "paint" state
        if (mode !== "off" && state.interactionMode !== "paint") state.interactionMode = "paint";
        if (typeof ui50AlignModeChanged === "function") ui50AlignModeChanged(mode);
        renderAlignPanel();
        if (typeof lmToolChanged === "function") lmToolChanged();
        if (mode !== "off") {
          const nudgeK = typeof keysText === "function" ? shortcutKeyText(keysText(["reg.nudgeLeft", "reg.nudgeRight", "reg.nudgeUp", "reg.nudgeDown"], "Arrows")) : "Arrows";
          const alongK = typeof keysText === "function" ? shortcutKeyText(keysText(["reg.nudgeAlongPlus", "reg.nudgeAlongMinus"], "PageUp / PageDown")) : "PageUp / PageDown";
          const spinK = typeof keysText === "function" ? shortcutKeyText(keysText(["reg.spinMinus", "reg.spinPlus"], "Q / E")) : "Q / E";
          showToast(
            mode === "move"
              ? `Move file: drag on a slice moves the file (Shift + drag rotates); ${nudgeK} and ${alongK} nudge. Painting is paused.`
              : mode === "landmark"
                ? `Landmark: click a point in one column, then the same point in the other columns${keyHint("tool.landmark") ? ` (${shortcutKeyText(keyHint("tool.landmark"))}: back to the Crosshair)` : ""}`
                : `Rotate file: drag around the crosshair rotates the file in that view; ${spinK} rotate by steps. Painting is paused.`,
          );
        }
      }
      function alignToggleFlicker() {
        const L = alignUI.layer;
        if (alignUI.flicker) {
          clearInterval(alignUI.flicker);
          alignUI.flicker = 0;
          if (L) L.visible = true;
          markViewsDirty();
        } else if (L) {
          alignUI.flicker = setInterval(() => {
            if (!alignUI.layer) return alignToggleFlicker();
            alignUI.layer.visible = !alignUI.layer.visible;
            markViewsDirty();
          }, 450);
        }
        renderAlignPanel();
      }

      // ---------- the panel ----------
      // Opens the Transform panel (and with it the Register workspace) on the file L.
      // Without L: key T and the Register tab. An open panel is closed; otherwise the file is chosen here.
      //
      // v5.0d (WP1), column layout of Register only (the 2 × 2 layout keeps the 5.0c behaviour):
      //   - Without L the file is the one the rule of Register gives (regRuleMoving in 24_register.js:
      //     the selected file when it is a visible volume other than the target, otherwise the
      //     top-most visible volume that is not the target), and the selection is left as it is. So
      //     going to Display and back changes neither the moving volume nor the selected file.
      //     A selected label file stays the file of the panel, as in 5.0c.
      //   - The target (alignUI.ref) chosen before is kept while it is still a visible volume other
      //     than L. In 5.0c every opening put the reference back on the first volume.
      //   - L is the target itself ("Transform…" on the target's file): the two swap, the volume that
      //     was moving becomes the target.
      function openAlignPanel(L = null) {
        if (!layers.length) return showToast("Open a volume first");
        const columns = typeof regUI === "object" && regUI.layout === "columns";
        let keepSelection = false;
        if (!L) {
          if (alignUI.open && !L) return closeAlignPanel();
          const sel = selectedLayer;
          if (columns && !(sel && sel.kind !== "volume" && sel !== anchorLayer)) {
            L = regRuleMoving() || sel || anchorLayer;
            keepSelection = true;
          } else L = sel && sel !== anchorLayer ? sel : [...layers].reverse().find((x) => x !== anchorLayer) || sel || anchorLayer;
        }
        const wasOpen = alignUI.open;
        // the target and the moving volume as they are now, before the panel's file changes
        const oldRef = columns ? alignUI.ref : null;
        const oldMoving = columns ? regMoving() : null;
        alignUI.open = true;
        alignUI.layer = L;
        if (oldRef && oldRef !== L && oldRef.kind === "volume" && oldRef.visible && layers.includes(oldRef)) alignUI.ref = oldRef;
        else if (oldRef && oldRef === L && oldMoving && oldMoving !== L) alignUI.ref = oldMoving;
        else alignUI.ref = alignDefaultRef(L);
        if (selectedLayer !== L && !keepSelection) selectLayer(L);
        // (v5.0c) the section keeps the folded / unfolded state the user gave it
        if (leftBar.open.xfm) requestAnimationFrame(() => revealLeftSection("xfm"));
        // Transform view: the views are fixed in the world while the section is open, so
        // every change is seen on screen, also on the segmented volume (with its labels)
        setViewFramePreview(true, { quiet: true });
        // opening Transform starts hand alignment (drags move the layer, painting pauses)
        if (!wasOpen && alignUI.mode === "off") alignSetMode("move");
        else renderAlignPanel();
        renderLeftBarInfo();
        // v5.0: the Transform tools belong to the Register workspace
        if (typeof setWorkspaceMode === "function" && ui50.ws !== "register") setWorkspaceMode("register", { fromAlign: true });
      }
      function closeAlignPanel() {
        if (alignUI.flicker) alignToggleFlicker();
        alignUI.open = false;
        alignUI.mode = "off";
        document.body.classList.remove("dp-align-active");
        setViewFramePreview(false);
        renderLeftBarInfo();
        if (typeof setWorkspaceMode === "function" && ui50.ws !== "display") setWorkspaceMode("display", { fromAlign: true });
        else if (typeof updateToolStrip === "function") updateToolStrip();
      }
      let alignRefreshTimer = 0;
      function alignPanelRefreshSoon() {
        if (alignRefreshTimer) return;
        alignRefreshTimer = setTimeout(() => {
          alignRefreshTimer = 0;
          alignPanelRefresh();
        }, 60);
      }
      // Updates the numbers without rebuilding the panel (keeps the focus in a field)
      function alignPanelRefresh() {
        if (!alignUI.open) return;
        const body = document.getElementById("alignPanelBody");
        const L = alignUI.layer;
        if (!body || !L) return;
        if (!layers.includes(L)) {
          alignUI.layer = null;
          return closeAlignPanel();
        }
        if (body.dataset.layer !== String(L.id)) return renderAlignPanel();
        const focused = document.activeElement;
        for (const el of body.querySelectorAll("[data-p]")) {
          if (el === focused) continue;
          const v = L.xfm.p[el.dataset.p];
          el.value = el.type === "range" ? String(Math.max(+el.min, Math.min(+el.max, v))) : String(+v.toFixed(/^s/.test(el.dataset.p) ? 4 : 2));
        }
        const M = alignRelative(L);
        const desc = body.querySelector("[data-a=desc]");
        if (desc) desc.textContent = m4IsIdentity(M, 1e-9) ? "identity (file positions agree)" : m4Describe(M).text;
        const mt = body.querySelector("[data-a=matrix]");
        if (mt && mt !== focused) mt.value = m4ToText(M, 6);
        const ud = body.querySelector("[data-a=undoinfo]");
        // the counts of the whole step record (Steps section of Register)
        if (ud) ud.textContent = `${recUI.pos} undo · ${recUI.steps.length - recUI.pos} redo (all steps)`;
      }
      // Step of the - / + buttons: the panel step (mm or degrees), 0.01 for scale; Shift ×10
      function alignParamStep(key, big) {
        const s = /^s/.test(key) ? 0.01 : alignUI.step;
        return big ? s * 10 : s;
      }
      function alignSliderRow(key, label, min, max, step, p) {
        const v = p[key];
        const unit = /^s/.test(key) ? "0.01" : `${alignUI.step} ${/^t/.test(key) ? "mm" : "°"}`;
        return `<div class="dp-align-row"><span class="dp-align-label text-slate-400">${label}</span>
          <button type="button" class="dp-step-btn" data-a="pstep" data-p-key="${key}" data-v="-1" title="− ${unit} (Shift: ×10)">−</button>
          <input type="range" min="${min}" max="${max}" step="${step}" value="${Math.max(min, Math.min(max, v))}" data-p="${key}" class="flex-1 min-w-0"/>
          <button type="button" class="dp-step-btn" data-a="pstep" data-p-key="${key}" data-v="1" title="+ ${unit} (Shift: ×10)">+</button>
          <input type="number" step="${step}" value="${+v.toFixed(/^s/.test(key) ? 4 : 2)}" data-p="${key}" class="dp-input w-16 py-0 text-right"/></div>`;
      }
      function renderAlignPanel() {
        const body = document.getElementById("alignPanelBody");
        if (!body || !alignUI.open) return;
        const L = alignUI.layer;
        if (!L) return;
        body.dataset.layer = String(L.id);
        const R = alignUI.ref;
        const p = L.xfm.p;
        const opt = (arr, cur, none = "") =>
          (none ? `<option value=""${cur ? "" : " selected"}>${none}</option>` : "") +
          arr.map((x) => `<option value="${x.id}"${x === cur ? " selected" : ""}>#${layerSlot(x)} ${escapeHtml(x.name)}</option>`).join("");
        const others = layers.filter((x) => x !== L);
        const sameGridLayers = others.filter((x) => sameGeom(geomOf(x), geomOf(L)));
        const isAnchor = L === anchorLayer;
        // v5.0d (stage D, WP6, extra): the Mouse layout (style D) gets the Numbers card of plan 5.6.8 (folds
        // Nudge and Matrix, "⋯"); the Touch layout keeps the 5.0c panel. dpcLayoutChanged draws it again.
        const mouse = document.body.classList.contains("dp-mouse");
        // the centre of rotation: in the fold Nudge (Mouse) or in the fold Numbers (Touch, as in 5.0c)
        const centreSelect = `<label class="flex items-center gap-1">centre <select class="dp-input py-0" data-a="centre">
                <option value="layer"${alignUI.centre !== "crosshair" ? " selected" : ""}>layer centre</option>
                <option value="crosshair"${alignUI.centre === "crosshair" ? " selected" : ""}>crosshair (now)</option></select></label>`;
        const nudgeK = typeof keysText === "function" ? shortcutKeyText(keysText(["reg.nudgeLeft", "reg.nudgeRight", "reg.nudgeUp", "reg.nudgeDown"], "Arrows")) : "Arrows";
        const spinK = typeof keysText === "function" ? shortcutKeyText(keysText(["reg.spinMinus", "reg.spinPlus"], "Q / E")) : "Q / E";
        const kL = typeof keyHint === "function" ? shortcutKeyText(keyHint("reg.nudgeLeft") || "←") : "←";
        const kR = typeof keyHint === "function" ? shortcutKeyText(keyHint("reg.nudgeRight") || "→") : "→";
        const kU = typeof keyHint === "function" ? shortcutKeyText(keyHint("reg.nudgeUp") || "↑") : "↑";
        const kD = typeof keyHint === "function" ? shortcutKeyText(keyHint("reg.nudgeDown") || "↓") : "↓";
        const kP = typeof keyHint === "function" ? shortcutKeyText(keyHint("reg.nudgeAlongPlus") || "PageUp") : "PageUp";
        const kM = typeof keyHint === "function" ? shortcutKeyText(keyHint("reg.nudgeAlongMinus") || "PageDown") : "PageDown";
        const kSm = typeof keyHint === "function" ? shortcutKeyText(keyHint("reg.spinMinus") || "Q") : "Q";
        const kSp = typeof keyHint === "function" ? shortcutKeyText(keyHint("reg.spinPlus") || "E") : "E";
        body.innerHTML = `
          <div class="flex flex-wrap items-center gap-2">
            <label class="flex items-center gap-1">Layer <select class="dp-input py-0 max-w-[11rem]" data-a="layer">${layers
              .slice()
              .reverse()
              .map((x) => `<option value="${x.id}"${x === L ? " selected" : ""}>#${layerSlot(x)} ${escapeHtml(x.name)}</option>`)
              .join("")}</select></label>
            <label class="flex items-center gap-1" title="Matrices are shown, loaded and saved relative to this layer (moving → reference)">relative to
              <select class="dp-input py-0" data-a="ref">${opt(alignOtherVolumes(L), R, "world (file coordinates)")}</select></label>
          </div>
          ${
            isAnchor
              ? viewFrameFollowsScan()
                ? ""
                : labelVolume && !isDemo
                  ? `<div class="text-fs10 text-amber-300/90" data-a="framenote">A segmentation is open on this volume's voxels. While Transform is open the views are fixed in the world, so it moves on screen together with its labels. Painting pauses while it is shown moved: close Transform (T) to paint.</div>`
                  : '<div class="text-fs10 text-slate-400">This volume sets the view grid (slice directions and sampling). It moves on screen like every other layer.</div>'
              : labelVolume && !isDemo
                ? '<div class="text-fs10 text-slate-400" data-a="framenote">While Transform is open the views are fixed in the world: this file moves on screen, the other files and the segmentation stay.</div>'
                : ""
          }
          <div class="text-fs10 text-slate-400">Base matrix: ${escapeHtml(fileTagText(L.xfm.source, L) || (m4IsIdentity(L.xfm.T0, 1e-12) ? "none" : "baked adjustments"))}</div>
          <div class="text-fs11"><span class="text-slate-400">Now:</span> <span data-a="desc" class="text-slate-100"></span></div>

          <!-- v5.0d (stage D, WP6, extra; plan 5.6.8): in style D (the Mouse layout) this panel is the fold
               "Nudge" (step size, the move and turn buttons, the centre of rotation); its Off / Move / Rotate are
               twins of the rail's Crosshair / Move / Rotate (rule 2: dp-dup, hidden in Mouse, still clickable).
               The Touch layout keeps the 5.0c panel. The fold's open state: alignUI.nudgeOpen. -->
          ${
            mouse
              ? `<details class="dp-panel space-y-1 dpc-numfold" data-a="nudgefold" ${alignUI.nudgeOpen ? "open" : ""}><summary class="cursor-pointer text-slate-300">Nudge</summary>`
              : '<div class="dp-panel space-y-1">'
          }
            <div class="flex flex-wrap items-center gap-1">
              <span class="text-slate-400 mr-1${mouse ? " dp-dup" : ""}">Align by hand</span>
              <button type="button" class="dp-btn${alignUI.mode === "off" ? " dp-on" : ""}${mouse ? " dp-dup" : ""}" data-a="mode" data-v="off" title="Pointer and keys work as usual (paint, slices)">Off</button>
              <button type="button" class="dp-btn${alignUI.mode === "move" ? " dp-on" : ""}${mouse ? " dp-dup" : ""}" data-a="mode" data-v="move" title="Drag on a slice moves the layer; Shift-drag rotates; ${escapeHtml(nudgeK)} nudge">✥ Move</button>
              <button type="button" class="dp-btn${alignUI.mode === "rotate" ? " dp-on" : ""}${mouse ? " dp-dup" : ""}" data-a="mode" data-v="rotate" title="Drag around the crosshair rotates the layer in that view; ${escapeHtml(spinK)} rotate by steps">⟳ Rotate</button>
              <label class="flex items-center gap-1 ml-2" title="Arrow key / button step; Shift = ×10">step
                <select class="dp-input py-0" data-a="step">${[0.1, 0.25, 0.5, 1, 2, 5].map((s) => `<option value="${s}"${s === alignUI.step ? " selected" : ""}>${s} mm / °</option>`).join("")}</select></label>
              ${mouse ? centreSelect : ""}
            </div>
            <div class="flex flex-wrap items-center gap-1">
              <button type="button" class="dp-icon-btn" data-a="nudge" data-v="-1,0,0" title="Move left in the active view (${escapeHtml(kL)})">←</button>
              <button type="button" class="dp-icon-btn" data-a="nudge" data-v="1,0,0" title="Move right (${escapeHtml(kR)})">→</button>
              <button type="button" class="dp-icon-btn" data-a="nudge" data-v="0,-1,0" title="Move up (${escapeHtml(kU)})">↑</button>
              <button type="button" class="dp-icon-btn" data-a="nudge" data-v="0,1,0" title="Move down (${escapeHtml(kD)})">↓</button>
              <button type="button" class="dp-icon-btn" data-a="nudge" data-v="0,0,1" title="Move through the slices (${escapeHtml(kP)})">⇞</button>
              <button type="button" class="dp-icon-btn" data-a="nudge" data-v="0,0,-1" title="Move through the slices (${escapeHtml(kM)})">⇟</button>
              <button type="button" class="dp-icon-btn" data-a="spin" data-v="-1" title="Rotate anticlockwise about the crosshair (${escapeHtml(kSm)})">⟲</button>
              <button type="button" class="dp-icon-btn" data-a="spin" data-v="1" title="Rotate clockwise about the crosshair (${escapeHtml(kSp)})">⟳</button>
              <span class="text-fs10 text-slate-500">in the active view (${["sagittal", "coronal", "axial"][state.activeAxis ?? 2]})</span>
            </div>
          ${mouse ? "</details>" : "</div>"}

          <details class="dp-panel" ${alignUI.showSliders === false ? "" : "open"} data-a="sliders">
            <summary class="cursor-pointer text-slate-300" title="Adjustment added on top of the base matrix">Adjustment</summary>
            <div class="text-fs10 text-slate-500">World axes (x L→R, y P→A, z I→S); pivot: ${alignUI.centre === "crosshair" ? "crosshair" : "layer centre"}.</div>
            ${alignSliderRow("tx", "shift x (mm)", -150, 150, 0.1, p)}
            ${alignSliderRow("ty", "shift y (mm)", -150, 150, 0.1, p)}
            ${alignSliderRow("tz", "shift z (mm)", -150, 150, 0.1, p)}
            ${alignSliderRow("rx", "rotate x (°)", -180, 180, 0.1, p)}
            ${alignSliderRow("ry", "rotate y (°)", -180, 180, 0.1, p)}
            ${alignSliderRow("rz", "rotate z (°)", -180, 180, 0.1, p)}
            ${alignSliderRow("sx", "scale x", -2, 2, 0.001, p)}
            ${alignSliderRow("sy", "scale y", -2, 2, 0.001, p)}
            ${alignSliderRow("sz", "scale z", -2, 2, 0.001, p)}
            <div class="flex flex-wrap items-center gap-2 pt-1">
              <label class="flex items-center gap-1"><input type="checkbox" data-a="uniform" ${alignUI.uniform ? "checked" : ""}/> same scale on all axes</label>
              <button type="button" class="dp-btn dp-dup" data-a="flip" data-v="sx" title="Mirror left-right">Flip x</button>
              <button type="button" class="dp-btn dp-dup" data-a="flip" data-v="sy">Flip y</button>
              <button type="button" class="dp-btn dp-dup" data-a="flip" data-v="sz">Flip z</button>
              ${mouse ? "" : centreSelect}
            </div>
          </details>

          <!-- v5.0d (stage D, WP6, step 7, rule 2 of plan 5.6.0): in style D (the Mouse layout) the controls
               marked dp-dup are not shown here, because the same buttons are elsewhere: Undo / Redo in the top
               bar, the transform files and the moved volume in the top bar's "Save ▾" (34_canvasplus.js
               dpcSaveMenu clicks these very buttons). They stay in the page with their handlers. -->
          <div class="flex flex-wrap items-center gap-1">
            <button type="button" class="dp-btn dp-dup" data-a="undo" title="Take back the last step of the Steps list: transform, landmark or tag point (Ctrl/Cmd+Z)">Undo</button>
            <button type="button" class="dp-btn dp-dup" data-a="redo" title="Do the next undone step again (Ctrl/Cmd+Shift+Z or Ctrl+Y)">Redo</button>
            <span data-a="undoinfo" class="text-fs10 text-slate-500"></span>
            <button type="button" class="dp-btn dp-dup" data-a="bake" title="Keep the current matrix as the base and set the numbers back to zero">Bake</button>
            <button type="button" class="dp-btn dp-dup" data-a="invert" title="Replace the matrix by its inverse">Invert</button>
            <button type="button" class="dp-btn dp-btn-danger dp-dup" data-a="reset" title="Back to the position in the file header">Reset</button>
          </div>
          <!-- MARVIN 1.3: accurate wording "Bake to base (in memory)" — never modifies disk files -->
          ${
            mouse
              ? `<details class="dpc-nummore"><summary class="dp-btn" aria-label="More: flip, reset, invert, bake to base (in memory)" title="Flip, Reset, Invert, Bake to base (in memory)">⋯</summary>
            <div class="dpc-nummore-list" role="group" aria-label="More">
              <button type="button" class="dp-btn" data-a="flip" data-v="sx" title="Mirror left-right">Flip x</button>
              <button type="button" class="dp-btn" data-a="flip" data-v="sy">Flip y</button>
              <button type="button" class="dp-btn" data-a="flip" data-v="sz">Flip z</button>
              <button type="button" class="dp-btn" data-a="invert" title="Replace the matrix by its inverse">Invert</button>
              <button type="button" class="dp-btn" data-a="bake" title="Fold current adjustment into the in-memory base matrix and zero the sliders (does not modify the file on disk)">Bake to base (in memory)</button>
              <button type="button" class="dp-btn dp-btn-danger" data-a="reset" title="Back to the position in the file header">Reset</button>
            </div></details>`
              : ""
          }

          <div class="dp-panel space-y-1">
            <div class="flex flex-wrap items-center gap-1">
              <label class="dp-btn dp-file-btn dp-btn-primary" title=".xfm (MINC), .lta (FreeSurfer), .txt / .tfm / .mat (ITK, ANTs, ITK-SNAP), .mat (FSL FLIRT)">Load transform…<input type="file" data-a="load" accept=".xfm,.lta,.txt,.tfm,.mat" /></label>
              <span class="text-slate-400 ml-1 dp-dup">Save as</span>
              ${Object.entries(XFM_FORMATS)
                .map(([k, f]) => `<button type="button" class="dp-btn dp-dup" data-a="save" data-v="${k}" ${k === "fsl" && !R ? "disabled" : ""}>${f.label}</button>`)
                .join("")}
            </div>
            <div class="flex flex-wrap items-center gap-1 dp-dup">
              <span class="text-slate-400">Copy this transform to</span>
              <select class="dp-input py-0" data-a="copyto"><option value="">choose a layer…</option>${
                sameGridLayers.length ? `<option value="samegrid">every layer on this layer's grid (${sameGridLayers.length})</option>` : ""
              }${others.map((x) => `<option value="${x.id}">${escapeHtml(fileTag(x))}</option>`).join("")}</select>
            </div>
          </div>

          <details class="dp-panel">
            <summary class="cursor-pointer text-slate-300">Matrix (4×4, ${escapeHtml(fileTag(L))} → ${escapeHtml(R ? fileTag(R) : "world")})</summary>
            <textarea data-a="matrix" rows="4" spellcheck="false" class="dp-input w-full font-mono-tech text-fs10 leading-tight"></textarea>
            <div class="flex gap-1"><button type="button" class="dp-btn" data-a="applymatrix" title="Use the 16 (or 12) numbers above">Apply typed matrix</button>
              <button type="button" class="dp-btn" data-a="copymatrix">Copy</button></div>
          </details>

          <div class="dp-panel dp-reg-col-hide flex flex-wrap items-center gap-2">
            <span class="text-slate-400">Compare</span>
            <label class="flex items-center gap-1">opacity <input type="range" min="0" max="100" value="${Math.round(L.opacity * 100)}" data-a="opacity"/></label>
            <button type="button" class="dp-btn${L.checker ? " dp-on" : ""}" data-a="checker" title="Checkerboard against the layers below [C]">Checker</button>
            <button type="button" class="dp-btn${alignUI.flicker ? " dp-on" : ""}" data-a="flicker" title="Show / hide this layer twice per second">Flicker</button>
            <button type="button" class="dp-btn" data-a="vis" title="[V]">${L.visible ? "Hide" : "Show"}</button>
          </div>

          <details class="dp-panel">
            <summary class="cursor-pointer text-slate-300">Apply the saved transform with other programs</summary>
            <pre class="text-fs10 whitespace-pre-wrap text-slate-300 font-mono-tech" data-names-plain title="Command lines: the file names as they are on disk (no numbers)">${escapeHtml(alignCommands(L, R) || "Choose a reference layer first.")}</pre>
          </details>
          <div class="flex flex-wrap items-center gap-1 dp-dup">
            <button type="button" class="dp-btn dp-btn-primary" data-a="savemoved" title="Write a new file of this layer with the transform applied, and the transform files beside it (the original file is not changed)">Save moved volume…</button>
            ${L.kind === "volume" || L.kind === "labels" ? `<button type="button" class="dp-btn" data-a="resample" title="Write this layer resampled onto another layer's grid (with provenance)">Resample & save…</button>` : ""}
          </div>`;
        alignPanelRefresh();
        if (typeof renderRegObjectsPanel === "function") renderRegObjectsPanel();
      }
      function bindAlignPanel() {
        const body = document.getElementById("alignPanelBody");
        if (!body) return;
        const L = () => alignUI.layer;
        body.addEventListener("click", (e) => {
          const t = e.target.closest("[data-a]");
          if (!t || t.tagName === "SELECT" || (t.tagName === "INPUT" && t.type !== "button") || t.tagName === "TEXTAREA" || t.tagName === "DETAILS") return;
          const a = t.dataset.a,
            v = t.dataset.v;
          const layer = L();
          if (!layer) return;
          if (a === "mode") alignSetMode(v);
          else if (a === "nudge") {
            const [x, y, z] = v.split(",").map(Number);
            const s = alignUI.step * (e.shiftKey ? 10 : 1);
            alignNudge(layer, state.activeAxis ?? 2, x * s, y * s, z * s);
          } else if (a === "spin") alignSpin(layer, state.activeAxis ?? 2, Number(v) * alignUI.step * (e.shiftKey ? 10 : 1));
          else if (a === "flip") alignSetParam(layer, v, -layer.xfm.p[v]);
          else if (a === "pstep") {
            const key = t.dataset.pKey;
            const d = Number(v) * alignParamStep(key, e.shiftKey);
            let nv = layer.xfm.p[key] + d;
            nv = Math.round(nv * 1e6) / 1e6; // no 0.30000000000000004
            if (/^s/.test(key) && Math.abs(nv) < 1e-3) nv = d > 0 ? 1e-3 : -1e-3;
            alignSetParam(layer, key, nv);
          } else if (a === "savemoved") openSaveMovedDialog(layer);
          else if (a === "undo") alignUndo(layer);
          else if (a === "redo") alignUndo(layer, true);
          else if (a === "bake") alignBake(layer);
          else if (a === "invert") alignInvert(layer);
          else if (a === "reset") {
            if (confirm(`Reset ${fileTag(layer)} to the position in its file header? (Undo can bring it back.)`)) alignReset(layer);
          } else if (a === "save") saveLayerTransform(v, layer, alignUI.ref);
          else if (a === "applymatrix") {
            const nums = xfmNumbers(body.querySelector("[data-a=matrix]").value);
            let M = null;
            if (nums.length === 16) M = [0, 1, 2, 3].map((r) => nums.slice(r * 4, r * 4 + 4));
            else if (nums.length === 12) M = m4From12(nums);
            if (!M || !m4Valid(M)) return showToast("Type 12 or 16 numbers (rows of the 4×4 matrix, last row 0 0 0 1)");
            alignSetMatrix(layer, M, "typed matrix", "typed matrix");
            // v5.0d (WP1b): Apply of a typed matrix to a volume with label files: the same offer
            const give = labelGiveOffer(layer);
            if (give) showToast(`Typed matrix applied to ${fileTag(layer)}`, { action: give });
          } else if (a === "copymatrix") {
            const text = m4ToText(alignRelative(layer), 8);
            if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => showToast("Matrix copied"), () => showToast("Copy not allowed here: select the text instead"));
          } else if (a === "checker") {
            toggleChecker(layer);
            renderAlignPanel();
          } else if (a === "flicker") alignToggleFlicker();
          else if (a === "vis") {
            setLayerVisible(layer, !layer.visible); // (12_layers.js: views, Files list and Register together)
            renderAlignPanel();
          } else if (a === "resample") openResampleDialog(layer);
        });
        body.addEventListener("input", (e) => {
          const t = e.target,
            layer = L();
          if (!layer) return;
          if (t.dataset.p && t.value !== "" && t.value !== "-") alignSetParam(layer, t.dataset.p, Number(t.value));
          else if (t.dataset.a === "opacity") {
            const pct = Number(t.value);
            layer.opacity = pct / 100;
            if (typeof regOpacityChangedFromFiles === "function") regOpacityChangedFromFiles(layer, pct);
            markViewsDirty();
            renderLayersPanelSoon();
          }
        });
        body.addEventListener("change", (e) => {
          const t = e.target,
            a = t.dataset.a,
            layer = L();
          if (t.dataset.p && typeof recFlushPending === "function") recFlushPending();
          if (a === "layer") {
            const x = findLayer(Number(t.value));
            if (x) openAlignPanel(x); // selects x, so Register, Merged and the landmark table follow (selectLayer -> regFilesChanged)
            // v5.0d: x was already the selected file (for example the target, which becomes the moving
            // volume here): nothing was selected anew, so Register is told directly
            if (x && typeof regFilesChanged === "function") regFilesChanged();
          } else if (a === "ref") {
            alignUI.ref = t.value ? findLayer(Number(t.value)) : null;
            renderAlignPanel();
            // v5.0d: the reference of the panel is the target of Register: its mark, Merged and the
            // landmark table follow at once
            if (typeof regActive === "function" && regActive()) {
              regFilesChanged();
              if (typeof lmTargetChanged === "function") lmTargetChanged();
            }
          } else if (a === "step") {
            alignUI.step = Number(t.value);
            renderAlignPanel();
          }
          else if (a === "uniform") alignUI.uniform = t.checked;
          else if (a === "centre" && layer) alignSetCentre(layer, t.value);
          else if (a === "copyto" && layer && t.value) {
            const targets = t.value === "samegrid" ? layers.filter((x) => x !== layer && sameGeom(geomOf(x), geomOf(layer))) : [findLayer(Number(t.value))].filter(Boolean);
            t.value = "";
            if (targets.length) alignCopyTo(layer, targets);
          } else if (a === "load" && layer && t.files && t.files[0]) {
            const f = t.files[0];
            t.value = "";
            loadTransformFile(f, layer, alignUI.ref);
          } else if (t.dataset.p && layer) {
            layer.xfm.lastWhat = null; // a finished slider drag is one undo step
          }
        });
        body.addEventListener("toggle", (e) => {
          if (e.target.dataset && e.target.dataset.a === "sliders") alignUI.showSliders = e.target.open;
          // v5.0d (extra): the fold Nudge of style D keeps its state across redraws
          if (e.target.dataset && e.target.dataset.a === "nudgefold") alignUI.nudgeOpen = e.target.open;
        }, true);
      }

      // ---------- save moved volume: a new file with the transform applied ----------
      // The original file is never changed. Three ways to write the moved layer L (R = the
      // reference, M = inv(T_R)·T_L, the matrix shown in the panel; A = voxel → world):
      //   ref     resampled on every voxel of R's grid, R's header (like mincresample -like,
      //           flirt -applyxfm, mri_vol2vol, antsApplyTransforms)
      //   own     resampled on L's own grid and header: value at the world point A_L·q is
      //           L at inv(A_L)·inv(T_L)·T_R·A_L·q
      //   header  voxels unchanged, new voxel → world matrix M·A_L (no interpolation; any
      //           affine, also scale and shear, fits a NIfTI sform or MINC direction cosines)
      // The transform files (.xfm, .lta, ITK .txt, FSL .mat) and a .json record go beside it.
      const saveMovedUI = { L: null, ref: null, mode: "ref", interp: "linear", format: "nii.gz", name: "", nameEdited: false, kinds: { xfm: true, lta: true, itk: true, fsl: true, json: true }, dest: "auto", busy: false };
      function movedFormatOf(L) {
        const m = /\.(mnc(?:\.gz)?|nii(?:\.gz)?)$/i.exec(L.fileName || "");
        return m ? m[1].toLowerCase() : "nii.gz";
      }
      function movedRefs(L) {
        return layers.filter((x) => x !== L && x.kind === "volume");
      }
      function movedOutName(u = saveMovedUI) {
        const L = u.L,
          R = u.ref;
        if (typeof regPairBaseName === "function" && typeof regSanitizeFilePart === "function") {
          if (u.mode === "ref" && R) return `${regPairBaseName(L, R)}_resampled.${u.format}`;
          const base = regSanitizeFilePart(L.fileName || L.name);
          return `${base}${u.mode === "own" ? "_moved" : "_moved_header"}.${u.format}`;
        }
        const base = fileBase(L.fileName || L.name);
        const tag = u.mode === "ref" && R ? `_aligned_to_${fileBase(R.fileName || R.name)}` : u.mode === "own" ? "_moved" : "_moved_header";
        return `${base}${tag}.${u.format}`;
      }
      function movedMatrix(u = saveMovedUI) {
        return u.ref ? m4Mul(m4Inv(u.ref.T), u.L.T) : m4Copy(u.L.T);
      }
      function movedDestinations() {
        const d = [];
        if (typeof launcherUI === "object" && launcherUI.state === "on" && launcherUI.save) {
          const dir = typeof safeSaveDefaultDir === "function" ? safeSaveDefaultDir(safeSaveParentDir((saveMovedUI.L && saveMovedUI.L.givenPath) || "")) : "";
          d.push(["launcher", `Launcher verified folder${dir ? ` (${dir})` : ""}`]);
        }
        if (History.folderInfo().active) d.push(["project", `Project folder (${History.projectPath("moved", true)})`]);
        if (FSA_DIR) d.push(["folder", "A folder I choose…"]);
        d.push(["download", IS_IPAD || /iPhone|iPod/.test(navigator.userAgent) ? "Share sheet (Save to Files)" : "Safe save (or browser download folder)"]);
        return d;
      }
      function openSaveMovedDialog(L = alignUI.layer || selectedLayer) {
        if (!L || !L.data) return showToast("Select a file in Files first");
        // v5.0d (stage D, WP5): not for a layer drawn through a thin-plate spline (warpOfPlaced, 23_warp.js)
        if (typeof warpOfPlaced === "function" && warpOfPlaced(L)) return showToast(`${fileTag(L)}: ${WARP_NO_HEADER_TEXT}`);
        const u = saveMovedUI;
        u.L = L;
        const refs = movedRefs(L);
        const r0 = alignUI.layer === L && alignUI.ref && alignUI.ref !== L ? alignUI.ref : alignDefaultRef(L);
        u.ref = refs.includes(r0) ? r0 : refs[0] || null;
        u.mode = u.ref ? "ref" : "own";
        u.interp = L.kind === "labels" ? "nearest" : "linear";
        u.format = movedFormatOf(L);
        u.nameEdited = false;
        u.name = movedOutName(u);
        u.dest = movedDestinations()[0][0];
        u.launcherDir =
          typeof safeSaveDefaultDir === "function"
            ? safeSaveDefaultDir(safeSaveParentDir((L && L.givenPath) || ""))
            : "";
        openModal("saveMovedModal");
        renderSaveMovedDialog();
      }
      function renderSaveMovedDialog() {
        const body = document.getElementById("saveMovedModalBody");
        const u = saveMovedUI,
          L = u.L;
        if (!body || !L) return;
        if (!u.nameEdited) u.name = movedOutName(u);
        const refs = movedRefs(L);
        const M = movedMatrix(u);
        const still = m4IsIdentity(M, 1e-9);
        const isLabel = L.kind === "labels";
        const radio = (v, title, text, dis = false) =>
          `<label class="dp-choice${u.mode === v ? " dp-on" : ""}${dis ? " opacity-50" : ""}"><input type="radio" name="smMode" data-m="mode" value="${v}" ${u.mode === v ? "checked" : ""} ${dis ? "disabled" : ""}/>
            <span><b class="text-slate-100">${title}</b><br><span class="text-fs10 text-slate-400">${text}</span></span></label>`;
        const xf = Object.entries(XFM_FORMATS)
          .map(([k, f]) => `<label class="flex items-center gap-1"><input type="checkbox" data-m="kind" value="${k}" ${u.kinds[k] ? "checked" : ""} ${k === "fsl" && !u.ref ? "disabled" : ""}/>${f.label}</label>`)
          .join("");
        body.innerHTML = `
          <p class="text-fs11 text-slate-400">Writes a <b>new</b> file of <b class="text-slate-200">#${layerSlot(L)} ${escapeHtml(L.name)}</b> with its current transform applied. The original file is not changed; the transform is saved beside the new file and in the log.</p>
          <div class="text-fs11"><span class="text-slate-400">Transform:</span> <span class="text-slate-100">${still ? "none (the layer has not been moved)" : escapeHtml(m4Describe(M).text)}</span>
            <span class="text-slate-500">· relative to</span> <select class="dp-input py-0" data-m="ref">${
              refs.length ? refs.map((x) => `<option value="${x.id}"${x === u.ref ? " selected" : ""}>#${layerSlot(x)} ${escapeHtml(x.name)}</option>`).join("") : ""
            }<option value=""${u.ref ? "" : " selected"}>world (file coordinates)</option></select></div>
          ${still ? '<div class="text-amber-300 text-fs11">This layer has not been moved: the new file shows the same position as the original.</div>' : ""}
          <div class="grid gap-1.5">
            ${radio("ref", "Resampled onto the reference grid (default)", `Same dimensions, voxel size and header as ${u.ref ? escapeHtml(fileTag(u.ref)) : "the reference"}: overlays it voxel for voxel.`, !u.ref)}
            ${radio("own", "Resampled on its own grid", "Same dimensions and header as the original file; the image content is moved.")}
            ${radio("header", "Header only (no resampling)", "Voxels unchanged; only the voxel → world matrix changes. Exact, but some programs look only at the voxels.")}
          </div>
          <div class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 items-center">
            <span class="text-slate-400">Sampling</span><select class="dp-input" data-m="interp" ${isLabel || u.mode === "header" ? "disabled" : ""}><option value="linear"${!isLabel && u.interp === "linear" ? " selected" : ""}>trilinear</option><option value="nearest"${isLabel || u.interp === "nearest" ? " selected" : ""}>nearest neighbour${isLabel ? " (labels)" : ""}</option></select>
            <span class="text-slate-400">Format</span><select class="dp-input" data-m="format">${["nii.gz", "nii", "mnc", "mnc.gz"].map((f) => `<option value="${f}"${f === u.format ? " selected" : ""}>.${f}</option>`).join("")}</select>
            <span class="text-slate-400">File name</span><input type="text" class="dp-input font-mono-tech text-fs11" data-m="name" value="${escapeHtml(u.name)}" spellcheck="false"/>
            <span class="text-slate-400">Save to</span><select class="dp-input" data-m="dest">${movedDestinations().map(([k, t]) => `<option value="${k}"${k === u.dest ? " selected" : ""}>${escapeHtml(t)}</option>`).join("")}</select>
            ${
              u.dest === "launcher"
                ? `<span class="text-slate-400">Folder</span><div class="flex items-center gap-1 min-w-0"><input type="text" class="dp-input font-mono-tech text-fs11 flex-1 min-w-0" data-m="launcherDir" value="${escapeHtml(u.launcherDir || "")}" spellcheck="false" /><button type="button" class="dp-btn" data-m="browseDir" title="Browse allowed workstation folders">Browse…</button></div>`
                : ""
            }
          </div>
          ${u.dest === "launcher" ? `<div id="saveMovedBrowseBox" class="dp-ss-browse ${u.browseOpen ? "" : "hidden"}"></div>` : ""}
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-fs11"><span class="text-slate-400">Transform files beside it</span>${xf}
            <label class="flex items-center gap-1"><input type="checkbox" data-m="kind" value="json" ${u.kinds.json ? "checked" : ""}/>.json record</label></div>
          ${L.compact ? '<div class="text-fs10 text-amber-300/90">Loaded in 8-bit compact mode: the written intensities are the 256 stored levels, not the original values. Open the file in full precision for an exact copy.</div>' : ""}
          <div class="flex justify-end gap-2"><button type="button" class="dp-btn" data-m="cancel">Cancel</button>
            <button type="button" class="dp-btn dp-btn-primary" data-m="go" ${u.busy ? "disabled" : ""}>Save moved volume</button></div>`;
      }
      // Spec of the moved file (see the comment above)
      function movedSpec(u = saveMovedUI) {
        const L = u.L,
          R = u.ref;
        const nearest = L.kind === "labels" || u.interp === "nearest";
        const M = movedMatrix(u);
        if (u.mode === "ref") return resampleSpec(L, R, nearest ? "nearest" : "linear");
        if (u.mode === "own") {
          const TR = R ? R.T : m4Identity();
          const s = resampleSpec(L, L, nearest ? "nearest" : "linear", { M: m4Mul(m4Inv(L.A), m4Inv(L.T), TR, L.A) });
          s.history = `${L.meta.history || ""}\nmoved on its own grid by MARVIN: world(moved) = M · world(file), M = ${M.slice(0, 3).map((r) => r.map((v) => +v.toFixed(8)).join(" ")).join("; ")}`;
          return s;
        }
        const s =
          L.kind === "labels"
            ? labelSpec(L.data, { dims: L.dims, A: L.A, geom: L.meta.niftiGeom || null, orient: orientOf(L), descrip: "MARVIN moved labels", history: L.meta.history || "" })
            : volumeLayerSpec(L);
        return { ...s, A: m4Mul(M, s.A), geom: null, sformCode: 2, descrip: "MARVIN moved (header only)", history: `${s.history || ""}\nheader moved by MARVIN: voxel->world = M · A(file)` };
      }
      async function movedWriter(dest) {
        // Each writer returns the name it wrote (relative, for the log); writer.shown(name) is the
        // path shown to people (full when known) and writer.place says where downloads go
        if (dest === "launcher" && typeof launcherSaveFile === "function" && launcherUI.state === "on" && launcherUI.save) {
          const defaultDir = String(saveMovedUI.launcherDir || "").trim() || safeSaveDefaultDir(safeSaveParentDir((saveMovedUI.L && saveMovedUI.L.givenPath) || ""));
          if (!defaultDir) throw new Error("No allowed launcher folder found; restart marvin_open.py with --root <folder>");
          const chk = typeof launcherSaveCheck === "function" ? await launcherSaveCheck(defaultDir, saveMovedUI.name || "moved.nii.gz", 0) : { ok: true, writable: true };
          if (!chk || !chk.ok) throw new Error((chk && chk.reason) || `Cannot write into ${defaultDir}`);
          let overwriteAll = false;
          const w = async (name, blob) => {
            const c = typeof launcherSaveCheck === "function" ? await launcherSaveCheck(defaultDir, name, blob.size) : { ok: true, exists: false };
            if (c && !c.ok) throw new Error(c.reason || `Cannot write ${name} in ${defaultDir}`);
            let ov = overwriteAll;
            if (c && c.exists && !ov) {
              if (!confirm(`${name} already exists in ${defaultDir}. Replace existing files in this export?`)) throw new Error(`${name} exists (not replaced)`);
              ov = true;
              overwriteAll = true;
            }
            const res = await launcherSaveFile(defaultDir, name, blob, ov);
            if (!res.ok) throw new Error(res.text || `Could not save ${name}`);
            return res.path || `${defaultDir}/${name}`;
          };
          w.shown = (n) => n;
          return w;
        }
        if (dest === "project") {
          const w = async (name, blob) => (await History.writeProjectFile(`moved/${name}`, blob), `moved/${name}`);
          w.shown = (n) => History.projectPath(n);
          return w;
        }
        if (dest === "folder") {
          const opts = { id: "mni-displaypad-moved", mode: "readwrite" };
          const start = lastScanLocation ? lastScanLocation.dir || lastScanLocation.file : null;
          if (start) opts.startIn = start;
          const dir = await window.showDirectoryPicker(opts);
          const full = await History.askLocation(dir);
          const w = async (name, blob) => {
            let exists = false;
            try {
              await dir.getFileHandle(name);
              exists = true;
            } catch (err) {
              /* new file */
            }
            if (exists && !confirm(`${name} already exists in ${dir.name}. Replace it?`)) throw new Error(`${name} exists (not replaced)`);
            const fh = await dir.getFileHandle(name, { create: true });
            const ws = await fh.createWritable();
            await ws.write(blob);
            await ws.close();
            return `${dir.name}/${name}`;
          };
          w.shown = (n) => (full ? History.joinPath(full, [n.slice(dir.name.length + 1)]) : n);
          return w;
        }
        const shareable = (IS_IPAD || /iPhone|iPod/.test(navigator.userAgent)) && navigator.canShare;
        if (shareable) {
          const files = [];
          const w = async (name, blob) => (files.push(new File([blob], name, { type: blob.type || "application/octet-stream" })), name);
          w.finish = async () => {
            if (navigator.canShare({ files })) await navigator.share({ files, title: files[0] ? files[0].name : "MARVIN" });
            else for (const f of files) downloadBlob(f, f.name);
          };
          w.place = "the share sheet";
          return w;
        }
        let delay = 0;
        const dl = async (name, blob) => {
          setTimeout(() => downloadBlob(blob, name), delay);
          delay += 400;
          return name;
        };
        dl.place = History.DOWNLOADS_PLACE;
        return dl;
      }
      // "in C:\…\moved\: a.nii.gz, a.xfm" when all files share a known folder, else the names and the place
      function describeWritten(write, written) {
        const shown = written.map((n) => (write.shown ? write.shown(n) : n));
        const m = /^(.*[\\/])[^\\/]+$/.exec(shown[0] || "");
        const dir = m && shown.every((x) => x.startsWith(m[1])) ? m[1] : "";
        return dir ? `in ${dir}: ${shown.map((x) => x.slice(dir.length)).join(", ")}` : `${shown.join(", ")}${write.place ? ` to ${write.place}` : ""}`;
      }
      async function runSaveMoved() {
        const u = saveMovedUI,
          L = u.L,
          R = u.ref;
        if (!L || !L.data || u.busy) return;
        if (u.mode === "ref" && !R) return showToast("Choose a reference volume, or save on its own grid");
        const name = String(u.name || movedOutName(u)).trim().replace(/[\\/:*?"<>|]+/g, "_");
        const fmt = (/\.(mnc|nii)(\.gz)?$/i.exec(name) || [null, u.format.replace(/\.gz$/, ""), u.format.endsWith(".gz") ? ".gz" : ""]).slice(1);
        const outName = /\.(mnc|nii)(\.gz)?$/i.test(name) ? name : `${name}.${u.format}`;
        const stem = outName.replace(/\.(nii|mnc)(\.gz)?$/i, "");
        u.busy = true;
        renderSaveMovedDialog();
        try {
          const write = await movedWriter(u.dest);
          closeModal("saveMovedModal");
          showToast(`Writing ${outName}…`);
          await yieldToUI();
          const spec = movedSpec(u);
          const blob = await specToBlob(spec, fmt[0].toLowerCase(), !!fmt[1]);
          const M = movedMatrix(u);
          const written = [await write(outName, blob)];
          const xfmFiles = [];
          for (const k of Object.keys(XFM_FORMATS)) {
            if (!u.kinds[k] || (k === "fsl" && !R)) continue;
            const xn = `${stem}${k === "itk" ? "_itk" : ""}${XFM_FORMATS[k].ext}`;
            written.push(await write(xn, new Blob([alignTransformText(L, R, k)], { type: "text/plain" })));
            xfmFiles.push(xn);
          }
          const fg = fileGridOf(L);
          const record = {
            tool: `MARVIN ${APP_VERSION}`,
            date: new Date().toISOString(),
            operation: "save moved volume",
            mode: { ref: "resampled onto the reference grid", own: "resampled on its own grid", header: "header only (voxels unchanged)" }[u.mode],
            source: { name: L.name, file: L.fileName, dims: fg.dims, voxel_to_world: fg.A, kind: L.kind === "labels" ? "labels" : L.compact ? "volume (8-bit compact)" : "volume", original_file_changed: false },
            reference: R ? { name: R.name, file: R.fileName, ...(({ dims, A }) => ({ dims, voxel_to_world: A }))(fileGridOf(R)) } : "world (file coordinates)",
            transform_moving_to_reference_world: M,
            transform_origin: L.xfm.source || "hand alignment",
            adjustment_parameters: { ...L.xfm.p, centre_mm: L.xfm.c },
            sampling: u.mode === "header" ? "none" : L.kind === "labels" || u.interp === "nearest" ? "nearest neighbour" : "trilinear",
            output: outName,
            output_dims: spec.dims,
            output_voxel_to_world: spec.A,
            transform_files: xfmFiles,
            note: L.compact ? "8-bit compact source: intensities are quantised (256 levels)." : undefined,
          };
          if (u.kinds.json) written.push(await write(`${stem}.json`, new Blob([JSON.stringify(record, null, 2) + "\n"], { type: "application/json" })));
          if (write.finish) await write.finish();
          L.xfm.log.push({ at: record.date, what: `saved moved volume ${outName}`, matrix: M });
          History.logEvent({ type: "moved-volume-saved", layer: L.name, file: L.fileName, reference: R ? R.name : "world", mode: u.mode, output: outName, files: written, matrix: M });
          // (v5.0d, WP1b: after "Header only" of a volume with label files whose transform differs from
          // its own, the message offers to give them its transform, so that they can be written the same way)
          showToast(`Saved ${describeWritten(write, written)} (${fmtBytes(blob.size)}); the file of ${fileTag(L)} is unchanged`, { action: u.mode === "header" ? labelGiveOffer(L) : undefined });
          saveMovedUI.lastWritten = { names: written, shown: written.map((n) => (write.shown ? write.shown(n) : n)), record };
        } catch (err) {
          if (err && err.name === "AbortError") showToast("Not saved (no folder chosen)");
          else {
            console.error(err);
            showToast(`Not saved: ${err.message}`);
          }
        } finally {
          u.busy = false;
        }
      }
      async function saveMovedLoadBrowse(dirPath = "") {
        const box = document.getElementById("saveMovedBrowseBox");
        if (!box || typeof launcherBrowse !== "function") return;
        const res = await launcherBrowse(dirPath);
        if (!res || !res.ok) {
          box.innerHTML = `<div class="dp-ss-status dp-ss-err">${escapeHtml((res && res.text) || "Cannot list folder")}</div>`;
          return;
        }
        const curDir = res.dir || "";
        const roots = Array.isArray(res.roots) ? res.roots : [];
        const entries = Array.isArray(res.entries) ? res.entries.filter((e) => e.is_dir) : [];
        const rootChips = roots
          .map((r) => `<button type="button" class="dp-ss-chip ${r === curDir ? "dp-on" : ""}" data-sm-bdir="${escapeHtml(r)}">${escapeHtml(r)}</button>`)
          .join("");
        const upBtn = res.parent
          ? `<button type="button" class="dp-ss-bitem" data-sm-bdir="${escapeHtml(res.parent)}">↑ Parent folder</button>`
          : "";
        const subItems = entries
          .map((e) => `<button type="button" class="dp-ss-bitem" data-sm-bdir="${escapeHtml(e.path)}">▸ ${escapeHtml(e.name)}/</button>`)
          .join("");
        const useCurrent = curDir
          ? `<button type="button" class="dp-tb dp-vc-primary" data-sm-pickdir="${escapeHtml(curDir)}">Use this folder</button>`
          : "";
        box.innerHTML = `
          <div class="dp-ss-bhead">
            <span class="font-mono-tech truncate">${escapeHtml(curDir || "Choose an allowed root folder")}</span>
            ${useCurrent}
          </div>
          ${rootChips ? `<div class="dp-ss-chips">${rootChips}</div>` : ""}
          <div class="dp-ss-blist">${upBtn}${subItems || (curDir ? '<div class="text-fs10 text-slate-400 px-2 py-1">No subfolders here.</div>' : "")}</div>`;
      }
      function bindSaveMovedDialog() {
        const body = document.getElementById("saveMovedModalBody");
        if (!body) return;
        const u = saveMovedUI;
        body.addEventListener("change", (e) => {
          const t = e.target,
            m = t.dataset.m;
          if (m === "mode") u.mode = t.value;
          else if (m === "ref") {
            u.ref = t.value ? findLayer(Number(t.value)) : null;
            if (!u.ref && u.mode === "ref") u.mode = "own";
          } else if (m === "interp") u.interp = t.value;
          else if (m === "format") {
            u.format = t.value;
            if (u.nameEdited) u.name = u.name.replace(/\.(nii|mnc)(\.gz)?$/i, "") + `.${u.format}`;
          } else if (m === "dest") u.dest = t.value;
          else if (m === "kind") u.kinds[t.value] = t.checked;
          else if (m === "name") return;
          renderSaveMovedDialog();
        });
        body.addEventListener("input", (e) => {
          if (e.target.dataset.m === "name") {
            u.name = e.target.value;
            u.nameEdited = true;
          } else if (e.target.dataset.m === "launcherDir") {
            u.launcherDir = e.target.value;
          }
        });
        body.addEventListener("click", (e) => {
          const bdir = e.target.closest("[data-sm-bdir]");
          if (bdir) return saveMovedLoadBrowse(bdir.dataset.smBdir);
          const pick = e.target.closest("[data-sm-pickdir]");
          if (pick) {
            u.launcherDir = pick.dataset.smPickdir;
            u.browseOpen = false;
            renderSaveMovedDialog();
            return;
          }
          const t = e.target.closest("[data-m]");
          if (!t || t.tagName === "INPUT" || t.tagName === "SELECT") return;
          if (t.dataset.m === "cancel") {
            u.browseOpen = false;
            closeModal("saveMovedModal");
          } else if (t.dataset.m === "go") runSaveMoved();
          else if (t.dataset.m === "browseDir") {
            u.browseOpen = !u.browseOpen;
            renderSaveMovedDialog();
            if (u.browseOpen) saveMovedLoadBrowse(u.launcherDir || "");
          }
        });
      }

      // ---------- resample & save (with a provenance sidecar) ----------
      const resampleUI = { src: null, target: null, interp: "linear", format: "nii.gz", sidecar: true };
      function segmentationPseudoLayer() {
        if (!labelVolume || !anchorLayer) return null;
        return {
          id: "seg",
          kind: "labels",
          name: History.segmentationName() || "segmentation",
          fileName: `${History.segmentationName() || "segmentation"}.nii.gz`,
          dims: [NX, NY, NZ],
          A: anchorLayer.A,
          T: anchorLayer.T,
          data: labelVolume,
          meta: anchorLayer.meta,
        };
      }
      function openResampleDialog(L = selectedLayer) {
        resampleUI.src = L || selectedLayer;
        const vols = volumeLayers();
        resampleUI.target = vols.find((x) => x !== resampleUI.src && m4IsIdentity(x.T, 1e-9)) || vols.find((x) => x !== resampleUI.src) || anchorLayer;
        // v5.0d (stage D, WP5): a warped layer is offered the grid of its warp's target first (the grid
        // its spline starts from, as in mincresample -like <target>)
        const warp = resampleUI.src && typeof warpOfPlaced === "function" ? warpOfPlaced(resampleUI.src) : null;
        if (warp && warpTarget(warp) !== resampleUI.src) resampleUI.target = warpTarget(warp);
        resampleUI.interp = resampleUI.src && resampleUI.src.kind === "labels" ? "nearest" : "linear";
        openModal("resampleModal");
        renderResampleDialog();
      }
      function resampleSources() {
        const seg = segmentationPseudoLayer();
        return [...layers, ...(seg ? [seg] : [])];
      }
      function renderResampleDialog() {
        const body = document.getElementById("resampleModalBody");
        if (!body) return;
        const S = resampleUI.src,
          G = resampleUI.target;
        const srcs = resampleSources();
        const isLabel = S && S.kind === "labels";
        const out = S && G
          ? (typeof regPairBaseName === "function"
            ? `${regPairBaseName(S, G)}_resampled.${resampleUI.format}`
            : `${fileBase(S.fileName || S.name)}_in_${fileBase(G.fileName || G.name)}.${resampleUI.format}`)
          : "";
        const M = S && G ? m4Mul(m4Inv(S.A), m4Inv(S.T), G.T, G.A) : null;
        // v5.0d (stage D, WP5): the source is drawn through a thin-plate spline (resampleSpec follows it)
        const warp = S && typeof warpOfPlaced === "function" ? warpOfPlaced(S) : null;
        body.innerHTML = `
          <p class="text-fs11 text-slate-400">Writes a new file: the source layer with its current transform, sampled on every voxel of the target grid. The target's header (dimensions, voxel size, orientation) is copied. The source file is not changed.</p>
          <div class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 items-center">
            <span class="text-slate-400">Source</span><select class="dp-input" data-r="src">${srcs.map((x) => `<option value="${x.id}"${x === S ? " selected" : ""}>${escapeHtml(fileTag(x))}${x.id === "seg" ? " (segmentation)" : ""}</option>`).join("")}</select>
            <span class="text-slate-400">Target grid</span><select class="dp-input" data-r="target">${layers.map((x) => `<option value="${x.id}"${x === G ? " selected" : ""}>${escapeHtml(fileTag(x))} (${x.dims.join("×")})</option>`).join("")}</select>
            <span class="text-slate-400">Sampling</span><select class="dp-input" data-r="interp" ${isLabel ? "disabled" : ""}><option value="linear"${!isLabel && resampleUI.interp === "linear" ? " selected" : ""}>trilinear</option><option value="nearest"${isLabel || resampleUI.interp === "nearest" ? " selected" : ""}>nearest neighbour${isLabel ? " (labels)" : ""}</option></select>
            <span class="text-slate-400">Format</span><select class="dp-input" data-r="format">${["nii.gz", "nii", "mnc", "mnc.gz"].map((f) => `<option value="${f}"${f === resampleUI.format ? " selected" : ""}>.${f}</option>`).join("")}</select>
            <span class="text-slate-400">Output</span><span class="font-mono-tech text-fs11 text-slate-200 break-all">${escapeHtml(out)}</span>
          </div>
          <label class="flex items-center gap-2 text-fs11"><input type="checkbox" data-r="sidecar" ${resampleUI.sidecar ? "checked" : ""}/> also save <code>${escapeHtml(out.replace(/\.(nii|mnc)(\.gz)?$/, ""))}.json</code> (what was done: source, target, matrix, sampling, date)</label>
          ${
            warp
              ? `<div class="text-fs10 text-slate-500" data-r-warp>${escapeHtml(fileTag(S))} is drawn through a thin-plate spline (${escapeHtml(warp.source)}): every target voxel is sampled at f(its point in the world of ${escapeHtml(fileTag(warpTarget(warp)))}), as mincresample -transformation &lt;the saved .xfm&gt; does</div>`
              : M
                ? `<div class="text-fs10 text-slate-500">voxel(target) → voxel(source): ${escapeHtml(m4Describe(m4Mul(m4Inv(S.T), G.T)).text)}</div>`
                : ""
          }
          ${S === G ? '<div class="text-amber-300 text-fs11">Source and target are the same layer.</div>' : ""}
          <div class="flex justify-end gap-2"><button type="button" class="dp-btn" data-r="cancel">Cancel</button>
            <button type="button" class="dp-btn dp-btn-primary" data-r="go" ${S && G && S !== G ? "" : "disabled"}>Resample & save</button></div>`;
      }
      async function runResample() {
        const S = resampleUI.src,
          G = resampleUI.target;
        if (!S || !G || !S.data) return;
        const nearest = S.kind === "labels" || resampleUI.interp === "nearest";
        const fmt = resampleUI.format;
        const out = typeof regPairBaseName === "function"
          ? `${regPairBaseName(S, G)}_resampled.${fmt}`
          : `${fileBase(S.fileName || S.name)}_in_${fileBase(G.fileName || G.name)}.${fmt}`;
        closeModal("resampleModal");
        showToast(`Resampling ${fileTag(S)} onto ${fileTag(G)}…`);
        await yieldToUI();
        try {
          const warpS = typeof warpOfPlaced === "function" ? warpOfPlaced(S) : null;
          const spec = resampleSpec(S, G, nearest ? "nearest" : "linear");
          const blob = await specToBlob(spec, fmt.startsWith("mnc") ? "mnc" : "nii", fmt.endsWith(".gz"));
          const M = m4Mul(m4Inv(S.T), G.T);
          const record = {
            tool: `MARVIN ${APP_VERSION}`,
            date: new Date().toISOString(),
            operation: "resample",
            source: { name: S.name, file: S.fileName, dims: S.dims, kind: S.kind === "labels" ? "labels" : S.compact ? "volume (8-bit compact)" : "volume" },
            target_grid: { name: G.name, file: G.fileName, ...(({ dims, A }) => ({ dims, voxel_to_world: A }))(fileGridOf(G)) },
            sampling: nearest ? "nearest neighbour" : "trilinear",
            outside_value: S.kind === "labels" ? 0 : "0 (NaN inside MARVIN)",
            world_target_to_world_source: m4Inv(M),
            source_transform_to_target_world: M,
            source_transform_origin: S.xfm ? S.xfm.source || "hand alignment" : "segmentation on the view grid",
            // v5.0d (stage D, WP5): the spline the voxels were sampled through (the 4 × 4 matrices above
            // were not used then)
            thin_plate_spline: warpS
              ? { source: warpS.source, points: warpS.tps.n, from_world_of: warpTarget(warpS).name, note: "every target voxel was sampled at f(its point in that world); the matrices above were not used" }
              : undefined,
            output: out,
            note: S.compact ? "The source was loaded in 8-bit compact mode: intensities are quantised (256 levels between the stored percentiles)." : undefined,
          };
          const side = new Blob([JSON.stringify(record, null, 2) + "\n"], { type: "application/json" });
          const sideName = out.replace(/\.(nii|mnc)(\.gz)?$/, "") + ".json";
          const defaultDir = typeof safeSaveParentDir === "function" ? safeSaveParentDir(S.givenPath || "") : "";
          const res = await safeSaveFile(blob, out, {
            title: "Resample & save volume",
            defaultDir,
            projectSubdir: "resampled",
            extraFiles: resampleUI.sidecar ? [{ name: sideName, blob: side }] : [],
          });
          if (!res || res.cancelled) return;
          if (res.method === "test-stub") {
            let where = `downloaded to ${History.DOWNLOADS_PLACE}`;
            if (History.folderInfo().active) {
              await History.writeProjectFile(`resampled/${out}`, blob);
              if (resampleUI.sidecar) await History.writeProjectFile(`resampled/${sideName}`, side);
              where = `saved in ${History.projectPath("resampled", true)} and downloaded to ${History.DOWNLOADS_PLACE}`;
            }
            showToast(`${out} ${where} (${fmtBytes(blob.size)})`);
          }
          History.logEvent({ type: "resample", source: S.name, target: G.name, sampling: record.sampling, output: res.name || out, matrix: M });
        } catch (err) {
          console.error(err);
          showToast(`Resample failed: ${err.message}`);
        }
      }
      function bindResampleDialog() {
        const body = document.getElementById("resampleModalBody");
        if (!body) return;
        body.addEventListener("change", (e) => {
          const t = e.target,
            r = t.dataset.r;
          if (r === "src") resampleUI.src = resampleSources().find((x) => String(x.id) === t.value) || null;
          else if (r === "target") resampleUI.target = findLayer(Number(t.value));
          else if (r === "interp") resampleUI.interp = t.value;
          else if (r === "format") resampleUI.format = t.value;
          else if (r === "sidecar") resampleUI.sidecar = t.checked;
          if (r === "src" && resampleUI.src && resampleUI.src.kind === "labels") resampleUI.interp = "nearest";
          renderResampleDialog();
        });
        body.addEventListener("click", (e) => {
          const t = e.target.closest("[data-r]");
          if (!t) return;
          if (t.dataset.r === "cancel") closeModal("resampleModal");
          else if (t.dataset.r === "go") runResample();
        });
      }
