// MARVIN 1.6 tests (src/tests_v16.js)
//   #v16       standalone page (no ?launcher=): Processing Tools tab stays strictly hidden; Display &
//              Register keep working identically with zero impact on offline MARVIN.
//   #v16proc   launcher-connected page (?launcher=dp-test-launcher-key-v16&fresh=1): Processing Tools tab
//              appears, shares Display viewports, lists all 7 methods (excluding RAVEN v2.0), shows manual
//              on-demand terminal install commands for uninstalled tools (never auto-downloads), runs a mock
//              FONDUE denoising job -> auto-loads volume -> chains via "Use as next input" -> runs a mock
//              GOUHFI segmentation job -> auto-loads label map -> opens Display segmentation editor via
//              "Fine-tune in Display" without reopening MARVIN.
(function () {
  const T = window.V4TESTS;
  const H = () => window.__T;
  const expect = (c, w) => H().expect(c, w);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const shown = (id) => {
    const el = document.getElementById(id);
    return !!el && getComputedStyle(el).display !== "none";
  };

  async function waitUntil(fn, timeoutMs = 10000, stepMs = 80) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      if (fn()) return true;
      await sleep(stepMs);
    }
    return !!fn();
  }

  // Standalone (no terminal launcher): Processing Tools tab must remain hidden and disabled.
  T.v16 = async () => {
    expect(procIsEnabled() === false, "standalone MARVIN: procIsEnabled() is false");
    expect(!shown("wsProcess"), "standalone MARVIN: Processing Tools tab button #wsProcess is hidden");
    setWorkspaceMode("process");
    await sleep(50);
    expect(ui50.ws === "display" && document.body.dataset.ws === "display",
      "standalone MARVIN: setWorkspaceMode('process') falls back safely to 'display'");
    setWorkspaceMode("register");
    await sleep(50);
    expect(ui50.ws === "register", "standalone MARVIN: Register tab works normally");
    setWorkspaceMode("display");
    await sleep(50);
    expect(ui50.ws === "display", "standalone MARVIN: Display tab works normally");
  };

  // Terminal-launcher-connected Processing Tools end-to-end test (offline mock container runtime in serve.py).
  T.v16proc = async () => {
    if (launcherUI.ready) await launcherUI.ready;
    await waitUntil(() => procIsEnabled() && procUI.loaded && layers.length >= 1, 10000);

    expect(procIsEnabled() === true, "launcher MARVIN: procIsEnabled() is true when /api/ping advertises processing=true");
    expect(shown("wsProcess"), "launcher MARVIN: Processing Tools tab #wsProcess is visible in top bar");
    expect(layers.length === 1 && layers[0].name === "rA.nii.gz", `launcher opened initial scan (${layers.map((L) => L.name).join(", ")})`);

    // Switch to Processing Tools tab
    document.getElementById("wsProcess").click();
    await waitUntil(() => ui50.ws === "process" && procUI.loaded && document.querySelectorAll("[data-proc-select-tool]").length === 8, 6000);
    expect(ui50.ws === "process" && document.body.dataset.ws === "process", "clicking Processing Tools switches data-ws to 'process'");
    expect(shown("sec_proc") && shown("viewGrid"), "Processing Tools shares Display #viewGrid and shows #sec_proc");

    const panelText = (document.getElementById("procPanelBody").textContent || "");
    expect(panelText.includes("Mock RTX 4090"), "hardware banner displays detected GPU name and VRAM");
    expect(!/raven\s*v?2/i.test(panelText), "RAVEN v2.0 is absent from Processing Tools UI");
    const gpuBox = document.getElementById("procUseGpu");
    expect(!!gpuBox && gpuBox.checked === true, "GPU (--nv) checkbox defaults to checked when GPU is available");

    // Clicking an uninstalled tool shows manual terminal install instructions (never auto-downloads)
    const microsamBtn = document.querySelector('[data-proc-select-tool="microsam"]');
    expect(!!microsamBtn, "microSAM (.mnc) method button is present in catalog");
    microsamBtn.click();
    await sleep(60);
    const msText = document.getElementById("procPanelBody").textContent || "";
    expect(msText.includes("marvin --download-tools microsam") && msText.includes("Locate existing .sif"),
      "uninstalled tool displays manual `marvin --download-tools` command and local `.sif` picker");
    expect(document.getElementById("btnProcRun").disabled === true, "Run button is disabled for uninstalled tool");

    // Step 1: Run FONDUE v1.6 (mock) on rA.nii.gz -> auto-loads denoised volume as layer #2
    document.querySelector('[data-proc-select-tool="fondue"]').click();
    await sleep(60);
    const axisSel = document.querySelector('[data-proc-param="axis"]');
    const batchInp = document.querySelector('[data-proc-param="batch_size"]');
    expect(!!axisSel && axisSel.value === "all", "FONDUE exposes --axis selector in UI (default 'all')");
    expect(!!batchInp && String(batchInp.value) === "1", "FONDUE exposes --batch_size input in UI (default 1)");
    expect(document.getElementById("btnProcRun").disabled === false, "Run button is enabled for ready tool (FONDUE v1.6)");
    document.getElementById("btnProcRun").click();
    const fondueDone = await waitUntil(
      () => procUI.history.length >= 1 && layers.some((L) => L.name === "rA_fondue.nii.gz" && L.kind === "volume"),
      12000,
    );
    expect(fondueDone, "FONDUE run completes and auto-loads rA_fondue.nii.gz as a volume layer without reopening MARVIN");
    expect(ui50.ws === "process" && shown("wsProcess") && shown("sec_proc"),
      "Processing Tools tab and panel remain open and visible after FONDUE finishes");

    // Step 1a: Opening a legacy MINC 1 (NetCDF) file shows the transparent MINC 1 -> MINC 2 pre-run notice
    // and running microSAM_neun (5-fold ensemble) auto-opens BOTH the binary raw mask and AIS watershed labels
    const minc1Blob = await (await fetch("/testdata/tps_moving.mnc")).blob();
    const minc1File = new File([minc1Blob], "tps_moving.mnc");
    await openFiles([{ file: minc1File, role: "volume", path: "" }], { replace: false, keepGoing: true });
    const minc1Layer = layers.find((L) => L.name === "tps_moving.mnc");
    expect(!!minc1Layer && /^MINC\s*1/i.test(String((minc1Layer.meta && minc1Layer.meta.format) || "")),
      "MINC 1 test volume loads with MINC 1 format metadata");
    procUI.inputLayerId = minc1Layer.id;
    procUI.userEditedName = false;
    procSyncInputSelection();
    procRenderPanel();
    expect(!!document.querySelector("[data-proc-minc1-notice]"),
      "Selecting a MINC 1 volume displays the transparent MINC 1 -> MINC 2 conversion notice before running");

    const neunBtn = document.querySelector('[data-proc-select-tool="microsam_neun"]');
    expect(!!neunBtn, "microSAM_neun (5-fold ensemble) method button is present separately from native microSAM");
    neunBtn.click();
    await sleep(60);
    const dualHint = document.querySelector("[data-proc-dual-out-hint]");
    expect(!!dualHint && dualHint.textContent.includes("tps_moving_microsam_neun_raw.mnc"),
      "microSAM_neun previews companion binary raw ensemble output filename before running");
    document.getElementById("btnProcRun").click();
    const neunDone = await waitUntil(
      () => layers.some((L) => L.name === "tps_moving_microsam_neun_raw.mnc" && L.kind === "labels") &&
        layers.some((L) => L.name === "tps_moving_microsam_neun_ais.mnc" && L.kind === "labels"),
      12000,
    );
    expect(neunDone, "microSAM_neun completes and auto-opens BOTH binary raw ensemble and AIS watershed label layers");
    document.querySelector('[data-proc-select-tool="fondue"]').click();
    await sleep(60);

    // Step 1b: Process a browser-dropped file (no givenPath, only sourceFile) into a different writable output folder
    const droppedBlob = await (await fetch("/testdata/rB.nii.gz")).blob();
    const droppedFile = new File([droppedBlob], "dropped_rB.nii.gz");
    await openFiles([{ file: droppedFile, role: "volume", path: "" }], { replace: false, keepGoing: true });
    const droppedLayer = layers.find((L) => L.name === "dropped_rB.nii.gz");
    expect(!!droppedLayer && !droppedLayer.givenPath && droppedLayer.sourceFile instanceof Blob,
      "dragged/dropped volume keeps sourceFile handle even without a host disk path");
    procUI.inputLayerId = droppedLayer.id;
    procUI.userEditedName = false;
    procSyncInputSelection();
    // Choose a different existing writable folder (parent of outputDir, outside the opened file's folder!)
    const altDir = procSplitDirAndName(procUI.outputDir).dir;
    procUI.outputDir = altDir;
    procUI.userEditedDir = true;
    procRenderPanel();
    expect(document.getElementById("btnProcRun").disabled === false,
      "Run button is enabled for browser-dropped volume (stages automatically)");
    document.getElementById("btnProcRun").click();
    const droppedDone = await waitUntil(
      () => procUI.history.some((h) => h.job && h.job.output_name === "dropped_rB_fondue.nii.gz") &&
        layers.some((L) => L.name === "dropped_rB_fondue.nii.gz"),
      12000,
    );
    expect(droppedDone, "browser-dropped volume stages automatically, writes to custom output folder, and auto-loads");
    expect(ui50.ws === "process" && shown("wsProcess"),
      "Processing Tools tab remains visible after dropped-file run completes");

    // Simulated disconnect must NOT vanish #wsProcess or kick user out; Reconnect button recovers cleanly
    launcherFailed("gone", "Simulated disconnect");
    await sleep(60);
    expect(shown("wsProcess") && ui50.ws === "process" && !!document.querySelector('[data-proc-act="reconnect"]'),
      "Processing Tools tab stays visible with Reconnect button if launcher temporarily disconnects");
    document.querySelector('[data-proc-act="reconnect"]').click();
    await waitUntil(() => procIsEnabled() && document.querySelectorAll("[data-proc-select-tool]").length === 8, 6000);
    expect(procIsEnabled() && shown("wsProcess"), "Reconnect button restores launcher Processing Tools cleanly");

    // Reset outputDir back to rA's folder and chain rA_fondue.nii.gz -> GOUHFI
    procUI.userEditedDir = false;
    const fondueEntry = procUI.history.find((h) => h.job && h.job.output_name === "rA_fondue.nii.gz");
    const chainBtn = fondueEntry ? document.querySelector(`[data-proc-chain="${fondueEntry.layerId}"]`) : document.querySelector("[data-proc-chain]");
    expect(!!chainBtn, "'Use as next input' chaining button appears for denoised volume output");
    chainBtn.click();
    await sleep(60);
    const fondueLayer = layers.find((L) => L.name === "rA_fondue.nii.gz");
    expect(procUI.inputLayerId === fondueLayer.id, "chaining switches input layer directly to rA_fondue.nii.gz");

    // Step 2: Run GOUHFI (mock) on rA_fondue.nii.gz -> auto-loads label map -> Fine-tune in Display
    document.querySelector('[data-proc-select-tool="gouhfi"]').click();
    await sleep(60);
    expect((document.getElementById("procOutName").value || "") === "rA_fondue_gouhfi.nii.gz",
      `output filename auto-updates for chained input (${document.getElementById("procOutName").value})`);
    document.getElementById("btnProcRun").click();
    const gouhfiDone = await waitUntil(
      () => procUI.history.some((h) => h.job && h.job.output_name === "rA_fondue_gouhfi.nii.gz") &&
        layers.some((L) => L.name === "rA_fondue_gouhfi.nii.gz" && L.kind === "labels"),
      12000,
    );
    expect(gouhfiDone, "GOUHFI run completes and auto-loads rA_fondue_gouhfi.nii.gz as a label map layer");

    // One-click handoff: "Fine-tune in Display" opens Display + New Segmentation dialog from the predicted label layer
    const ftBtn = document.querySelector("[data-proc-finetune]");
    expect(!!ftBtn, "'Fine-tune in Display' button appears for predicted segmentation label output");
    ftBtn.click();
    await sleep(120);
    expect(ui50.ws === "display" && document.body.dataset.ws === "display",
      "'Fine-tune in Display' switches cleanly back to Display workspace");
    const newSegModal = document.getElementById("newSegModal");
    expect(!!newSegModal && !newSegModal.classList.contains("hidden"),
      "'Fine-tune in Display' opens MARVIN's editable segmentation dialog pre-linked to the predicted mask");
    if (typeof closeModal === "function") closeModal("newSegModal");
  };
})();
