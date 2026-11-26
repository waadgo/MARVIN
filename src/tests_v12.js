// MARVIN 1.2 offline browser test suite (#v12):
//   1. Register mode: clicking/dragging with Link zoom ON and Link crosshairs OFF never pans other rows or columns.
//   2. Register mode: Link zoom and Link crosshairs both start ON by default.
//   3. "Apply style to all volumes" works from ANY volume (#3 -> #1 & #2, including dispLayer + state.* sync) with Undo.
//   4. Volumes with NaN values preserve NaN on load (Float32 & 8-bit compact) and render transparent by default.
//   5. NaN values map to any custom colour or transparent, and show "NaN" in readouts.
//   6. In-browser Volume Calculator: parser, threshold mask (q_fdr < 0.05), two-volume multiply, scalar math,
//      minccalc A[i] syntax, grid-mismatch guard, and adding Volume #N.
//   7. Explicit < Mmin and > Mmax colour controls (clamp / transparent / custom hex) in Display & Register cards + rendered pixels.
//   8. Selectable Register anatomical rows (1, 2, or 3 planes; refuses hiding the last remaining plane).
//   9. The status box (#toastBanner) replaces the top-centre toast. It lies in a strip
//      at the window's bottom that no view reaches (Mouse layout: the strip of the hint pill and the readout;
//      Touch layout: over the status line's hint). Checked for a short, a long and an action message, in Display
//      and in the Register columns, in both layouts: the box, the hint pill and the readout lie on no picture.
//      Its [data-toast-act] button keeps working.
//  10. Audit bugs A/B/C (narrow range precision, Register min>=max guard, signed-map Auto 2-98%) + UI unslop checks.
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

  async function td12(name) {
    const r = await fetch(`/testdata/v12/${encodeURIComponent(name)}`, { cache: "no-store" });
    if (!r.ok) throw new Error(`fetch v12/${name}: ${r.status}`);
    return new File([await r.blob()], name);
  }
  async function td(name) {
    const r = await fetch(`/testdata/${encodeURIComponent(name)}`, { cache: "no-store" });
    if (!r.ok) throw new Error(`fetch ${name}: ${r.status}`);
    return new File([await r.blob()], name);
  }

  function pixelAtVoxel(view, ijk) {
    const m = computeViewMetrics(view);
    const [u, r] = spaceVoxelToUV(view.space || mainSpace, view.axis, ijk[0], ijk[1], ijk[2]);
    const sx = Math.round(m.offsetX + (u + 0.5) * m.scaleX);
    const sy = Math.round(m.offsetY + (r + 0.5) * m.scaleY);
    const dpr = view.canvas.width / Math.max(1, view.cssW);
    const px = Math.max(0, Math.min(view.canvas.width - 1, Math.round(sx * dpr)));
    const py = Math.max(0, Math.min(view.canvas.height - 1, Math.round(sy * dpr)));
    const ctx = view.canvas.getContext("2d");
    const d = ctx.getImageData(px, py, 1, 1).data;
    return [d[0], d[1], d[2], d[3]];
  }

  T.v12 = async () => {
    window.downloadBlob = (blob, name) => (T.lastDownload = { blob, name });
    const exp = await (await fetch("/testdata/v12/v12_expected.json", { cache: "no-store" })).json();

    // ---- 0. UI Unslop & Item 9 (docked bottom status box) ----
    expect($$(".animate-pulse").length === 0, "[1.2 unslop] zero fake animate-pulse elements in DOM");
    expect($$("[class*='backdrop-blur']").length === 0, "[1.2 unslop] zero backdrop-blur glassmorphism overlays");
    const tb = $("#toastBanner");
    showToast("MARVIN 1.2 status check");
    await frame();
    const tbR = tb.getBoundingClientRect();
    const tbCs = getComputedStyle(tb);
    // a small box of fixed height (at most 2 lines: 48 px) at the window's bottom edge, never the top centre
    expect(
      tb && tb.textContent.includes("MARVIN 1.2 status check") && tbR.height > 0 && tbR.height <= 48 && tbR.top >= window.innerHeight * 0.8 && tbR.bottom <= window.innerHeight + 2 && tbCs.overflowWrap === "anywhere",
      `[1.2 item 9] #toastBanner is a small fixed-height box at the window's bottom, never top-center (rect=${tbR.left.toFixed(0)},${tbR.top.toFixed(0)} ${tbR.width.toFixed(0)}x${tbR.height.toFixed(0)} in ${window.innerWidth}x${window.innerHeight})`,
    );
    let actRan = false;
    showToast("Action check", { action: { label: "Run", run: () => (actRan = true) } });
    await frame();
    const actBtn = $("#toastBanner [data-toast-act]");
    expect(!!actBtn, "[1.2 item 9] docked #toastBanner still renders [data-toast-act] button");
    if (actBtn) actBtn.click();
    expect(actRan, "[1.2 item 9] clicking [data-toast-act] runs callback");

    // ---- 1 & 2. Register defaults + unlinked Link-zoom drag bug + Item 8 selectable rows ----
    await openFiles(
      [
        { file: await td12("signed_vol1.nii.gz"), role: "volume", mode: "full" },
        { file: await td12("signed_vol2.nii.gz"), role: "volume", mode: "full" },
        { file: await td12("signed_vol3.nii.gz"), role: "volume", mode: "full" },
      ],
      { replace: true },
    );
    await settle();
    setWorkspaceMode("register");
    await settle();
    expect(regUI.linkZoom === true && regLinkCrossOn() === true, `[1.2 item 2] Register starts with Link zoom (${regUI.linkZoom}) and Link crosshairs (${regLinkCrossOn()}) both ON`);

    // Turn Link crosshairs OFF while keeping Link zoom ON, zoom in slightly, then drag/move crosshair in col 2 axial view.
    // tests.js starts the older suites in the Register grid layout, where the column views are not drawn
    // (no size, no metrics): zoomView and regAlignRows then do nothing and every check below would pass
    // without testing anything. The columns layout is set first, and the preconditions are checked.
    setRegisterLayout("columns");
    regUI.linkCross = false;
    regBuild(true);
    await settle();
    const V1 = layers[0],
      V2 = layers[1],
      V3 = layers[2];
    const sp1 = regSpaceOf(V1),
      sp2 = regSpaceOf(V2),
      sp3 = regSpaceOf(V3);
    const v2Ax = sp2.views.find((v) => v.axis === 2);
    const v1Ax = sp1.views.find((v) => v.axis === 2);
    const v3Ax = sp3.views.find((v) => v.axis === 2);
    expect(
      [v1Ax, v2Ax, v3Ax].every((v) => v && v.cssW > 0 && v.metrics),
      `[1.2 item 1] setup: the three axial column views are drawn (widths ${[v1Ax, v2Ax, v3Ax].map((v) => (v ? Math.round(v.cssW) : "none")).join(", ")} px)`,
    );
    zoomView(v2Ax, 1.8, v2Ax.cssW / 2, v2Ax.cssH / 2);
    await settle();
    // Link zoom stays useful with unlinked crosshairs: the axial views of #1 and #3 take the same scale.
    expect(
      v2Ax.zoom > 1.5 && Math.abs(v1Ax.zoom - v2Ax.zoom) < 0.05 && Math.abs(v3Ax.zoom - v2Ax.zoom) < 0.05,
      `[1.2 item 1] setup: #2's axial view is zoomed (${v2Ax.zoom.toFixed(2)}) and Link zoom gives #1 and #3 the same zoom (${v1Ax.zoom.toFixed(2)}, ${v3Ax.zoom.toFixed(2)})`,
    );
    // Record pan of every view BEFORE moving V2's crosshair
    const panSnap = () =>
      [sp1, sp2, sp3].map((sp) => sp.views.map((v) => [Math.round(v.panX * 100) / 100, Math.round(v.panY * 100) / 100, Math.round(v.zoom * 1000) / 1000]));
    const beforePan = panSnap();
    const beforeC1 = sp1.cursor.slice();
    const beforeC3 = sp3.cursor.slice();
    // Move crosshair in V2 axial view (simulating clicking and dragging in V2 axial)
    regSetCursor(sp2, [22, 10, sp2.cursor[2]], { fromView: v2Ax });
    await settle();
    const afterPan = panSnap();
    expect(
      JSON.stringify(beforePan) === JSON.stringify(afterPan),
      `[1.2 item 1] moving V2 crosshair with linkZoom=true, linkCross=false leaves ALL views' pan & zoom untouched (before=${JSON.stringify(beforePan)} after=${JSON.stringify(afterPan)})`,
    );
    expect(sp1.cursor.join(",") === beforeC1.join(",") && sp3.cursor.join(",") === beforeC3.join(","), "[1.2 item 1] other columns' crosshairs do not move when linkCross=false");
    // Also verify panning V2 axial view does NOT pan V1 or V3 when linkCross=false
    const v1AxPanBefore = [v1Ax.panX, v1Ax.panY];
    const v2AxPanBefore = [v2Ax.panX, v2Ax.panY];
    panViewBy(v2Ax, 25, -15);
    await settle();
    expect(Math.abs(v2Ax.panX - v2AxPanBefore[0] - 25) < 1e-6, "[1.2 item 1] setup: the pan moved #2's axial view by 25 px");
    expect(
      Math.abs(v1Ax.panX - v1AxPanBefore[0]) < 1e-6 && Math.abs(v1Ax.panY - v1AxPanBefore[1]) < 1e-6,
      "[1.2 item 1] panning V2 with linkCross=false does not pan V1",
    );
    // Restore linkCross = true
    regUI.linkCross = true;

    // ---- Item 8: selectable Register rows (Axial only, Axial+Coronal, refuse 0 rows, back to 3) ----
    regUI.enabledRows = [false, false, true]; // Axial only
    regBuild(true);
    await settle();
    expect($$("#regCols .dp-reg-col:first-child .dp-reg-cell").length === 1 && $("#regCols .dp-reg-col:first-child .dp-reg-plane").textContent === "Axial", "[1.2 item 8] Register can show Axial row only");
    regUI.enabledRows = [false, true, true]; // Axial + Coronal
    regBuild(true);
    await settle();
    expect($$("#regCols .dp-reg-col:first-child .dp-reg-cell").length === 2, "[1.2 item 8] Register can show any 2 planes (Axial + Coronal)");
    // Attempt to uncheck last plane via checkbox handler
    regUI.enabledRows = [false, false, true];
    regBuild(true);
    await settle();
    const axChk = $("#regBar input[data-reg-plane='2']");
    expect(!!axChk && axChk.checked, "[1.2 item 8] Axial plane checkbox exists and is checked");
    if (axChk) {
      axChk.checked = false;
      axChk.dispatchEvent(new Event("change", { bubbles: true }));
      await frame();
      expect(axChk.checked && regActiveRows().length === 1, "[1.2 item 8] unchecking the last remaining plane is refused");
    }
    regUI.enabledRows = [true, true, true];
    regBuild(true);
    await settle();
    expect($$("#regCols .dp-reg-col:first-child .dp-reg-cell").length === 3, "[1.2 item 8] re-enabling all 3 planes restores 3 rows");

    // ---- Item 9, the bottom strip: no message, hint or readout lies on a picture ----
    // pics(): the rectangles (window px) of the pictures drawn now: the canvases of the 2 x 2 views (Display) or of
    // the Register columns; canvases of 4 px or less (not drawn) are left out.
    const pics = () => $$("#viewGrid canvas, #regCols canvas").map((c) => c.getBoundingClientRect()).filter((r) => r.width > 4 && r.height > 4);
    // two rectangles overlap by more than half a pixel in both directions
    const meets = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
    // the pictures that element el lies on (none when el is not drawn)
    const onPics = (el) => {
      if (!el || !el.getClientRects().length) return [];
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return [];
      return pics().filter((p) => meets(r, p));
    };
    // the box goes away now (the 8 s of an action message would reach into the next checks)
    const hideToastNow = () => {
      clearTimeout(tb._timer);
      tb.classList.remove("dp-toast-active", "dp-toast-has-act");
      document.body.classList.remove("dp-toast-shown");
      tb.style.opacity = "0";
      tb.style.pointerEvents = "none";
      tb.textContent = "";
    };
    const LONG_MSG = "A long status message that needs more than one line in the strip: ".repeat(6);
    const STRIP_MSGS = [
      ["short", "Short status", {}],
      ["long", LONG_MSG, {}],
      ["action", LONG_MSG, { action: { label: "A long action button label", run: () => {} } }],
    ];
    async function stripCheck(where) {
      const n = pics().length;
      expect(n > 0, `[1.2 item 9 strip] ${where}: setup: ${n} pictures are drawn`);
      const mouse = document.body.classList.contains("dp-mouse");
      for (const [name, msg, opts] of STRIP_MSGS) {
        showToast(msg, opts);
        await frame();
        const r = tb.getBoundingClientRect();
        const hit = onPics(tb);
        expect(r.width > 0 && r.height > 0 && hit.length === 0, `[1.2 item 9 strip] ${where}: the ${name} message box (${r.left.toFixed(0)},${r.top.toFixed(0)} ${r.width.toFixed(0)}x${r.height.toFixed(0)}) lies on none of the ${n} pictures (on ${hit.length})`);
        if (mouse) {
          // Mouse layout: the box ends 8 px before the readout pill (placeToastBox, js/01e_ui.js)
          const ro = $("#dpReadout");
          const roR = ro && ro.getClientRects().length ? ro.getBoundingClientRect() : null;
          expect(!roR || roR.width < 1 || r.right <= roR.left - 7, `[1.2 item 9 strip] ${where}: the ${name} message box ends before the readout (box right ${r.right.toFixed(0)}, readout left ${roR ? roR.left.toFixed(0) : "not drawn"})`);
        }
      }
      hideToastNow();
      await frame();
      if (mouse) {
        for (const id of ["dpHint", "dpReadout"]) {
          const el = $("#" + id);
          const drawn = !!el && el.getClientRects().length > 0;
          expect(onPics(el).length === 0, `[1.2 item 9 strip] ${where}: #${id} (${drawn ? "drawn" : "not drawn"}) lies on no picture`);
        }
      }
    }
    // Mouse layout (this suite's default in desktop Chrome): Register columns now, then Display
    const presetBefore = ui50.preset;
    await stripCheck(`Register columns, ${presetBefore} layout`);
    setWorkspaceMode("display");
    await settle();
    await stripCheck(`Display, ${presetBefore} layout`);
    // the other layout, the same two places
    const presetOther = presetBefore === "mouse" ? "touch" : "mouse";
    applyLayoutPreset(presetOther);
    await settle();
    await stripCheck(`Display, ${presetOther} layout`);
    setWorkspaceMode("register");
    await settle();
    await stripCheck(`Register columns, ${presetOther} layout`);
    applyLayoutPreset(presetBefore);
    await settle();
    expect(ui50.preset === presetBefore && regUI.layout === "columns", `[1.2 item 9 strip] setup: back to the ${presetBefore} layout (${ui50.preset}), Register columns (${regUI.layout})`);

    // ---- Item 3 & Audit Bug B: Apply style from volume #3 (non-dispLayer) to ALL volumes including #1 (dispLayer) ----
    setDispLayer(V1);
    await settle();
    expect(dispLayer === V1, "[1.2 item 3] setup: dispLayer is #1 (signed_vol1)");
    // Edit #3 (signed_vol3, range [-5, 5]) to Jet, [-1, 1], custom under/over/NaN colours
    regSetDisp(V3, {
      lutName: "jet",
      lutInvert: false,
      lutMin: regRealToDisp(V3, -1),
      lutMax: regRealToDisp(V3, 1),
      underMode: "color",
      under: false,
      underColor: "#112233",
      overMode: "color",
      over: false,
      overColor: "#445566",
      nanMode: "color",
      nanColor: "#ff00aa",
    });
    await settle();
    // Apply #3's style to all volumes ("Same numbers")
    dpcUseColoursForAll("numbers", V3);
    await settle();
    for (const L of [V1, V2, V3]) {
      const d = layerDisp(L);
      const rLo = regDispToReal(L, d.lutMin);
      const rHi = regDispToReal(L, d.lutMax);
      expect(
        d.lutName === "jet" && Math.abs(rLo - -1) < 1e-3 && Math.abs(rHi - 1) < 1e-3 && d.underMode === "color" && d.underColor === "#112233" && d.overMode === "color" && d.overColor === "#445566" && d.nanMode === "color" && d.nanColor === "#ff00aa",
        `[1.2 item 3] #${layerSlot(L)} ${L.name} matches #3 style: lut=${d.lutName}, range=[${rLo.toFixed(3)}, ${rHi.toFixed(3)}], under=${d.underMode}/${d.underColor}, over=${d.overMode}/${d.overColor}, nan=${d.nanMode}/${d.nanColor}`,
      );
    }
    // Verify live state.* (for dispLayer V1) ALSO synced immediately!
    expect(
      state.lutName === "jet" && Math.abs(regDispToReal(V1, state.lutMin) - -1) < 1e-3 && Math.abs(regDispToReal(V1, state.lutMax) - 1) < 1e-3 && state.underColor === "#112233",
      "[1.2 item 3] live state.* of dispLayer (#1) synced immediately when applying from #3",
    );
    // Test applying from #2 to #1 and #3 as well (magma, [-0.5, 0.5])
    regSetDisp(V2, { lutName: "magma", lutMin: regRealToDisp(V2, -0.5), lutMax: regRealToDisp(V2, 0.5) });
    dpcUseColoursForAll("numbers", V2);
    await settle();
    expect(
      layerDisp(V1).lutName === "magma" && layerDisp(V3).lutName === "magma" && Math.abs(regDispToReal(V1, layerDisp(V1).lutMax) - 0.5) < 1e-3 && Math.abs(regDispToReal(V3, layerDisp(V3).lutMin) - -0.5) < 1e-3,
      "[1.2 item 3] applying from #2 (magma, [-0.5, 0.5]) updates #1 and #3 accurately",
    );
    // Audit Bug B: Register card rejects min >= max
    regOpenCard(V3, $(`[data-reg-cbar="${V3.id}"]`));
    await frame();
    const minInp = $(`[data-reg-card="${V3.id}"] [data-pop-min]`);
    const prevV3Min = layerDisp(V3).lutMin;
    expect(!!minInp, "[1.2 audit B] setup: the Register colour card of #3 has a Mmin box");
    if (minInp) {
      minInp.value = "99";
      minInp.dispatchEvent(new Event("change", { bubbles: true }));
      await frame();
      expect(Math.abs(layerDisp(V3).lutMin - prevV3Min) < 1e-6, "[1.2 audit B] Register card refuses typing min >= max");
    }
    // Item 3 through the UI: the same "Same numbers" button a user clicks on #3's Register card
    // (viridis, [-2, 2] real units) must carry #3's map and range to #1 and #2.
    regSetDisp(V3, { lutName: "viridis", lutMin: regRealToDisp(V3, -2), lutMax: regRealToDisp(V3, 2) });
    await frame();
    const sameNumbersBtn = $(`[data-reg-card="${V3.id}"] [data-card-all="numbers"]`);
    expect(!!sameNumbersBtn, "[1.2 item 3] #3's Register colour card shows the 'Same numbers' button");
    if (sameNumbersBtn) {
      sameNumbersBtn.click();
      await settle();
      for (const L of [V1, V2]) {
        const d = layerDisp(L);
        const rLo = regDispToReal(L, d.lutMin);
        const rHi = regDispToReal(L, d.lutMax);
        expect(
          d.lutName === "viridis" && Math.abs(rLo - -2) < 1e-3 && Math.abs(rHi - 2) < 1e-3,
          `[1.2 item 3] clicking 'Same numbers' on #3's card gives #${layerSlot(L)} viridis [-2, 2] (got ${d.lutName} [${rLo.toFixed(3)}, ${rHi.toFixed(3)}])`,
        );
      }
    }
    // Verify explicit < Mmin, > Mmax, NaN controls exist on Register colour card (Item 7)
    expect(
      !!$(`[data-reg-card="${V3.id}"] [data-pop-under-mode]`) && !!$(`[data-reg-card="${V3.id}"] [data-pop-over-mode]`) && !!$(`[data-reg-card="${V3.id}"] [data-pop-nan-mode]`),
      "[1.2 item 7] Register colour card exposes < Mmin, > Mmax, and NaN mode + colour controls directly",
    );
    regClosePop();

    // ---- Items 4, 5, 7 & Audit Bugs A, C: NaN transparency/colouring, out-of-range colours, narrow range, signed Auto ----
    setWorkspaceMode("display");
    await settle();
    await openFiles([{ file: await td12("nan_signed.nii.gz"), role: "volume", mode: "full" }], { replace: true });
    await settle();
    const NL = layers[0];
    const nv = exp.nan_signed.nan_voxel;
    const nanVal = layerValueAt(NL, nv[0], nv[1], nv[2]);
    expect(Number.isNaN(nanVal) && layerRealText(NL, nanVal) === "NaN", `[1.2 item 4] Float32 NaN voxel reads as NaN (${layerRealText(NL, nanVal)})`);

    // Check rendered pixel at NaN voxel [7, 7, 7]: transparent by default -> matches slice background!
    // Place cursor at [0, 0, z] on the target axial slice so the crosshair line never sits on top of the sampled voxel.
    setCursor([0, 0, nv[2]]);
    // Set LUT to jet and Mmin=-1, Mmax=1 so lut[0] is dark blue (0,0,128), distinct from black background (0,0,0)!
    changeLUT("jet", false);
    state.lutMin = regRealToDisp(NL, -1);
    state.lutMax = regRealToDisp(NL, 1);
    setRangeColorMode("under", "clamp");
    setRangeColorMode("over", "clamp");
    setRangeColorMode("nan", "transparent");
    refreshAllViews();
    await settle();
    const bgPx = pixelAtVoxel(views[2], nv);
    const emptyRgb = [BG_PIXEL & 255, (BG_PIXEL >>> 8) & 255, (BG_PIXEL >>> 16) & 255];
    expect(
      Math.abs(bgPx[0] - emptyRgb[0]) <= 2 && Math.abs(bgPx[1] - emptyRgb[1]) <= 2 && Math.abs(bgPx[2] - emptyRgb[2]) <= 2,
      `[1.2 item 4] NaN voxel renders transparent (matches BG_PIXEL ${emptyRgb.join(",")}, not jet lut[0] blue): rgb=${bgPx.slice(0, 3)}`,
    );

    // Map NaN to custom magenta #ff00aa (Item 5)
    setRangeColorHex("nan", "#ff00aa");
    await settle();
    const nanColPx = pixelAtVoxel(views[2], nv);
    expect(Math.abs(nanColPx[0] - 255) <= 2 && nanColPx[1] <= 2 && Math.abs(nanColPx[2] - 170) <= 2, `[1.2 item 5] NaN custom colour #ff00aa renders exact pixel rgb=${nanColPx.slice(0, 3)}`);

    // Map < Mmin to #00ff00 and > Mmax to #0000ff (Item 7)
    setRangeColorHex("under", "#00ff00");
    setRangeColorHex("over", "#0000ff");
    setCursor([0, 0, exp.nan_signed.neg_voxel[2]]);
    await settle();
    const underPx = pixelAtVoxel(views[2], exp.nan_signed.neg_voxel);
    expect(underPx[0] <= 2 && Math.abs(underPx[1] - 255) <= 2 && underPx[2] <= 2, `[1.2 item 7] < Mmin custom colour #00ff00 renders exact pixel rgb=${underPx.slice(0, 3)}`);
    setCursor([0, 0, exp.nan_signed.pos_voxel[2]]);
    await settle();
    const overPx = pixelAtVoxel(views[2], exp.nan_signed.pos_voxel);
    expect(overPx[0] <= 2 && overPx[1] <= 2 && Math.abs(overPx[2] - 255) <= 2, `[1.2 item 7] > Mmax custom colour #0000ff renders exact pixel rgb=${overPx.slice(0, 3)}`);

    // Check Display Colour panel exposes explicit < Mmin, > Mmax, NaN controls
    expect(!!$("#selUnderMode") && !!$("#colUnderColor") && !!$("#selOverMode") && !!$("#colOverColor") && !!$("#selNanMode") && !!$("#colNanColor"), "[1.2 item 7] Display Colour panel exposes < Mmin, > Mmax, and NaN controls");

    // Audit Bug A: narrow range [0, 0.002] (display width < 1.0 on [-1.5, 1.5] span!) must NOT clamp to lo+1
    state.lutMin = regRealToDisp(NL, 0.0);
    state.lutMax = regRealToDisp(NL, 0.002); // narrow_voxel has +0.005 > 0.002 -> must hit overColor #0000ff!
    setCursor([0, 0, exp.nan_signed.narrow_voxel[2]]);
    refreshAllViews();
    await settle();
    const narPx = pixelAtVoxel(views[2], exp.nan_signed.narrow_voxel);
    expect(narPx[0] <= 2 && narPx[1] <= 2 && Math.abs(narPx[2] - 255) <= 2, `[1.2 audit A] narrow window [0, 0.002] preserves exact upper bound (+0.005 renders > Mmax blue rgb=${narPx.slice(0, 3)})`);

    // Audit Bug C: signed-map Auto 2-98% includes negative values (not skipped at display <= 1)
    histogramStale = true;
    autoRangeLUT();
    await frame();
    expect(regDispToReal(NL, state.lutMin) < -0.5 && regDispToReal(NL, state.lutMax) > 0.5, `[1.2 audit C] Auto 2-98% on signed [-1.5, 1.5] volume spans negative and positive values ([${regDispToReal(NL, state.lutMin).toFixed(2)}, ${regDispToReal(NL, state.lutMax).toFixed(2)}])`);

    // 8-bit compact NaN support (nanMask)
    await openFiles([{ file: await td12("nan_signed.nii.gz"), role: "volume", mode: "compact" }], { replace: true });
    await settle();
    const NL8 = layers[0];
    expect(!!NL8.nanMask && Number.isNaN(layerValueAt(NL8, nv[0], nv[1], nv[2])) && layerRealText(NL8, layerValueAt(NL8, nv[0], nv[1], nv[2])) === "NaN", "[1.2 item 4] 8-bit compact mode preserves NaN voxels via nanMask");

    // ---- Item 6: Volume Calculator (parser, threshold mask, multiply, scalar, minccalc A[i], grid guard) ----
    await openFiles(
      [
        { file: await td12("signed_vol1.nii.gz"), role: "volume", mode: "full" },
        { file: await td12("signed_vol2.nii.gz"), role: "volume", mode: "full" },
        { file: await td12("qfdr_map.nii.gz"), role: "volume", mode: "full" },
      ],
      { replace: true },
    );
    await settle();

    // 6a. Threshold mask v3 < 0.05 -> Volume #4 as label map with exact 216 voxels
    const maskRes = await volCalcEvaluateAndAdd({ expr: "v3 < 0.05", outName: "qfdr_lt_0p05.nii.gz", outRole: "labels", saveToDisk: false });
    await settle();
    expect(
      layers.length === 4 && maskRes.layer.kind === "labels" && maskRes.nonzeroCount === exp.qfdr_map.lt_005_count,
      `[1.2 item 6] threshold mask v3 < 0.05 created #4 with exact ${maskRes.nonzeroCount} voxels (expected ${exp.qfdr_map.lt_005_count})`,
    );

    // 6b. Two-volume multiply: v1 * v4 (volume x mask) -> #5
    const mulRes = await volCalcEvaluateAndAdd({ expr: "v1 * v4", outName: "vol1_masked.nii.gz", outRole: "volume", saveToDisk: false });
    await settle();
    const sv = exp.qfdr_map.sig_voxel;
    const nsv = exp.qfdr_map.nonsig_voxel;
    const origV1Sig = regDispToReal(layers[0], layerValueAt(layers[0], sv[0], sv[1], sv[2]));
    const maskedSig = regDispToReal(mulRes.layer, layerValueAt(mulRes.layer, sv[0], sv[1], sv[2]));
    const maskedNonSig = regDispToReal(mulRes.layer, layerValueAt(mulRes.layer, nsv[0], nsv[1], nsv[2]));
    expect(
      Math.abs(maskedSig - origV1Sig) < 1e-3 && Math.abs(maskedNonSig) < 1e-4,
      `[1.2 item 6] v1 * v4 preserves signal (${maskedSig.toFixed(3)} ≈ ${origV1Sig.toFixed(3)}) and zeroes outside (${maskedNonSig.toFixed(4)})`,
    );

    // 6c. Scalar arithmetic: v1 * 2 + 1 -> #6
    const scRes = await volCalcEvaluateAndAdd({ expr: "v1 * 2 + 1", outName: "vol1_scaled.nii.gz", outRole: "volume", saveToDisk: false });
    await settle();
    const pv = exp.signed_vol1.probe_voxel;
    const scVal = regDispToReal(scRes.layer, layerValueAt(scRes.layer, pv[0], pv[1], pv[2]));
    const expSc = exp.signed_vol1.probe_value * 2 + 1;
    expect(Math.abs(scVal - expSc) < 1e-3, `[1.2 item 6] scalar math v1 * 2 + 1 = ${scVal.toFixed(3)} (expected ${expSc.toFixed(3)})`);

    // 6d. minccalc A[i] syntax + NaN masking: (A[2] < 0.05) ? A[0] : NaN -> #7
    const mcRes = await volCalcEvaluateAndAdd({ expr: "(A[2] < 0.05) ? A[0] : NaN", outName: "vol1_sig_nan.nii.gz", outRole: "volume", saveToDisk: false });
    await settle();
    const totalVox = exp.dims[0] * exp.dims[1] * exp.dims[2];
    expect(
      mcRes.nanCount === totalVox - exp.qfdr_map.lt_005_count && Number.isNaN(layerValueAt(mcRes.layer, nsv[0], nsv[1], nsv[2])),
      `[1.2 item 6] minccalc (A[2] < 0.05) ? A[0] : NaN produced exact ${mcRes.nanCount} NaN voxels`,
    );

    // 6e. Calculator modal UI open + guided expression sync
    openVolCalcModal();
    await frame();
    expect(!$("#volCalcModal").classList.contains("hidden") && $("#vcExprInput").value.includes("<"), "[1.2 item 6] Volume Calculator modal opens with synced guided formula");
    // The second value ("to") of Threshold / Mask shows only for the condition "between": its label has
    // class .hidden otherwise, and `.dp-vc-row label { display: flex }` must not override it (seen in
    // the 2026-11-22 00:43 calc screenshot before the CSS fix `.dp-vc-row label.hidden`).
    const hiShown = () => getComputedStyle($("#vcMaskHiWrap")).display !== "none";
    const opSel = $("#vcMaskOp");
    opSel.value = "<";
    opSel.dispatchEvent(new Event("change", { bubbles: true }));
    await frame();
    const hiWithLess = hiShown();
    opSel.value = "between";
    opSel.dispatchEvent(new Event("change", { bubbles: true }));
    await frame();
    const hiWithBetween = hiShown();
    opSel.value = "<";
    opSel.dispatchEvent(new Event("change", { bubbles: true }));
    await frame();
    expect(!hiWithLess && hiWithBetween, `[1.2 item 6] Threshold "to" field hidden for "<" (shown: ${hiWithLess}) and shown for "between" (shown: ${hiWithBetween})`);
    closeModal("volCalcModal");

    // 6f. Grid mismatch refusal: open rA.nii.gz (different grid) and try combining v1 + v8
    await openFiles([{ file: await td("rA.nii.gz"), role: "volume", mode: "full" }], { replace: false });
    await settle();
    let mismatchCaught = false;
    try {
      await volCalcEvaluateAndAdd({ expr: `v1 + v${layers.length}`, outName: "bad_grid.nii.gz", outRole: "volume", saveToDisk: false });
    } catch (err) {
      mismatchCaught = /Grid mismatch/i.test(err.message);
    }
    expect(mismatchCaught, "[1.2 item 6] Volume Calculator refuses combining mismatched voxel grids");

    // 6g. MINC float32 NaN round-trip check (export nan_signed via MARVIN's MINC writer and re-open)
    {
      await openFiles([{ file: await td12("nan_signed.nii.gz"), role: "volume", mode: "full" }], { replace: true });
      await settle();
      const mncBlob = await specToBlob(volumeLayerSpec(layers[0]), "mnc", false);
      const mncFile = new File([mncBlob], "nan_roundtrip.mnc");
      await openFiles([{ file: mncFile, role: "volume", mode: "full" }], { replace: true });
      await settle();
      const LM = layers[0];
      const mVal = layerValueAt(LM, nv[0], nv[1], nv[2]);
      expect(Number.isNaN(mVal) && layerRealText(LM, mVal) === "NaN", `[1.2 item 4] MINC float32 NaN round-trip reads as NaN (${layerRealText(LM, mVal)})`);
    }

    // 6h. MINC files written by other software (minc-toolkit + h5py in mkdata12.py, checked there with
    // nibabel), so MARVIN's own MINC writer is not involved: MINC 2 (HDF5) and MINC 1 (netCDF) readers.
    // Counts every NaN voxel of the layer (Float32 data, or the 1-bit nanMask of 8-bit mode), and reads
    // four voxels; the narrow voxel [16, 16, 22] is off the diagonal, so a swapped axis order would show.
    const countLayerNaN = (L) => {
      let n = 0;
      const D = L.data,
        nm = L.nanMask;
      for (let idx = 0; idx < D.length; idx++) if ((nm && nm[idx >> 3] & (1 << (idx & 7))) || Number.isNaN(D[idx])) n++;
      return n;
    };
    const realAt = (L, ijk) => regDispToReal(L, layerValueAt(L, ijk[0], ijk[1], ijk[2]));
    const mincNames = exp.minc_files || [];
    expect(mincNames.length === 4, `[1.2 item 4] mkdata12.py wrote 4 MINC test files (${mincNames.join(", ")})`);
    for (const name of mincNames.filter((n) => n.startsWith("nan_signed"))) {
      await openFiles([{ file: await td12(name), role: "volume", mode: "full" }], { replace: true });
      await settle();
      const LF = layers[0];
      const e = exp.nan_signed;
      const nNaN = countLayerNaN(LF);
      const vals = [realAt(LF, e.nan_voxel), realAt(LF, e.neg_voxel), realAt(LF, e.pos_voxel), realAt(LF, e.narrow_voxel)];
      expect(
        nNaN === e.nan_count &&
          Number.isNaN(vals[0]) &&
          Math.abs(vals[1] - e.neg_value) < 1e-4 &&
          Math.abs(vals[2] - e.pos_value) < 1e-4 &&
          Math.abs(vals[3] - e.narrow_value) < 1e-5,
        `[1.2 item 4] ${name}: ${nNaN} NaN voxels (expected ${e.nan_count}); NaN, -1.5, +1.5, 0.005 at the probe voxels (got ${vals.map((v) => (Number.isNaN(v) ? "NaN" : v.toFixed(4))).join(", ")})`,
      );
    }
    for (const name of mincNames.filter((n) => n.startsWith("qfdr_map"))) {
      await openFiles([{ file: await td12(name), role: "volume", mode: "full" }], { replace: true });
      await settle();
      const LF = layers[0];
      const e = exp.qfdr_map;
      const nNaN = countLayerNaN(LF);
      const sig = realAt(LF, e.sig_voxel);
      expect(
        nNaN === e.nan_count && Number.isNaN(realAt(LF, e.nan_voxel)) && Math.abs(sig - 0.01) < 1e-5,
        `[1.2 item 4] ${name}: ${nNaN} NaN voxels (expected ${e.nan_count}); q = ${sig.toFixed(4)} in the significant cluster`,
      );
    }

    out("v12 complete");
  };

  // Synthetic-only visual verification states (uses ONLY testdata/v12 synthetic cubes; zero participant data).
  T.v12shot = async (which) => {
    // Screenshots for the 1.2 report. Synthetic cubes from testdata/v12 only (no participant data).
    if (which === "register_dark") {
      // Item 3 + item 8 in Register columns: three signed volumes, two planes (Coronal + Axial),
      // #3 styled (Jet [-1, 1], blue below, red above) and copied to #1 and #2 with its card's "Same numbers".
      await openFiles(
        [
          { file: await td12("signed_vol1.nii.gz"), role: "volume", mode: "full" },
          { file: await td12("signed_vol2.nii.gz"), role: "volume", mode: "full" },
          { file: await td12("signed_vol3.nii.gz"), role: "volume", mode: "full" },
        ],
        { replace: true },
      );
    } else {
      await openFiles(
        [
          { file: await td12("nan_signed.nii.gz"), role: "volume", mode: "full" },
          { file: await td12("signed_vol2.nii.gz"), role: "volume", mode: "full" },
          { file: await td12("qfdr_map.nii.gz"), role: "volume", mode: "full" },
        ],
        { replace: true },
      );
    }
    await settle();
    setSetting("theme", /_light$/.test(which) ? "light" : "dark");
    await frame();
    if (which === "display_dark" || which === "display_light") {
      // Items 4, 5, 7: #1 (nan_signed) in Jet [-1, 1], blue below Mmin, red above Mmax, NaN in magenta.
      // #2 and #3 are hidden so #1 is what the views show. The cursor puts one cube in each view:
      // Sagittal x = 7 cuts the NaN cube, Coronal y = 15 the -1.5 cube, Axial z = 23 the +1.5 cube.
      setWorkspaceMode("display");
      dpcApplyPreset("everything", "both");
      const L1 = layers[0];
      selectLayer(L1);
      setLayerVisible(layers[1], false);
      setLayerVisible(layers[2], false);
      changeLUT("jet", false);
      state.lutMin = regRealToDisp(L1, -1);
      state.lutMax = regRealToDisp(L1, 1);
      setRangeColorHex("under", "#1d4ed8");
      setRangeColorHex("over", "#dc2626");
      setRangeColorHex("nan", "#c026d3");
      setRangeColorMode("nan", "color");
      setCursor([7, 15, 23]);
      refreshAllViews();
      await settle();
      // the real "Same numbers" action, so the status box shows the message a user sees
      dpcUseColoursForAll("numbers", L1);
      await settle();
      const lb = $("#leftBar");
      const cv = $("#sec_vis");
      if (lb && cv) lb.scrollTop = Math.max(0, cv.offsetTop - 8);
    } else if (which === "register_dark") {
      setWorkspaceMode("register");
      setRegisterLayout("columns");
      dpcApplyPreset("minimal", "both");
      regUI.enabledRows = [false, true, true]; // Coronal + Axial
      regBuild(true);
      await settle();
      const L3 = layers[2];
      regSetDisp(L3, {
        lutName: "jet",
        lutInvert: false,
        lutMin: regRealToDisp(L3, -1),
        lutMax: regRealToDisp(L3, 1),
        underMode: "color",
        under: false,
        underColor: "#1d4ed8",
        overMode: "color",
        over: false,
        overColor: "#dc2626",
      });
      await settle();
      regOpenCard(L3, $(`[data-reg-cbar="${L3.id}"]`));
      await settle();
      const btn = $(`[data-reg-card="${L3.id}"] [data-card-all="numbers"]`);
      if (btn) btn.click();
      await settle();
    } else if (which === "calc_dark") {
      setWorkspaceMode("display");
      dpcApplyPreset("minimal", "both");
      await settle();
      openVolCalcModal();
      const mv = $("#vcMaskVol");
      if (mv) {
        mv.value = "3";
        mv.dispatchEvent(new Event("change", { bubbles: true }));
      }
      await settle();
    }
  };

  // End-to-end launcher POST /api/save (item 6): the page is test.html?launcher=dp-test-launcher-key-v12, whose
  // launcher (serve.py launcher12_state) serves testout/v12_qfdr_map.nii.gz, a fresh copy of
  // testdata/v12/qfdr_map.nii.gz, with --root testout/. The mask is saved next to it, as
  // testout/qfdr_sig_mask.nii.gz; run_all_offline.sh then reads that file with nibabel (216 ones,
  // same affine as the map). The first save passes overwrite=1, so a mask left by an earlier run is
  // replaced instead of failing; the second save (overwrite=0) must then be refused with 409.
  // `T.v12save("intensity")` (hash v12save=intensity) also saves an intensity result with NaN, v1 * 2, as .mnc and
  // as .nii.gz. run_all_offline.sh runs it on the MINC 2 map (page test.html?launcher=<key>&v12src=qfdr_map.mnc,
  // folder testout/v12save_minc_source/, see serve.py LAUNCHER12_SOURCES) and checks the 4 files with nibabel; the
  // NIfTI run keeps its two files in testout/.
  T.v12save = async (mode) => {
    // the numbers mkdata12.py wrote with the volumes (qfdr_map.lt_005_count = 216 voxels below 0.05)
    const exp = await (await fetch("/testdata/v12/v12_expected.json", { cache: "no-store" })).json();
    const expectedMaskCount = exp.qfdr_map.lt_005_count;
    if (launcherUI.ready) await Promise.race([launcherUI.ready, sleep(30000)]);
    await settle();
    expect(launcherUI.state === "on" && launcherUI.save === true && layers.length === 1, `[1.2 save e2e] launcher connected with save=true and ${layers.length} layer(s)`);
    const res = await volCalcEvaluateAndAdd({
      expr: "v1 < 0.05",
      outName: "qfdr_sig_mask.nii.gz",
      outRole: "labels",
      saveToDisk: true,
      overwrite: true,
    });
    expect(
      volCalcParentDir(res.savedPath) === volCalcParentDir(launcherUI.files[0].path) && /[\\/]qfdr_sig_mask\.nii\.gz$/.test(res.savedPath) && !res.downloaded && res.nonzeroCount === expectedMaskCount,
      `[1.2 save e2e] saved the mask through the launcher to ${res.savedPath} (${res.nonzeroCount} non-zero voxels, expected ${expectedMaskCount})`,
    );
    // Second save without overwrite must fail cleanly (409)
    let conflict = false;
    try {
      await volCalcEvaluateAndAdd({ expr: "v1 < 0.05", outName: "qfdr_sig_mask.nii.gz", outRole: "labels", saveToDisk: true, overwrite: false });
    } catch (err) {
      conflict = /409|exist/i.test(err.message);
    }
    expect(conflict, "[1.2 save e2e] second save without overwrite refuses clobbering existing file (409)");
    if (mode === "intensity") {
      // An intensity result keeps NaN where the map is NaN (21,232 voxels) and holds 2 q elsewhere.
      for (const outName of ["qfdr_times2.mnc", "qfdr_times2.nii.gz"]) {
        const r = await volCalcEvaluateAndAdd({ expr: "v1 * 2", outName, outRole: "volume", saveToDisk: true, overwrite: true });
        expect(
          volCalcParentDir(r.savedPath) === volCalcParentDir(launcherUI.files[0].path) && !r.downloaded && r.nanCount === exp.qfdr_map.nan_count,
          `[1.2 save e2e] saved the intensity result ${outName} to ${r.savedPath} (${r.nanCount} NaN voxels, expected ${exp.qfdr_map.nan_count})`,
        );
      }
    }
    out("v12save complete");
  };
})();
