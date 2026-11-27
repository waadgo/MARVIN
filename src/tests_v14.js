// =================================================================================================
// MARVIN 1.4 offline browser test suite (DOC_LEVEL=ULTRA)
// =================================================================================================
//
// PURPOSE:
//   End-to-end browser verification of every MARVIN 1.4 feature using ONLY synthetic test volumes
//   served from `/td/` (`rA.nii.gz`, `rB.nii.gz`, `rC.nii.gz`, `ref.nii.gz`, `mov.nii.gz`,
//   `mov_labels.nii.gz`, `mov_labels.lut.txt`, `r_landmarks.json`) — never participant data.
//
// ENTRY POINTS (URL hash):
//   #v14            Standalone browser suite covering:
//                     1. Unambiguous extension-preserving registration filenames (N1 A)
//                     2. Multi-volume collapsible Registration cards + pair-scoped landmarks (N2 A),
//                        1-click Copy points helper, chain note, cycle check, shared-moving Draft/Applied
//                     3. Non-overlapping yellow failed-checkpoint warning stack (#historyWarnBar),
//                        explicit Close (×) button, re-pop on every failed checkpoint attempt
//                     4. Selectable & copyable paths (`user-select: text`), SVG toast Copy button
//                        preserving `#toastBanner.textContent`, recentSavedPaths in Versions modal
//                     5. Global view-only foreground/background render mask (40_viewmask.js) with
//                        mask eye OFF, non-destructive verification, auto-contrast orientation letters,
//                        Register + Merged + PNG export consistency
//                     6. Overhauled theme-independent high-DPI PNG saving (41_pngexport.js): exact
//                        uniform 2x vs 4x scaling, flush tiles (0 px gap), dark vs light PNG theme
//                        independent of app theme, colorbars + optional histogram + bottom paths/mix
//                     7. Independent draggable Register LABEL columns (⠿ grip drag, independent
//                        transform L.T, independent underlay volume selector)
//                     8. Multi-volume Register Merged view (Mix… popover, 3-volume Blend, 3-volume
//                        Toggle/Flicker cycling 1/3..3/3, 3-volume Checkerboard)
//   #v14save        Launcher-connected end-to-end history suite
//                   (`test.html?launcher=dp-test-launcher-key-v14&fresh=1`):
//                     - Automatic /api/history_probe + real disk checkpoints in testout/v14_history/
//                     - Discovery (/api/history_discover) & clean restore (/api/history_read)
//                     - Read-only folder failure triggering non-overlapping yellow #historyWarnBar
//                     - Launcher-backed automatic segmentation history folder
//   #v14shot=<name> Synthetic visual-inspection scenes (`ex6_register`, `warnbar`, `viewmask_white`,
//                   `labdrag_merged3`, `pngmodal`, `png_exports`) for screenshot & PNG review.
//
// DEPENDENCIES:
//   Loaded into `test.html` by `src/mktest.py` after `dist.html` and `tests.js`. Uses the test
//   harness `window.V4TESTS` and `window.__T` (`out`, `expect`, `waitFor`).
// =================================================================================================

// Wrap the suite in an immediately invoked function expression (IIFE) so local test helpers do not
// pollute the global `window` namespace.
(function () {
  // `T` holds every named hash test (`#v14` calls `T.v14`, `#v14save` calls `T.v14save`, etc.).
  const T = window.V4TESTS;
  // `H` returns the test harness API installed by `tests.js` (`out`, `expect`, `waitFor`).
  const H = () => window.__T;
  // `out` appends a diagnostic line to the test log posted to `serve.py`.
  const out = (s) => H().out(s);
  // `expect` records a PASS/FAIL assertion with a human-readable message.
  const expect = (c, w) => H().expect(!!c, w);
  // `sleep` returns a Promise that resolves after `ms` milliseconds.
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // `frame` waits for two browser animation frames so canvas draws and layout reflows complete.
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  // `settle` combines animation frames and a short timer so throttled panels finish rendering.
  const settle = async () => {
    await frame();
    await sleep(220);
    await frame();
  };
  // `$` and `$$` are concise DOM selectors scoped to the active document.
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  // `rect` returns an element's viewport bounding box (or a zero box when missing).
  const rect = (el) => (el ? el.getBoundingClientRect() : { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });

  // `shown` checks both CSS visibility/display along the ancestor chain and non-zero layout size.
  function shown(el) {
    if (!el || !el.isConnected) return false;
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.visibility === "hidden" || cs.display === "none") return false;
    }
    const r = rect(el);
    return r.width > 0.5 && r.height > 0.5;
  }

  // `td` fetches a synthetic test volume or text file from `/td/<name>` and wraps it as a `File`.
  async function td(name) {
    const r = await fetch(`/td/${encodeURIComponent(name)}`, { cache: "no-store" });
    if (!r.ok) throw new Error(`fetch /td/${name}: ${r.status}`);
    return new File([await r.blob()], name);
  }

  // `upload` posts a synthetic artifact blob (such as a rendered PNG export) to `serve.py`'s
  // `/upload?name=<rel>` endpoint so it lands inside `src/testout/<rel>` for external inspection.
  async function upload(rel, blob) {
    const r = await fetch(`/upload?name=${encodeURIComponent(rel)}`, { method: "POST", body: blob });
    if (!r.ok) throw new Error(`upload ${rel}: ${r.status}`);
    return `testout/${rel}`;
  }

  // `ptr` dispatches a synthetic PointerEvent (mouse) on `el` at viewport coordinates `(x, y)`.
  function ptr(el, type, x, y, o = {}) {
    el.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        pointerId: o.id ?? 14,
        pointerType: o.type || "mouse",
        button: type === "pointermove" ? -1 : 0,
        buttons: type === "pointerup" ? 0 : 1,
        isPrimary: true,
      }),
    );
  }

  // `rgbaOfImg32` unpacks a little-endian ABGR `Uint32` pixel from MARVIN's off-screen `img32`
  // slice buffer into `{ r, g, b, a }` byte components (0..255).
  function rgbaOfImg32(u32) {
    return { r: u32 & 255, g: (u32 >>> 8) & 255, b: (u32 >>> 16) & 255, a: (u32 >>> 24) & 255 };
  }

  // `pxAt` reads the packed `Uint32` pixel at voxel `(i, j, k)` from the axial view of `sp`
  // (when the space is currently at slice `k`), matching MARVIN's vertical Y-flip convention.
  function pxAt(sp, ijk) {
    const v = sp && sp.views && sp.views.find((x) => x.axis === 2);
    if (!v || !v.img32 || sp.cursor[2] !== ijk[2]) return null;
    const d = sp.dims;
    return v.img32[(d[1] - 1 - ijk[1]) * d[0] + ijk[0]] >>> 0;
  }

  // `canvasRgb` reads one `(x, y)` pixel from any HTMLCanvasElement as `[r, g, b, a]`.
  function canvasRgb(canvas, x, y) {
    const ctx = canvas.getContext("2d");
    const cx = Math.max(0, Math.min(canvas.width - 1, Math.round(x)));
    const cy = Math.max(0, Math.min(canvas.height - 1, Math.round(y)));
    return [...ctx.getImageData(cx, cy, 1, 1).data];
  }

  // `arrayChecksum` computes a fast deterministic 32-bit FNV-1a digest over a typed array to
  // prove that view-only operations (such as Global View Mask) never mutate underlying voxel data.
  function arrayChecksum(arr) {
    let h = 2166136261 >>> 0;
    const step = Math.max(1, Math.floor(arr.length / 8000));
    for (let i = 0; i < arr.length; i += step) {
      h ^= Math.round(Number(arr[i]) * 1000) & 0xffffffff;
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  // ===============================================================================================
  // #v14 — Standalone MARVIN 1.4 verification (all 8 core feature groups, 100% synthetic data)
  // ===============================================================================================
  T.v14 = async () => {
    // Clean any residual v1.4 state before starting the suite.
    historyWarnClear();
    viewMaskToggle(false);
    setSetting("theme", "dark");

    // ---------------------------------------------------------------------------------------------
    // 1. Extension-preserving unambiguous registration filenames (N1 A)
    // ---------------------------------------------------------------------------------------------
    {
      // Verify individual file-part sanitization preserves `.mnc`, `.nii.gz`, `.mgz` extensions.
      const p1 = regSanitizeFilePart("volume_ukbb.mnc");
      const p2 = regSanitizeFilePart("volume_target.nii.gz");
      const pair = regPairBaseName({ fileName: "volume_ukbb.mnc" }, { fileName: "volume_target.nii.gz" });
      const dir = regHistoryFolderName({ fileName: "volume_ukbb.mnc" }, { fileName: "volume_target.nii.gz" });
      // DEBUG CHECK: `pair` must be `volume_ukbb_mnc_to_volume_target_nii_gz`.
      expect(
        p1 === "volume_ukbb_mnc" &&
          p2 === "volume_target_nii_gz" &&
          pair === "volume_ukbb_mnc_to_volume_target_nii_gz" &&
          dir === "volume_ukbb_mnc_to_volume_target_nii_gz_marvin_reg",
        `[1.4 N1 A] Extension-preserving pair naming: pair="${pair}", folder="${dir}"`,
      );
    }

    // Open three synthetic volumes (`rA.nii.gz`, `rB.nii.gz`, `rC.nii.gz`) for multi-volume Register tests.
    await openFiles(
      [
        { file: await td("rA.nii.gz"), role: "volume", mode: "full" },
        { file: await td("rB.nii.gz"), role: "volume", mode: "full" },
        { file: await td("rC.nii.gz"), role: "volume", mode: "full" },
      ],
      { replace: true },
    );
    await settle();

    // Grab layer references by filename so assertions never depend on fragile numeric indices.
    const A = layers.find((L) => /rA/.test(L.fileName));
    const B = layers.find((L) => /rB/.test(L.fileName));
    const C = layers.find((L) => /rC/.test(L.fileName));
    expect(!!(A && B && C), `[1.4] Opened 3 synthetic volumes (rA, rB, rC)`);

    // Verify `alignFileName`, `movedOutName`, and `lmTagName` all emit N1 A unambiguous names.
    {
      const xfmName = alignFileName(B, A, "xfm");
      const resName = movedOutName({ L: B, ref: A, mode: "ref", format: "nii.gz" });
      const tagName = lmTagName(A, B);
      // Updated for MARVIN 1.5: Register landmark exports default to *_Landmarks_for_MarvinRegister.tag.
      expect(
        xfmName === "rB_nii_gz_to_rA_nii_gz.xfm" &&
          resName === "rB_nii_gz_to_rA_nii_gz_resampled.nii.gz" &&
          tagName === "rB_nii_gz_to_rA_nii_gz_Landmarks_for_MarvinRegister.tag",
        `[1.4 N1 A / 1.5] Transform/resample/tag filenames: ${xfmName} | ${resName} | ${tagName}`,
      );
    }

    // ---------------------------------------------------------------------------------------------
    // 2. Collapsible Registration object cards & pair-scoped landmarks for 3+ volumes (N2 A)
    // ---------------------------------------------------------------------------------------------
    setWorkspaceMode("register");
    setRegisterLayout("columns");
    dpcApplyPreset("everything", "both");
    dpcSelectInsTab("xfm");
    await settle();

    // Activate pair B -> A, confirm collapsible card renders in `#regObjectsBody`.
    regSetMoving(B);
    await settle();
    const regBA = regObjSyncActivePair(B, A);
    renderRegObjectsPanel();
    await settle();
    {
      const getCard = () => document.querySelector(`#regObjectsBody [data-regobj-card="${regBA.id}"]`);
      const card0 = getCard();
      const expandedBefore = !!(card0 && card0.querySelector(".dp-regobj-body"));
      // Click the header chevron button to collapse the card, then click again to re-expand it.
      const chev1 = card0 && card0.querySelector('[data-regobj="collapse"]');
      if (chev1) chev1.click();
      await frame();
      const card1 = getCard();
      const collapsedMid = !!(card1 && !card1.querySelector(".dp-regobj-body") && card1.classList.contains("dp-regobj-collapsed"));
      const chev2 = card1 && card1.querySelector('[data-regobj="collapse"]');
      if (chev2) chev2.click();
      await frame();
      const card2 = getCard();
      const expandedAfter = !!(card2 && card2.querySelector(".dp-regobj-body"));
      expect(
        !!card0 && expandedBefore && collapsedMid && expandedAfter && /rB\.nii\.gz/.test(card0.textContent) && /rA\.nii\.gz/.test(card0.textContent),
        `[1.4 RegCards] Collapsible card for rB -> rA renders Moving/Target and toggles cleanly (${expandedBefore}/${collapsedMid}/${expandedAfter})`,
      );
    }

    // Place 3 landmarks on pair B -> A and apply a small translation to B.
    lmUI.list = [
      { id: 1, name: "L1", pts: { [A.id]: [1, 2, 3], [B.id]: [2, 2, 3] } },
      { id: 2, name: "L2", pts: { [A.id]: [10, -4, 5], [B.id]: [11, -4, 5] } },
      { id: 3, name: "L3", pts: { [A.id]: [-5, 8, -2], [B.id]: [-4, 8, -2] } },
    ];
    lmUI.nextId = 4;
    lmUI.active = 1;
    lmChanged();
    alignNudge(B, 3, -2, 1, 1);
    regObjCaptureLive(regBA);
    await settle();

    // Create a second pair C -> B in the same session: landmarks must stay pair-scoped (isolated).
    const regCB = regObjCreate(C, B, { activate: true });
    await settle();
    {
      const isolatedCount = lmUI.list.length;
      const chainTxt = regObjChainNote(regCB);
      // Copy shared-volume points (volume B's landmarks) from B -> A into C -> B using the 1-click helper.
      const copied = regObjCopyLandmarksFrom(regCB.id, regBA.id);
      const hasBPoints = lmUI.list.length === 3 && lmUI.list.every((lm) => Array.isArray(lm.pts[B.id]) && !lm.pts[A.id]);
      // Cycle detection: adding A -> C while B -> A and C -> B exist forms A -> C -> B -> A.
      const cycleDetected = regObjHasCycle(A.id, C.id);
      // Switch back to B -> A and verify its 3 landmarks (with both A & B points) return intact.
      regObjActivate(regBA.id);
      await settle();
      const baRestored = lmUI.list.length === 3 && lmUI.list.every((lm) => Array.isArray(lm.pts[A.id]) && Array.isArray(lm.pts[B.id]));
      expect(
        isolatedCount === 0 && copied === 3 && hasBPoints && baRestored && /chain/i.test(chainTxt) && cycleDetected,
        `[1.4 N2 A] 3-volume pairs isolated (init=${isolatedCount}, copied=${copied}, hasB=${hasBPoints}, baRestored=${baRestored}, cycle=${cycleDetected})`,
      );
    }

    // Shared-moving conflict & cycle guard check:
    //   1. Creating `B -> C` while `C -> B` is Applied forms a 2-cycle (`B -> C -> B`), so
    //      `regObjApplyTransform(regBC.id)` MUST refuse it!
    //   2. Creating `C -> A` while `C -> B` is Applied has NO cycle and shares moving volume `C`:
    //      `C -> A` starts as Draft; applying `C -> A` demotes `C -> B` to Draft while preserving
    //      `C -> B`'s saved matrix, and switching back restores `C -> B` cleanly!
    {
      // Cycle refusal check on `B -> C` while `C -> B` is Applied:
      const regBC = regObjCreate(B, C, { activate: false });
      const cycleRefused = regBC.applied === false && regObjApplyTransform(regBC.id) === false;
      // Non-cyclic shared-moving Draft/Applied check on moving volume `C` (`C -> B` vs `C -> A`):
      regObjActivate(regCB.id);
      alignSetParam(C, "tx", 4);
      regObjCaptureLive(regCB);
      const savedTxCB = C.T[0][3];
      const regCA = regObjCreate(C, A, { activate: true });
      const startsDraft = regCA.applied === false && regCB.applied === true;
      const appliedCA = regObjApplyTransform(regCA.id);
      const conflictSwitched = appliedCA && regCA.applied === true && regCB.applied === false && Math.abs(regCB.xfm.T[0][3] - savedTxCB) < 1e-6;
      const appliedCB = regObjApplyTransform(regCB.id);
      const restoredCB = appliedCB && regCB.applied === true && regCA.applied === false && Math.abs(C.T[0][3] - savedTxCB) < 1e-6;
      expect(
        cycleRefused && startsDraft && conflictSwitched && restoredCB,
        `[1.4 RegCards] Shared-moving Draft/Applied & cycle guard work cleanly (cycleRefused=${cycleRefused}, draft=${startsDraft}, switched=${conflictSwitched}, restored=${restoredCB})`,
      );
      // Reset B & C back to identity before continuing, and let any queued async checkpoint settle.
      alignReset(B);
      alignReset(C);
      await settle();
    }

    // ---------------------------------------------------------------------------------------------
    // 3. Non-overlapping yellow failed-checkpoint warning stack (#historyWarnBar, 2A)
    // ---------------------------------------------------------------------------------------------
    {
      historyWarnClear();
      await frame();
      const hiddenInitially = $("#historyWarnBar").classList.contains("hidden");
      historyWarnPush({
        key: "reg:test-v14",
        scope: "register",
        title: "Register (rB.nii.gz → rA.nii.gz)",
        reason: "Permission denied on /tmp/synthetic_marvin_reg — save manually.",
        onChooseFolder: () => {},
        onManualSave: () => {},
      });
      await frame();
      const bar = $("#historyWarnBar");
      const row = bar.querySelector(".dp-hwarn-row");
      const ws = $("#workspacePanel");
      const barRect = rect(bar);
      const wsRect = rect(ws);
      const barVisible = shown(bar);
      // Verify ZERO pixel overlap between the yellow warning bar and `#workspacePanel` (all slice views).
      const zeroOverlap = barRect.bottom <= wsRect.top + 1.5;
      const bgColor = row ? getComputedStyle(row).backgroundColor : "";
      const closeBtn = bar.querySelector('[data-hwarn-act="close"]');
      const hasActionButtons = !!bar.querySelector('[data-hwarn-act="choose"]') && !!bar.querySelector('[data-hwarn-act="manual"]');
      // Click explicit Close (×) button and confirm the message dismisses cleanly.
      if (closeBtn) closeBtn.click();
      await frame();
      const dismissedAfterClose = bar.classList.contains("hidden");
      // Trigger a SECOND failed checkpoint with the same key -> MUST re-pop with Attempt #2!
      historyWarnPush({
        key: "reg:test-v14",
        scope: "register",
        title: "Register (rB.nii.gz → rA.nii.gz)",
        reason: "Still read-only — manual save required.",
        onChooseFolder: () => {},
        onManualSave: () => {},
      });
      await frame();
      const repopped = shown(bar) && /Attempt #2/i.test(bar.textContent || "");
      historyWarnClear();
      await frame();
      expect(
        hiddenInitially && barVisible && zeroOverlap && hasActionButtons && dismissedAfterClose && repopped,
        `[1.4 WarnBar 2A] Yellow warning bar non-overlapping (${barRect.bottom.toFixed(0)}<=${wsRect.top.toFixed(0)}), bg=${bgColor}, close=${dismissedAfterClose}, repop=${repopped}`,
      );
    }

    // ---------------------------------------------------------------------------------------------
    // 4. Selectable & copyable paths + SVG toast Copy button preserving toast textContent
    // ---------------------------------------------------------------------------------------------
    {
      const demoPath = "/data/synthetic_study/rB_nii_gz_to_rA_nii_gz.xfm";
      const msg = `Saved ${demoPath} (verified)`;
      showToast(msg, "ok");
      await frame();
      const tb = $("#toastBanner");
      const copyBtn = tb && tb.querySelector("[data-toast-copy]");
      const tbSel = tb ? getComputedStyle(tb).userSelect : "";
      const hdrSel = $("#hdrPath") ? getComputedStyle($("#hdrPath")).userSelect : "";
      // SVG button has zero text nodes so `tb.textContent` stays byte-identical to `msg`!
      const exactText = tb && tb.textContent === msg;
      const pathRecorded = recentSavedPaths.some((x) => x.path === demoPath);
      expect(
        !!copyBtn && exactText && tbSel === "text" && hdrSel === "text" && pathRecorded,
        `[1.4 CopyPaths] Selectable toast/hdrPath (${tbSel}/${hdrSel}), SVG copy btn keeps textContent exact (${exactText}), recentSavedPaths recorded (${pathRecorded})`,
      );
    }

    // ---------------------------------------------------------------------------------------------
    // 5. Multi-volume Register Merged view (Mix… popover, 3-volume Blend, Toggle/Flicker, Checkerboard)
    // ---------------------------------------------------------------------------------------------
    {
      // Assign distinct colormaps (lowercase LUT_NAMES keys) so 3-volume checkerboard tiles produce distinct pixel signatures.
      A.disp.lutName = "gray";
      B.disp.lutName = "hot";
      C.disp.lutName = "viridis";
      regBuild();
      await settle();

      // Open the `Mix…` popover via its button in the Merged column header.
      const mixBtn = document.querySelector("[data-reg-mixpop]");
      if (mixBtn) mixBtn.click();
      await frame();
      const pop = $("#regMixPop");
      const popOpen = shown(pop) && $$("#regMixPop [data-mix-en]").length === 3;
      // Enable all 3 volumes and click Equalize so each gets ~33% weight.
      regMixSetEnabled(A, true);
      regMixSetEnabled(B, true);
      regMixSetEnabled(C, true);
      regMixEqualize();
      await settle();
      const enabled3 = regMixEnabledVolumes().length === 3;
      const desc = regMergedMixDescription();
      const descNamesAll3 = /rA\.nii\.gz/.test(desc) && /rB\.nii\.gz/.test(desc) && /rC\.nii\.gz/.test(desc);

      // Mode 1: 3-volume Blend — verify Merged axial view renders non-black interior pixels.
      regSetMergedMode("blend");
      await settle();
      const ms = regMergedSpace();
      const mid = ms.dims.map((d) => Math.floor(d / 2));
      regSetCursor(ms, mid, { link: true });
      await settle();
      const blendPx = pxAt(ms, mid);
      const blendNonZero = blendPx !== null && (rgbaOfImg32(blendPx).r + rgbaOfImg32(blendPx).g + rgbaOfImg32(blendPx).b) > 0;

      // Mode 2: 3-volume Toggle/Flicker — verify stepping cycles cleanly across all 3 volumes (0 -> 1 -> 2 -> 0).
      regSetMergedMode("flicker");
      await settle();
      const nextBtn = document.querySelector("[data-reg-flicker-next]");
      const nextVisible = shown(nextBtn);
      const seenFlicker = [regUI.flickerIdx];
      regFlickerStep(1);
      seenFlicker.push(regUI.flickerIdx);
      regFlickerStep(1);
      seenFlicker.push(regUI.flickerIdx);
      regFlickerStep(1);
      seenFlicker.push(regUI.flickerIdx);
      const flickerCyclesAll3 = new Set(seenFlicker.slice(0, 3)).size === 3 && seenFlicker[3] === seenFlicker[0];

      // Mode 3: 3-volume Checkerboard — sample across tile grid at `checkerTile = 8` and confirm
      // tiles cycle through `(tx + ty) % 3` (all 3 volumes contribute distinct tile colors!).
      regSetMergedMode("checker");
      regUI.checkerTile = 8;
      regMarkSpace(ms, true);
      scheduleRender();
      await settle();
      const axV = ms.views.find((x) => x.axis === 2);
      const distinctTileSigs = new Set();
      if (axV && axV.img32) {
        // Sample 3 consecutive 8-pixel tiles horizontally near the center where all 3 phantoms overlap.
        const cy = Math.floor(ms.dims[1] / 2);
        const cx0 = Math.max(4, Math.floor(ms.dims[0] / 2) - 8);
        for (let t = 0; t < 3; t++) {
          const sx = Math.min(ms.dims[0] - 1, cx0 + t * 8);
          const p = rgbaOfImg32(axV.img32[(ms.dims[1] - 1 - cy) * ms.dims[0] + sx] >>> 0);
          // Bucket by channel ratios / values so Gray vs Hot vs Viridis produce 3 distinct signatures.
          distinctTileSigs.add(`${Math.round(p.r / 8)},${Math.round(p.g / 8)},${Math.round(p.b / 8)}`);
        }
      }
      // Close Mix popover cleanly.
      if (pop) pop.classList.add("hidden");
      regSetMergedMode("blend");
      expect(
        popOpen && enabled3 && descNamesAll3 && blendNonZero && nextVisible && flickerCyclesAll3 && distinctTileSigs.size >= 3,
        `[1.4 Merged 3-vol] MixPop=${popOpen}, 3vol=${enabled3}, desc3=${descNamesAll3}, blend=${blendNonZero}, toggle3=${flickerCyclesAll3}, checker3=${distinctTileSigs.size}`,
      );
    }

    // ---------------------------------------------------------------------------------------------
    // 6. Independent draggable Register LABEL columns (4A) + Global View Mask (40_viewmask.js)
    // ---------------------------------------------------------------------------------------------
    await openFiles(
      [
        { file: await td("ref.nii.gz"), role: "volume", mode: "full" },
        { file: await td("mov.nii.gz"), role: "volume", mode: "full" },
        { file: await td("mov_labels.nii.gz"), role: "labels", mode: "full" },
      ],
      { replace: true },
    );
    await settle();
    const Lref = layers.find((L) => /ref\.nii\.gz/.test(L.fileName));
    const Lmov = layers.find((L) => /mov\.nii\.gz/.test(L.fileName));
    const Llab = layers.find((L) => L.kind === "labels");
    expect(!!(Lref && Lmov && Llab), "[1.4] Opened synthetic ref + mov + mov_labels");

    // 6a. Independent draggable Register LABEL column tests
    setWorkspaceMode("register");
    setRegisterLayout("columns");
    await settle();
    {
      const colsBefore = regColumnLayers().map((L) => L.id);
      const labGrip = document.querySelector(`[data-reg-grip="${Llab.id}"]`);
      const labColEl = labGrip && labGrip.closest(".dp-reg-col");
      const refGrip = document.querySelector(`[data-reg-grip="${Lref.id}"]`);
      const refColEl = refGrip && refGrip.closest(".dp-reg-col");
      const ulSel = labColEl && labColEl.querySelector(`[data-reg-underlay-src="${Llab.id}"]`);
      const hasIndependentControls = !!(labColEl && labGrip && ulSel);

      // Drag the LABEL column grip left of column #1 (`Lref`) to reorder it independently!
      if (labGrip && refColEl) {
        const gr = rect(labGrip);
        const rr = rect(refColEl);
        ptr(labGrip, "pointerdown", gr.left + gr.width / 2, gr.top + gr.height / 2);
        ptr(labGrip, "pointermove", rr.left + 4, gr.top + gr.height / 2);
        ptr(labGrip, "pointerup", rr.left + 4, gr.top + gr.height / 2);
        await settle();
      }
      const colsAfterDrag = regColumnLayers().map((L) => L.id);
      const draggedToFirst = colsAfterDrag[0] === Llab.id && layers[0].id === Llab.id;

      // Independent transform: translating `Llab.T` by +5 mm X does NOT alter `Lmov.T`!
      const movTxBefore = Lmov.T[0][3];
      alignSetParam(Llab, "tx", 5);
      await frame();
      const indepTransform = Math.abs(Llab.T[0][3] - 5) < 1e-6 && Math.abs(Lmov.T[0][3] - movTxBefore) < 1e-6;
      alignReset(Llab);

      // Independent underlay volume picker: switch to `Lref` (different from host), then `null` (None).
      regSetLabelUnderlayLayer(Llab, Lref);
      const ulIsRef = regLabelUnderlayLayer(Llab) === Lref;
      regSetLabelUnderlayLayer(Llab, null);
      const ulIsNone = regLabelUnderlayLayer(Llab) === null;
      // Restore default underlay to `Lmov` and move `Llab` back to the end of `layers`.
      regSetLabelUnderlayLayer(Llab, Lmov);
      while (layers.indexOf(Llab) >= 0 && layers.indexOf(Llab) < layers.length - 1) moveLayer(Llab, 1);
      await settle();

      expect(
        hasIndependentControls && colsBefore.includes(Llab.id) && draggedToFirst && indepTransform && ulIsRef && ulIsNone,
        `[1.4 LabelCol 4A] Own grip/underlay=${hasIndependentControls}, draggedToCol0=${draggedToFirst}, indepXfm=${indepTransform}, ulSwitch=${ulIsRef}/${ulIsNone}`,
      );
    }

    // 6b. Global View-Only Foreground/Background Render Mask (40_viewmask.js)
    {
      // Record raw data checksums before turning the mask on to prove 100% non-destructive masking.
      const refHashBefore = arrayChecksum(Lref.data);
      const movHashBefore = arrayChecksum(Lmov.data);
      const labHashBefore = arrayChecksum(Llab.data);

      // Find one background voxel (`Llab === 0`) and one foreground voxel (`Llab > 0`) on the same axial slice.
      const [nx, ny, nz] = Llab.dims;
      let fgIjk = null;
      let bgIjk = null;
      for (let k = Math.floor(nz / 4); k < Math.floor((3 * nz) / 4) && !fgIjk; k++) {
        for (let j = 2; j < ny - 2 && !fgIjk; j++) {
          for (let i = 2; i < nx - 2; i++) {
            const val = Llab.data[i + j * nx + k * nx * ny];
            if (val > 0) {
              fgIjk = [i, j, k];
              break;
            }
          }
        }
      }
      if (fgIjk) {
        // Corner `(0, 0, fgIjk[2])` of the synthetic volume is guaranteed background (`label === 0`).
        bgIjk = [0, 0, fgIjk[2]];
      }

      // Switch to Display mode, hide the mask layer's visibility eye, and enable Global View Mask with WHITE background!
      setWorkspaceMode("display");
      setLayerVisible(Llab, false);
      viewMaskSetLayer(Llab);
      viewMaskSetColor("#ffffff");
      viewMaskSetRule({ mode: "nonzero", invert: false });
      viewMaskToggle(true);
      await settle();

      // Move cursor to the slice containing both `bgIjk` and `fgIjk` in `Lref` / anchor world coordinates.
      const fgW = m4Apply(Llab.A, fgIjk);
      const bgW = m4Apply(Llab.A, bgIjk);
      const fgDisp = m4Apply(m4Inv(anchorToWorld()), fgW).map(Math.round);
      const bgDisp = m4Apply(m4Inv(anchorToWorld()), bgW).map(Math.round);
      setCursor(fgDisp);
      await settle();

      // Inspect Display axial slice `img32` (`views[2]`): background pixel MUST be pure white (255,255,255);
      // foreground pixel MUST remain a non-white anatomical gray value (not overwritten by white mask)!
      const dispAx = views[2];
      const d = viewDims();
      const bgPxDisp =
        dispAx && dispAx.img32
          ? rgbaOfImg32(dispAx.img32[(d[1] - 1 - Math.max(0, Math.min(d[1] - 1, bgDisp[1]))) * d[0] + Math.max(0, Math.min(d[0] - 1, bgDisp[0]))] >>> 0)
          : null;
      const fgPxDisp =
        dispAx && dispAx.img32
          ? rgbaOfImg32(dispAx.img32[(d[1] - 1 - Math.max(0, Math.min(d[1] - 1, fgDisp[1]))) * d[0] + Math.max(0, Math.min(d[0] - 1, fgDisp[0]))] >>> 0)
          : null;
      const bgIsWhiteDisp = !!(bgPxDisp && bgPxDisp.r === 255 && bgPxDisp.g === 255 && bgPxDisp.b === 255);
      const fgNotPureWhite = !!(fgPxDisp && (fgPxDisp.r < 250 || fgPxDisp.g < 250 || fgPxDisp.b < 250));
      const lightBgAutoContrast = viewMaskIsLightBg() === true;
      const maskEyeStillOff = Llab.visible === false;

      // Also verify Register volume column & Merged view get white background when Global View Mask is ON!
      setWorkspaceMode("register");
      await settle();
      const spRef = regSpaceOf(Lref);
      const spMrg = regMergedSpace();
      regSetCursor(spRef, bgDisp, { link: true });
      await settle();
      const bgPxReg = pxAt(spRef, spRef.cursor);
      const bgPxMrg = pxAt(spMrg, spMrg.cursor);
      const regAndMrgWhite =
        bgPxReg !== null &&
        bgPxMrg !== null &&
        rgbaOfImg32(bgPxReg).r === 255 &&
        rgbaOfImg32(bgPxReg).g === 255 &&
        rgbaOfImg32(bgPxMrg).r === 255 &&
        rgbaOfImg32(bgPxMrg).g === 255;

      // Verify PNG export respects Global View Mask even when PNG theme is Dark!
      const maskedPng = composePictureV14({ scale: 1, theme: "dark", flushTiles: true, showColorbar: false, showPathsFooter: false, showTitles: false, showLocation: false });
      const topLeftTilePx = canvasRgb(maskedPng, 24, 24);
      const pngRespectsMask = topLeftTilePx[0] >= 245 && topLeftTilePx[1] >= 245 && topLeftTilePx[2] >= 245;

      // Verify ZERO mutation of underlying voxel buffers (`Lref`, `Lmov`, `Llab`)!
      const nonDestructive =
        arrayChecksum(Lref.data) === refHashBefore &&
        arrayChecksum(Lmov.data) === movHashBefore &&
        arrayChecksum(Llab.data) === labHashBefore;

      // Turn View Mask back OFF and restore `Llab` visibility.
      viewMaskToggle(false);
      setLayerVisible(Llab, true);
      await settle();

      expect(
        bgIsWhiteDisp && fgNotPureWhite && lightBgAutoContrast && maskEyeStillOff && regAndMrgWhite && pngRespectsMask && nonDestructive,
        `[1.4 ViewMask] EyeOff=${maskEyeStillOff}, dispBgWhite=${bgIsWhiteDisp}, fgIntact=${fgNotPureWhite}, autoContrast=${lightBgAutoContrast}, reg/mrgWhite=${regAndMrgWhite}, pngWhite=${pngRespectsMask}, nonDestructive=${nonDestructive}`,
      );
    }

    // ---------------------------------------------------------------------------------------------
    // 7. Overhauled Theme-Independent High-DPI PNG Saving (41_pngexport.js + #pngExportModal, 5A)
    // ---------------------------------------------------------------------------------------------
    {
      setWorkspaceMode("display");
      await settle();
      openPngExportModal();
      await frame();
      const modalOpen = shown($("#pngExportModal"));
      // Verify all requested MARVIN 1.4 default checkbox values (`PNG_EXPORT_DEFAULTS`).
      const defaultsOk =
        pngExportCfg.showColorbar === true &&
        pngExportCfg.showHistogram === false &&
        pngExportCfg.showLocation === true &&
        pngExportCfg.showCrosshair === false &&
        pngExportCfg.flushTiles === true &&
        pngExportCfg.showTitles === true &&
        pngExportCfg.showPathsFooter === true &&
        pngExportCfg.showMixInfo === true &&
        pngExportCfg.scale === 2 &&
        pngExportCfg.theme === "dark";

      // 7a. Uniform logical scaling check: 4x must be EXACTLY 2.000x the width & height of 2x
      //     (proving text, colorbars, padding, and slices all scale together without distortion).
      const c2 = composePictureV14({ scale: 2, flushTiles: true, theme: "dark", showColorbar: true, showHistogram: false, showPathsFooter: true, showTitles: true });
      const c4 = composePictureV14({ scale: 4, flushTiles: true, theme: "dark", showColorbar: true, showHistogram: false, showPathsFooter: true, showTitles: true });
      const exactScale = c4.width === c2.width * 2 && c4.height === c2.height * 2 && c2.width > 400;

      // 7b. Flush tiles (0 px gap) vs spaced tiles: spaced tiles must be strictly larger.
      const cSpaced = composePictureV14({ scale: 2, flushTiles: false, theme: "dark", showColorbar: true, showHistogram: false, showPathsFooter: true, showTitles: true });
      const flushSmaller = c2.width < cSpaced.width && c2.height < cSpaced.height;

      // 7c. Histogram toggle and Bottom paths toggle visibly expand their bands.
      const cHist = composePictureV14({ scale: 2, flushTiles: true, theme: "dark", showColorbar: true, showHistogram: true, showPathsFooter: true, showTitles: true });
      const cNoFooter = composePictureV14({ scale: 2, flushTiles: true, theme: "dark", showColorbar: true, showHistogram: false, showPathsFooter: false, showTitles: false });
      const bandsWork = cHist.height > c2.height && cNoFooter.height < c2.height;

      // 7d. Theme independence:
      //     - Set app UI to LIGHT theme -> export DARK PNG -> outer margin MUST be dark (< 30 RGB).
      //     - Set app UI to DARK theme  -> export LIGHT PNG -> outer margin MUST be bright (> 240 RGB)
      //       AND footer text region MUST contain dark ink pixels (< 100 RGB; never white-on-white!).
      setSetting("theme", "light");
      await frame();
      const cDarkInLightApp = composePictureV14({ scale: 2, theme: "dark", showColorbar: true, showPathsFooter: true });
      const darkCorner = canvasRgb(cDarkInLightApp, 2, 2);
      const darkBgOk = darkCorner[0] < 30 && darkCorner[1] < 30 && darkCorner[2] < 30;

      setSetting("theme", "dark");
      await frame();
      const cLightInDarkApp = composePictureV14({ scale: 2, theme: "light", showColorbar: true, showPathsFooter: true });
      const lightCorner = canvasRgb(cLightInDarkApp, 2, 2);
      const lightBgOk = lightCorner[0] > 240 && lightCorner[1] > 240 && lightCorner[2] > 240;
      // Scan the bottom footer band of the Light PNG to confirm dark readable text ink exists!
      const fCtx = cLightInDarkApp.getContext("2d");
      const fData = fCtx.getImageData(0, Math.max(0, cLightInDarkApp.height - 60), cLightInDarkApp.width, Math.min(60, cLightInDarkApp.height)).data;
      let darkInkCount = 0;
      for (let p = 0; p < fData.length; p += 4) {
        if (fData[p] < 100 && fData[p + 1] < 100 && fData[p + 2] < 100) darkInkCount++;
      }
      const lightTextReadable = darkInkCount > 80;

      // Close modal cleanly.
      closeModal("pngExportModal");
      await frame();

      expect(
        modalOpen && defaultsOk && exactScale && flushSmaller && bandsWork && darkBgOk && lightBgOk && lightTextReadable,
        `[1.4 PNG 5A] modal=${modalOpen}, defaults=${defaultsOk}, 4x=2*2x(${c2.width}x${c2.height}->${c4.width}x${c4.height}), flush<spaced=${flushSmaller}, hist/footer=${bandsWork}, themeIndep=${darkBgOk}/${lightBgOk}, lightInkPx=${darkInkCount}`,
      );
    }
  };

  // ===============================================================================================
  // #v14save — Launcher-connected MARVIN 1.4 automated disk history & restore verification
  // ===============================================================================================
  T.v14save = async () => {
    // Wait until the v14 launcher (`test.html?launcher=dp-test-launcher-key-v14&fresh=1`) connects
    // and auto-opens the 3 synthetic volumes (`rA.nii.gz`, `rB.nii.gz`, `rC.nii.gz`).
    const loaded = await H().waitFor(() => launcherUI.state === "on" && launcherUI.history && layers.length >= 3, 15000);
    expect(loaded, `[1.4 launcher] Connected with history API enabled (${layers.length} files opened)`);
    if (!loaded) return;

    const A = layers.find((L) => /rA/.test(L.fileName));
    const B = layers.find((L) => /rB/.test(L.fileName));
    const baseDir = (launcherUI.roots && launcherUI.roots[0]) || "";
    expect(!!(A && B && baseDir), `[1.4 launcher] Volumes opened under root folder (${baseDir})`);

    // Switch to Register mode, create/activate rB -> rA, and verify automatic disk write probe succeeds.
    setWorkspaceMode("register");
    setRegisterLayout("columns");
    await settle();
    regSetMoving(B);
    await settle();
    const regBA = regObjSyncActivePair(B, A);
    const probeOk = await regObjProbeDisk(regBA);
    expect(
      probeOk && probeOk.ok && probeOk.tier === "launcher" && /rB_nii_gz_to_rA_nii_gz_marvin_reg$/.test(regObjFolderPath(regBA)),
      `[1.4 launcher] Disk probe succeeded automatically (${probeOk && probeOk.tier}: ${regObjFolderPath(regBA)})`,
    );

    // Add 2 landmarks and apply a known translation `(2, -1, 0.5) mm` so a real checkpoint writes to disk.
    lmUI.list = [
      { id: 1, name: "L1", pts: { [A.id]: [2, 3, 4], [B.id]: [4, 2, 4.5] } },
      { id: 2, name: "L2", pts: { [A.id]: [-3, 5, 1], [B.id]: [-1, 4, 1.5] } },
    ];
    lmUI.nextId = 3;
    lmChanged();
    alignSetParam(B, "tx", 2);
    alignSetParam(B, "ty", -1);
    alignSetParam(B, "tz", 0.5);
    const cpOk = await regObjCheckpoint(regBA, "v14save test step", { area: "xfm", what: "translate (2,-1,0.5)" });
    await settle();
    const warnStayedHidden = $("#historyWarnBar").classList.contains("hidden");
    expect(
      cpOk === true && regBA.stepCount >= 1 && warnStayedHidden,
      `[1.4 launcher] Automated disk checkpoint succeeded (step=${regBA.stepCount}, warnHidden=${warnStayedHidden})`,
    );

    // Verify `/api/history_discover` finds the newly written `rB_nii_gz_to_rA_nii_gz_marvin_reg` folder.
    const disc = await launcherHistoryDiscover();
    const foundDisc = disc && Array.isArray(disc.sessions) && disc.sessions.find((s) => s.folder === "rB_nii_gz_to_rA_nii_gz_marvin_reg");
    expect(!!foundDisc, `[1.4 launcher] /api/history_discover found saved session (${foundDisc && foundDisc.folder})`);

    // Simulate a clean page reload: wipe in-memory landmarks, transform, and reg objects (with disk
    // writes suppressed so the simulated reload does not overwrite the saved folder), then rediscover & restore!
    const prevSup = recUI.suppressDisk;
    recUI.suppressDisk = true;
    try {
      regObjUI.list = [];
      regObjUI.activeId = null;
      lmUI.list = [];
      lmChanged();
      alignReset(B);
      recResetAll();
    } finally {
      recUI.suppressDisk = prevSup;
    }
    await regObjDiscoverSavedSessions();
    const matchIdx = regObjUI.discovered.findIndex((d) => d && d.sess && d.sess.folder === "rB_nii_gz_to_rA_nii_gz_marvin_reg");
    const restoredOk = matchIdx >= 0 ? await regObjRestoreDiscovered(matchIdx) : false;
    await settle();
    const txOk = Math.abs(B.T[0][3] - 2) < 1e-4 && Math.abs(B.T[1][3] - -1) < 1e-4 && Math.abs(B.T[2][3] - 0.5) < 1e-4;
    const lmOk = lmUI.list.length === 2 && lmUI.list[0].name === "L1" && Array.isArray(lmUI.list[0].pts[A.id]);
    expect(
      restoredOk && txOk && lmOk,
      `[1.4 launcher] Clean restore recovered exact matrix (${B.T[0][3].toFixed(2)}, ${B.T[1][3].toFixed(2)}, ${B.T[2][3].toFixed(2)}) and ${lmUI.list.length} landmarks`,
    );

    // Test read-only folder failure: probing `readonly_probe` MUST return `writable: false`, and
    // attempting a checkpoint there MUST raise the non-overlapping yellow `#historyWarnBar`!
    {
      const roDir = `${baseDir}/readonly_probe`;
      const probeRo = await launcherHistoryProbe(roDir);
      const regRo = regObjCreate(layers.find((L) => /rC/.test(L.fileName)), A, { activate: false });
      regRo.baseDir = roDir;
      regRo.diskState = "unknown";
      const cpRo = await regObjCheckpoint(regRo, "read-only failure test");
      await frame();
      const warnPopped = shown($("#historyWarnBar"));
      const nonOverlapping = rect($("#historyWarnBar")).bottom <= rect($("#workspacePanel")).top + 1.5;
      historyWarnClear();
      expect(
        probeRo && probeRo.writable === false && cpRo === false && warnPopped && nonOverlapping,
        `[1.4 launcher] Read-only folder probe failed honestly (writable=${probeRo && probeRo.writable}) and raised non-overlapping yellow warning bar (${warnPopped}/${nonOverlapping})`,
      );
    }

    // Test launcher-backed automatic segmentation folder creation (no `showDirectoryPicker` needed).
    {
      setWorkspaceMode("display");
      selectLayer(A);
      await settle();
      await History.createSegmentationProject({ name: "rA_v14auto", format: "nii.gz" });
      await settle();
      const fi = History.folderInfo();
      const segActive = !!(fi && fi.active && /rA_v14auto_marvin_seg/.test(fi.dir || fi.full || ""));
      await History.closeSegmentation();
      expect(segActive, `[1.4 launcher] Segmentation automatically backed by launcher disk folder (${JSON.stringify(fi)})`);
    }
  };

  // ===============================================================================================
  // #v14shot=<scene> — 100% synthetic screenshots & exported PNGs for visual inspection + Example 6
  // ===============================================================================================
  T.v14shot = async (which = "ex6_register") => {
    historyWarnClear();
    viewMaskToggle(false);
    setSetting("theme", "dark");

    if (which === "ex6_register") {
      // Worked Example 6 screenshot: rA + rB in Register mode with landmarks, rigid fit, collapsible card.
      await openFiles(
        [
          { file: await td("rA.nii.gz"), role: "volume", mode: "full" },
          { file: await td("rB.nii.gz"), role: "volume", mode: "full" },
        ],
        { replace: true },
      );
      await settle();
      const A = layers[0], B = layers[1];
      setWorkspaceMode("register");
      setRegisterLayout("columns");
      dpcLayout.dockHidden = false;
      dpcLayout.insAll = false;
      if (dpcLayout.regCardPins) dpcLayout.regCardPins.clear();
      dpcSelectInsTab("xfm");
      regSetMoving(B);
      regBuild(true);
      await settle();
      const doc = await (await td("r_landmarks.json")).text().then(JSON.parse);
      lmUI.list = doc.landmarks.slice(0, 6).map((lm, idx) => ({
        id: idx + 1,
        name: `L${idx + 1}`,
        pts: { [A.id]: lm.rA.slice(), [B.id]: lm.rB.slice() },
      }));
      lmUI.nextId = 7;
      lmUI.active = 1;
      lmUI.kind = "rigid";
      lmChanged();
      lmApply();
      regSetMergedMode("blend");
      renderRegObjectsPanel();
      await settle();
      return;
    }

    if (which === "warnbar") {
      await openFiles(
        [
          { file: await td("rA.nii.gz"), role: "volume", mode: "full" },
          { file: await td("rB.nii.gz"), role: "volume", mode: "full" },
        ],
        { replace: true },
      );
      await settle();
      setWorkspaceMode("register");
      setRegisterLayout("columns");
      dpcApplyPreset("everything", "both");
      dpcSelectInsTab("xfm");
      historyWarnPush({
        key: "reg:shot",
        scope: "register",
        title: "Register (rB.nii.gz → rA.nii.gz)",
        reason: "Standalone browser mode has no disk folder yet (/data/synthetic_study/rB_nii_gz_to_rA_nii_gz_marvin_reg). Choose a writable folder or click Save manually…",
        onChooseFolder: () => {},
        onManualSave: () => {},
      });
      await settle();
      return;
    }

    if (which === "viewmask_white") {
      await openFiles(
        [
          { file: await td("ref.nii.gz"), role: "volume", mode: "full" },
          { file: await td("mov_labels.nii.gz"), role: "labels", mode: "full" },
        ],
        { replace: true },
      );
      await settle();
      const Llab = layers.find((L) => L.kind === "labels");
      setWorkspaceMode("display");
      dpcApplyPreset("everything", "both");
      dpcSelectInsTab("vis");
      setLayerVisible(Llab, false);
      viewMaskSetLayer(Llab);
      viewMaskSetColor("#ffffff");
      viewMaskToggle(true);
      await settle();
      return;
    }

    if (which === "labdrag_merged3") {
      await openFiles(
        [
          { file: await td("rA.nii.gz"), role: "volume", mode: "full" },
          { file: await td("rB.nii.gz"), role: "volume", mode: "full" },
          { file: await td("rC.nii.gz"), role: "volume", mode: "full" },
          { file: await td("mov_labels.nii.gz"), role: "labels", mode: "full" },
        ],
        { replace: true },
      );
      await settle();
      const A = layers[0], B = layers[1], C = layers[2], Lab = layers[3];
      A.disp.lutName = "gray";
      B.disp.lutName = "hot";
      C.disp.lutName = "viridis";
      // Move LABEL column to the very first column to demonstrate full drag independence!
      while (layers.indexOf(Lab) > 0) moveLayer(Lab, -1);
      setWorkspaceMode("register");
      setRegisterLayout("columns");
      dpcApplyPreset("everything", "both");
      dpcSelectInsTab("files");
      await settle();
      regMixSetEnabled(A, true);
      regMixSetEnabled(B, true);
      regMixSetEnabled(C, true);
      regMixEqualize();
      regSetMergedMode("checker");
      await settle();
      const mixBtn = document.querySelector("[data-reg-mixpop]");
      if (mixBtn) mixBtn.click();
      await settle();
      return;
    }

    if (which === "pngmodal") {
      await openFiles(
        [
          { file: await td("ref.nii.gz"), role: "volume", mode: "full" },
          { file: await td("mov.nii.gz"), role: "volume", mode: "full" },
        ],
        { replace: true },
      );
      await settle();
      setWorkspaceMode("register");
      setRegisterLayout("columns");
      await settle();
      openPngExportModal();
      await settle();
      return;
    }

    if (which === "png_exports") {
      // Export 4 actual v1.4 PNG files to `testout/v14_pngs/` so we can visually inspect the
      // exact generated PNGs (Display Dark 2x, Register Light 2x with 3-vol mix + histogram,
      // View Mask White 2x, Register Dark 4x).
      await openFiles(
        [
          { file: await td("ref.nii.gz"), role: "volume", mode: "full" },
          { file: await td("mov.nii.gz"), role: "volume", mode: "full" },
          { file: await td("mov_labels.nii.gz"), role: "labels", mode: "full" },
        ],
        { replace: true },
      );
      await settle();
      const Llab = layers.find((L) => L.kind === "labels");
      // 1. Display Dark 2x (flush tiles, colorbar+ranges, bottom full paths, no crosshair)
      setWorkspaceMode("display");
      await settle();
      await upload(
        "v14_pngs/display_dark_2x.png",
        await pictureBlobV14({ scale: 2, theme: "dark", flushTiles: true, showColorbar: true, showHistogram: false, showCrosshair: false, showLocation: true, showTitles: true, showPathsFooter: true }),
      );
      // 2. Display View-Mask White 2x (mask eye OFF, white bg, dark letters)
      setLayerVisible(Llab, false);
      viewMaskSetLayer(Llab);
      viewMaskSetColor("#ffffff");
      viewMaskToggle(true);
      await settle();
      await upload(
        "v14_pngs/viewmask_white_2x.png",
        await pictureBlobV14({ scale: 2, theme: "light", flushTiles: true, showColorbar: true, showHistogram: false, showCrosshair: false, showLocation: true, showTitles: true, showPathsFooter: true }),
      );
      viewMaskToggle(false);
      setLayerVisible(Llab, true);
      // 3. Register Light 2x (3 volumes + histogram ON + Merged mix footer + flush tiles)
      await openFiles(
        [
          { file: await td("rA.nii.gz"), role: "volume", mode: "full" },
          { file: await td("rB.nii.gz"), role: "volume", mode: "full" },
          { file: await td("rC.nii.gz"), role: "volume", mode: "full" },
        ],
        { replace: true },
      );
      await settle();
      layers[0].disp.lutName = "gray";
      layers[1].disp.lutName = "hot";
      layers[2].disp.lutName = "viridis";
      setWorkspaceMode("register");
      setRegisterLayout("columns");
      await settle();
      regMixSetEnabled(layers[0], true);
      regMixSetEnabled(layers[1], true);
      regMixSetEnabled(layers[2], true);
      regMixEqualize();
      regSetMergedMode("checker");
      await settle();
      await upload(
        "v14_pngs/register_light_2x.png",
        await pictureBlobV14({ scale: 2, theme: "light", flushTiles: true, showColorbar: true, showHistogram: true, showCrosshair: false, showLocation: true, showTitles: true, showPathsFooter: true, showMixInfo: true }),
      );
      // 4. Register Dark 4x (verify uniform high-DPI scaling of text & colorbars!)
      await upload(
        "v14_pngs/register_dark_4x.png",
        await pictureBlobV14({ scale: 4, theme: "dark", flushTiles: true, showColorbar: true, showHistogram: false, showCrosshair: false, showLocation: true, showTitles: true, showPathsFooter: true, showMixInfo: true }),
      );
      out("v14shot png_exports uploaded 4 synthetic PNGs to testout/v14_pngs/");
    }
  };
})();
