      /*************************************************************************
       * 10. UI CONTROLS, HUD UPDATES & WORKFLOW ACTIONS
       *************************************************************************/


      function syncScrubberSliders() {
        const D = viewDims();
        ["Sagittal", "Coronal", "Axial"].forEach((name, a) => {
          const slider = document.getElementById("scrub" + name);
          slider.max = D[a] - 1;
          slider.value = state.cursor[a];
          document.getElementById("max" + name).textContent = slider.max;
        });
        document.getElementById("nativeSize").textContent =
          viewGrid && viewGrid.auto ? `${D[0]} × ${D[1]} × ${D[2]} view voxels (${viewGrid.info})` : `${NX} × ${NY} × ${NZ} native voxels`;
      }



      function centerCrosshairs() {
        state.cursor = viewDims().map((n) => Math.floor(n / 2));
        syncScrubberSliders();
        refreshAllViews();
        showToast("Crosshair centred in the volume");
      }



      // v5.0: the tool strip shows the active tool (updateToolStrip in 20_ui50.js)
      function selectTool(toolName) {
        state.activeTool = toolName;
        if (typeof updateToolStrip === "function") updateToolStrip();
      }

      // "nav" = the Crosshair or Pan & zoom tool, "paint" = state.activeTool
      function toggleInteractionMode() {
        state.interactionMode =
          state.interactionMode === "paint" ? "nav" : "paint";
        if (typeof updateToolStrip === "function") updateToolStrip();
      }

      function toggleDualBrush() {
        state.useSecondaryBrush = !state.useSecondaryBrush;
        const radii = state.useSecondaryBrush
          ? state.secondaryRadii
          : state.primaryRadii;
        document.getElementById("sliderRx").value = radii[0];
        document.getElementById("sliderRy").value = radii[1];
        document.getElementById("sliderRz").value = radii[2];
        document.getElementById("lblRx").textContent = radii[0].toFixed(1);
        document.getElementById("lblRy").textContent = radii[1].toFixed(1);
        document.getElementById("lblRz").textContent = radii[2].toFixed(1);
        document.getElementById("lblDualBrush").textContent =
          state.useSecondaryBrush ? "Brush: 1 voxel" : "Brush: sphere";
        if (typeof updateToolStrip === "function") updateToolStrip();
        showToast(
          `${state.useSecondaryBrush ? "Brush 2: one voxel in the slice" : "Brush 1: sphere / ellipsoid in 3D"} [Ctrl+B]`,
        );
      }

      function updateBrushRadii() {
        const rx = parseFloat(document.getElementById("sliderRx").value);
        const ry = parseFloat(document.getElementById("sliderRy").value);
        const rz = parseFloat(document.getElementById("sliderRz").value);
        if (state.useSecondaryBrush) state.secondaryRadii = [rx, ry, rz];
        else state.primaryRadii = [rx, ry, rz];
        document.getElementById("lblRx").textContent = rx.toFixed(1);
        document.getElementById("lblRy").textContent = ry.toFixed(1);
        document.getElementById("lblRz").textContent = rz.toFixed(1);
      }

      function updateBrushRoll(deg) {
        state.brushRollDeg = parseFloat(deg);
      }
      function updateLabelOpacity(val) {
        state.labelOpacity = parseInt(val) / 100;
        refreshAllViews();
      }

      function toggleShowLabels() {
        state.showLabels = !state.showLabels;
        if (typeof updateToolStrip === "function") updateToolStrip();
        refreshAllViews();
      }

      function toggleRulers() {
        state.showRulers = !state.showRulers;
        if (typeof updateToolStrip === "function") updateToolStrip();
        refreshAllViews();
      }

      // MARVIN 1.2: synchronize all < Mmin, > Mmax, and NaN controls in the Display Colour panel.
      function syncRangeColorControls() {
        const uBtn = document.getElementById("btnUnderTrans");
        if (uBtn) {
          const uLabel = state.underMode === "transparent" ? "Transp" : state.underMode === "color" ? "Custom" : "Solid";
          uBtn.innerHTML = `<span class="dp-rc-dot" style="${state.underMode === "color" ? `background:${state.underColor}` : state.underMode === "transparent" ? "background:transparent;border:1px dashed currentColor" : ""}"></span><span>Under: ${uLabel}</span>`;
          uBtn.classList.toggle("dp-on", state.underMode !== "clamp");
        }
        const oBtn = document.getElementById("btnOverTrans");
        if (oBtn) {
          const oLabel = state.overMode === "transparent" ? "Transp" : state.overMode === "color" ? "Custom" : "Solid";
          oBtn.innerHTML = `<span class="dp-rc-dot" style="${state.overMode === "color" ? `background:${state.overColor}` : state.overMode === "transparent" ? "background:transparent;border:1px dashed currentColor" : ""}"></span><span>Over: ${oLabel}</span>`;
          oBtn.classList.toggle("dp-on", state.overMode !== "clamp");
        }
        const uSel = document.getElementById("selUnderMode");
        if (uSel && document.activeElement !== uSel) uSel.value = state.underMode;
        const oSel = document.getElementById("selOverMode");
        if (oSel && document.activeElement !== oSel) oSel.value = state.overMode;
        const nSel = document.getElementById("selNanMode");
        if (nSel && document.activeElement !== nSel) nSel.value = state.nanMode;
        const uCol = document.getElementById("colUnderColor");
        if (uCol && document.activeElement !== uCol) uCol.value = state.underColor || "#000000";
        const oCol = document.getElementById("colOverColor");
        if (oCol && document.activeElement !== oCol) oCol.value = state.overColor || "#ffffff";
        const nCol = document.getElementById("colNanColor");
        if (nCol && document.activeElement !== nCol) nCol.value = state.nanColor || "#ff00ff";
      }

      function setRangeColorMode(which, mode, quiet = false) {
        if (which === "under") {
          state.underMode = mode === "transparent" || mode === "color" ? mode : "clamp";
          state.underTransparent = state.underMode === "transparent";
        } else if (which === "over") {
          state.overMode = mode === "transparent" || mode === "color" ? mode : "clamp";
          state.overTransparent = state.overMode === "transparent";
        } else if (which === "nan") {
          state.nanMode = mode === "color" ? "color" : "transparent";
        }
        if (typeof dispLayer !== "undefined" && dispLayer) captureDisp(dispLayer);
        syncRangeColorControls();
        if (!quiet) {
          refreshAllViews();
          if (typeof regRefreshHeads === "function" && typeof regActive === "function" && regActive()) regRefreshHeads();
        }
      }

      function setRangeColorHex(which, hex) {
        const clean = /^#[0-9a-f]{6}$/i.test(String(hex || "").trim()) ? String(hex).trim() : null;
        if (!clean) return;
        if (which === "under") {
          state.underColor = clean;
          state.underMode = "color";
          state.underTransparent = false;
        } else if (which === "over") {
          state.overColor = clean;
          state.overMode = "color";
          state.overTransparent = false;
        } else if (which === "nan") {
          state.nanColor = clean;
          state.nanMode = "color";
        }
        if (typeof dispLayer !== "undefined" && dispLayer) captureDisp(dispLayer);
        syncRangeColorControls();
        refreshAllViews();
        if (typeof regRefreshHeads === "function" && typeof regActive === "function" && regActive()) regRefreshHeads();
      }

      function toggleUnderTransparent() {
        const next = !state.underTransparent;
        setRangeColorMode("under", next ? "transparent" : "clamp");
      }

      function toggleOverTransparent() {
        const next = !state.overTransparent;
        setRangeColorMode("over", next ? "transparent" : "clamp");
      }

      function setFilterMode(mode) {
        state.filterMode = mode;
        document.getElementById("btnFilterNearest").className =
          mode === "nearest"
            ? "px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 font-medium"
            : "px-2 py-0.5 rounded text-slate-400";
        document.getElementById("btnFilterLinear").className =
          mode === "linear"
            ? "px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 font-medium"
            : "px-2 py-0.5 rounded text-slate-400";
        refreshAllViews();
      }

      function toggleThresholdLock() {
        state.thresholdLock = !state.thresholdLock;
        const btn = document.getElementById("btnThresholdLock");
        btn.textContent = state.thresholdLock ? "LOCKED" : "OFF";
        btn.className = state.thresholdLock
          ? "px-2 py-0.5 rounded text-fs10 font-semibold dp-proc-badge-ok"
          : "px-2 py-0.5 rounded text-fs10 font-semibold bg-slate-800 text-slate-400 border border-slate-700";
        refreshAllViews();
      }

      // MARVIN 1.3: format Threshold Lock bounds in the active volume's real file units
      function syncThresholdLabels() {
        const lMin = document.getElementById("lblThrMin");
        const lMax = document.getElementById("lblThrMax");
        if (!lMin || !lMax) return;
        const active = (typeof dispLayer !== "undefined" && dispLayer) || (typeof anchorLayer !== "undefined" && anchorLayer) || null;
        if (active && typeof layerRealText === "function") {
          lMin.textContent = layerRealText(active, state.thrMin);
          lMax.textContent = layerRealText(active, state.thrMax);
        } else if (typeof displayToReal === "function" && typeof formatReal === "function") {
          const slot = typeof windowSlot === "function" ? windowSlot() : "T1";
          lMin.textContent = formatReal(displayToReal(slot, state.thrMin));
          lMax.textContent = formatReal(displayToReal(slot, state.thrMax));
        } else {
          lMin.textContent = String(state.thrMin);
          lMax.textContent = String(state.thrMax);
        }
      }

      function updateThresholdBounds() {
        const v1 = parseInt(document.getElementById("sliderThrMin").value);
        const v2 = parseInt(document.getElementById("sliderThrMax").value);
        state.thrMin = Math.min(v1, v2);
        state.thrMax = Math.max(v1, v2);
        syncThresholdLabels();
        refreshAllViews();
      }

      function switchFourthMode(mode) {
        state.fourthMode = mode;
        document
          .getElementById("view3DContainer")
          .classList.toggle("hidden", mode !== "3d");
        document
          .getElementById("viewProfileContainer")
          .classList.toggle("hidden", mode !== "profile");
        document
          .getElementById("controls4th3D")
          .classList.toggle("hidden", mode !== "3d");
        if (mode === "3d") request3D();

        ["3D", "Profile"].forEach((k) => {
          const b = document.getElementById(`tab4th${k}`);
          b.classList.toggle("dp-on", k.toLowerCase() === mode);
          b.setAttribute("aria-pressed", String(k.toLowerCase() === mode));
        });
        refreshAllViews();
      }

      function setProfileAxis(ax) {
        state.profileAxis = ax;
        ["X", "Y", "Z"].forEach((a) => {
          document.getElementById(`btnProf${a}`).className =
            a === ax
              ? "px-2 py-0.5 rounded bg-sky-500/25 text-sky-300 font-semibold"
              : "px-2 py-0.5 rounded bg-slate-800 text-slate-300";
        });
        renderIntensityProfilePlot();
      }

      function toggleAutoRotate3D() {
        autoRotate3D = !autoRotate3D;
        const b = document.getElementById("btnAutoRotate3D");
        b.classList.toggle("dp-on", autoRotate3D);
        b.setAttribute("aria-pressed", String(autoRotate3D));
      }

      function toggleConnectivityMode() {
        state.use26Conn = !state.use26Conn;
        document.getElementById("btnConnMode").textContent = state.use26Conn
          ? "26-N"
          : "6-N";
      }


      /*************************************************************************
       * 11. OBJECT LIST DRAWER (`Display: Objects`), TAG MARKERS
       *************************************************************************/
      function toggleObjectsDrawer() {
        const d = document.getElementById("objectsDrawer");
        d.classList.toggle("hidden");
        setTimeout(refreshAllViews, 50);
      }

      function renderObjectDrawerList() {
        const meshContainer = document.getElementById("objectMeshList");
        if (!meshContainer) return;
        meshContainer.innerHTML = "";
        const countEl = document.getElementById("lblMeshCount");
        if (countEl) countEl.textContent = `(${extractedLabelMeshes.size})`;
        if (typeof renderMeshBatchStatus === "function") renderMeshBatchStatus();
        if (typeof sync3DSliceControlsUI === "function") sync3DSliceControlsUI();

        // 1. Label surfaces: show / hide, wire frame, and the ⋯ menu (smoothing, auto-update, rebuild,
        //    save as .obj / FreeSurfer / STL, remove; section 32). The second line says how the surface
        //    was made: triangles, enclosed volume, smoothing, auto-update, or "being made…".
        extractedLabelMeshes.forEach((item, labelID) => {
          const row = document.createElement("div");
          row.className = "bg-slate-900 border border-slate-800 rounded-lg p-2 flex items-center justify-between gap-1";
          row.dataset.meshLabel = String(labelID);
          const tri = item.stats ? item.stats.triangleCount : item.mesh.geometry.index ? item.mesh.geometry.index.count / 3 : 0;
          const vol = typeof labelMeshVolumeMM3 === "function" ? labelMeshVolumeMM3(item) : null;
          const how =
            item.kind === "blocks"
              ? "voxel faces"
              : `smoothing ${item.smooth ? `σ ${item.smooth}` : "none"}${item.stats && item.stats.closed === false ? " · not closed" : ""}`;
          const info = item.building
            ? "being made…"
            : `${Math.round(tri).toLocaleString()} triangles${vol != null ? ` · ${fmtVolumeMM3(vol)}` : ""} · ${how}${item.auto === false ? " · no auto-update" : ""}`;
          row.innerHTML = `
          <div class="flex items-center gap-2 min-w-0">
            <input type="checkbox" ${item.mesh.visible ? "checked" : ""} onchange="toggleLabelMeshVis(${labelID}, this.checked)" aria-label="Show ${escapeHtml(item.name)}" />
            <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${item.color}"></span>
            <div class="min-w-0">
              <div class="text-slate-200 font-medium truncate">${escapeHtml(item.name)}</div>
              <div class="text-fs10 text-slate-400 truncate" data-mesh-info>${escapeHtml(info)}</div>
            </div>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" onclick="toggleLabelMeshWire(${labelID})" class="text-fs10 px-1.5 py-0.5 rounded bg-slate-800 text-sky-300" title="Wire frame on or off">Wire</button>
            <button type="button" data-mesh-menu="${labelID}" class="text-fs10 px-1.5 py-0.5 rounded bg-slate-800 text-sky-300" title="Smoothing, auto-update, rebuild, save as .obj / FreeSurfer / STL, remove" aria-label="More for ${escapeHtml(item.name)}">⋯</button>
          </div>
        `;
          const menuBtn = row.querySelector("[data-mesh-menu]");
          menuBtn.addEventListener("click", () => {
            const r = menuBtn.getBoundingClientRect();
            openLabelMeshMenu(labelID, r.left, r.bottom + 2);
          });
          meshContainer.appendChild(row);
        });

        // 1b. Surface files (FreeSurfer, GIFTI, .obj; section 33): show / hide, outline on the slices, and
        //     the ⋯ menu (colours, opacity, placement, remove). The second line says where it is placed.
        if (typeof renderSurfaceRows === "function") renderSurfaceRows(meshContainer);

        // 2. Stereotaxic Display Tag Markers List (MARVIN 1.5: Jump, Rename, Remove — all undoable & auto-saved)
        const tagContainer = document.getElementById("tagMarkerList");
        tagContainer.innerHTML = "";
        state.tagMarkers.forEach((m, idx) => {
          const [wx, wy, wz] = voxelToWorldMM(m.ijk[0], m.ijk[1], m.ijk[2]);
          const item = document.createElement("div");
          item.className = `p-1.5 rounded-lg border text-fs11 flex items-center justify-between gap-1 cursor-pointer ${
            idx === state.activeMarkerIdx
              ? "bg-fuchsia-500/15 border-fuchsia-500/40 text-fuchsia-200"
              : "bg-slate-900 border-slate-800 text-slate-300"
          }`;
          item.innerHTML = `
          <div class="truncate min-w-0 flex-1">
            <span class="inline-block w-2 h-2 rounded-full mr-1" style="background:${m.color}"></span>
            <span class="font-medium">${escapeHtml(m.name)}</span>
            <div class="font-mono-tech text-fs10 text-slate-400">(${wx.toFixed(1)}, ${wy.toFixed(1)}, ${wz.toFixed(1)})mm</div>
          </div>
          <span class="flex items-center gap-1 shrink-0">
            <button type="button" class="dp-view-btn" data-tag-act="rename" title="Rename tag (Undo reverts)" aria-label="Rename tag">✎</button>
            <button type="button" class="dp-view-btn" data-tag-act="del" title="Remove tag (Undo brings it back)" aria-label="Remove tag">✕</button>
          </span>
        `;
          item.onclick = (ev) => {
            const actBtn = ev.target && ev.target.closest ? ev.target.closest("[data-tag-act]") : null;
            if (actBtn) {
              ev.stopPropagation();
              if (actBtn.dataset.tagAct === "rename") {
                const nextName = window.prompt("Rename Display tag point:", m.name);
                if (nextName !== null && nextName.trim() && nextName.trim() !== m.name) {
                  recPush("tags", `renamed "${m.name}" to "${nextName.trim()}"`);
                  m.name = nextName.trim();
                  tagsChanged();
                }
              } else if (actBtn.dataset.tagAct === "del") {
                recPush("tags", `removed "${m.name}"`);
                state.tagMarkers.splice(idx, 1);
                state.activeMarkerIdx = Math.max(-1, Math.min(state.activeMarkerIdx, state.tagMarkers.length - 1));
                tagsChanged();
                showToast(`Removed tag "${m.name}" (Undo brings it back)`);
              }
              return;
            }
            state.activeMarkerIdx = idx;
            state.cursor = [...m.ijk];
            syncScrubberSliders();
            renderObjectDrawerList();
            refreshAllViews();
          };
          tagContainer.appendChild(item);
        });
      }

      function toggleLabelMeshVis(id, vis) {
        const entry = extractedLabelMeshes.get(id);
        if (entry) entry.mesh.visible = vis;
        request3D();
      }
      function toggleLabelMeshWire(id) {
        const entry = extractedLabelMeshes.get(id);
        if (entry)
          entry.mesh.material.wireframe = !entry.mesh.material.wireframe;
        request3D();
      }

      function placeMarkerAtCursor() {
        const id = state.tagMarkers.length + 1;
        const name = `Tag_${id} (Lbl ${state.paintLabelID})`;
        // a step of the step record (27_record.js, v5.0c): Undo takes the tag point away again
        recPush("tags", `placed "${name}"`);
        state.tagMarkers.push({
          id,
          name,
          ijk: [...state.cursor],
          color: labelDef(state.paintLabelID).color,
        });
        state.activeMarkerIdx = state.tagMarkers.length - 1;
        tagsChanged();
        refreshAllViews();
        showToast(
          `Placed Stereotaxic Marker Tag_${id} at [${state.cursor.join(", ")}]`,
        );
      }



      /*************************************************************************
       * 12. MODALS: RADIAL MENU, BATCH REMAP & FILE I/O (.nii / .tag)
       *************************************************************************/






      // Export painted voxels & markers in authentic MNI `.tag` ASCII format

      /*************************************************************************
       * 12B. UNIVERSAL NEUROIMAGING I/O ENGINE (.mnc, .mnc.gz, .nii, .nii.gz)
       *************************************************************************/

      // v5.0: any file's header (the ⓘ button of its row); default = the view-grid volume.
      // v5.0d (stage D, WP2): L = the file whose header this is (default: the view-grid volume when meta
      // is its header); its path goes on the line #hdrPath (layerPathText / layerPathTip, 12_layers.js)
      function renderHeaderInspectorModal(meta = state.volumeMeta, name = "", L = null) {
        const t = document.getElementById("headerTitleName");
        if (t) t.textContent = name ? ` · ${name}` : "";
        const pathEl = document.getElementById("hdrPath");
        const owner = L || (meta === state.volumeMeta && !isDemo ? anchorLayer : null);
        if (pathEl) {
          pathEl.textContent = owner ? `Path: ${layerPathText(owner)}` : "";
          pathEl.title = owner ? layerPathTip(owner) : "";
        }
        document.getElementById("hdrFormat").textContent = meta.format;
        document.getElementById("hdrMagic").textContent =
          `${meta.magicHex} (${meta.endian})`;
        document.getElementById("hdrDatatype").textContent = meta.datatype;
        document.getElementById("hdrDims").textContent =
          `${meta.dims.join(" × ")} (${meta.dimOrder})`;
        document.getElementById("hdrSteps").textContent =
          `${meta.step.map((s) => Number(s).toFixed(2)).join(", ")} mm`;
        document.getElementById("hdrStarts").textContent =
          `${meta.start.map((s) => Number(s).toFixed(1)).join(", ")} mm`;
        document.getElementById("hdrScalingInfo").textContent =
          meta.scalingText;

        const aff = meta.affine4x4
          .map(
            (row) =>
              "[ " +
              row
                .map(
                  (v) =>
                    (v >= 0 ? " " : "") + Number(v).toFixed(4).padStart(8, " "),
                )
                .join("  ") +
              " ]",
          )
          .join("\n");
        document.getElementById("hdrAffineMatrix").textContent = aff;
        document.getElementById("hdrHistory").textContent =
          meta.history || "No provenance history attribute recorded.";
        if (meta === state.volumeMeta)
          document.getElementById("badgeActiveFormat").textContent =
            meta.format.split(" ")[0] +
            (meta.format.includes("GZIP") ? "+GZ" : "");
      }

      // MARVIN 1.2: where the status box lies, so that it
      // never covers a picture (css/ui50.css, "the bottom strip and the status box").
      //   Mouse layout: in the bottom strip, in the hint pill's place (left edge from the CSS); its right edge
      //   ends 8 px before the readout pill (#dpReadout) when that is drawn, else 12 px before the window's
      //   right edge. Only max-width is written here.
      //   Touch layout: exactly over the hint text of the status line (#hintLine); when that is not drawn or
      //   narrower than 120 px, over the whole status line (#statusLine); when neither is drawn, the CSS place.
      // Called by showToast and, while a message shows, on every window resize.
      // DEBUG CHECK: after showToast("x") in the Mouse layout, the box's right edge is at most
      // document.getElementById("dpReadout").getBoundingClientRect().left - 8 (when the readout is drawn).
      function placeToastBox(t) {
        // forget the place of the last message first, so the CSS place is the starting point
        t.style.left = "";
        t.style.top = "";
        t.style.bottom = "";
        t.style.width = "";
        t.style.height = "";
        t.style.maxWidth = "";
        const mouse = document.body.classList.contains("dp-mouse");
        if (mouse) {
          const ro = document.getElementById("dpReadout");
          // getClientRects() is empty for an element that is not drawn (display: none, or inside a hidden part)
          const roRect = ro && ro.getClientRects().length ? ro.getBoundingClientRect() : null;
          const left = t.getBoundingClientRect().left;
          const right = roRect && roRect.width > 0 ? roRect.left - 8 : window.innerWidth - 12;
          // never narrower than 160 px (a very narrow window: the box may then reach the readout)
          const room = Math.max(160, Math.floor(right - left));
          t.style.maxWidth = `${room}px`;
          return;
        }
        const hint = document.getElementById("hintLine");
        const line = document.getElementById("statusLine");
        let r = hint && hint.getClientRects().length ? hint.getBoundingClientRect() : null;
        if (!r || r.width < 120 || r.height < 8) r = line && line.getClientRects().length ? line.getBoundingClientRect() : null;
        if (!r || r.width < 1) return;
        t.style.left = `${Math.round(r.left)}px`;
        t.style.top = `${Math.round(r.top)}px`;
        t.style.bottom = "auto";
        t.style.width = `${Math.round(r.width)}px`;
        t.style.maxWidth = "none";
        t.style.height = `${Math.max(18, Math.round(r.height))}px`;
      }
      window.addEventListener("resize", () => {
        const t = document.getElementById("toastBanner");
        if (t && t.classList.contains("dp-toast-active")) placeToastBox(t);
      });

      // MARVIN 1.2 + MARVIN 1.4: announcements appear in a small fixed-height box in the bottom strip
      // (placeToastBox above), never over the views. Keeps id="toastBanner", the opacity 1 -> 0 timing,
      // and the optional <button data-toast-act>.
      // MARVIN 1.4 upgrades:
      //   - Message text is selectable (`user-select: text` in css/ui50.css) so users can highlight & copy paths.
      //   - Auto-hide timer pauses while hovering `#toastBanner` or while text inside it is selected.
      //   - Automatically detects saved file/folder paths (or `opts.copyPath`), records them in
      //     `recentSavedPaths`, and attaches a compact SVG icon Copy button (`data-toast-copy`) with
      //     zero inner text nodes so `#toastBanner.textContent` stays byte-identical for legacy checks.
      const TOAST_COPY_SVG = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
      function toastSelectionInside(t) {
        try {
          const sel = window.getSelection && window.getSelection();
          if (!sel || sel.isCollapsed || !sel.anchorNode) return false;
          return t.contains(sel.anchorNode) || (sel.focusNode && t.contains(sel.focusNode));
        } catch (err) {
          return false;
        }
      }
      function bindToastHoverPause(t) {
        if (!t || t._hoverBound) return;
        t._hoverBound = true;
        t.addEventListener("mouseenter", () => {
          t._hovered = true;
          clearTimeout(t._timer);
        });
        t.addEventListener("mouseleave", () => {
          t._hovered = false;
          if (!t.classList.contains("dp-toast-active")) return;
          if (toastSelectionInside(t)) return;
          if (typeof t._scheduleHide === "function") t._scheduleHide(2200);
        });
      }
      function showToast(msg, opts = {}) {
        const t = document.getElementById("toastBanner");
        if (!t) return;
        bindToastHoverPause(t);
        const text = String(msg ?? "");
        t.textContent = "";
        const msgEl = document.createElement("span");
        msgEl.className = "dp-toast-msg";
        msgEl.textContent = text;
        t.append(msgEl);
        t.title = text;
        const copyPath =
          (opts && typeof opts.copyPath === "string" && opts.copyPath.trim()) ||
          (typeof extractPathFromText === "function" ? extractPathFromText(text) : "");
        if (copyPath && typeof recordSavedPath === "function") {
          recordSavedPath(copyPath, text.slice(0, 80));
        }
        if (copyPath) {
          const cb = document.createElement("button");
          cb.type = "button";
          cb.className = "dp-toast-copy";
          cb.dataset.toastCopy = copyPath;
          cb.title = `Copy path: ${copyPath}`;
          cb.setAttribute("aria-label", `Copy path ${copyPath}`);
          cb.innerHTML = TOAST_COPY_SVG;
          cb.addEventListener("click", (ev) => {
            ev.stopPropagation();
            if (typeof copyPathToClipboard === "function") {
              copyPathToClipboard(copyPath).then((ok) => {
                cb.classList.toggle("dp-toast-copied", !!ok);
                setTimeout(() => cb.classList.remove("dp-toast-copied"), 1400);
              });
            }
          });
          t.append(cb);
        }
        const act = opts && opts.action && typeof opts.action.run === "function" ? opts.action : null;
        t.classList.toggle("dp-toast-has-act", !!act);
        if (act) {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "dp-toast-act";
          b.dataset.toastAct = "1";
          b.textContent = act.label;
          b.addEventListener("click", () => {
            b.remove();
            t.classList.remove("dp-toast-has-act", "dp-toast-active");
            t.style.opacity = "0";
            t.style.pointerEvents = "none";
            document.body.classList.remove("dp-toast-shown");
            act.run();
          });
          t.append(" ", b);
        }
        t.classList.add("dp-toast-active");
        document.body.classList.add("dp-toast-shown");
        placeToastBox(t);
        t.style.opacity = "1";
        t.style.pointerEvents = "auto";
        clearTimeout(t._timer);
        const ms = Math.min(10000, Math.max(act ? 8000 : copyPath ? 4500 : 2200, 1000 + text.length * 45));
        t._scheduleHide = (delay) => {
          clearTimeout(t._timer);
          t._timer = setTimeout(() => {
            if (t._hovered || toastSelectionInside(t)) {
              t._scheduleHide(1800);
              return;
            }
            t.classList.remove("dp-toast-active");
            document.body.classList.remove("dp-toast-shown");
            t.style.opacity = "0";
            t.style.pointerEvents = "none";
            if (act) {
              const btn = t.querySelector("[data-toast-act]");
              if (btn) btn.remove();
              t.classList.remove("dp-toast-has-act");
            }
          }, delay);
        };
        t._scheduleHide(ms);
      }
