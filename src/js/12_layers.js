      /*************************************************************************
       * 16. LAYERS: several volumes and label maps, each with its own grid and transform
       *************************************************************************/
      // The slice views show the voxel planes of one volume, the "view grid" (anchor),
      // placed in the world by the view frame P (see anchorToWorld). Every layer, the
      // view-grid volume included, is resampled on the fly while a slice is drawn: the
      // view voxel p maps to the layer voxel q = M p with
      //     M = inv(A_layer) · inv(T_layer) · P
      // (A = voxel → world from the file header, T = the layer's transform, see 15).
      // Nothing is resampled permanently, so moving a layer is exact and reversible.
      // The editable segmentation (labelVolume) always lives on the anchor grid.
      // Every volume is kept in memory in the axis order closest to RAS (see orientFor),
      // so the views show the standard neurological orientation for any file.
      const layers = []; // drawing order: index 0 is drawn first (bottom)
      let anchorLayer = null; // its data is volumeT1
      let selectedLayer = null; // highlighted in the Layers panel
      let dispLayer = null; // the volume whose colour settings are in `state` (Colour panel)
      // Real-value range of the volume shown in the Colour panel (histogram, window numbers)
      Object.defineProperty(realRange, "SEL", { get: () => (dispLayer || anchorLayer || { realRange: realRange.T1 }).realRange || realRange.T1 });
      let layerSeq = 0;
      const layerUI = { open: false, legend: null };
      // MARVIN 1.0 (LP3b, plan 11.2): there is no built-in FreeSurfer label table any more (its names and
      // colours were FreeSurfer data). A label file opened without its own table gets the colour table
      // the user loaded last (N2, below), or automatic colours and the names "Label 17", ….
      const AUTO_LUT_NAME = "Automatic colours";

      function makeLayer(kind, o) {
        const meta = o.meta;
        const L = {
          id: ++layerSeq,
          kind, // "volume" | "labels"
          name: o.name || meta.filename || `Layer ${layerSeq}`,
          fileName: meta.filename || o.name || "",
          meta,
          dims: meta.dims.slice(),
          A: m4Copy(meta.affine4x4),
          data: o.data,
          nanMask: o.nanMask || null,
          scale: o.scale || 1,
          realRange: o.realRange ? o.realRange.slice() : [0, 1000],
          compact: o.compact || null,
          fingerprint: o.fingerprint || "",
          visible: true,
          opacity: o.opacity ?? 1,
          interp: kind === "labels" ? "nearest" : "linear",
          disp: normalizeDisp(o.disp),
          lut: kind === "labels" ? o.lut || defaultLabelLut() : null,
          outline: false,
          checker: false,
          // v5.0d (WP1b): a label file's host, the id of the volume it is drawn on in Register (null:
          // none; set by labelHostOf in 24_register.js when the file is added)
          hostId: null,
          // the Undo / Redo steps of the transform are in the step record (27_record.js), not here
          xfm: { T0: m4Identity(), p: xfmParamsIdentity(), c: [0, 0, 0], source: "", log: [] },
          T: m4Identity(),
          M: m4Identity(),
          fast: true,
        };
        L.xfm.c = m4Apply(L.A, L.dims.map((n) => (n - 1) / 2));
        return L;
      }
      function layerBytes(L) {
        return L.data ? L.data.byteLength : 0;
      }
      function layerKindText(L) {
        if (L.kind === "labels") return `labels (${L.data.BYTES_PER_ELEMENT * 8}-bit)`;
        return L.compact ? "8-bit compact" : "32-bit float";
      }
      function findLayer(id) {
        return layers.find((L) => L.id === id) || null;
      }
      function volumeLayers() {
        return layers.filter((L) => L.kind === "volume");
      }

      // ---------- label colour tables of label layers ----------
      function makeLabelLut(rows, name) {
        const map = new Map(),
          c32 = new Uint32Array(65536);
        for (const r of rows) {
          if (!Number.isInteger(r.id) || r.id <= 0) continue;
          const color = rgbToHex(hexToRgb(r.color || autoLabelColor(r.id)));
          const d = { id: r.id, name: r.name || `Label ${r.id}`, color, rgb: hexToRgb(color), visible: r.visible !== false };
          map.set(r.id, d);
          if (r.id < 65536) c32[r.id] = packLabelColor(d);
        }
        return { name, map, c32, big: new Map() };
      }
      // ---------- the last colour table the user loaded (MARVIN 1.0) ----------
      // When the user loads a colour table (Layers "Load colour table…", the New segmentation dialog,
      // or a table file in the Open dialog), its rows are kept in this browser's localStorage, like the
      // settings. Label files opened later without their own table get it as their default. This
      // replaces part of the removed built-in FreeSurfer table: load your own FreeSurferColorLUT.txt
      // once, and FreeSurfer label files show "Left-Hippocampus" etc. again.
      // Stored value: JSON {version: 1, name: "FreeSurferColorLUT.txt", saved: ISO time,
      //   rows: [{id, name, color "#rrggbb", visible}]}. Private windows or blocked storage: nothing is
      //   kept, and the defaults stay automatic colours.
      const LAST_LUT_KEY = "marvin-last-colour-table";
      // Remember `rows` (as returned by parseLabelTableText, ids > 0) under the file name `name`.
      // Returns true when the table was stored.
      function rememberLabelTable(rows, name) {
        const kept = rows
          .filter((r) => Number.isInteger(r.id) && r.id > 0)
          .map((r) => ({ id: r.id, name: r.name || "", color: r.color || "", visible: r.visible !== false }));
        if (!kept.length) return false;
        try {
          localStorage.setItem(LAST_LUT_KEY, JSON.stringify({ version: 1, name: String(name || "colour table"), saved: new Date().toISOString(), rows: kept }));
          return true;
        } catch (e) {
          return false; // storage full, private window or blocked: the table is used, only not remembered
        }
      }
      // The remembered table, {name, rows}, or null (none stored, or not readable)
      function rememberedLabelTable() {
        try {
          const doc = JSON.parse(localStorage.getItem(LAST_LUT_KEY) || "null");
          if (!doc || doc.version !== 1 || !Array.isArray(doc.rows) || !doc.rows.length) return null;
          return { name: String(doc.name || "colour table"), rows: doc.rows };
        } catch (e) {
          return null;
        }
      }
      // Default colour table of a label file opened without its own table: the remembered table, named
      // "<file> (last loaded)", or an empty table (automatic colours, names "Label <id>").
      // DEBUG CHECK: defaultLabelLut().name is "FreeSurferColorLUT.txt (last loaded)" after that file was
      // loaded once, and "Automatic colours" in a fresh browser.
      function defaultLabelLut() {
        const last = rememberedLabelTable();
        if (last) return makeLabelLut(last.rows, `${last.name} (last loaded)`);
        return makeLabelLut([], AUTO_LUT_NAME);
      }
      function segmentationLut() {
        return makeLabelLut(labelTableToJSON(), "Segmentation label table");
      }
      function lutColor(lut, id) {
        if (id < 65536) {
          let c = lut.c32[id];
          if (c === 0) c = lut.c32[id] = packLabelColor({ visible: true, rgb: hexToRgb(autoLabelColor(id)) });
          return c;
        }
        let c = lut.big.get(id);
        if (c === undefined) {
          const d = lut.map.get(id);
          c = packLabelColor(d || { visible: true, rgb: hexToRgb(autoLabelColor(id)) });
          lut.big.set(id, c);
        }
        return c;
      }
      function lutName(lut, id) {
        const d = lut.map.get(id);
        return d ? d.name : `ID ${id} (not in the colour table)`;
      }

      // ---------- matrices ----------
      function layerTransform(L) {
        const x = L.xfm;
        return m4Mul(m4FromParams(x.p, x.c), x.T0);
      }
      // View frame P (view voxel → world mm). Without a segmentation the frame is fixed in
      // the world (P = A of the view grid): moving any volume, the first one included,
      // moves it on screen. With a segmentation open the views follow the segmented volume
      // (P = T · A), because the labels live on its voxels and painting needs the screen to
      // line up with them ("painting view"). While the Transform section is open
      // (viewFrame.preview) the frame is fixed in the world again ("Transform view"): the
      // moved volume moves on screen and its labels move with it (drawn through its matrix),
      // and painting pauses while it is shown moved (segEditBlocked).
      const viewFrame = { follows: false, preview: false };
      function viewFrameFollowsScan() {
        return !!(anchorLayer && labelVolume && !isDemo && !viewFrame.preview);
      }
      // The segmentation is shown moved: screen voxels are not the label voxels
      function segmentationShownMoved() {
        return !!(labelVolume && !isDemo && anchorLayer && !anchorLayer.fast);
      }
      // Label under a view voxel: through the segmented volume's matrix while it is shown
      // moved (nearest voxel, 0 outside its grid)
      function segLabelAtView(i, j, k) {
        if (!labelVolume) return 0;
        if (!segmentationShownMoved()) return labelVolume[idx3D(i, j, k)];
        // (layerVoxelOf: through the volume's warp too when it has one, v5.0d WP5)
        const q = layerVoxelOf(anchorLayer, i, j, k).map(Math.round);
        if (q.some((v, a) => !(v >= 0 && v < [NX, NY, NZ][a]))) return 0;
        return labelVolume[idx3D(q[0], q[1], q[2])];
      }
      // Short text of a layer's adjustment for messages ("shift x +12.0 mm, rotation 5.0°")
      function layerMoveText(L) {
        const p = L.xfm.p,
          parts = [];
        const sh = ["tx", "ty", "tz"].map((k, a) => (Math.abs(p[k]) > 1e-6 ? `${"xyz"[a]} ${p[k] >= 0 ? "+" : ""}${p[k].toFixed(1)} mm` : "")).filter(Boolean);
        if (sh.length) parts.push(`shift ${sh.join(", ")}`);
        const ro = ["rx", "ry", "rz"].map((k, a) => (Math.abs(p[k]) > 1e-6 ? `${"xyz"[a]} ${p[k].toFixed(1)}°` : "")).filter(Boolean);
        if (ro.length) parts.push(`rotation ${ro.join(", ")}`);
        if (["sx", "sy", "sz"].some((k) => Math.abs(Math.abs(p[k]) - 1) > 1e-6)) parts.push("scaled");
        if (!m4IsIdentity(L.xfm.T0, 1e-9)) parts.push("plus its base matrix");
        return parts.join(", ") || "moved";
      }
      // ---------- v5.0 stage B (5.2): the Display grid ----------
      // Without a segmentation (and not the demo) the Display views use a grid made from all visible
      // files ("automatic", Settings ▸ View grid): the direction of the view-grid volume (the first file,
      // or the one chosen with "Use as view grid"), per axis the finest voxel size of the visible files,
      // and an area that holds all of them. Its voxel centres lie on the voxel centres of the finest
      // file where that file's axes are parallel to the grid's, so the opening order does not matter.
      // Picture capped at VIEW_GRID_MAX px per side. With a segmentation open the grid is the
      // segmented volume's (painting needs screen pixels = label voxels), as in v4.6; Settings ▸
      // View grid = "First or chosen file" gives the v4.6 grid always.
      // The grid is made again only when the set of visible files, their grids or the view-grid volume
      // change (not while a file is moved by hand), so the picture does not jump during a drag.
      // state.cursor is in voxels of this grid; when the grid changes it keeps its world position.
      const VIEW_GRID_MAX = 2048;
      var viewGrid = { sig: null, auto: false, dims: [1, 1, 1], P: null, cursorP: null, cursorDims: null, epoch: 0, info: "" };
      function viewGridMode() {
        return typeof dpSettings === "object" && dpSettings && dpSettings.viewGrid === "file" ? "file" : "auto";
      }
      function viewGridAutoOn() {
        return !!(anchorLayer && !labelVolume && !isDemo && viewGridMode() === "auto");
      }
      function viewGridFiles() {
        return layers.filter((L) => L.visible && L.data);
      }
      const r6 = (x) => Math.round(x * 1e6) / 1e6;
      function viewGridSig() {
        if (!anchorLayer) return "none";
        if (!viewGridAutoOn()) return `file|${anchorLayer.id}|${viewFrameFollowsScan()}|${NX},${NY},${NZ}`;
        const parts = viewGridFiles().map((L) => `${L.id}:${L.dims.join(",")}:${L.A.flat().map(r6).join(",")}`);
        return `auto|${anchorLayer.id}|${viewGrid.epoch}|${parts.join(";")}`;
      }
      // the transforms changed in one go (a file loaded, a fit applied, undo): the area is made again
      function viewGridTransformsChanged() {
        if (!viewGrid) return;
        viewGrid.epoch++;
      }
      // setWorkspace(): the crosshair is now in voxels of the new view-grid volume
      function viewGridReset() {
        if (!viewGrid) return;
        viewGrid.sig = null;
        viewGrid.cursorP = m4Copy(state.volumeMeta.affine4x4);
        viewGrid.cursorDims = [NX, NY, NZ];
      }
      // mm step of a file's voxels along the unit direction u (smallest move that changes a voxel index)
      function fileStepAlong(W, u) {
        const B = m4Inv(W);
        const d = [0, 1, 2].map((r) => B[r][0] * u[0] + B[r][1] * u[1] + B[r][2] * u[2]);
        const m = Math.max(Math.abs(d[0]), Math.abs(d[1]), Math.abs(d[2]));
        return m > 0 ? 1 / m : Infinity;
      }
      function computeAutoGrid() {
        const A0 = anchorLayer.A;
        const st0 = axisLengths(A0);
        const U = [0, 1, 2].map((c) => [0, 1, 2].map((r) => A0[r][c] / st0[c])); // unit direction of each grid axis
        const Um = m4Identity();
        for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) Um[r][c] = U[c][r];
        const Ui = m4Inv(Um);
        const files = viewGridFiles();
        if (!files.includes(anchorLayer)) files.unshift(anchorLayer);
        const W = files.map((L) => m4Mul(L.T || m4Identity(), L.A));
        const steps = [0, 1, 2].map((a) => {
          let s = st0[a];
          for (const w of W) s = Math.min(s, fileStepAlong(w, U[a]));
          return Math.max(0.01, s);
        });
        // lattice origin per axis (in grid-direction coordinates): a voxel centre of the finest file
        // whose axis is parallel to this grid axis, else the view-grid volume's voxel centres
        const y0 = m4Apply(Ui, m4Apply(W[0], [0, 0, 0]));
        for (let a = 0; a < 3; a++) {
          let best = null;
          files.forEach((L, n) => {
            const w = W[n];
            for (let c = 0; c < 3; c++) {
              const col = [w[0][c], w[1][c], w[2][c]],
                len = Math.hypot(...col);
              const dot = (col[0] * U[a][0] + col[1] * U[a][1] + col[2] * U[a][2]) / len;
              if (Math.abs(Math.abs(dot) - 1) < 1e-6 && Math.abs(len - steps[a]) < 1e-6 * Math.max(1, len) && !best) best = n;
            }
          });
          if (best !== null) y0[a] = m4Apply(Ui, m4Apply(W[best], [0, 0, 0]))[a];
        }
        // area: the boxes of every file (voxel edges), in grid-direction coordinates
        const lo = [Infinity, Infinity, Infinity],
          hi = [-Infinity, -Infinity, -Infinity];
        files.forEach((L, n) => {
          const [nx, ny, nz] = L.dims;
          for (const x of [-0.5, nx - 0.5]) for (const y of [-0.5, ny - 0.5]) for (const z of [-0.5, nz - 0.5]) {
            const q = m4Apply(Ui, m4Apply(W[n], [x, y, z]));
            for (let a = 0; a < 3; a++) {
              lo[a] = Math.min(lo[a], q[a]);
              hi[a] = Math.max(hi[a], q[a]);
            }
          }
        });
        const dims = [0, 0, 0],
          org = [0, 0, 0];
        for (let a = 0; a < 3; a++) {
          let s = steps[a];
          if ((hi[a] - lo[a]) / s > VIEW_GRID_MAX) {
            // too many pixels: coarser, centred on the area
            s = steps[a] = (hi[a] - lo[a]) / VIEW_GRID_MAX;
            y0[a] = lo[a] + s / 2;
          }
          // voxel centres inside the area (a file's own box gives exactly its own voxels)
          const n0 = Math.ceil((lo[a] - y0[a]) / s - 1e-6),
            n1 = Math.floor((hi[a] - y0[a]) / s - 1e-6);
          dims[a] = Math.max(1, n1 - n0 + 1);
          org[a] = y0[a] + n0 * s;
        }
        const P = m4Identity();
        const o = m4Apply(Um, org);
        for (let c = 0; c < 3; c++) {
          for (let r = 0; r < 3; r++) P[r][c] = U[c][r] * steps[c];
        }
        for (let r = 0; r < 3; r++) P[r][3] = o[r];
        const fmt = (x) => (Math.abs(x - Math.round(x * 100) / 100) < 1e-9 ? String(Math.round(x * 100) / 100) : x.toFixed(3));
        viewGrid.info = `${steps.map(fmt).join(" × ")} mm`;
        return { dims, P };
      }
      // The Display grid: size (view voxels per axis) and P (view voxel → world mm)
      function refreshViewGrid() {
        if (!anchorLayer || !viewGrid) return;
        const sig = viewGridSig();
        if (sig === viewGrid.sig) return;
        viewGrid.auto = viewGridAutoOn();
        if (viewGrid.auto) {
          const g = computeAutoGrid();
          viewGrid.dims = g.dims;
          viewGrid.P = g.P;
        }
        viewGrid.sig = sig;
      }
      function viewDims() {
        return viewGrid && viewGrid.auto && anchorLayer ? viewGrid.dims.slice() : [NX, NY, NZ];
      }
      function viewStepMatrix() {
        return viewGrid && viewGrid.auto && anchorLayer ? viewGrid.P : state.volumeMeta.affine4x4;
      }
      function anchorToWorld() {
        if (!anchorLayer) return state.volumeMeta.affine4x4.map((r) => r.slice());
        if (viewGrid && viewGrid.auto) return m4Copy(viewGrid.P);
        return viewFrameFollowsScan() ? m4Mul(anchorLayer.T, anchorLayer.A) : m4Copy(anchorLayer.A);
      }
      // Display-grid voxel → voxel of the view-grid volume (3D scene, which is still in its voxels)
      function viewToAnchorVoxel(ijk) {
        if (!anchorLayer || !(viewGrid && viewGrid.auto)) return ijk.slice();
        return m4Apply(m4Inv(m4Mul(anchorLayer.T, anchorLayer.A)), m4Apply(viewGrid.P, ijk));
      }
      // The frame changes when a segmentation opens or closes (the crosshair keeps its world position,
      // see updateLayerMatrices), and a note says when the views start following a moved volume
      function viewFrameSwitched(follows) {
        const T = anchorLayer.T;
        viewFrame.follows = follows;
        if (m4IsIdentity(T, 1e-9)) return;
        markViewsDirty();
        if (viewFrame.quiet) return;
        if (follows && viewFrame.leftPreview)
          showToast(`Painting view: the views follow ${fileTag(anchorLayer)} again, so it is drawn at its file position. Its move is kept (${layerMoveText(anchorLayer)}); T shows it again.`);
        else if (follows)
          showToast(`Segmentation open: the views follow ${fileTag(anchorLayer)} (the labels live on its voxels). Open Transform (T) to see its move on screen.`);
        else if (viewFrame.preview && labelVolume && !isDemo)
          showToast(`Transform view: the views are fixed in the world, so ${fileTag(anchorLayer)} and its labels are shown moved. Painting pauses until Transform is closed.`);
        else showToast("The views are back in the world frame: every moved volume moves on screen");
      }
      // Transform section open / closed: world-fixed "Transform view" or the painting view
      function setViewFramePreview(on, { quiet = false } = {}) {
        on = !!on;
        if (viewFrame.preview === on) return;
        viewFrame.preview = on;
        viewFrame.leftPreview = !on;
        viewFrame.quiet = quiet;
        try {
          layersChanged();
        } finally {
          viewFrame.leftPreview = false;
          viewFrame.quiet = false;
        }
        if (typeof renderSegSection === "function") renderSegSection();
      }
      // The frame depends on whether a segmentation is open and on the visible files: when that
      // changed, the layer matrices are derived again (called whenever the views are marked for redrawing)
      function checkViewFrame() {
        if (!viewGrid) return;
        if (anchorLayer && (viewFrameFollowsScan() !== viewFrame.follows || viewGridSig() !== viewGrid.sig)) {
          updateLayerMatrices();
          renderLayersPanelSoon();
        }
      }
      function updateLayerMatrices() {
        for (const L of layers) L.T = layerTransform(L);
        if (!anchorLayer) return;
        const follows = viewFrameFollowsScan();
        const frameSwitch = follows !== viewFrame.follows;
        const sigBefore = viewGrid.sig;
        refreshViewGrid();
        const P = anchorToWorld(),
          D = viewDims();
        // a new grid or frame: the crosshair (and the tag points) keep their world position
        const cp = viewGrid.cursorP;
        if ((frameSwitch || sigBefore !== viewGrid.sig) && cp && !(viewGrid.cursorDims.join() === D.join() && m4Close(cp, P, 1e-9))) {
          const toNew = m4Mul(m4Inv(P), cp);
          const conv = (ijk) => m4Apply(toNew, ijk).map(Math.round);
          const c = conv(state.cursor);
          state.cursor = c.map((v, a) => Math.max(0, Math.min(D[a] - 1, v)));
          for (const mk of state.tagMarkers || []) mk.ijk = conv(mk.ijk);
          // the tag points kept for Undo / Redo (27_record.js) move to the new grid the same way
          if (typeof recConvertTags === "function") recConvertTags(conv);
          state.callipers = [];
          state.activeCalliperStart = null;
          state.hoverVoxel = null;
          for (const v of views) v.base = null;
          if (typeof syncScrubberSliders === "function") syncScrubberSliders();
        }
        viewGrid.cursorP = m4Copy(P);
        viewGrid.cursorDims = D.slice();
        if (frameSwitch) viewFrameSwitched(follows);
        for (const L of layers) {
          try {
            L.M = m4Mul(m4Inv(L.A), m4Inv(L.T), P);
          } catch (err) {
            L.M = m4Identity();
          }
          L.fast = L.dims.every((n, a) => n === D[a]) && m4IsIdentity(L.M, 1e-6);
          // v5.0d (stage D, WP5): a layer with a thin-plate spline warp (or a label file on a warped
          // host) is drawn and read through the warp's map instead of L.M (warpMapInMain, 23_warp.js:
          // pre = inverse(T_target) · P, post = inverse(A_L)); never the direct-indexing branch then
          L.warpMap = typeof warpMapInMain === "function" ? warpMapInMain(L, P) : null;
          if (L.warpMap) L.fast = false;
        }
        if (typeof regMatricesChanged === "function") regMatricesChanged();
      }
      function layersChanged(redraw = true) {
        updateLayerMatrices();
        if (redraw) markViewsDirty();
        renderLayersPanelSoon();
      }
      // World millimetres of a view-grid voxel and back (status bar, tags): the view frame
      function voxelToWorldMM(i, j, k) {
        if (!anchorLayer && !(state.volumeMeta && state.volumeMeta.affine4x4))
          return [(i - NX / 2) * VOXEL_STEP_MM, (j - NY / 2) * VOXEL_STEP_MM, (k - NZ / 2) * VOXEL_STEP_MM];
        return m4Apply(anchorToWorld(), [i, j, k]);
      }
      function worldMMToVoxel(wx, wy, wz) {
        return m4Apply(m4Inv(anchorToWorld()), [wx, wy, wz]).map(Math.round);
      }
      // v5.0d (stage D, WP1c, decision D12): the number of a file is its place in the Files list,
      // which is the drawing order: #1 = the bottom row (layers[0], drawn first), the top row has the
      // highest number. A file opened later goes on top and gets the next number (no other number
      // changes); a new order (grip ⠿, ▲ ▼, a Register column head) renumbers; closing a file closes up
      // the numbers above it; opening with "replace" starts again at #1. (5.0c counted the files
      // opened before L, so a new order did not change the numbers.) 0 for a file that is not open.
      function layerSlot(L) {
        return layers.indexOf(L) + 1;
      }
      // v5.0d (stage D, WP2, plan point 7): the path shown for a file: its full path when its folder is
      // known (L.fullPath, History.refreshLayerPaths), else the path it was given by (L.givenPath: a
      // pasted path, or the launcher's path in WP3), else only its name (a file chosen in the file dialog
      // or dragged in: the browser gives the page no folder). layerPathTip says which of the three it is.
      const LAYER_NAME_ONLY_TIP = "The browser gives only the file name. To see the full path, open its folder once with Open files ▸ Open folder…, paste its path, or open it with the launcher.";
      function layerPathText(L) {
        if (!L) return "";
        return L.fullPath || L.givenPath || L.fileName || L.name || "";
      }
      function layerPathTip(L) {
        if (L && L.fullPath) return "Full path on this computer";
        if (L && L.givenPath) return "The path this file was opened by (pasted, or sent by the launcher); the browser did not show its folder";
        return LAYER_NAME_ONLY_TIP;
      }
      // v5.0d (WP1c): the number before every file name. fileTag(L) -> "#2 mov.nii.gz"; the painted
      // segmentation ("seg", or its stand-in of segmentationPseudoLayer with id "seg") -> "Seg <name>";
      // a file that is no longer open keeps its plain name. fileTagHtml: the same as HTML, with the
      // number in the quieter grey (.dp-file-num) and the name escaped. Not used for names written
      // into saved files, names offered for saving, command lines and the event log (plan rule 2).
      function segTagName() {
        return History.segmentationName() || (isDemo ? "Demo labels" : "Labels");
      }
      function fileTag(L) {
        if (!L) return "";
        if (L === "seg" || L.id === "seg") return `Seg ${segTagName()}`;
        const n = layerSlot(L);
        return n ? `#${n} ${L.name}` : String(L.name);
      }
      function fileTagHtml(L) {
        if (!L) return "";
        if (L === "seg" || L.id === "seg") return `<span class="dp-file-num">Seg</span> ${escapeHtml(segTagName())}`;
        const n = layerSlot(L);
        return n ? `<span class="dp-file-num">#${n}</span> ${escapeHtml(L.name)}` : escapeHtml(L.name);
      }
      // A text kept from earlier (a step of the Steps list, the source of a transform) names files by
      // their plain names; on screen each open file's name gets its present number. A name that two open
      // files share goes to `prefer` (the file the text belongs to) when it is one of them, else to the
      // lowest number. Names inside a longer word or a path ("x/mov.nii.gz") are left alone.
      function fileTagText(text, prefer = null) {
        let out = String(text || "");
        // longest names first, so that "mov_labels.nii.gz" is never cut by a shorter name
        const names = [...new Set(layers.map((L) => L.name))].sort((a, b) => b.length - a.length);
        for (const name of names) {
          const same = layers.filter((L) => L.name === name);
          const L = prefer && same.includes(prefer) ? prefer : same[0];
          let at = out.indexOf(name);
          while (at >= 0) {
            const before = out.slice(Math.max(0, at - 8), at);
            // already numbered ("#2 mov.nii.gz"), inside a word or a path: leave it. The two patterns
            // look at the characters just before the name: /#\d+ $/ = "#", one or more digits, one
            // space, then the end (the name already has a number); /[\\/A-Za-z0-9_.-]$/ = one character
            // of a path or a file name (back slash, slash, letter, digit, "_", "." or "-") at the end
            const skip = /#\d+ $/.test(before) || /[\\/A-Za-z0-9_.-]$/.test(before);
            if (!skip) out = out.slice(0, at) + `#${layerSlot(L)} ` + out.slice(at);
            at = out.indexOf(name, at + name.length + (skip ? 0 : `#${layerSlot(L)} `.length));
          }
        }
        return out;
      }
      // v5.0d (WP1c): every place that shows a file number is redrawn in the same turn after the order
      // of the files changed or a file was opened or closed, so the next frame shows the new numbers:
      // the Files list (and its value list), the Colour panel's file name, the Transform panel, the
      // landmark table, the Steps list and the left bar's section lines. (Register's column heads follow
      // through regFilesChanged: the order of all files is part of its signature, 24_register.js.)
      function fileNumbersChanged() {
        if (layerUI.open) renderLayersPanel();
        else if (typeof renderLeftBarInfo === "function") renderLeftBarInfo();
        const lbl = document.getElementById("lblColourTarget");
        if (lbl && dispLayer) lbl.textContent = fileTag(dispLayer);
        if (typeof alignUI === "object" && alignUI.open && typeof renderAlignPanel === "function" && layers.includes(alignUI.layer)) renderAlignPanel();
        if (typeof renderLandmarkPanel === "function") renderLandmarkPanel();
        if (typeof renderRecordPanel === "function") renderRecordPanel();
        if (typeof updateValueReadouts === "function") updateValueReadouts();
        if (typeof renderViewMaskControls === "function") renderViewMaskControls();
        if (typeof renderRegObjectsPanel === "function") renderRegObjectsPanel();
        if (typeof renderHistoryWarnBar === "function") renderHistoryWarnBar();
      }

      // ---------- display settings: the Colour panel edits `dispLayer` ----------
      function normalizeDisp(d) {
        const src = d || {};
        const underMode = src.underMode || (src.under ? "transparent" : "clamp");
        const overMode = src.overMode || (src.over ? "transparent" : "clamp");
        const nanMode = src.nanMode === "color" ? "color" : "transparent";
        return {
          lutName: src.lutName || "gray",
          lutInvert: !!src.lutInvert,
          lutMin: Number.isFinite(src.lutMin) ? src.lutMin : 0,
          lutMax: Number.isFinite(src.lutMax) ? src.lutMax : 1000,
          under: underMode === "transparent",
          over: overMode === "transparent",
          underMode,
          underColor: src.underColor || "#000000",
          overMode,
          overColor: src.overColor || "#ffffff",
          nanMode,
          nanColor: src.nanColor || "#ff00ff",
        };
      }
      const dispScratch = normalizeDisp();
      // Keep legacy `state.underTransparent` / `state.overTransparent` mutations (e.g. older callers)
      // synchronized with `state.underMode` / `state.overMode`.
      function stateRangeMode(which) {
        const tr = which === "under" ? !!state.underTransparent : !!state.overTransparent;
        const m = which === "under" ? state.underMode : state.overMode;
        if (tr) return "transparent";
        return m === "color" ? "color" : "clamp";
      }
      function captureDisp(L) {
        if (!L) return;
        const underMode = stateRangeMode("under");
        const overMode = stateRangeMode("over");
        const nanMode = state.nanMode === "color" ? "color" : "transparent";
        L.disp = {
          lutName: state.lutName,
          lutInvert: state.lutInvert,
          lutMin: state.lutMin,
          lutMax: state.lutMax,
          under: underMode === "transparent",
          over: overMode === "transparent",
          underMode,
          underColor: state.underColor || "#000000",
          overMode,
          overColor: state.overColor || "#ffffff",
          nanMode,
          nanColor: state.nanColor || "#ff00ff",
        };
      }
      function layerDisp(L) {
        if (L !== dispLayer) return normalizeDisp(L.disp);
        dispScratch.lutName = state.lutName;
        dispScratch.lutInvert = state.lutInvert;
        dispScratch.lutMin = state.lutMin;
        dispScratch.lutMax = state.lutMax;
        dispScratch.underMode = stateRangeMode("under");
        dispScratch.overMode = stateRangeMode("over");
        dispScratch.under = dispScratch.underMode === "transparent";
        dispScratch.over = dispScratch.overMode === "transparent";
        dispScratch.underColor = state.underColor || "#000000";
        dispScratch.overColor = state.overColor || "#ffffff";
        dispScratch.nanMode = state.nanMode === "color" ? "color" : "transparent";
        dispScratch.nanColor = state.nanColor || "#ff00ff";
        return dispScratch;
      }
      // MARVIN 1.2: push dispLayer.disp into live `state.*` and Display UI controls without overwriting L.disp.
      function syncStateFromDispLayer() {
        if (!dispLayer || dispLayer.kind !== "volume") return;
        const d = normalizeDisp(dispLayer.disp);
        dispLayer.disp = d;
        state.lutName = LUT_NAMES[d.lutName] ? d.lutName : "gray";
        state.lutInvert = !!d.lutInvert;
        state.lutMin = d.lutMin;
        state.lutMax = d.lutMax;
        state.underMode = d.underMode;
        state.underColor = d.underColor;
        state.underTransparent = d.underMode === "transparent";
        state.overMode = d.overMode;
        state.overColor = d.overColor;
        state.overTransparent = d.overMode === "transparent";
        state.nanMode = d.nanMode;
        state.nanColor = d.nanColor;
        const sel = document.getElementById("selectLUT");
        if (sel) sel.value = state.lutName;
        const b = document.getElementById("btnLutInvert");
        if (b) b.classList.toggle("dp-on", state.lutInvert);
        if (typeof syncRangeColorControls === "function") syncRangeColorControls();
        histogramStale = true;
        renderFlags.lut = true;
        const lbl = document.getElementById("lblColourTarget");
        if (lbl) lbl.textContent = fileTag(dispLayer);
        if (typeof syncThresholdLabels === "function") syncThresholdLabels();
      }
      function setDispLayer(L) {
        if (!L || L.kind !== "volume" || L === dispLayer) return;
        captureDisp(dispLayer);
        dispLayer = L;
        syncStateFromDispLayer();
        markViewsDirty();
      }
      function selectLayer(L) {
        selectedLayer = L;
        if (L && L.kind === "volume") setDispLayer(L);
        renderLayersPanelSoon();
        if (typeof alignPanelRefresh === "function") alignPanelRefresh();
        // v5.0d: in Register the selected file is the moving volume (24_register.js, regRuleMoving)
        if (typeof regFilesChanged === "function") regFilesChanged();
      }
      // v5.0d: the one place where a file is shown or hidden (the eye of its row, key V, the file's
      // menu, the Transform panel). The views, the Files list and Register (a hidden volume has no
      // column, and cannot be the moving volume) follow together.
      function setLayerVisible(L, on) {
        if (!L) return;
        L.visible = !!on;
        markViewsDirty();
        renderLayersPanelSoon();
        if (typeof regFilesChanged === "function") regFilesChanged();
        if (typeof renderViewMaskControls === "function") renderViewMaskControls();
      }

      // ---------- drawing ----------
      // Anchor voxel of slice pixel (u, r) = p0 + u·eu + r·er (r counts rows from the top)
      function slicePlane(axis, s, H) {
        if (axis === 0) return [[s, 0, H - 1], [0, 1, 0], [0, 0, -1]];
        if (axis === 1) return [[0, s, H - 1], [1, 0, 0], [0, 0, -1]];
        return [[0, H - 1, s], [1, 0, 0], [0, -1, 0]];
      }
      function layerSliceSetup(L, axis, s, H) {
        const [p0, eu, er] = slicePlane(axis, s, H);
        const M = L.M;
        const lin = (e) => [0, 1, 2].map((r) => M[r][0] * e[0] + M[r][1] * e[1] + M[r][2] * e[2]);
        return { q0: m4Apply(M, p0), du: lin(eu), dr: lin(er) };
      }
      function checkerSize(W, H) {
        return Math.max(4, Math.round(Math.min(W, H) / 10));
      }
      let sliceIdBuf = null;
      function idBuffer(n) {
        if (!sliceIdBuf || sliceIdBuf.length < n) sliceIdBuf = new Uint32Array(n);
        return sliceIdBuf;
      }

      // Fills one slice image of a space: every visible layer bottom to top, then the segmentation.
      // g = the layer's matrix in the space ({ M, fast }); in the main space that is the layer itself.
      function renderSliceInto(out, W, H, off, su, sv, axis, s, sp = mainSpace) {
        out.fill(BG_PIXEL, 0, W * H);
        let first = true;
        for (const L of sp.drawList()) {
          if (!L || !L.data) continue;
          // Register spaces choose what they draw themselves (a column shows its volume even when
          // it is hidden in Display, and at full opacity): sp.ignoreOpacity, sp.dispOf
          if (!sp.ignoreOpacity && (!L.visible || L.opacity <= 0)) continue;
          const g = sp.geom(L);
          if (!g) continue;
          if (L.kind === "volume") drawVolumeLayer(L, out, W, H, off, su, sv, axis, s, first, g, sp.dispOf ? sp.dispOf(L, first) : null);
          else drawLabelLayer(L, out, W, H, off, su, sv, axis, s, g);
          first = false;
        }
        if (sp.showSeg && labelVolume && state.showLabels) drawSegmentation(out, W, H, off, su, sv, axis, s, sp);
      }

      function drawVolumeLayer(L, out, W, H, off, su, sv, axis, s, first, g = L, dOverride = null) {
        const d = dOverride || layerDisp(L);
        const lut = d.lut32 || getLUT32(LUT_NAMES[d.lutName] ? d.lutName : "gray", d.lutInvert);
        const lo = d.lutMin,
          hi = Math.max(lo + 1e-6, d.lutMax);
        const k = 256 / (hi - lo);
        const underMode = d.underMode || (d.under ? "transparent" : "clamp");
        const overMode = d.overMode || (d.over ? "transparent" : "clamp");
        const nanMode = d.nanMode === "color" ? "color" : "transparent";
        const underTrans = underMode === "transparent";
        const overTrans = overMode === "transparent";
        const nanTrans = nanMode !== "color";
        const c0 = underMode === "color" ? packHexABGR(d.underColor, lut[0]) : lut[0];
        const c255 = overMode === "color" ? packHexABGR(d.overColor, lut[255]) : lut[255];
        const cNan = nanTrans ? 0 : packHexABGR(d.nanColor, 0xffff00ff);
        const a = Math.max(0, Math.min(256, Math.round((d.opacity ?? L.opacity) * 256))),
          ia = 256 - a;
        const checker = (d.checker ?? L.checker) && !first ? checkerSize(W, H) : 0;
        const opaque = a >= 256 && !checker;
        const D = L.data,
          nm = L.nanMask,
          sc = L.scale;
        const put = (p, val, u, r) => {
          let c;
          if (val !== val) {
            if (nanTrans) return;
            c = cNan;
          } else if (val < lo) {
            if (underTrans) return;
            c = c0;
          } else if (val > hi) {
            if (overTrans) return;
            c = c255;
          } else {
            let n = ((val - lo) * k) | 0;
            if (n < 0) n = 0;
            else if (n > 255) n = 255;
            c = lut[n];
          }
          if (checker) {
            if (((((u / checker) | 0) + ((r / checker) | 0)) & 1) === 0) return;
            out[p] = c;
            return;
          }
          if (opaque) {
            out[p] = c;
            return;
          }
          const o = out[p];
          const rr = ((o & 255) * ia + (c & 255) * a) >> 8;
          const gg = (((o >>> 8) & 255) * ia + ((c >>> 8) & 255) * a) >> 8;
          const bb = (((o >>> 16) & 255) * ia + ((c >>> 16) & 255) * a) >> 8;
          out[p] = 0xff000000 | (bb << 16) | (gg << 8) | rr;
        };
        // v5.0d (stage D, WP5): drawn through a thin-plate spline warp. warpSliceVoxels (23_warp.js)
        // gives the fractional voxel of L for every pixel (x, y, z at 3p, 3p + 1, 3p + 2; kept for the
        // next redraw of the same slice), warpSampleAt reads L there (nearest or trilinear, the same
        // arithmetic as the stepping branch below; null outside the file, which leaves the pixel)
        if (g.warpMap) {
          const vox = warpSliceVoxels(g.warpMap, axis, s, W, H);
          const linearWarp = L.interp === "linear";
          for (let r = 0, p = 0; r < H; r++)
            for (let u = 0; u < W; u++, p++) {
              const val = warpSampleAt(L, vox[3 * p], vox[3 * p + 1], vox[3 * p + 2], linearWarp);
              if (val !== null) put(p, val * sc, u, r);
            }
          return;
        }
        if (g.fast) {
          // same grid as the views: direct indexing (the common single-scan case)
          if (opaque && sc === 1 && !nm) {
            for (let r = 0; r < H; r++) {
              let idx = off + (H - 1 - r) * sv;
              let p = r * W;
              for (let u = 0; u < W; u++, idx += su, p++) {
                const val = D[idx];
                if (val !== val) {
                  if (!nanTrans) out[p] = cNan;
                } else if (val < lo) {
                  if (!underTrans) out[p] = c0;
                } else if (val > hi) {
                  if (!overTrans) out[p] = c255;
                } else {
                  let n = ((val - lo) * k) | 0;
                  if (n < 0) n = 0;
                  else if (n > 255) n = 255;
                  out[p] = lut[n];
                }
              }
            }
            return;
          }
          for (let r = 0; r < H; r++) {
            let idx = off + (H - 1 - r) * sv;
            let p = r * W;
            for (let u = 0; u < W; u++, idx += su, p++) {
              const val = nm && (nm[idx >> 3] & (1 << (idx & 7))) ? NaN : D[idx] * sc;
              put(p, val, u, r);
            }
          }
          return;
        }
        const { q0, du, dr } = layerSliceSetup(g, axis, s, H);
        const [nx, ny, nz] = L.dims,
          nxy = nx * ny;
        const xm = nx - 0.5,
          ym = ny - 0.5,
          zm = nz - 0.5;
        const linear = L.interp === "linear";
        const at = (idx) => (nm && (nm[idx >> 3] & (1 << (idx & 7))) ? NaN : D[idx]);
        for (let r = 0; r < H; r++) {
          let x = q0[0] + r * dr[0],
            y = q0[1] + r * dr[1],
            z = q0[2] + r * dr[2];
          let p = r * W;
          for (let u = 0; u < W; u++, p++, x += du[0], y += du[1], z += du[2]) {
            if (x < -0.5 || y < -0.5 || z < -0.5 || x >= xm || y >= ym || z >= zm) continue;
            let val;
            if (!linear) val = at(((x + 0.5) | 0) + ((y + 0.5) | 0) * nx + ((z + 0.5) | 0) * nxy);
            else {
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
              val = v0 + (v1 - v0) * fz;
              if (val !== val) {
                const ni = ((x + 0.5) | 0) + ((y + 0.5) | 0) * nx + ((z + 0.5) | 0) * nxy;
                if (at(ni) === at(ni)) {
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
                  val = wsum > 0 ? sum / wsum : NaN;
                }
              }
            }
            put(p, val * sc, u, r);
          }
        }
      }

      // Label ids of one slice (0 outside the layer), nearest neighbour
      function labelSliceIds(L, ids, W, H, off, su, sv, axis, s, g = L) {
        const D = L.data;
        // v5.0d (stage D, WP5): labels through a thin-plate spline warp, always nearest neighbour
        // (a label id is never averaged); 0 outside the file
        if (g.warpMap) {
          const vox = warpSliceVoxels(g.warpMap, axis, s, W, H);
          for (let p = 0, n = W * H; p < n; p++) {
            const id = warpSampleAt(L, vox[3 * p], vox[3 * p + 1], vox[3 * p + 2], false);
            ids[p] = id === null ? 0 : id;
          }
          return;
        }
        if (g.fast) {
          for (let r = 0; r < H; r++) {
            let idx = off + (H - 1 - r) * sv;
            let p = r * W;
            for (let u = 0; u < W; u++, idx += su, p++) ids[p] = D[idx];
          }
          return;
        }
        const { q0, du, dr } = layerSliceSetup(g, axis, s, H);
        const [nx, ny, nz] = L.dims,
          nxy = nx * ny;
        const xm = nx - 0.5,
          ym = ny - 0.5,
          zm = nz - 0.5;
        for (let r = 0; r < H; r++) {
          let x = q0[0] + r * dr[0],
            y = q0[1] + r * dr[1],
            z = q0[2] + r * dr[2];
          let p = r * W;
          for (let u = 0; u < W; u++, p++, x += du[0], y += du[1], z += du[2])
            ids[p] =
              x < -0.5 || y < -0.5 || z < -0.5 || x >= xm || y >= ym || z >= zm
                ? 0
                : D[((x + 0.5) | 0) + ((y + 0.5) | 0) * nx + ((z + 0.5) | 0) * nxy];
        }
      }
      // Blend label colours over the image; outline mode keeps only the label borders
      function blendLabelIds(out, ids, W, H, opacity, outline, colorOf) {
        const a = Math.max(0, Math.min(256, Math.round(opacity * 256))),
          ia = 256 - a;
        let lastId = -1,
          lastC = 0;
        for (let r = 0, p = 0; r < H; r++)
          for (let u = 0; u < W; u++, p++) {
            const id = ids[p];
            if (id === 0) continue;
            if (
              outline &&
              u > 0 &&
              u < W - 1 &&
              r > 0 &&
              r < H - 1 &&
              ids[p - 1] === id &&
              ids[p + 1] === id &&
              ids[p - W] === id &&
              ids[p + W] === id
            )
              continue;
            let lc;
            if (id === lastId) lc = lastC;
            else {
              lc = colorOf(id);
              lastId = id;
              lastC = lc;
            }
            if (lc === 1) continue; // hidden label
            if (a >= 256) {
              out[p] = lc;
              continue;
            }
            const c = out[p];
            const rr = ((c & 255) * ia + (lc & 255) * a) >> 8;
            const gg = (((c >>> 8) & 255) * ia + ((lc >>> 8) & 255) * a) >> 8;
            const bb = (((c >>> 16) & 255) * ia + ((lc >>> 16) & 255) * a) >> 8;
            out[p] = 0xff000000 | (bb << 16) | (gg << 8) | rr;
          }
      }
      function drawLabelLayer(L, out, W, H, off, su, sv, axis, s, g = L) {
        const ids = idBuffer(W * H);
        labelSliceIds(L, ids, W, H, off, su, sv, axis, s, g);
        const lut = L.lut;
        blendLabelIds(out, ids, W, H, L.opacity, L.outline, (id) => lutColor(lut, id));
      }
      function segColor(id) {
        let lc = id < 65536 ? labelColor32[id] : bigLabelColor(id);
        if (lc === 0) lc = resolveLabelColor(id);
        return lc;
      }
      function drawSegmentation(out, W, H, off, su, sv, axis, s, sp = mainSpace) {
        const ids = idBuffer(W * H),
          L = labelVolume;
        if (sp !== mainSpace) {
          // another space (Register): the labels sit on the segmented volume's voxels
          const g = anchorLayer && sp.geom(anchorLayer);
          if (!g) return;
          labelSliceIds({ data: L, dims: [NX, NY, NZ] }, ids, W, H, off, su, sv, axis, s, g);
          blendLabelIds(out, ids, W, H, state.labelOpacity, !!state.segOutline, segColor);
          return;
        }
        if (segmentationShownMoved() && axis !== undefined) {
          // Transform view with the segmented volume moved: the labels move with it
          // (v5.0d, WP5: through the view-grid volume's warp too when it has one)
          labelSliceIds({ data: L, dims: [NX, NY, NZ] }, ids, W, H, off, su, sv, axis, s, { M: anchorLayer.M, fast: false, warpMap: anchorLayer.warpMap || null });
          blendLabelIds(out, ids, W, H, state.labelOpacity, !!state.segOutline, segColor);
          return;
        }
        for (let r = 0; r < H; r++) {
          let idx = off + (H - 1 - r) * sv;
          let p = r * W;
          for (let u = 0; u < W; u++, idx += su, p++) ids[p] = L[idx];
        }
        blendLabelIds(out, ids, W, H, state.labelOpacity, !!state.segOutline, segColor);
      }

      // ---------- values at a voxel of the view grid ----------
      // fractional voxel of L for voxel (i, j, k) of the view grid: L.M, or the warp's map (v5.0d,
      // WP5: post · f(pre · ijk), warpVoxelOf of 23_warp.js) while L is drawn through a warp
      function layerVoxelOf(L, i, j, k) {
        if (L.warpMap) return warpVoxelOf(L.warpMap, [i, j, k]);
        return m4Apply(L.M, [i, j, k]);
      }
      function layerValueAt(L, i, j, k) {
        const [x, y, z] = layerVoxelOf(L, i, j, k);
        const [nx, ny, nz] = L.dims;
        if (x < -0.5 || y < -0.5 || z < -0.5 || x >= nx - 0.5 || y >= ny - 0.5 || z >= nz - 0.5) return null;
        const D = L.data,
          nm = L.nanMask;
        const at = (idx) => (nm && (nm[idx >> 3] & (1 << (idx & 7))) ? NaN : D[idx]);
        const ri = Math.round(x),
          rj = Math.round(y),
          rk = Math.round(z);
        if (L.kind === "labels" || L.interp !== "linear" || L.fast) return at(ri + rj * nx + rk * nx * ny) * (L.kind === "labels" ? 1 : L.scale);
        const xc = Math.max(0, Math.min(nx - 1, x)),
          yc = Math.max(0, Math.min(ny - 1, y)),
          zc = Math.max(0, Math.min(nz - 1, z));
        const x0 = Math.floor(xc),
          y0 = Math.floor(yc),
          z0 = Math.floor(zc);
        const x1 = Math.min(nx - 1, x0 + 1),
          y1 = Math.min(ny - 1, y0 + 1),
          z1 = Math.min(nz - 1, z0 + 1);
        const g = (a, b, c) => at(a + b * nx + c * nx * ny);
        const fx = xc - x0,
          fy = yc - y0,
          fz = zc - z0;
        const v =
          (g(x0, y0, z0) * (1 - fx) + g(x1, y0, z0) * fx) * (1 - fy) * (1 - fz) +
          (g(x0, y1, z0) * (1 - fx) + g(x1, y1, z0) * fx) * fy * (1 - fz) +
          (g(x0, y0, z1) * (1 - fx) + g(x1, y0, z1) * fx) * (1 - fy) * fz +
          (g(x0, y1, z1) * (1 - fx) + g(x1, y1, z1) * fx) * fy * fz;
        if (v !== v) {
          if (at(ri + rj * nx + rk * nx * ny) !== at(ri + rj * nx + rk * nx * ny)) return NaN;
        }
        return v * L.scale;
      }
      // Real value text of a volume layer (display units → file units); "≈" in 8-bit mode; "NaN" for NaN voxels.
      function layerRealText(L, v) {
        if (v === null || v === undefined) return "outside";
        if (Number.isNaN(v)) return "NaN";
        const [lo, hi] = L.realRange;
        const real = lo + (v * (hi - lo)) / 1000;
        if (!L.compact) return formatReal(real);
        if (v <= 0) return `≤ ${formatReal(lo)}`;
        if (v >= 999.99) return `≥ ${formatReal(hi)}`;
        return `≈ ${formatReal(real)}`;
      }
      function anchorRealText(v) {
        return anchorLayer ? layerRealText(anchorLayer, v) : formatReal(displayToReal("T1", v));
      }

      // ---------- adding, removing, reordering ----------
      function addLayer(L, { select = true } = {}) {
        // v5.0d (WP1b): the file selected before this one is added (the host rule may need it)
        const selectedBefore = selectedLayer;
        layers.push(L);
        if (!anchorLayer && L.kind === "volume") anchorLayer = L;
        // v5.0d (WP1b, plan rule 1): a label file gets its host, the volume it sits on in Register
        // (labelHostOf in 24_register.js: the volume with its grid, else the one selected before)
        if (L.kind === "labels" && typeof labelHostOf === "function") labelHostOf(L, selectedBefore);
        updateLayerMatrices();
        if (select) selectLayer(L);
        markViewsDirty();
        renderLayersPanelSoon();
        // v5.0d: a new volume gets its column at once (when it was not selected above, which calls this too)
        if (typeof regFilesChanged === "function") regFilesChanged();
        // v5.0d (WP1c): the new file's number is shown everywhere in the next frame
        fileNumbersChanged();
        if (typeof renderViewMaskControls === "function") renderViewMaskControls();
        if (typeof renderRegObjectsPanel === "function") renderRegObjectsPanel();
        return L;
      }
      function removeLayer(L) {
        const n = layers.indexOf(L);
        if (n < 0) return;
        // v5.0d (WP1c): its number and name for the message, while it is still in the list
        const tagBefore = fileTag(L);
        if (L === anchorLayer) {
          if (labelVolume && !isDemo) return showToast("This volume holds the segmentation grid: close the segmentation first");
          const next = layers.find((x) => x !== L && x.kind === "volume");
          if (!next) return showToast("The last volume cannot be removed: open another scan instead");
          setAnchorLayer(next);
        }
        layers.splice(n, 1);
        // its transform steps leave the step record (27_record.js): they cannot be undone any more
        if (typeof recForgetLayer === "function") recForgetLayer(L);
        if (dispLayer === L) {
          dispLayer = null;
          setDispLayer(anchorLayer);
        }
        if (selectedLayer === L) selectedLayer = anchorLayer;
        // v5.0d (WP1b, plan rule 1): the label files that sat on a closed volume get a host again
        if (L.kind === "volume" && typeof labelsAfterHostClosed === "function") labelsAfterHostClosed(L);
        L.data = null; // free the memory
        // v5.0d (stage D, WP5): warps whose target was this file are dropped (their spline starts from
        // its world; warpTargetClosed, 23_warp.js)
        if (typeof warpTargetClosed === "function") warpTargetClosed(L);
        updateLayerMatrices();
        markViewsDirty();
        renderLayersPanelSoon();
        // v5.0d: Register first gives the Transform panel another file when the removed one was its
        // file (before, the panel closed and the page went back to Display); then the panel is refreshed
        if (typeof regFilesChanged === "function") regFilesChanged();
        if (typeof alignPanelRefresh === "function") alignPanelRefresh();
        // v5.0d (WP1c): the files above it close up (#3 becomes #2): every shown number in the next frame
        fileNumbersChanged();
        if (typeof renderViewMaskControls === "function") renderViewMaskControls();
        if (typeof renderRegObjectsPanel === "function") renderRegObjectsPanel();
        History.logEvent({ type: "layer-removed", layer: L.name });
        showToast(`Removed layer ${tagBefore}`);
      }
      function moveLayer(L, delta) {
        const n = layers.indexOf(L),
          m = n + delta;
        if (n < 0 || m < 0 || m >= layers.length) return;
        const next = layers.slice();
        next.splice(n, 1);
        next.splice(m, 0, L);
        setLayerOrder(next);
      }
      // v5.0: one place for every change of the drawing order (▲ ▼, the grip, the menu):
      // the list, the views and the project (project.json) are updated together
      function setLayerOrder(next) {
        if (next.length !== layers.length || next.some((L) => !layers.includes(L))) return false;
        if (next.every((L, n) => L === layers[n])) return false;
        layers.splice(0, layers.length, ...next);
        markViewsDirty();
        renderLayersPanelSoon();
        // v5.0d: the Register columns stand in this order, and the top-most volume may be another one now
        if (typeof regFilesChanged === "function") regFilesChanged();
        // v5.0d (WP1c): the numbers are the places in this order: every shown number in the next frame
        fileNumbersChanged();
        History.logEvent({ type: "layer-order", bottomToTop: layers.map((L) => L.name) });
        History.writeProjectJsonSoon();
        return true;
      }

      // ---------- Files list: drag a row by its grip (mouse, finger, Apple Pencil) ----------
      // A line shows where the row will land; Esc cancels; the segmentation row stays on top.
      let filesDrag = null;
      function filesDragCancel() {
        if (!filesDrag) return false;
        filesDragEnd(false);
        return true;
      }
      function filesDragRows() {
        const body = document.getElementById("layersPanelBody");
        return body ? [...body.querySelectorAll(".dp-layer-row[data-layer]:not([data-layer='seg'])")] : [];
      }
      function filesDragSlot(y) {
        const rows = filesDragRows();
        let slot = rows.length;
        for (let n = 0; n < rows.length; n++) {
          const r = rows[n].getBoundingClientRect();
          if (y < r.top + r.height / 2) {
            slot = n;
            break;
          }
        }
        return { rows, slot };
      }
      function filesDragShow(y) {
        const { rows, slot } = filesDragSlot(y);
        filesDrag.slot = slot;
        const line = filesDrag.line;
        const body = document.getElementById("layersPanelBody");
        if (!rows.length || !body) return;
        const br = body.getBoundingClientRect();
        const ref = slot < rows.length ? rows[slot].getBoundingClientRect().top - 2 : rows[rows.length - 1].getBoundingClientRect().bottom + 1;
        line.style.top = `${ref - br.top + body.scrollTop}px`;
        line.classList.remove("hidden");
      }
      function filesDragStart(e, grip) {
        const row = grip.closest(".dp-layer-row");
        const L = row && findLayer(Number(row.dataset.layer));
        if (!L) return;
        e.preventDefault();
        const body = document.getElementById("layersPanelBody");
        let line = document.getElementById("filesDropLine");
        if (!line) {
          line = document.createElement("div");
          line.id = "filesDropLine";
          line.className = "dp-drop-line hidden";
          line.setAttribute("aria-hidden", "true");
        }
        body.appendChild(line);
        filesDrag = { L, id: e.pointerId, grip, row, line, slot: null, y0: e.clientY, moved: false };
        try {
          grip.setPointerCapture(e.pointerId);
        } catch (err) {}
        row.classList.add("dp-dragging");
        document.body.classList.add("dp-files-dragging");
      }
      function filesDragMove(e) {
        if (!filesDrag || e.pointerId !== filesDrag.id) return;
        if (!filesDrag.moved && Math.abs(e.clientY - filesDrag.y0) < 4) return;
        filesDrag.moved = true;
        filesDragShow(e.clientY);
      }
      function filesDragEnd(apply) {
        const d = filesDrag;
        if (!d) return;
        filesDrag = null;
        try {
          d.grip.releasePointerCapture(d.id);
        } catch (err) {}
        d.row.classList.remove("dp-dragging");
        d.line.classList.add("hidden");
        document.body.classList.remove("dp-files-dragging");
        if (!apply || !d.moved || d.slot === null) return;
        // the list shows the top layer first: display order = layers reversed
        const shown = layers.slice().reverse();
        const from = shown.indexOf(d.L);
        const to = d.slot > from ? d.slot - 1 : d.slot;
        if (from < 0 || to === from) return;
        shown.splice(from, 1);
        shown.splice(to, 0, d.L);
        // (v5.0d, WP1c: the number is the new place, so the message names the file by its new number)
        if (setLayerOrder(shown.reverse())) showToast(`${fileTag(d.L)}: now place ${to + 1} of ${layers.length} from the top (the numbers follow the order)`);
      }
      // The views switch to the voxel grid of L (only without an open segmentation)
      function setAnchorLayer(L) {
        if (!L || L.kind !== "volume" || L === anchorLayer) return;
        if (labelVolume && !isDemo) {
          showToast("Close the segmentation before changing the view grid");
          return;
        }
        captureDisp(dispLayer);
        const cursorWorld = anchorLayer ? m4Apply(anchorToWorld(), state.cursor) : null;
        anchorLayer = L;
        setWorkspace(L.meta, { t1: L.data, labels: isDemo ? labelVolume : null });
        volumeScale = L.scale;
        realRange.T1 = L.realRange;
        updateLayerMatrices();
        if (cursorWorld) {
          const ijk = m4Apply(m4Inv(anchorToWorld()), cursorWorld).map(Math.round);
          const D = viewDims();
          if (ijk.every((v, a) => v >= 0 && v < D[a])) state.cursor = ijk;
        }
        histogramStale = true;
        syncScrubberSliders();
        if (typeof syncThresholdLabels === "function") syncThresholdLabels();
        markViewsDirty();
        renderLayersPanelSoon();
        showToast(viewGrid.auto ? `Views now use the direction of ${fileTag(L)}` : `Views now use the grid of ${fileTag(L)} (${NX}×${NY}×${NZ})`);
      }
      // Called after setWorkspace(): keeps the anchor layer in step with volumeT1 (crop, demo)
      function syncAnchorLayer() {
        if (!anchorLayer) return;
        anchorLayer.data = volumeT1;
        anchorLayer.dims = [NX, NY, NZ];
        anchorLayer.meta = state.volumeMeta;
        anchorLayer.A = m4Copy(state.volumeMeta.affine4x4);
        updateLayerMatrices();
      }
      function resetLayers() {
        for (const L of layers) if (L !== anchorLayer) L.data = null;
        layers.length = 0;
        anchorLayer = selectedLayer = dispLayer = null;
      }
      // Demo phantom: one layer wrapping volumeT1
      function installDemoLayer() {
        resetLayers();
        const L = makeLayer("volume", { meta: state.volumeMeta, data: volumeT1, name: "Demo phantom (synthetic)" });
        L.disp = { lutName: state.lutName, lutInvert: state.lutInvert, lutMin: state.lutMin, lutMax: state.lutMax, under: state.underTransparent, over: state.overTransparent };
        layers.push(L);
        anchorLayer = selectedLayer = dispLayer = L;
        volumeScale = 1;
        updateLayerMatrices();
        renderLayersPanelSoon();
        if (typeof renderViewMaskControls === "function") renderViewMaskControls();
        if (typeof renderRegObjectsPanel === "function") renderRegObjectsPanel();
      }
      function totalLayerBytes() {
        return layers.reduce((s, L) => s + layerBytes(L), 0) + (labelVolume ? labelVolume.byteLength : 0);
      }

      // ---------- the Layers panel ----------
      let layersPanelTimer = 0;
      function renderLayersPanelSoon() {
        if (layersPanelTimer) return;
        layersPanelTimer = setTimeout(() => {
          layersPanelTimer = 0;
          renderLayersPanel();
        }, 30);
      }
      // The Files section of the left bar (header button "Files [L]")
      function toggleLayersPanel(force) {
        const open = typeof force === "boolean" ? force : !layerUI.open;
        setLeftSection("files", open);
      }
      // MARVIN 1.3: monochrome Lucide SVG icons replacing raw emojis in Files rows
      const LY_ICO_EYE = `<svg class="dp-ico-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
      const LY_ICO_EYE_OFF = `<svg class="dp-ico-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.9M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.6 9.6 0 0 0 5.4-1.6"/></svg>`;
      const LY_ICO_INFO = `<svg class="dp-ico-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`;
      const LY_ICO_UP = `<svg class="dp-ico-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="18 15 12 9 6 15"/></svg>`;
      const LY_ICO_DOWN = `<svg class="dp-ico-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>`;
      const LY_ICO_CLOCK = `<svg class="dp-ico-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>`;
      const LY_ICO_X = `<svg class="dp-ico-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
      function layerRowHtml(L) {
        const sel = L === selectedLayer;
        const badge = L.kind === "labels" ? "LABELS" : L.compact ? "MRI 8-bit" : "MRI";
        const moved = !m4IsIdentity(L.T, 1e-9);
        // v5.0d (WP1b, plan rule 4): a label file whose transform differs from its host's is marked
        // (Register draws it with the host's transform, Display with its own)
        const hostWarn = L.kind === "labels" && typeof labelHostMismatch === "function" && labelHostMismatch(L);
        // v5.0d (stage D, WP5): the layer is drawn through a thin-plate spline (its own, or its host's
        // for a label file; warpOfPlaced, 23_warp.js): the mark WARPED, in the colours of MOVED
        const warp = typeof warpOfPlaced === "function" ? warpOfPlaced(L) : null;
        const warpTip = warp ? (warp === L.warp ? `Drawn through a thin-plate spline warp: ${warp.source}` : `Drawn through the thin-plate spline warp of its host ${fileTag(labelHost(L))}`) : "";
        return `<div class="dp-layer-row${sel ? " dp-active" : ""}" data-layer="${L.id}">
          <span class="dp-grip" data-grip title="Drag to change the drawing order (Esc cancels; up/down buttons do the same)" aria-hidden="true">⠿</span>
          <button type="button" class="dp-icon-btn${L.visible ? "" : " dp-ico-off"}" data-act="vis" title="Show / hide [V]" aria-label="Show or hide ${escapeHtml(fileTag(L))}">${L.visible ? LY_ICO_EYE : LY_ICO_EYE_OFF}</button>
          <button type="button" class="dp-layer-name" data-act="select" title="#${layerSlot(L)} ${escapeHtml(layerPathText(L))} (${escapeHtml(orientOf(L).code)} in the file)">
            <span class="dp-layer-slot" title="File number: its place in this list (#1 = the bottom row). Drag ⠿ or use up/down to change it">#${layerSlot(L)}</span>
            <span class="truncate">${escapeHtml(L.name)}</span>
          </button>
          <span class="dp-layer-badges">
            <span class="dp-layer-badge${L.kind === "labels" ? " dp-badge-labels" : ""}">${badge}</span>
            ${L === anchorLayer ? '<span class="dp-layer-badge dp-badge-grid" title="The views use this volume\'s voxel grid">GRID</span>' : ""}
            ${moved ? '<span class="dp-layer-badge dp-badge-moved" title="This layer has a transform">MOVED</span>' : ""}
            ${warp ? `<span class="dp-layer-badge dp-badge-moved dp-badge-warped" data-layer-warped title="${escapeHtml(warpTip)}. The file's menu has Remove the warp">WARPED</span>` : ""}
            ${hostWarn ? `<span class="dp-layer-badge dp-badge-hostwarn" data-host-warn title="${escapeHtml(labelHostWarning(L))}. Select the file: its detail has the button that gives it the transform">!</span>` : ""}
          </span>
          <span class="dp-layer-opwrap">
            <input type="range" min="0" max="100" value="${Math.round(L.opacity * 100)}" data-act="opacity" title="Opacity ${Math.round(L.opacity * 100)} %" aria-label="Opacity of ${escapeHtml(fileTag(L))}" class="dp-layer-opacity" />
            <span class="dp-layer-opval" data-opval="${L.id}">${Math.round(L.opacity * 100)}%</span>
          </span>
          <button type="button" class="dp-icon-btn" data-act="header" title="Header of this file: format, 4×4 matrix, history" aria-label="Header of ${escapeHtml(fileTag(L))}">${LY_ICO_INFO}</button>
          <button type="button" class="dp-icon-btn" data-act="up" title="Move up the list: drawn over the files below it" aria-label="Move ${escapeHtml(fileTag(L))} up">${LY_ICO_UP}</button>
          <button type="button" class="dp-icon-btn" data-act="down" title="Move down the list: drawn under the files above it" aria-label="Move ${escapeHtml(fileTag(L))} down">${LY_ICO_DOWN}</button>
        </div>`;
      }
      // v5.0d (WP1b) + MARVIN 1.3: in the detail of a label file, "Sits on" (host volume in Register)
      // plus dedicated column / dimmed host underlay / optional overlay-on-host toggles.
      function labelHostDetailHtml(L) {
        if (typeof labelHost !== "function") return "";
        const host = labelHost(L);
        const vols = layers.filter((x) => x.kind === "volume").reverse(); // top row first, as in the list
        const opts = [`<option value=""${host ? "" : " selected"}>choose a volume</option>`, ...vols.map((x) => `<option value="${x.id}"${x === host ? " selected" : ""}>#${layerSlot(x)} ${escapeHtml(x.name)}</option>`)].join("");
        const ownCol = typeof regLabelOwnColOn === "function" ? regLabelOwnColOn(L) : true;
        const underOn = typeof regLabelUnderlayOn === "function" ? regLabelUnderlayOn(L) : true;
        const overHost = typeof regLabelOverlayHostOn === "function" ? regLabelOverlayHostOn(L) : false;
        let html = `<label class="text-fs10 text-slate-400 flex items-center gap-1" title="The volume this label file is attached to in Register (moves with its transform)">Sits on
                <select data-act="host" class="dp-input py-0 text-fs11">${opts}</select></label>
                <label class="text-fs10 text-slate-400 flex items-center gap-1" title="Show this label map in its own Register column beside its host"><input type="checkbox" data-act="regowncol" ${ownCol ? "checked" : ""}/>Own column</label>
                <label class="text-fs10 text-slate-400 flex items-center gap-1" title="Show dimmed grayscale copy of the host MRI under this label map in its column"><input type="checkbox" data-act="regunderlay" ${underOn ? "checked" : ""}/>Dimmed underlay</label>
                ${host ? `<label class="text-fs10 text-slate-400 flex items-center gap-1" title="Also overlay this label map on top of its host volume's own column"><input type="checkbox" data-act="regoverhost" ${overHost ? "checked" : ""}/>Overlay on host</label>` : ""}`;
        if (labelHostMismatch(L))
          html += `<div class="dp-host-warn w-full text-fs10" data-host-warn-text>! ${escapeHtml(labelHostWarning(L))}.
                <button type="button" class="dp-btn" data-act="hostgive" title="Copies the transform; Ctrl+Z takes it back">Give ${escapeHtml(fileTag(L))} the transform of ${escapeHtml(fileTag(host))}</button></div>`;
        return html;
      }
      function renderLayersPanel() {
        renderLeftBarInfo();
        const body = document.getElementById("layersPanelBody");
        if (!body || !layerUI.open) return;
        const rows = [];
        if (labelVolume)
          rows.push(`<div class="dp-layer-row dp-seg-row" data-layer="seg">
            <button type="button" class="dp-icon-btn${state.showLabels ? "" : " dp-ico-off"}" data-act="segvis" title="Show / hide the segmentation [B]" aria-label="Show or hide segmentation">${state.showLabels ? LY_ICO_EYE : LY_ICO_EYE_OFF}</button>
            <span class="dp-layer-name" title="${escapeHtml(History.folderInfo().active ? `Project folder: ${History.folderInfo().dir}` : "Kept in browser storage")}"><span class="dp-layer-slot" title="The painted segmentation: always drawn on top, not in the numbered order">Seg</span><span class="dp-layer-badge dp-badge-seg">SEGMENTATION</span><span class="truncate">${escapeHtml(History.segmentationName() || (isDemo ? "Demo labels (not saved)" : "Labels"))}</span></span>
            <input type="range" min="0" max="100" value="${Math.round(state.labelOpacity * 100)}" data-act="segopacity" title="Opacity" class="dp-layer-opacity" />
            <label class="text-fs10 text-slate-400 flex items-center gap-1" title="Draw only the label borders"><input type="checkbox" data-act="segoutline" ${state.segOutline ? "checked" : ""}/>outline</label>
            ${isDemo ? "" : `<button type="button" class="dp-icon-btn" data-act="segversions" title="Versions, project folder, autosave interval" aria-label="Versions">${LY_ICO_CLOCK}</button><button type="button" class="dp-icon-btn" data-act="segclose" title="Save and close the segmentation" aria-label="Close segmentation">${LY_ICO_X}</button>`}
          </div>`);
        for (let n = layers.length - 1; n >= 0; n--) rows.push(layerRowHtml(layers[n]));
        const L = selectedLayer;
        let det = "";
        if (L) {
          // v5.0d (stage D, WP5): drawn through a warp: Save moved volume… is disabled with the reason
          const warp = typeof warpOfPlaced === "function" ? warpOfPlaced(L) : null;
          const fg = fileGridOf(L);
          const vox = axisLengths(fg.A).map((v) => v.toFixed(3).replace(/\.?0+$/, "")).join(" × ");
          const oc = orientOf(L);
          const info = `${fg.dims.join(" × ")} voxels · ${vox} mm · ${oc.code}${oc.identity ? "" : " in the file, shown as RAS"} · ${layerKindText(L)} · ${fmtBytes(layerBytes(L))}`;
          const xf = m4IsIdentity(L.T, 1e-9) ? "none (file position)" : m4Describe(L.T).text;
          det += `<div class="dp-layer-detail">
            <div class="text-fs11 text-slate-300 font-semibold truncate">#${layerSlot(L)} ${escapeHtml(L.name)}</div>
            <div class="text-fs10 text-slate-400"><span class="font-mono-tech text-slate-300 break-all" data-layer-path title="${escapeHtml(layerPathTip(L))}">${escapeHtml(layerPathText(L))}</span> · ${info}</div>
            ${L.compact ? `<div class="text-fs10 text-amber-300/90">8-bit: ${formatReal(L.realRange[0])} … ${formatReal(L.realRange[1])} mapped to 0…255 (percentiles ${L.compact.pct.join("–")} %${L.compact.ignoreZero ? ", zeros ignored" : ""}); values outside are clipped.</div>` : ""}
            <div class="text-fs10 text-slate-400">Transform: ${escapeHtml(xf)}</div>
            <div class="flex flex-wrap gap-1 pt-1">`;
          if (L.kind === "volume") {
            det += `<label class="text-fs10 text-slate-400 flex items-center gap-1">Sampling
                <select data-act="interp" class="dp-input py-0 text-fs11"><option value="linear"${L.interp === "linear" ? " selected" : ""}>trilinear</option><option value="nearest"${L.interp === "nearest" ? " selected" : ""}>nearest</option></select></label>
              <button type="button" class="dp-btn" data-act="checker" title="Checkerboard against the layers below [C]">${L.checker ? "▣ Checker on" : "▢ Checker"}</button>`;
            if (L !== anchorLayer) det += `<button type="button" class="dp-btn" data-act="anchor" title="Show the slices in this volume's voxel grid">Use as view grid</button>`;
            det += `<button type="button" class="dp-btn dp-btn-primary" data-act="newseg" title="Create a segmentation with this volume's header">New segmentation on this grid…</button>`;
          } else {
            det += `<label class="text-fs10 text-slate-400 flex items-center gap-1">Colours
                <select data-act="lut" class="dp-input py-0 text-fs11">
                  <option value="seg"${L.lut.name === "Segmentation label table" ? " selected" : ""}>Segmentation label table</option>
                  <option value="file"${L.lut.name !== "Segmentation label table" ? " selected" : ""}>${L.lut.name === "Segmentation label table" ? "From file…" : escapeHtml(L.lut.name)}</option>
                </select></label>
              <label class="dp-btn dp-file-btn" title="FreeSurfer LUT, ITK-SNAP, .tsv or .json colour table">Load colour table…<input type="file" data-act="lutfile" accept=".txt,.lut,.ctbl,.tsv,.csv,.json" /></label>
              <label class="text-fs10 text-slate-400 flex items-center gap-1"><input type="checkbox" data-act="outline" ${L.outline ? "checked" : ""}/>outline</label>
              <button type="button" class="dp-btn" data-act="legend">List labels</button>
              <button type="button" class="dp-btn dp-btn-primary" data-act="segfrom" title="Copy this label map (and its colours) into a new editable segmentation">Edit as segmentation…</button>
              <button type="button" class="dp-btn" data-act="render3d" title="Render 3D surfaces for every non-zero mask in this label map">Render all in 3D</button>`;
            det += labelHostDetailHtml(L);
          }
          det += `<button type="button" class="dp-btn" data-act="xfm" title="Move / rotate this layer, load or save its transform [T]">Transform…</button>
              ${
                warp
                  ? `<button type="button" class="dp-btn" data-act="savemoved" disabled title="${escapeHtml(`Not for a warped layer: ${WARP_NO_HEADER_TEXT}`)}">Save moved volume…</button>`
                  : `<button type="button" class="dp-btn" data-act="savemoved" title="Write a new file of this layer with its transform applied, and the transform files beside it (the original file is not changed)">Save moved volume…</button>`
              }
              ${L.kind === "volume" && L !== anchorLayer ? `<button type="button" class="dp-btn" data-act="resample" title="Write this layer resampled onto another layer's grid">Resample & save…</button>` : ""}
              <button type="button" class="dp-btn dp-btn-danger" data-act="remove" title="Closes this file in the page (the file on disk is not changed). Cannot be undone: its transform steps are lost; open the file again to get it back.">Remove</button>
            </div>`;
          if (L.kind === "labels" && layerUI.legend && layerUI.legend.id === L.id) {
            det += `<div class="dp-legend dp-scroll-y">${layerUI.legend.rows
              .map(
                ([id, n]) =>
                  `<div class="flex items-center gap-1.5"><span class="dp-swatch" style="background:${rgbToHex(hexToRgb((L.lut.map.get(id) || {}).color || autoLabelColor(id)))}"></span><span class="font-mono-tech w-12 text-right">${id}</span><span class="truncate flex-1">${escapeHtml(lutName(L.lut, id))}</span><span class="text-slate-500">${n.toLocaleString()}</span></div>`,
              )
              .join("")}</div>`;
          }
          det += `</div>`;
        }
        const total = totalLayerBytes();
        const budget = memoryBudgetBytes();
        // v5.0d (stage D, WP6, step 9): the empty state (no file open)
        const guide = !layers.length
          ? `<div class="dp-guide-note" data-files-guide>No file open yet. Open files… above, or drop files on the page.</div>`
          : isDemo
          ? `<div class="dp-guide-note" data-files-guide>Only the demo phantom is open. Open your own scans with Open in the top bar, or drop them on the page (${IS_APPLE ? "⌘" : "Ctrl"}+O works too).</div>`
          : layers.length === 1
            ? `<div class="dp-guide-note" data-files-guide>One file. Open more to see them on top of each other; drag a row by ⠿ to change which one is drawn on top.</div>`
            : "";
        body.innerHTML =
          `<div class="flex flex-wrap items-center gap-1">
            <button type="button" class="dp-btn dp-btn-primary" data-act="open" title="Open scans, label maps, colour tables, transforms or a project (Ctrl/Cmd+O); each file gets the next slot">Open files…</button>
            <span class="text-fs10 text-slate-500">top of the list = drawn on top</span>
          </div>` +
          guide +
          `
          <div class="text-fs10 text-slate-400 flex flex-wrap gap-x-3">
            <span>View grid: <b class="text-slate-200">${anchorLayer ? `#${layerSlot(anchorLayer)} ` : ""}${escapeHtml(anchorLayer ? anchorLayer.name : "—")}</b> (${viewGrid.auto ? `automatic: ${viewDims().join("×")}, ${viewGrid.info}` : `${NX}×${NY}×${NZ}`})</span>
            <span title="Typed arrays held by the layers and the segmentation">Memory: ${fmtBytes(total)} of ~${fmtBytes(budget)}</span>
          </div>` +
          rows.join("") +
          det +
          `<div id="layerValues" class="dp-layer-values"></div>`;
        renderLayerValues();
      }
      // v5.0d (stage D, WP1c, plan rule 3): the values shown for one point come from one function.
      // valueRows() returns { head, rows }:
      //   head: the header line, which says the point ("At crosshair · reference world (x, y, z) mm" in
      //         Display; in Register "At crosshair · world (…) mm", "At each column's crosshair" or
      //         "At pointer · #2 mov.nii.gz", see regValueRows in 24_register.js)
      //   rows: one per shown file, in the order of the Files list (the segmentation first, then the top
      //         row): { key, L, tag "#2 mov.nii.gz", tagHtml, ijk [i, j, k] in that file's voxels,
      //         text (the value in the file's units, or "label number · label name"), color (labels only) }
      // Display: the crosshair, or the pointer while it is over a view (state.hoverVoxel), as in 5.0c; every
      // file (also hidden ones, as in 5.0c) is read through its own matrix (layerVoxelOf / layerValueAt).
      // It reuses the sampling of the views; there is no second sampling code.
      function labelValueText(L, v) {
        if (v === null || v === undefined) return "outside";
        if (v === 0) return "0";
        return `${v} · ${lutName(L.lut, v)}`;
      }
      function labelValueColor(L, v) {
        if (!v) return "";
        return rgbToHex(hexToRgb((L.lut.map.get(v) || {}).color || autoLabelColor(v)));
      }
      // the row of the painted segmentation (it lives on the voxels of the view-grid volume) at voxel q
      function segValueRow(q) {
        const inside = q.every((x, a) => x >= 0 && x < [NX, NY, NZ][a]);
        const v = inside ? labelVolume[idx3D(q[0], q[1], q[2])] : null;
        let text = "outside";
        if (inside) text = v === 0 ? "0" : `${v} · ${labelDef(v).name}`;
        return { key: "seg", L: "seg", tag: fileTag("seg"), tagHtml: fileTagHtml("seg"), ijk: q, text, color: v ? labelDef(v).color : "" };
      }
      // MARVIN 1.3: current readout mode ("crosshair" | "pointer" | "both", default "both")
      // synchronized across the right-bar Inspector readout, bottom readout strip, and Register column headers.
      function readoutModeNow() {
        const m = typeof dpSettings === "object" && dpSettings ? dpSettings.readoutMode : "both";
        return m === "crosshair" || m === "pointer" || m === "both" ? m : "both";
      }
      function setReadoutMode(mode) {
        if (!["crosshair", "pointer", "both"].includes(mode)) return;
        if (typeof setSetting === "function") setSetting("readoutMode", mode);
        else if (typeof dpSettings === "object" && dpSettings) dpSettings.readoutMode = mode;
        if (typeof regActive === "function" && regActive() && typeof regRefreshReadouts === "function") regRefreshReadouts();
        else updateValueReadouts();
        if (typeof dpcRenderReadout === "function") dpcRenderReadout();
      }
      function valueRows() {
        if (typeof regActive === "function" && regActive()) return regValueRows();
        const mode = readoutModeNow();
        const h = state.hoverVoxel;
        const cIjk = state.cursor;
        const pIjk = h ? [h.i, h.j, h.k] : null;
        const toW = anchorToWorld();
        const crossWorld = m4Apply(toW, cIjk);
        const ptrWorld = pIjk ? m4Apply(toW, pIjk) : null;
        const usePtrAsPrimary = mode === "pointer" && !!pIjk;
        const headWorld = usePtrAsPrimary ? ptrWorld : crossWorld;
        const headLabel = usePtrAsPrimary ? "At pointer" : "At crosshair";
        const head = `${headLabel} · reference world (${headWorld.map((v) => v.toFixed(1)).join(", ")}) mm`;
        const rows = [];
        if (labelVolume && anchorLayer) {
          const cq = segmentationShownMoved() ? layerVoxelOf(anchorLayer, cIjk[0], cIjk[1], cIjk[2]).map(Math.round) : cIjk;
          const crow = segValueRow(cq);
          let prow = null;
          if (pIjk) {
            const pq = segmentationShownMoved() ? layerVoxelOf(anchorLayer, pIjk[0], pIjk[1], pIjk[2]).map(Math.round) : pIjk;
            prow = segValueRow(pq);
          }
          rows.push({
            ...crow,
            ijk: usePtrAsPrimary && prow ? prow.ijk : crow.ijk,
            text: usePtrAsPrimary && prow ? prow.text : crow.text,
            color: usePtrAsPrimary && prow ? prow.color : crow.color,
            crossText: crow.text,
            crossIjk: crow.ijk,
            crossColor: crow.color,
            ptrText: prow ? prow.text : null,
            ptrIjk: prow ? prow.ijk : null,
            ptrColor: prow ? prow.color : "",
            ptrUnlinked: false,
          });
        }
        for (let n = layers.length - 1; n >= 0; n--) {
          const L = layers[n];
          const isLab = L.kind === "labels";
          const cq = layerVoxelOf(L, cIjk[0], cIjk[1], cIjk[2]).map((v) => Math.round(v));
          const cv = layerValueAt(L, cIjk[0], cIjk[1], cIjk[2]);
          const crossText = isLab ? labelValueText(L, cv) : layerRealText(L, cv);
          const crossColor = isLab ? labelValueColor(L, cv) : "";
          let ptrText = null,
            ptrIjk = null,
            ptrColor = "";
          if (pIjk) {
            ptrIjk = layerVoxelOf(L, pIjk[0], pIjk[1], pIjk[2]).map((v) => Math.round(v));
            const pv = layerValueAt(L, pIjk[0], pIjk[1], pIjk[2]);
            ptrText = isLab ? labelValueText(L, pv) : layerRealText(L, pv);
            ptrColor = isLab ? labelValueColor(L, pv) : "";
          }
          rows.push({
            key: String(L.id),
            L,
            tag: fileTag(L),
            tagHtml: fileTagHtml(L),
            ijk: usePtrAsPrimary && ptrIjk ? ptrIjk : cq,
            text: usePtrAsPrimary && ptrText !== null ? ptrText : crossText,
            color: usePtrAsPrimary && ptrText !== null ? ptrColor : crossColor,
            crossText,
            crossIjk: cq,
            crossColor,
            ptrText,
            ptrIjk,
            ptrColor,
            ptrUnlinked: false,
          });
        }
        return { mode, head, crossWorld, ptrWorld, hasPointer: !!pIjk, ptrSource: "", rows };
      }
      // one row of the value list: number and name, [i,j,k], value (the last child, read by the tests)
      function valueRowHtml(r, vr = null) {
        const usePtr = !!(vr && vr.mode !== "crosshair" && vr.hasPointer && r.ptrText !== null && r.ptrText !== undefined && r.ptrIjk);
        const col = usePtr ? r.ptrColor : r.color;
        const ijk = usePtr ? r.ptrIjk : r.ijk;
        const txt = usePtr ? r.ptrText : r.text;
        // a label's colour as a small swatch (its colour as text could be unreadable on the panel)
        const sw = col ? `<span class="dp-swatch dp-val-sw" style="background:${col}" aria-hidden="true"></span>` : "";
        // (v5.0d, WP2: the tip of the name is "#n " and the file's path, layerPathText, in the same form
        // as the tip of its Files row: the number stays before the name, as the stage D page scan asks)
        const tip = r.L ? ` title="#${layerSlot(r.L)} ${escapeHtml(layerPathText(r.L))}"` : "";
        return `<div class="flex gap-2" data-val-row="${r.key}"><span class="truncate flex-1 text-slate-300"${tip}>${r.tagHtml}</span><span class="font-mono-tech text-slate-500">[${ijk.join(",")}]</span><span class="font-mono-tech text-slate-100">${sw}${escapeHtml(txt)}</span></div>`;
      }
      function renderLayerValues() {
        const el = document.getElementById("layerValues");
        if (!el || !layerUI.open) return;
        const vr = valueRows();
        const html = [`<div class="text-slate-400">${escapeHtml(vr.head)}</div>`, ...vr.rows.map((r) => valueRowHtml(r, vr))].join("");
        // (unchanged markup is not written again: the pointer moves call this often)
        if (el.dataset.html === html) return;
        el.dataset.html = html;
        el.innerHTML = html;
      }
      // v5.0d (WP1c, plan rule 4): everything that shows values is refreshed together: the value list
      // of the Files section and, in Register, the status line (Display's status line is written by
      // updateStatusHUD in 03_render.js). Called after a crosshair or pointer move, a transform change,
      // a change of the files and a workspace switch.
      function updateValueReadouts() {
        renderLayerValues();
        // v5.0d (stage D, WP6): the "At the crosshair" card (34_canvasplus.js) draws the same valueRows
        if (typeof dpcRenderCross === "function") dpcRenderCross();
        if (typeof regActive === "function" && regActive() && typeof regUpdateStatusLine === "function") regUpdateStatusLine();
      }
      function bindLayersPanel() {
        const body = document.getElementById("layersPanelBody");
        if (!body) return;
        body.addEventListener("pointerdown", (e) => {
          const g = e.target.closest("[data-grip]");
          if (g && e.button === 0) filesDragStart(e, g);
        });
        body.addEventListener("pointermove", filesDragMove);
        body.addEventListener("pointerup", (e) => filesDrag && e.pointerId === filesDrag.id && filesDragEnd(true));
        body.addEventListener("pointercancel", (e) => filesDrag && e.pointerId === filesDrag.id && filesDragEnd(false));
        const layerOf = (el) => {
          const row = el.closest("[data-layer]");
          const det = el.closest(".dp-layer-detail");
          if (row) return row.dataset.layer === "seg" ? "seg" : findLayer(Number(row.dataset.layer));
          return det ? selectedLayer : null;
        };
        body.addEventListener("click", (e) => {
          const t = e.target.closest("[data-act]");
          if (!t || t.tagName === "INPUT" || t.tagName === "SELECT") return;
          const L = layerOf(t);
          const act = t.dataset.act;
          if (act === "open") return openFilesDialog();
          if (act === "segvis") return toggleShowLabels();
          if (act === "segnew") return openNewSegmentationDialog({});
          if (act === "segversions") return History.openModal();
          if (act === "segclose") return closeSegmentationAsk();
          if (!L || L === "seg") return;
          if (act === "vis") setLayerVisible(L, !L.visible);
          else if (act === "select") selectLayer(L);
          else if (act === "header") openHeaderFor(L);
          else if (act === "up") moveLayer(L, 1);
          else if (act === "down") moveLayer(L, -1);
          else if (act === "checker") toggleChecker(L);
          else if (act === "anchor") setAnchorLayer(L);
          else if (act === "newseg") openNewSegmentationDialog({ ref: L });
          else if (act === "segfrom") openNewSegmentationDialog({ from: L });
          else if (act === "render3d") {
            if (typeof setWorkspaceMode === "function") setWorkspaceMode("display");
            if (typeof extractAllLabelIsosurfaces === "function") extractAllLabelIsosurfaces(L);
          }
          else if (act === "xfm") openAlignPanel(L);
          else if (act === "savemoved") openSaveMovedDialog(L);
          else if (act === "resample") openResampleDialog(L);
          else if (act === "legend") listLayerLabels(L);
          // v5.0d (WP1b): the label file gets its host's transform (24_register.js labelGive)
          else if (act === "hostgive") labelGive(labelHost(L), [L]);
          else if (act === "remove") {
            if (confirm(`Remove the layer "${fileTag(L)}"? (The file on disk is not changed.)`)) removeLayer(L);
          }
        });
        const applyLayerOpacityInput = (t) => {
          const L = layerOf(t);
          if (t.dataset.act === "opacity" && L && L !== "seg") {
            const pct = Math.max(0, Math.min(100, Math.round(Number(t.value) || 0)));
            L.opacity = pct / 100;
            t.title = `Opacity ${pct} %`;
            const row = t.closest("[data-layer]");
            const valEl = row && row.querySelector(`[data-opval="${L.id}"]`);
            if (valEl) valEl.textContent = `${pct}%`;
            if (typeof regOpacityChangedFromFiles === "function") regOpacityChangedFromFiles(L, pct);
            markViewsDirty();
            scheduleRender();
          } else if (t.dataset.act === "segopacity") {
            state.labelOpacity = Number(t.value) / 100;
            const s = document.getElementById("sliderLabelAlpha");
            if (s) s.value = t.value;
            const lb = document.getElementById("lblLabelAlpha");
            if (lb) lb.textContent = `${t.value}%`;
            markViewsDirty();
            scheduleRender();
          }
        };
        body.addEventListener("input", (e) => applyLayerOpacityInput(e.target));
        body.addEventListener("change", async (e) => {
          const t = e.target;
          const L = layerOf(t);
          const act = t.dataset.act;
          if (act === "opacity" || act === "segopacity") {
            applyLayerOpacityInput(t);
            return;
          }
          if (act === "segoutline") {
            state.segOutline = t.checked;
            return markViewsDirty();
          }
          if (!L || L === "seg") return;
          if (act === "interp") {
            L.interp = t.value;
            markViewsDirty();
          } else if (act === "outline") {
            L.outline = t.checked;
            markViewsDirty();
          } else if (act === "host") {
            // v5.0d (WP1b): "Sits on" chosen by hand (24_register.js setLabelHost)
            setLabelHost(L, t.value ? findLayer(Number(t.value)) : null);
          } else if (act === "regowncol") {
            if (typeof regSetLabelOwnColumn === "function") regSetLabelOwnColumn(L, t.checked);
          } else if (act === "regunderlay") {
            if (typeof regSetLabelUnderlay === "function") regSetLabelUnderlay(L, t.checked);
          } else if (act === "regoverhost") {
            if (typeof regSetLabelOverlayHost === "function") regSetLabelOverlayHost(L, t.checked);
          } else if (act === "lut") {
            if (t.value === "seg") L.lut = segmentationLut();
            else return;
            markViewsDirty();
            renderLayersPanelSoon();
          } else if (act === "lutfile" && t.files && t.files[0]) {
            const f = t.files[0];
            t.value = "";
            try {
              const rows = parseLabelTableText(await f.text(), f.name).filter((r) => r.id > 0);
              if (!rows.length) throw new Error("no labels found");
              L.lut = makeLabelLut(rows, f.name);
              // N2: kept as the default for label files opened later without their own table
              rememberLabelTable(rows, f.name);
              markViewsDirty();
              renderLayersPanelSoon();
              showToast(`Colour table ${f.name}: ${rows.length} labels`);
            } catch (err) {
              showToast(`Colour table not read: ${err.message}`);
            }
          }
        });
      }
      function toggleChecker(L = selectedLayer) {
        if (!L || L.kind !== "volume") return showToast("Select a volume layer for the checkerboard");
        if (layers.indexOf(L) === 0) return showToast("The checkerboard compares a layer with the layers below it: move this layer up first");
        L.checker = !L.checker;
        markViewsDirty();
        renderLayersPanelSoon();
        showToast(L.checker ? `Checkerboard: ${fileTag(L)} against the layers below` : "Checkerboard off");
      }
      function toggleSelectedVisibility() {
        const L = selectedLayer;
        if (!L) return;
        setLayerVisible(L, !L.visible);
      }
      async function listLayerLabels(L) {
        const counts = new Map();
        const D = L.data;
        const step = 1 << 22;
        for (let s = 0; s < D.length; s += step) {
          const e = Math.min(D.length, s + step);
          for (let n = s; n < e; n++) {
            const id = D[n];
            if (id) counts.set(id, (counts.get(id) || 0) + 1);
          }
          await yieldToUI();
        }
        layerUI.legend = { id: L.id, rows: [...counts].sort((a, b) => a[0] - b[0]) };
        renderLayersPanel();
      }

      // ---------- memory budget ----------
      function memoryBudgetBytes() {
        if (IS_IPAD || /iPhone|iPod/.test(navigator.userAgent)) return 1300 * 1048576;
        const dm = navigator.deviceMemory || 0; // Chrome / Edge only (GB, capped at 8)
        if (/Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Edg/.test(navigator.userAgent)) return 3000 * 1048576;
        return (dm && dm < 8 ? 2500 : 6000) * 1048576;
      }
