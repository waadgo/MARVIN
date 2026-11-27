
      /*************************************************************************
       * 2B. WORKSPACE: the view-grid volume and the segmentation (or none)
       *************************************************************************/
      function disposeLabelMeshes() {
        if (typeof meshUI !== "undefined") {
          meshUI.gen++; // replies of surfaces still being made are dropped
          meshUI.latest.clear();
        }
        for (const entry of extractedLabelMeshes.values()) {
          if (labelMeshesGroup) labelMeshesGroup.remove(entry.mesh);
          entry.mesh.geometry.dispose();
          entry.mesh.material.dispose();
        }
        extractedLabelMeshes.clear();
        request3D();
      }
      // Frees the current scan, labels and undo history so a very large file fits
      function releaseWorkspaceMemory() {
        workspaceReleased = true;
        if (edit.active) abortEdit();
        state.undoStack = [];
        state.redoStack = [];
        state.undoBytes = 0;
        volumeT1 = new Float32Array(1);
        labelVolume = null;
        for (const L of layers) L.data = null;
        layers.length = 0;
        anchorLayer = selectedLayer = dispLayer = null;
        if (typeof regResetMix === "function") regResetMix();
        edit.touched = null;
        edit.pages = null;
        labelCountsCache = null;
        views.forEach((v) => (v.base = null));
        disposeLabelMeshes();
        if (typeof recResetAll === "function") recResetAll();
        if (typeof lmUI === "object" && lmUI) {
          lmUI.list = [];
          lmUI.seq = 0;
          lmUI.active = null;
          lmUI.drag = null;
          lmUI.fit = null;
          lmUI.fitKey = "";
          lmUI.kindKey = "";
        }
        if (typeof regObjResetAll === "function") regObjResetAll();
      }
      function allocateWorkspace(count) {
        const make = () => ({
          t1: new Float32Array(count),
          labels: new Uint8Array(count),
        });
        try {
          return make();
        } catch (err) {
          if (!(err instanceof RangeError)) throw err;
          releaseWorkspaceMemory();
          try {
            return make();
          } catch (err2) {
            throw new Error(
              `Not enough memory for ${count.toLocaleString()} voxels (${fmtBytes(count * 6)} needed). Close other tabs or use a desktop browser.`,
            );
          }
        }
      }
      function setWorkspace(meta, arrays = null) {
        const [nx, ny, nz] = meta.dims;
        const count = nx * ny * nz;
        if (edit.active) abortEdit();
        const a = arrays || allocateWorkspace(count);
        [NX, NY, NZ] = [nx, ny, nz];
        TOTAL_VOXELS = count;
        volumeT1 = a.t1;
        labelVolume = a.labels || null;
        volumeScale = a.scale || 1;
        edit.touched = null;
        edit.pages = null;
        realRange.T1 = [0, 1000];
        state.volumeMeta = meta;
        state.cursor = meta.dims.map((n) => Math.floor(n / 2));
        state.undoStack = [];
        state.redoStack = [];
        state.undoBytes = 0;
        state.tagMarkers = [];
        // a new scan: the Undo steps of the old tag points no longer apply (27_record.js)
        if (typeof recForgetArea === "function") recForgetArea("tags");
        state.polyPoints = [];
        state.callipers = [];
        state.activeCalliperStart = null;
        state.hoverVoxel = null;
        if (typeof cropWorkspaceReset === "function") cropWorkspaceReset();
        disposeLabelMeshes();
        views.forEach((v) => {
          v.zoom = 1;
          v.panX = v.panY = 0;
          v.base = null;
        });
        histogramStale = true;
        labelCountsStale = true;
        labelCountsCache = null;
        workspaceReleased = false;
        updateUndoBadge();
        syncScrubberSliders();
        updateSceneGeometry();
        rebuild3DTagMarkers();
        renderObjectDrawerList();
        if (typeof viewGridReset === "function") viewGridReset();
        markViewsDirty();
      }

      /*************************************************************************
       * 7B. SEGMENTATION TOOLS: brush, flood fill, lasso, morphology, remap
       *************************************************************************/
      function thresholdOK(vIdx) {
        if (!state.thresholdLock) return true;
        const v = volumeT1[vIdx] * volumeScale;
        return v >= state.thrMin && v <= state.thrMax;
      }

      // Edits made through the screen (brush, eraser, fills, lasso, clone / clear slice) pause
      // while the segmented volume is shown moved (Transform view): the screen voxels are
      // then not the label voxels. Edits that do not use the screen are not affected.
      let segEditBlockedTimer = 0;
      function segEditBlocked(quiet = false) {
        if (!segmentationShownMoved()) return false;
        if (!quiet && !segEditBlockedTimer) {
          segEditBlockedTimer = setTimeout(() => (segEditBlockedTimer = 0), 1500);
          showToast(`Painting is paused while ${fileTag(anchorLayer)} is shown moved (Transform view). Close Transform (T) to paint; its move is kept.`);
        }
        return true;
      }

      function paint3DBrushAt(ci, cj, ck, sliceAxis, isErasing = false) {
        if (!requireSegmentation() || segEditBlocked(true)) return;
        const targetID = isErasing ? state.eraseLabelID : state.paintLabelID;
        const radii0 = state.useSecondaryBrush ? state.secondaryRadii : state.primaryRadii;
        const ps = state.pressureScale || 1;
        const radii = ps === 1 ? radii0 : radii0.map((r) => Math.max(0.5, r * ps));
        const axes = sliceAxes(sliceAxis);
        const extent = Math.ceil(Math.max(radii[0], radii[1]));
        const bounds = [extent, extent, extent];
        bounds[sliceAxis] = Math.ceil(radii[2]);
        const [bx, by, bz] = bounds;
        const rad = (state.brushRollDeg * Math.PI) / 180;
        const cosA = Math.cos(-rad),
          sinA = Math.sin(-rad);
        const r0 = Math.max(1e-6, radii[0]),
          r1 = Math.max(1e-6, radii[1]);
        const delta = [0, 0, 0];
        if (!edit.active) beginEdit(isErasing ? "Erase stroke" : "Paint stroke");
        for (let dk = -bz; dk <= bz; dk++) {
          const nk = ck + dk;
          if (nk < 0 || nk >= NZ) continue;
          for (let dj = -by; dj <= by; dj++) {
            const nj = cj + dj;
            if (nj < 0 || nj >= NY) continue;
            for (let di = -bx; di <= bx; di++) {
              const ni = ci + di;
              if (ni < 0 || ni >= NX) continue;
              delta[0] = di;
              delta[1] = dj;
              delta[2] = dk;
              const du = delta[axes[0]],
                dv = delta[axes[1]];
              const rotX = du * cosA - dv * sinA,
                rotY = du * sinA + dv * cosA;
              const nx = rotX / r0,
                ny = rotY / r1;
              const nz = radii[2] > 0 ? delta[sliceAxis] / radii[2] : delta[sliceAxis] === 0 ? 0 : 2;
              if (nx * nx + ny * ny + nz * nz <= 1.05) {
                const vIdx = (nk * NY + nj) * NX + ni;
                if (thresholdOK(vIdx)) setVoxel(vIdx, targetID);
              }
            }
          }
        }
      }

      // Connected fill (6-neighbour) restricted to one slice (2D) or the whole volume (3D)
      function executeFloodFill(startI, startJ, startK, sliceAxis, is3D = false, targetOverride = null) {
        if (!requireSegmentation() || segEditBlocked()) return;
        const startIdx = idx3D(startI, startJ, startK);
        const L = labelVolume,
          T = volumeT1;
        const seedLabel = L[startIdx];
        const sc = volumeScale;
        const seedIntensity = T[startIdx] * sc;
        const targetLabel = targetOverride ?? state.paintLabelID;
        if (state.thresholdLock && (seedIntensity < state.thrMin || seedIntensity > state.thrMax))
          return showToast("Seed voxel is outside the threshold range");
        if (seedLabel === targetLabel) return showToast(`Seed voxel already has label ${targetLabel}`);
        const lock = state.thresholdLock,
          tMin = state.thrMin,
          tMax = state.thrMax;
        const accept = (n) => {
          if (L[n] !== seedLabel) return false;
          const val = T[n] * sc;
          return lock ? val >= tMin && val <= tMax : Math.abs(val - seedIntensity) <= 95;
        };
        const visited = new Uint8Array((TOTAL_VOXELS + 7) >>> 3);
        let queue = new Uint32Array(1 << 16),
          head = 0,
          tail = 0;
        const push = (n) => {
          if (tail === queue.length) {
            if (head > queue.length >>> 1) {
              queue.copyWithin(0, head, tail);
              tail -= head;
              head = 0;
            } else {
              const grown = new Uint32Array(queue.length * 2);
              grown.set(queue.subarray(head, tail));
              tail -= head;
              head = 0;
              queue = grown;
            }
          }
          queue[tail++] = n;
        };
        const NXY = NX * NY;
        push(startIdx);
        visited[startIdx >>> 3] |= 1 << (startIdx & 7);
        beginEdit(`${is3D ? "Fill 3D" : "Fill 2D"} → ${targetLabel}`);
        let count = 0;
        const tryN = (n) => {
          const bit = 1 << (n & 7);
          if (visited[n >>> 3] & bit) return;
          visited[n >>> 3] |= bit;
          if (accept(n)) push(n);
        };
        while (head < tail) {
          const n = queue[head++];
          setVoxel(n, targetLabel);
          count++;
          const i = n % NX,
            r = (n - i) / NX,
            j = r % NY,
            k = (r - j) / NY;
          if ((is3D || sliceAxis !== 0) && i + 1 < NX) tryN(n + 1);
          if ((is3D || sliceAxis !== 0) && i > 0) tryN(n - 1);
          if ((is3D || sliceAxis !== 1) && j + 1 < NY) tryN(n + NX);
          if ((is3D || sliceAxis !== 1) && j > 0) tryN(n - NX);
          if ((is3D || sliceAxis !== 2) && k + 1 < NZ) tryN(n + NXY);
          if ((is3D || sliceAxis !== 2) && k > 0) tryN(n - NXY);
        }
        commitEdit();
        showToast(`${is3D ? "3D volume" : "2D slice"} flood fill set ${count.toLocaleString()} voxels to label ${targetLabel}`);
      }

      // Lasso: scanline fill of the outline (vertices in slice pixel units, pixel u spans [u, u+1))
      function fillPolygonLasso(axis, sliceIdx, targetOverride = null) {
        if (!requireSegmentation()) return;
        if (segEditBlocked()) {
          state.polyPoints = [];
          state.polyAxis = null;
          markOverlayDirty();
          return;
        }
        const pts = state.polyPoints;
        state.polyPoints = [];
        state.polyAxis = null;
        markOverlayDirty();
        if (pts.length < 3) return;
        const target = targetOverride ?? state.paintLabelID;
        const [width, height] = sliceSize(axis);
        let vMin = Infinity,
          vMax = -Infinity;
        for (const p of pts) {
          vMin = Math.min(vMin, p.v);
          vMax = Math.max(vMax, p.v);
        }
        const r0 = Math.max(0, Math.floor(vMin)),
          r1 = Math.min(height - 1, Math.ceil(vMax));
        const xs = [];
        let filled = 0;
        beginEdit(`Lasso → ${target}`);
        for (let r = r0; r <= r1; r++) {
          const yc = r + 0.5;
          xs.length = 0;
          for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) {
            const ya = pts[a].v,
              yb = pts[b].v;
            if (ya > yc !== yb > yc) xs.push(pts[a].u + ((yc - ya) * (pts[b].u - pts[a].u)) / (yb - ya));
          }
          xs.sort((p, q) => p - q);
          for (let m = 0; m + 1 < xs.length; m += 2) {
            const u0 = Math.max(0, Math.ceil(xs[m] - 0.5)),
              u1 = Math.min(width - 1, Math.ceil(xs[m + 1] - 0.5) - 1);
            for (let u = u0; u <= u1; u++) {
              const [vi, vj, vk] = sliceUVToVoxel(axis, u, r, sliceIdx);
              const vIdx = (vk * NY + vj) * NX + vi;
              if (!thresholdOK(vIdx)) continue;
              setVoxel(vIdx, target);
              filled++;
            }
          }
        }
        commitEdit();
        showToast(`Lasso set ${filled.toLocaleString()} voxels to label ${target}`);
      }

      function labelBoundingBox(id) {
        const L = labelVolume;
        let i0 = NX,
          j0 = NY,
          k0 = NZ,
          i1 = -1,
          j1 = -1,
          k1 = -1,
          n = 0;
        for (let k = 0; k < NZ; k++)
          for (let j = 0; j < NY; j++) {
            let rowHit = false;
            for (let i = 0; i < NX; i++, n++) {
              if (L[n] !== id) continue;
              if (i < i0) i0 = i;
              if (i > i1) i1 = i;
              rowHit = true;
            }
            if (rowHit) {
              if (j < j0) j0 = j;
              if (j > j1) j1 = j;
              if (k < k0) k0 = k;
              if (k > k1) k1 = k;
            }
          }
        return i1 < 0 ? null : [i0, j0, k0, i1, j1, k1];
      }

      // 3D dilation / erosion of the active label, limited to its bounding box + 1 voxel
      function runMorphology(mode) {
        if (!requireSegmentation()) return;
        const target = state.paintLabelID,
          eraseTo = state.eraseLabelID;
        if (mode === "erode" && eraseTo === target)
          return showToast("Erase To equals the active label; erosion would change nothing");
        const bb = labelBoundingBox(target);
        if (!bb) return showToast(`Label ${target} has no voxels`);
        const x0 = Math.max(0, bb[0] - 1),
          y0 = Math.max(0, bb[1] - 1),
          z0 = Math.max(0, bb[2] - 1);
        const x1 = Math.min(NX - 1, bb[3] + 1),
          y1 = Math.min(NY - 1, bb[4] + 1),
          z1 = Math.min(NZ - 1, bb[5] + 1);
        const bw = x1 - x0 + 1,
          bh = y1 - y0 + 1,
          bd = z1 - z0 + 1;
        const M = new Uint8Array(bw * bh * bd);
        const L = labelVolume;
        for (let k = 0; k < bd; k++)
          for (let j = 0; j < bh; j++) {
            let n = ((z0 + k) * NY + (y0 + j)) * NX + x0,
              b = (k * bh + j) * bw;
            for (let i = 0; i < bw; i++) M[b + i] = L[n + i] === target ? 1 : 0;
          }
        const offs = [];
        for (let dk = -1; dk <= 1; dk++)
          for (let dj = -1; dj <= 1; dj++)
            for (let di = -1; di <= 1; di++) {
              const manh = Math.abs(di) + Math.abs(dj) + Math.abs(dk);
              if (manh === 0 || (!state.use26Conn && manh > 1)) continue;
              offs.push([di, dj, dk]);
            }
        const inBlock = (i, j, k) => i >= 0 && j >= 0 && k >= 0 && i < bw && j < bh && k < bd;
        beginEdit(mode === "dilate" ? `Dilate ${target}` : `Erode ${target}`);
        let changed = 0;
        for (let k = 0; k < bd; k++)
          for (let j = 0; j < bh; j++)
            for (let i = 0; i < bw; i++) {
              const isT = M[(k * bh + j) * bw + i] === 1;
              if (mode === "dilate" ? isT : !isT) continue;
              const vIdx = ((z0 + k) * NY + (y0 + j)) * NX + (x0 + i);
              if (mode === "dilate") {
                if (!thresholdOK(vIdx)) continue;
                let touch = false;
                for (const [di, dj, dk] of offs) {
                  const ii = i + di,
                    jj = j + dj,
                    kk = k + dk;
                  if (inBlock(ii, jj, kk) && M[(kk * bh + jj) * bw + ii] === 1) {
                    touch = true;
                    break;
                  }
                }
                if (touch && setVoxel(vIdx, target)) changed++;
              } else {
                let other = false;
                for (const [di, dj, dk] of offs) {
                  const ii = i + di,
                    jj = j + dj,
                    kk = k + dk;
                  if (!inBlock(ii, jj, kk) || M[(kk * bh + jj) * bw + ii] !== 1) {
                    other = true;
                    break;
                  }
                }
                if (other && setVoxel(vIdx, eraseTo)) changed++;
              }
            }
        commitEdit();
        showToast(
          `3D ${mode === "dilate" ? "dilation" : "erosion"} (${state.use26Conn ? "26" : "6"}-neighbour) changed ${changed.toLocaleString()} voxels`,
        );
      }

      // Copy the nonzero labels of the current axial slice to the slice at +offset
      function cloneActiveSliceMask(offset) {
        if (!requireSegmentation() || segEditBlocked()) return;
        const z = state.cursor[2];
        const targetZ = Math.max(0, Math.min(NZ - 1, z + offset));
        if (targetZ === z) return;
        const L = labelVolume,
          NXY = NX * NY,
          src = z * NXY,
          dst = targetZ * NXY;
        let copied = 0;
        beginEdit(`Clone slice Z=${z} → Z=${targetZ}`);
        for (let n = 0; n < NXY; n++) {
          const lbl = L[src + n];
          if (lbl > 0) {
            setVoxel(dst + n, lbl);
            copied++;
          }
        }
        commitEdit();
        setSliceIndex(2, targetZ);
        syncScrubberSliders();
        showToast(`Cloned ${copied.toLocaleString()} labelled voxels to slice Z=${targetZ}`);
      }

      // Clear the labels of the current slice in the active view (axial by default)
      function clearCurrentSliceLabels() {
        if (!requireSegmentation() || segEditBlocked()) return;
        const axis = state.activeAxis ?? 2,
          s = state.cursor[axis];
        const [W, H] = sliceSize(axis);
        const L = labelVolume;
        let cleared = 0;
        beginEdit(`Clear ${VIEW_IDS[axis].name.toLowerCase()} slice ${s}`);
        for (let v = 0; v < H; v++)
          for (let u = 0; u < W; u++) {
            const [i, j, k] = sliceUVToVoxel(axis, u, v, s);
            const n = (k * NY + j) * NX + i;
            if (L[n] !== 0 && setVoxel(n, 0)) cleared++;
          }
        commitEdit();
        showToast(`Cleared ${cleared.toLocaleString()} voxels on ${VIEW_IDS[axis].name.toLowerCase()} slice ${s}`);
      }

      function relabelVoxels(oldID, newID, name, minVal = -Infinity, maxVal = Infinity) {
        if (!requireSegmentation()) return 0;
        const L = labelVolume,
          T = volumeT1,
          N = TOTAL_VOXELS;
        let count = 0;
        beginEdit(name || `Relabel ${oldID} → ${newID}`);
        const ranged = minVal > -Infinity || maxVal < Infinity;
        for (let n = 0; n < N; n++) {
          if (L[n] !== oldID) continue;
          if (ranged) {
            const v = T[n] * volumeScale;
            if (!(v >= minVal && v <= maxVal)) continue;
          }
          setVoxel(n, newID);
          count++;
        }
        commitEdit();
        return count;
      }

      function executeBatchLabelRemap() {
        if (!requireSegmentation()) return;
        const oldID = parseInt(document.getElementById("remapOldID").value);
        const newID = parseInt(document.getElementById("remapNewID").value);
        const minVal = parseFloat(document.getElementById("remapMinVal").value);
        const maxVal = parseFloat(document.getElementById("remapMaxVal").value);
        if (![oldID, newID].every((v) => Number.isInteger(v) && v >= 0 && v <= LABEL_ID_MAX))
          return showToast("Enter valid nonnegative integer IDs");
        if (!Number.isFinite(minVal) || !Number.isFinite(maxVal) || minVal > maxVal)
          return showToast("Enter a valid intensity range");
        if (oldID === newID) return showToast("Source and target labels are the same");
        labelDef(newID);
        const count = relabelVoxels(oldID, newID, `Remap ${oldID} → ${newID}`, minVal, maxVal);
        closeModal("remapModal");
        showToast(`Changed ${count.toLocaleString()} voxels from label ${oldID} to label ${newID} inside [${minVal}, ${maxVal}]`);
      }

      function clearAllVolumeLabels() {
        if (!requireSegmentation()) return;
        const L = labelVolume,
          N = TOTAL_VOXELS;
        beginEdit("Clear all labels");
        let count = 0;
        for (let n = 0; n < N; n++)
          if (L[n] !== 0) {
            setVoxel(n, 0);
            count++;
          }
        commitEdit();
        closeModal("fileModal");
        showToast(`Cleared all labels (${count.toLocaleString()} voxels). Undo restores them.`);
      }

      async function resetDemoBrainLabels() {
        await History.beforeWorkspaceChange();
        isDemo = true;
        setWorkspace(JSON.parse(JSON.stringify(demoMeta)));
        generateMniBrainPhantom(true);
        installDemoLayer();
        resetLabelTable(DEFAULT_LABELS);
        await History.openProjectForWorkspace();
        buildLabelBinIsosurface(1);
        buildLabelBinIsosurface(2);
        closeModal("fileModal");
        renderHeaderInspectorModal();
        refreshAllViews();
        showToast("Re-seeded MNI brain phantom and anatomical labels");
      }

