      /*************************************************************************
       * 15. 3D LABEL SURFACES (typed arrays, bounding box, adaptive coarsening)
       *************************************************************************/
      // Boundary faces of one label as an indexed mesh. The label's bounding box is
      // scanned once into an occupancy grid; very large labels are coarsened (2×, 3×…)
      // so the mesh stays below ~3 M faces (1.2 M on iPad) and the GPU stays responsive.
      const ISO_FACES = [
        // [neighbour axis, sign, corners (lo/hi per axis), normal]
        [0, 1, [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], [1, 0, 0]],
        [0, -1, [[0, 1, 0], [0, 0, 0], [0, 0, 1], [0, 1, 1]], [-1, 0, 0]],
        [1, 1, [[1, 1, 0], [0, 1, 0], [0, 1, 1], [1, 1, 1]], [0, 1, 0]],
        [1, -1, [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], [0, -1, 0]],
        [2, 1, [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], [0, 0, 1]],
        [2, -1, [[0, 1, 0], [1, 1, 0], [1, 0, 0], [0, 0, 0]], [0, 0, -1]],
      ];
      function buildLabelBinIsosurface(labelID) {
        if (!labelMeshesGroup || typeof THREE === "undefined") return false;
        const old = extractedLabelMeshes.get(labelID);
        const keep = old ? { visible: old.mesh.visible, wireframe: old.mesh.material.wireframe, auto: old.auto } : null;
        if (old) {
          labelMeshesGroup.remove(old.mesh);
          old.mesh.geometry.dispose();
          old.mesh.material.dispose();
          extractedLabelMeshes.delete(labelID);
        }
        if (typeof meshUI !== "undefined") meshUI.latest.delete(labelID); // a smooth build under way is dropped
        const bb = labelBoundingBox(labelID);
        if (!bb) {
          renderObjectDrawerList();
          request3D();
          return false;
        }
        const [i0, j0, k0, i1, j1, k1] = bb;
        const maxFaces = IS_IPAD ? 1200000 : 3000000;
        const L = labelVolume;
        let result = null;
        for (let s = 1; s <= 16 && !result; s++) {
          const W = Math.ceil((i1 - i0 + 1) / s),
            H = Math.ceil((j1 - j0 + 1) / s),
            D = Math.ceil((k1 - k0 + 1) / s);
          const PW = W + 2,
            PH = H + 2,
            PD = D + 2;
          let occ;
          try {
            occ = new Uint8Array(PW * PH * PD);
          } catch (err) {
            continue; // too large at this step: try a coarser grid
          }
          const ci = new Int32Array(i1 - i0 + 1);
          for (let i = i0; i <= i1; i++) ci[i - i0] = 1 + Math.floor((i - i0) / s);
          for (let k = k0; k <= k1; k++) {
            const ck = 1 + Math.floor((k - k0) / s);
            for (let j = j0; j <= j1; j++) {
              const rowBase = (ck * PH + 1 + Math.floor((j - j0) / s)) * PW;
              let n = (k * NY + j) * NX + i0;
              for (let i = i0; i <= i1; i++, n++) if (L[n] === labelID) occ[rowBase + ci[i - i0]] = 1;
            }
          }
          const step = [1, PW, PW * PH];
          let faces = 0;
          for (let q = 0; q < occ.length; q++) {
            if (!occ[q]) continue;
            for (const f of ISO_FACES) if (!occ[q + f[1] * step[f[0]]]) faces++;
          }
          if (faces > maxFaces && s < 16) continue;
          const pos = new Float32Array(faces * 12),
            nor = new Float32Array(faces * 12);
          const index = faces * 4 > 65535 ? new Uint32Array(faces * 6) : new Uint16Array(faces * 6);
          let fq = 0;
          for (let z = 1; z <= D; z++)
            for (let y = 1; y <= H; y++)
              for (let x = 1; x <= W; x++) {
                const q = (z * PH + y) * PW + x;
                if (!occ[q]) continue;
                // voxel-number bounds of this cell (voxel n spans n − 0.5 … n + 0.5); the group's
                // matrix maps them to world mm (section 9)
                const lo = [i0 + (x - 1) * s - 0.5, j0 + (y - 1) * s - 0.5, k0 + (z - 1) * s - 0.5];
                const hi = [Math.min(lo[0] + s, i1 + 0.5), Math.min(lo[1] + s, j1 + 0.5), Math.min(lo[2] + s, k1 + 0.5)];
                for (const f of ISO_FACES) {
                  if (occ[q + f[1] * step[f[0]]]) continue;
                  const vb = fq * 4;
                  for (let c = 0; c < 4; c++) {
                    const sel = f[2][c],
                      o = (vb + c) * 3;
                    pos[o] = sel[0] ? hi[0] : lo[0];
                    pos[o + 1] = sel[1] ? hi[1] : lo[1];
                    pos[o + 2] = sel[2] ? hi[2] : lo[2];
                    nor[o] = f[3][0];
                    nor[o + 1] = f[3][1];
                    nor[o + 2] = f[3][2];
                  }
                  const io = fq * 6;
                  index[io] = vb;
                  index[io + 1] = vb + 1;
                  index[io + 2] = vb + 2;
                  index[io + 3] = vb;
                  index[io + 4] = vb + 2;
                  index[io + 5] = vb + 3;
                  fq++;
                }
              }
          result = { pos, nor, index, faces, step: s };
        }
        if (!result || !result.faces) return false;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(result.pos, 3));
        geo.setAttribute("normal", new THREE.BufferAttribute(result.nor, 3));
        geo.setIndex(new THREE.BufferAttribute(result.index, 1));
        geo.computeBoundingSphere();
        const def = labelDef(labelID);
        const mat = new THREE.MeshPhongMaterial({ color: new THREE.Color(def.color), shininess: 65, side: THREE.DoubleSide });
        const mesh = new THREE.Mesh(geo, mat);
        if (keep) {
          mesh.visible = keep.visible;
          mat.wireframe = keep.wireframe;
        }
        labelMeshesGroup.add(mesh);
        extractedLabelMeshes.set(labelID, {
          mesh,
          kind: "blocks", // voxel faces (section 32 makes the smooth "smooth" ones)
          auto: keep ? keep.auto !== false : true,
          signature: labelSignatures([labelID]).get(labelID),
          name: `${def.short}_voxels${result.step > 1 ? ` (${result.step}× coarser)` : ""}`,
          color: def.color,
        });
        renderObjectDrawerList();
        request3D();
        return { faces: result.faces, step: result.step };
      }

      // "+ Label surface [G]": the smooth surface of the active label (marching cubes in the worker,
      // section 32), with the smoothing the label's surface had before (none for a new one)
      async function extractActiveLabelIsosurface() {
        if (typeof THREE === "undefined" || !labelMeshesGroup)
          return showToast("The 3D view is unavailable (three.js or WebGL did not load)");
        const id = state.paintLabelID;
        if (!labelSignatures([id]).get(id).count) return showToast(`No painted voxels found for label ${id}`);
        showToast(`Making the surface of label ${id} (${labelDef(id).name})…`);
        const r = await buildLabelSurface(id);
        if (r) {
          switchFourthMode("3d");
          const vol = labelMeshVolumeMM3(extractedLabelMeshes.get(id));
          showToast(
            `Surface of label ${id} (${labelDef(id).name}): ${r.triangles.toLocaleString()} triangles${vol != null ? `, ${fmtVolumeMM3(vol)} inside` : ""}${
              r.step > 1 ? `, built ${r.step}× coarser to stay fast` : ""
            }`,
          );
        }
      }

      // MARVIN 1.7 ("+ All masks"): extract 3D surfaces for every non-zero mask in the active
      // editable segmentation (e.g. after microSAM + manual editing) or in an open label layer.
      async function extractAllLabelIsosurfaces(layer = null) {
        if (typeof THREE === "undefined" || !labelMeshesGroup)
          return showToast("The 3D view is unavailable (three.js or WebGL did not load)");
        switchFourthMode("3d");
        const res = await buildAllLabelSurfaces({ layer });
        if (!res || !res.total) return res;
        if (res.cancelled) {
          showToast(`Stopped 3D build after ${res.built} of ${res.total} masks (${res.sourceName})`);
        } else {
          showToast(
            `Rendered ${res.built} of ${res.total} 3D mask${res.built === 1 ? "" : "s"} from ${res.sourceName}` +
              (res.failed ? ` (${res.failed} skipped)` : ""),
          );
        }
        return res;
      }
      function fmtVolumeMM3(v) {
        return v >= 1000 ? `${(v / 1000).toFixed(v >= 1e5 ? 0 : 1)} cm³` : `${v.toFixed(0)} mm³`;
      }

      /*************************************************************************
       * 16. START-UP: 3D render loop on demand, bindings, version history
       *************************************************************************/
      let last3DInput = 0;
      function show3DUnavailable(msg) {
        const host = document.getElementById("threeCanvasHost");
        if (host)
          host.innerHTML = `<div class="dp-3d-missing">3D view unavailable: ${escapeHtml(msg)}.<br>The 2D views, editing and files still work.</div>`;
      }
      // Renders the 3D view only when something changed (cursor, meshes, orbit,
      // auto-rotation, a control was used) instead of 60 times per second.
      function start3DLoop(host) {
        const bump = (e) => {
          const t = e.target;
          if (e.type === "keydown" || (t && t.closest && (t.closest("#panelFourth") || t.closest("button, input, select, label"))))
            last3DInput = performance.now();
        };
        for (const type of ["pointerdown", "pointermove", "pointerup", "wheel", "click", "change", "input", "keydown"])
          window.addEventListener(type, bump, { capture: true, passive: true });
        if (window.ResizeObserver) new ResizeObserver(() => request3D()).observe(host);
        const frame = () => {
          requestAnimationFrame(frame);
          if (state.fourthMode !== "3d" || document.hidden || !threeRenderer) return;
          if (!(autoRotate3D || needs3DRender || performance.now() - last3DInput < 450)) return;
          sync3DSceneFrame(); // voxel → world matrix of the 3D groups, when it changed
          if (autoRotate3D) cam3DRotate(-0.6, 0); // turns the camera around the target
          const rect = host.getBoundingClientRect();
          if (rect.width < 1 || rect.height < 1) return;
          const pr = threeRenderer.getPixelRatio();
          if (
            threeRenderer.domElement.width !== Math.floor(rect.width * pr) ||
            threeRenderer.domElement.height !== Math.floor(rect.height * pr)
          ) {
            threeRenderer.setSize(rect.width, rect.height, false);
            threeCamera.aspect = rect.width / rect.height;
            threeCamera.updateProjectionMatrix();
            // the Fit distance and the farthest distance depend on the shape of the view
            if (cam3D.moved) {
              cam3DLimits();
              cam3DApply();
            } else cam3DFit();
          }
          threeRenderer.render(threeScene, threeCamera);
          needs3DRender = false;
        };
        requestAnimationFrame(frame);
      }

      function bootDisplayPad() {
        const step = (name, fn) => {
          try {
            fn();
          } catch (err) {
            console.error(`Start-up (${name}):`, err);
            showToast(`Start-up problem (${name}): ${err.message}`);
          }
        };
        step("icons", () => {
          if (window.lucide && lucide.createIcons) lucide.createIcons();
        });
        step("labels", () => resetLabelTable(DEFAULT_LABELS, true));
        step("palettes", populateLUTSelect);
        step("phantom", () => {
          generateMniBrainPhantom(true);
          installDemoLayer();
        });
        step("header", renderHeaderInspectorModal);
        step("colour bar", bindLUTBarEvents);
        step("memory text", startMemoryMeter);
        step("views", () => {
          bindSliceCanvasInteractions("canvasSagittal", 0);
          bindSliceCanvasInteractions("canvasCoronal", 1);
          bindSliceCanvasInteractions("canvasAxial", 2);
          setActiveAxis(2);
        });
        step("label bar", () => {
          bindQuickBar();
          bindLabelManager();
          renderQuickBar();
        });
        step("file pickers", () => {
          // iPadOS greys out files whose type it does not know (.mnc, .nii.gz, .tag)
          // when an input lists accepted extensions, so iPad pickers accept any file
          if (IS_IPAD || /iPhone|iPod/.test(navigator.userAgent))
            document.querySelectorAll('input[type="file"][accept]').forEach((el) => el.removeAttribute("accept"));
        });
        step("menus", () => {
          bindRadialMenu();
          bindModalBackdrops();
          bindFileDrop();
          bindLayersPanel();
          bindAlignPanel();
          bindResampleDialog();
          bindSaveMovedDialog();
          bindLeftBar();
          bindNewSegDialog();
          bindPencilControls();
          bindFloatPanels();
          if (typeof bindRegHistoryV14 === "function") bindRegHistoryV14();
          if (typeof bindViewMaskControls === "function") bindViewMaskControls();
          if (typeof bindPngExportModal === "function") bindPngExportModal();
          if (typeof bindQcMontageModal === "function") bindQcMontageModal();
        });
        step("settings", bindSettings);
        // v5.0d (stage D, WP1d): the user's own keys from the browser (35_keys.js), before the interface step
        // writes the tooltips' aria-descriptions
        step("keys", keysInit);
        step("interface", bindUi50);
        window.addEventListener("keydown", handleGlobalKeydown);
        window.addEventListener("keyup", handleGlobalKeyup);
        step("3D view", () => {
          if (typeof THREE === "undefined") return show3DUnavailable("three.js did not start in this browser");
          try {
            initThree3DViewport();
          } catch (err) {
            console.error(err);
            threeRenderer = null;
            show3DUnavailable(err.message || "WebGL is not available");
          }
        });
        step("geometry", () => {
          updateSceneGeometry();
          syncScrubberSliders();
        });
        step("histogram", () => {
          histogramStale = true;
          computeVolumeHistogram();
          if (typeof syncRangeColorControls === "function") syncRangeColorControls();
          if (typeof bindVolCalcModal === "function") bindVolCalcModal();
        });
        window.addEventListener("resize", () => {
          markViewsDirty();
          request3D();
        });
        if (window.ResizeObserver) {
          // v5.0: redrawn in the same frame, so a view is never shown stretched while it changes size
          const ro = new ResizeObserver(() => {
            markViewsDirty();
            renderFrame();
          });
          for (const d of VIEW_IDS) {
            const c = document.getElementById(d.canvasId);
            if (c && c.parentElement) ro.observe(c.parentElement);
          }
        }
        document.addEventListener("visibilitychange", () => {
          if (!document.hidden) markViewsDirty();
        });
        step("first frame", refreshAllViews);
        const historyReady = History.init().catch((err) => console.error("History start-up", err));
        // v5.0d (stage D, WP3): the page opened by the launcher (address with launcher=<key>): its files
        // are fetched and opened once History has opened its store (29_launcher.js); nothing without a key
        step("launcher", () => {
          launcherUI.ready = launcherStart(historyReady).catch((err) => {
            console.error("Launcher start-up", err);
            showToast(`The files from the launcher could not be opened: ${err.message}`);
            return 0;
          });
        });
      }
      window.addEventListener("load", bootDisplayPad);
