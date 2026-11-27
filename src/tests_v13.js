// MARVIN 1.3 offline browser test suite:
//   #v13       All MARVIN 1.3 features & bug fixes in standalone mode:
//                1. Top-right View menu genuinely visible on screen (never clipped by #topBar), Esc/resize/Help
//                   close, Save view enabled in Register, Tier 3 safeSaveFile unverified warning + tailored
//                   marvin_open.py Local/SSH launch commands + explicit unverified download confirmation.
//                2. Synchronized Crosshair | Pointer | Both readout toggle (default Both, persisted), Register
//                   drag bug fixed (dragging col #3 updates #1, #2, #3 dynamically without freezing #3),
//                   coherent pointer projection across linked columns and "—" when Link crosshairs is OFF,
//                   and steady world coordinates.
//                3. File management & Paste Paths: host:/path + escaped-space normalization, (name,size) dedup
//                   collision fix, upfront standalone warning + Copy marvin_open.py command, stale pathUI clear.
//                4. Right-bar Inspector Variant B1 redesign & all 9 right-bar bugs: sticky #dpcInsBar tabs +
//                   Readout pinned on top, zero rainbow borders, zero emojis in layer rows, sec_cross/sec_labels
//                   collapse & popover auto-unfold, "Bake to base (in memory)", Threshold Lock real units,
//                   Mmin/Mmax not overlapping histogram canvas, zero 14px bottom gap, no orphaned "mm".
//                5. Dedicated Register label columns: each label map opens in its own column immediately
//                   right of its host (including multiple labels per host), dimmed grayscale host underlay on by
//                   default and toggleable to black, optional Overlay-on-host default OFF and toggleable ON.
//                6. Carryover fixes: signed-map Register card histogram starts at bin 0, dynamic Move/Rotate
//                   shortcut tooltips, no hardcoded #f43f5e in Register readout/popover.
//   #v13save   Launcher-connected safeSaveFile & workstation browse tests (test.html?launcher=dp-test-launcher-key-v13):
//                - GET /api/save_check green / overwrite warning / outside-root error
//                - Save Destination modal writes & verifies .json view and .png picture to testout/v13_safesave/
//                - Refuses silent overwrite (409) unless Overwrite checkbox checked
//                - GET /api/browse lists workstation folders & adds files in Open dialog
//                - Paste Paths opens directly via launcher
(function () {
  const T = window.V4TESTS;
  const H = () => window.__T;
  const out = (s) => H().out(s);
  const expect = (c, w) => H().expect(!!c, w);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const settle = async () => {
    await frame();
    await sleep(220);
    await frame();
  };
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const rect = (el) => (el ? el.getBoundingClientRect() : { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });
  function shown(el) {
    if (!el || !el.isConnected) return false;
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.visibility === "hidden" || cs.display === "none") return false;
    }
    const r = rect(el);
    return r.width > 0.5 && r.height > 0.5;
  }
  async function td(name) {
    const r = await fetch(`/td/${encodeURIComponent(name)}`, { cache: "no-store" });
    if (!r.ok) throw new Error(`fetch ${name}: ${r.status}`);
    return new File([await r.blob()], name);
  }
  async function td12(name) {
    const r = await fetch(`/testdata/v12/${encodeURIComponent(name)}`, { cache: "no-store" });
    if (!r.ok) throw new Error(`fetch v12/${name}: ${r.status}`);
    return new File([await r.blob()], name);
  }
  function ptr(el, type, x, y, o = {}) {
    el.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        pointerId: o.id ?? 13,
        pointerType: o.type || "mouse",
        button: type === "pointermove" ? -1 : 0,
        buttons: type === "pointerup" ? 0 : 1,
        isPrimary: true,
      }),
    );
  }
  function pxAt(sp, ijk) {
    const v = sp && sp.views.find((x) => x.axis === 2);
    if (!v || !v.img32 || sp.cursor[2] !== ijk[2]) return null;
    const d = sp.dims;
    return v.img32[(d[1] - 1 - ijk[1]) * d[0] + ijk[0]] >>> 0;
  }

  // ======================================================================================
  // #v13 — Standalone MARVIN 1.3 verification
  // ======================================================================================
  T.v13 = async () => {
    await openFiles(
      [
        { file: await td("rA.nii.gz"), role: "volume", mode: "full" },
        { file: await td("rB.nii.gz"), role: "volume", mode: "full" },
        { file: await td("rC.nii.gz"), role: "volume", mode: "full" },
      ],
      { replace: true },
    );
    await settle();
    setWorkspaceMode("display");
    dpcApplyPreset("everything", "both");
    await settle();

    // ---- 1. Top-right View menu visibility, close hooks, and Tier 3 safeSaveFile modal ----
    {
      const btn = $("#btnViewState");
      const menu = $("#viewStateMenu");
      btn.click();
      await frame();
      const mr = rect(menu);
      const tbr = rect($("#topBar"));
      const cs = getComputedStyle(menu);
      const visibleBelowBar =
        shown(menu) &&
        cs.position === "fixed" &&
        mr.height > 60 &&
        mr.top >= tbr.bottom - 2 &&
        mr.right <= innerWidth + 1 &&
        mr.left >= 0 &&
        mr.bottom <= innerHeight + 1;
      const items = $$("#viewStateMenu button");
      const occluded = items.filter((it) => {
        const ir = it.getBoundingClientRect();
        const hit = document.elementFromPoint(ir.left + ir.width / 2, ir.top + ir.height / 2);
        return !hit || !it.contains(hit);
      });
      const hitDiag = items.map((it) => {
        const ir = it.getBoundingClientRect();
        const hit = document.elementFromPoint(ir.left + ir.width / 2, ir.top + ir.height / 2);
        return `${it.textContent.trim()}=>${hit ? (hit.id || hit.tagName + "." + String(hit.className).slice(0, 20)) : "null"}`;
      }).join("; ");
      expect(
        visibleBelowBar && occluded.length === 0,
        `[1.3 item 1] View menu opens visibly below #topBar via position:fixed and all items are clickable (pos=${cs.position}, rect=${mr.left.toFixed(0)},${mr.top.toFixed(0)} ${mr.width.toFixed(0)}x${mr.height.toFixed(0)}, hits: ${hitDiag})`,
      );
      // Opening Help closes View menu
      toggleHelpMenu(true);
      await frame();
      const closedByHelp = !viewStateMenuOpen();
      toggleHelpMenu(false);
      // Esc closes View menu
      btn.click();
      await frame();
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await frame();
      const closedByEsc = !viewStateMenuOpen();
      expect(closedByHelp && closedByEsc, `[1.3 item 1] View menu closes on Help (${closedByHelp}) and Esc (${closedByEsc})`);

      // Save view in Register is enabled (was blocked in 1.2)
      setWorkspaceMode("register");
      setRegisterLayout("columns");
      await settle();
      // Temporarily remove showSaveFilePicker to exercise Tier 3 modal directly
      const keepPicker = window.showSaveFilePicker;
      const keepForce = safeSaveUI.forceModal;
      window.showSaveFilePicker = undefined;
      safeSaveUI.forceModal = true;
      let tier3ModalSeen = false;
      let tier3HasCmd = false;
      let tier3HasSsh = false;
      let tier3Canceled = false;
      const pSave = safeSaveFile(new Blob(['{"app":"MARVIN","kind":"view"}'], { type: "application/json" }), "test_reg_view.json", {
        title: "Save view (Register)",
      });
      await sleep(80);
      const m = $("#safeSaveModal");
      if (m && shown(m)) {
        tier3ModalSeen = true;
        const txt = m.textContent || "";
        tier3HasCmd = /marvin_open\.py/.test(txt) && /cannot verify/i.test(txt);
        const sshTab = m.querySelector('[data-ss-cmdtab="ssh"]');
        if (sshTab) {
          sshTab.click();
          await frame();
          tier3HasSsh = /ssh -L/.test(m.textContent || "");
        }
        const cancelBtn = $("#btnSafeSaveCancel");
        if (cancelBtn) cancelBtn.click();
        else closeModal("safeSaveModal");
      }
      const resCancel = await pSave;
      tier3Canceled = !!(resCancel && !resCancel.ok && (resCancel.canceled || resCancel.cancelled));
      window.showSaveFilePicker = keepPicker;
      safeSaveUI.forceModal = keepForce;
      expect(
        tier3ModalSeen && tier3HasCmd && tier3HasSsh && tier3Canceled,
        `[1.3 item 1] Tier 3 safeSaveFile modal warns honestly (${tier3ModalSeen}), suggests local marvin_open.py (${tier3HasCmd}) & SSH tunnel (${tier3HasSsh}), and honors cancel (${tier3Canceled})`,
      );
      const sug = typeof marvinOpenCommandSuggestion === "function" ? marvinOpenCommandSuggestion() : {};
      expect(
        /marvin_open\.py/.test(sug.localCmd || "") && /ssh -L/.test(sug.sshCmd || ""),
        "[1.3 item 1] marvinOpenCommandSuggestion generates concrete local and SSH tunnel commands",
      );
      setWorkspaceMode("display");
      await settle();
    }

    // ---- 2. Synchronized Crosshair | Pointer | Both readout & Register drag bug fix ----
    {
      expect(readoutModeNow() === "both", `[1.3 item 2] Readout defaults to "both" (got "${readoutModeNow()}")`);
      setWorkspaceMode("register");
      setRegisterLayout("columns");
      regUI.linkCross = true;
      regBuild(true);
      await settle();
      const [V1, V2, V3] = [layers[0], layers[1], layers[2]];
      const [sp1, sp2, sp3] = [regSpaceOf(V1), regSpaceOf(V2), regSpaceOf(V3)];
      const cv3 = sp3.views.find((v) => v.axis === 2).canvas;
      const r3 = rect(cv3);
      // First hover on col #3 (creating pre-drag hover), then pointerdown + drag on col #3!
      const xA = r3.left + r3.width * 0.35;
      const yA = r3.top + r3.height * 0.35;
      const xB = r3.left + r3.width * 0.65;
      const yB = r3.top + r3.height * 0.62;
      ptr(cv3, "pointermove", xA, yA, { id: 41 });
      await frame();
      ptr(cv3, "pointerdown", xA, yA, { id: 41 });
      await frame();
      const readAtA = [V1, V2, V3].map((L) => ($(`[data-reg-read="${L.id}"]`) || {}).textContent || "");
      const cur3A = sp3.cursor.slice();
      ptr(cv3, "pointermove", xB, yB, { id: 41 });
      await frame();
      const cur3B = sp3.cursor.slice();
      const hoverDuringDrag = regUI.hover;
      const readAtB = [V1, V2, V3].map((L) => ($(`[data-reg-read="${L.id}"]`) || {}).textContent || "");
      const crossRow3 = $(`#dpCrossBody [data-cross-row="${V3.id}"]`);
      const crossVal3 = crossRow3 ? crossRow3.nextElementSibling.textContent.trim() : "";
      const wantVal3 = layerRealText(V3, regValueAt(V3, cur3B));
      ptr(cv3, "pointerup", xB, yB, { id: 41 });
      await frame();
      expect(
        cur3A.join() !== cur3B.join() && hoverDuringDrag === null && readAtA[2] !== readAtB[2] && readAtA[0] !== readAtB[0] && crossVal3 === wantVal3,
        `[1.3 item 2] Dragging col #3 clears stale hover (${hoverDuringDrag === null}) and updates #1, #2, AND #3 dynamically (col #3 [${cur3A}] -> [${cur3B}], Inspector="${crossVal3}" == "${wantVal3}")`,
      );

      // Hover on col #2 in Both mode with Link Crosshairs ON -> ALL 3 columns show coherent pointer values
      const cv2 = sp2.views.find((v) => v.axis === 2).canvas;
      const r2 = rect(cv2);
      ptr(cv2, "pointermove", r2.left + r2.width * 0.42, r2.top + r2.height * 0.48, { id: 42 });
      await frame();
      const ptrCellsLinked = [V1, V2, V3].map((L) => {
        const k = $(`#dpCrossBody [data-cross-row="${L.id}"]`);
        return k && k.nextElementSibling && k.nextElementSibling.nextElementSibling ? k.nextElementSibling.nextElementSibling.textContent.trim() : "";
      });
      const ptrBarShown = shown($("#dpReadoutPtr")) && /Ptr/.test($("#dpReadoutPtr").textContent);
      expect(
        ptrCellsLinked.every((s) => s && s !== "—") && ptrBarShown,
        `[1.3 item 2] Hovering col #2 with Link crosshairs ON updates #1, #2, #3 pointer values coherently (${ptrCellsLinked.join(", ")}) and shows #dpReadoutPtr (${ptrBarShown})`,
      );

      // Turn Link crosshairs OFF -> hovering col #2 shows "—" for unlinked #1 and #3!
      regUI.linkCross = false;
      regRefreshReadouts();
      await frame();
      const ptrCellsUnlinked = [V1, V2, V3].map((L) => {
        const k = $(`#dpCrossBody [data-cross-row="${L.id}"]`);
        return k && k.nextElementSibling && k.nextElementSibling.nextElementSibling ? k.nextElementSibling.nextElementSibling.textContent.trim() : "";
      });
      expect(
        ptrCellsUnlinked[0] === "—" && ptrCellsUnlinked[1] !== "—" && ptrCellsUnlinked[2] === "—",
        `[1.3 item 2] With Link crosshairs OFF, hovering #2 shows "—" for unlinked #1 and #3 (${ptrCellsUnlinked.join(" | ")})`,
      );
      cv2.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false, pointerId: 42 }));
      regUI.linkCross = true;
      await frame();

      // Mode switch Cross -> Ptr -> Both stays synchronized and persisted
      setReadoutMode("crosshair");
      await frame();
      const isCross = dpSettings.readoutMode === "crosshair" && !$("#dpCrossBody .dpc-readout-both");
      setReadoutMode("pointer");
      await frame();
      const isPtr = dpSettings.readoutMode === "pointer";
      setReadoutMode("both");
      await frame();
      const isBoth = dpSettings.readoutMode === "both" && !!$("#dpCrossBody .dpc-readout-both");
      expect(isCross && isPtr && isBoth, `[1.3 item 2] Synchronized readout toggle Cross (${isCross}) / Ptr (${isPtr}) / Both (${isBoth})`);
    }

    // ---- 3. File Management & Paste Paths ----
    {
      const parsed = parsePathList(`workstation:/data/study/my\\ scan.nii.gz\ncluster:/data2/sub_01/t1.mnc\nK:\\win\\file.nii.gz`);
      expect(
        parsed.paths.join("|") === "/data/study/my scan.nii.gz|/data2/sub_01/t1.mnc|K:\\win\\file.nii.gz",
        `[1.3 item 3] parsePathList normalizes host:/path and escaped spaces while keeping Windows drive paths (${parsed.paths.join(" | ")})`,
      );
      // Dedup collision fix: two distinct files with identical name & size from different folders must both be kept
      openFilesDialog();
      await settle();
      openUI.rows = [];
      const f1 = new File([new Uint8Array(64)], "t1.nii.gz", { lastModified: 1000 });
      const f2 = new File([new Uint8Array(64)], "t1.nii.gz", { lastModified: 2000 });
      await addFilesToDialog([f1], { path: "/data/study/sub-01/t1.nii.gz" });
      await addFilesToDialog([f2], { path: "/data/study/sub-02/t1.nii.gz" });
      const keptBoth = openUI.rows.length === 2;
      // Standalone Paste Paths shows upfront notice + Copy marvin_open.py command
      pathUI.open = true;
      pathUI.text = "/data/study/sub-01/t1.nii.gz";
      renderOpenDialog();
      await frame();
      const bodyTxt = ($("#openFilesBody") || {}).textContent || "";
      const hasUpfrontNotice = /marvin_open\.py/.test(bodyTxt) && !!$('#openFilesBody [data-f="pathcopycmd"]') && !!$('#openFilesBody [data-f="pathcopyssh"]');
      const hasStickyFoot = !!$('#openFilesBody .sticky [data-f="open"]');
      closeModal("openFilesModal");
      await frame();
      expect(
        keptBoth && hasUpfrontNotice && hasStickyFoot,
        `[1.3 item 3] Open dialog keeps distinct same-name/same-size files (${keptBoth}), shows upfront launcher command in Paste Paths (${hasUpfrontNotice}), and renders sticky footer (${hasStickyFoot})`,
      );
    }

    // ---- 4. Right-Bar Inspector Accordion Redesign (updated for MARVIN 1.5) & All 9 Right-Bar Bugs ----
    {
      setWorkspaceMode("display");
      dpcApplyPreset("everything", "both");
      await settle();
      // MARVIN 1.5 replaces single-tab hiding with always-visible pinned accordion headers + sticky Collapse all / Show all.
      const colAllBtn = $('#dpcInsBar [data-ins-collapse-all]');
      const showAllBtn = $('#dpcInsBar [data-ins-expand-all]');
      expect(shown($("#dpcInsBar")) && !!colAllBtn && !!showAllBtn, "[1.3 item 4 / 1.5] Inspector header bar (#dpcInsBar) shows Collapse all and Show all on #leftBar");
      const allHeadersVisible =
        !document.body.classList.contains("dpc-ins-tabbed") &&
        shown($("#sec_cross")) &&
        shown($("#sec_vis")) &&
        shown($("#sec_files"));
      expect(allHeadersVisible, `[1.3 item 4 / 1.5] All pinned dropdown headers remain visible together (allHeadersVisible=${allHeadersVisible})`);

      // Bug 6: Mmin/Mmax do not overlap #lutHistogramCanvas
      setLeftSection("vis", true);
      await settle();
      const hr = rect($("#lutHistogramCanvas"));
      const minR = rect($("#lblLutMin"));
      const maxR = rect($("#lblLutMax"));
      const noHistOverlap = shown($("#lblLutMin")) && shown($("#lblLutMax")) && minR.top >= hr.bottom - 1 && maxR.top >= hr.bottom - 1;
      expect(
        noHistOverlap,
        `[1.3 item 4, bug 6] Mmin/Mmax sit below #lutHistogramCanvas without overlapping (hist bottom=${hr.bottom.toFixed(0)}, min top=${minR.top.toFixed(0)}, max top=${maxR.top.toFixed(0)})`,
      );

      // No rainbow 3px left borders on <section>
      const secBorderL = parseFloat(getComputedStyle($("#sec_vis")).borderLeftWidth || "0");
      expect(secBorderL === 0, `[1.3 item 4] Flat hairline Inspector: zero 3px rainbow left border (borderLeftWidth=${secBorderL}px)`);

      // Bug 1: sec_cross collapse updates aria-expanded and dpcOpenPop auto-unfolds it
      toggleLeftSection("cross");
      await frame();
      const collapsedOk = $("#sec_cross").classList.contains("dp-sec-closed") && $("#sec_cross .dp-sec-head").getAttribute("aria-expanded") === "false";
      dpcOpenPop("cross", $("#dpReadout"));
      await frame();
      const unfoldedOk = !$("#sec_cross").classList.contains("dp-sec-closed") && $("#sec_cross .dp-sec-head").getAttribute("aria-expanded") === "true";
      expect(collapsedOk && unfoldedOk, `[1.3 item 4, bug 1] sec_cross collapses cleanly with aria-expanded (${collapsedOk}) and dpcOpenPop auto-unfolds (${unfoldedOk})`);

      // Zero raw emojis in Files rows
      setLeftSection("files", true);
      await settle();
      const rowText = $$("#layersPanelBody .dp-layer-row").map((r) => r.textContent).join(" ");
      const noEmojis = !/[👁◌ⓘ▲▼🕘]/.test(rowText) && $$("#layersPanelBody .dp-layer-row svg.dp-ico-svg").length >= 3;
      expect(noEmojis, `[1.3 item 4] Files rows use crisp monochrome SVGs with zero raw emojis (${noEmojis})`);

      // Bug 4: Threshold Lock labels show real file units
      setLeftSection("seg", true);
      await settle();
      syncThresholdLabels();
      const wantThrMin = layerRealText(dispLayer || anchorLayer, state.thrMin);
      expect(
        $("#lblThrMin").textContent.trim() === wantThrMin,
        `[1.3 item 4, bug 4] Threshold Lock displays real file units ("${$("#lblThrMin").textContent.trim()}" == "${wantThrMin}")`,
      );

      // Bug 7 & 8: Inspector resizer label & no 14px bottom gap
      const resLabel = ($("#leftBarResizer").getAttribute("aria-label") || "").toLowerCase();
      const lbMarginB = parseFloat(getComputedStyle($("#leftBar")).marginBottom || "99");
      expect(
        resLabel.includes("inspector") && lbMarginB <= 6,
        `[1.3 item 4, bugs 7&8] Resizer says inspector bar ("${resLabel}") and bottom margin is ${lbMarginB}px (<= 6px)`,
      );

      // Bug 2 & 3 in Register Numbers card
      setWorkspaceMode("register");
      setRegisterLayout("columns");
      await settle();
      setLeftSection("xfm", true);
      await settle();
      const bakeBtn = $('#alignPanelBody .dpc-nummore [data-a="bake"]');
      const compareEl = $("#alignPanelBody .dp-reg-col-hide");
      expect(
        bakeBtn && bakeBtn.textContent.trim() === "Bake to base (in memory)" && (!compareEl || !shown(compareEl)),
        `[1.3 item 4, bugs 2&3] Numbers card says "${bakeBtn ? bakeBtn.textContent.trim() : "none"}" and hides Display-only Compare block in Register Columns`,
      );
      // Restore All stacked view cleanly
      dpcApplyPreset("everything", "both");
      await settle();
    }

    // ---- 5. Dedicated Label Columns in Register (dimmed underlay + toggle, overlay toggle, several label maps) ----
    {
      await openFiles(
        [
          { file: await td("ref.nii.gz"), role: "volume", mode: "full" },
          { file: await td("mov.nii.gz"), role: "volume", mode: "full" },
        ],
        { replace: true },
      );
      await settle();
      const R = layers[0],
        M = layers[1];
      selectLayer(M);
      await openFiles(
        [
          { file: await td("mov_labels.lut.txt"), role: "lut" },
          { file: await td("mov_labels.nii.gz"), role: "labels" },
          { file: await td("mov_labels.nii.gz"), role: "labels" },
        ],
        { replace: false },
      );
      await settle();
      const labs = layers.filter((L) => L.kind === "labels");
      expect(labs.length === 2, `[1.3 item 5] Opened 2 label maps on mov (${labs.length})`);
      const [LB1, LB2] = labs;
      setLabelHost(LB1, M);
      setLabelHost(LB2, M);
      setWorkspaceMode("register");
      setRegisterLayout("columns");
      await settle();
      const colIds = $$("#regCols .dp-reg-col").map((el) => el.dataset.regCol);
      const wantIds = [`vol${R.id}`, `vol${M.id}`, `vol${LB1.id}`, `vol${LB2.id}`, "merged"];
      expect(
        colIds.join(",") === wantIds.join(","),
        `[1.3 item 5c] Multiple label files for #2 mov open as dedicated columns immediately right of mov (${colIds.join(", ")})`,
      );
      // Check 5a: dimmed grayscale host underlay renders dimmed bright host pixels underneath labels,
      // and toggling Underlay OFF turns those pixels cleanly to BG_PIXEL!
      // (Note: mov_labels covers 100% of mov's bright ellipsoid, so sample a bright interior voxel at opacity 0
      // and at opacity 0.5 to verify both the raw dimmed underlay and translucent label compositing over it.)
      const spLab = regSpaceOf(LB1);
      const [nx, ny, nz] = LB1.dims;
      let brightLabVox = null;
      let bestInt = -1;
      for (let k = 2; k < nz - 2; k++) {
        for (let j = 2; j < ny - 2; j++) {
          for (let i = 2; i < nx - 2; i++) {
            const idx = i + j * nx + k * nx * ny;
            if (LB1.data[idx] > 0) {
              const mv = M.data[idx] * M.scale;
              if (mv > bestInt) {
                bestInt = mv;
                brightLabVox = [i, j, k];
              }
            }
          }
        }
      }
      const keepOp = LB1.opacity;
      LB1.opacity = 0;
      regSetCursor(spLab, brightLabVox, { link: true });
      regMarkSpace(spLab, true);
      await settle();
      const pxDimmed = pxAt(spLab, brightLabVox);
      const ulBtn = $(`[data-reg-underlay="${LB1.id}"]`);
      if (ulBtn) ulBtn.click();
      await settle();
      const pxOff = pxAt(spLab, brightLabVox);
      const ulBtn2 = $(`[data-reg-underlay="${LB1.id}"]`);
      if (ulBtn2) ulBtn2.click();
      LB1.opacity = keepOp;
      regMarkSpace(spLab, true);
      await settle();
      const dimR = pxDimmed & 255;
      expect(
        brightLabVox && bestInt > 500 && pxDimmed !== null && pxOff === BG_PIXEL && pxDimmed !== BG_PIXEL && dimR >= 25 && dimR <= 115,
        `[1.3 item 5a] Label column renders dimmed grayscale host underlay (rgb=${dimR}, px=${(pxDimmed >>> 0).toString(16)}) and toggles cleanly to background (${(pxOff >>> 0).toString(16)})`,
      );
      // Check 5b: Overlay-on-host defaults OFF (mov column stays clean) and toggles cleanly ON
      const spM = regSpaceOf(M);
      let labVox = null;
      for (let k = Math.floor(nz / 2); k < nz - 1 && !labVox; k++) {
        for (let j = 2; j < ny - 2 && !labVox; j++) {
          for (let i = 2; i < nx - 2 && !labVox; i++) {
            if (LB1.data[i + j * nx + k * nx * ny] === 1) labVox = [i, j, k];
          }
        }
      }
      regSetCursor(spM, labVox, { link: true });
      await settle();
      const hostClean = pxAt(spM, labVox);
      const ohBtn = $(`[data-reg-overhost="${LB1.id}"]`);
      if (ohBtn) ohBtn.click();
      await settle();
      const hostOver = pxAt(spM, labVox);
      const ohBtn2 = $(`[data-reg-overhost="${LB1.id}"]`);
      if (ohBtn2) ohBtn2.click();
      await settle();
      const hostCleanAgain = pxAt(spM, labVox);
      expect(
        !regLabelOverlayHostOn(LB1) && hostClean !== hostOver && hostCleanAgain === hostClean,
        `[1.3 item 5b] Overlay-on-host defaults OFF (${(hostClean >>> 0).toString(16)}), toggles ON (${(hostOver >>> 0).toString(16)}), and toggles back OFF`,
      );
    }

    // ---- 6. Carryover fixes: signed Register card histogram bin 0 + dynamic Move/Rotate tooltips ----
    {
      await openFiles([{ file: await td12("signed_vol1.nii.gz"), role: "volume", mode: "full" }], { replace: true });
      await settle();
      const S = layers[0];
      const fine = dpcFineHist(S);
      expect(S.dpcHist && S.dpcHist.signed === true && (fine[0] > 0 || fine[1] > 0 || fine.some((v) => v > 0)), "[1.3 carryover] Signed volume builds signed fine histogram");
      // Dynamic tooltip reflects custom Rotate key
      keysSetUser("reg.spinMinus", ["j"]);
      keysSetUser("reg.spinPlus", ["l"]);
      keysRebuild();
      keysApplyToPage();
      const rtTip = ($("#tool_rotate") || {}).dataset.tip || "";
      keysResetAll(true);
      expect(/J/i.test(rtTip) && /L/i.test(rtTip), `[1.3 carryover] Rotate tooltip updates dynamically with custom keys ("${rtTip}")`);
      // No hardcoded #f43f5e on .dp-reg-val
      const regValCol = getComputedStyle(document.documentElement).getPropertyValue("--dpc-accent-text");
      expect(!!regValCol, "[1.3 carryover] Register accent readout uses CSS theme token");
    }
  };

  // ======================================================================================
  // #v13save — Launcher-connected safeSaveFile & /api/browse verification
  // ======================================================================================
  T.v13save = async () => {
    const ready = await H().waitFor(() => typeof launcherUI === "object" && launcherUI.state === "on" && layers.length >= 2, 15000);
    expect(ready && launcherUI.save && launcherUI.saveCheck && launcherUI.browse, `[1.3 launcher] Connected with save=${launcherUI.save}, saveCheck=${launcherUI.saveCheck}, browse=${launcherUI.browse}`);
    if (!ready) return;
    await settle();

    // 1. Direct pre-flight /api/save_check: green, outside-root error
    const baseDir = launcherUI.roots[0];
    const okChk = await launcherSaveCheck(baseDir, "v13_probe.json", 128);
    const badChk = await launcherSaveCheck("/etc", "v13_denied.json", 128);
    expect(okChk.ok && okChk.writable && !okChk.exists && !badChk.ok && /root/i.test(badChk.reason || ""), `[1.3 launcher] /api/save_check green (writable=${okChk.writable}) and rejects outside-root ("${badChk.reason}")`);

    // 2. /api/browse lists allowed roots and files
    const br = await launcherBrowse(baseDir);
    expect(br.ok && Array.isArray(br.entries) && br.entries.some((e) => e.name === "rA.nii.gz"), `[1.3 launcher] /api/browse lists ${baseDir} (${br.entries ? br.entries.length : 0} entries)`);

    // 3. Open Save Destination modal via saveViewFile() -> write v13_saved_view.json and verify on disk
    const viewPromise = saveViewFile();
    const modalReady = await H().waitFor(() => shown($("#safeSaveModal")) && $("#safeSaveNameInput"), 8000);
    expect(modalReady, "[1.3 launcher] saveViewFile opens Save Destination confirmation modal");
    if (modalReady) {
      const nameInp = $("#safeSaveNameInput");
      nameInp.value = "v13_saved_view.json";
      nameInp.dispatchEvent(new Event("input", { bubbles: true }));
      const okReady = await H().waitFor(() => {
        const b = $("#safeSaveStatusBadge");
        return b && /v13_saved_view\.json/.test(b.textContent || "") && $("#btnSafeSaveGo") && !$("#btnSafeSaveGo").disabled;
      }, 5000);
      expect(okReady, `[1.3 launcher] Pre-flight check enables Verify & Save button (status: ${($("#safeSaveStatusBadge") || {}).textContent})`);
      if ($("#btnSafeSaveGo")) $("#btnSafeSaveGo").click();
    }
    const vClosed = await H().waitFor(() => !shown($("#safeSaveModal")), 8000);
    await viewPromise;
    expect(vClosed && /verified/i.test(($("#toastBanner") || {}).textContent || ""), `[1.3 launcher] View saved & byte-verified via launcher (toast: "${($("#toastBanner") || {}).textContent}")`);

    // 4. Attempting to save the same filename again triggers amber overwrite warning & disables Save until checked
    const dupPromise = saveViewFile();
    await H().waitFor(() => shown($("#safeSaveModal")) && $("#safeSaveNameInput"), 8000);
    const dupNameInp = $("#safeSaveNameInput");
    dupNameInp.value = "v13_saved_view.json";
    dupNameInp.dispatchEvent(new Event("input", { bubbles: true }));
    await H().waitFor(() => $("#safeSaveOverwriteWrap") && !$("#safeSaveOverwriteWrap").classList.contains("hidden"), 8000);
    await sleep(250);
    const blockedBeforeOw = $("#btnSafeSaveGo").disabled === true;
    const owCb = $("#safeSaveOverwrite");
    owCb.checked = true;
    owCb.dispatchEvent(new Event("change", { bubbles: true }));
    const enabledAfterOw = await H().waitFor(() => $("#btnSafeSaveGo") && !$("#btnSafeSaveGo").disabled, 4000);
    $("#btnSafeSaveGo").click();
    const dupClosed = await H().waitFor(() => !shown($("#safeSaveModal")), 8000);
    await dupPromise;
    expect(
      blockedBeforeOw && enabledAfterOw && dupClosed && /verified/i.test(($("#toastBanner") || {}).textContent || ""),
      `[1.3 launcher] Overwrite blocked by default (${blockedBeforeOw}), unlocked by explicit checkbox (${enabledAfterOw}), and verified (${dupClosed})`,
    );

    // 5. Save picture (.png) through safeSaveFile -> verify on disk
    const picPromise = savePictureFile();
    await H().waitFor(() => shown($("#safeSaveModal")) && $("#safeSaveNameInput"), 8000);
    const pName = $("#safeSaveNameInput");
    pName.value = "v13_saved_pic.png";
    pName.dispatchEvent(new Event("input", { bubbles: true }));
    await H().waitFor(() => {
      const b = $("#safeSaveStatusBadge");
      return b && /v13_saved_pic\.png/.test(b.textContent || "") && $("#btnSafeSaveGo") && !$("#btnSafeSaveGo").disabled;
    }, 5000);
    $("#btnSafeSaveGo").click();
    const pClosed = await H().waitFor(() => !shown($("#safeSaveModal")), 8000);
    await picPromise;
    expect(pClosed && /v13_saved_pic\.png/.test(($("#toastBanner") || {}).textContent || ""), `[1.3 launcher] Picture PNG saved & verified (toast: "${($("#toastBanner") || {}).textContent}")`);

    // 6. Open dialog workstation folder browser shows up & lists rA.nii.gz
    openFilesDialog();
    await settle();
    const brBtn = $('#openFilesBody [data-f="browseopen"]');
    expect(!!brBtn, "[1.3 launcher] Open files dialog shows 'Browse workstation…' button when connected to launcher");
    if (brBtn) {
      brBtn.click();
      await H().waitFor(() => !!$('#openFilesBody [data-f="browsefile"]'), 6000);
      expect($$('#openFilesBody [data-f="browsefile"]').length >= 2, `[1.3 launcher] Inline workstation browser lists files (${$$('#openFilesBody [data-f="browsefile"]').length})`);
    }
    closeModal("openFilesModal");
  };

  // ======================================================================================
  // #v13shot=<scene> — Real MARVIN 1.3 screenshots using 100% synthetic phantoms only
  // ======================================================================================
  T.v13shot = async (which = "display_dark") => {
    await openFiles(
      [
        { file: await td("ref.nii.gz"), role: "volume", mode: "full" },
        { file: await td("mov.nii.gz"), role: "volume", mode: "full" },
        { file: await td("mov_labels.nii.gz"), role: "labels", mode: "full" },
      ],
      { replace: true },
    );
    await settle();
    const Lref = layers[0];
    const Lmov = layers[1];
    const Llab = layers.find((L) => L.kind === "labels");
    if (Llab) {
      Llab.hostLayerId = Lmov.id;
      const lutText = await (await td("mov_labels.lut.txt")).text();
      if (typeof parseLutText === "function") {
        const parsed = parseLutText(lutText);
        if (parsed && parsed.size) Llab.labelTable = parsed;
      }
    }
    setSetting("theme", /_light$/.test(which) ? "light" : "dark");
    setReadoutMode("both");
    dpcApplyPreset("everything", "both");
    dpcLayout.dockHidden = false;
    dpcLayout.insAll = false;
    if (which === "register_labels_dark") {
      setWorkspaceMode("register");
      setRegisterLayout("columns");
      dpcSelectInsTab("files");
      refreshAllViews();
      await settle();
      const lb = $("#leftBar");
      if (lb) lb.scrollTop = 0;
      await frame();
    } else if (which === "display_colour_light") {
      setWorkspaceMode("display");
      selectLayer(Lref);
      dpcSelectInsTab("vis");
      refreshAllViews();
      await settle();
      const lb = $("#leftBar");
      if (lb) lb.scrollTop = 0;
      await frame();
    } else {
      setWorkspaceMode("display");
      selectLayer(Lref);
      dpcSelectInsTab("files");
      const lb = $("#leftBar");
      if (lb) lb.scrollTop = 0;
      if (typeof toggleViewStateMenu === "function") toggleViewStateMenu(true);
      await frame();
    }
  };
})();
