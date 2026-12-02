      /*************************************************************************
       * 32. LABEL SURFACES: marching cubes in a worker, automatic update, export (plan 6.3, 6.4)
       *************************************************************************/
      // "+ Label surface" builds a smooth, closed surface of the active label: the surface at the half
      // level of the label's 0/1 mask (marching cubes, 30_mcubes.js), optionally after a light
      // Gaussian smoothing of the mask. The mask is taken on the main thread (about 0.1 s for a
      // 256³ volume); the surface is made in a background worker so the page stays usable.
      // Positions come back in voxel numbers of the segmentation grid and go into labelMeshesGroup,
      // whose matrix maps them to world mm (section 9).
      //
      // Each surface remembers a signature of its label (voxel count and a hash of the voxel numbers)
      // taken from the same labels it was built from. With the setting "3D surfaces: update with each
      // version" (default), every saved version (automatic or named) rebuilds the surfaces whose
      // "Auto-update" is on and whose label changed. "Only on request": surfaces change only with
      // Rebuild (Objects ▸ ⋯) or "+ Label surface".
      //
      // Export (Objects ▸ ⋯): world millimetres, where the surface is shown, as
      //   MNI .obj        (bicpl ASCII polygons; Display, brain-view, MINC tools),
      //   FreeSurfer      (binary triangle surface in surface RAS, with the footer that describes the
      //                    segmentation grid, so Freeview and nibabel place it in scanner RAS),
      //   STL             (binary; 3D printing, MeshLab).
      // Writers: surfWriteMniObj, surfWriteFreeSurfer, surfWriteStl in 31_surf_io.js.
      const meshUI = {
        worker: null, // the marching-cubes Worker (made on first use)
        workerFailed: false, // true: Workers cannot start here; surfaces are made on the main thread
        nextId: 1,
        pending: new Map(), // request id -> resolve(reply)
        latest: new Map(), // labelID -> id of its newest request (older replies are dropped)
        gen: 0, // workspace generation: a reply for a closed segmentation is dropped
        smoothChoices: [
          [0, "none"],
          [0.5, "light (σ 0.5 voxel)"],
          [1, "more (σ 1 voxel)"],
        ],
        // MARVIN 1.7: batch progress state for "+ All masks" (e.g. microSAM / multi-instance labels)
        batch: {
          running: false,
          cancel: false,
          done: 0,
          total: 0,
          built: 0,
          failed: 0,
          sourceName: "",
        },
      };

      function mcWorker() {
        if (meshUI.worker || meshUI.workerFailed) return meshUI.worker;
        try {
          const url = URL.createObjectURL(new Blob([mcWorkerSource()], { type: "text/javascript" }));
          const worker = new Worker(url);
          worker.onmessage = (e) => {
            const reply = e.data;
            const done = meshUI.pending.get(reply && reply.id);
            if (!done) return;
            meshUI.pending.delete(reply.id);
            done(reply);
          };
          worker.onerror = (e) => {
            console.error("Marching-cubes worker:", e.message || e);
            meshUI.workerFailed = true;
            meshUI.worker = null;
            for (const done of meshUI.pending.values()) done({ ok: false, error: "the background worker stopped" });
            meshUI.pending.clear();
          };
          meshUI.worker = worker;
        } catch (err) {
          console.error("Marching-cubes worker could not start:", err);
          meshUI.workerFailed = true;
        }
        return meshUI.worker;
      }
      // One worker request → Promise of its reply. Without a worker the same code runs here.
      function mcRequest(request) {
        const worker = mcWorker();
        if (!worker) {
          return new Promise((resolve) => setTimeout(() => mcWorkerHandleMessage(request, { postMessage: (reply) => resolve(reply) }), 0));
        }
        return new Promise((resolve) => {
          meshUI.pending.set(request.id, resolve);
          worker.postMessage(request, [request.mask.buffer]);
        });
      }

      // Signatures of labels: { count, hash } per label value, in one pass over the segmentation.
      // The hash mixes the voxel numbers, so a label that moved (same count) is seen as changed.
      function labelSignatures(ids) {
        const out = new Map();
        if (!labelVolume || !ids.length) return out;
        const slotOf = new Map();
        ids.forEach((id, n) => {
          slotOf.set(id, n);
          out.set(id, { count: 0, hash: 0 });
        });
        const counts = new Float64Array(ids.length),
          hashes = new Int32Array(ids.length);
        const small = Math.max(...ids) < 65536;
        const lookup = small ? new Int32Array(Math.max(...ids) + 1).fill(-1) : null;
        if (small) ids.forEach((id, n) => (lookup[id] = n));
        const L = labelVolume;
        for (let n = 0; n < L.length; n++) {
          const v = L[n];
          if (!v) continue;
          const s = small ? (v < lookup.length ? lookup[v] : -1) : slotOf.has(v) ? slotOf.get(v) : -1;
          if (s < 0) continue;
          counts[s]++;
          hashes[s] = (Math.imul(hashes[s], 31) + n + 1) | 0;
        }
        ids.forEach((id, n) => out.set(id, { count: counts[n], hash: hashes[n] }));
        return out;
      }
      const sameSignature = (a, b) => !!a && !!b && a.count === b.count && a.hash === b.hash;

      // Single O(N) scan over a 3D label volume collecting every unique non-zero label ID together
      // with its voxel count, position-sensitive hash (matching `labelSignatures`), and tight
      // inclusive bounding box `[i0, j0, k0, i1, j1, k1]`.
      // Passing precomputed bounding boxes to `mcExtractMask` lets MARVIN extract dozens or hundreds
      // of microSAM instance masks without rescanning the full 3D volume once per label.
      // DEBUG CHECK: Returns an array sorted ascending by `id`; empty array when `vol` is all zeros.
      function collectAllLabelStats(vol, dims) {
        if (!vol || !dims || dims.length !== 3) return [];
        const nx = dims[0],
          ny = dims[1],
          nz = dims[2];
        const byId = new Map();
        let n = 0;
        for (let k = 0; k < nz; k++) {
          for (let j = 0; j < ny; j++) {
            for (let i = 0; i < nx; i++, n++) {
              const v = vol[n];
              if (!v) continue;
              let rec = byId.get(v);
              if (!rec) {
                rec = { id: v, count: 1, hash: (n + 1) | 0, bbox: [i, j, k, i, j, k] };
                byId.set(v, rec);
              } else {
                rec.count++;
                rec.hash = (Math.imul(rec.hash, 31) + n + 1) | 0;
                const b = rec.bbox;
                if (i < b[0]) b[0] = i;
                if (i > b[3]) b[3] = i;
                if (j < b[1]) b[1] = j;
                if (j > b[4]) b[4] = j;
                if (k < b[2]) b[2] = k;
                if (k > b[5]) b[5] = k;
              }
            }
          }
        }
        return [...byId.values()].sort((a, b) => a.id - b.id);
      }

      // Resolve display `{ name, short, color }` for a label ID, supporting both the editable
      // segmentation table (`sourceLut == null`) and an open read-only label layer (`sourceLut`).
      function resolve3DLabelAppearance(labelID, sourceLut) {
        if (sourceLut && sourceLut.map) {
          const entry = sourceLut.map.get(labelID);
          if (entry) {
            return {
              name: entry.name || `Label ${labelID}`,
              short: entry.name ? String(entry.name).slice(0, 18) : `L${labelID}`,
              color: entry.color || autoLabelColor(labelID),
            };
          }
          return {
            name: `Label ${labelID}`,
            short: `L${labelID}`,
            color: autoLabelColor(labelID),
          };
        }
        return labelDef(labelID);
      }

      // Removes the 3D surface of one label (the label itself is not changed)
      function removeLabelMesh(labelID, skipDrawerRender = false) {
        const old = extractedLabelMeshes.get(labelID);
        if (!old) return;
        labelMeshesGroup.remove(old.mesh);
        old.mesh.geometry.dispose();
        old.mesh.material.dispose();
        extractedLabelMeshes.delete(labelID);
        meshUI.latest.delete(labelID);
        if (!skipDrawerRender) renderObjectDrawerList();
        request3D();
      }

      // Show or hide all currently extracted 3D label surfaces at once.
      function setAllLabelMeshesVisible(visible) {
        const vis = !!visible;
        for (const item of extractedLabelMeshes.values()) {
          if (item && item.mesh) item.mesh.visible = vis;
        }
        renderObjectDrawerList();
        request3D();
      }

      // Remove all extracted 3D label surfaces (does not modify the underlying segmentation voxels).
      function removeAllLabelMeshes(quiet = false) {
        if (meshUI.batch && meshUI.batch.running) meshUI.batch.cancel = true;
        const count = extractedLabelMeshes.size;
        for (const id of [...extractedLabelMeshes.keys()]) {
          removeLabelMesh(id, true);
        }
        renderObjectDrawerList();
        request3D();
        if (!quiet && count > 0) showToast(`Cleared ${count} 3D label surface${count === 1 ? "" : "s"}`);
      }

      // Cancel an in-progress "+ All masks" batch extraction cleanly after the active worker tile finishes.
      function cancelAllLabelSurfaces() {
        if (meshUI.batch && meshUI.batch.running) {
          meshUI.batch.cancel = true;
          renderMeshBatchStatus();
        }
      }

      // Render progress/cancel status for a running "+ All masks" extraction inside the Objects drawer.
      function renderMeshBatchStatus() {
        const el = document.getElementById("meshBatchStatus");
        if (!el) return;
        const b = meshUI.batch;
        if (!b || !b.running) {
          el.classList.add("hidden");
          el.innerHTML = "";
          return;
        }
        el.classList.remove("hidden");
        const pct = b.total > 0 ? Math.min(100, Math.round((b.done / b.total) * 100)) : 0;
        const msg = b.cancel
          ? `Stopping after ${b.done}/${b.total}…`
          : `Building 3D masks: ${b.done} / ${b.total} (${pct}%)`;
        el.innerHTML = `<div class="flex items-center justify-between gap-2 text-fs10">
          <span class="dp-proc-text-info truncate">${escapeHtml(msg)}</span>
          <button type="button" onclick="cancelAllLabelSurfaces()" class="dp-btn py-0 px-1.5 text-fs10">Cancel</button>
        </div>
        <div class="w-full h-1 rounded bg-slate-800 overflow-hidden mt-1">
          <div class="h-full bg-sky-400 transition-all" style="width:${pct}%"></div>
        </div>`;
      }

      // Smooth surface of one label, made in the worker.
      // opts: { smooth (σ in voxels; default: the surface's own, else 0), quiet (no toast),
      //         bbox (precomputed [i0, j0, k0, i1, j1, k1]), signature ({ count, hash }),
      //         sourceVol, sourceDims, sourceLut, sourceWorldMatrix, sourceLayerId,
      //         skipDrawerRender (defer Objects drawer DOM rebuild during batch runs) }.
      // Resolves to { triangles, step, stats } or false
      // (no voxels of this label, a newer request replaced this one, the segmentation closed, error).
      async function buildLabelSurface(labelID, opts = {}) {
        const old = extractedLabelMeshes.get(labelID);
        // When rebuilding an existing surface originally built from an open label layer, reuse that layer
        let srcLayer = null;
        if (!opts.sourceVol && old && old.sourceLayerId != null && typeof findLayer === "function") {
          const L = findLayer(old.sourceLayerId);
          if (L && L.kind === "labels" && L.data) srcLayer = L;
        }
        const srcVol = opts.sourceVol || (srcLayer ? srcLayer.data : labelVolume);
        const srcDims = opts.sourceDims || (srcLayer ? srcLayer.dims.slice() : [NX, NY, NZ]);
        const srcLut = opts.sourceLut !== undefined ? opts.sourceLut : srcLayer ? srcLayer.lut : null;
        const srcWorldMatrix = opts.sourceWorldMatrix || (srcLayer ? m4Mul(srcLayer.T, srcLayer.A) : null);
        const srcLayerId = opts.sourceLayerId != null ? opts.sourceLayerId : srcLayer ? srcLayer.id : null;
        const skipDrawer = !!opts.skipDrawerRender;
        if (!labelMeshesGroup || typeof THREE === "undefined" || !srcVol) return false;
        const smooth = opts.smooth != null ? opts.smooth : old && old.smooth != null ? old.smooth : 0;
        const signature = opts.signature || (srcVol === labelVolume ? labelSignatures([labelID]).get(labelID) : null);
        if (signature && !signature.count) {
          removeLabelMesh(labelID, skipDrawer);
          return false;
        }
        const extract = mcExtractMask(srcVol, srcDims, labelID, { smooth, bbox: opts.bbox || null });
        if (!extract.count) {
          removeLabelMesh(labelID, skipDrawer);
          return false;
        }
        const finalSignature = signature || { count: extract.count, hash: 0 };
        const id = meshUI.nextId++;
        const gen = meshUI.gen;
        meshUI.latest.set(labelID, id);
        if (old) old.building = true;
        if (!skipDrawer) renderObjectDrawerList();
        const reply = await mcRequest({
          id,
          mask: extract.mask,
          dims: extract.dims,
          origin: extract.origin,
          step: extract.step,
          smooth,
          level: 0.5,
          maxTriangles: IS_IPAD ? 1200000 : 3000000,
          coarsen: extract.coarsen,
        });
        if (gen !== meshUI.gen || meshUI.latest.get(labelID) !== id) return false; // replaced or closed
        meshUI.latest.delete(labelID);
        const now = extractedLabelMeshes.get(labelID);
        if (now) now.building = false;
        if (!reply.ok || !reply.indices || !reply.indices.length) {
          if (!opts.quiet) showToast(`The surface of label ${labelID} could not be made: ${reply.error || "no triangles"}`);
          if (!skipDrawer) renderObjectDrawerList();
          return false;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(reply.positions, 3));
        geo.setAttribute("normal", new THREE.BufferAttribute(reply.normals, 3));
        geo.setIndex(new THREE.BufferAttribute(reply.indices, 1));
        geo.computeBoundingSphere();
        const def = resolve3DLabelAppearance(labelID, srcLut);
        const mat = new THREE.MeshPhongMaterial({ color: new THREE.Color(def.color), shininess: 45, side: THREE.DoubleSide });
        const mesh = new THREE.Mesh(geo, mat);
        // When built from an external label layer whose voxel->world matrix differs from the
        // segmentation grid, apply the relative transform so vertices land at exact world mm.
        if (srcWorldMatrix) {
          const baseW = scene3DVoxelToWorld();
          const relM = m4Mul(m4Inv(baseW), srcWorldMatrix);
          if (!m4IsIdentity(relM, 1e-6)) {
            mesh.matrixAutoUpdate = false;
            mesh.matrix.copy(m4ToThree(relM));
            mesh.matrixWorldNeedsUpdate = true;
          }
        }
        // keep what the person set on the surface it replaces
        const before = extractedLabelMeshes.get(labelID);
        if (before) {
          mesh.visible = before.mesh.visible;
          mat.wireframe = before.mesh.material.wireframe;
          labelMeshesGroup.remove(before.mesh);
          before.mesh.geometry.dispose();
          before.mesh.material.dispose();
        }
        labelMeshesGroup.add(mesh);
        const st = reply.stats;
        extractedLabelMeshes.set(labelID, {
          mesh,
          kind: "smooth",
          smooth,
          auto: srcLayerId != null ? false : before ? before.auto !== false : true,
          signature: finalSignature,
          stats: st,
          step: st.step,
          name: `${def.short}_surface${st.step > 1 ? ` (${st.step}× coarser)` : ""}`,
          color: def.color,
          builtAt: Date.now(),
          sourceLayerId: srcLayerId,
          sourceWorldMatrix: srcWorldMatrix ? m4Copy(srcWorldMatrix) : null,
          sourceDims: srcDims.slice(),
        });
        if (!skipDrawer) renderObjectDrawerList();
        request3D();
        return { triangles: st.triangleCount, step: st.step, stats: st };
      }

      // MARVIN 1.7: Render 3D surfaces for every non-zero mask/label in the active editable
      // segmentation (e.g. after microSAM + manual editing) OR in an open label layer `opts.layer`.
      // Uses a single O(N) pass (`collectAllLabelStats`) to gather tight bounding boxes, then runs
      // marching cubes in the background worker with live progress and Cancel support.
      async function buildAllLabelSurfaces(opts = {}) {
        if (!labelMeshesGroup || typeof THREE === "undefined") {
          return { total: 0, built: 0, failed: 0, cancelled: false, ids: [] };
        }
        if (meshUI.batch.running) {
          showToast("A 3D batch build is already running — click Cancel in Objects to stop it.");
          return { total: meshUI.batch.total, built: meshUI.batch.built, failed: meshUI.batch.failed, cancelled: false, ids: [] };
        }
        // Resolve source volume: explicit label layer > active real editable segmentation > open label layer > demo segmentation
        let srcLayer = opts.layer && opts.layer.kind === "labels" && opts.layer.data ? opts.layer : null;
        let srcVol = null,
          srcDims = null,
          srcLut = null,
          srcWorldMatrix = null,
          srcLayerId = null,
          srcName = "";
        if (srcLayer) {
          srcVol = srcLayer.data;
          srcDims = srcLayer.dims.slice();
          srcLut = srcLayer.lut || null;
          srcWorldMatrix = m4Mul(srcLayer.T, srcLayer.A);
          srcLayerId = srcLayer.id;
          srcName = srcLayer.name || `Layer #${layerSlot(srcLayer)}`;
        } else if (labelVolume && !isDemo) {
          srcVol = labelVolume;
          srcDims = [NX, NY, NZ];
          srcName = (typeof History === "object" && History.segmentationName && History.segmentationName()) || "Segmentation";
        } else {
          // If no real editable segmentation is open, prefer selected/top visible open label layer (e.g. microSAM output)
          const cand =
            selectedLayer && selectedLayer.kind === "labels" && selectedLayer.data
              ? selectedLayer
              : [...layers].reverse().find((L) => L && L.kind === "labels" && L.visible && L.data) ||
                [...layers].reverse().find((L) => L && L.kind === "labels" && L.data) ||
                null;
          if (cand) {
            srcLayer = cand;
            srcVol = cand.data;
            srcDims = cand.dims.slice();
            srcLut = cand.lut || null;
            srcWorldMatrix = m4Mul(cand.T, cand.A);
            srcLayerId = cand.id;
            srcName = cand.name || `Layer #${layerSlot(cand)}`;
          } else if (labelVolume) {
            srcVol = labelVolume;
            srcDims = [NX, NY, NZ];
            srcName = "Demo labels";
          }
        }
        if (!srcVol) {
          if (!opts.quiet) showToast("No segmentation or open label map found to render in 3D.");
          return { total: 0, built: 0, failed: 0, cancelled: false, ids: [] };
        }

        const statsList = collectAllLabelStats(srcVol, srcDims);
        if (!statsList.length) {
          if (!opts.quiet) showToast(`No non-zero masks found in ${srcName}.`);
          return { total: 0, built: 0, failed: 0, cancelled: false, ids: [] };
        }

        // Remove stale demo meshes or previous batch meshes when requested (or switching sources)
        if (opts.clearExisting || (srcLayerId != null && isDemo)) {
          for (const id of [...extractedLabelMeshes.keys()]) removeLabelMesh(id, true);
        }

        const gen = meshUI.gen;
        const smooth = opts.smooth != null ? opts.smooth : 0;
        const b = meshUI.batch;
        b.running = true;
        b.cancel = false;
        b.done = 0;
        b.total = statsList.length;
        b.built = 0;
        b.failed = 0;
        b.sourceName = srcName;
        renderMeshBatchStatus();

        const builtIds = [];
        let cancelled = false;
        try {
          for (const entry of statsList) {
            if (b.cancel || gen !== meshUI.gen) break;
            const res = await buildLabelSurface(entry.id, {
              smooth,
              quiet: true,
              bbox: entry.bbox,
              signature: { count: entry.count, hash: entry.hash },
              sourceVol: srcVol,
              sourceDims: srcDims,
              sourceLut: srcLut,
              sourceWorldMatrix: srcWorldMatrix,
              sourceLayerId: srcLayerId,
              skipDrawerRender: true,
            });
            b.done++;
            if (res) {
              b.built++;
              builtIds.push(entry.id);
            } else {
              b.failed++;
            }
            if (b.done === 1 || b.done % 4 === 0 || b.done === b.total) {
              renderMeshBatchStatus();
            }
          }
        } finally {
          cancelled = b.cancel || gen !== meshUI.gen;
          b.running = false;
          b.cancel = false;
          renderMeshBatchStatus();
          renderObjectDrawerList();
          if (typeof sync3DSceneFrame === "function") sync3DSceneFrame();
          request3D();
        }
        return {
          total: b.total,
          built: b.built,
          failed: b.failed,
          cancelled,
          ids: builtIds,
          sourceName: srcName,
        };
      }

      // Rebuilds one surface the way it was made (smooth, or voxel faces with buildLabelBinIsosurface)
      function rebuildLabelMesh(labelID, quiet = false) {
        const e = extractedLabelMeshes.get(labelID);
        if (e && e.kind === "blocks") return Promise.resolve(buildLabelBinIsosurface(labelID));
        return buildLabelSurface(labelID, { quiet });
      }

      // After a saved version (09_history.js, snapshot): rebuild the auto-update surfaces whose label
      // changed, when the setting says so. Returns the label IDs rebuilt.
      function meshesAfterVersion() {
        if (dpSettings.meshUpdate !== "version" || !extractedLabelMeshes.size) return [];
        const ids = [...extractedLabelMeshes.entries()].filter(([, e]) => e.auto !== false && !e.building).map(([id]) => id);
        if (!ids.length) return [];
        const now = labelSignatures(ids);
        const changed = ids.filter((id) => !sameSignature(now.get(id), extractedLabelMeshes.get(id).signature));
        for (const id of changed) rebuildLabelMesh(id, true);
        if (changed.length) History.logEvent({ type: "surfaces-updated", labels: changed });
        return changed;
      }

      // ---------- export ----------
      // World positions (mm) of a surface: its voxel positions through the grid's voxel → world matrix.
      // Triangles keep their outward order: when the matrix mirrors (negative determinant, e.g. LPS or
      // LIA voxel axes) every triangle's corner order is reversed.
      // `toFrame` (optional 4 × 4) is put after the voxel → world matrix (e.g. world → surface RAS).
      function labelMeshWorld(labelID, toFrame = null) {
        const e = extractedLabelMeshes.get(labelID);
        if (!e) return null;
        const g = e.mesh.geometry;
        const p = g.attributes.position.array;
        const W = e.sourceWorldMatrix || scene3DVoxelToWorld();
        const M = toFrame ? m4Mul(toFrame, W) : W; // in double precision, from the voxel positions
        const vertices = new Float32Array(p.length);
        for (let v = 0; v < p.length; v += 3) {
          const w = m4Apply(M, [p[v], p[v + 1], p[v + 2]]);
          vertices[v] = w[0];
          vertices[v + 1] = w[1];
          vertices[v + 2] = w[2];
        }
        const src = g.index.array;
        const faces = new Uint32Array(src.length);
        const det =
          M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
        for (let t = 0; t < src.length; t += 3) {
          faces[t] = src[t];
          faces[t + 1] = det < 0 ? src[t + 2] : src[t + 1];
          faces[t + 2] = det < 0 ? src[t + 1] : src[t + 2];
        }
        return { vertices, faces, M: W, entry: e };
      }
      // format: "obj" | "fs" | "stl". Returns the file name (or null).
      function exportLabelMesh(labelID, format) {
        let w = labelMeshWorld(labelID);
        if (!w) return null;
        const def = labelDef(labelID);
        const base = `${exportBaseName("labels")}_${String(def.short || `label${labelID}`).replace(/[^\w.-]+/g, "_")}`;
        let blob, name;
        if (format === "obj") {
          const c = new THREE.Color(def.color);
          blob = new Blob([surfWriteMniObj(w.vertices, w.faces, { colour: [c.r, c.g, c.b, 1] })], { type: "text/plain" });
          name = `${base}.obj`;
        } else if (format === "fs") {
          // The footer describes the segmentation grid where it is shown; the vertices are in its surface
          // RAS (tkregister space). FreeSurfer's tkregister matrix always has a negative determinant (the
          // LIA handedness of a conformed volume). A grid of the other handedness (det > 0, e.g. RAS or LPS
          // voxel order) would make surface RAS a mirror image of the world, so the triangles could face
          // outward in only one of the two spaces. Such a grid is described with its first voxel axis
          // reversed (i' = NX − 1 − i: the same voxels, same box, same voxel sizes), which makes surface RAS
          // a rotation plus shift of scanner RAS, as for every surface FreeSurfer makes itself.
          let footerGrid = w.M;
          if (m4Det3(w.M) > 0) footerGrid = m4Mul(w.M, [[-1, 0, 0, NX - 1], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]);
          const info = surfVolumeInfoFromVolume([NX, NY, NZ], footerGrid, state.volumeMeta.filename || "");
          w = labelMeshWorld(labelID, surfScannerToTkr(info));
          blob = new Blob([surfWriteFreeSurfer(w.vertices, w.faces, { volumeInfo: info })], { type: "application/octet-stream" });
          name = `${base}.surf`;
        } else if (format === "stl") {
          blob = new Blob([surfWriteStl(w.vertices, w.faces, { header: `MARVIN surface of label ${labelID} (${def.name}), mm` })], { type: "model/stl" });
          name = `${base}.stl`;
        } else return null;
        safeSaveFile(blob, name, {
          title: `Save 3D label surface (.${format === "fs" ? "surf" : format})`,
        }).then((res) => {
          if (res && res.method === "test-stub") {
            showToast(`Saved ${name}: ${(w.faces.length / 3).toLocaleString()} triangles, world mm`);
          }
        });
        return name;
      }

      // ---------- the ⋯ menu of a surface in Objects ----------
      function openLabelMeshMenu(labelID, x, y) {
        const e = extractedLabelMeshes.get(labelID);
        if (!e) return;
        const smoothNow = e.kind === "blocks" ? null : e.smooth || 0;
        const items = meshUI.smoothChoices.map(([s, text]) => ({
          label: `${smoothNow === s ? "● " : "○ "}Smoothing: ${text}`,
          tip: "Rebuilds the surface with this smoothing of the label mask (more smoothing shrinks small structures a little)",
          run: () => buildLabelSurface(labelID, { smooth: s }),
        }));
        items.push(
          { sep: true },
          {
            label: `${e.auto !== false ? "☑" : "☐"} Auto-update with each version`,
            tip: dpSettings.meshUpdate === "version" ? "When on, each saved version rebuilds this surface if its label changed" : "Settings ▸ 3D says “only on request”: surfaces are rebuilt only with Rebuild",
            run: () => {
              e.auto = e.auto === false;
              renderObjectDrawerList();
            },
          },
          { label: "Rebuild now", tip: "Makes the surface again from the label as it is now", run: () => rebuildLabelMesh(labelID) },
          { sep: true },
          { label: "Save as MNI .obj…", tip: "World mm, as Display and the MINC tools read it", run: () => exportLabelMesh(labelID, "obj") },
          { label: "Save as FreeSurfer surface…", tip: "Surface RAS with a footer for the segmentation grid: Freeview and nibabel place it in scanner RAS", run: () => exportLabelMesh(labelID, "fs") },
          { label: "Save as STL…", tip: "Binary STL in world mm (3D printing, MeshLab)", run: () => exportLabelMesh(labelID, "stl") },
          { sep: true },
          { label: "Remove surface", tip: "Removes the 3D surface only (the label is not changed; + Label surface builds it again)", run: () => removeLabelMesh(labelID) },
        );
        openCtxMenu(items, x, y, e.name);
      }
      // Volume (mm³) enclosed by a surface, from the marching-cubes statistics (voxel units × voxel volume)
      function labelMeshVolumeMM3(e) {
        if (!e || !e.stats || !Number.isFinite(e.stats.volume)) return null;
        const M = e.sourceWorldMatrix || scene3DVoxelToWorld();
        const det = Math.abs(
          M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]),
        );
        return e.stats.volume * det;
      }
