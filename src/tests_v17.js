// MARVIN 1.7.0 end-to-end browser verification suite (src/tests_v17.js)
// Covers all 11 MARVIN 1.7.0 features using strictly synthetic volumes from src/testdata/:
//   #v17      (fresh browser profile):
//             1) Exact PNG capture (zoomed + panned + 2 collapsed Register rows + maximized Display)
//             2) Clean view toggle (#btnCleanView, Shift+H / Esc, #dpCleanRestoreBtn)
//             3) QC-style 3-axis montage PNG mode (Register Merged default, active files only,
//                every-N-slices & N-slices/axis, custom outline colour & linewidth)
//             4) 3D all-masks rendering (5 painted masks) + Freeview-style 3D MRI slice underlay
//             5) Register eye button next to filename
//             7) Default settings: L text, dark mode, collapsed At the crosshair / Colour / Files
//             8) WCAG >= 4.5:1 contrast on Processing & Register tags across ALL 4 themes
//             9) Flush docked top workspace tab bar (0 px top/bottom gap, 0 px radius)
//             10) 4-position dockable tool strip (left/right/top/bottom) + live mode badge & tooltip
//             11) Register column opacity slider affects BOTH Merged and volume's own column
//   #v17proc  (launcher-connected test.html?launcher=dp-test-launcher-key-v16&fresh=1):
//             6) FONDUE v1.6.1 parameters in Processing Tools UI (local_affine default, sigma, range mode)
//             8b) Live rendered Apptainer / GPU / Ready badges in Light theme pass WCAG >= 4.5:1
// Documentation level: ULTRA (AGENTS.md §6).
(function () {
  const T = window.V4TESTS;
  const H = () => window.__T;
  const expect = (c, w) => H().expect(c, w);
  const out = (s) => H().out(s);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const settle = async () => {
    await frame();
    await sleep(160);
    await frame();
  };
  const $ = (s) => document.querySelector(s);

  // Fetch one synthetic test file from serve.py's /td/ route as a browser File object.
  async function td(name) {
    const url = `/td/${name.split("/").map(encodeURIComponent).join("/")}`;
    const r = await fetch(url);
    if (!r.ok) throw new Error(`fetch ${url}: ${r.status}`);
    return new File([await r.blob()], name.split("/").pop());
  }

  // Upload a generated synthetic verification PNG into src/testout/ for inspection.
  async function uploadPng(relName, canvas) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) return;
    await fetch(`/upload?name=${encodeURIComponent(relName)}`, { method: "POST", body: blob });
  }

  // Parse CSS `rgb(...)` or `rgba(...)` string into `[r, g, b, a]` (0..255, alpha 0..1).
  function parseCssRgba(str) {
    const m = String(str || "").match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
    if (!m) return [0, 0, 0, 0];
    return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
  }

  // Alpha-composite foreground RGBA over opaque background RGB.
  function overRgb(fg, bg) {
    const a = fg[3];
    return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a)];
  }

  // Compute WCAG 2.1 relative luminance and contrast ratio (>= 4.5 for AA normal text).
  function relLum(rgb) {
    const lin = rgb.map((c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  }
  function contrastRatio(rgbA, rgbB) {
    const l1 = relLum(rgbA);
    const l2 = relLum(rgbB);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  // Walk up DOM ancestors to compute the true opaque backdrop behind element `el`.
  function effectiveBgRgb(el) {
    const chain = [];
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const bg = parseCssRgba(getComputedStyle(cur).backgroundColor);
      if (bg[3] > 0) chain.push(bg);
      cur = cur.parentElement;
    }
    let acc = [11, 15, 23];
    for (let i = chain.length - 1; i >= 0; i--) {
      acc = overRgb(chain[i], acc);
    }
    return acc;
  }

  // Compute mean absolute RGB error between two canvases on a 5x5 interior sample grid.
  function compareViewRegion(liveCanvas, snapCanvas, tileRect, scale) {
    const lCtx = liveCanvas.getContext("2d");
    const sCtx = snapCanvas.getContext("2d");
    const lw = liveCanvas.width;
    const lh = liveCanvas.height;
    let sumDiff = 0;
    let samples = 0;
    for (let gy = 1; gy <= 5; gy++) {
      for (let gx = 1; gx <= 5; gx++) {
        const fx = gx / 6;
        const fy = gy / 6;
        const lx = Math.max(0, Math.min(lw - 1, Math.round(fx * lw)));
        const ly = Math.max(0, Math.min(lh - 1, Math.round(fy * lh)));
        const sx = Math.max(0, Math.min(snapCanvas.width - 1, Math.round((tileRect.x + fx * tileRect.w) * scale)));
        const sy = Math.max(0, Math.min(snapCanvas.height - 1, Math.round((tileRect.y + fy * tileRect.h) * scale)));
        const lp = lCtx.getImageData(lx, ly, 1, 1).data;
        const sp = sCtx.getImageData(sx, sy, 1, 1).data;
        sumDiff += (Math.abs(lp[0] - sp[0]) + Math.abs(lp[1] - sp[1]) + Math.abs(lp[2] - sp[2])) / 3;
        samples++;
      }
    }
    return samples ? sumDiff / samples : 999;
  }

  T.v17 = async () => {
    await settle();

    // =========================================================================
    // 1. Item 7: Fresh Defaults (L text, dark theme, right bar At the crosshair,
    //    Colour, Files — all collapsed by default)
    // =========================================================================
    expect(
      dpSettings.textSize === "L" && dpSettings.theme === "dark",
      `[Item 7] fresh defaults: textSize=${dpSettings.textSize} (expect L), theme=${dpSettings.theme} (expect dark)`,
    );
    const dispPins = dpcLayout.display && dpcLayout.display.pins;
    const regPins = dpcLayout.register && dpcLayout.register.pins;
    const defaultPinsOk =
      Array.isArray(dispPins) &&
      dispPins.length === 3 &&
      dispPins[0] === "cross" &&
      dispPins[1] === "vis" &&
      dispPins[2] === "files" &&
      Array.isArray(regPins) &&
      regPins.join(",") === "cross,vis,files";
    expect(defaultPinsOk, `[Item 7] default right bar cards are [cross, vis, files] (display=${JSON.stringify(dispPins)}, register=${JSON.stringify(regPins)})`);

    // Dismiss start screen by opening synthetic test volumes (rA, rB, mov_labels mask)
    await openFiles(
      [
        { file: await td("rA.nii.gz"), role: "volume", mode: "full" },
        { file: await td("rB.nii.gz"), role: "volume", mode: "full" },
        { file: await td("mov_labels.nii.gz"), role: "labels", mode: "full" },
      ],
      { replace: true },
    );
    await settle();

    const secCross = document.getElementById("sec_cross");
    const secVis = document.getElementById("sec_vis");
    const secFiles = document.getElementById("sec_files");
    const collapsedOk =
      secCross.classList.contains("dp-sec-closed") &&
      secVis.classList.contains("dp-sec-closed") &&
      secFiles.classList.contains("dp-sec-closed");
    const crossTitle = (secCross.querySelector(".dp-sec-head") || {}).textContent || "";
    expect(
      collapsedOk && crossTitle.includes("At the crosshair"),
      `[Item 7] right bar sections start collapsed (cross/vis/files=${collapsedOk}) and header reads 'At the crosshair'`,
    );

    // Verify visual order in right bar: At the crosshair above Colour above Files
    const rCross = secCross.getBoundingClientRect();
    const rVis = secVis.getBoundingClientRect();
    const rFiles = secFiles.getBoundingClientRect();
    expect(
      rCross.top < rVis.top && rVis.top < rFiles.top,
      `[Item 7] right bar vertical order: At the crosshair (${Math.round(rCross.top)}) < Colour (${Math.round(rVis.top)}) < Files (${Math.round(rFiles.top)})`,
    );

    // =========================================================================
    // 2. Item 9: Non-Floating Docked Top Tab Bar (0 px top/bottom gap, 0 px radius)
    // =========================================================================
    const topBar = document.getElementById("topBar");
    const tbRect = topBar.getBoundingClientRect();
    const tbStyle = getComputedStyle(topBar);
    expect(
      Math.abs(tbRect.top) < 1 && Math.abs(tbRect.left) < 1 && tbRect.width >= window.innerWidth - 2 && tbStyle.borderRadius === "0px",
      `[Item 9] topBar is docked flush full-width (top=${tbRect.top.toFixed(1)}, left=${tbRect.left.toFixed(1)}, w=${tbRect.width.toFixed(0)}/${window.innerWidth}, radius=${tbStyle.borderRadius})`,
    );
    const wsRect = document.getElementById("wsDisplay").getBoundingClientRect();
    const gridRect = document.getElementById("viewGrid").getBoundingClientRect();
    expect(
      Math.abs(wsRect.top - tbRect.top) <= 2 && Math.abs(gridRect.top - tbRect.bottom) <= 2,
      `[Item 9] workspace tabs flush inside topBar and canvas starts directly below topBar (tabTop=${wsRect.top.toFixed(1)}, barBottom=${tbRect.bottom.toFixed(1)}, gridTop=${gridRect.top.toFixed(1)})`,
    );

    // =========================================================================
    // 3. Item 10: Dockable Tool Strip (4 positions) + Mode Indicator Sign & Tooltip
    // =========================================================================
    const strip = document.getElementById("toolStrip");
    const badge = document.getElementById("dpcModeBadge");
    const badgeShort = () => ((document.getElementById("dpcModeShort") || {}).textContent || "").trim();
    expect(
      document.body.dataset.railPos === "left" && badge && badgeShort() === "DISP" && (badge.dataset.tip || "").includes("Display"),
      `[Item 10] default railPos=left and mode badge shows '${badgeShort()}' with Display tooltip`,
    );
    const posChecks = [];
    for (const pos of ["right", "top", "bottom", "left"]) {
      dpcSetRailPos(pos);
      await frame();
      const rr = strip.getBoundingClientRect();
      let ok = document.body.dataset.railPos === pos;
      if (pos === "left") ok = ok && rr.height > rr.width && rr.left < 80;
      else if (pos === "right") ok = ok && rr.height > rr.width && rr.right > window.innerWidth - 420;
      else if (pos === "top") ok = ok && rr.width > rr.height && rr.top >= tbRect.bottom - 2 && rr.top < tbRect.bottom + 40;
      else if (pos === "bottom") ok = ok && rr.width > rr.height && rr.bottom > window.innerHeight - 80;
      posChecks.push(`${pos}:${ok}`);
    }
    expect(posChecks.every((x) => x.endsWith(":true")), `[Item 10] all 4 tool strip dock positions verified (${posChecks.join(", ")})`);

    // =========================================================================
    // 4. Item 2: Clean View Toggle (hide all surrounding chrome + restore)
    // =========================================================================
    document.getElementById("btnCleanView").click();
    await frame();
    const restoreBtn = document.getElementById("dpCleanRestoreBtn");
    const rRest = restoreBtn.getBoundingClientRect();
    const cleanOnOk =
      document.body.classList.contains("dp-clean-view") &&
      getComputedStyle(topBar).display === "none" &&
      getComputedStyle(strip).display === "none" &&
      getComputedStyle(document.getElementById("leftBar")).display === "none" &&
      rRest.width > 40 &&
      rRest.height > 20;
    expect(cleanOnOk, `[Item 2] Clean View hides topBar/toolStrip/leftBar and shows floating Restore button (${Math.round(rRest.width)}x${Math.round(rRest.height)})`);
    restoreBtn.click();
    await frame();
    expect(
      !document.body.classList.contains("dp-clean-view") && getComputedStyle(topBar).display !== "none" && getComputedStyle(strip).display !== "none",
      "[Item 2] clicking Restore button exits Clean View cleanly",
    );

    // =========================================================================
    // 5. Item 8: Tag & Badge Contrast >= 4.5:1 Across ALL 4 Themes
    // =========================================================================
    const probe = document.createElement("div");
    probe.style.cssText = "position:fixed;left:8px;top:60px;z-index:9999;padding:8px;background:rgb(var(--t-slate-900));";
    const classes = [
      "dp-proc-badge dp-proc-badge-ok",
      "dp-proc-badge dp-proc-badge-warn",
      "dp-proc-badge dp-proc-badge-err",
      "dp-proc-badge dp-proc-badge-off",
      "dp-proc-notice-warn",
      "dp-proc-notice-err",
      "dp-proc-text-ok",
      "dp-proc-text-warn",
      "dp-proc-text-info",
      "dp-regobj-ok",
      "dp-regobj-warn",
      "dp-regobj-disc",
    ];
    probe.innerHTML = classes.map((c, i) => `<span id="v17probe_${i}" class="${c}">Apptainer 1.4 · GPU Ready</span>`).join(" ");
    document.body.appendChild(probe);

    const worstByTheme = {};
    let allContrastPass = true;
    for (const th of ["dark", "light", "dim", "contrast"]) {
      setSetting("theme", th);
      await frame();
      let worst = 99;
      let worstCls = "";
      for (let i = 0; i < classes.length; i++) {
        const el = document.getElementById(`v17probe_${i}`);
        const fg = parseCssRgba(getComputedStyle(el).color);
        const bg = effectiveBgRgb(el);
        const cr = contrastRatio(fg.slice(0, 3), bg);
        if (cr < worst) {
          worst = cr;
          worstCls = classes[i];
        }
      }
      worstByTheme[th] = `${worst.toFixed(2)}:1 (${worstCls})`;
      if (worst < 4.5) allContrastPass = false;
    }
    probe.remove();
    setSetting("theme", "dark");
    await frame();
    expect(
      allContrastPass,
      `[Item 8] WCAG >= 4.5:1 on all Processing/Register tags in all 4 themes: ${JSON.stringify(worstByTheme)}`,
    );

    // =========================================================================
    // 6. Items 5, 10b & 11: Register Mode Sign, Eye Button & Column Opacity Sync
    // =========================================================================
    setWorkspaceMode("register");
    await settle();
    expect(
      badgeShort() === "REG" && (badge.dataset.tip || "").includes("Landmark"),
      `[Item 10] Register mode badge shows '${badgeShort()}' with Landmark enabled tooltip`,
    );

    const volA = layers.find((L) => L.kind === "volume" && L.name.includes("rA"));
    const volB = layers.find((L) => L.kind === "volume" && L.name.includes("rB"));
    const labP = layers.find((L) => L.kind === "labels");
    expect(!!volA && !!volB && !!labP, `opened synthetic rA, rB, parcels (${layers.map((L) => L.name).join(", ")})`);

    // Check eye button exists next to filename in Register column header
    const eyeB = document.querySelector(`[data-reg-eye="${volB.id}"]`);
    expect(!!eyeB, "[Item 5] Register column header contains eye visibility button next to filename");

    // Measure average non-border pixel brightness of volB's own Register column at 100%, 30%, and 0% opacity!
    const meanBrightnessOfSpace = (sp) => {
      const axV = sp.views.find((vw) => vw.axis === 2);
      if (!axV || !axV.base) return 0;
      const d = axV.baseCtx.getImageData(0, 0, axV.base.width, axV.base.height).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += (d[i] + d[i + 1] + d[i + 2]) / 3;
      return sum / (d.length / 4);
    };

    setLeftSection("files", true);
    await settle();
    const spB = regSpaceOf(volB);
    drawViewsNow();
    const bright100 = meanBrightnessOfSpace(spB);

    // Move Files opacity slider for volB to 30%
    const rowB = document.querySelector(`.dp-layer-row[data-layer="${volB.id}"]`);
    const slB = rowB && rowB.querySelector('input[data-act="opacity"]');
    expect(!!slB, "[Item 11] Files opacity slider found for rB");
    slB.value = "30";
    slB.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    drawViewsNow();
    const bright30 = meanBrightnessOfSpace(spB);

    // Move Files opacity slider for volB to 0%
    slB.value = "0";
    slB.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    drawViewsNow();
    const bright0 = meanBrightnessOfSpace(spB);

    expect(
      bright100 > bright30 + 5 && bright30 > bright0 + 2,
      `[Item 11] Files opacity slider scales rB's own Register column (100%=${bright100.toFixed(1)}, 30%=${bright30.toFixed(1)}, 0%=${bright0.toFixed(1)})`,
    );
    // Restore rB opacity to 100%
    slB.value = "100";
    slB.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();

    // Test Item 5: click eye button in Register header -> hides volB and removes its column
    eyeB.click();
    await settle();
    expect(
      volB.visible === false && !document.querySelector(`[data-reg-col="${volB.id}"]`),
      "[Item 5] clicking Register eye button hides volume and removes its column",
    );
    setLayerVisible(volB, true);
    await settle();
    setLeftSection("files", false);
    await settle();

    // =========================================================================
    // 7. Item 1: Exact PNG Capture when Zoomed, Panned, and 2 of 3 Rows Collapsed
    // =========================================================================
    // Collapse Sagittal & Coronal rows, keeping ONLY Axial row visible in Register!
    regUI.enabledRows = [false, false, true];
    regBuild(true);
    await settle();
    const spacesReg = regSpaces();
    const axViews = spacesReg.map((sp) => sp.views.find((vw) => vw.axis === 2));
    // Zoom in 3.0x and pan off-centre across Register Axial views!
    for (const vw of axViews) {
      if (!vw) continue;
      vw.zoom = 3.0;
      vw.panX = 48;
      vw.panY = -28;
      vw.overlayDirty = true;
    }
    // Enable Clean View temporarily so the live canvas has no crosshair/orient overlays, then capture
    // BOTH the live canvas pixels and `composePictureV14(...)` from the EXACT SAME viewport geometry!
    const prevClean = ui50.cleanView;
    setCleanView(true);
    drawViewsNow();
    await settle();

    const snapReg = composePictureV14({
      scale: 1,
      showTitles: false,
      showColorbar: false,
      showHistogram: false,
      showPathsFooter: false,
      showMixInfo: false,
      showLocation: false,
      showOrientLetters: false,
      showCrosshair: false,
      flushTiles: true,
      theme: "dark",
    });
    const vw0 = axViews[0];
    const outerPad = 12;
    const rawColWs = spacesReg.map((sp) => sp.views.find((q) => q.axis === 2).cssW);
    const rawSumW = rawColWs.reduce((a, b) => a + b, 0);
    const rawH = vw0.cssH;
    let kReg = Math.min(1, 1800 / Math.max(1, rawSumW), 1400 / Math.max(1, rawH));
    if (rawSumW * kReg < 260) kReg = Math.min(2, 260 / rawSumW);
    const expectedTileW = vw0.cssW * kReg;
    const expectedTileH = vw0.cssH * kReg;
    const ratioLive = vw0.cssW / vw0.cssH;
    const ratioPng = expectedTileW / expectedTileH;
    const diffReg = compareViewRegion(vw0.canvas, snapReg, { x: outerPad, y: outerPad, w: expectedTileW, h: expectedTileH }, 1);
    setCleanView(prevClean);
    drawViewsNow();
    await settle();
    expect(
      Math.abs(ratioLive - ratioPng) < 1e-6 && diffReg < 4.0,
      `[Item 1] Register collapsed-to-1-row zoomed PNG matches live UI pixel-for-pixel (aspect ${ratioLive.toFixed(3)}=${ratioPng.toFixed(3)}, meanRGBDiff=${diffReg.toFixed(2)})`,
    );
    await uploadPng("v17_exact_reg_collapsed.png", composePictureV14({ scale: 2, theme: "dark" }));

    // Restore all 3 Register rows before testing QC montage seeding from Merged
    regUI.enabledRows = [true, true, true];
    regBuild(true);
    await settle();

    // =========================================================================
    // 8. Item 3: QC-Style 3-Axis Multi-Slice PNG Montage Mode
    // =========================================================================
    // Set Register Merged to Two Colours via the live Merged mode dropdown so QC Montage seeds it by default!
    const modeSel = document.querySelector("[data-reg-modesel]");
    if (modeSel) {
      modeSel.value = "two";
      modeSel.dispatchEvent(new Event("change", { bubbles: true }));
    } else {
      regUI.merged = "two";
    }
    await settle();
    openQcMontageModal();
    await settle();
    const qcModalOpen = !document.getElementById("pngExportModal").classList.contains("hidden");
    const qcPaneShown = !document.getElementById("pngPaneQc").classList.contains("hidden");
    expect(
      qcModalOpen && qcPaneShown && qcState.seededFrom === "register" && qcState.volumeMode === "two",
      `[Item 3] QC Montage opens seeded from Register Merged (seededFrom=${qcState.seededFrom}, mode=${qcState.volumeMode})`,
    );

    // Configure 3 axes, 4 slices/axis, enable parcels.nii.gz mask as crisp bright cyan outline (width 1 vs width 4)
    const maskEntry = qcState.masks.find((m) => m.kind === "layer");
    expect(!!maskEntry, "[Item 3] active open label layer listed in QC Montage masks");
    maskEntry.enabled = true;
    maskEntry.style = "outline";
    maskEntry.colorMode = "custom";
    maskEntry.color = "#00ffff";
    maskEntry.lineWidth = 1;
    qcState.axes = [true, true, true];
    qcState.sampleMode = "count";
    qcState.slicesPerAxis = 4;
    qcState.volumeMode = "opacity";
    qcState.volumes.forEach((v, i) => {
      v.enabled = i === 0;
      v.opacity = 100;
    });

    const countCyanPx = (canvas) => {
      const d = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] < 40 && d[i + 1] > 200 && d[i + 2] > 200) n++;
      }
      return n;
    };

    const qcThin = composeQcMontage({ scale: 1, theme: "dark" });
    const cyanThin = countCyanPx(qcThin);
    maskEntry.lineWidth = 4;
    const qcThick = composeQcMontage({ scale: 1, theme: "dark" });
    const cyanThick = countCyanPx(qcThick);
    const qc2x = composeQcMontage({ scale: 2, theme: "dark" });
    expect(
      qcThin.qcMeta &&
        qcThin.qcMeta.axes.length === 3 &&
        qcThin.qcMeta.totalSlices === 12 &&
        cyanThin > 100 &&
        cyanThick > cyanThin * 1.6 &&
        qc2x.width === qcThick.width * 2 &&
        qc2x.height === qcThick.height * 2,
      `[Item 3] QC Montage 3-axis cuts & custom outline linewidth verified (slices=${qcThin.qcMeta && qcThin.qcMeta.totalSlices}, cyanPx lw1=${cyanThin} < lw4=${cyanThick}, 2x=${qc2x.width}x${qc2x.height})`,
    );

    // Also test "Every N slices" mode + custom crimson colour
    maskEntry.color = "#ff0055";
    maskEntry.lineWidth = 2.5;
    const qcStep = composeQcMontage({ sampleMode: "step", sliceStep: 10, scale: 1, theme: "light" });
    expect(
      qcStep.qcMeta && qcStep.qcMeta.totalSlices >= 6,
      `[Item 3] QC Montage 'every N slices' mode works (${qcStep.qcMeta && qcStep.qcMeta.totalSlices} slices at step=10)`,
    );
    // Upload dark + light synthetic QC montages for visual verification!
    maskEntry.color = "#22d3ee";
    maskEntry.lineWidth = 2;
    await uploadPng("v17_qc_montage_dark.png", composeQcMontage({ sampleMode: "count", slicesPerAxis: 5, scale: 2, theme: "dark" }));
    await uploadPng("v17_qc_montage_light.png", composeQcMontage({ sampleMode: "count", slicesPerAxis: 5, scale: 2, theme: "light" }));
    closeModal("pngExportModal");
    await frame();

    // =========================================================================
    // 9. Item 1b: Display Maximized Coronal View Exact PNG Capture
    // =========================================================================
    setWorkspaceMode("display");
    await settle();
    toggleViewMax("panelCoronal");
    await settle();
    views[1].zoom = 2.6;
    views[1].panX = -32;
    views[1].panY = 22;
    views[1].overlayDirty = true;
    setCleanView(true);
    drawViewsNow();
    await frame();
    const snapCor = composePictureV14({
      scale: 1,
      showTitles: false,
      showColorbar: false,
      showHistogram: false,
      showPathsFooter: false,
      showLocation: false,
      showOrientLetters: false,
      showCrosshair: false,
      flushTiles: true,
      theme: "dark",
    });
    const kCor = Math.min(1, 1400 / Math.max(1, views[1].cssW), 1000 / Math.max(1, views[1].cssH));
    const corW = views[1].cssW * kCor;
    const corH = views[1].cssH * kCor;
    const diffCor = compareViewRegion(views[1].canvas, snapCor, { x: 12, y: 12, w: corW, h: corH }, 1);
    setCleanView(false);
    toggleViewMax("panelCoronal");
    await settle();
    expect(
      diffCor < 4.0,
      `[Item 1] Display maximized Coronal zoomed PNG matches live canvas pixel-for-pixel (meanRGBDiff=${diffCor.toFixed(2)})`,
    );

    // =========================================================================
    // 10. Item 4: 3D All-Masks Rendering & Freeview-Style 3D MRI Slice Underlay
    // =========================================================================
    // Create an editable segmentation and paint 5 distinct masks (simulating microSAM + manual edits)
    openNewSegmentationDialog({});
    Object.assign(newSegUI, { name: "v17_multimask", nameTouched: true, format: "nii.gz", autosave: 10, where: "browser" });
    await createSegmentationFromDialog();
    await settle();
    expect(badgeShort() === "SEG", `[Item 10] with active segmentation, mode badge shows '${badgeShort()}'`);

    const paintBall = (id, cx, cy, cz, rad) => {
      for (let k = Math.max(0, cz - rad); k <= Math.min(NZ - 1, cz + rad); k++) {
        for (let j = Math.max(0, cy - rad); j <= Math.min(NY - 1, cy + rad); j++) {
          for (let i = Math.max(0, cx - rad); i <= Math.min(NX - 1, cx + rad); i++) {
            if ((i - cx) ** 2 + (j - cy) ** 2 + (k - cz) ** 2 <= rad * rad) {
              labelVolume[idx3D(i, j, k)] = id;
            }
          }
        }
      }
    };
    labelVolume.fill(0);
    const cx0 = Math.floor(NX / 2),
      cy0 = Math.floor(NY / 2),
      cz0 = Math.floor(NZ / 2);
    paintBall(1, cx0 - 12, cy0, cz0, 5);
    paintBall(2, cx0 + 12, cy0, cz0, 5);
    paintBall(3, cx0, cy0 - 12, cz0, 5);
    paintBall(4, cx0, cy0 + 12, cz0, 5);
    paintBall(5, cx0, cy0, cz0 + 10, 5);
    labelCountsStale = true;
    markLabelsDirty();
    await settle();

    switchFourthMode("3d");
    await settle();
    const allRes = await extractAllLabelIsosurfaces();
    await settle();
    expect(
      allRes && allRes.total === 5 && allRes.built === 5 && extractedLabelMeshes.size === 5,
      `[Item 4a] '+ All masks' builds 3D surfaces for every mask (total=${allRes && allRes.total}, built=${allRes && allRes.built}, mapSize=${extractedLabelMeshes.size})`,
    );

    // Verify Freeview-style 3D MRI slice underlay planes are active, textured, and toggleable!
    sync3DSceneFrame();
    threeRenderer.render(threeScene, threeCamera);
    const underlayOk =
      slice3D.enabled === true &&
      sliceTexGroup &&
      sliceTexGroup.children.length === 3 &&
      slice3D.meshes.every((m) => m && m.visible) &&
      slice3D.canvases.every((c) => c && c.width >= 20 && c.height >= 20);
    expect(underlayOk, "[Item 4b] Freeview-style 3 orthogonal MRI slice underlay planes rendered in 3D view");

    // Upload 3D screenshot with 5 masks + MRI underlay slices!
    await uploadPng("v17_3d_allmasks_underlay.png", threeRenderer.domElement);

    // Toggle 3D slices off / on and test opacity control
    toggle3DSlices(false);
    await frame();
    const slicesHiddenOk = slice3D.meshes.every((m) => !m.visible);
    toggle3DSlices(true);
    set3DSliceOpacity(65);
    await frame();
    const slicesOpacityOk =
      slice3D.meshes.every((m) => m.visible && Math.abs(m.material.opacity - 0.65) < 0.02 && m.material.transparent === true);
    set3DSliceOpacity(100);
    expect(slicesHiddenOk && slicesOpacityOk, "[Item 4b] 3D MRI slice underlay toggle and opacity slider work cleanly");

    // Batch hide / show all 3D label surfaces
    setAllLabelMeshesVisible(false);
    const hiddenAll = [...extractedLabelMeshes.values()].every((e) => !e.mesh.visible);
    setAllLabelMeshesVisible(true);
    const shownAll = [...extractedLabelMeshes.values()].every((e) => e.mesh.visible);
    expect(hiddenAll && shownAll, "[Item 4a] Show all / Hide all 3D mask surfaces work cleanly");
  };

  // =========================================================================
  // Launcher-connected #v17proc: FONDUE v1.6.1 UI params + Light Theme live badges
  // =========================================================================
  T.v17proc = async () => {
    const waitUntil = async (fn, ms = 10000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (fn()) return true;
        await sleep(80);
      }
      return !!fn();
    };
    if (launcherUI.ready) await launcherUI.ready;
    await waitUntil(() => procIsEnabled() && procUI.loaded && layers.length >= 1, 10000);
    document.getElementById("wsProcess").click();
    await waitUntil(() => ui50.ws === "process" && document.querySelectorAll("[data-proc-select-tool]").length === 8, 6000);

    // Item 10: Processing mode badge
    const badgeShortEl = document.getElementById("dpcModeShort");
    expect(badgeShortEl && badgeShortEl.textContent.trim() === "PROC", `[Item 10] Processing tab updates mode badge to '${badgeShortEl && badgeShortEl.textContent.trim()}'`);

    // Item 6: FONDUE v1.6.1 UI defaults
    document.querySelector('[data-proc-select-tool="fondue"]').click();
    await sleep(80);
    const matchSel = document.querySelector('[data-proc-param="intensity_matching"]');
    const sigmaInp = document.querySelector('[data-proc-param="affine_sigma_mm"]');
    const rangeSel = document.querySelector('[data-proc-param="intensity_range_mode"]');
    expect(
      !!matchSel && matchSel.value === "local_affine" && !!sigmaInp && String(sigmaInp.value) === "2" && !!rangeSel && rangeSel.value === "2",
      `[Item 6] FONDUE v1.6.1 UI exposes local_affine default (match=${matchSel && matchSel.value}, sigma=${sigmaInp && sigmaInp.value}, rangeMode=${rangeSel && rangeSel.value})`,
    );

    // Item 8: Live rendered Processing Tools badges (Apptainer version, GPU, Ready) in Light theme!
    setSetting("theme", "light");
    await settle();
    const liveBadges = [...document.querySelectorAll("#procPanelBody .dp-proc-badge")];
    let minCr = 99;
    let worstTxt = "";
    for (const b of liveBadges) {
      const r = b.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const fg = parseCssRgba(getComputedStyle(b).color);
      const bg = effectiveBgRgb(b);
      const cr = contrastRatio(fg.slice(0, 3), bg);
      if (cr < minCr) {
        minCr = cr;
        worstTxt = (b.textContent || "").trim();
      }
    }
    expect(
      liveBadges.length >= 3 && minCr >= 4.5,
      `[Item 8] Light theme live Processing Tools badges (${liveBadges.length} badges) all >= 4.5:1 WCAG contrast (min=${minCr.toFixed(2)}:1 on '${worstTxt}')`,
    );

    // MARVIN 1.7.1: Verify GitHub repo links + verified DOIs render cleanly on tool cards and FastSurferVINN defaults to CPU viewagg.
    document.querySelector('[data-proc-select-tool="bison"]').click();
    await sleep(60);
    const bisonRepo = document.querySelector("#procPanelBody [data-proc-repo-link]");
    const bisonDoi = document.querySelector("#procPanelBody [data-proc-doi-link]");
    expect(
      !!bisonRepo && bisonRepo.getAttribute("href") === "https://github.com/VANDAlab/BISON" && !!bisonDoi && bisonDoi.getAttribute("href") === "https://doi.org/10.1002/mrm.28547",
      `[v1.7.1] BISON card shows verified GitHub (${bisonRepo && bisonRepo.getAttribute("href")}) and fixed DOI (${bisonDoi && bisonDoi.getAttribute("href")})`,
    );

    document.querySelector('[data-proc-select-tool="gouhfi"]').click();
    await sleep(60);
    const gouhfiRepo = document.querySelector("#procPanelBody [data-proc-repo-link]");
    const gouhfiDois = [...document.querySelectorAll("#procPanelBody [data-proc-doi-link]")].map((a) => a.getAttribute("href"));
    expect(
      !!gouhfiRepo && gouhfiRepo.getAttribute("href") === "https://github.com/mafortin/GOUHFI" && gouhfiDois.includes("https://doi.org/10.1162/IMAG.a.960") && gouhfiDois.includes("https://doi.org/10.48550/arXiv.2601.09006"),
      `[v1.7.1] GOUHFI card shows GitHub + Imaging Neuroscience & arXiv 2.0 DOIs (${gouhfiDois.join(", ")})`,
    );

    document.querySelector('[data-proc-select-tool="fastsurfervinn"]').click();
    await sleep(60);
    const vaSel = document.querySelector('[data-proc-param="viewagg_device"]');
    const bsInp = document.querySelector('[data-proc-param="batch_size"]');
    expect(
      !!vaSel && vaSel.value === "cpu" && !!bsInp && String(bsInp.value) === "1",
      `[v1.7.1] FastSurferVINN UI defaults to viewagg_device=cpu & batch_size=1 (got ${vaSel && vaSel.value}, ${bsInp && bsInp.value})`,
    );

    setSetting("theme", "dark");
    await frame();
  };
})();
