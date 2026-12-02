      /*************************************************************************
       * 26. REGISTER COLUMNS (v5.0 stage B, 5.3): one column per visible volume in its own
       *     space, plus Merged; colour bar per column, target, linked crosshairs and zoom
       *************************************************************************/
      // Layout of the Register workspace:
      //   "columns" (default): one column per visible volume, each drawn on its OWN voxels (space
      //     P = T·A of that volume: nothing is resampled), plus "Merged" = the target's grid with
      //     the target and one moving volume (blend, checkerboard, two colours or flicker).
      //     Rows = anatomical planes (order selectable, default axial, sagittal, coronal), an optional
      //     row with the intensity profile. More than 6 columns, or a narrow window: the columns
      //     scroll sideways and the target's column stays on screen (it sticks to the nearer edge).
      //   "grid": the v4.6 Transform view (the Display views fixed in the world).
      // The target is alignUI.ref (the reference of the Transform panel); the moving volume of
      // Merged is alignUI.layer. Move / Rotate drags act in Merged.
      //
      // v5.0d (stage D, WP1): Register follows the Files list.
      //   1. The volume columns stand in the order of the Files list: layers[0] (the bottom file of
      //      the list) at the left, then upwards. The target keeps the place its file has; only its
      //      mark (TARGET badge, amber frame) says which one it is. Merged is always the last column.
      //   2. Each volume column head has a grip (⠿): dragging it sideways moves the column, which is
      //      one setLayerOrder() call, so the Files list moves with it. Esc cancels. "Move left" and
      //      "Move right" are in the head's menu (right-click, or a long press with a finger or pen).
      //   3. One moving volume everywhere (Merged, the Transform panel, the landmark table): the
      //      selected file when it is a visible volume other than the target, otherwise the top-most
      //      visible volume that is not the target (regRuleMoving). regFilesChanged() applies the rule
      //      after every change of the Files list.
      //   4. The colour bar of each column head is redrawn in the frame in which the colour map or
      //      the window changes (the render loop in 03_render.js calls regRefreshHeads).
      // v5.0d (stage D, WP1b, decision D11): label files in Register. Each label file sits on one
      //   volume, its host (L.hostId), and is drawn over the host's column and in Merged with the
      //   HOST's transform, so it moves with the host. See "label files on their scan" below.
      // Link crosshairs: a click in one column puts the other columns' crosshairs on the same world
      // point through the current transforms (automatic: on once a volume has a transform).
      // Link zoom: the views of one row keep the same millimetres per screen pixel and the
      // crosshair at the same screen point.
      // Sizes: the views change size only when the window, the left bar or a row
      // divider (the gap between two rows: drag; double-click = equal rows) is moved; opening or
      // switching anything else keeps them as they are. The column heads have one fixed height
      // (rows line up across the columns), and a view is redrawn at once at its new size (never stretched).
      const REG_ROW_ORDERS = {
        asc: { name: "Axial · Sagittal · Coronal", rows: [2, 0, 1] },
        sca: { name: "Sagittal · Coronal · Axial", rows: [0, 1, 2] },
        csa: { name: "Coronal · Sagittal · Axial", rows: [1, 0, 2] },
      };
      const REG_PLANE = ["Sagittal", "Coronal", "Axial"];
      const REG_MERGED_MODES = [
        ["blend", "Blend"],
        ["checker", "Checkerboard"],
        ["two", "Two colours"],
        ["flicker", "Flicker"],
      ];
      const REG_FAST = { M: m4Identity(), fast: true };
      const regUI = {
        layout: "columns",
        rowOrder: "asc",
        // MARVIN 1.2: enabled anatomical rows indexed by axis (0=Sagittal, 1=Coronal, 2=Axial)
        enabledRows: [true, true, true],
        profileRow: false,
        // MARVIN 1.2: both Link crosshairs and Link zoom enabled by default
        linkCross: true,
        linkZoom: true,
        merged: "blend",
        blend: 0.5,
        flickerTimer: 0,
        flickerPhase: 0,
        flickerIdx: 0, // MARVIN 1.4: cycles 0..N-1 through all enabled Merged volumes
        mix: {}, // MARVIN 1.4 / 1.5: { [layerId]: { enabled: boolean, weight: number (0..100) } }
        mixCustomized: false, // false = auto Target/Moving; true = explicit user mix or Files opacity selection
        mixExplicit: false, // true when user explicitly used Mix… / All (N) (not cleared by sliding Files opacity back to 100%)
        mixBlendMode: "weighted", // "weighted" (normalized % sum) | "opacity" (true per-volume 0..100% alpha overlay)
        checkerTile: 20, // MARVIN 1.4: checkerboard tile size in slice px (supports 2, 3, 4+ volumes)
        mixPop: null, // open Mix… popover { el }
        spaces: new Map(), // layer id -> space of its column
        merged_sp: null,
        sig: "",
        activeView: null,
        hover: null, // { sp, ijk }
        pop: null, // the open colour-bar popover: { L }
        maxCols: dpSettings.regCols, // Settings ▸ Files: volume columns side by side (v5.0c, the 5.0c request list item 7)
        rowW: [1, 1, 1], // heights of the three plane rows (top to bottom), as fractions: drag the gap between two rows
        profW: 0.6, // height of the profile row, same unit
        rowDrag: null,
        ro: null, // ResizeObserver of the columns and their cells
        eatClick: false, // v5.0d: true from a long press on a column head until the click that ends it
        // v5.0d (stage D, WP6, step 7): the layer ids of the columns whose colour card is pinned with its
        // own pin (style D; "Colour per column" of the Show menu pins all of them). Layer ids are new in
        // every session, so the storage key keeps the slot numbers instead (dpcLayout.register.cardSlots,
        // 34_canvasplus.js; extra of step 11): a volume that opens in a stored slot gets its card pinned once
        // (regRestoreCardPins); its pin decides from then on.
        cardPins: new Set(),
        // the layer ids that regRestoreCardPins has already looked at (each volume once)
        cardSlotsSeen: new Set(),
      };
      const REG_ROW_MIN_PX = 48;
      // v5.0d: the open drag of a column by its grip, or null (see "column heads: move a column")
      let regColDrag = null;

      function regActive() {
        return typeof ui50 === "object" && ui50.ws === "register" && regUI.layout === "columns" && layers.length > 0;
      }
      // the volumes that get a column: visible ones (a volume blinking in the Transform panel's flicker keeps its column)
      function regVolumes() {
        return layers.filter((L) => L.kind === "volume" && L.data && (L.visible || (alignUI.flicker && L === alignUI.layer)));
      }
      function regTarget() {
        const vols = regVolumes();
        let t = alignUI.ref && vols.includes(alignUI.ref) ? alignUI.ref : null;
        if (!t) t = vols.includes(anchorLayer) ? anchorLayer : vols[0] || null;
        return t;
      }
      // the top-most visible volume that is not the target t (`layers` runs bottom to top, so the
      // search starts at the end of the list); null when the target is the only visible volume
      function regTopOther(t) {
        const vols = regVolumes();
        for (let n = vols.length - 1; n >= 0; n--) if (vols[n] !== t) return vols[n];
        return null;
      }
      // the moving volume that Merged shows: the file of the Transform panel when it is a visible
      // volume other than the target; otherwise (a label file in the panel, or the panel's file
      // hidden) the top-most other volume
      function regMoving() {
        const vols = regVolumes(),
          t = regTarget();
        if (alignUI.layer && alignUI.layer !== t && vols.includes(alignUI.layer)) return alignUI.layer;
        return regTopOther(t);
      }
      // v5.0d, rule 3 of the header: the volume that must be the moving one for the present Files
      // list. The selected file when it is a visible volume other than the target, otherwise the
      // top-most visible volume that is not the target. null: only the target is visible.
      function regRuleMoving() {
        const t = regTarget();
        const sel = selectedLayer;
        if (sel && sel !== t && regVolumes().includes(sel)) return sel;
        return regTopOther(t);
      }
      // v5.0d: called after every change of the Files list while Register may be shown: the order,
      // the selected file, a file added, removed, shown or hidden, the target. It makes the file of
      // the Transform panel (alignUI.layer) the one the rule gives, then brings the columns, the
      // Transform panel and the landmark table up to date in the same turn (so the next frame shows
      // them). Does nothing outside the column layout of Register.
      function regFilesChanged() {
        if (!regActive()) return;
        // a file that was removed can be neither the target nor the panel's file
        if (alignUI.ref && !layers.includes(alignUI.ref)) alignUI.ref = null;
        const want = regRuleMoving();
        const sel = selectedLayer;
        // "Transform…" on a label file: the panel keeps that file while it stays selected (as in
        // 5.0c; Merged then shows the top-most other volume). Any other case follows the rule.
        const labelInPanel = !!sel && sel.kind !== "volume" && alignUI.layer === sel && layers.includes(sel);
        let next = alignUI.layer;
        if (!labelInPanel) next = want || (layers.includes(alignUI.layer) ? alignUI.layer : regTarget() || anchorLayer);
        if (next && next !== alignUI.layer) {
          // a blinking file would stay hidden half of the time: stop the flicker on the old file first
          if (alignUI.flicker) alignToggleFlicker();
          alignUI.layer = next;
        }
        regBuild(); // new columns only when their list, the target or the moving volume changed
        if (alignUI.open) alignPanelRefresh(); // redraws the panel when its file is another one now
        if (typeof regObjSyncActivePair === "function") regObjSyncActivePair(regMoving(), regTarget());
      }
      // MARVIN 1.4 (4A): Label columns are completely independent first-class Register columns.
      // Every visible intensity volume and every visible label map (with own-column on) stands
      // directly in Files (`layers`) order, can be freely dragged to any column slot via its `⠿`
      // grip, uses its own transform `L.T`, and has an optional independent grayscale Underlay picker.
      function regVisibleLabels() {
        return layers.filter((L) => L.kind === "labels" && L.data && L.visible);
      }
      function regLabelOwnColOn(L) {
        return !!L && L.kind === "labels" && L.regOwnColumn !== false;
      }
      // Resolve the optional grayscale underlay scan for label column `L`:
      //   - `L.regUnderlayLayerId === 0` -> explicitly None
      //   - `L.regUnderlayLayerId > 0`   -> that open volume layer (independent of host)
      //   - unset                        -> `labelHost(L)` if assigned (preserves v1.3 compatibility)
      function regLabelUnderlayLayer(L) {
        if (!L || L.kind !== "labels") return null;
        if (L.regUnderlay === false) return null;
        if (L.regUnderlayLayerId === 0) return null;
        if (L.regUnderlayLayerId > 0) {
          const picked = layers.find((x) => x && x.id === L.regUnderlayLayerId && x.kind === "volume" && x.data);
          return picked || null;
        }
        return labelHost(L);
      }
      function regLabelUnderlayOn(L) {
        return !!L && L.kind === "labels" && L.regUnderlay !== false && !!regLabelUnderlayLayer(L);
      }
      function regLabelOverlayHostOn(L) {
        return !!L && L.kind === "labels" && (L.regOverlayHost === true || L.regOwnColumn === false);
      }
      function regSetLabelUnderlay(lab, on) {
        if (!lab || lab.kind !== "labels") return;
        lab.regUnderlay = !!on;
        if (lab.regUnderlay && lab.regUnderlayLayerId === 0) {
          const fallback = labelHost(lab) || regVolumes()[0] || null;
          lab.regUnderlayLayerId = fallback ? fallback.id : 0;
        }
        const sp = regUI.spaces.get(lab.id);
        if (sp) regMarkSpace(sp, true);
        if (regActive()) regBuild();
        if (typeof renderLayersPanelSoon === "function") renderLayersPanelSoon();
      }
      function regSetLabelUnderlayLayer(lab, volOrNull) {
        if (!lab || lab.kind !== "labels") return;
        lab.regUnderlayLayerId = volOrNull && volOrNull.kind === "volume" ? volOrNull.id : 0;
        lab.regUnderlay = !!volOrNull;
        const sp = regUI.spaces.get(lab.id);
        if (sp) regMarkSpace(sp, true);
        if (regActive()) regBuild(true);
        if (typeof renderLayersPanelSoon === "function") renderLayersPanelSoon();
      }
      function regSetLabelOverlayHost(lab, on) {
        if (!lab || lab.kind !== "labels") return;
        lab.regOverlayHost = !!on;
        const host = labelHost(lab);
        const hsp = host ? regUI.spaces.get(host.id) : null;
        if (hsp) regMarkSpace(hsp, true);
        if (regUI.merged_sp) regMarkSpace(regUI.merged_sp, true);
        if (regActive()) regBuild();
        if (typeof renderLayersPanelSoon === "function") renderLayersPanelSoon();
      }
      function regSetLabelOwnColumn(lab, on) {
        if (!lab || lab.kind !== "labels") return;
        lab.regOwnColumn = !!on;
        // If own column is turned off while overlay-on-host is off, turn overlay-on-host on so labels stay visible
        if (!lab.regOwnColumn && !lab.regOverlayHost) lab.regOverlayHost = true;
        const host = labelHost(lab);
        const hsp = host ? regUI.spaces.get(host.id) : null;
        if (hsp) regMarkSpace(hsp, true);
        if (regActive()) regFilesChanged();
        if (typeof renderLayersPanelSoon === "function") renderLayersPanelSoon();
      }
      function regColumnLayers() {
        return layers.filter(
          (L) =>
            L &&
            L.data &&
            ((L.kind === "volume" && (L.visible || (alignUI.flicker && L === alignUI.layer))) ||
              (L.kind === "labels" && L.visible && regLabelOwnColOn(L))),
        );
      }
      function regActiveRows() {
        const order = (REG_ROW_ORDERS[regUI.rowOrder] || REG_ROW_ORDERS.asc).rows;
        const enabled = Array.isArray(regUI.enabledRows) ? regUI.enabledRows : [true, true, true];
        const filtered = order.filter((a) => enabled[a]);
        return filtered.length ? filtered : order;
      }
      function regLinkCrossOn() {
        if (regUI.linkCross !== null) return !!regUI.linkCross;
        return layers.some((L) => L.kind === "volume" && L.T && !m4IsIdentity(L.T, 1e-9));
      }

      // ---------- label files on their scan (v5.0d, stage D, WP1b, decision D11) ----------
      // A label file (kind "labels") gets no column. It sits on one intensity volume, its host:
      //   L.hostId = the layer id of the host, or null (none: the file is not drawn in Register).
      // In Register it is drawn over its host's column and in Merged (when the host is the target or
      // the moving volume), on the host's voxels and with the HOST's transform: when the host is moved
      // or turned, its labels move with it. Display keeps drawing it with its own transform (as in
      // 5.0c). While the two transforms differ, the label file's detail in the Files list, its row and
      // its line in the host's column head warn, with a button that gives it the host's transform
      // (alignCopyTo in 14_align.js: one step of the record, so Ctrl+Z takes it back).
      // The host is kept in project.json as the host's file number (key "host" of the label file's
      // record, 09_history.js layerRecords / applyProjectHosts).

      // the host of label file lab (a volume that is open), or null
      function labelHost(lab) {
        if (!lab || lab.kind !== "labels" || lab.hostId === null || lab.hostId === undefined) return null;
        const h = layers.find((x) => x.id === lab.hostId);
        return h && h.kind === "volume" ? h : null;
      }
      // The host rule (plan WP1b rule 1). Sets lab.hostId and returns the host, or null:
      //   1. a volume with the same file grid as lab (sameGeom of geomOf, 1e-3 mm, 14_align.js). When
      //      several have it, the nearest one below lab in the Files list (a file that is opened is put
      //      on top of the list, so the volumes are below it), else the nearest one above;
      //   2. else `selected` (the volume selected when the file was opened, or when its host was closed),
      //      when that is a volume;
      //   3. else none.
      function labelHostOf(lab, selected = selectedLayer) {
        if (!lab || lab.kind !== "labels") return null;
        const grid = geomOf(lab);
        const at = layers.indexOf(lab);
        const sameGrid = (x) => !!x && x !== lab && x.kind === "volume" && sameGeom(geomOf(x), grid, 1e-3);
        let host = null;
        for (let n = at - 1; n >= 0 && !host; n--) if (sameGrid(layers[n])) host = layers[n];
        for (let n = at + 1; n < layers.length && !host; n++) if (sameGrid(layers[n])) host = layers[n];
        if (!host && selected && selected !== lab && selected.kind === "volume" && layers.includes(selected)) host = selected;
        lab.hostId = host ? host.id : null;
        return host;
      }
      // the label files that sit on volume host, in the order of the Files list (bottom to top)
      function labelFilesOn(host) {
        if (!host) return [];
        return layers.filter((x) => x.kind === "labels" && x.hostId === host.id);
      }
      // the label files overlaid onto the host volume's own column (MARVIN 1.3: opt-in via regOverlayHost,
      // default OFF because every label map gets its own dedicated column next to its host)
      function regLabelsOn(host) {
        return labelFilesOn(host).filter((x) => x.data && x.visible && x.opacity > 0 && regLabelOverlayHostOn(x));
      }
      // all visible label files sitting on host (used by Merged so alignment inspection includes host labels)
      function regMergedLabelsOn(host) {
        return labelFilesOn(host).filter((x) => x.data && x.visible && x.opacity > 0);
      }
      // true while lab's own transform differs from its host's (plan rule 4:
      // inv(T_label) · T_host is not the identity, 1e-6): Display then shows it elsewhere than Register
      function labelHostMismatch(lab) {
        const h = labelHost(lab);
        if (!h) return false;
        try {
          return !m4IsIdentity(m4Mul(m4Inv(lab.T || m4Identity()), h.T || m4Identity()), 1e-6);
        } catch (err) {
          return true;
        }
      }
      // gives the label files `labs` the transform of their host (the "Give …" buttons and the toast)
      function labelGive(host, labs) {
        const list = labs.filter((x) => layers.includes(x) && labelHost(x) === host && labelHostMismatch(x));
        if (!host || !layers.includes(host) || !list.length) return;
        alignCopyTo(host, list);
      }
      // The action for the toast after a transform of host was loaded, applied or written into a file's
      // header (showToast in 01e_ui.js, option `action`): offered when host has label files whose
      // transform differs from its own; undefined otherwise (the toast then has no button)
      function labelGiveOffer(host) {
        const labs = labelFilesOn(host).filter(labelHostMismatch);
        if (!labs.length) return undefined;
        return { label: `Give ${labs.map((x) => fileTag(x)).join(", ")} the transform of ${fileTag(host)}`, run: () => labelGive(host, labs) };
      }
      // the text of the warning (Files list, the title of the head's button)
      function labelHostWarning(lab) {
        const h = labelHost(lab);
        return h ? `${fileTag(lab)} does not have the transform of ${fileTag(h)}: Display shows it elsewhere` : "";
      }
      // volume L is being closed (removeLayer, after it left the list): the label files that sat on it
      // get a host by the rule again, with the file selected now
      function labelsAfterHostClosed(L) {
        for (const lab of layers) if (lab.kind === "labels" && lab.hostId === L.id) labelHostOf(lab, selectedLayer);
      }
      // "Sits on" chosen by hand (the label file's detail in the Files list); host null = none
      function setLabelHost(lab, host) {
        if (!lab || lab.kind !== "labels") return;
        lab.hostId = host && host.kind === "volume" && layers.includes(host) ? host.id : null;
        markViewsDirty();
        renderLayersPanelSoon();
        // the hosts are part of regSig: the column heads get their label lines again
        regFilesChanged();
        History.writeProjectJsonSoon();
      }
      // the matrix of label file lab on the column of its host: label voxel = inv(A_label) · A_host ·
      // (host voxel) (plan rule 3); REG_FAST when the two grids are the same
      function regLabelGeomOn(lab, host) {
        if (!lab || lab.kind !== "labels" || labelHost(lab) !== host) return null;
        let M;
        try {
          M = m4Mul(m4Inv(lab.A), host.A);
        } catch (err) {
          return null;
        }
        if (lab.dims.every((n, a) => n === host.dims[a]) && m4IsIdentity(M, 1e-6)) return REG_FAST;
        return { M, fast: false };
      }

      // ---------- spaces ----------
      function regNewView(sp, axis) {
        return {
          name: REG_PLANE[axis],
          axis,
          space: sp,
          canvas: null,
          ctx: null,
          base: null,
          baseCtx: null,
          img: null,
          img32: null,
          zoom: 1,
          panX: 0,
          panY: 0,
          baseDirty: true,
          overlayDirty: true,
          metrics: null,
          cssW: 0,
          cssH: 0,
          dpr: 1,
          zoomBtn: null,
          reg: true,
        };
      }
      // MARVIN 1.3 + 1.4: slice renderer for an independent label column.
      // Draws an optional dimmed grayscale copy (~36% luminance) of any chosen underlay volume
      // resampled in world space onto the label's own voxel grid, then composites the label LUT.
      function regLabelRenderSlice(v, out, W, H, off, su, sv, axis, s) {
        const L = v.space.layer;
        out.fill(BG_PIXEL, 0, W * H);
        const ul = regLabelUnderlayLayer(L);
        if (ul && ul.data) {
          let g = null;
          try {
            const M = m4Mul(m4Inv(m4Mul(ul.T || m4Identity(), ul.A)), m4Mul(L.T || m4Identity(), L.A));
            const fast = ul.dims.every((n, a) => n === L.dims[a]) && m4IsIdentity(M, 1e-6);
            g = fast ? REG_FAST : { M, fast: false };
          } catch (err) {
            g = null;
          }
          if (g) {
            const gray = { ...layerDisp(ul), lutName: "gray", lutInvert: false, opacity: 1, checker: false, under: false, over: false };
            drawVolumeLayer(ul, out, W, H, off, su, sv, axis, s, true, g, gray);
            for (let p = 0; p < W * H; p++) {
              const c = out[p];
              const r = ((c & 255) * 92) >> 8;
              const gr = (((c >>> 8) & 255) * 92) >> 8;
              const b = (((c >>> 16) & 255) * 92) >> 8;
              out[p] = 0xff000000 | (b << 16) | (gr << 8) | r;
            }
          }
        }
        if (L.opacity > 0) drawLabelLayer(L, out, W, H, off, su, sv, axis, s, REG_FAST);
      }
      // =========================================================================
      // MARVIN 1.5: MOVED VOLUME COLUMN VIEW (live moved/warped preview in column)
      // =========================================================================
      // Returns true when volume `L` currently carries a non-identity linear transform or active TPS warp.
      function regLayerIsMoved(L) {
        if (!L || L.kind !== "volume") return false;
        const linMoved = !!(L.T && !m4IsIdentity(L.T, 1e-6));
        const warped = typeof layerWarp === "function" && !!layerWarp(L);
        return linMoved || warped;
      }
      // Returns true when volume `L`'s own Register column should display `L` in its MOVED/WARPED
      // position rather than its static native voxel grid (`L.regColView === "native"` overrides).
      function regColShowsMoved(L) {
        return regLayerIsMoved(L) && L.regColView !== "native";
      }
      // Choose the fixed display frame `{ dims, P }` of volume `L`'s column when `regColShowsMoved(L)` is true:
      //   - Prefer `L`'s own fixed world box `(L.dims, L.A)` whenever `L`'s moved centre stays reasonably inside it,
      //     so dragging/rotating/warping visibly moves the brain right inside its native slice box.
      //   - Fall back to Target `t`'s grid `(t.dims, T_t · A_t)` if a large transform moved `L`'s centre outside `L.A`
      //     (or for a TPS warp whose target differs in FOV), so the moved brain never vanishes off-frame!
      function regColDisplayGrid(L) {
        if (!regColShowsMoved(L)) {
          return { dims: L.dims, P: m4Mul(L.T || m4Identity(), L.A), moved: false };
        }
        const t = regTarget();
        const warp = typeof layerWarp === "function" ? layerWarp(L) : null;
        if (warp) {
          const wt = warpTarget(warp) || t;
          if (wt) {
            // Check whether target center lies comfortably inside L.A; if not, use wt's grid.
            const wtCenter = m4Apply(m4Mul(wt.T || m4Identity(), wt.A), wt.dims.map((n) => (n - 1) / 2));
            try {
              const qOwn = m4Apply(m4Inv(L.A), wtCenter);
              const insideOwn = qOwn.every((v, a) => v >= L.dims[a] * 0.1 && v <= L.dims[a] * 0.9);
              if (insideOwn) return { dims: L.dims, P: L.A, moved: true };
            } catch (err) {}
            return { dims: wt.dims, P: m4Mul(wt.T || m4Identity(), wt.A), moved: true };
          }
          return { dims: L.dims, P: L.A, moved: true };
        }
        try {
          const cMoved = m4Apply(L.T || m4Identity(), m4Apply(L.A, L.dims.map((n) => (n - 1) / 2)));
          const qOwn = m4Apply(m4Inv(L.A), cMoved);
          const insideOwn = qOwn.every((v, a) => v >= L.dims[a] * 0.05 && v <= L.dims[a] * 0.95);
          if (insideOwn || !t || t === L) return { dims: L.dims, P: L.A, moved: true };
          return { dims: t.dims, P: m4Mul(t.T || m4Identity(), t.A), moved: true };
        } catch (err) {
          return { dims: L.dims, P: L.A, moved: true };
        }
      }
      // Convert a fractional voxel `q` in column space `sp` to layer `L`'s NATIVE file world mm.
      function regSpaceVoxelToNativeWorld(sp, L, q) {
        if (!sp || !L || !q) return null;
        if (sp.kind !== "volume" || !regColShowsMoved(L)) return m4Apply(L.A, q);
        const wDisplay = m4Apply(sp.P, q);
        const warp = typeof layerWarp === "function" ? layerWarp(L) : null;
        if (warp) {
          const wt = warpTarget(warp);
          const wTarget = wt ? m4Apply(m4Inv(wt.T || m4Identity()), wDisplay) : wDisplay;
          return lmTpsApply(warp.tps, wTarget);
        }
        try {
          return m4Apply(m4Inv(L.T || m4Identity()), wDisplay);
        } catch (err) {
          return null;
        }
      }
      // Convert a native file-world mm point `wFile` of layer `L` back into fractional voxel coordinates of `sp`.
      function regNativeWorldToSpaceVoxel(sp, L, wFile) {
        if (!sp || !L || !wFile) return null;
        if (sp.kind !== "volume" || !regColShowsMoved(L)) {
          try {
            return m4Apply(m4Inv(L.A), wFile);
          } catch (err) {
            return null;
          }
        }
        const warp = typeof layerWarp === "function" ? layerWarp(L) : null;
        let wDisplay = null;
        if (warp) {
          const xT = warpInverseAt(warp, wFile);
          if (!xT) return null;
          const wt = warpTarget(warp);
          wDisplay = wt ? m4Apply(wt.T || m4Identity(), xT) : xT;
        } else {
          wDisplay = m4Apply(L.T || m4Identity(), wFile);
        }
        try {
          return m4Apply(m4Inv(sp.P), wDisplay);
        } catch (err) {
          return null;
        }
      }
      // Map a voxel coordinate `q` in column space `sp` to layer `L`'s native integer voxel index for readouts.
      function regSpaceSampleNativeIjk(sp, L, q) {
        if (!sp || !L || !q) return null;
        if (sp.kind !== "volume" || !regColShowsMoved(L)) return q.map(Math.round);
        const wNative = regSpaceVoxelToNativeWorld(sp, L, q);
        if (!wNative) return null;
        try {
          return m4Apply(m4Inv(L.A), wNative).map(Math.round);
        } catch (err) {
          return null;
        }
      }
      function regToggleColView(L) {
        if (!L || L.kind !== "volume") return;
        L.regColView = L.regColView === "native" ? "moved" : "native";
        const sp = regUI.spaces.get(L.id);
        if (sp) {
          sp.cursor = regClampCursor(sp, sp.cursor);
          regMarkSpace(sp, true);
        }
        regRefreshHeads();
        regRefreshReadouts();
        scheduleRender();
        showToast(`${fileTag(L)} column: showing ${L.regColView === "native" ? "original native voxels" : "moved / warped position"}`);
      }

      function regSpaceOf(L) {
        let sp = regUI.spaces.get(L.id);
        if (sp && sp.layer === L) return sp;
        if (L.kind === "labels") {
          sp = {
            id: `vol${L.id}`,
            kind: "label",
            layer: L,
            get dims() {
              return L.dims;
            },
            // MARVIN 1.4 (4A): label column uses its OWN independent transform L.T
            get P() {
              return m4Mul(L.T || m4Identity(), L.A);
            },
            cursor: L.dims.map((n) => Math.floor(n / 2)),
            geom: (X) => (X === L ? REG_FAST : null),
            drawList: () => [L],
            dispOf: (X) => ({ ...layerDisp(X), opacity: 1, checker: false }),
            ignoreOpacity: false,
            showSeg: false,
            renderSlice: regLabelRenderSlice,
            drawOverlays: regDrawOverlays,
            viewMoved: regViewMoved,
          };
          sp.views = [0, 1, 2].map((a) => regNewView(sp, a));
          if (anchorLayer) {
            const w = m4Apply(anchorToWorld(), state.cursor);
            try {
              const c = m4Apply(m4Inv(sp.P), w).map(Math.round);
              if (c.every((v, a) => v >= 0 && v < L.dims[a])) sp.cursor = c;
            } catch (err) {}
          }
          regUI.spaces.set(L.id, sp);
          return sp;
        }
        sp = {
          id: `vol${L.id}`,
          kind: "volume",
          layer: L,
          get dims() {
            return regColDisplayGrid(L).dims;
          },
          get P() {
            return regColDisplayGrid(L).P;
          },
          cursor: L.dims.map((n) => Math.floor(n / 2)),
          // MARVIN 1.5: when volume L has a transform or TPS warp (and isn't toggled to Native),
          // its own column renders L (and any overlaid labels on L) visibly moved/warped in real time!
          geom(X) {
            const movedMode = regColShowsMoved(L);
            if (!movedMode) return X === L ? REG_FAST : regLabelGeomOn(X, L);
            const curP = this.P;
            const curDims = this.dims;
            const owner = X.kind === "labels" ? labelHost(X) : X;
            const warp = owner === L && typeof layerWarp === "function" ? layerWarp(L) : null;
            if (warp) {
              try {
                const wt = warpTarget(warp);
                const pre = m4Mul(m4Inv((wt && wt.T) || m4Identity()), curP);
                return { M: m4Identity(), fast: false, warpMap: warpMap(warp, pre, m4Inv(X.A)) };
              } catch (err) {
                return null;
              }
            }
            const T = X === L || (X.kind === "labels" && labelHost(X) === L) ? L.T || m4Identity() : X.T || m4Identity();
            let M;
            try {
              M = m4Mul(m4Inv(X.A), m4Inv(T), curP);
            } catch (err) {
              return null;
            }
            return { M, fast: X.dims.every((n, a) => n === curDims[a]) && m4IsIdentity(M, 1e-6) };
          },
          drawList: () => [L, ...regLabelsOn(L)],
          // MARVIN 1.7 (item 11): respect L.opacity (from the Files opacity slider) in the volume's own
          // Register column as well as in Merged, while keeping checker off in the single-volume column.
          dispOf: (X) => ({ ...layerDisp(X), opacity: Math.max(0, Math.min(1, Number(X.opacity ?? 1))), checker: false }),
          ignoreOpacity: true,
          showSeg: true,
          drawOverlays: regDrawOverlays,
          viewMoved: regViewMoved,
        };
        sp.views = [0, 1, 2].map((a) => regNewView(sp, a));
        // start on the world point of the Display crosshair when it lies inside this volume
        if (anchorLayer) {
          const w = m4Apply(anchorToWorld(), state.cursor);
          const c = m4Apply(m4Inv(sp.P), w).map(Math.round);
          if (c.every((v, a) => v >= 0 && v < L.dims[a])) sp.cursor = c;
        }
        regUI.spaces.set(L.id, sp);
        return sp;
      }
      function regMergedSpace() {
        if (regUI.merged_sp) return regUI.merged_sp;
        const sp = {
          id: "merged",
          kind: "merged",
          get dims() {
            const t = regTarget();
            return t ? t.dims : [1, 1, 1];
          },
          get P() {
            const t = regTarget();
            return t ? m4Mul(t.T || m4Identity(), t.A) : m4Identity();
          },
          // Merged is drawn on the target's grid and shares the target column's crosshair
          get cursor() {
            const t = regTarget();
            return t ? regSpaceOf(t).cursor : [0, 0, 0];
          },
          set cursor(c) {
            const t = regTarget();
            if (t) regSpaceOf(t).cursor = c;
          },
          geom(X) {
            const t = regTarget();
            if (!t) return null;
            if (X === t) return REG_FAST;
            // v5.0d (WP1b) + MARVIN 1.4: a label file uses its host's transform when hosted,
            // or its OWN independent transform L.T when unhosted / explicitly included in Merged Mix.
            let T = X.T || m4Identity();
            if (X.kind === "labels") {
              const host = labelHost(X);
              if (host) T = host.T || m4Identity();
            }
            let M;
            try {
              M = m4Mul(m4Inv(X.A), m4Inv(T), this.P);
            } catch (err) {
              return null;
            }
            // v5.0d (stage D, WP5): a volume with a thin-plate spline warp, or a label file whose host
            // has one, is drawn through the warp (23_warp.js). The map takes a target voxel to the warp
            // target's file world (pre = inverse(T of the warp's target) · P), then f, then the drawn
            // file's voxels (post = inverse(A_X)). Not when the host is the Merged target: the target is
            // drawn as its file (REG_FAST above), so its label files are too.
            const owner = X.kind === "labels" ? labelHost(X) : X;
            const warp = owner && owner !== t && typeof layerWarp === "function" ? layerWarp(owner) : null;
            if (warp) {
              try {
                const pre = m4Mul(m4Inv(warpTarget(warp).T || m4Identity()), this.P);
                return { M, fast: false, warpMap: warpMap(warp, pre, m4Inv(X.A)) };
              } catch (err) {
                return null;
              }
            }
            return { M, fast: X.dims.every((n, a) => n === t.dims[a]) && m4IsIdentity(M, 1e-6) };
          },
          drawList() {
            const t = regTarget(),
              m = regMoving();
            // v5.0d (WP1b): each of the two volumes with the visible label files that sit on it, right after it
            const withLabels = (V) => (V ? [V, ...regMergedLabelsOn(V)] : []);
            if (regUI.merged === "flicker" && m) return withLabels(regUI.flickerPhase ? m : t);
            return [...withLabels(t), ...withLabels(m)];
          },
          dispOf(X, first) {
            const d = { ...layerDisp(X), opacity: 1, checker: false };
            if (first) return d;
            if (regUI.merged === "blend") d.opacity = regUI.blend;
            if (regUI.merged === "checker") d.checker = true;
            return d;
          },
          ignoreOpacity: true,
          showSeg: true,
          renderSlice: regMergedRenderSlice,
          drawOverlays: regDrawOverlays,
          viewMoved: regViewMoved,
        };
        sp.views = [0, 1, 2].map((a) => regNewView(sp, a));
        regUI.merged_sp = sp;
        return sp;
      }
      // =========================================================================
      // MARVIN 1.4: MULTI-VOLUME REGISTER MERGED MIX (Blend / Flicker / Checkerboard)
      // =========================================================================
      // Synchronize `regUI.mix` with open layers. When `!regUI.mixCustomized`, defaults cleanly to
      // Target (`1 - blend`) + Moving (`blend`) so 2-volume workflows and legacy tests stay unchanged.
      // When the user explicitly toggles volumes or sets percentage weights, `regUI.mixCustomized`
      // preserves exact N-volume weights across Blend, Toggle/Flicker, and Checkerboard.
      function regEnsureMix() {
        const vols = regVolumes();
        const labs = regVisibleLabels();
        const openIds = new Set([...vols, ...labs].map((L) => L.id));
        for (const k of Object.keys(regUI.mix)) {
          if (!openIds.has(Number(k))) delete regUI.mix[k];
        }
        const t = regTarget();
        const m = regMoving();
        if (!regUI.mixCustomized) {
          const mvPct = Math.round(Math.max(0, Math.min(1, regUI.blend)) * 100);
          const tgPct = 100 - mvPct;
          for (const V of vols) {
            if (V === t) regUI.mix[V.id] = { enabled: true, weight: tgPct };
            else if (V === m) regUI.mix[V.id] = { enabled: true, weight: mvPct };
            else regUI.mix[V.id] = { enabled: false, weight: 0 };
          }
          for (const LB of labs) {
            const h = labelHost(LB);
            regUI.mix[LB.id] = { enabled: h === t || h === m, weight: 100 };
          }
        } else {
          for (const V of vols) {
            if (!regUI.mix[V.id]) regUI.mix[V.id] = { enabled: false, weight: 0 };
          }
          for (const LB of labs) {
            if (!regUI.mix[LB.id]) regUI.mix[LB.id] = { enabled: false, weight: 100 };
          }
        }
        return regUI.mix;
      }

      // Return all currently enabled intensity volumes in Merged as `[{ L, weight }]`.
      function regMixEnabledVolumes() {
        regEnsureMix();
        const vols = regVolumes();
        const list = [];
        for (const V of vols) {
          const ent = regUI.mix[V.id];
          if (ent && ent.enabled) list.push({ L: V, weight: Math.max(0, Number(ent.weight) || 0) });
        }
        if (!list.length) {
          const t = regTarget();
          const m = regMoving();
          if (t) list.push({ L: t, weight: 50 });
          if (m && m !== t) list.push({ L: m, weight: 50 });
        }
        return list;
      }

      // Return all currently enabled label layers in Merged.
      function regMixEnabledLabels() {
        regEnsureMix();
        const labs = regVisibleLabels();
        return labs.filter((LB) => LB.opacity > 0 && regUI.mix[LB.id] && regUI.mix[LB.id].enabled);
      }

      // Explicitly enable or disable layer `L` in the Merged view.
      function regMixSetEnabled(L, enabled) {
        if (!L) return;
        regEnsureMix();
        regUI.mixCustomized = true;
        regUI.mixExplicit = true;
        const cur = regUI.mix[L.id] || { enabled: false, weight: 0 };
        cur.enabled = !!enabled;
        if (L.kind === "volume" && cur.enabled && cur.weight <= 0) {
          const activeCount = regVolumes().filter((V) => V !== L && regUI.mix[V.id] && regUI.mix[V.id].enabled).length;
          cur.weight = activeCount > 0 ? Math.round(100 / (activeCount + 1)) : 100;
        }
        regUI.mix[L.id] = cur;
        regUI.flickerIdx = 0;
        regMarkSpace(regMergedSpace(), true);
        regRefreshMergedHead();
        regRenderMixPop();
      }

      // Explicitly set percentage weight/opacity (0..100) for volume `L` in the Merged view.
      function regMixSetWeight(L, pct) {
        if (!L) return;
        regEnsureMix();
        regUI.mixCustomized = true;
        regUI.mixExplicit = true;
        const w = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
        regUI.mix[L.id] = { enabled: w > 0, weight: w };
        if (regUI.mixBlendMode === "opacity") {
          L.opacity = w / 100;
          const vsp = regUI.spaces.get(L.id);
          if (vsp) regMarkSpace(vsp, true);
          if (typeof renderLayersPanelSoon === "function") renderLayersPanelSoon();
        }
        regMarkSpace(regMergedSpace(), true);
        regRefreshMergedHead();
        regRenderMixPop();
      }

      // MARVIN 1.5: Overlay ALL open volumes simultaneously in Merged, each with its own independent
      // 0..100% opacity (seeded from each volume's opacity slider in Files; bottom layer at 100%,
      // upper layers at 50% if still at default 100% so every scan is immediately visible together!).
      function regMixShowAll() {
        regEnsureMix();
        const vols = regVolumes();
        if (!vols.length) return;
        regUI.mixCustomized = true;
        regUI.mixExplicit = true;
        regUI.mixBlendMode = "opacity";
        for (let i = 0; i < vols.length; i++) {
          const V = vols[i];
          let pct = Math.round(Math.max(0, Math.min(1, Number(V.opacity ?? 1))) * 100);
          if (i > 0 && pct === 100) {
            pct = 50;
            V.opacity = 0.5;
          }
          if (pct <= 0) {
            pct = i === 0 ? 100 : 50;
            V.opacity = pct / 100;
          }
          regUI.mix[V.id] = { enabled: true, weight: pct };
          const vsp = regUI.spaces.get(V.id);
          if (vsp) regMarkSpace(vsp, true);
        }
        regUI.flickerIdx = 0;
        regMarkSpace(regMergedSpace(), true);
        regRefreshMergedHead();
        regRenderMixPop();
        if (typeof renderLayersPanelSoon === "function") renderLayersPanelSoon();
        showToast(`Merged now overlays all ${vols.length} open volumes (adjust per-file opacity in Files or Mix…)`);
      }

      // MARVIN 1.5: Sync a file opacity slider edit from the right Inspector `Files` menu directly
      // into Register (Merged N-volume opacity overlay + label column & host overlay sliders!).
      function regOpacityChangedFromFiles(L, pct) {
        if (!L) return;
        const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
        if (L.kind === "labels") {
          const lsp = regUI.spaces.get(L.id);
          if (lsp) regMarkSpace(lsp, true);
          const host = labelHost(L);
          const hsp = host ? regUI.spaces.get(host.id) : null;
          if (hsp) regMarkSpace(hsp, true);
          const box = document.getElementById("regCols");
          if (box) {
            const sl = box.querySelector(`[data-reg-labopa="${L.id}"]`);
            if (sl && document.activeElement !== sl) sl.value = String(clamped);
            const cl = box.querySelector(`[data-card-labopa="${L.id}"]`);
            if (cl && document.activeElement !== cl) cl.value = String(clamped);
          }
          if (regUI.merged_sp) regMarkSpace(regUI.merged_sp, true);
          return;
        }
        if (L.kind === "volume" && regActive()) {
          // MARVIN 1.7 (item 11): redraw L's own Register column whenever its Files opacity slider changes.
          const ownSp = regUI.spaces.get(L.id);
          if (ownSp) regMarkSpace(ownSp, true);
          regEnsureMix();
          const vols = regVolumes();
          // If the user has not explicitly opened a custom N-volume Mix / All (N) view and every
          // volume is back at 100% default opacity, cleanly return Merged to default Blend mode.
          if (!regUI.mixExplicit && vols.every((V) => Math.round(Math.max(0, Math.min(1, Number(V.opacity ?? 1))) * 100) >= 100)) {
            regUI.mixCustomized = false;
            regUI.mixBlendMode = "weighted";
            regEnsureMix();
            if (regUI.merged_sp) regMarkSpace(regUI.merged_sp, true);
            regRefreshMergedHead();
            regRenderMixPop();
            return;
          }
          const wasCustom = regUI.mixCustomized;
          regUI.mixCustomized = true;
          regUI.mixBlendMode = "opacity";
          if (!wasCustom) {
            // Seed currently visible Target/Moving volumes from their current opacities (keeping Target visible).
            const t = regTarget();
            const m = regMoving();
            for (const V of vols) {
              const vp = Math.round(Math.max(0, Math.min(1, Number(V.opacity ?? 1))) * 100);
              if (V === L) regUI.mix[V.id] = { enabled: clamped > 0, weight: clamped };
              else if (V === t) regUI.mix[V.id] = { enabled: vp > 0, weight: vp };
              else if (V === m) regUI.mix[V.id] = { enabled: vp > 0, weight: Math.min(vp, Math.round(regUI.blend * 100) || 50) };
              else if (regUI.mix[V.id] && regUI.mix[V.id].enabled) regUI.mix[V.id] = { enabled: vp > 0, weight: vp };
            }
          } else {
            regUI.mix[L.id] = { enabled: clamped > 0, weight: clamped };
          }
          if (regUI.merged_sp) regMarkSpace(regUI.merged_sp, true);
          regRefreshMergedHead();
          regRenderMixPop();
        }
      }

      // Distribute 100% equally across all enabled intensity volumes in Merged.
      function regMixEqualize() {
        regEnsureMix();
        regUI.mixCustomized = true;
        regUI.mixExplicit = true;
        regUI.mixBlendMode = "weighted";
        const en = regMixEnabledVolumes();
        if (!en.length) return;
        const base = Math.floor(100 / en.length);
        let rem = 100 - base * en.length;
        for (const item of en) {
          const w = base + (rem > 0 ? 1 : 0);
          if (rem > 0) rem -= 1;
          regUI.mix[item.L.id] = { enabled: true, weight: w };
        }
        regMarkSpace(regMergedSpace(), true);
        regRefreshMergedHead();
        regRenderMixPop();
      }

      // Normalize current enabled volume weights proportionally to sum to 100%.
      function regMixNormalize() {
        regEnsureMix();
        regUI.mixCustomized = true;
        regUI.mixExplicit = true;
        regUI.mixBlendMode = "weighted";
        const en = regMixEnabledVolumes();
        if (!en.length) return;
        const sum = en.reduce((a, x) => a + x.weight, 0);
        if (sum <= 0) return regMixEqualize();
        let assigned = 0;
        for (let i = 0; i < en.length; i++) {
          const w = i === en.length - 1 ? Math.max(0, 100 - assigned) : Math.round((en[i].weight / sum) * 100);
          assigned += w;
          regUI.mix[en[i].L.id] = { enabled: true, weight: w };
        }
        regMarkSpace(regMergedSpace(), true);
        regRefreshMergedHead();
        regRenderMixPop();
      }

      // Reset Merged Mix back to automatic Target + Moving pairing.
      function regMixResetDefault() {
        regUI.mixCustomized = false;
        regUI.mixExplicit = false;
        regUI.mixBlendMode = "weighted";
        regEnsureMix();
        regUI.flickerIdx = 0;
        regMarkSpace(regMergedSpace(), true);
        regRefreshMergedHead();
        regRenderMixPop();
      }

      // Clear Merged mix state completely whenever a new workspace replaces the open files.
      function regResetMix() {
        regUI.mix = {};
        regUI.mixCustomized = false;
        regUI.mixExplicit = false;
        regUI.mixBlendMode = "weighted";
        regUI.flickerIdx = 0;
      }

      // Manually step to the next (or previous) enabled volume in Toggle/Flicker mode.
      function regFlickerStep(delta = 1) {
        const en = regMixEnabledVolumes();
        if (!en.length) return;
        regUI.flickerIdx = ((regUI.flickerIdx + delta) % en.length + en.length) % en.length;
        regUI.flickerPhase = regUI.flickerIdx & 1;
        regMarkSpace(regMergedSpace(), true);
        regRefreshMergedHead();
      }

      // Concise Merged mix summary (used inside Register header and PNG column caption).
      function regMergedMixShort() {
        const en = regMixEnabledVolumes();
        if (regUI.merged === "flicker") {
          const cur = en[regUI.flickerIdx % Math.max(1, en.length)];
          return cur ? `Toggle ${((regUI.flickerIdx % en.length) + 1)}/${en.length}: #${layerSlot(cur.L)}` : "Toggle";
        }
        if (regUI.merged === "checker") {
          return `Checker (${en.length} vols, ${regUI.checkerTile}px)`;
        }
        if (regUI.merged === "two") {
          return en.length >= 2 ? `Two: #${layerSlot(en[0].L)} + #${layerSlot(en[1].L)}` : "Two colours";
        }
        if (regUI.mixBlendMode === "opacity") {
          return en.map((x) => `#${layerSlot(x.L)} ${Math.round(x.weight)}%`).join(" + ");
        }
        const sum = en.reduce((a, x) => a + x.weight, 0) || 1;
        return en.map((x) => `${Math.round((x.weight / sum) * 100)}% #${layerSlot(x.L)}`).join(" + ");
      }

      // Exact full human-readable description of the Merged mix (exported into PNG bottom footer).
      function regMergedMixDescription() {
        const en = regMixEnabledVolumes();
        const labs = regMixEnabledLabels();
        const labNote = labs.length ? ` + labels [${labs.map((x) => x.fileName || x.name).join(", ")}]` : "";
        if (regUI.merged === "flicker") {
          const idx = regUI.flickerIdx % Math.max(1, en.length);
          const cur = en[idx];
          return `Toggle/Flicker (showing ${idx + 1}/${en.length}: ${cur ? cur.L.fileName || cur.L.name : "—"}; cycle: ${en.map((x) => x.L.fileName || x.L.name).join(", ")})${labNote}`;
        }
        if (regUI.merged === "checker") {
          return `Checkerboard (${regUI.checkerTile} px tiles, ${en.length} volumes: ${en.map((x) => x.L.fileName || x.L.name).join(", ")})${labNote}`;
        }
        if (regUI.merged === "two") {
          const a = en[0] ? en[0].L.fileName || en[0].L.name : "—";
          const b = en[1] ? en[1].L.fileName || en[1].L.name : "—";
          return `Two colours (magenta: ${a}, green: ${b})${labNote}`;
        }
        if (regUI.mixBlendMode === "opacity") {
          const parts = en.map((x) => `${Math.round(x.weight)}% ${x.L.fileName || x.L.name}`);
          return `Overlay (${parts.join(" + ")})${labNote}`;
        }
        const sum = en.reduce((a, x) => a + x.weight, 0) || 1;
        const parts = en.map((x) => `${Math.round((x.weight / sum) * 100)}% ${x.L.fileName || x.L.name}`);
        return `Blend (${parts.join(" + ")})${labNote}`;
      }

      // Refresh the Merged column head's dynamic mix summary and flicker indicator in place.
      function regRefreshMergedHead() {
        const box = document.getElementById("regCols");
        if (!box) return;
        const sub = box.querySelector("[data-reg-merged-sub]");
        if (sub) sub.textContent = regMergedMixShort();
        const fNext = box.querySelector("[data-reg-flicker-next]");
        if (fNext) fNext.classList.toggle("hidden", regUI.merged !== "flicker");
      }

      // Multi-volume slice buffers reused across frames for zero GC overhead.
      let regTwoBuf = null;
      let regMixBufs = [];
      function regMixGetBuf(idx, nPix) {
        if (!regMixBufs[idx] || regMixBufs[idx].length < nPix) regMixBufs[idx] = new Uint32Array(nPix);
        return regMixBufs[idx];
      }

      // Multi-volume Merged slice renderer supporting:
      //   - Blend: true N-volume weighted RGB composite across all enabled volumes + labels
      //   - Checkerboard: generalized 2, 3, 4+ volume tile pattern with adjustable tile size
      //   - Flicker/Toggle: cycles cleanly through ALL enabled volumes (1/N .. N/N)
      //   - Two colours: magenta + green comparison of the first two enabled volumes + labels
      function regMergedRenderSlice(v, out, W, H, off, su, sv, axis, s) {
        const sp = v.space;
        const nPix = W * H;
        const en = regMixEnabledVolumes();
        const labs = regMixEnabledLabels();
        const mode = regUI.merged;

        // Fast legacy-identical path for standard uncustomized 2-volume Blend / Flicker / Checkerboard
        // when N <= 2 and tile size wasn't customized.
        if (!regUI.mixCustomized && en.length <= 2 && mode !== "two" && (mode !== "checker" || regUI.checkerTile === 20)) {
          if (mode === "flicker" && en.length >= 2) {
            const pick = en[regUI.flickerIdx % en.length].L;
            out.fill(BG_PIXEL, 0, nPix);
            const g = sp.geom(pick);
            if (g) drawVolumeLayer(pick, out, W, H, off, su, sv, axis, s, true, g, { ...layerDisp(pick), opacity: 1, checker: false });
            for (const lab of regMergedLabelsOn(pick)) {
              const lg = sp.geom(lab);
              if (lg) drawLabelLayer(lab, out, W, H, off, su, sv, axis, s, lg);
            }
            return;
          }
          return renderSliceInto(out, W, H, off, su, sv, axis, s, sp);
        }

        if (mode === "two") {
          const aL = en[0] ? en[0].L : regTarget();
          const bL = en[1] ? en[1].L : regMoving();
          if (!aL || !bL) return renderSliceInto(out, W, H, off, su, sv, axis, s, sp);
          const gray = (X) => ({ ...layerDisp(X), lutName: "gray", lutInvert: false, opacity: 1, checker: false, under: false, over: false });
          out.fill(0xff000000, 0, nPix);
          const ga = sp.geom(aL);
          if (ga) drawVolumeLayer(aL, out, W, H, off, su, sv, axis, s, true, ga, gray(aL));
          if (!regTwoBuf || regTwoBuf.length < nPix) regTwoBuf = new Uint32Array(nPix);
          const b = regTwoBuf;
          b.fill(0xff000000, 0, nPix);
          const gb = sp.geom(bL);
          if (gb) drawVolumeLayer(bL, b, W, H, off, su, sv, axis, s, true, gb, gray(bL));
          for (let p = 0; p < nPix; p++) {
            const a = out[p] & 255;
            const c = b[p] & 255;
            out[p] = 0xff000000 | (a << 16) | (c << 8) | a;
          }
          for (const lab of labs) {
            const lg = sp.geom(lab);
            if (lg) drawLabelLayer(lab, out, W, H, off, su, sv, axis, s, lg);
          }
          return;
        }

        if (mode === "flicker") {
          const pick = en[regUI.flickerIdx % Math.max(1, en.length)];
          out.fill(BG_PIXEL, 0, nPix);
          if (pick) {
            const g = sp.geom(pick.L);
            if (g) drawVolumeLayer(pick.L, out, W, H, off, su, sv, axis, s, true, g, { ...layerDisp(pick.L), opacity: 1, checker: false });
          }
          for (const lab of labs) {
            const lg = sp.geom(lab);
            if (lg) drawLabelLayer(lab, out, W, H, off, su, sv, axis, s, lg);
          }
          return;
        }

        if (mode === "checker") {
          const N = en.length;
          if (N === 0) {
            out.fill(BG_PIXEL, 0, nPix);
            return;
          }
          const tile = Math.max(4, Math.min(128, Math.round(regUI.checkerTile || 20)));
          const bufs = [];
          for (let k = 0; k < N; k++) {
            const buf = regMixGetBuf(k, nPix);
            buf.fill(BG_PIXEL, 0, nPix);
            const g = sp.geom(en[k].L);
            if (g) drawVolumeLayer(en[k].L, buf, W, H, off, su, sv, axis, s, true, g, { ...layerDisp(en[k].L), opacity: 1, checker: false });
            bufs.push(buf);
          }
          // N-volume generalized checkerboard:
          //   N = 4 -> crisp 2×2 repeating quad; N = 2, 3, 5+ -> diagonal (tu + tr) % N tiling.
          for (let r = 0, p = 0; r < H; r++) {
            const tr = (r / tile) | 0;
            for (let u = 0; u < W; u++, p++) {
              const tu = (u / tile) | 0;
              const idx = N === 4 ? ((tr & 1) << 1) | (tu & 1) : (tu + tr) % N;
              out[p] = bufs[idx][p];
            }
          }
          for (const lab of labs) {
            const lg = sp.geom(lab);
            if (lg) drawLabelLayer(lab, out, W, H, off, su, sv, axis, s, lg);
          }
          return;
        }

        // Default: N-volume Blend — either per-volume independent opacity overlay (MARVIN 1.5)
        // or normalized weighted RGB average (MARVIN 1.4 Equal % / Normalize 100%).
        const active = en.filter((x) => x.weight > 0);
        if (!active.length) {
          out.fill(BG_PIXEL, 0, nPix);
        } else if (regUI.mixBlendMode === "opacity") {
          out.fill(BG_PIXEL, 0, nPix);
          for (let k = 0; k < active.length; k++) {
            const g = sp.geom(active[k].L);
            if (!g) continue;
            const alpha = Math.max(0, Math.min(1, active[k].weight / 100));
            drawVolumeLayer(active[k].L, out, W, H, off, su, sv, axis, s, k === 0, g, { ...layerDisp(active[k].L), opacity: alpha, checker: false });
          }
        } else if (active.length === 1) {
          out.fill(BG_PIXEL, 0, nPix);
          const g = sp.geom(active[0].L);
          if (g) drawVolumeLayer(active[0].L, out, W, H, off, su, sv, axis, s, true, g, { ...layerDisp(active[0].L), opacity: 1, checker: false });
        } else {
          const sumW = active.reduce((a, x) => a + x.weight, 0);
          const bufs = [];
          const wts = [];
          for (let k = 0; k < active.length; k++) {
            const buf = regMixGetBuf(k, nPix);
            buf.fill(BG_PIXEL, 0, nPix);
            const g = sp.geom(active[k].L);
            if (g) drawVolumeLayer(active[k].L, buf, W, H, off, su, sv, axis, s, true, g, { ...layerDisp(active[k].L), opacity: 1, checker: false });
            bufs.push(buf);
            wts.push(active[k].weight / sumW);
          }
          for (let p = 0; p < nPix; p++) {
            let rr = 0,
              gg = 0,
              bb = 0;
            for (let k = 0; k < bufs.length; k++) {
              const c = bufs[k][p];
              const w = wts[k];
              rr += (c & 255) * w;
              gg += ((c >>> 8) & 255) * w;
              bb += ((c >>> 16) & 255) * w;
            }
            out[p] = 0xff000000 | ((bb + 0.5) << 16) | ((gg + 0.5) << 8) | ((rr + 0.5) | 0);
          }
        }
        for (const lab of labs) {
          const lg = sp.geom(lab);
          if (lg) drawLabelLayer(lab, out, W, H, off, su, sv, axis, s, lg);
        }
      }
      function regViews() {
        if (!regActive()) return [];
        const out = [];
        for (const L of regColumnLayers()) out.push(...regSpaceOf(L).views);
        if (regVolumes().length > 1) out.push(...regMergedSpace().views);
        return out;
      }
      function regSpaces() {
        const list = regColumnLayers().map((L) => regSpaceOf(L));
        if (regVolumes().length > 1) list.push(regMergedSpace());
        return list;
      }
      function regMarkSpace(sp, base = true) {
        for (const v of sp.views) {
          if (base) v.baseDirty = true;
          v.overlayDirty = true;
        }
        if (sp.kind !== "merged" && regUI.merged_sp && sp.layer === regTarget()) regMarkSpace(regUI.merged_sp, base);
        scheduleRender();
      }
      // called at the end of updateLayerMatrices (a transform or the file list changed)
      function regMatricesChanged() {
        if (!regActive()) return;
        for (const v of regViews()) {
          v.baseDirty = true;
          v.overlayDirty = true;
        }
        // the volumes, the target or the moving volume changed: new columns (after this update)
        if (regSig() !== regUI.sig && !regUI.buildQueued) {
          regUI.buildQueued = true;
          queueMicrotask(() => {
            regUI.buildQueued = false;
            if (regActive()) regBuild();
          });
        } else regRefreshHeads();
      }

      // ---------- crosshairs ----------
      function regClampCursor(sp, c) {
        const d = sp.dims;
        return c.map((x, a) => Math.max(0, Math.min(d[a] - 1, Math.round(x))));
      }
      // world point (mm) of a space's crosshair
      function regCursorWorld(sp) {
        return m4Apply(sp.P, sp.cursor);
      }
      function regSetCursor(sp, ijk, { link = true, fromView = null } = {}) {
        const before = sp.cursor.slice();
        sp.cursor = regClampCursor(sp, ijk);
        const changed = [0, 1, 2].filter((a) => before[a] !== sp.cursor[a]);
        for (const v of sp.views) {
          if (changed.includes(v.axis)) v.baseDirty = true;
          v.overlayDirty = true;
        }
        if (sp.kind === "merged" || (regUI.merged_sp && sp.layer === regTarget())) regMarkSpace(regMergedSpace(), true);
        const w = regCursorWorld(sp);
        if (link && regLinkCrossOn()) {
          for (const o of regSpaces()) {
            if (o === sp || o.kind === "merged") continue;
            if (sp.kind === "merged" && o.layer === regTarget()) continue;
            try {
              const c = regClampCursor(o, m4Apply(m4Inv(o.P), w));
              if (c.join() !== o.cursor.join()) {
                o.cursor = c;
                regMarkSpace(o, true);
              }
            } catch (err) {}
          }
        }
        // the Display crosshair follows the target column (it is the same point when Display opens)
        if (anchorLayer && (sp.layer === regTarget() || sp.kind === "merged" || (link && regLinkCrossOn()))) {
          const tw = regCursorWorld(regSpaceOf(regTarget() || sp.layer));
          const D = viewDims();
          const c = m4Apply(m4Inv(anchorToWorld()), tw).map(Math.round);
          if (c.every((x, a) => x >= 0 && x < D[a])) state.cursor = c;
        }
        // MARVIN 1.2: only align crosshair screen positions across rows/columns
        // when BOTH Link zoom AND Link crosshairs are enabled; moving an unlinked crosshair must never
        // shift or pan other rows of this column or other columns of this row.
        if (regUI.linkZoom && regLinkCrossOn()) regAlignRows(fromView, "zoom");
        renderFlags.profile = true;
        regRefreshReadouts();
        scheduleRender();
      }
      // a click at view voxel q of space sp; landmark tool aside, the crosshair goes there
      function regStepSlice(delta) {
        const v = regUI.activeView;
        if (!v || !regViews().includes(v)) return false;
        const c = v.space.cursor.slice();
        c[v.axis] += delta;
        regSetCursor(v.space, c, { fromView: v });
        return true;
      }

      // ---------- linked zoom ----------
      // When Link crosshairs is ON: same mm/px along a row AND crosshairs aligned to the same screen point.
      // When Link crosshairs is OFF (MARVIN 1.2): same mm/px zoom scale only on the
      // affected row(s), preserving each view's independent framing (never chasing another column's crosshair).
      function regAlignRows(src, kind = "zoom") {
        const crossLinked = regLinkCrossOn();
        if (!crossLinked && kind === "pan") return;
        const all = regViews();
        const axes = src && !crossLinked ? [src.axis] : [0, 1, 2];
        for (const axis of axes) {
          const row = all.filter((v) => v.axis === axis && v.cssW > 0);
          if (row.length < 2) continue;
          const t = regTarget();
          const s = src && src.axis === axis && row.includes(src) ? src : row.find((v) => v.space.kind !== "merged" && v.space.layer === t) || row.find((v) => v.space.kind !== "merged") || row[0];
          const ms = computeViewMetrics(s);
          const [cu, cv] = spaceVoxelToUV(s.space, axis, ...s.space.cursor);
          const X = ms.offsetX + (cu + 0.5) * ms.scaleX,
            Y = ms.offsetY + (cv + 0.5) * ms.scaleY;
          for (const o of row) {
            if (o === s) continue;
            const prevZoom = o.zoom || 1;
            const prevPanX = o.panX || 0;
            const prevPanY = o.panY || 0;
            o.panX = o.panY = 0;
            o.zoom = 1;
            const m0 = computeViewMetrics(o);
            o.zoom = Math.max(0.05, Math.min(200, ms.scale / m0.fit));
            if (crossLinked) {
              const m1 = computeViewMetrics(o);
              const [u, r] = spaceVoxelToUV(o.space, axis, ...o.space.cursor);
              o.panX = X - (m1.offsetX + (u + 0.5) * m1.scaleX);
              o.panY = Y - (m1.offsetY + (r + 0.5) * m1.scaleY);
            } else {
              const ratio = prevZoom > 0 ? o.zoom / prevZoom : 1;
              o.panX = prevPanX * ratio;
              o.panY = prevPanY * ratio;
            }
            o.overlayDirty = true;
          }
        }
        scheduleRender();
      }
      function regViewMoved(v, kind = "zoom") {
        regUI.activeView = v;
        if (regUI.linkZoom && !regUI.aligning) {
          if (kind === "pan" && !regLinkCrossOn()) return;
          regUI.aligning = true;
          try {
            regAlignRows(v, kind);
          } finally {
            regUI.aligning = false;
          }
        }
      }

      // ---------- overlays: crosshair, landmarks, active-moving badge, column frame ----------
      function regDrawOverlays(v, ctx, m) {
        const sp = v.space;
        drawCrosshairLines(v, ctx, m, sp.cursor);
        if (typeof lmDrawOverlays === "function") lmDrawOverlays(v, ctx, m);
        // MARVIN 1.5: show an unmistakable on-canvas pill in Merged while Move/Rotate/Landmark is active
        // so there is zero ambiguity about which volume moves when 3+ volumes are overlaid together.
        if (sp.kind === "merged" && (alignDragEnabled() || (typeof lmToolOn === "function" && lmToolOn()))) {
          const mv = regMoving();
          if (mv && v.cssW > 110) {
            const text = `Moving: #${layerSlot(mv)} ${mv.name}`;
            ctx.save();
            ctx.font = "600 10.5px Inter, system-ui, sans-serif";
            const maxW = Math.max(60, v.cssW - 18);
            const tw = Math.min(maxW - 14, ctx.measureText(text).width);
            ctx.fillStyle = "rgba(180, 83, 9, 0.88)";
            ctx.strokeStyle = "rgba(251, 191, 36, 0.95)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(6, 6, tw + 14, 19, 5);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#fffbeb";
            ctx.textBaseline = "middle";
            ctx.fillText(text, 13, 15.5, maxW - 14);
            ctx.restore();
          }
        }
        if (regUI.activeView === v) {
          ctx.save();
          ctx.strokeStyle = "rgba(56, 189, 248, 0.55)";
          ctx.lineWidth = 2;
          ctx.strokeRect(1, 1, v.cssW - 2, v.cssH - 2);
          ctx.restore();
        }
      }

      // ---------- page ----------
      // the Columns | 2 × 2 switch in the tool strip (shown in Register only)
      function regPaintLayoutSwitch() {
        for (const b of document.querySelectorAll("[data-reg-layout]")) {
          const on = b.dataset.regLayout === regUI.layout;
          b.classList.toggle("dp-on", on);
          b.setAttribute("aria-checked", String(on));
        }
      }
      function regLayoutChanged() {
        regPaintLayoutSwitch();
        const on = regActive();
        document.body.classList.toggle("dp-reg-on", on); // (not "dp-reg-cols": that is the class of the column box)
        const g = document.getElementById("regGrid");
        if (g) g.classList.toggle("hidden", !on);
        if (!on) {
          regStopFlicker();
          regClosePop();
          return;
        }
        regBuild();
      }
      function setRegisterLayout(layout) {
        regUI.layout = layout === "grid" ? "grid" : "columns";
        regPaintLayoutSwitch();
        regLayoutChanged();
        markViewsDirty();
        renderAlignPanel && alignUI.open && renderAlignPanel();
      }
      function regSig() {
        const cols = regColumnLayers();
        const vols = regVolumes();
        // (v5.0d: the target is part of it; its column no longer changes place, only its mark moves.
        // v5.0d WP1c: so is the order of all files, label files included: it gives the numbers in the
        // column heads, so a new order rebuilds the heads even when the columns keep their order)
        // (v5.0d WP1b + MARVIN 1.3: host and dedicated-column/underlay/overlay flags of each label file)
        const hosts = layers
          .filter((L) => L.kind === "labels")
          .map((L) => `${L.id}@${labelHost(L) ? L.hostId : "-"}:${regLabelOwnColOn(L) ? 1 : 0}${regLabelUnderlayOn(L) ? 1 : 0}${regLabelOverlayHostOn(L) ? 1 : 0}`)
          .join(",");
        // v5.0d (stage D, WP6, step 7): and which column colour cards are pinned into the heads (style D
        // only, regCardSig): a pinned card is part of the head, so pinning one rebuilds the heads
        const rowFlags = (Array.isArray(regUI.enabledRows) ? regUI.enabledRows : [true, true, true]).map((x) => (x ? "1" : "0")).join("");
        return [regUI.layout, regUI.rowOrder, rowFlags, regUI.profileRow, cols.map((L) => L.id).join(","), (regMoving() || {}).id, (regTarget() || {}).id, vols.length > 1, layers.map((L) => L.id).join(","), hosts, regCardSig()].join("|");
      }
      // the columns are rebuilt when the volumes, the target or the rows change
      function regBuild(force = false) {
        const box = document.getElementById("regCols"),
          bar = document.getElementById("regBar");
        if (!box || !bar) return;
        // v5.0d: while a column is dragged by its grip the columns stay as they are (a rebuild would
        // remove the grip that holds the pointer); the rebuild is done when the drag ends
        if (regColDrag) {
          regColDrag.rebuild = true;
          return;
        }
        // v5.0d (step 11 extra): the stored column-card pins for volumes that are new in the columns
        regRestoreCardPins();
        const sig = regSig();
        regRenderBar(bar);
        if (typeof renderLandmarkPanel === "function") renderLandmarkPanel();
        if (!force && sig === regUI.sig && box.childElementCount) {
          regRefreshHeads();
          return;
        }
        regUI.sig = sig;
        regClosePop();
        const cols = regColumnLayers();
        const vols = regVolumes();
        const hasMerged = vols.length > 1;
        const rows = regActiveRows();
        const nCols = cols.length + (hasMerged ? 1 : 0);
        box.style.setProperty("--reg-cols", String(Math.min(regUI.maxCols, Math.max(1, nCols))));
        box.style.setProperty("--reg-rows", String(rows.length + (regUI.profileRow ? 1 : 0)));
        regApplyRowWeights();
        box.dataset.ncols = String(nCols);
        const t = regTarget();
        // v5.0d (WP1b) + MARVIN 1.3: show overlaid label lines on a host volume's head when
        // the label is overlaid onto the host (opt-in toggle, default OFF because labels get their own column)
        const labLines = (L) =>
          labelFilesOn(L)
            .filter((lab) => regLabelOverlayHostOn(lab))
            .map(
              (lab) =>
                `<div class="dp-reg-labline" data-reg-lab="${lab.id}"><button type="button" class="dp-reg-give" data-reg-give="${lab.id}" style="visibility:hidden" title="">⚠</button><span class="dp-swatch dp-val-sw" data-reg-lab-sw="${lab.id}" aria-hidden="true"></span><span class="dp-reg-labval" data-reg-lab-val="${lab.id}"></span> <span class="dp-reg-labname">· ${fileTagHtml(lab)}</span></div>`,
            )
            .join("");
        // v5.0d (stage D, WP6, step 7, plan 5.6.4): T and M after the name (style D; .dpc-only hides them
        // in the Touch layout, which keeps the TARGET badge and the word "moving" of 5.0c). T calls
        // regSetTarget, M regSetMoving (the click handler of bindRegister); no second path.
        const mv = regMoving();
        const regEyeSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
        const eyeBtnHtml = (L) =>
          `<button type="button" class="dp-reg-eye" data-reg-eye="${L.id}" aria-label="Hide #${layerSlot(L)} ${escapeHtml(L.name)}" title="Hide this file from Register and Display (show again from its top-bar chip or Files list)">${regEyeSvg}</button>`;
        const tmHtml = (L) =>
          `<span class="dpc-tm dpc-only"><button type="button" class="dpc-t${L === t ? " dpc-on" : ""}" data-reg-t="${L.id}" aria-pressed="${L === t}" title="${L === t ? "T: the target (the other volumes are moved onto it)" : "T: make this volume the target"}">T</button><button type="button" class="dpc-m${L === mv ? " dpc-on" : ""}" data-reg-m="${L.id}" aria-pressed="${L === mv}" title="${L === mv ? "M: the moving volume (drawn on the target in Merged)" : "M: make this volume the moving one"}">M</button></span>`;
        // v5.0d (stage D, WP6, step 7, plan 5.6.5): the merged column's mode as one select in style D (the
        // 5.0c buttons stay as .dp-dup, rule 2)
        const modeSelHtml = `<select class="dpc-field dpc-only dp-reg-modesel" data-reg-modesel aria-label="How Merged shows the two volumes">${REG_MERGED_MODES.map(([k, n]) => `<option value="${k}"${regUI.merged === k ? " selected" : ""}>${n}</option>`).join("")}</select>`;
        const colHtml = (sp) => {
          const L = sp.layer,
            merged = sp.kind === "merged",
            isLab = sp.kind === "label";
          let head;
          if (merged) {
            const pairBanner =
              t && mv
                ? `<div class="dp-reg-active-pair" data-reg-active-pair title="Edits in Merged (Move, Rotate, Landmarks) act ONLY on the highlighted Moving volume"><span>Editing:</span> <b class="dp-reg-pair-m">#${layerSlot(mv)} ${escapeHtml(mv.name)}</b> <span aria-hidden="true">→</span> <b class="dp-reg-pair-t">#${layerSlot(t)} ${escapeHtml(t.name)}</b></div>`
                : "";
            head = `<div class="dp-reg-title"><span class="dp-reg-name">Merged</span><span class="dp-reg-sub" data-reg-merged-sub>${escapeHtml(regMergedMixShort())}</span><button type="button" class="dp-reg-lchip" data-reg-mixpop title="Choose which volumes/labels are included in Merged, their opacity/% weights, and checkerboard tile size">Mix…</button>${vols.length > 2 ? `<button type="button" class="dp-reg-lchip" data-reg-showall title="Overlay all ${vols.length} open volumes simultaneously in Merged, each with its own opacity">All (${vols.length})</button>` : ""}<button type="button" class="dp-reg-lchip${regUI.merged === "flicker" ? "" : " hidden"}" data-reg-flicker-next title="Step to the next enabled volume in Toggle/Flicker">Next ▸</button>${modeSelHtml}</div>
               ${pairBanner}
               <div class="dp-reg-mode dp-dup" role="radiogroup" aria-label="How Merged shows the two volumes">${REG_MERGED_MODES.map(([k, n]) => `<button type="button" role="radio" data-reg-mode="${k}" aria-checked="${regUI.merged === k}" class="${regUI.merged === k ? "dp-on" : ""}">${n}</button>`).join("")}</div>
               <div class="dp-reg-mrow">${vols.length > 2 ? `<label>moving <select data-reg-moving class="dp-reg-select">${vols
                 .filter((x) => x !== t)
                 .map((x) => `<option value="${x.id}"${x === regMoving() ? " selected" : ""}>#${layerSlot(x)} ${escapeHtml(x.name)}</option>`)
                 .join("")}</select></label>` : ""}<label class="dp-reg-blend${regUI.merged === "blend" ? "" : " dp-reg-off"}">mix <input type="range" min="0" max="1" step="0.05" value="${regUI.blend}" data-reg-blend aria-label="Mix of the moving volume" /></label></div>`;
          } else if (isLab) {
            const host = labelHost(L);
            const ul = regLabelUnderlayLayer(L);
            const underOn = regLabelUnderlayOn(L);
            const overHost = regLabelOverlayHostOn(L);
            const lutTitle = (L.lut && L.lut.name) || "Labels";
            const ulOpts = `<option value="0"${!ul ? " selected" : ""}>Underlay: Off</option>` + vols.map((V) => `<option value="${V.id}"${ul === V ? " selected" : ""}>#${layerSlot(V)} ${escapeHtml(V.name)}</option>`).join("");
            head = `<div class="dp-reg-title"><span class="dp-grip dp-reg-grip" data-reg-grip="${L.id}" aria-hidden="true" title="Drag sideways: move this label column freely (the Files list follows). Right-click the head: Move left / Move right">⠿</span>${eyeBtnHtml(L)}<span class="dp-reg-labpill" title="Independent label column (own transform, freely movable)">LABELS</span><span class="dp-reg-name" title="${escapeHtml(fileTag(L))} (${escapeHtml(lutTitle)})">${fileTagHtml(L)}</span><button type="button" class="dp-reg-give" data-reg-give="${L.id}" style="visibility:hidden" title="">⚠</button></div>
               <div class="dp-reg-labctrls">
                 <button type="button" class="dp-reg-lchip${underOn ? " dp-on" : ""}" data-reg-underlay="${L.id}" aria-pressed="${underOn}" title="Toggle dimmed grayscale underlay behind this label map">${underOn ? "Underlay: Dimmed" : "Underlay: Off"}</button>
                 <select class="dp-reg-select dp-reg-ulsel" data-reg-underlay-src="${L.id}" aria-label="Underlay volume for ${escapeHtml(fileTag(L))}" title="Pick any open volume as optional grayscale underlay">${ulOpts}</select>
                 ${host ? `<button type="button" class="dp-reg-lchip${overHost ? " dp-on" : ""}" data-reg-overhost="${L.id}" aria-pressed="${overHost}" title="Also overlay this label map on top of #${layerSlot(host)}'s column">Overlay #${layerSlot(host)}: ${overHost ? "On" : "Off"}</button>` : ""}
                 <label class="dp-reg-lopa" title="Label opacity (${Math.round(L.opacity * 100)}%)"><input type="range" min="0" max="100" value="${Math.round(L.opacity * 100)}" data-reg-labopa="${L.id}" aria-label="Opacity of ${escapeHtml(fileTag(L))}" /></label>
               </div>
               <div class="dp-reg-read" data-reg-read="${L.id}"></div>`;
          } else {
            const isMov = L === mv;
            const isMoved = regLayerIsMoved(L);
            const showMoved = regColShowsMoved(L);
            const rolePill =
              L === t
                ? `<span class="dp-reg-rolepill dp-reg-role-target dpc-only" title="The target: the moving volume is registered onto this one">TARGET</span>`
                : isMov
                  ? `<span class="dp-reg-rolepill dp-reg-role-moving dpc-only" data-reg-active-moving="${L.id}" title="ACTIVE MOVING: drags, nudges, and landmark fits in Merged move THIS volume">MOVING</span>`
                  : `<button type="button" class="dp-reg-setmov dpc-only" data-reg-m="${L.id}" title="Make #${layerSlot(L)} the active moving volume">Set moving</button>`;
            const viewToggle = `<button type="button" class="dp-reg-lchip${showMoved ? " dp-on" : ""}${isMoved ? "" : " hidden"}" data-reg-colview="${L.id}" title="${showMoved ? "Showing moved/warped volume; click to view original native grid" : "Showing native voxels; click to view moved/warped position"}">${showMoved ? "Moved" : "Native"}</button>`;
            head = `<div class="dp-reg-title"><span class="dp-grip dp-reg-grip" data-reg-grip="${L.id}" aria-hidden="true" title="Drag sideways: move this column (the Files list follows). Right-click the head: Move left / Move right">⠿</span>${eyeBtnHtml(L)}<button type="button" class="dp-reg-name" data-reg-target="${L.id}" title="${L === t ? "The target: the other volumes are moved onto it" : "Click: make this volume the target"}">${fileTagHtml(L)}</button>${L === t ? `<span class="dp-reg-badge" title="The other volumes are registered to this one">TARGET</span>` : isMov ? `<span class="dp-reg-sub">moving</span>` : ""}${rolePill}${viewToggle}${tmHtml(L)}</div>
               <button type="button" class="dp-reg-cbar" data-reg-cbar="${L.id}" title="Colour map, Mmin and Mmax of this column (click for the histogram)"><span class="dpc-lut dpc-only" data-reg-lut="${L.id}"></span><canvas data-reg-cbar-canvas="${L.id}"></canvas><span class="dp-reg-cbar-lo" data-reg-lo="${L.id}"></span><span class="dp-reg-cbar-hi" data-reg-hi="${L.id}"></span><span class="dpc-chev dpc-only" aria-hidden="true">▾</span></button>
               <div class="dp-reg-read" data-reg-read="${L.id}"></div>${labLines(L)}${regCardPinned(L) ? regCardHtml(L, true) : ""}`;
          }
          const cells = rows
            .map((a) => `<div class="dp-reg-cell" data-reg-cell="${sp.id}:${a}"><canvas class="dp-reg-canvas" data-reg-canvas="${sp.id}:${a}" aria-label="${REG_PLANE[a]} of ${merged ? "Merged" : escapeHtml(fileTag(L))}"></canvas><span class="dp-reg-plane">${REG_PLANE[a]}</span></div>`)
            .join("");
          const prof = regUI.profileRow ? `<div class="dp-reg-cell dp-reg-prof"><canvas class="dp-reg-pcanvas" data-reg-prof="${sp.id}"></canvas></div>` : "";
          return `<section class="dp-reg-col${L === t ? " dp-reg-target" : ""}${L === mv ? " dp-reg-moving-active" : ""}${merged ? " dp-reg-merged" : ""}${isLab ? " dp-reg-labcol" : ""}" data-reg-col="${sp.id}"><header class="dp-reg-head">${head}</header>${cells}${prof}</section>`;
        };
        const spaces = regSpaces();
        box.innerHTML = spaces.map(colHtml).join("");
        // v5.0d (stage D, WP6, step 7): the colour cards pinned into the heads (style D)
        for (const card of box.querySelectorAll("[data-reg-card]")) regBindCard(card);
        for (const sp of spaces)
          for (const v of sp.views) {
            const c = box.querySelector(`[data-reg-canvas="${sp.id}:${v.axis}"]`);
            v.canvas = c;
            v.ctx = c ? c.getContext("2d") : null;
            v.baseDirty = v.overlayDirty = true;
            v.base = null;
            if (c) bindRegCanvas(v, c);
          }
        regFitHeads();
        regObserveCells(box);
        regRefreshHeads();
        scheduleRender();
        if (regUI.linkZoom) requestAnimationFrame(() => requestAnimationFrame(() => regAlignRows(null)));
      }
      function regRenderBar(bar) {
        const lc = regLinkCrossOn();
        const en = Array.isArray(regUI.enabledRows) ? regUI.enabledRows : [true, true, true];
        const planeChecks = [
          [2, "Axial"],
          [0, "Sagittal"],
          [1, "Coronal"],
        ]
          .map(([a, lbl]) => `<label class="dp-reg-lab dp-reg-planechk" data-reg-part="rows"><input type="checkbox" data-reg-plane="${a}" ${en[a] ? "checked" : ""}/> ${lbl}</label>`)
          .join("");
        const html = `<label class="dp-reg-lab" data-reg-part="rows">Order <select data-reg-rows class="dp-reg-select">${Object.entries(REG_ROW_ORDERS).map(([k, o]) => `<option value="${k}"${k === regUI.rowOrder ? " selected" : ""}>${o.name}</option>`).join("")}</select></label>
          <span class="dp-reg-planes" data-reg-part="rows" role="group" aria-label="Visible planes">${planeChecks}</span>
          <label class="dp-reg-lab" data-reg-part="rows"><input type="checkbox" data-reg-prof ${regUI.profileRow ? "checked" : ""}/> Profile row</label>
          <label class="dp-reg-lab" data-reg-part="link" title="A click in one column puts the crosshair of the others on the same world point, through the current transforms"><input type="checkbox" data-reg-linkcross ${lc ? "checked" : ""}/> Link crosshairs</label>
          <label class="dp-reg-lab" data-reg-part="link" title="Views of one row keep the same zoom (mm per pixel); also aligns crosshairs when Link crosshairs is on"><input type="checkbox" data-reg-linkzoom ${regUI.linkZoom ? "checked" : ""}/> Link zoom</label>
          <span class="dp-reg-hint" data-reg-part="rows">${regColumnLayers().length + (regVolumes().length > 1 ? 1 : 0) > regUI.maxCols ? `More than ${regUI.maxCols} columns: scroll sideways (the target stays on screen)` : ""}</span>`;
        if (bar.dataset.html !== html) {
          bar.dataset.html = html;
          bar.innerHTML = html;
        }
      }
      // column heads: colour bars, value at the crosshair
      function regRefreshHeads() {
        const box = document.getElementById("regCols");
        if (!box || !regActive()) return;
        for (const L of regVolumes()) {
          const cv = box.querySelector(`[data-reg-colview="${L.id}"]`);
          if (cv) {
            const isMoved = regLayerIsMoved(L);
            const showMoved = regColShowsMoved(L);
            cv.classList.toggle("hidden", !isMoved);
            cv.classList.toggle("dp-on", showMoved);
            const txt = showMoved ? "Moved" : "Native";
            if (cv.textContent !== txt) cv.textContent = txt;
            cv.title = showMoved ? "Showing moved/warped volume; click to view original native grid" : "Showing native voxels; click to view moved/warped position";
          }
          const c = box.querySelector(`[data-reg-cbar-canvas="${L.id}"]`);
          if (!c) continue;
          const d = layerDisp(L);
          // v5.0d (stage D, WP6, step 7): the texts of the line first (minimum, maximum and, in style D, the
          // colour map's name), then the bar's width is measured: in style D they share one line with the bar,
          // so a new text changes the bar's width (measured before, the bar was drawn at the old width and
          // came out different after Display and back: v50d's "colour map Viridis" check)
          const lo = box.querySelector(`[data-reg-lo="${L.id}"]`),
            hi = box.querySelector(`[data-reg-hi="${L.id}"]`);
          if (lo) lo.textContent = layerRealText(L, d.lutMin);
          if (hi) hi.textContent = layerRealText(L, d.lutMax);
          const lutName = box.querySelector(`[data-reg-lut="${L.id}"]`);
          if (lutName) lutName.textContent = LUT_NAMES[d.lutName] || d.lutName;
          const w = Math.max(40, c.clientWidth || 120),
            h = Math.max(6, c.clientHeight || 10);
          if (c.width !== w) c.width = w;
          if (c.height !== h) c.height = h;
          const ctx = c.getContext("2d");
          const lut = getLUT32(LUT_NAMES[d.lutName] ? d.lutName : "gray", d.lutInvert);
          const img = ctx.createImageData(w, h),
            p32 = new Uint32Array(img.data.buffer);
          const uMode = d.underMode || (d.under ? "transparent" : "clamp");
          const oMode = d.overMode || (d.over ? "transparent" : "clamp");
          const uCap = uMode !== "clamp" && w >= 40 ? 4 : 0;
          const oCap = oMode !== "clamp" && w >= 40 ? 4 : 0;
          const cUnder = uMode === "color" ? packHexABGR(d.underColor, lut[0]) : uMode === "transparent" ? 0 : lut[0];
          const cOver = oMode === "color" ? packHexABGR(d.overColor, lut[255]) : oMode === "transparent" ? 0 : lut[255];
          const denom = Math.max(1, w - 1);
          for (let x = 0; x < w; x++) {
            let col;
            if (uCap && x < uCap) col = cUnder;
            else if (oCap && x >= w - oCap) col = cOver;
            else col = lut[Math.min(255, Math.max(0, Math.floor((x / denom) * 255)))];
            for (let y = 0; y < h; y++) p32[y * w + x] = col;
          }
          ctx.putImageData(img, 0, 0);
        }
        // v5.0d (stage D, WP6, step 7): every colour card on screen (pinned in a head, or the one open
        // as a pop-over) shows the numbers of now (a change made elsewhere, for example "Use for all")
        for (const card of document.querySelectorAll("[data-reg-card]")) {
          const L = layers.find((x) => String(x.id) === card.dataset.regCard);
          if (L) regFillCard(card, L);
        }
        regRefreshReadouts();
      }
      // value of each column's volume at its crosshair (and under the pointer), in the file's units
      // (v5.0d, WP1c: also label files for the value rows; their stored number is the label, scale 1,
      // as in layerValueAt; MARVIN 1.2: returns NaN for nanMask voxels)
      function regValueAt(L, ijk) {
        const [nx, ny] = L.dims;
        const c = ijk.map(Math.round);
        if (c.some((x, a) => x < 0 || x >= L.dims[a])) return null;
        const idx = c[0] + c[1] * nx + c[2] * nx * ny;
        if (L.nanMask && (L.nanMask[idx >> 3] & (1 << (idx & 7)))) return NaN;
        return L.data[idx] * (L.kind === "labels" ? 1 : L.scale);
      }
      // MARVIN 1.3: coherent pointer world position in Register.
      // Returns `{ sp, ijk, world }` while hovering without dragging, else null.
      function regPointerState() {
        const h = regUI.hover;
        if (!h || !h.sp) return null;
        return { sp: h.sp, ijk: h.ijk.map(Math.round), world: m4Apply(h.sp.P, h.ijk) };
      }
      // MARVIN 1.3: evaluate a Register space `sp` at pointer `ptr`.
      // When hovering in `sp`, returns `ptr.ijk`; when Link crosshairs is ON, projects `ptr.world`
      // into `sp` so all linked columns update coherently together; when Link crosshairs is OFF,
      // returns `{ unlinked: true }` so unlinked columns show "—" and never mix spaces.
      function regSpacePointerIjk(sp, ptr) {
        if (!ptr || !sp) return null;
        if (ptr.sp === sp) return { ijk: ptr.ijk, unlinked: false };
        if (!regLinkCrossOn()) return { ijk: null, unlinked: true };
        try {
          const q = m4Apply(m4Inv(sp.P), ptr.world).map(Math.round);
          return { ijk: q, unlinked: false };
        } catch (err) {
          return { ijk: null, unlinked: true };
        }
      }
      // The line under each column head (v5.0d + MARVIN 1.3 Crosshair | Pointer | Both):
      // respects readoutModeNow() and updates coherently across linked columns (or "—" when unlinked).
      function regRefreshReadouts() {
        const box = document.getElementById("regCols");
        if (!box || !regActive()) return;
        const mode = typeof readoutModeNow === "function" ? readoutModeNow() : "both";
        const ptr = regPointerState();
        for (const L of regColumnLayers()) {
          const el = box.querySelector(`[data-reg-read="${L.id}"]`);
          if (!el) continue;
          const sp = regSpaceOf(L);
          const w = regCursorWorld(sp).map((x) => `${x >= 0 ? "+" : ""}${x.toFixed(1)}`);
          const crossNativeIjk = regSpaceSampleNativeIjk(sp, L, sp.cursor);
          const rawCrossV = crossNativeIjk ? regValueAt(L, crossNativeIjk) : null;
          const crossVal = L.kind === "labels" ? labelValueText(L, rawCrossV === null ? null : Math.round(rawCrossV)) : layerRealText(L, rawCrossV);
          const crossDispIjk = crossNativeIjk || sp.cursor;
          const crossLine = `<span class="dp-file-num">#${layerSlot(L)}</span> <span class="dp-reg-val" data-reg-val="${L.id}">${escapeHtml(crossVal)}</span> <span class="dp-reg-pos">[${crossDispIjk.join(", ")}] (${w.join(", ")}) mm</span>`;
          let ptrLine = `<span class="dp-reg-pos">&nbsp;</span>`;
          if (ptr) {
            const pInfo = regSpacePointerIjk(sp, ptr);
            if (pInfo && pInfo.unlinked) {
              ptrLine = `<span class="dp-reg-pos">ptr —</span>`;
            } else if (pInfo && pInfo.ijk) {
              const pNatIjk = regSpaceSampleNativeIjk(sp, L, pInfo.ijk);
              const rawPv = pNatIjk ? regValueAt(L, pNatIjk) : null;
              const pvText = L.kind === "labels" ? labelValueText(L, rawPv === null ? null : Math.round(rawPv)) : layerRealText(L, rawPv);
              ptrLine = `<span class="dp-reg-pos">ptr ${escapeHtml(pvText)} [${(pNatIjk || pInfo.ijk).join(", ")}]</span>`;
            }
          }
          let t;
          if (mode === "crosshair") {
            t = crossLine;
          } else if (mode === "pointer" && ptr) {
            const pInfo = regSpacePointerIjk(sp, ptr);
            if (pInfo && !pInfo.unlinked && pInfo.ijk) {
              const pNatIjk = regSpaceSampleNativeIjk(sp, L, pInfo.ijk);
              const rawPv = pNatIjk ? regValueAt(L, pNatIjk) : null;
              const pvText = L.kind === "labels" ? labelValueText(L, rawPv === null ? null : Math.round(rawPv)) : layerRealText(L, rawPv);
              const pw = ptr.world.map((x) => `${x >= 0 ? "+" : ""}${x.toFixed(1)}`);
              t = `<span class="dp-file-num">#${layerSlot(L)}</span> <span class="dp-reg-val" data-reg-val="${L.id}">${escapeHtml(pvText)}</span> <span class="dp-reg-pos">ptr [${(pNatIjk || pInfo.ijk).join(", ")}] (${pw.join(", ")}) mm</span>`;
            } else {
              t = `<span class="dp-file-num">#${layerSlot(L)}</span> <span class="dp-reg-val" data-reg-val="${L.id}">—</span> <span class="dp-reg-pos">ptr (unlinked)</span>`;
            }
          } else {
            t = `${crossLine}<br>${ptrLine}`;
          }
          if (el.dataset.html !== t) {
            el.dataset.html = t;
            el.innerHTML = t;
          }
          // Label column own mismatch warning & opacity sync
          if (L.kind === "labels") {
            const give = box.querySelector(`[data-reg-col="${sp.id}"] [data-reg-give="${L.id}"]`);
            const differs = labelHostMismatch(L);
            const h = labelHost(L);
            if (give) {
              give.style.visibility = differs ? "visible" : "hidden";
              const tip = differs && h ? `${labelHostWarning(L)}. Click: give ${fileTag(L)} the transform of ${fileTag(h)}` : "";
              if (give.title !== tip) give.title = tip;
            }
            const op = box.querySelector(`[data-reg-labopa="${L.id}"]`);
            if (op && document.activeElement !== op) op.value = String(Math.round(L.opacity * 100));
          }
          // v5.0d (WP1b, plan rule 6): the label of each label file overlaid on L at L's crosshair
          for (const lab of labelFilesOn(L)) {
            const line = box.querySelector(`[data-reg-lab="${lab.id}"]`);
            if (!line) continue;
            const v = spaceValueAt(sp, lab, sp.cursor);
            const id = v === null ? null : Math.round(v);
            const val = line.querySelector(`[data-reg-lab-val="${lab.id}"]`);
            const text = labelValueText(lab, id);
            if (val && val.textContent !== text) val.textContent = text;
            const sw = line.querySelector(`[data-reg-lab-sw="${lab.id}"]`);
            const color = labelValueColor(lab, id || 0);
            if (sw) sw.style.background = color || "transparent";
            line.classList.toggle("dp-reg-labhidden", !regLabelsOn(L).includes(lab));
            const give = line.querySelector(`[data-reg-give="${lab.id}"]`);
            const differs = labelHostMismatch(lab);
            if (give) {
              give.style.visibility = differs ? "visible" : "hidden";
              const tip = differs ? `${labelHostWarning(lab)}. Click: give ${fileTag(lab)} the transform of ${fileTag(L)}` : "";
              if (give.title !== tip) give.title = tip;
            }
          }
        }
        // v5.0d (WP1c): the value list of the Files section and the status line follow in the same turn
        if (typeof updateValueReadouts === "function") updateValueReadouts();
      }
      // v5.0d (WP1c, plan rule 3): the voxel of a label file for a given world point (default: target crosshair)
      function regLabelVoxel(lab, worldPt = null) {
        let w = worldPt;
        if (!w) {
          const t = regTarget();
          if (!t) return null;
          w = regCursorWorld(regSpaceOf(t));
        }
        try {
          return m4Apply(m4Inv(m4Mul(lab.T || m4Identity(), lab.A)), w).map(Math.round);
        } catch (err) {
          return null;
        }
      }
      // the voxel of the painted segmentation at crosshair (forPointer=false) or pointer (forPointer=true)
      function regSegVoxel(forPointer = false) {
        const a = anchorLayer;
        if (!a) return [0, 0, 0];
        const ptr = forPointer ? regPointerState() : null;
        if (regColumnLayers().includes(a)) {
          const sp = regSpaceOf(a);
          if (ptr) {
            const pInfo = regSpacePointerIjk(sp, ptr);
            if (!pInfo || pInfo.unlinked || !pInfo.ijk) return null;
            return pInfo.ijk;
          }
          return sp.cursor.map(Math.round);
        }
        if (forPointer) {
          if (!ptr || !regLinkCrossOn()) return null;
          return m4Apply(m4Inv(m4Mul(a.T || m4Identity(), a.A)), ptr.world).map(Math.round);
        }
        const t = regTarget();
        const w = t ? regCursorWorld(regSpaceOf(t)) : [0, 0, 0];
        return m4Apply(m4Inv(m4Mul(a.T || m4Identity(), a.A)), w).map(Math.round);
      }
      // MARVIN 1.3: coherent Crosshair + Pointer rows in Register.
      // Fixes the MARVIN 1.2 bug where dragging #3 froze #3 on stale pre-drag hover while #1/#2 moved,
      // and where hovering #2 mixed #2's pointer with #1/#3's crosshairs and erased world coordinates.
      function regValueRows() {
        const mode = typeof readoutModeNow === "function" ? readoutModeNow() : "both";
        const t = regTarget();
        const ptr = regPointerState();
        const cols = regColumnLayers();
        const crossWorld = t && regLinkCrossOn() ? regCursorWorld(regSpaceOf(t)) : null;
        const ptrWorld = ptr ? ptr.world : null;
        const ptrSource = ptr && ptr.sp && ptr.sp.layer ? fileTag(ptr.sp.layer) : "";
        const usePtrAsPrimary = mode === "pointer" && !!ptr;
        let head = "At each column's crosshair";
        if (mode !== "crosshair" && ptr && ptrWorld) {
          head = `At pointer${ptrSource ? ` · ${ptrSource}` : ""} · world (${ptrWorld.map((v) => v.toFixed(1)).join(", ")}) mm`;
        } else if (crossWorld) {
          head = `At crosshair · world (${crossWorld.map((v) => v.toFixed(1)).join(", ")}) mm`;
        }
        const rows = [];
        if (labelVolume && anchorLayer) {
          const crow = segValueRow(regSegVoxel(false));
          const pq = ptr ? regSegVoxel(true) : null;
          const prow = pq ? segValueRow(pq) : null;
          const ptrUnlinked = !!ptr && !pq;
          rows.push({
            ...crow,
            ijk: usePtrAsPrimary && prow ? prow.ijk : crow.ijk,
            text: usePtrAsPrimary ? (prow ? prow.text : "—") : crow.text,
            color: usePtrAsPrimary && prow ? prow.color : crow.color,
            crossText: crow.text,
            crossIjk: crow.ijk,
            crossColor: crow.color,
            ptrText: ptr ? (prow ? prow.text : "—") : null,
            ptrIjk: prow ? prow.ijk : null,
            ptrColor: prow ? prow.color : "",
            ptrUnlinked,
          });
        }
        for (let n = layers.length - 1; n >= 0; n--) {
          const L = layers[n];
          if (L.kind === "volume") {
            if (!cols.includes(L)) continue;
            const sp = regSpaceOf(L);
            const cNat = regSpaceSampleNativeIjk(sp, L, sp.cursor);
            const cIjk = cNat || sp.cursor.map(Math.round);
            const crossText = layerRealText(L, cNat ? regValueAt(L, cNat) : null);
            let ptrText = null,
              ptrIjk = null,
              ptrUnlinked = false;
            if (ptr) {
              const pInfo = regSpacePointerIjk(sp, ptr);
              if (!pInfo || pInfo.unlinked || !pInfo.ijk) {
                ptrText = "—";
                ptrUnlinked = true;
              } else {
                const pNat = regSpaceSampleNativeIjk(sp, L, pInfo.ijk);
                ptrIjk = pNat || pInfo.ijk;
                ptrText = layerRealText(L, pNat ? regValueAt(L, pNat) : null);
              }
            }
            rows.push({
              key: String(L.id),
              L,
              tag: fileTag(L),
              tagHtml: fileTagHtml(L),
              ijk: usePtrAsPrimary && ptrIjk ? ptrIjk : cIjk,
              text: usePtrAsPrimary ? (ptrText !== null ? ptrText : "—") : crossText,
              color: "",
              crossText,
              crossIjk: cIjk,
              crossColor: "",
              ptrText,
              ptrIjk,
              ptrColor: "",
              ptrUnlinked,
            });
          } else if (L.kind === "labels" && L.visible) {
            const ownCol = cols.includes(L);
            const host = labelHost(L);
            let cq = null,
              pq = null,
              ptrUnlinked = false;
            if (ownCol) {
              const sp = regSpaceOf(L);
              cq = sp.cursor.map(Math.round);
              if (ptr) {
                const pInfo = regSpacePointerIjk(sp, ptr);
                if (!pInfo || pInfo.unlinked || !pInfo.ijk) ptrUnlinked = true;
                else pq = pInfo.ijk;
              }
            } else if (host && cols.includes(host)) {
              const sp = regSpaceOf(host);
              const g = sp.geom(L);
              cq = g ? m4Apply(g.M, sp.cursor.map(Math.round)).map(Math.round) : null;
              if (ptr) {
                const pInfo = regSpacePointerIjk(sp, ptr);
                if (!pInfo || pInfo.unlinked || !pInfo.ijk) ptrUnlinked = true;
                else pq = g ? m4Apply(g.M, pInfo.ijk).map(Math.round) : null;
              }
            } else {
              cq = regLabelVoxel(L);
              if (ptr) {
                if (regLinkCrossOn()) pq = regLabelVoxel(L, ptr.world);
                else ptrUnlinked = true;
              }
            }
            if (!cq) continue;
            const cv = regValueAt(L, cq);
            const crossText = labelValueText(L, cv === null ? null : Math.round(cv));
            const crossColor = labelValueColor(L, cv === null ? 0 : Math.round(cv));
            let ptrText = null,
              ptrColor = "";
            if (ptr) {
              if (ptrUnlinked || !pq) {
                ptrText = "—";
              } else {
                const pv = regValueAt(L, pq);
                ptrText = labelValueText(L, pv === null ? null : Math.round(pv));
                ptrColor = labelValueColor(L, pv === null ? 0 : Math.round(pv));
              }
            }
            rows.push({
              key: String(L.id),
              L,
              tag: fileTag(L),
              tagHtml: fileTagHtml(L),
              ijk: usePtrAsPrimary && pq ? pq : cq,
              text: usePtrAsPrimary ? (ptrText !== null ? ptrText : "—") : crossText,
              color: usePtrAsPrimary && pq ? ptrColor : crossColor,
              crossText,
              crossIjk: cq,
              crossColor,
              ptrText,
              ptrIjk: pq,
              ptrColor,
              ptrUnlinked,
            });
          }
        }
        return { mode, head, crossWorld, ptrWorld, hasPointer: !!ptr, ptrSource: ptr && ptr.sp && ptr.sp.layer ? fileTag(ptr.sp.layer) : "", rows };
      }
      // v5.0d / MARVIN 1.3: the status line in Register respects readoutModeNow() and never freezes on stale hover.
      function regUpdateStatusLine() {
        const mode = typeof readoutModeNow === "function" ? readoutModeNow() : "both";
        const ptr = mode !== "crosshair" ? regPointerState() : null;
        const L = ptr && ptr.sp && ptr.sp.layer ? ptr.sp.layer : regTarget();
        if (!L) return;
        const sp = regSpaceOf(L);
        const ijk = ptr && ptr.sp === sp ? ptr.ijk : sp.cursor;
        const w = m4Apply(sp.P, ijk);
        const natIjk = regSpaceSampleNativeIjk(sp, L, ijk);
        const fmt = (n) => (n >= 0 ? `+${n.toFixed(1)}` : n.toFixed(1));
        const set = (id, text) => {
          const el = document.getElementById(id);
          if (el && el.textContent !== text) el.textContent = text;
        };
        set("hudWorldXYZ", `(${fmt(w[0])}, ${fmt(w[1])}, ${fmt(w[2])})mm`);
        set("hudVoxelIJK", `[${(natIjk || ijk).join(", ")}]`);
        set("hudValueTag", `#${layerSlot(L)}`);
        const rawV = natIjk ? regValueAt(L, natIjk) : null;
        set("hudIntensityT1", L.kind === "labels" ? labelValueText(L, rawV === null ? null : Math.round(rawV)) : layerRealText(L, rawV));
        const lblElem = document.getElementById("hudLabelVal");
        if (lblElem && labelVolume) {
          const q = regSegVoxel(!!ptr) || regSegVoxel(false);
          const r = segValueRow(q);
          const v = r.text === "outside" ? 0 : Number(r.text.split(" ")[0]) || 0;
          const def = labelDef(v);
          lblElem.textContent = v > 0 ? `${v} (${def.short})` : "0 (Bg)";
          lblElem.style.color = v > 0 ? def.color : "rgb(var(--t-slate-300))";
        }
      }
      // Makes L the target. Its column stays where its file stands; only the mark moves (v5.0d).
      // The landmark points are kept as they are: they are stored per file, and the table and the fit
      // are worked out again for the new pair of target and moving volume (lmTargetChanged).
      function regSetTarget(L) {
        if (!L || L.kind !== "volume") return;
        const oldTarget = regTarget();
        alignUI.ref = L;
        // L was the selected file (so it was the moving volume): the two swap. The old target is
        // selected, which makes it the moving volume by the rule of regRuleMoving.
        // selectLayer() calls regFilesChanged() itself; the call below covers the other cases.
        if (selectedLayer === L && oldTarget && oldTarget !== L) selectLayer(oldTarget);
        regFilesChanged(); // the rule for the moving volume, then the columns (the target is part of regSig)
        if (alignUI.open) renderAlignPanel(); // its "relative to" select names the target
        if (typeof lmTargetChanged === "function") lmTargetChanged();
        showToast(`Target: #${layerSlot(L)} ${L.name}. The other volumes are moved onto it.`);
      }
      // Makes L the moving volume (the select in Merged's head). v5.0d: this is the same act as a
      // click on L's row of the Files list: L becomes the selected file, and regFilesChanged()
      // (called by selectLayer) makes it the file of the Transform panel and of the landmark table.
      function regSetMoving(L) {
        if (!L || L.kind !== "volume") return;
        if (L === regTarget()) return showToast(`#${layerSlot(L)} ${L.name} is the target. Click the name of another column to change the target.`);
        if (selectedLayer !== L) selectLayer(L);
        else regFilesChanged(); // already selected (for example after the target changed): apply the rule
      }

      // ---------- column heads: move a column (v5.0d, WP1) ----------
      // Puts the column of volume L at place `to` among the volume columns (0 = the left one) with
      // one setLayerOrder() call, so that the Files list, the views and the project follow together.
      // Files without a column (hidden volumes, label files) keep their neighbours: L is put right
      // above the volume of the column that will stand at its left (or right below the volume of the
      // first column), the smallest change of the list that gives the wanted columns.
      // v5.0d (WP1b): the label files that sit on L move with it (they are drawn on its column) and
      // stand right above it, in their order; L goes above the label files that stand right above the
      // volume at its left and sit on that volume, so that those stay with their host.
      // Returns true when the order changed.
      // MARVIN 1.4 (4A): Move ANY Register column (volume OR independent label column) to slot `to`
      // among `regColumnLayers()` with one `setLayerOrder()` call so the Files list follows cleanly.
      function regPlaceColumn(L, to) {
        const cols = regColumnLayers();
        const from = cols.indexOf(L);
        if (from < 0 || to < 0 || to >= cols.length || to === from) return false;
        const rest = cols.filter((x) => x !== L);
        const next = layers.filter((x) => x !== L);
        if (to === 0) next.splice(next.indexOf(rest[0]), 0, L);
        else {
          const left = rest[to - 1];
          next.splice(next.indexOf(left) + 1, 0, L);
        }
        if (!setLayerOrder(next)) return false;
        showToast(`${fileTag(L)}: now column ${to + 1} of ${cols.length} (the Files list follows)`);
        return true;
      }
      // the head's menu: one place to the left or to the right
      function regMoveColumn(L, delta) {
        return regPlaceColumn(L, regColumnLayers().indexOf(L) + delta);
      }
      function regHeadMenuItems(L) {
        const cols = regColumnLayers();
        const n = cols.indexOf(L);
        return [
          { label: "Move left", disabled: n <= 0, tip: "This column one place to the left; the Files list follows", run: () => regMoveColumn(L, -1) },
          { label: "Move right", disabled: n < 0 || n >= cols.length - 1, tip: "This column one place to the right; the Files list follows", run: () => regMoveColumn(L, 1) },
        ];
      }
      function regOpenHeadMenu(L, x, y) {
        openCtxMenu(regHeadMenuItems(L), x, y, `#${layerSlot(L)} ${L.name}`);
      }
      // the volume or label layer whose column head holds the element el (null: Merged, or not in a head)
      function regHeadLayer(el) {
        const head = el && el.closest ? el.closest(".dp-reg-head") : null;
        const col = head ? head.closest(".dp-reg-col") : null;
        if (!col || col.classList.contains("dp-reg-merged")) return null;
        return layers.find((x) => `vol${x.id}` === col.dataset.regCol) || null;
      }

      // Drag of a column by its grip (mouse, finger, Apple Pencil), built like the drag of a row of
      // the Files list (12_layers.js). A vertical line shows where the column will land.
      // MARVIN 1.4 (4A): works identically for BOTH intensity volume columns and independent label columns.
      function regColDragCancel() {
        if (!regColDrag) return false;
        regColDragEnd(false);
        return true;
      }
      function regColDragGeom() {
        const box = document.getElementById("regCols");
        const allCols = box ? [...box.querySelectorAll(".dp-reg-col:not(.dp-reg-merged)")] : [];
        if (!allCols.length) return null;
        const br = box.getBoundingClientRect();
        const w = allCols[0].offsetWidth;
        const gap = parseFloat(getComputedStyle(box).columnGap) || 0;
        const leftOf = (n) => br.left + n * (w + gap) - box.scrollLeft;
        return { box, br, n: allCols.length, w, gap, leftOf };
      }
      function regColDragShow(x) {
        const g = regColDragGeom();
        if (!g) return;
        let slot = g.n;
        for (let n = 0; n < g.n; n++) {
          if (x < g.leftOf(n) + g.w / 2) {
            slot = n;
            break;
          }
        }
        regColDrag.slot = slot;
        // the line stands in the gap before column `slot` (after the last volume column for slot = n)
        const lineX = Math.max(g.br.left, Math.min(g.br.right - 3, g.leftOf(slot) - g.gap / 2 - 1.5));
        const line = regColDrag.line;
        line.style.left = `${lineX}px`;
        line.style.top = `${g.br.top}px`;
        line.style.height = `${g.br.height}px`;
        line.classList.remove("hidden");
      }
      function regColDragStart(e, grip) {
        const L = layers.find((x) => String(x.id) === grip.dataset.regGrip);
        const col = grip.closest(".dp-reg-col");
        if (!L || !col) return;
        e.preventDefault();
        regClosePop();
        let line = document.getElementById("regDropLine");
        if (!line) {
          // made at the first drag; position: fixed (screen coordinates), so the scrolling row of
          // columns does not clip it
          line = document.createElement("div");
          line.id = "regDropLine";
          line.className = "dp-reg-drop-line hidden";
          line.setAttribute("aria-hidden", "true");
          document.body.appendChild(line);
        }
        regColDrag = { L, id: e.pointerId, grip, col, line, slot: null, x0: e.clientX, moved: false, rebuild: false };
        try {
          grip.setPointerCapture(e.pointerId); // the moves reach the grip also outside its column
        } catch (err) {}
        col.classList.add("dp-reg-dragging");
        document.body.classList.add("dp-files-dragging"); // the "grabbing" cursor everywhere
      }
      function regColDragMove(e) {
        if (!regColDrag || e.pointerId !== regColDrag.id) return;
        if (!regColDrag.moved && Math.abs(e.clientX - regColDrag.x0) < 4) return; // a click, not a drag
        regColDrag.moved = true;
        regColDragShow(e.clientX);
      }
      function regColDragEnd(apply) {
        const d = regColDrag;
        if (!d) return;
        regColDrag = null;
        try {
          d.grip.releasePointerCapture(d.id);
        } catch (err) {}
        d.col.classList.remove("dp-reg-dragging");
        d.line.classList.add("hidden");
        document.body.classList.remove("dp-files-dragging");
        let done = false;
        if (apply && d.moved && d.slot !== null) {
          const from = regColumnLayers().indexOf(d.L);
          // taking the column out first moves the places after it one to the left
          const to = d.slot > from ? d.slot - 1 : d.slot;
          if (from >= 0) done = regPlaceColumn(d.L, to); // (setLayerOrder -> regFilesChanged -> regBuild)
        }
        if (!done && d.rebuild) regBuild(); // a rebuild that was asked for during the drag
      }
      // Scrolls the columns so that Merged is on screen and highlights it for a moment (v5.0c,
      // the 5.0c request list item 3: Move and Rotate act only in Merged, the one column where the moving
      // volume is drawn on the target; the other columns show each volume on its own voxels).
      function regRevealMerged() {
        const box = document.getElementById("regCols");
        const col = box && box.querySelector(".dp-reg-merged");
        if (!col) return false;
        const left = col.offsetLeft - box.offsetLeft,
          right = left + col.offsetWidth;
        if (right > box.scrollLeft + box.clientWidth || left < box.scrollLeft) box.scrollLeft = Math.max(0, right - box.clientWidth);
        col.classList.add("dp-reg-flash");
        clearTimeout(regRevealMerged.timer);
        regRevealMerged.timer = setTimeout(() => col.classList.remove("dp-reg-flash"), 1500);
        return true;
      }
      // A Move / Rotate drag that starts in a column other than Merged moves nothing: say where
      // to drag instead (at most once every 4 s), and move the crosshair as a normal click does
      function regMoveElsewhereHint() {
        const now = performance.now();
        if (now - (regMoveElsewhereHint.last || 0) < 4000) return;
        regMoveElsewhereHint.last = now;
        const m = regMoving();
        regRevealMerged();
        showToast(`${alignUI.mode === "rotate" ? "Rotate" : "Move"} acts in the Merged column, where ${m ? fileTag(m) : "the moving volume"} is drawn on the target: drag there. The other columns show each volume on its own voxels.`);
      }
      function regSetMergedMode(mode) {
        regUI.merged = REG_MERGED_MODES.some(([k]) => k === mode) ? mode : "blend";
        regStopFlicker();
        if (regUI.merged === "flicker")
          regUI.flickerTimer = setInterval(() => {
            if (!regActive()) return regStopFlicker();
            const n = Math.max(1, regMixEnabledVolumes().length);
            regUI.flickerIdx = (regUI.flickerIdx + 1) % n;
            regUI.flickerPhase = regUI.flickerIdx & 1;
            regMarkSpace(regMergedSpace(), true);
            regRefreshMergedHead();
          }, 500);
        const box = document.getElementById("regCols");
        if (box) {
          for (const b of box.querySelectorAll("[data-reg-mode]")) {
            const on = b.dataset.regMode === regUI.merged;
            b.classList.toggle("dp-on", on);
            b.setAttribute("aria-checked", String(on));
          }
          const bl = box.querySelector(".dp-reg-blend");
          if (bl) bl.classList.toggle("dp-reg-off", regUI.merged !== "blend"); // hidden, but keeps its place
          // v5.0d (stage D, WP6, step 7): style D's select of the mode
          const ms = box.querySelector("[data-reg-modesel]");
          if (ms) ms.value = regUI.merged;
        }
        regRefreshMergedHead();
        regMarkSpace(regMergedSpace(), true);
      }
      function regStopFlicker() {
        if (regUI.flickerTimer) clearInterval(regUI.flickerTimer);
        regUI.flickerTimer = 0;
        regUI.flickerPhase = 0;
        regUI.flickerIdx = 0;
      }

      // MARVIN 1.4: Floating Mix… popover for multi-volume Merged controls (checkboxes + % weights + tile size).
      function regCloseMixPop() {
        if (regUI.mixPop && regUI.mixPop.el) regUI.mixPop.el.remove();
        regUI.mixPop = null;
      }
      function regRenderMixPop() {
        if (!regUI.mixPop || !regUI.mixPop.el) return;
        regEnsureMix();
        const vols = regVolumes();
        const labs = regVisibleLabels();
        const rowsHtml = vols
          .map((V) => {
            const ent = regUI.mix[V.id] || { enabled: false, weight: 0 };
            return `<div class="dp-reg-mixrow" data-mix-row="${V.id}">
              <label class="dp-reg-mixchk"><input type="checkbox" data-mix-en="${V.id}" ${ent.enabled ? "checked" : ""}/><span class="truncate">#${layerSlot(V)} ${escapeHtml(V.name)}</span></label>
              <input type="range" min="0" max="100" step="1" value="${ent.weight}" data-mix-rng="${V.id}" aria-label="Weight % for ${escapeHtml(fileTag(V))}" />
              <input type="number" min="0" max="100" step="1" value="${ent.weight}" data-mix-num="${V.id}" class="dp-input dp-reg-mixnum" aria-label="Percentage for ${escapeHtml(fileTag(V))}" /><span>%</span>
            </div>`;
          })
          .join("");
        const labHtml = labs.length
          ? `<div class="dp-reg-mixsec">Label overlays in Merged</div>` +
            labs
              .map((LB) => {
                const ent = regUI.mix[LB.id] || { enabled: false };
                return `<div class="dp-reg-mixrow" data-mix-row="${LB.id}">
                  <label class="dp-reg-mixchk"><input type="checkbox" data-mix-en="${LB.id}" ${ent.enabled ? "checked" : ""}/><span class="truncate">#${layerSlot(LB)} ${escapeHtml(LB.name)}</span></label>
                </div>`;
              })
              .join("")
          : "";
        regUI.mixPop.el.innerHTML = `
          <div class="dp-reg-pop-head"><b>Merged Mix (${vols.length} volumes)</b><button type="button" class="dp-view-btn" data-mix-act="close" aria-label="Close">✕</button></div>
          <div class="text-fs10 text-slate-400">${escapeHtml(regMergedMixDescription())}</div>
          <div class="space-y-1">${rowsHtml}${labHtml}</div>
          <div class="flex flex-wrap items-center gap-1 pt-1 border-t border-slate-800">
            <button type="button" class="dp-btn dp-btn-primary" data-mix-act="showall" title="Overlay every open volume at once using independent opacities">Show all</button>
            <button type="button" class="dp-btn" data-mix-act="equal">Equal %</button>
            <button type="button" class="dp-btn" data-mix-act="norm">Normalize 100%</button>
            <button type="button" class="dp-btn" data-mix-act="reset">Target + Moving</button>
          </div>
          <div class="flex items-center gap-2 text-fs10 text-slate-300 pt-1">
            <span>Mode</span>
            <button type="button" class="dp-reg-lchip${regUI.mixBlendMode === "opacity" ? " dp-on" : ""}" data-mix-act="mode-opacity" title="Each enabled volume composites with its own independent 0–100% opacity (synced with Inspector Files sliders)">Opacity overlay</button>
            <button type="button" class="dp-reg-lchip${regUI.mixBlendMode !== "opacity" ? " dp-on" : ""}" data-mix-act="mode-weighted" title="Normalized weighted average summing to 100%">Weighted %</button>
          </div>
          <div class="flex items-center gap-2 text-fs10 text-slate-300 pt-1">
            <span>Checker tile</span>
            <input type="range" min="4" max="64" step="2" value="${regUI.checkerTile}" data-mix-tile class="flex-1" />
            <span class="font-mono-tech">${regUI.checkerTile} px</span>
          </div>`;
      }
      function regOpenMixPop(anchorEl) {
        if (regUI.mixPop) return regCloseMixPop();
        regClosePop();
        const el = document.createElement("div");
        el.id = "regMixPop";
        el.className = "dp-reg-pop dp-reg-mixpop";
        el.setAttribute("role", "dialog");
        el.setAttribute("aria-label", "Merged view mix configuration");
        document.body.appendChild(el);
        const r = anchorEl.getBoundingClientRect();
        const w = 310;
        const left = Math.max(12, Math.min(r.right - w, window.innerWidth - w - 12));
        const top = Math.max(12, Math.min(r.bottom + 6, window.innerHeight - 280));
        el.style.width = `${w}px`;
        el.style.left = `${Math.round(left)}px`;
        el.style.top = `${Math.round(top)}px`;
        regUI.mixPop = { el };
        el.addEventListener("click", (e) => {
          const b = e.target.closest("[data-mix-act]");
          if (!b) return;
          const act = b.dataset.mixAct;
          if (act === "close") regCloseMixPop();
          else if (act === "showall") regMixShowAll();
          else if (act === "mode-opacity") {
            regUI.mixCustomized = true;
            regUI.mixBlendMode = "opacity";
            regMarkSpace(regMergedSpace(), true);
            regRefreshMergedHead();
            regRenderMixPop();
          } else if (act === "mode-weighted") {
            regUI.mixCustomized = true;
            regUI.mixBlendMode = "weighted";
            regMarkSpace(regMergedSpace(), true);
            regRefreshMergedHead();
            regRenderMixPop();
          }
          else if (act === "equal") regMixEqualize();
          else if (act === "norm") regMixNormalize();
          else if (act === "reset") regMixResetDefault();
        });
        el.addEventListener("change", (e) => {
          const t = e.target;
          if (t.dataset.mixEn) {
            const L = layers.find((x) => String(x.id) === t.dataset.mixEn);
            if (L) regMixSetEnabled(L, t.checked);
          } else if (t.dataset.mixNum) {
            const L = layers.find((x) => String(x.id) === t.dataset.mixNum);
            if (L) regMixSetWeight(L, Number(t.value));
          }
        });
        el.addEventListener("input", (e) => {
          const t = e.target;
          if (t.dataset.mixRng) {
            const L = layers.find((x) => String(x.id) === t.dataset.mixRng);
            if (L) regMixSetWeight(L, Number(t.value));
          } else if (t.matches("[data-mix-tile]")) {
            regUI.checkerTile = Math.max(4, Math.min(128, Math.round(Number(t.value) || 20)));
            regUI.mixCustomized = true;
            regMarkSpace(regMergedSpace(), true);
            regRefreshMergedHead();
            regRenderMixPop();
          }
        });
        regRenderMixPop();
      }

      // ---------- colour bar popover: histogram, Mmin / Mmax (file units), colour map, invert ----------
      function regSetDisp(L, patch) {
        const merged = normalizeDisp({ ...layerDisp(L), ...patch });
        if ("under" in patch && !("underMode" in patch)) {
          merged.underMode = patch.under ? "transparent" : "clamp";
          merged.under = !!patch.under;
        }
        if ("over" in patch && !("overMode" in patch)) {
          merged.overMode = patch.over ? "transparent" : "clamp";
          merged.over = !!patch.over;
        }
        L.disp = merged;
        if (L === dispLayer) {
          syncStateFromDispLayer();
        }
        const sp = regUI.spaces.get(L.id);
        if (sp) regMarkSpace(sp, true);
        // MARVIN 1.3: update dimmed host underlay in any attached label columns too
        for (const lab of labelFilesOn(L)) {
          const lsp = regUI.spaces.get(lab.id);
          if (lsp) regMarkSpace(lsp, true);
        }
        // MARVIN 1.5 fix (Bug 23): refresh Merged whenever L is ANY volume enabled in Merged Mix (not only Target/Moving)!
        if (regUI.merged_sp) {
          const inMix = regMixEnabledVolumes().some((x) => x.L === L);
          if (inMix || L === regTarget() || L === regMoving()) regMarkSpace(regUI.merged_sp, true);
        }
        for (const v of views) v.baseDirty = true;
        regRefreshHeads();
        renderFlags.profile = true;
        scheduleRender();
      }
      function regRealToDisp(L, x) {
        const [lo, hi] = L.realRange || [0, 1000];
        return hi === lo ? 0 : ((x - lo) * 1000) / (hi - lo);
      }
      function regDispToReal(L, v) {
        const [lo, hi] = L.realRange || [0, 1000];
        return lo + (v * (hi - lo)) / 1000;
      }
      function regHistogram(L) {
        if (L._regHist && L._regHist.data === L.data) return L._regHist.bins;
        const bins = new Float64Array(200),
          D = L.data,
          nm = L.nanMask,
          sc = L.scale;
        const rr = L.realRange || [0, 1000];
        const signed = rr[0] < 0 && rr[1] > 0;
        const zeroDisp = signed ? ((0 - rr[0]) * 1000) / (rr[1] - rr[0]) : 0;
        const step = D.length > 4e6 ? Math.ceil(D.length / 4e6) : 1;
        for (let n = 0; n < D.length; n += step) {
          if (nm && (nm[n >> 3] & (1 << (n & 7)))) continue;
          const v = D[n] * sc;
          if (!Number.isFinite(v)) continue;
          if (signed) {
            if (Math.abs(v - zeroDisp) < 0.5) continue;
            bins[Math.max(0, Math.min(199, Math.floor(v / 5)))]++;
          } else if (v > 0.5) bins[Math.max(0, Math.min(199, Math.floor(v / 5)))]++;
        }
        L._regHist = { data: L.data, bins };
        return bins;
      }
      function regOpenPop(L, anchorEl) {
        // v5.0d (stage D, WP6, step 7): style D opens the column colour card (regOpenCard below); the
        // Touch layout keeps this 5.0c pop-over
        if (document.body.classList.contains("dp-mouse")) return regOpenCard(L, anchorEl);
        regClosePop();
        const pop = document.createElement("div");
        pop.className = "dp-reg-pop";
        pop.id = "regPop";
        pop.setAttribute("role", "dialog");
        pop.setAttribute("aria-label", `Colours of ${fileTag(L)}`);
        const d = layerDisp(L);
        const lutOpts = LUT_GROUPS.map((g) => `<optgroup label="${escapeHtml(g.name)}">${g.items.map(([id, name]) => `<option value="${id}"${id === d.lutName ? " selected" : ""}>${escapeHtml(name)}</option>`).join("")}</optgroup>`).join("");
        const num = (v) => +regDispToReal(L, v).toPrecision(6);
        pop.innerHTML = `<div class="dp-reg-pop-head"><b>#${layerSlot(L)} ${escapeHtml(L.name)}</b><button type="button" class="dp-view-btn" data-pop-close aria-label="Close">✕</button></div>
          <canvas class="dp-reg-hist" data-pop-hist></canvas>
          <div class="dp-reg-pop-row"><label>Mmin <input type="number" step="any" class="dp-input w-24" data-pop-min value="${num(d.lutMin)}"/></label>
          <label>Mmax <input type="number" step="any" class="dp-input w-24" data-pop-max value="${num(d.lutMax)}"/></label></div>
          <div class="dp-reg-pop-row"><label>Colours <select class="dp-reg-select" data-pop-lut>${lutOpts}</select></label>
          <label><input type="checkbox" data-pop-inv ${d.lutInvert ? "checked" : ""}/> Invert</label>
          <button type="button" class="dp-btn" data-pop-auto title="Mmin and Mmax from the 1st and 99.5th percentile">Auto</button></div>
          <p class="dp-reg-pop-note">Values in the file's units. Only this volume changes (its column, and Merged when it is shown there).</p>`;
        document.body.appendChild(pop);
        const r = anchorEl.getBoundingClientRect();
        pop.style.left = `${Math.max(8, Math.min(window.innerWidth - 300, r.left))}px`;
        pop.style.top = `${Math.min(window.innerHeight - 260, r.bottom + 4)}px`;
        regUI.pop = { L, el: pop };
        regDrawPopHist();
        pop.addEventListener("click", (e) => {
          if (e.target.closest("[data-pop-close]")) return regClosePop();
          if (e.target.closest("[data-pop-auto]")) {
            const bins = regHistogram(L);
            let tot = 0;
            for (const b of bins) tot += b;
            let acc = 0,
              lo = 0,
              hi = 1000;
            for (let n = 0; n < 200; n++) {
              acc += bins[n];
              if (acc < tot * 0.01) lo = n * 5;
              if (acc < tot * 0.995) hi = (n + 1) * 5;
            }
            regSetDisp(L, { lutMin: lo, lutMax: Math.max(lo + 1, hi) });
            pop.querySelector("[data-pop-min]").value = String(num(lo));
            pop.querySelector("[data-pop-max]").value = String(num(Math.max(lo + 1, hi)));
            regDrawPopHist();
          }
        });
        pop.addEventListener("change", (e) => {
          const t = e.target;
          if (t.matches("[data-pop-min],[data-pop-max]")) {
            const x = Number(t.value);
            if (!Number.isFinite(x)) return;
            const v = regRealToDisp(L, x);
            regSetDisp(L, t.matches("[data-pop-min]") ? { lutMin: v } : { lutMax: v });
            regDrawPopHist();
          } else if (t.matches("[data-pop-lut]")) regSetDisp(L, { lutName: t.value });
          else if (t.matches("[data-pop-inv]")) regSetDisp(L, { lutInvert: t.checked });
        });
      }
      function regDrawPopHist() {
        const p = regUI.pop;
        if (!p) return;
        const c = p.el.querySelector("[data-pop-hist]");
        const W = (c.width = 280),
          H = (c.height = 90);
        const ctx = c.getContext("2d");
        ctx.fillStyle = themeRGB("canvas-panel");
        ctx.fillRect(0, 0, W, H);
        const bins = regHistogram(p.L);
        let mx = 1;
        for (const b of bins) mx = Math.max(mx, Math.log1p(b));
        ctx.fillStyle = themeRGB("canvas-line", 0.8);
        for (let n = 0; n < 200; n++) {
          const h = (Math.log1p(bins[n]) / mx) * (H - 4);
          ctx.fillRect((n / 200) * W, H - h, W / 200 + 0.5, h);
        }
        const d = layerDisp(p.L);
        ctx.strokeStyle = themeRGB("dpc-accent");
        ctx.lineWidth = 1.5;
        for (const v of [d.lutMin, d.lutMax]) {
          const x = (v / 1000) * W;
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, H);
          ctx.stroke();
        }
      }
      function regClosePop() {
        if (regUI.pop && regUI.pop.el) regUI.pop.el.remove();
        regUI.pop = null;
      }

      // ---------- v5.0d (stage D, WP6, step 7): the column colour cards (plan 5.6.5) ----------
      // Style D only (the Mouse layout). Each volume column has a colour card that acts on its own volume's
      // colours (layerDisp(L), written through regSetDisp, so the file selected in Display does not change):
      //   closed  the colour line of the head (colour map name, minimum, thin bar, maximum, chevron);
      //   open    a click on the line: the card floats under the head (#regPop, at least 284 px wide) and
      //           closes on Escape, on a click elsewhere or on its ✕;
      //   pinned  its pin, or "Colour per column" in the Show menu (dpcLayout.register.columnColour): the card
      //           is part of the head; regFitHeads gives every head the height of the tallest one, so the
      //           picture rows start under the cards (nothing is covered, rule 11).
      // The card: colour map and invert; the volume's histogram (dpcFineHist of 34_canvasplus.js: 1,000 bins
      // of display values, the bins of computeVolumeHistogram, kept per volume until its voxel array or
      // scale changes) with the two limits (drag them); the minimum and maximum in the file's units; Auto
      // 2–98 % (the rule of autoRangeLUT); "⋯" (under / over transparent, interpolation of all views); "Use
      // these colours for all volumes" (dpcUseColoursForAll with this volume as the source, 5.6.6); one line
      // per label file that sits on the volume (WP1b): eye, colour, number and name, colour table, opacity,
      // "⋯" with "Sits on". A column ignores the opacity of its own volume (plan rule 5), so the card has
      // no opacity slider for the volume itself.
      // The parts keep the data-pop-* names of the 5.0c pop-over (tests and the Touch layout use them).
      function regCardSig() {
        if (!document.body.classList.contains("dp-mouse")) return "";
        if (typeof dpcLayout === "object" && dpcLayout.register.columnColour) return "cards:all";
        return `cards:${[...regUI.cardPins].join(",")}`;
      }
      // Is the colour card of volume L pinned into its head? (style D only)
      function regCardPinned(L) {
        if (!L || !document.body.classList.contains("dp-mouse")) return false;
        if (typeof dpcLayout === "object" && dpcLayout.register.columnColour) return true;
        return regUI.cardPins.has(L.id);
      }
      // The card's HTML; pinned = true: the variant inside the head (class dpc-in, no ✕)
      function regCardHtml(L, pinned) {
        const tag = escapeHtml(`#${layerSlot(L)} ${L.name}`);
        const lutOpts = LUT_GROUPS.map((g) => `<optgroup label="${escapeHtml(g.name)}">${g.items.map(([id, name]) => `<option value="${id}">${escapeHtml(name)}</option>`).join("")}</optgroup>`).join("");
        const pinTip = pinned ? "Unpin: the card closes (the colour line opens it again)" : "Pin: the card stays open in the column head; the pictures move down";
        const head = `<div class="dpc-card-head"><span>Colour</span><span class="dpc-card-sub">${tag}</span><button type="button" class="dpc-pin${pinned ? " dpc-on" : ""}" data-card-pin aria-pressed="${pinned}" title="${pinTip}" aria-label="${pinTip}">${DPC_PIN}</button>${pinned ? "" : `<button type="button" class="dpc-ib dpc-card-x" data-pop-close aria-label="Close">✕</button>`}</div>`;
        const labs = labelFilesOn(L)
          .map(
            (lab) =>
              `<div class="dpc-labline" data-card-lab="${lab.id}"><button type="button" class="dpc-ib dpc-labeye" data-card-labeye="${lab.id}" aria-label="Show or hide ${escapeHtml(fileTag(lab))}"></button><span class="dpc-dot" style="background:${escapeHtml(dpcLabelDot(lab))}"></span><span class="dpc-nm">${fileTagHtml(lab)}</span><span class="dpc-faint dpc-labtable">${escapeHtml((lab.lut && lab.lut.name) || "")}</span><input type="range" min="0" max="100" class="dpc-labopa" data-card-labopa="${lab.id}" aria-label="Opacity of ${escapeHtml(fileTag(lab))}"/><button type="button" class="dpc-ib dpc-labmore" data-card-labmore="${lab.id}" aria-label="More for ${escapeHtml(fileTag(lab))}: Sits on">⋯</button></div>`,
          )
          .join("");
        return `<div class="dpc-cpop${pinned ? " dpc-in" : " dpc-float"}" data-reg-card="${L.id}" role="group" aria-label="Colours of ${tag}">${head}
          <div class="dpc-crow"><select class="dpc-field dpc-grow" data-pop-lut aria-label="Colour map">${lutOpts}</select><button type="button" class="dpc-ib dpc-inv" data-pop-inv aria-label="Invert the colour map" title="Invert the colour map">◐</button></div>
          <div class="dpc-hist"><canvas data-pop-hist aria-label="Histogram of ${tag}; drag a limit"></canvas></div>
          <div class="dpc-crow"><label class="dpc-numlab">min <input type="number" step="any" class="dpc-field dpc-num" data-pop-min aria-label="Minimum in the file's units"/></label><label class="dpc-numlab">max <input type="number" step="any" class="dpc-field dpc-num" data-pop-max aria-label="Maximum in the file's units"/></label></div>
          <div class="dpc-rc-grid" role="group" aria-label="Out-of-range and NaN colours">
            <span class="dpc-rc-lbl">&lt; Mmin</span><select class="dpc-field dpc-rc-sel" data-pop-under-mode aria-label="Below Mmin"><option value="clamp">End colour</option><option value="transparent">Transparent</option><option value="color">Custom</option></select><input type="color" class="dpc-rc-col" data-pop-under-col aria-label="Custom colour below Mmin"/>
            <span class="dpc-rc-lbl">&gt; Mmax</span><select class="dpc-field dpc-rc-sel" data-pop-over-mode aria-label="Above Mmax"><option value="clamp">End colour</option><option value="transparent">Transparent</option><option value="color">Custom</option></select><input type="color" class="dpc-rc-col" data-pop-over-col aria-label="Custom colour above Mmax"/>
            <span class="dpc-rc-lbl">NaN</span><select class="dpc-field dpc-rc-sel" data-pop-nan-mode aria-label="NaN values"><option value="transparent">Transparent</option><option value="color">Custom</option></select><input type="color" class="dpc-rc-col" data-pop-nan-col aria-label="Custom colour for NaN"/>
          </div>
          <div class="dpc-crow"><button type="button" class="dpc-tb dpc-sm-tb" data-pop-auto title="Minimum and maximum at 2 % and 98 % of signal voxels">Auto 2–98 %</button><button type="button" class="dpc-ib" data-card-more aria-label="More: interpolation" title="More: interpolation">⋯</button></div>
          <div class="dpc-useall">Use these colours for all volumes<div class="dpc-seg dpc-sm"><button type="button" data-card-all="numbers" title="Every other intensity volume gets these numbers">Same numbers</button><button type="button" data-card-all="percentiles" title="Every other intensity volume gets the values at the same percentiles of its own voxels">Same percentiles</button></div></div>
          ${labs}</div>`;
      }
      // Puts the numbers of now into a card (also while the card is open and something else changed them);
      // a field that has the keyboard focus keeps what is being typed
      function regFillCard(card, L) {
        const d = layerDisp(L);
        const num = (v) => String(+regDispToReal(L, v).toPrecision(6));
        const sel = card.querySelector("[data-pop-lut]");
        if (sel && document.activeElement !== sel) sel.value = d.lutName;
        const inv = card.querySelector("[data-pop-inv]");
        if (inv) {
          inv.classList.toggle("dpc-on", !!d.lutInvert);
          inv.setAttribute("aria-pressed", String(!!d.lutInvert));
        }
        const lo = card.querySelector("[data-pop-min]");
        const hi = card.querySelector("[data-pop-max]");
        if (lo && document.activeElement !== lo) lo.value = num(d.lutMin);
        if (hi && document.activeElement !== hi) hi.value = num(d.lutMax);
        const um = card.querySelector("[data-pop-under-mode]");
        if (um && document.activeElement !== um) um.value = d.underMode || (d.under ? "transparent" : "clamp");
        const uc = card.querySelector("[data-pop-under-col]");
        if (uc && document.activeElement !== uc) uc.value = d.underColor || "#000000";
        const om = card.querySelector("[data-pop-over-mode]");
        if (om && document.activeElement !== om) om.value = d.overMode || (d.over ? "transparent" : "clamp");
        const oc = card.querySelector("[data-pop-over-col]");
        if (oc && document.activeElement !== oc) oc.value = d.overColor || "#ffffff";
        const nm = card.querySelector("[data-pop-nan-mode]");
        if (nm && document.activeElement !== nm) nm.value = d.nanMode || "transparent";
        const nc = card.querySelector("[data-pop-nan-col]");
        if (nc && document.activeElement !== nc) nc.value = d.nanColor || "#ff00ff";
        for (const line of card.querySelectorAll("[data-card-lab]")) {
          const lab = layers.find((x) => String(x.id) === line.dataset.cardLab);
          if (!lab) continue;
          const eye = line.querySelector("[data-card-labeye]");
          if (eye) {
            eye.innerHTML = lab.visible ? DPC_EYE : DPC_EYE_OFF;
            eye.setAttribute("aria-pressed", String(!!lab.visible));
          }
          const op = line.querySelector("[data-card-labopa]");
          if (op && document.activeElement !== op) op.value = String(Math.round(lab.opacity * 100));
        }
        regDrawCardHist(card, L);
      }
      // The histogram of the card: the 1,000 fine bins drawn as columns of the canvas's width (log heights),
      // with the minimum and maximum as two lines (display values 0 … 1000 across the width)
      function regDrawCardHist(card, L) {
        const c = card.querySelector("[data-pop-hist]");
        if (!c) return;
        const W = Math.max(60, Math.round(c.clientWidth || 260));
        const H = Math.max(24, Math.round(c.clientHeight || 54));
        if (c.width !== W) c.width = W;
        if (c.height !== H) c.height = H;
        const ctx = c.getContext("2d");
        ctx.clearRect(0, 0, W, H);
        const fine = dpcFineHist(L);
        // the bins of one pixel column are summed; the tallest column has the full height (log scale, so
        // that the few bright voxels stay visible next to the many dark ones)
        // MARVIN 1.3 carryover fix: include bins 0–1 for signed maps (matching dpcFineHist in 34_canvasplus.js)
        const bStart = L.dpcHist && L.dpcHist.signed ? 0 : 2;
        const cols = new Float64Array(W);
        for (let b = bStart; b < 1000; b++) cols[Math.min(W - 1, Math.floor((b / 1000) * W))] += fine[b];
        let top = 1;
        for (const v of cols) top = Math.max(top, Math.log1p(v));
        ctx.fillStyle = themeRGB("dpc-faint", 0.75);
        for (let x = 0; x < W; x++) {
          const h = (Math.log1p(cols[x]) / top) * (H - 3);
          if (h > 0) ctx.fillRect(x, H - h, 1, h);
        }
        const d = layerDisp(L);
        ctx.strokeStyle = themeRGB("dpc-accent");
        ctx.lineWidth = 2;
        for (const v of [d.lutMin, d.lutMax]) {
          const x = Math.max(1, Math.min(W - 1, (v / 1000) * W));
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, H);
          ctx.stroke();
        }
      }
      // Opens the floating card of volume L under its column head (anchor = the colour line). A pinned card
      // is already open: nothing to do.
      function regOpenCard(L, anchorEl) {
        regClosePop();
        if (regCardPinned(L)) return;
        const wrap = document.createElement("div");
        wrap.innerHTML = regCardHtml(L, false);
        const el = wrap.firstElementChild;
        el.id = "regPop";
        el.setAttribute("role", "dialog");
        document.body.appendChild(el);
        // under the head (its readout and label lines stay visible), as wide as the column (at least 284 px),
        // inside the window
        const col = anchorEl.closest(".dp-reg-col");
        const cr = (col || anchorEl).getBoundingClientRect();
        const headEl = col ? col.querySelector(".dp-reg-head") : null;
        const ar = (headEl || anchorEl).getBoundingClientRect();
        const w = Math.min(window.innerWidth - 24, Math.max(284, cr.width - 12));
        const left = Math.max(12, Math.min(cr.left + 6, window.innerWidth - w - 12));
        const top = Math.max(12, Math.min(ar.bottom + 6, window.innerHeight - 220));
        el.style.width = `${Math.round(w)}px`;
        el.style.left = `${Math.round(left)}px`;
        el.style.top = `${Math.round(top)}px`;
        el.style.maxHeight = `${Math.round(window.innerHeight - top - 12)}px`;
        regUI.pop = { L, el, card: true };
        regBindCard(el);
        regFillCard(el, L);
      }
      // Pins or unpins the card of L (its own pin). Unpinning while "Colour per column" is on turns that off
      // and keeps the other columns' cards pinned.
      function regToggleCardPin(L) {
        const all = typeof dpcLayout === "object" && dpcLayout.register.columnColour;
        if (all) {
          dpcLayout.register.columnColour = false;
          for (const X of regVolumes()) if (X !== L) regUI.cardPins.add(X.id);
          regUI.cardPins.delete(L.id);
          if (typeof dpcSave === "function") dpcSave();
        } else if (regUI.cardPins.has(L.id)) regUI.cardPins.delete(L.id);
        else regUI.cardPins.add(L.id);
        regStoreCardPins();
        regClosePop();
        regColumnColourChanged();
      }
      // v5.0d (step 11 extra): the pins of the column cards in the storage key, as slot numbers (#1 = 1),
      // sorted. Called after every change of a pin; dpcSave writes mni-displaypad-layout.
      function regStoreCardPins() {
        if (typeof dpcLayout !== "object") return;
        const slots = [];
        for (const id of regUI.cardPins) {
          const X = layers.find((q) => q.id === id);
          if (X) slots.push(layerSlot(X));
        }
        dpcLayout.register.cardSlots = slots.sort((a, b) => a - b);
        if (typeof dpcSave === "function") dpcSave();
      }
      // v5.0d (step 11 extra): a volume that appears in the columns in a stored slot gets its card pinned,
      // once per volume (regUI.cardSlotsSeen), so a pin taken off in this session stays off
      function regRestoreCardPins() {
        if (typeof dpcLayout !== "object" || !Array.isArray(dpcLayout.register.cardSlots)) return;
        for (const X of regVolumes()) {
          if (regUI.cardSlotsSeen.has(X.id)) continue;
          regUI.cardSlotsSeen.add(X.id);
          if (dpcLayout.register.cardSlots.includes(layerSlot(X))) regUI.cardPins.add(X.id);
        }
      }
      // Called by 34_canvasplus.js when "Colour per column", a preset or the layout changed: the heads are
      // rebuilt when the pinned cards differ (regCardSig is part of regSig)
      function regColumnColourChanged() {
        if (!regActive()) return;
        regBuild();
        requestAnimationFrame(regFitHeads);
      }
      // Called by 34_canvasplus.js (dpcColoursChanged) after "Use these colours for all volumes" or its undo:
      // every column is drawn again, then the colour lines and the cards
      function regColoursChanged() {
        if (!regActive()) return;
        for (const L of regColumnLayers()) {
          const sp = regUI.spaces.get(L.id);
          if (sp) regMarkSpace(sp, true);
        }
        if (regUI.merged_sp) regMarkSpace(regUI.merged_sp, true);
        regRefreshHeads();
        scheduleRender();
      }
      // The volume of a card element (its data-reg-card)
      function regCardLayer(card) {
        return card ? layers.find((x) => String(x.id) === card.dataset.regCard) || null : null;
      }
      // The listeners of one card element (each card acts on its own volume, so two open cards never mix)
      function regBindCard(el) {
        el.addEventListener("click", regCardClick);
        el.addEventListener("change", regCardChange);
        el.addEventListener("input", regCardInput);
        el.addEventListener("pointerdown", regCardPointerDown);
        // a press or a right-click in the card is not a press on the column head (its menu, the grip)
        el.addEventListener("contextmenu", (e) => e.stopPropagation());
      }
      function regCardClick(e) {
        const card = e.currentTarget;
        const L = regCardLayer(card);
        if (!L) return;
        const t = e.target;
        e.stopPropagation(); // the head's click handler (target, mode, colour line) is not meant
        const d = layerDisp(L);
        if (t.closest("[data-pop-close]")) return regClosePop();
        if (t.closest("[data-card-pin]")) return regToggleCardPin(L);
        if (t.closest("[data-pop-inv]")) return regSetDisp(L, { lutInvert: !d.lutInvert });
        if (t.closest("[data-pop-auto]")) {
          // Auto 2–98 %: the values at 2 % and 98 % of signal voxels (signed-aware)
          const fine = dpcFineHist(L);
          const signed = !!(L.dpcHist && L.dpcHist.signed);
          const lo = dpcValueAtPercentile(fine, 0.02, false, signed);
          const hi = dpcValueAtPercentile(fine, 0.98, true, signed);
          return regSetDisp(L, { lutMin: lo, lutMax: Math.max(lo + 1, hi) });
        }
        const all = t.closest("[data-card-all]");
        if (all) return dpcUseColoursForAll(all.dataset.cardAll, L);
        const more = t.closest("[data-card-more]");
        if (more) {
          const r = more.getBoundingClientRect();
          const lin = state.filterMode === "linear";
          return openCtxMenu(
            [
              { label: `Below the minimum: ${d.under ? "transparent" : "solid"}`, tip: "Click: switch between transparent and solid", run: () => regSetDisp(L, { under: !d.under }) },
              { label: `Above the maximum: ${d.over ? "transparent" : "solid"}`, tip: "Click: switch between transparent and solid", run: () => regSetDisp(L, { over: !d.over }) },
              { sep: true },
              { label: `Interpolation: ${lin ? "linear" : "nearest"} (all views)`, tip: "Click: switch between nearest and linear for every view", run: () => setFilterMode(lin ? "nearest" : "linear") },
            ],
            r.left,
            r.bottom + 4,
            `Colours of #${layerSlot(L)} ${L.name}`,
          );
        }
        const eye = t.closest("[data-card-labeye]");
        if (eye) {
          const lab = layers.find((x) => String(x.id) === eye.dataset.cardLabeye);
          if (lab) setLayerVisible(lab, !lab.visible);
          return regFillCard(card, L);
        }
        const lm = t.closest("[data-card-labmore]");
        if (lm) {
          const lab = layers.find((x) => String(x.id) === lm.dataset.cardLabmore);
          if (!lab) return;
          const r = lm.getBoundingClientRect();
          // "Sits on": the volume whose column draws this label file (setLabelHost, WP1b)
          const items = regVolumes().map((X) => ({ label: `Sits on #${layerSlot(X)} ${X.name}`, disabled: labelHost(lab) === X, run: () => setLabelHost(lab, X) }));
          return openCtxMenu(items, r.left, r.bottom + 4, `#${layerSlot(lab)} ${lab.name}`);
        }
      }
      function regCardChange(e) {
        const L = regCardLayer(e.currentTarget);
        const t = e.target;
        if (!L) return;
        e.stopPropagation();
        if (t.matches("[data-pop-lut]")) return regSetDisp(L, { lutName: t.value });
        if (t.matches("[data-pop-under-mode]")) return regSetDisp(L, { underMode: t.value, under: t.value === "transparent" });
        if (t.matches("[data-pop-over-mode]")) return regSetDisp(L, { overMode: t.value, over: t.value === "transparent" });
        if (t.matches("[data-pop-nan-mode]")) return regSetDisp(L, { nanMode: t.value });
        if (t.matches("[data-pop-under-col]")) return regSetDisp(L, { underMode: "color", under: false, underColor: t.value });
        if (t.matches("[data-pop-over-col]")) return regSetDisp(L, { overMode: "color", over: false, overColor: t.value });
        if (t.matches("[data-pop-nan-col]")) return regSetDisp(L, { nanMode: "color", nanColor: t.value });
        if (t.matches("[data-pop-min],[data-pop-max]")) {
          // typed in the file's units; validate min < max before updating
          const x = Number(t.value);
          if (!Number.isFinite(x) || t.value === "") return regFillCard(e.currentTarget, L);
          const v = regRealToDisp(L, x);
          const cur = layerDisp(L);
          if (t.matches("[data-pop-min]")) {
            if (v >= cur.lutMax) {
              showToast(`Mmin must be below Mmax (${+regDispToReal(L, cur.lutMax).toPrecision(6)})`);
              return regFillCard(e.currentTarget, L);
            }
            return regSetDisp(L, { lutMin: v });
          }
          if (v <= cur.lutMin) {
            showToast(`Mmax must be above Mmin (${+regDispToReal(L, cur.lutMin).toPrecision(6)})`);
            return regFillCard(e.currentTarget, L);
          }
          return regSetDisp(L, { lutMax: v });
        }
      }
      // live updates while dragging label opacity or picking out-of-range / NaN colours
      function regCardInput(e) {
        const t = e.target;
        const L = regCardLayer(e.currentTarget);
        if (L && t.matches("[data-pop-under-col]")) {
          e.stopPropagation();
          return regSetDisp(L, { underMode: "color", under: false, underColor: t.value });
        }
        if (L && t.matches("[data-pop-over-col]")) {
          e.stopPropagation();
          return regSetDisp(L, { overMode: "color", over: false, overColor: t.value });
        }
        if (L && t.matches("[data-pop-nan-col]")) {
          e.stopPropagation();
          return regSetDisp(L, { nanMode: "color", nanColor: t.value });
        }
        if (!t.matches("[data-card-labopa]")) return;
        e.stopPropagation();
        const lab = layers.find((x) => String(x.id) === t.dataset.cardLabopa);
        if (!lab) return;
        lab.opacity = Number(t.value) / 100;
        markViewsDirty();
        if (typeof renderLayersPanelSoon === "function") renderLayersPanelSoon(); // the Files list's slider follows
        const host = labelHost(lab);
        const sp = host ? regUI.spaces.get(host.id) : null;
        if (sp) regMarkSpace(sp, true);
        if (regUI.merged_sp) regMarkSpace(regUI.merged_sp, true);
        scheduleRender();
      }
      // Drag a limit on the histogram: the press picks the nearer of minimum and maximum, the drag moves it
      // (the minimum stays at least one display unit under the maximum)
      function regCardPointerDown(e) {
        e.stopPropagation();
        const c = e.target.closest ? e.target.closest("[data-pop-hist]") : null;
        const L = regCardLayer(e.currentTarget);
        if (!c || !L) return;
        e.preventDefault();
        const valueAt = (ev) => {
          const r = c.getBoundingClientRect();
          return Math.max(0, Math.min(1000, ((ev.clientX - r.left) / Math.max(1, r.width)) * 1000));
        };
        const d0 = layerDisp(L);
        const v0 = valueAt(e);
        const which = Math.abs(v0 - d0.lutMin) <= Math.abs(v0 - d0.lutMax) ? "lutMin" : "lutMax";
        const move = (ev) => {
          const d = layerDisp(L);
          const v = valueAt(ev);
          const patch = which === "lutMin" ? { lutMin: Math.min(v, d.lutMax - 1) } : { lutMax: Math.max(v, d.lutMin + 1) };
          regSetDisp(L, patch);
        };
        const up = () => {
          c.removeEventListener("pointermove", move);
          c.removeEventListener("pointerup", up);
          c.removeEventListener("pointercancel", up);
        };
        try {
          c.setPointerCapture(e.pointerId);
        } catch (err) {
          /* a synthetic event of the tests has no active pointer: the listeners below still work */
        }
        c.addEventListener("pointermove", move);
        c.addEventListener("pointerup", up);
        c.addEventListener("pointercancel", up);
        move(e);
      }
      // The floating card closes on Escape (a press outside it closes it too: the pointerdown listener of
      // bindRegister, which keeps it open for its colour line and for the menu of its "⋯")
      function regCardOutside(e) {
        const p = regUI.pop;
        if (!p || !p.card || !p.el.isConnected || e.key !== "Escape") return;
        regClosePop();
      }

      // ---------- sizes: row heights, fixed column heads, redraw on resize ----------
      function regWeights() {
        const n = regActiveRows().length;
        while (regUI.rowW.length < n) regUI.rowW.push(1);
        const w = regUI.rowW.slice(0, n);
        if (regUI.profileRow) w.push(regUI.profW);
        return w;
      }
      function regSetWeights(w) {
        const n = regActiveRows().length;
        regUI.rowW = w.slice(0, n);
        if (regUI.profileRow && w.length > n) regUI.profW = w[n];
      }
      function regApplyRowWeights() {
        const box = document.getElementById("regCols");
        if (box) box.style.setProperty("--reg-row-tpl", regWeights().map((x) => `minmax(0, ${x.toFixed(5)}fr)`).join(" "));
      }
      function regResetRows() {
        regUI.rowW = [1, 1, 1];
        regUI.profW = 0.6;
        regApplyRowWeights();
      }
      // one height for every column head = the tallest head's content (the rows line up across columns)
      function regFitHeads() {
        const box = document.getElementById("regCols");
        if (!box || !regActive()) return;
        const heads = [...box.querySelectorAll(".dp-reg-head")];
        if (!heads.length) return;
        box.style.setProperty("--reg-head-h", "max-content");
        let h = 0;
        for (const el of heads) h = Math.max(h, Math.ceil(el.getBoundingClientRect().height));
        box.style.setProperty("--reg-head-h", `${h}px`);
      }
      // a cell that changes size is redrawn at once (in the same frame), so no picture is ever stretched
      function regObserveCells(box) {
        if (!window.ResizeObserver) return;
        if (!regUI.ro)
          regUI.ro = new ResizeObserver((entries) => {
            if (!regActive()) return;
            // v5.0d (stage D, builder E, part C): a new or resized cell gets its --dpc-foot (how much of its
            // bottom the hint pill, the palette or the readout covers; dpcPlaceCornerTexts of 34_canvasplus.js),
            // so its plane name stays above them. A ResizeObserver reports every cell once when it starts to
            // observe it, so the cells of rebuilt columns (new elements, without the variable) are placed too.
            if (typeof dpcPlaceCornerTexts === "function") dpcPlaceCornerTexts();
            let width = false;
            for (const e of entries) if (e.target.id === "regCols") width = true;
            for (const v of regViews())
              if (v.canvas) {
                v.cssW = v.canvas.clientWidth;
                v.cssH = v.canvas.clientHeight;
                v.overlayDirty = true;
              }
            if (regUI.linkZoom) regAlignRows(null);
            renderFrame();
            regRenderProfiles();
            regRefreshHeads();
            if (width) requestAnimationFrame(regFitHeads); // narrower columns can wrap a head
          });
        regUI.ro.disconnect();
        regUI.ro.observe(box);
        for (const c of box.querySelectorAll(".dp-reg-cell")) regUI.ro.observe(c);
      }
      // the gap between two rows of a column: which one is under the pointer (-1: none)
      function regRowGapAt(col, y) {
        const cells = [...col.querySelectorAll(":scope > .dp-reg-cell")];
        for (let k = 0; k < cells.length - 1; k++) {
          const a = cells[k].getBoundingClientRect(),
            b = cells[k + 1].getBoundingClientRect();
          if (y >= a.bottom - 2 && y <= b.top + 2) return { i: k, cells };
        }
        return null;
      }
      function bindRegRowResize(box) {
        box.addEventListener("pointerdown", (e) => {
          const col = e.target.classList && e.target.classList.contains("dp-reg-col") ? e.target : null;
          if (!col || e.button !== 0) return;
          const g = regRowGapAt(col, e.clientY);
          if (!g) return;
          e.preventDefault();
          regUI.rowDrag = { id: e.pointerId, y0: e.clientY, i: g.i, hs: g.cells.map((c) => c.getBoundingClientRect().height), w: regWeights(), col };
          try {
            col.setPointerCapture(e.pointerId);
          } catch (err) {}
          col.classList.add("dp-reg-rowdrag");
        });
        box.addEventListener("pointermove", (e) => {
          const d = regUI.rowDrag;
          if (!d) {
            const col = e.target.classList && e.target.classList.contains("dp-reg-col") ? e.target : null;
            if (col) col.style.cursor = regRowGapAt(col, e.clientY) ? "row-resize" : "";
            return;
          }
          if (e.pointerId !== d.id) return;
          const sum = d.hs[d.i] + d.hs[d.i + 1];
          const h = Math.max(REG_ROW_MIN_PX, Math.min(sum - REG_ROW_MIN_PX, d.hs[d.i] + e.clientY - d.y0));
          const wsum = d.w[d.i] + d.w[d.i + 1];
          const w = d.w.slice();
          w[d.i] = (wsum * h) / sum;
          w[d.i + 1] = wsum - w[d.i];
          regSetWeights(w);
          regApplyRowWeights();
        });
        const end = (e) => {
          const d = regUI.rowDrag;
          if (!d || e.pointerId !== d.id) return;
          regUI.rowDrag = null;
          d.col.classList.remove("dp-reg-rowdrag");
        };
        for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) box.addEventListener(type, end);
        box.addEventListener("dblclick", (e) => {
          const col = e.target.classList && e.target.classList.contains("dp-reg-col") ? e.target : null;
          if (col && regRowGapAt(col, e.clientY)) regResetRows();
        });
      }

      // ---------- profile row ----------
      function regRenderProfiles() {
        if (!regActive() || !regUI.profileRow) return;
        const box = document.getElementById("regCols");
        if (!box) return;
        for (const sp of regSpaces()) {
          const c = box.querySelector(`[data-reg-prof="${sp.id}"]`);
          if (!c) continue;
          if (sp.kind === "merged") {
            drawProfileCanvas(c, null, {}, "Profiles: in the volume columns");
            continue;
          }
          if (sp.kind === "label") {
            drawProfileCanvas(c, null, {}, "Labels (discrete IDs)");
            continue;
          }
          // the line along the voxel axis of this volume closest to the chosen world axis (L-R, P-A, I-S)
          const want = PROFILE_AXES[state.profileAxis] ?? 0,
            P = sp.P;
          let axis = 0;
          for (let a = 1; a < 3; a++) if (Math.abs(P[want][a]) / Math.hypot(P[0][a], P[1][a], P[2][a]) > Math.abs(P[want][axis]) / Math.hypot(P[0][axis], P[1][axis], P[2][axis])) axis = a;
          drawProfileCanvas(c, profileDataIn(sp, sp.layer, axis), { compact: true, window: true }, "");
        }
      }

      // ---------- input on a column's view ----------
      function bindRegCanvas(v, canvas) {
        canvas.style.touchAction = "none";
        const pointers = new Map();
        let drag = null,
          gesture = null;
        const wheelState = { t: 0, prev: 0, peak: 0, falls: 0, tail: false };
        const local = (e) => {
          const r = canvas.getBoundingClientRect();
          return [e.clientX - r.left, e.clientY - r.top];
        };
        const toVoxel = (e, clamp = false) => {
          const m = v.metrics || computeViewMetrics(v);
          const [x, y] = local(e);
          let u = (x - m.offsetX) / m.scaleX,
            r = (y - m.offsetY) / m.scaleY;
          const [W, H] = spaceSliceSize(v.space, v.axis);
          if (clamp) {
            u = Math.max(0, Math.min(W - 1e-3, u));
            r = Math.max(0, Math.min(H - 1e-3, r));
          }
          if (u < 0 || r < 0 || u >= W || r >= H) return null;
          return { ijk: spaceUVToVoxel(v.space, v.axis, Math.floor(u), Math.floor(r), v.space.cursor[v.axis]), fu: u, fr: r, x, y };
        };
        canvas._regToVoxel = toVoxel;
        canvas.addEventListener("pointerdown", (e) => {
          const [x, y] = local(e);
          pointers.set(e.pointerId, { x, y });
          regUI.activeView = v;
          if (e.pointerType === "touch" && pointers.size >= 2) {
            if (drag && drag.mode === "lm" && typeof lmDragCancel === "function") lmDragCancel();
            drag = null;
            const [a, b] = [...pointers.values()];
            gesture = { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
            e.preventDefault();
            return;
          }
          if (pointers.size > 1) return;
          e.preventDefault();
          try {
            canvas.setPointerCapture(e.pointerId);
          } catch (err) {}
          const panTool = state.interactionMode === "nav" && ui50.navTool === "pan";
          if ((isPanModifier(e) && (e.button === 0 || e.button === 2)) || (panTool && e.button === 0)) {
            drag = { id: e.pointerId, mode: "pan", x, y };
            return;
          }
          if (e.button === 2) return;
          const lmOn = typeof lmToolOn === "function" && lmToolOn();
          if (!lmOn && e.button === 0 && !e.altKey && !(v.space.kind === "merged" && alignDragEnabled()) && typeof cropPointerDown === "function" && cropPointerDown(v, x, y)) {
            drag = { id: e.pointerId, mode: "crop" };
            return;
          }
          const pt = toVoxel(e);
          if (typeof lmToolOn === "function" && lmToolOn() && v.space.kind === "volume" && e.button === 0 && !e.altKey) {
            if (pt && lmPointerDown(v, pt, e)) drag = { id: e.pointerId, mode: "lm" };
            return;
          }
          if (v.space.kind === "merged" && alignDragEnabled() && alignUI.layer === regMoving() && e.button === 0 && !e.altKey && state.interactionMode !== "nav") {
            drag = { id: e.pointerId, mode: "move" };
            alignDragStart(v.axis, e, x, y, v);
            return;
          }
          if (v.space.kind !== "merged" && alignDragEnabled() && e.button === 0 && !e.altKey && state.interactionMode !== "nav") regMoveElsewhereHint();
          if (!pt) return;
          // MARVIN 1.3: clear stale pre-drag hover immediately when a crosshair drag starts
          // so the dragged column updates live alongside all linked columns instead of freezing on pre-drag hover.
          regUI.hover = null;
          drag = { id: e.pointerId, mode: "nav" };
          regSetCursor(v.space, pt.ijk, { fromView: v });
        });
        canvas.addEventListener("pointermove", (e) => {
          const [x, y] = local(e);
          const p = pointers.get(e.pointerId);
          if (p) {
            p.x = x;
            p.y = y;
          }
          if (gesture && pointers.size >= 2) {
            const [a, b] = [...pointers.values()];
            const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
              cx = (a.x + b.x) / 2,
              cy = (a.y + b.y) / 2;
            panViewBy(v, cx - gesture.cx, cy - gesture.cy);
            zoomView(v, dist / gesture.dist, cx, cy);
            gesture = { dist, cx, cy };
            return;
          }
          if (!drag) {
            const pt = toVoxel(e);
            regUI.hover = pt && (v.space.kind === "volume" || v.space.kind === "label") ? { sp: v.space, ijk: pt.ijk } : null;
            regRefreshReadouts();
            return;
          }
          if (e.pointerId !== drag.id) return;
          if (drag.mode === "pan") {
            panViewBy(v, x - drag.x, y - drag.y);
            drag.x = x;
            drag.y = y;
          } else if (drag.mode === "nav") {
            regUI.hover = null;
            const pt = toVoxel(e, true);
            if (pt) regSetCursor(v.space, pt.ijk, { fromView: v });
          } else if (drag.mode === "move") alignDragMove(v.axis, e, x, y);
          else if (drag.mode === "lm") {
            const pt = toVoxel(e, true);
            if (pt) lmPointerMove(v, pt, e);
          } else if (drag.mode === "crop") cropPointerMove(v, x, y);
        });
        const end = (e, cancelled) => {
          pointers.delete(e.pointerId);
          if (gesture && pointers.size < 2) gesture = null;
          if (!drag || e.pointerId !== drag.id) return;
          try {
            canvas.releasePointerCapture(e.pointerId);
          } catch (err) {}
          const d = drag;
          drag = null;
          if (d.mode === "move") alignDragEnd(cancelled);
          if (d.mode === "lm") lmPointerUp(v, cancelled);
          if (d.mode === "crop") cropPointerUp(cancelled);
        };
        canvas.addEventListener("pointerup", (e) => end(e, false));
        canvas.addEventListener("pointercancel", (e) => end(e, true));
        canvas.addEventListener("pointerleave", () => {
          if (regUI.hover && regUI.hover.sp === v.space) {
            regUI.hover = null;
            regRefreshReadouts();
          }
        });
        canvas.addEventListener("contextmenu", (e) => e.preventDefault());
        canvas.addEventListener(
          "wheel",
          (e) => {
            e.preventDefault();
            regUI.activeView = v;
            if (typeof settingsWheelIsSlice === "function" && settingsWheelIsSlice() && !e.ctrlKey && !e.metaKey) {
              regStepSlice(e.deltaY > 0 ? -1 : 1);
              return;
            }
            const f = wheelZoomFactor(e, wheelState);
            if (f === 1) return;
            const [x, y] = local(e);
            zoomView(v, f, x, y);
          },
          { passive: false },
        );
        canvas.addEventListener("dblclick", () => {
          for (const o of v.space.views) {
            o.zoom = 1;
            o.panX = o.panY = 0;
            o.overlayDirty = true;
          }
          if (regUI.linkZoom) regAlignRows(regLinkCrossOn() ? v : null, "zoom");
          scheduleRender();
        });
      }

      // ---------- clicks on the bar and the column heads ----------
      function bindRegister() {
        if (typeof bindLandmarkPanel === "function") {
          bindLandmarkPanel();
          renderLandmarkPanel();
        }
        const g = document.getElementById("regGrid");
        if (!g || g.dataset.bound) return;
        g.dataset.bound = "1";
        const sw = document.getElementById("regLayoutGroup");
        if (sw)
          sw.addEventListener("click", (e) => {
            const lay = e.target.closest("[data-reg-layout]");
            if (lay) setRegisterLayout(lay.dataset.regLayout);
          });
        regPaintLayoutSwitch();
        const box = document.getElementById("regCols");
        if (box) bindRegRowResize(box);
        if (box) {
          // v5.0d: a column is dragged by the grip of its head (the pointer is captured by the grip,
          // so its move and up events arrive here also when the pointer has left the column)
          box.addEventListener("pointerdown", (e) => {
            const grip = e.target.closest ? e.target.closest("[data-reg-grip]") : null;
            if (grip && e.button === 0) regColDragStart(e, grip);
          });
          box.addEventListener("pointermove", regColDragMove);
          box.addEventListener("pointerup", (e) => regColDrag && e.pointerId === regColDrag.id && regColDragEnd(true));
          box.addEventListener("pointercancel", (e) => regColDrag && e.pointerId === regColDrag.id && regColDragEnd(false));
          // the menu of a volume column head: right-click, or a long press with a finger or pen
          box.addEventListener("contextmenu", (e) => {
            const L = regHeadLayer(e.target);
            if (!L || e.target.closest("input, select")) return;
            e.preventDefault();
            regOpenHeadMenu(L, e.clientX, e.clientY);
          });
          bindLongPress(
            box,
            (x, y, t) => {
              const L = regHeadLayer(t);
              if (!L) return;
              // the finger is still down on a button of the head (the name, the colour bar): the
              // click that follows when it is lifted must not also act
              regUI.eatClick = true;
              regOpenHeadMenu(L, x, y);
            },
            (e) => !e.target.closest("input, select, [data-reg-grip]") && !!regHeadLayer(e.target),
          );
        }
        // a new press anywhere in Register ends the wait for that click (capture: before any other handler)
        g.addEventListener("pointerdown", () => (regUI.eatClick = false), true);
        g.addEventListener("click", (e) => {
          const t = e.target;
          if (regUI.eatClick) {
            // the click that ends a long press on a column head: the menu is open, nothing else happens
            regUI.eatClick = false;
            e.preventDefault();
            return;
          }
          // MARVIN 1.4 / 1.5: Merged Mix… popover, Show-all toggle, Moved/Native column toggle, and manual Flicker Next step
          const mixBtn = t.closest("[data-reg-mixpop]");
          if (mixBtn) {
            regOpenMixPop(mixBtn);
            return;
          }
          const showAllBtn = t.closest("[data-reg-showall]");
          if (showAllBtn) {
            regMixShowAll();
            return;
          }
          const colViewBtn = t.closest("[data-reg-colview]");
          if (colViewBtn) {
            const L = layers.find((x) => String(x.id) === colViewBtn.dataset.regColview);
            if (L) regToggleColView(L);
            return;
          }
          const fNext = t.closest("[data-reg-flicker-next]");
          if (fNext) {
            regFlickerStep(1);
            return;
          }
          // MARVIN 1.3 + 1.4: independent label column underlay & host-overlay toggles
          const ulBtn = t.closest("[data-reg-underlay]");
          if (ulBtn) {
            const lab = layers.find((x) => String(x.id) === ulBtn.dataset.regUnderlay);
            if (lab) regSetLabelUnderlay(lab, !regLabelUnderlayOn(lab));
            return;
          }
          const ohBtn = t.closest("[data-reg-overhost]");
          if (ohBtn) {
            const lab = layers.find((x) => String(x.id) === ohBtn.dataset.regOverhost);
            if (lab) regSetLabelOverlayHost(lab, !regLabelOverlayHostOn(lab));
            return;
          }
          // v5.0d (WP1b): the give button of a label line in a column head (shown while the label file's
          // transform differs from its host's): the same as the button in the Files list
          const gv = t.closest("[data-reg-give]");
          if (gv) {
            const lab = layers.find((x) => String(x.id) === gv.dataset.regGive);
            if (lab) labelGive(labelHost(lab), [lab]);
            return;
          }
          // MARVIN 1.7 (item 5): Eye button next to filename hides/shows the file (same path as top-bar chip / Files eye)
          const eyeBtn = t.closest("[data-reg-eye]");
          if (eyeBtn) {
            const L = layers.find((x) => String(x.id) === eyeBtn.dataset.regEye);
            if (L) setLayerVisible(L, !L.visible);
            return;
          }
          // v5.0d (stage D, WP6, step 7, plan 5.6.4): T and M of a column head. T on the target does
          // nothing; M on the target is refused by regSetMoving (with a toast)
          const tb = t.closest("[data-reg-t]");
          if (tb) {
            const L = layers.find((x) => String(x.id) === tb.dataset.regT);
            if (L && L !== regTarget()) regSetTarget(L);
            return;
          }
          const mb = t.closest("[data-reg-m]");
          if (mb) {
            const L = layers.find((x) => String(x.id) === mb.dataset.regM);
            if (L && L !== regMoving()) regSetMoving(L);
            else if (L) showToast(`#${layerSlot(L)} ${L.name} is already the moving volume.`);
            return;
          }
          const tg = t.closest("[data-reg-target]");
          if (tg) {
            const L = layers.find((x) => String(x.id) === tg.dataset.regTarget);
            if (L && L !== regTarget()) regSetTarget(L);
            return;
          }
          const mo = t.closest("[data-reg-mode]");
          if (mo) return regSetMergedMode(mo.dataset.regMode);
          const cb = t.closest("[data-reg-cbar]");
          if (cb) {
            const L = layers.find((x) => String(x.id) === cb.dataset.regCbar);
            if (L) {
              if (regUI.pop && regUI.pop.L === L) regClosePop();
              else regOpenPop(L, cb);
            }
          }
        });
        // v5.0d (stage D, WP6, step 7): the handler is also on #dpcRegPop, the rail's pop-over that holds
        // #regBar in style D (a change there does not reach #regGrid)
        const regBarChange = (e) => {
          const t = e.target;
          if (t.matches("[data-reg-modesel]")) return regSetMergedMode(t.value); // style D's Merged select
          if (t.matches("[data-reg-rows]")) {
            regUI.rowOrder = REG_ROW_ORDERS[t.value] ? t.value : "asc";
            regBuild(true);
          } else if (t.matches("[data-reg-plane]")) {
            const axis = Number(t.dataset.regPlane);
            if (!Array.isArray(regUI.enabledRows)) regUI.enabledRows = [true, true, true];
            const next = regUI.enabledRows.slice();
            next[axis] = !!t.checked;
            if (!next.some(Boolean)) {
              t.checked = true;
              showToast("Keep at least one anatomical plane visible");
              return;
            }
            regUI.enabledRows = next;
            regBuild(true);
          } else if (t.matches("[data-reg-prof]")) {
            regUI.profileRow = t.checked;
            regBuild(true);
          } else if (t.matches("[data-reg-linkcross]")) {
            regUI.linkCross = t.checked;
            regBuild();
          } else if (t.matches("[data-reg-linkzoom]")) {
            regUI.linkZoom = t.checked;
            if (t.checked) regAlignRows(regUI.activeView, "zoom");
          } else if (t.matches("[data-reg-underlay-src]")) {
            const lab = layers.find((x) => String(x.id) === t.dataset.regUnderlaySrc);
            const vol = Number(t.value) > 0 ? layers.find((x) => String(x.id) === t.value) : null;
            if (lab) regSetLabelUnderlayLayer(lab, vol);
          } else if (t.matches("[data-reg-moving]")) {
            const L = layers.find((x) => String(x.id) === t.value);
            regSetMoving(L);
          }
        };
        g.addEventListener("change", regBarChange);
        const railPop = document.getElementById("dpcRegPop");
        if (railPop) railPop.addEventListener("change", regBarChange);
        g.addEventListener("input", (e) => {
          if (e.target.matches("[data-reg-blend]")) {
            regUI.blend = Number(e.target.value);
            if (!regUI.mixCustomized) regEnsureMix();
            regRefreshMergedHead();
            regMarkSpace(regMergedSpace(), true);
          } else if (e.target.matches("[data-reg-labopa]")) {
            const lab = layers.find((x) => String(x.id) === e.target.dataset.regLabopa);
            if (!lab) return;
            lab.opacity = Number(e.target.value) / 100;
            const lsp = regUI.spaces.get(lab.id);
            if (lsp) regMarkSpace(lsp, true);
            const host = labelHost(lab);
            const hsp = host ? regUI.spaces.get(host.id) : null;
            if (hsp) regMarkSpace(hsp, true);
            if (regUI.merged_sp) regMarkSpace(regUI.merged_sp, true);
            markViewsDirty();
            if (typeof renderLayersPanelSoon === "function") renderLayersPanelSoon();
          }
        });
        document.addEventListener("pointerdown", (e) => {
          if (regUI.pop && !e.target.closest("#regPop") && !e.target.closest("[data-reg-cbar]") && !e.target.closest("#ctxMenu")) regClosePop();
          if (regUI.mixPop && !e.target.closest("#regMixPop") && !e.target.closest("[data-reg-mixpop]")) regCloseMixPop();
        });
        // v5.0d (stage D, WP6, step 7): Escape closes the floating colour card (regCardOutside)
        document.addEventListener("keydown", regCardOutside);
        window.addEventListener("resize", () => {
          if (!regActive()) return;
          for (const v of regViews()) v.overlayDirty = true;
          scheduleRender();
          if (regUI.linkZoom) setTimeout(() => regAlignRows(null), 60);
        });
      }
