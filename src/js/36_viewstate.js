      /*************************************************************************
       * 36. MARVIN 1.1: SAVE VIEW / OPEN VIEW, SAVE PICTURE (PNG)
       *************************************************************************/
      // What they do:
      //   - Save view writes one small JSON file ("marvin-view", version 1) with the crosshair in world mm,
      //     the zoom and framing of each Display view and the layout (which view is large, 3D or profile in
      //     the fourth panel). Open view (or the launcher's --view FILE) puts the views back. World mm
      //     (not voxel numbers) so a view saved on one file also places another file of the same head.
      //   - Save picture writes one PNG of the views as they are on screen: the slices with the crosshair,
      //     the label maps, the orientation letters (all drawn on the view canvases by 03_render.js), the
      //     3D view (rendered by three.js right before it is copied), and a colour bar of the volume shown in
      //     the Colour panel, drawn here (the panel's colour bar is a page element, not part of a view).
      //   - With the launcher's --png FILE the page saves the picture by itself once the files are open and
      //     sends it to the launcher (29_launcher.js launcherSendPicture); --png refuses an existing file
      //     unless --overwrite (3A, checked by marvin_open.py).
      // Only the Display workspace is saved as a view: Register's columns have their own crosshairs per
      // volume, which this file format does not describe (a note says so). The picture works in both.
      //
      // The view file, with an example value for each field:
      //   {
      //     "kind": "marvin-view", "version": 1,
      //     "app": "MARVIN 1.1 (2026-11-16)",          the page that wrote it (information only)
      //     "saved": "2026-11-16T19:40:00.000Z",        when (information only)
      //     "crosshair_mm": [1.5, -20.0, 12.25],        world coordinates of the crosshair, mm
      //     "layout": { "large": "axial" | "sagittal" | "coronal" | "fourth" | null,
      //                 "fourth": "3d" | "profile" },
      //     "views": [ { "plane": "sagittal", "zoom": 1, "centre_mm": [x, y, z] }, … coronal, axial ]
      //   }
      // zoom = 1 is "fit the picture" (the zoom of a new view); centre_mm = the world point shown at the
      // middle of the view, so the framing survives another window size (pan in screen pixels would not).
      const VIEWSTATE_KIND = "marvin-view";
      const VIEWSTATE_VERSION = 1;
      // The plane names of the file, in the order of VIEW_IDS (03_render.js): axis 0, 1, 2
      const VIEWSTATE_PLANES = ["sagittal", "coronal", "axial"];
      // The fourth panel's id; the three slice panels' ids are VIEW_IDS[axis].panelId
      const VIEWSTATE_FOURTH_PANEL = "panelFourth";
      // Height in CSS pixels of the colour-bar band added under the views in the picture
      const PICTURE_BAR_HEIGHT = 30;

      // ---------- small helpers ----------

      // The panel id of a "large" value of the file (null: four views)
      function viewStatePanelOf(large) {
        if (large === "fourth") return VIEWSTATE_FOURTH_PANEL;
        const axis = VIEWSTATE_PLANES.indexOf(large);
        return axis >= 0 ? VIEW_IDS[axis].panelId : null;
      }
      // The "large" value of the file for the panel that is large now (ui50.maxPanel, 20_ui50.js)
      function viewStateLargeNow() {
        const panelId = ui50.maxPanel;
        if (!panelId) return null;
        if (panelId === VIEWSTATE_FOURTH_PANEL) return "fourth";
        const axis = VIEW_IDS.findIndex((d) => d.panelId === panelId);
        return axis >= 0 ? VIEWSTATE_PLANES[axis] : null;
      }
      // The scan's file name without its extension, with characters other than letters, digits, "_", "."
      // and "-" replaced by "_" (as exportBaseName of 08_io.js does), for the names of the saved files.
      // Example: "sub 01_T1w.nii.gz" -> "sub_01_T1w".
      function viewStateBaseName() {
        const withoutExtension = String(state.volumeMeta.filename || "volume").replace(/\.(nii|mnc|img|hdr)(\.gz)?$|\.mg[hz]$/i, "");
        return withoutExtension.replace(/[^\w.-]+/g, "_");
      }
      // True when x is an array of three finite numbers
      function isPoint3(x) {
        return Array.isArray(x) && x.length === 3 && x.every((v) => typeof v === "number" && Number.isFinite(v));
      }
      // Draws the views now, in this task (renderFrame of 03_render.js, without waiting for the next
      // animation frame: a background tab may never get one, and the --png flow must not hang on it)
      function drawViewsNow() {
        markViewsDirty(true);
        renderFrame();
      }

      // ---------- the view at the middle of one slice view ----------
      // A view draws its slice image (W × H pixels, u to the right, v down) at offsetX + u * scaleX,
      // offsetY + v * scaleY (computeViewMetrics). Image pixel u covers [u, u + 1), so the voxel centre
      // of column c is at u = c + 0.5. Rows run the other way: image row v shows voxel H - 1 - v along the
      // vertical axis (spaceVoxelToUV). The third axis is the slice (state.cursor).

      // The continuous grid voxel [i, j, k] shown at canvas point (x, y) (CSS px) of Display view v
      function viewPointToGridVoxel(v, x, y) {
        const m = computeViewMetrics(v);
        const [ua, va] = sliceAxes(v.axis);
        const u = (x - m.offsetX) / m.scaleX;
        const r = (y - m.offsetY) / m.scaleY;
        const ijk = state.cursor.slice();
        ijk[ua] = u - 0.5;
        ijk[va] = m.H - 0.5 - r;
        return ijk;
      }
      // Sets zoom and pan of Display view v so that grid voxel `ijk` (continuous) is at the middle of the view
      function centreViewOnGridVoxel(v, zoom, ijk) {
        const [ua, va] = sliceAxes(v.axis);
        v.zoom = Math.max(0.25, Math.min(64, zoom));
        v.panX = 0;
        v.panY = 0;
        // the metrics without pan; then the pan that moves the point to the middle (zoomView's formula)
        const m = computeViewMetrics(v);
        const u = ijk[ua] + 0.5;
        const r = m.H - 0.5 - ijk[va];
        v.panX = v.cssW / 2 - u * m.scaleX - m.offsetX;
        v.panY = v.cssH / 2 - r * m.scaleY - m.offsetY;
        v.overlayDirty = true;
      }

      // ---------- Save view ----------

      // The view of the Display workspace now, as the object of the view file
      function collectViewState() {
        const toWorld = anchorToWorld();
        const views3 = [];
        for (let axis = 0; axis < 3; axis++) {
          const v = views[axis];
          // a view that was never drawn (hidden by a large view) has no size: its middle is the crosshair
          const centre = v.cssW > 0 && v.cssH > 0 ? viewPointToGridVoxel(v, v.cssW / 2, v.cssH / 2) : state.cursor.slice();
          views3.push({ plane: VIEWSTATE_PLANES[axis], zoom: +v.zoom.toFixed(6), centre_mm: m4Apply(toWorld, centre).map((x) => +x.toFixed(4)) });
        }
        return {
          kind: VIEWSTATE_KIND,
          version: VIEWSTATE_VERSION,
          app: `MARVIN ${APP_VERSION}`,
          saved: new Date().toISOString(),
          crosshair_mm: m4Apply(toWorld, state.cursor).map((x) => +x.toFixed(4)),
          layout: { large: viewStateLargeNow(), fourth: state.fourthMode === "profile" ? "profile" : "3d" },
          views: views3,
        };
      }

      // Checks a parsed view file. Returns "" when it can be used, else the reason in plain words.
      function viewStateProblem(obj) {
        if (!obj || typeof obj !== "object") return "not a JSON object";
        if (obj.kind !== VIEWSTATE_KIND) return `not a MARVIN view file (kind "${obj.kind}", expected "${VIEWSTATE_KIND}")`;
        if (obj.version !== VIEWSTATE_VERSION) return `view file version ${obj.version}: this page reads version ${VIEWSTATE_VERSION}`;
        if (!isPoint3(obj.crosshair_mm)) return "crosshair_mm is not three numbers";
        if (obj.views !== undefined && !Array.isArray(obj.views)) return "views is not a list";
        return "";
      }

      // Save view…: writes the view file safely (name from the scan: <scan>_view.json)
      // MARVIN 1.3: works in both Display and Register workspaces and routes through safeSaveFile().
      async function saveViewFile() {
        toggleViewStateMenu(false);
        if (!anchorLayer || isDemo) return showToast("Save view: open a scan first");
        const doc = collectViewState();
        if (typeof regActive === "function" && regActive()) {
          doc.workspace = "register";
          const tgt = typeof regTarget === "function" ? regTarget() : null;
          const sp = tgt && typeof regSpaceOf === "function" ? regSpaceOf(tgt) : null;
          if (sp && typeof regCursorWorld === "function") {
            doc.crosshair_mm = regCursorWorld(sp).map((x) => +x.toFixed(4));
          }
        }
        const text = JSON.stringify(doc, null, 2) + "\n";
        const name = `${viewStateBaseName()}_view.json`;
        const res = await safeSaveFile(new Blob([text], { type: "application/json" }), name, {
          title: "Save view (.json)",
        });
        if (res && res.method === "test-stub") {
          showToast(`View saved as ${name} (crosshair, zoom and framing of each view, layout)`);
        }
      }

      // ---------- Open view ----------

      // Puts a view file's view back. Order (each step needs the one before): the layout (which view is
      // large; the views then have new sizes, so they are drawn once), the crosshair (nearest voxel of the
      // view grid), then zoom and framing of each view from its centre_mm. Returns { ok, text }.
      function applyViewState(obj) {
        const problem = viewStateProblem(obj);
        if (problem) return { ok: false, text: `This view file cannot be used: ${problem}` };
        if (!anchorLayer || isDemo) return { ok: false, text: "Open view: open a scan first (the view is placed on its world coordinates)" };
        if (typeof regActive === "function" && regActive()) setWorkspaceMode("display");
        // 1. layout (flush Mouse dock / start-screen visibility before measuring view sizes)
        if (typeof dpcRefresh === "function") dpcRefresh();
        const layout = obj.layout && typeof obj.layout === "object" ? obj.layout : {};
        if (layout.fourth === "profile" || layout.fourth === "3d") switchFourthMode(layout.fourth);
        const wantedPanel = viewStatePanelOf(layout.large === undefined ? null : layout.large);
        if ((ui50.maxPanel || null) !== wantedPanel) toggleViewMax(wantedPanel || ui50.maxPanel);
        drawViewsNow();
        // 2. crosshair: world mm -> grid voxel (setCursor rounds to the nearest voxel and keeps it inside)
        const toGrid = m4Inv(anchorToWorld());
        const cross = m4Apply(toGrid, obj.crosshair_mm);
        const outside = cross.some((c, a) => c < -0.5 || c > viewDims()[a] - 0.5);
        setCursor(cross);
        // 3. zoom and framing
        const list = Array.isArray(obj.views) ? obj.views : [];
        for (let axis = 0; axis < 3; axis++) {
          const saved = list.find((x) => x && x.plane === VIEWSTATE_PLANES[axis]);
          if (!saved) continue;
          const zoom = typeof saved.zoom === "number" && Number.isFinite(saved.zoom) ? saved.zoom : 1;
          const v = views[axis];
          if (!(v.cssW > 0 && v.cssH > 0) || !isPoint3(saved.centre_mm)) {
            // hidden view (another view is large): zoom only, centred as a new view
            v.zoom = Math.max(0.25, Math.min(64, zoom));
            v.panX = v.panY = 0;
            continue;
          }
          centreViewOnGridVoxel(v, zoom, m4Apply(toGrid, saved.centre_mm));
        }
        drawViewsNow();
        scheduleRender();
        return { ok: true, text: outside ? "View opened; its crosshair was outside this scan, so it was moved to the nearest voxel inside" : "View opened" };
      }

      // Open view…: asks for a .json file and applies it
      function openViewFileDialog() {
        toggleViewStateMenu(false);
        const input = document.createElement("input");
        input.type = "file";
        input.accept = ".json,application/json";
        input.onchange = async () => {
          const file = input.files && input.files[0];
          if (!file) return;
          let obj = null;
          try {
            obj = JSON.parse(await file.text());
          } catch (err) {
            return showToast(`${file.name}: not JSON (${err.message})`);
          }
          const r = applyViewState(obj);
          showToast(r.ok ? `${r.text} (${file.name})` : r.text);
        };
        input.click();
      }

      // ---------- Save picture ----------

      // The elements whose pixels go into the picture: every visible canvas of the workspace grid shown now
      // (#viewGrid in Display, #regGrid in Register's columns). Returns { root, canvases }.
      function pictureSources() {
        const inRegister = typeof regActive === "function" && regActive();
        const root = document.getElementById(inRegister ? "regGrid" : "viewGrid");
        const canvases = [];
        if (!root) return { root, canvases };
        for (const c of root.querySelectorAll("canvas")) {
          const r = c.getBoundingClientRect();
          // offsetParent is null for an element inside display: none (a hidden panel)
          if (r.width < 2 || r.height < 2 || c.offsetParent === null || !c.width || !c.height) continue;
          canvases.push(c);
        }
        return { root, canvases };
      }

      // The colour bar of the volume shown in the Colour panel, drawn into ctx at (x, y), w × h CSS px
      // (ctx already scaled to device pixels). Colours: getLUT32 (02_luts.js) of the panel's colour map;
      // numbers: Mmin and Mmax in the file's units (displayToReal / formatReal, 01_core.js).
      function drawPictureColourBar(ctx, x, y, w, h, textColour) {
        if (!dispLayer) return;
        const lut = getLUT32(state.lutName, state.lutInvert);
        const barX = x + 70,
          barW = Math.max(40, Math.min(360, w - 260)),
          barY = y + 8,
          barH = h - 16;
        // one rectangle per colour level, from Mmin (left) to Mmax (right)
        for (let level = 0; level < 256; level++) {
          const packed = lut[level];
          // getLUT32 packs little-endian ABGR: red in the low byte
          const red = packed & 255,
            green = (packed >>> 8) & 255,
            blue = (packed >>> 16) & 255;
          ctx.fillStyle = `rgb(${red},${green},${blue})`;
          const left = barX + (level * barW) / 256;
          ctx.fillRect(left, barY, barW / 256 + 0.6, barH);
        }
        ctx.strokeStyle = textColour;
        ctx.lineWidth = 1;
        ctx.strokeRect(barX - 0.5, barY - 0.5, barW + 1, barH + 1);
        ctx.fillStyle = textColour;
        ctx.font = "12px Inter, system-ui, sans-serif";
        ctx.textBaseline = "middle";
        ctx.textAlign = "right";
        ctx.fillText(formatReal(displayToReal("SEL", state.lutMin)), barX - 6, barY + barH / 2);
        ctx.textAlign = "left";
        ctx.fillText(formatReal(displayToReal("SEL", state.lutMax)), barX + barW + 6, barY + barH / 2);
        const name = `${fileTag(dispLayer)} · ${LUT_NAMES[state.lutName] || state.lutName}${state.lutInvert ? " (inverted)" : ""}`;
        ctx.fillText(name, barX + barW + 70, barY + barH / 2);
      }

      // One canvas with the picture. The views keep their places and sizes on screen; the scale is the
      // views' own device-pixel ratio, so the PNG has the screen's sharpness. Returns the canvas, or
      // throws an Error with a sentence for the person.
      function composePicture({ colourBar = true } = {}) {
        if (document.body.classList.contains("dp-guide-open")) throw new Error("close Instructions / About first: the views are hidden");
        drawViewsNow();
        const { root, canvases } = pictureSources();
        if (!root || !canvases.length) throw new Error("no view is shown");
        const rootRect = root.getBoundingClientRect();
        // the largest device-pixel ratio of the sources (the slice canvases use maxDPR())
        let scale = 1;
        for (const c of canvases) scale = Math.max(scale, c.width / c.getBoundingClientRect().width);
        const barHeight = colourBar && dispLayer ? PICTURE_BAR_HEIGHT : 0;
        const out = document.createElement("canvas");
        out.width = Math.round(rootRect.width * scale);
        out.height = Math.round((rootRect.height + barHeight) * scale);
        const ctx = out.getContext("2d");
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        // background: the page's own background colour (theme), so gaps between views look as on screen
        const pageStyle = getComputedStyle(document.body);
        ctx.fillStyle = pageStyle.backgroundColor || "#05070a";
        ctx.fillRect(0, 0, rootRect.width, rootRect.height + barHeight);
        for (const c of canvases) {
          const r = c.getBoundingClientRect();
          // the 3D view: WebGL clears its buffer after showing it, so it is rendered again right before the copy
          if (typeof threeRenderer !== "undefined" && threeRenderer && c === threeRenderer.domElement && threeScene && threeCamera) {
            if (typeof sync3DSceneFrame === "function") sync3DSceneFrame();
            threeRenderer.render(threeScene, threeCamera);
          }
          ctx.drawImage(c, r.left - rootRect.left, r.top - rootRect.top, r.width, r.height);
        }
        if (barHeight) drawPictureColourBar(ctx, 0, rootRect.height, rootRect.width, barHeight, pageStyle.color || "#e2e8f0");
        return out;
      }

      // The picture as PNG bytes (a Blob). Uses MARVIN 1.4 theme-independent high-DPI compositor
      // (`pictureBlobV14` in `41_pngexport.js`) when available, preserving `composePicture()` above
      // for legacy unit checks.
      function pictureBlob(options = {}) {
        if (typeof pictureBlobV14 === "function") return pictureBlobV14(options);
        const canvas = composePicture(options);
        return new Promise((resolve, reject) => {
          canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("the browser could not make the PNG"))), "image/png");
        });
      }

      // Save picture…: saves <scan>_picture.png safely via safeSaveFile()
      async function savePictureFile(options = {}) {
        toggleViewStateMenu(false);
        if (!anchorLayer || isDemo) return showToast("Save picture: open a scan first");
        try {
          const blob = await pictureBlob(options);
          const name = `${viewStateBaseName()}_picture.png`;
          const res = await safeSaveFile(blob, name, {
            title: "Save picture (PNG)",
          });
          if (res && res.method === "test-stub") {
            showToast(`Picture saved as ${name} (${fmtBytes(blob.size)})`);
          }
        } catch (err) {
          showToast(`Save picture: ${err.message}`);
        }
      }

      // ---------- the View menu of the top bar ----------
      function viewStateMenuOpen() {
        const m = document.getElementById("viewStateMenu");
        return !!m && !m.classList.contains("hidden");
      }
      function toggleViewStateMenu(force) {
        const m = document.getElementById("viewStateMenu"),
          b = document.getElementById("btnViewState");
        if (!m) return;
        const open = typeof force === "boolean" ? force : m.classList.contains("hidden");
        m.classList.toggle("hidden", !open);
        if (open && b) {
          // MARVIN 1.3: #viewStateMenu is position: fixed (css/ui50.css) so it never
          // gets clipped by header { overflow-x: auto; height: 44px }, and clamped inside the viewport.
          const r = b.getBoundingClientRect();
          const mh = m.offsetHeight || 130;
          const top = Math.max(8, Math.min(window.innerHeight - mh - 8, Math.round(r.bottom + 4)));
          const right = Math.max(8, Math.round(window.innerWidth - r.right));
          m.style.top = `${top}px`;
          m.style.right = `${right}px`;
        }
        if (b) b.setAttribute("aria-expanded", String(open));
        if (open) {
          if (typeof closeCtxMenu === "function") closeCtxMenu();
          if (typeof toggleHelpMenu === "function") toggleHelpMenu(false);
        }
      }
      // A press outside the menu closes it
      document.addEventListener(
        "pointerdown",
        (e) => {
          const m = document.getElementById("viewStateMenu");
          if (m && !m.classList.contains("hidden") && !e.target.closest("#viewStateMenu, #btnViewState")) toggleViewStateMenu(false);
        },
        true,
      );
