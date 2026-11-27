      /*************************************************************************
       * 26b. WARPED LAYERS (v5.0d, stage D, WP5, decision D4 "full"): a volume drawn through a
       *      thin-plate spline (register's sixth transform type, tagtoxfm -tps)
       *************************************************************************/
      // A warp is set on the MOVING volume of a landmark pair (Apply with the type "Thin-plate
      // spline", 25_landmarks.js) or read from a spline .xfm file (loadTransformFile, 14_align.js):
      //   L.warp = { kind: "tps", tps, targetId, follow, source, seq }
      //     tps       the spline of lmFitTps (22_lm_math.js): f maps the TARGET's file world to L's file
      //               world (mm), f(target landmark) = moving landmark exactly
      //     targetId  the id of the target layer: f starts from its file world
      //     follow    true after Apply from the landmarks: f is fitted again whenever the landmarks of
      //               that pair change (warpFollowLandmarks, "live"); false for a spline read from a file
      //     source    the text of the Transform base ("landmarks: Thin-plate spline, 33 points", a file name)
      //     seq       a number that changes with every new spline (the key of the slice cache below)
      // While a warp is set, L is drawn and read through it everywhere it is drawn with its own
      // placement (Display, Merged of Register, Resample & save): for a voxel ijk of the space,
      //     x  = P · ijk                    the world point of that voxel (P = the space's voxel -> world)
      //     xt = inverse(T_target) · x      the same point in the target's file world
      //     y  = f(xt)                      the point of L's file world that belongs there
      //     q  = inverse(A_L) · y           the fractional voxel of L (sampled nearest or trilinear)
      // A map { warp, pre = inverse(T_target) · P, post = inverse(A_L) } carries this for one space
      // (warpMap). The layer's 4 × 4 transform is kept, but not used while the warp is on: a change of
      // the transform (a slider, a drag, Apply of a linear fit, a loaded matrix) replaces the warp
      // (alignPushUndo, 14_align.js, removes it after saving the step, so Undo brings it back).
      // No inverse of f is ever needed for drawing: resampling the moving volume onto the target's
      // grid samples it at f(target point), as mincresample does with the .xfm (Invert_Flag = True).
      // Label files: a label file sits on its host volume (24_register.js). Where it is drawn with its
      // host's placement (always in Merged, in Display while the two have the same transform) it is
      // drawn through its host's warp, with nearest neighbour.
      // Not warped: the moving volume's own Register column (it shows the file's own voxels), and the
      // 3D view, whose slice planes are wire rectangles (build3DSlicePlanes, 01d_scene3d.js), not
      // pictures of the slices. Projects do not store warps in 5.0d (the .tag and .xfm files are the
      // record; landmarks are not in project.json either).

      // The reason why "Fine-tune by hand" and "Save moved volume…" cannot be used on a warped layer
      // (plan WP5 step 4)
      const WARP_NO_HEADER_TEXT = "a non-linear warp cannot be written into a file header; use Resample & save";
      // counts the splines made in this page (warp.seq)
      let warpSeq = 0;

      // ---------- which warp applies ----------
      // The warp of layer L when it can be used (its target is open), else null
      function layerWarp(L) {
        const w = L && L.warp;
        if (!w || w.kind !== "tps" || !w.tps || !w.tps.ok) return null;
        return warpTarget(w) ? w : null;
      }
      // the target layer of a warp (null when it was closed)
      function warpTarget(w) {
        return (w && layers.find((x) => x.id === w.targetId)) || null;
      }
      // The warp that moves X where X is drawn with its own placement (Display, Resample & save):
      //   a volume: its own warp;
      //   a label file: its host's warp while the two have the same transform (labelHostMismatch of
      //   24_register.js is false: then Display shows the label file on its host)
      function warpOfPlaced(X) {
        if (!X) return null;
        if (X.kind !== "labels") return layerWarp(X);
        const host = typeof labelHost === "function" ? labelHost(X) : null;
        if (!host || labelHostMismatch(X)) return null;
        return layerWarp(host);
      }
      // A new warp object (the seq of a new spline)
      function warpNew(tps, target, follow, source) {
        return { kind: "tps", tps, targetId: target.id, follow, source, seq: ++warpSeq };
      }
      // A copy for the step record (27_record.js): the fields that define the warp, no cached evaluator.
      // The spline object itself is shared: it is never changed in place (a new fit is a new object).
      function warpCopy(w) {
        return w ? { kind: w.kind, tps: w.tps, targetId: w.targetId, follow: w.follow, source: w.source, seq: w.seq } : null;
      }
      // true when two splines are the same function (the same landmarks and weights, to 1e-12)
      function warpSameTps(a, b) {
        if (!a || !b || a.n !== b.n) return false;
        const close = (x, y) => Math.abs(x - y) <= 1e-12 * (1 + Math.abs(x) + Math.abs(y));
        for (let i = 0; i < a.n; i++) for (let d = 0; d < 3; d++) if (!close(a.points[i][d], b.points[i][d])) return false;
        for (let r = 0; r < a.n + 4; r++) for (let d = 0; d < 3; d++) if (!close(a.weights[r][d], b.weights[r][d])) return false;
        return true;
      }

      // ---------- the mapping of one space ----------
      // The fast evaluator of the warp's spline (lmTpsMakeEvaluator, 22_lm_math.js: (x, y, z, out) ->
      // out = f([x, y, z]), nothing allocated per call), made once per spline and kept on the warp
      function warpEvaluator(w) {
        if (!w.ev || w.evTps !== w.tps) {
          w.ev = lmTpsMakeEvaluator(w.tps);
          w.evTps = w.tps;
        }
        return w.ev;
      }
      // The map of a warped layer in one space (what drawVolumeLayer, labelSliceIds and layerVoxelOf
      // of 12_layers.js read from a layer's geometry as `warpMap`):
      //   pre  = space voxel -> the warp target's file world (4 × 4)
      //   post = the drawn layer's file world -> its voxels (4 × 4)
      //   key  = the two matrices as text (with warp.seq: the key of the slice cache)
      // The spline is read from the warp when it is used, so a map stays right when the warp is
      // fitted again (live) before the map is made again.
      function warpMap(w, pre, post) {
        const key = [...pre.slice(0, 3), ...post.slice(0, 3)].map((r) => r.join(",")).join(";");
        return { warp: w, pre, post, key };
      }
      // The map of X in the Display (main) space, or null: P = the view grid's voxel -> world
      // (anchorToWorld), so pre = inverse(T_target) · P (called by updateLayerMatrices)
      function warpMapInMain(X, P) {
        const w = warpOfPlaced(X);
        if (!w) return null;
        try {
          return warpMap(w, m4Mul(m4Inv(warpTarget(w).T || m4Identity()), P), m4Inv(X.A));
        } catch (err) {
          return null;
        }
      }
      // The fractional voxel of the drawn layer for voxel ijk of the space (one point; the readouts,
      // layerVoxelOf): post · f(pre · ijk)
      function warpVoxelOf(map, ijk) {
        const out = new Float64Array(3);
        const x = m4Apply(map.pre, ijk);
        warpEvaluator(map.warp)(x[0], x[1], x[2], out);
        return m4Apply(map.post, [out[0], out[1], out[2]]);
      }

      // ---------- one slice ----------
      // The fractional voxels of the drawn layer for every pixel of one slice picture, kept for the
      // next redraw of the same slice (a change of colours, of the blend, the pointer): a Float64Array
      // of 3 · W · H numbers, (x, y, z) of pixel p = u + r · W at 3p, 3p + 1, 3p + 2.
      // The pixel (u, r) of slice s of view axis `axis` is the space voxel p0 + u · eu + r · er
      // (slicePlane, 12_layers.js), so its world point pre · voxel is w0 + u · wu + r · wr: the warp
      // costs one evaluation of f per pixel (n square roots for n landmarks), nothing else.
      // DEBUG CHECK: for an identity spline (f(x) = x) and pre = A_target, post = inverse(A_L), the
      // voxels equal those of the stepping branch of drawVolumeLayer with M = inverse(A_L) · A_target.
      const WARP_CACHE_MAX = 9; // three views of three spaces
      const warpSliceCache = new Map();
      function warpSliceVoxels(map, axis, s, W, H) {
        const key = `${map.warp.seq}|${map.key}|${axis}|${s}|${W}|${H}`;
        const kept = warpSliceCache.get(key);
        if (kept) return kept;
        const [p0, eu, er] = slicePlane(axis, s, H);
        const A = map.pre,
          B = map.post;
        // the linear part of pre applied to a direction (no shift)
        const lin = (e) => [0, 1, 2].map((r) => A[r][0] * e[0] + A[r][1] * e[1] + A[r][2] * e[2]);
        const w0 = m4Apply(A, p0),
          wu = lin(eu),
          wr = lin(er);
        const evaluate = warpEvaluator(map.warp);
        const y = new Float64Array(3);
        const vox = new Float64Array(3 * W * H);
        for (let r = 0, p = 0; r < H; r++) {
          let x0 = w0[0] + r * wr[0],
            x1 = w0[1] + r * wr[1],
            x2 = w0[2] + r * wr[2];
          for (let u = 0; u < W; u++, p += 3, x0 += wu[0], x1 += wu[1], x2 += wu[2]) {
            evaluate(x0, x1, x2, y);
            vox[p] = B[0][0] * y[0] + B[0][1] * y[1] + B[0][2] * y[2] + B[0][3];
            vox[p + 1] = B[1][0] * y[0] + B[1][1] * y[1] + B[1][2] * y[2] + B[1][3];
            vox[p + 2] = B[2][0] * y[0] + B[2][1] * y[1] + B[2][2] * y[2] + B[2][3];
          }
        }
        // the oldest entry goes when the cache is full (a Map keeps the order of insertion)
        if (warpSliceCache.size >= WARP_CACHE_MAX) warpSliceCache.delete(warpSliceCache.keys().next().value);
        warpSliceCache.set(key, vox);
        return vox;
      }
      // The stored value of layer L at fractional voxel (x, y, z), or null outside the file (the same
      // edges, nearest rounding and trilinear arithmetic as the stepping branch of drawVolumeLayer;
      // `scale` is applied by the caller). A coordinate that is not a number counts as outside.
      function warpSampleAt(L, x, y, z, linear) {
        const [nx, ny, nz] = L.dims,
          nxy = nx * ny;
        if (!(x >= -0.5 && y >= -0.5 && z >= -0.5 && x < nx - 0.5 && y < ny - 0.5 && z < nz - 0.5)) return null;
        const D = L.data,
          nm = L.nanMask;
        const at = (idx) => (nm && (nm[idx >> 3] & (1 << (idx & 7))) ? NaN : D[idx]);
        if (!linear) return at(((x + 0.5) | 0) + ((y + 0.5) | 0) * nx + ((z + 0.5) | 0) * nxy);
        const xc = x < 0 ? 0 : x > nx - 1 ? nx - 1 : x,
          yc = y < 0 ? 0 : y > ny - 1 ? ny - 1 : y,
          zc = z < 0 ? 0 : z > nz - 1 ? nz - 1 : z;
        const x0 = xc | 0,
          y0 = yc | 0,
          z0 = zc | 0;
        const fx = xc - x0,
          fy = yc - y0,
          fz = zc - z0;
        const dx = x0 < nx - 1 ? 1 : 0,
          dy = y0 < ny - 1 ? nx : 0,
          dz = z0 < nz - 1 ? nxy : 0;
        const b = x0 + y0 * nx + z0 * nxy;
        const c000 = at(b),
          c100 = at(b + dx),
          c010 = at(b + dy),
          c110 = at(b + dy + dx),
          c001 = at(b + dz),
          c101 = at(b + dz + dx),
          c011 = at(b + dz + dy),
          c111 = at(b + dz + dy + dx);
        const v00 = c000 + (c100 - c000) * fx,
          v10 = c010 + (c110 - c010) * fx,
          v01 = c001 + (c101 - c001) * fx,
          v11 = c011 + (c111 - c011) * fx;
        const v0 = v00 + (v10 - v00) * fy,
          v1 = v01 + (v11 - v01) * fy;
        const res = v0 + (v1 - v0) * fz;
        if (res === res) return res;
        // MARVIN 1.2: NaN-safe trilinear fallback — if the nearest voxel is NaN return NaN,
        // otherwise average only the finite corners so valid brain edges stay crisp.
        const ni = ((x + 0.5) | 0) + ((y + 0.5) | 0) * nx + ((z + 0.5) | 0) * nxy;
        if (at(ni) !== at(ni)) return NaN;
        const wx0 = 1 - fx,
          wy0 = 1 - fy,
          wz0 = 1 - fz;
        const vals = [c000, c100, c010, c110, c001, c101, c011, c111];
        const wts = [wx0 * wy0 * wz0, fx * wy0 * wz0, wx0 * fy * wz0, fx * fy * wz0, wx0 * wy0 * fz, fx * wy0 * fz, wx0 * fy * fz, fx * fy * fz];
        let sum = 0,
          wsum = 0;
        for (let m = 0; m < 8; m++) {
          if (vals[m] === vals[m]) {
            sum += vals[m] * wts[m];
            wsum += wts[m];
          }
        }
        return wsum > 0 ? sum / wsum : NaN;
      }

      // ---------- the inverse at one point (the green landmark dots of Merged) ----------
      // The target file-world point t with f(t) = p (a point of the moving file world), or null.
      // f is the affine part a0 + A·t plus a smooth bend, so t_{k+1} = t_k + inverse(A) · (p − f(t_k)),
      // started at inverse(A) · (p − a0), converges when the bend is gentle (as for landmarks of
      // the same anatomy); 60 steps at most, 1e-6 mm. Only for drawing points: never for pictures.
      function warpInverseAt(w, p) {
        const W = w.tps.weights,
          n = w.tps.n;
        // A[v][d] = the coefficient of input d in output v (weights row n + 1 + d, column v)
        const A = [0, 1, 2].map((v) => [W[n + 1][v], W[n + 2][v], W[n + 3][v]]);
        let Ai;
        try {
          Ai = m4Inv([[...A[0], 0], [...A[1], 0], [...A[2], 0], [0, 0, 0, 1]]);
        } catch (err) {
          return null;
        }
        const solve = (r) => [0, 1, 2].map((i) => Ai[i][0] * r[0] + Ai[i][1] * r[1] + Ai[i][2] * r[2]);
        let t = solve([p[0] - W[n][0], p[1] - W[n][1], p[2] - W[n][2]]);
        const evaluate = warpEvaluator(w);
        const y = new Float64Array(3);
        for (let k = 0; k < 60; k++) {
          evaluate(t[0], t[1], t[2], y);
          const r = [p[0] - y[0], p[1] - y[1], p[2] - y[2]];
          if (Math.hypot(r[0], r[1], r[2]) < 1e-6) return t;
          const step = solve(r);
          t = [t[0] + step[0], t[1] + step[1], t[2] + step[2]];
        }
        return null;
      }

      // ---------- setting, following, removing ----------
      // Sets warp w on L as one step of the step record (Undo takes it back). `what` is the step's text.
      // The linear transform of L is not changed (kept for when the warp is removed).
      function warpSet(L, w, what) {
        // the kind starts with "warp ": alignPushUndo keeps the warp of the saved state, and a time
        // in it means that it never merges with an earlier step
        alignPushUndo(L, `warp ${performance.now()}`, what);
        L.warp = w;
        L.xfm.lastWhat = null;
        warpChanged(L);
      }
      // "Remove the warp" (the file's menu): one step; Undo brings it back
      function warpRemove(L) {
        if (!L || !L.warp) return;
        alignPushUndo(L, `warp ${performance.now()}`, `removed the warp (${L.warp.source || "thin-plate spline"})`);
        L.warp = null;
        L.xfm.lastWhat = null;
        warpChanged(L);
        showToast(`${fileTag(L)}: the warp was removed; it is drawn with its transform again. Undo brings the warp back.`);
      }
      // after a warp was set, removed, restored or fitted again: matrices, pictures, Files, panels
      function warpChanged(L) {
        updateLayerMatrices();
        markViewsDirty();
        renderLayersPanelSoon();
        if (typeof alignPanelRefresh === "function") alignPanelRefresh();
        if (typeof renderLandmarkPanel === "function") renderLandmarkPanel();
      }
      // Called by alignPushUndo (14_align.js) after it saved the step of a change of L's transform: a
      // transform change replaces the warp (the plan: the matrix is not used while the warp is on, so
      // a slider would seem to do nothing). Steps whose kind starts with "warp " set the warp themselves;
      // "bake " and "centre " steps keep the transform as it is (sliders back to zero, a new rotation
      // centre), so they keep the warp too.
      function warpDropForTransform(L, what) {
        const kind = String(what);
        if (!L.warp || kind.startsWith("warp ") || kind.startsWith("bake ") || kind.startsWith("centre ")) return;
        L.warp = null;
        updateLayerMatrices();
        renderLayersPanelSoon();
        showToast(`${fileTag(L)}: its warp was replaced by this change of its transform (Undo brings the warp back)`);
      }
      // Live (plan WP5 + MARVIN 1.5 multi-pair fix): every warp made by Apply from landmarks
      // (`follow = true`) is fitted again from the landmarks belonging to its OWN pair `(L, t)` —
      // using live `lmUI.list` when `(L, t)` is the active pair, or that pair's stored Registration
      // card landmarks when another pair is active, so switching pairs never breaks an existing warp.
      function warpFollowLandmarks() {
        let changed = false;
        const activeReg = typeof regObjActive === "function" ? regObjActive() : null;
        for (const L of layers) {
          const w = layerWarp(L);
          if (!w || !w.follow) continue;
          const t = warpTarget(w);
          if (!t) continue;
          let lmList = lmUI.list;
          if (typeof regObjFindPair === "function") {
            const pairReg = regObjFindPair(L.id, t.id);
            if (pairReg && pairReg !== activeReg && pairReg.landmarks && Array.isArray(pairReg.landmarks.list)) {
              lmList = pairReg.landmarks.list;
            }
          }
          const rows = [];
          for (const lm of lmList) {
            if (!lm || !lm.on || !lm.pts) continue;
            const p = lm.pts[L.id],
              q = lm.pts[t.id];
            if (p && q) rows.push({ lm, p, q });
          }
          const need = lmMinPoints("tps");
          const tps = rows.length >= need ? lmFitTps(rows.map((r) => r.q), rows.map((r) => r.p)) : { ok: false, reason: `needs ${need} pairs, there are ${rows.length}` };
          if (!tps.ok) {
            if (w.stale !== tps.reason) changed = true;
            w.stale = tps.reason;
            continue;
          }
          if (w.stale) changed = true;
          w.stale = "";
          if (warpSameTps(tps, w.tps)) continue;
          w.tps = tps;
          w.seq = ++warpSeq;
          w.source = `landmarks: ${LM_KIND_NAMES.tps}, ${tps.n} points`;
          changed = true;
        }
        if (changed) {
          updateLayerMatrices();
          markViewsDirty();
          renderLayersPanelSoon();
        }
        return changed;
      }
      // MARVIN 1.5: serialize / deserialize a thin-plate spline warp for disk history manifests & undo snapshots.
      function warpSerialize(w) {
        if (!w || !w.tps) return null;
        const t = warpTarget(w);
        return {
          targetId: w.targetId,
          targetName: t ? t.fileName || t.name : "",
          follow: !!w.follow,
          source: w.source || "",
          stale: w.stale || "",
          tps: {
            n: w.tps.n,
            points: w.tps.points.map((p) => p.slice()),
            weights: w.tps.weights.map((row) => row.slice()),
          },
        };
      }
      function warpDeserialize(doc, targetLayer) {
        if (!doc || !doc.tps || !targetLayer) return null;
        const pts = Array.isArray(doc.tps.points) ? doc.tps.points.map((p) => p.slice()) : [];
        const wts = Array.isArray(doc.tps.weights) ? doc.tps.weights.map((row) => row.slice()) : [];
        if (!pts.length || wts.length !== pts.length + 4) return null;
        const tps = { ok: true, n: pts.length, points: pts, weights: wts };
        const w = warpNew(tps, targetLayer, !!doc.follow, doc.source || `thin-plate spline (${pts.length} points)`);
        if (doc.stale) w.stale = String(doc.stale);
        return w;
      }
      // A spline .xfm file (Transform_Type = Thin_Plate_Spline_Transform, read by lmParseTpsXfm of
      // 22_lm_math.js) on layer L, relative to reference R: its Points are R's file world, so R
      // becomes the warp's target. The warp does not follow the landmarks (follow = false).
      function warpLoadXfmText(text, name, L, R) {
        if (!R || R === L) throw new Error("a thin-plate spline needs a reference volume (its Points are in the reference's world): choose one in the Transform section");
        const tps = lmParseTpsXfm(text);
        if (!tps.ok) throw new Error(tps.reason);
        warpSet(L, warpNew(tps, R, false, `${name} (thin-plate spline, ${tps.n} points)`), `loaded ${name} (thin-plate spline)`);
        return tps;
      }
      // true when the text is an MNI transform file holding a thin-plate spline
      function warpIsTpsXfmText(text) {
        return /Transform_Type\s*=\s*Thin_Plate_Spline_Transform\s*;/.test(text);
      }
      // A file was closed (removeLayer, 12_layers.js): the warps that start from its world cannot be
      // drawn any more and are dropped (a message names the layers); the step record forgets the
      // closed file's steps itself (recForgetLayer)
      function warpTargetClosed(R) {
        const hit = layers.filter((L) => L.warp && L.warp.targetId === R.id);
        for (const L of hit) L.warp = null;
        if (hit.length) showToast(`The warp of ${hit.map((L) => fileTag(L)).join(", ")} was removed: it started from ${fileTag(R)}, which was closed`);
      }
