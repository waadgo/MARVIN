      /*************************************************************************
       * 42. MARVIN 1.6: PROCESSING TOOLS WORKSPACE TAB (LOCAL APPTAINER RUNNER)
       *************************************************************************/
      // SPDX-License-Identifier: MIT
      //
      // PURPOSE
      //   Adds a dedicated "Processing Tools" workspace tab beside Display and Register
      //   that shares MARVIN's existing Display slice views, open layers list, and
      //   segmentation editor without modifying Display or Register behavior:
      //     - Enabled by default ONLY when MARVIN was opened from the terminal launcher
      //       (`launcherUI.state === "on" && launcherUI.processing === true`). When
      //       `marvin.html` is opened standalone (offline browser or iPad), the tab and
      //       panel stay completely hidden (zero added visible words or controls).
      //     - Never forces or auto-downloads containers: uninstalled tools display the
      //       exact manual terminal command (`marvin --download-tools <id>` or
      //       `marvin --register-tool <id> /path/to/file.sif`) plus a local `.sif` picker.
      //     - Runs installed Apptainer/Singularity containers locally through `marvin_open.py`
      //       on GPU (`--nv`) by default when detected via `nvidia-smi`, with CPU fallback.
      //     - Streams live terminal logs, supports clean cancellation, auto-loads finished
      //       volumes and label maps directly into the current MARVIN session (no reopen),
      //       chains outputs to the next step ("Use as next input"), and promotes predicted
      //       label maps straight into Display's brush/eraser editor ("Fine-tune in Display").
      //     - Shows full authors, license, paper DOIs, BibTeX copy, and provenance sidecars.
      //
      // DEPENDENCIES
      //   Uses `01_core.js`, `01e_ui.js`, `12_layers.js`, `16_open.js`, `18_leftbar.js`,
      //   `20_ui50.js`, `29_launcher.js`, `34_canvasplus.js`.
      //   Documentation level: ULTRA (AGENTS.md §6).

      // Central state object for the Processing Tools workspace tab.
      //   loaded:          true once `/api/proc/status` and `/api/proc/tools` have answered.
      //   loading:         true while refreshing status/catalog from the launcher.
      //   status:          latest `/api/proc/status` object (runtime, gpus, search_dirs, minc_bridge).
      //   tools:           array of 7 resolved tool descriptors returned by `/api/proc/tools`.
      //   selectedToolId:  currently chosen method id ("fondue", "raven", "gouhfi", ...).
      //   inputLayerId:    `L.id` of the currently selected open volume layer.
      //   paramsByTool:    per-tool parameter values keyed by `tool.id`.
      //   useGpu:          boolean (defaults true whenever a GPU is detected).
      //   gpuTouched:      true once the user explicitly toggles the GPU checkbox.
      //   outputDir:       target folder path on the workstation.
      //   outputName:      target filename inside `outputDir`.
      //   userEditedDir:   true if the user manually edited/browsed the output folder.
      //   userEditedName:  true if the user manually typed an output filename.
      //   overwrite:       explicit opt-in to replace an existing output file (default false).
      //   activeJob:       snapshot object of the running or most recent job.
      //   logOffset:       next incremental log line offset requested during polling.
      //   pollTimer:       setTimeout handle for `/api/proc/job` polling.
      //   history:         list of finished runs in this browser session (`{ job, layerId }`).
      //   browse:          active inline workstation browser state (`null` when closed).
      //   error:           last user-facing error banner text inside the panel.
      //   bound:           true once delegated DOM listeners are attached to `#procPanelBody`.
      const procUI = {
        loaded: false,
        loading: false,
        status: null,
        tools: [],
        selectedToolId: "fondue",
        inputLayerId: null,
        paramsByTool: {},
        useGpu: true,
        gpuTouched: false,
        outputDir: "",
        outputName: "",
        userEditedDir: false,
        userEditedName: false,
        overwrite: false,
        autoOpen: true,
        activeJob: null,
        logOffset: 0,
        pollTimer: null,
        reconnectTimer: null,
        reconnectTries: 0,
        history: [],
        browse: null,
        error: "",
        bound: false,
        showLog: true,
        polling: false,
        staging: false,
      };

      // Polling interval (milliseconds) while a background Apptainer job is queued or running.
      const PROC_POLL_MS = 700;

      // Return true when the terminal launcher is currently connected and advertises Processing Tools.
      function procIsEnabled() {
        return typeof launcherUI === "object" && !!launcherUI && launcherUI.state === "on" && launcherUI.processing === true;
      }

      // Return true when the Processing Tools tab should remain visible (connected OR connected earlier in this
      // terminal-launched session — never silently hides the tab on a transient disconnect).
      function procTabVisible() {
        return typeof launcherUI === "object" && !!launcherUI && (launcherUI.processing === true || launcherUI.hadProcessing === true);
      }

      // Show or hide the top-bar "Processing Tools" tab button to match launcher availability.
      // Called by `launcherPing()` and `launcherFailed()` in `29_launcher.js`.
      function procSyncLauncherState() {
        const visible = procTabVisible();
        const enabled = procIsEnabled();
        const btn = document.getElementById("wsProcess");
        if (btn) btn.classList.toggle("hidden", !visible);
        if (document.body) document.body.classList.toggle("dp-has-proc", visible);
        if (typeof dpcFitChips === "function") dpcFitChips();
        // Only leave Processing Tools when the page was NEVER launched with Processing Tools enabled.
        if (!visible && typeof ui50 === "object" && ui50 && ui50.ws === "process" && typeof setWorkspaceMode === "function") {
          setWorkspaceMode("display");
        }
        if (visible) {
          procBindEvents();
          if (enabled && !procUI.loaded && !procUI.loading) procRefreshBackend(false);
          else if (typeof ui50 === "object" && ui50 && ui50.ws === "process") procRenderPanel();
        }
      }

      // Called by `setWorkspaceMode("process")` when the user switches into Processing Tools.
      // Ensures the Processing Tools card is pinned, unfolded, and visible in the dock, then refreshes state.
      function procWorkspaceActivated() {
        if (!procTabVisible()) return;
        procBindEvents();
        if (typeof dpcLayout === "object" && dpcLayout && dpcLayout.process) {
          if (!Array.isArray(dpcLayout.process.pins) || !dpcLayout.process.pins.includes("proc")) {
            dpcLayout.process.pins = ["proc", "files"];
          }
          dpcLayout.dockHidden = false;
          if (typeof dpcSave === "function") dpcSave();
        }
        if (typeof leftBar === "object" && leftBar && leftBar.open && !leftBar.open.proc) {
          if (typeof setLeftSection === "function") setLeftSection("proc", true);
        }
        if (typeof dpcRefresh === "function") dpcRefresh();
        procSyncInputSelection();
        procRenderPanel();
        if (procIsEnabled() && !procUI.loaded && !procUI.loading) procRefreshBackend(true);
      }

      // Send a JSON POST request to a key-authenticated launcher `/api/proc/*` route.
      async function procPostJson(route, payload, queryParams = {}) {
        if (!procIsEnabled()) {
          return { ok: false, status: 0, error: "Terminal launcher is not connected." };
        }
        const url = launcherAddress(route, queryParams);
        let response;
        try {
          response = await window.fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json; charset=utf-8" },
            body: JSON.stringify(payload || {}),
            cache: "no-store",
          });
        } catch (err) {
          return { ok: false, status: 0, error: (err && err.message) || "Launcher did not answer." };
        }
        let text = "";
        try {
          text = (await response.text()).trim();
        } catch (err) {
          text = "";
        }
        let parsed = null;
        try {
          parsed = text ? JSON.parse(text) : {};
        } catch (err) {
          parsed = null;
        }
        if (!response.ok) {
          const msg = (parsed && (parsed.error || parsed.message)) || text || `HTTP ${response.status}`;
          return { ok: false, status: response.status, error: msg, data: parsed };
        }
        return { ok: true, status: response.status, data: parsed || {} };
      }

      // Fetch live runtime/GPU status and the 7-tool hybrid catalog from `marvin_open.py`.
      async function procRefreshBackend(showBannerOnError = false) {
        if (!procIsEnabled() || procUI.loading) return;
        procUI.loading = true;
        procUI.error = "";
        procRenderPanel();
        let completedToLoad = null;
        try {
          const [stRes, toolsRes] = await Promise.all([
            launcherRequest("/api/proc/status", {}, "json"),
            launcherRequest("/api/proc/tools", {}, "json"),
          ]);
          if (stRes.ok && stRes.data && stRes.data.ok) {
            procUI.status = stRes.data;
            if (!procUI.gpuTouched) {
              procUI.useGpu = !!stRes.data.gpu_available;
            }
            const srvJob = stRes.data.active_job || stRes.data.latest_job || null;
            const localIsRunning = !!(procUI.activeJob && (procUI.activeJob.status === "queued" || procUI.activeJob.status === "running"));
            const srvIsRunning = !!(srvJob && (srvJob.status === "queued" || srvJob.status === "running"));
            // Guard against a stale `/api/proc/status` response (carrying an older finished `latest_job`)
            // overwriting a newer job that was just launched while the refresh request was in flight.
            if (srvJob && (!localIsRunning || srvIsRunning || (procUI.activeJob && procUI.activeJob.job_id === srvJob.job_id))) {
              const sameJob = procUI.activeJob && procUI.activeJob.job_id === srvJob.job_id;
              if (!sameJob || procUI.activeJob.status !== srvJob.status) {
                procUI.activeJob = srvJob;
                procUI.logOffset = srvJob.log_next_offset || (Array.isArray(srvJob.log_lines) ? srvJob.log_lines.length : 0);
              }
              if (srvJob.status === "queued" || srvJob.status === "running") {
                procSchedulePoll();
              } else if (srvJob.status === "done" && !procUI.history.some((h) => h.job && h.job.job_id === srvJob.job_id)) {
                // Recover and auto-open a job that finished while the browser was briefly disconnected.
                completedToLoad = srvJob;
              }
            }
          } else if (showBannerOnError) {
            procUI.error = stRes.text || "Could not query launcher processing status.";
          }
          if (toolsRes.ok && toolsRes.data && Array.isArray(toolsRes.data.tools)) {
            procUI.tools = toolsRes.data.tools;
            procInitToolParams();
            // On first load, default to the first ready tool if the current selection is not installed.
            if (!procUI.loaded) {
              const firstReady = procUI.tools.find((t) => t.available);
              if (firstReady) procUI.selectedToolId = firstReady.id;
            }
          } else if (showBannerOnError && !procUI.error) {
            procUI.error = toolsRes.text || "Could not load Processing Tools catalog.";
          }
          procUI.loaded = true;
          procSyncInputSelection();
        } finally {
          procUI.loading = false;
          procRenderPanel();
        }
        if (completedToLoad) {
          await procHandleJobCompleted(completedToLoad);
        }
      }

      // Initialize missing parameter entries in `procUI.paramsByTool` from catalog defaults and saved config.
      function procInitToolParams() {
        for (const tool of procUI.tools) {
          if (!procUI.paramsByTool[tool.id]) procUI.paramsByTool[tool.id] = {};
          const bag = procUI.paramsByTool[tool.id];
          for (const p of tool.params || []) {
            if (bag[p.id] === undefined) {
              if (p.id === "checkpoint_path" && tool.default_checkpoint) bag[p.id] = tool.default_checkpoint;
              else if ((p.id === "weights_dir" || p.id === "folds_dir") && tool.weights_dir) bag[p.id] = tool.weights_dir;
              else bag[p.id] = p.default;
            }
          }
        }
      }

      // Return the catalog descriptor of the currently selected tool (or null before load).
      function procSelectedTool() {
        return procUI.tools.find((t) => t.id === procUI.selectedToolId) || procUI.tools[0] || null;
      }

      // Return all currently open non-demo volume layers in MARVIN's layer order.
      function procOpenVolumeLayers() {
        if (typeof layers === "undefined" || !Array.isArray(layers) || (typeof isDemo !== "undefined" && isDemo)) return [];
        return layers.filter((L) => L && L.kind === "volume");
      }

      // Return the best absolute disk path known for layer `L` (empty string for in-memory/dropped files).
      function procLayerDiskPath(L) {
        if (!L) return "";
        const p = String(L.givenPath || L.fullPath || L.procStagedPath || "").trim();
        return p.startsWith("/") || /^[A-Za-z]:[\\/]/.test(p) ? p : "";
      }

      // Return true when `L` can be processed locally: either it already has a host disk path, or it carries
      // its browser File/Blob handle (dragged-and-dropped / opened via file picker) so MARVIN can stage it.
      function procLayerCanRun(L) {
        if (!L) return false;
        return !!procLayerDiskPath(L) || (typeof Blob !== "undefined" && L.sourceFile instanceof Blob);
      }

      // Return the default writable output folder when a layer has no host disk path (e.g. dropped file).
      function procFallbackOutputDir() {
        if (procUI.status && procUI.status.default_output_dir) return String(procUI.status.default_output_dir);
        if (typeof launcherUI === "object" && Array.isArray(launcherUI.roots) && launcherUI.roots.length) {
          return String(launcherUI.roots[0]);
        }
        return "";
      }

      // Upload a browser-dropped File/Blob to `POST /api/proc/stage_input` so local containers can read it.
      async function procStageDroppedInput(layer) {
        if (!layer || !(layer.sourceFile instanceof Blob)) {
          return { ok: false, error: "The selected volume has no disk path and no browser file handle to stage." };
        }
        if (layer.procStagedPath) {
          return { ok: true, path: layer.procStagedPath };
        }
        const rawName = String(layer.fileName || layer.name || "dropped_volume.nii.gz").trim();
        const url = launcherAddress("/api/proc/stage_input", { name: rawName });
        procUI.staging = true;
        procRenderPanel();
        try {
          const response = await window.fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/octet-stream" },
            body: layer.sourceFile,
            cache: "no-store",
          });
          const text = (await response.text()).trim();
          let parsed = null;
          try {
            parsed = text ? JSON.parse(text) : {};
          } catch (err) {
            parsed = null;
          }
          if (!response.ok || !parsed || !parsed.ok || !parsed.path) {
            const msg = (parsed && parsed.error) || text || `HTTP ${response.status}`;
            return { ok: false, error: `Could not stage dropped file locally: ${msg}` };
          }
          layer.procStagedPath = String(parsed.path);
          return { ok: true, path: layer.procStagedPath };
        } catch (err) {
          return { ok: false, error: `Could not stage dropped file locally: ${(err && err.message) || err}` };
        } finally {
          procUI.staging = false;
          procRenderPanel();
        }
      }

      // Return parent directory and filename from a POSIX or Windows path.
      function procSplitDirAndName(fullPath) {
        const s = String(fullPath || "").trim();
        const idx = Math.max(s.lastIndexOf("/"), s.lastIndexOf("\\"));
        if (idx < 0) return { dir: "", name: s };
        return { dir: s.slice(0, idx) || "/", name: s.slice(idx + 1) };
      }

      // Split neuroimaging filename into `{ stem, ext }` preserving `.nii.gz` and `.mnc.gz`.
      function procSplitNeuroName(fileName) {
        const s = String(fileName || "");
        const lower = s.toLowerCase();
        for (const ext of [".nii.gz", ".mnc.gz", ".nii", ".mnc", ".mgz", ".mgh"]) {
          if (lower.endsWith(ext)) return { stem: s.slice(0, s.length - ext.length), ext: s.slice(s.length - ext.length) };
        }
        const dot = s.lastIndexOf(".");
        return dot > 0 ? { stem: s.slice(0, dot), ext: s.slice(dot) } : { stem: s || "output", ext: ".nii.gz" };
      }

      // Suggest a clear, non-clobbering output filename for `(layer, tool)`.
      function procBuildSuggestedOutputName(layer, tool) {
        const baseName = (layer && layer.name) || "volume.nii.gz";
        const { stem, ext } = procSplitNeuroName(baseName);
        const suffix = (tool && tool.output_suffix) || "_processed";
        let targetExt = ext;
        if (tool && Array.isArray(tool.native_extensions) && tool.native_extensions.length) {
          const extsLower = tool.native_extensions.map((e) => String(e).toLowerCase());
          const bridgeOk = !!(procUI.status && procUI.status.minc_bridge && procUI.status.minc_bridge.available);
          // Keep .mnc when natively supported or when MINC bridge is available; otherwise prefer .nii.gz.
          if (!extsLower.includes(ext.toLowerCase()) && !(tool.minc_bridge_supported && bridgeOk)) {
            targetExt = extsLower.includes(".nii.gz") ? ".nii.gz" : extsLower[0];
          }
        }
        return `${stem}${suffix}${targetExt}`;
      }

      // Sync input layer selection and auto-suggested output folder/filename when layers or tool change.
      function procSyncInputSelection() {
        const vols = procOpenVolumeLayers();
        let chosen = vols.find((L) => L.id === procUI.inputLayerId) || null;
        if (!chosen && typeof selectedLayer === "object" && selectedLayer && selectedLayer.kind === "volume") {
          chosen = vols.find((L) => L.id === selectedLayer.id) || null;
        }
        if (!chosen && vols.length) chosen = vols[0];
        procUI.inputLayerId = chosen ? chosen.id : null;
        const tool = procSelectedTool();
        if (chosen) {
          const realDiskPath = String(chosen.givenPath || chosen.fullPath || "").trim();
          if (!procUI.userEditedDir) {
            if (realDiskPath && (realDiskPath.startsWith("/") || /^[A-Za-z]:[\\/]/.test(realDiskPath))) {
              procUI.outputDir = procSplitDirAndName(realDiskPath).dir;
            } else if (!procUI.outputDir) {
              procUI.outputDir = procFallbackOutputDir();
            }
          }
          if (!procUI.userEditedName && tool) {
            procUI.outputName = procBuildSuggestedOutputName(chosen, tool);
          }
        }
      }

      // Hook called from `renderLeftBarInfo()` whenever MARVIN's open layer list changes.
      function procLayersChanged() {
        if (!procTabVisible()) return;
        procSyncInputSelection();
        if (typeof ui50 === "object" && ui50 && ui50.ws === "process") {
          procRenderPanel();
        }
      }

      // Copy text to clipboard (with a toast confirmation and fallback if clipboard API is unavailable).
      async function procCopyText(text, label) {
        const value = String(text || "");
        if (!value) return;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(value);
            showToast(`Copied ${label}`);
            return;
          }
        } catch (err) {}
        // Fallback: temporary offscreen textarea so copy works on HTTP 127.0.0.1 in every browser.
        try {
          const ta = document.createElement("textarea");
          ta.value = value;
          ta.style.position = "fixed";
          ta.style.left = "-9999px";
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          ta.remove();
          showToast(`Copied ${label}`);
        } catch (err) {
          showToast(`Select and copy the ${label} text directly.`);
        }
      }

      // Combine unique BibTeX citations for MARVIN plus every processing method completed in this session.
      function procCopySessionBibtex() {
        const seen = new Set();
        const blocks = [
          "@software{adamegonzalez2026marvin,\n" +
            "  title={MARVIN: Walter's MAgnetic Resonance images Visualization INterface},\n" +
            "  author={Adame Gonzalez, Walter},\n" +
            `  version={${typeof APP_VERSION === "string" ? APP_VERSION.split(" ")[0] : "1.6"}},\n` +
            "  year={2026},\n" +
            "  url={https://github.com/waadgo/MARVIN}\n" +
            "}",
        ];
        for (const item of procUI.history) {
          for (const cite of (item.job && item.job.citations) || []) {
            if (cite && cite.bibtex && !seen.has(cite.bibtex)) {
              seen.add(cite.bibtex);
              blocks.push(cite.bibtex);
            }
          }
        }
        procCopyText(blocks.join("\n\n"), "session BibTeX citations");
      }

      // Open the inline workstation browser for Output folder, `.sif` container, `.pt` checkpoint, or weights folder.
      // All Processing Tools folder/file browsing routes through `/api/proc/browse` so users can navigate freely
      // across workstation folders (unless `--strict-roots` was explicitly passed).
      async function procOpenBrowse(kind, targetParamId = "") {
        const bKind = kind === "out_dir" || kind === "weights_dir" ? "dir" : kind;
        const startDir =
          kind === "out_dir"
            ? String(procUI.outputDir || "").trim() || procFallbackOutputDir()
            : "";
        const params = startDir ? { dir: startDir, kind: bKind } : { kind: bKind };
        let got = await launcherRequest("/api/proc/browse", params, "json");
        // If a typed startDir does not exist yet, fall back cleanly to the root chips view instead of failing.
        if (!got.ok && startDir) {
          got = await launcherRequest("/api/proc/browse", { kind: bKind }, "json");
        }
        const res = got.ok ? Object.assign({ ok: true }, got.data || {}) : { ok: false, error: got.text || "Cannot browse." };
        procUI.browse = { kind, targetParamId, data: res };
        procRenderPanel();
      }

      // Navigate inside the inline workstation browser to directory `dirPath`.
      async function procBrowseNavigate(dirPath) {
        if (!procUI.browse) return;
        const kind = procUI.browse.kind;
        const bKind = kind === "out_dir" || kind === "weights_dir" ? "dir" : kind;
        const got = await launcherRequest("/api/proc/browse", { dir: dirPath, kind: bKind }, "json");
        const res = got.ok ? Object.assign({ ok: true }, got.data || {}) : { ok: false, error: got.text || "Cannot browse." };
        procUI.browse.data = res;
        procRenderPanel();
      }

      // Handle picking a file or confirming the current folder inside the inline workstation browser.
      async function procBrowseSelect(selectedPath) {
        if (!procUI.browse || !selectedPath) return;
        const { kind, targetParamId } = procUI.browse;
        const tool = procSelectedTool();
        if (kind === "out_dir") {
          procUI.outputDir = selectedPath;
          procUI.userEditedDir = true;
          procUI.browse = null;
          procRenderPanel();
          return;
        }
        if (kind === "sif" && tool) {
          const reg = await procPostJson("/api/proc/register", { tool_id: tool.id, sif_path: selectedPath });
          if (!reg.ok) {
            procUI.error = reg.error || "Could not register container.";
            procRenderPanel();
            return;
          }
          procUI.browse = null;
          procUI.error = "";
          showToast(`Linked ${tool.name} container: ${selectedPath}`);
          await procRefreshBackend(true);
          return;
        }
        if ((kind === "checkpoint" || kind === "weights_dir") && tool) {
          const paramKey = targetParamId || (kind === "checkpoint" ? "checkpoint_path" : "weights_dir");
          if (!procUI.paramsByTool[tool.id]) procUI.paramsByTool[tool.id] = {};
          procUI.paramsByTool[tool.id][paramKey] = selectedPath;
          // Persist chosen local checkpoint/weights path in user's private tools.json for convenience.
          const regBody = { tool_id: tool.id };
          if (kind === "checkpoint") regBody.checkpoint_path = selectedPath;
          else regBody.weights_dir = selectedPath;
          await procPostJson("/api/proc/register", regBody);
          procUI.browse = null;
          procUI.error = "";
          showToast(`Selected ${kind === "checkpoint" ? "local checkpoint" : "weights folder"}: ${selectedPath}`);
          procRenderPanel();
        }
      }

      // Start the currently configured tool via `POST /api/proc/run` and begin polling live logs.
      async function procRunSelectedTool() {
        const tool = procSelectedTool();
        if (!tool || procUI.staging) return;
        const vols = procOpenVolumeLayers();
        const inputLayer = vols.find((L) => L.id === procUI.inputLayerId) || null;
        if (!inputLayer) {
          procUI.error = "Open a volume first before running a processing tool.";
          procRenderPanel();
          return;
        }
        if (!tool.available) {
          procUI.error = `${tool.name} is not installed locally. Run "${tool.download_command}" in a terminal or locate an existing .sif file.`;
          procRenderPanel();
          return;
        }
        let inputPath = procLayerDiskPath(inputLayer);
        let stagedDropped = false;
        if (!inputPath) {
          if (typeof Blob !== "undefined" && inputLayer.sourceFile instanceof Blob) {
            procUI.error = "";
            showToast(`Staging dropped file ${inputLayer.name} for local processing…`);
            const staged = await procStageDroppedInput(inputLayer);
            if (!staged.ok) {
              procUI.error = staged.error;
              procRenderPanel();
              return;
            }
            inputPath = staged.path;
            stagedDropped = true;
          } else {
            procUI.error = "The selected volume has no disk path or browser file handle. Re-open or drop the file again.";
            procRenderPanel();
            return;
          }
        }
        const rawRealDisk = String(inputLayer.givenPath || inputLayer.fullPath || "").trim();
        const defaultDir =
          rawRealDisk && (rawRealDisk.startsWith("/") || /^[A-Za-z]:[\\/]/.test(rawRealDisk))
            ? procSplitDirAndName(rawRealDisk).dir
            : procFallbackOutputDir();
        const outDir = String(procUI.outputDir || "").trim() || defaultDir;
        if (!outDir) {
          procUI.error = "Choose an existing writable Output folder first (click Browse… or type a folder path).";
          procRenderPanel();
          return;
        }
        if (stagedDropped && !procUI.outputDir) {
          procUI.outputDir = outDir;
        }
        const outName = String(procUI.outputName || "").trim() || procBuildSuggestedOutputName(inputLayer, tool);
        procUI.error = "";
        const res = await procPostJson("/api/proc/run", {
          tool_id: tool.id,
          input_path: inputPath,
          output_dir: outDir,
          output_name: outName,
          use_gpu: !!(procUI.useGpu && procUI.status && procUI.status.gpu_available),
          overwrite: !!procUI.overwrite,
          params: Object.assign({}, procUI.paramsByTool[tool.id] || {}),
        });
        if (!res.ok) {
          procUI.error = res.error || "Could not start processing job.";
          procRenderPanel();
          return;
        }
        procUI.activeJob = res.data.job || null;
        procUI.logOffset = (procUI.activeJob && procUI.activeJob.log_next_offset) || 0;
        procUI.showLog = true;
        showToast(`Started ${tool.name} (${procUI.activeJob && procUI.activeJob.use_gpu ? "GPU" : "CPU"})…`);
        procRenderPanel();
        procSchedulePoll();
      }

      // Schedule the next `/api/proc/job` poll while a job is running.
      function procSchedulePoll() {
        if (procUI.pollTimer) {
          clearTimeout(procUI.pollTimer);
          procUI.pollTimer = null;
        }
        procUI.pollTimer = setTimeout(() => {
          procUI.pollTimer = null;
          procPollJob();
        }, PROC_POLL_MS);
      }

      // Schedule silent background reconnect attempts when a poll hiccups during an active run.
      function procScheduleAutoReconnect() {
        if (procUI.reconnectTimer || procUI.reconnectTries >= 12) return;
        procUI.reconnectTries += 1;
        procUI.reconnectTimer = setTimeout(async () => {
          procUI.reconnectTimer = null;
          if (!procTabVisible() || procIsEnabled()) {
            procUI.reconnectTries = 0;
            return;
          }
          if (typeof launcherPing === "function") {
            const ok = await launcherPing();
            if (ok) {
              procUI.reconnectTries = 0;
              await procRefreshBackend(false);
              return;
            }
          }
          if (procUI.activeJob && (procUI.activeJob.status === "queued" || procUI.activeJob.status === "running")) {
            procScheduleAutoReconnect();
          }
        }, 2500);
      }

      // Poll incremental logs and status of `procUI.activeJob`; auto-load output when status becomes "done".
      async function procPollJob() {
        if (!procUI.activeJob || !procIsEnabled() || procUI.polling) return;
        procUI.polling = true;
        try {
          const jobId = procUI.activeJob.job_id;
          const got = await launcherRequest("/api/proc/job", { id: jobId, offset: procUI.logOffset }, "json");
          if (!got.ok || !got.data || !got.data.ok) {
            procUI.error = got.text || "Lost contact with processing job.";
            procRenderPanel();
            if (got.code === "gone") procScheduleAutoReconnect();
            return;
          }
          procUI.reconnectTries = 0;
          const snap = got.data;
          const existingLines = Array.isArray(procUI.activeJob.log_lines) ? procUI.activeJob.log_lines : [];
          const newLines = Array.isArray(snap.log_lines) ? snap.log_lines : [];
          snap.log_lines = existingLines.concat(newLines);
          procUI.logOffset = snap.log_next_offset || snap.log_lines.length;
          procUI.activeJob = snap;
          procRenderPanel();

          if (snap.status === "queued" || snap.status === "running") {
            procSchedulePoll();
            return;
          }
          if (snap.status === "done") {
            await procHandleJobCompleted(snap);
          } else if (snap.status === "failed") {
            procUI.error = snap.error || `${snap.tool_name} failed.`;
            showToast(`${snap.tool_name} failed: ${procUI.error}`);
            procRenderPanel();
          } else if (snap.status === "cancelled") {
            showToast(`${snap.tool_name} cancelled.`);
            procRenderPanel();
          }
        } finally {
          procUI.polling = false;
        }
      }

      // Cancel the currently running job via `POST /api/proc/cancel`.
      async function procCancelActiveJob() {
        if (!procUI.activeJob) return;
        const res = await procPostJson("/api/proc/cancel", { job_id: procUI.activeJob.job_id }, { id: procUI.activeJob.job_id });
        if (!res.ok) {
          procUI.error = res.error || "Could not cancel job.";
          procRenderPanel();
          return;
        }
        showToast("Stopping running container…");
        procSchedulePoll();
      }

      // Derive the companion binary raw-ensemble filename shown beside a `microSAM_neun` AIS filename.
      function procDeriveNeunRawName(aisName) {
        const { stem, ext } = procSplitNeuroName(aisName || "output_microsam_neun_ais.mnc");
        const rawStem = stem.toLowerCase().endsWith("_ais") ? `${stem.slice(0, -4)}_raw` : `${stem}_raw`;
        return `${rawStem}${ext}`;
      }

      // Return the normalized list of outputs for `job` (1 item for single-output tools; 2 for microSAM_neun).
      function procJobOutputsList(job) {
        if (!job) return [];
        if (Array.isArray(job.outputs) && job.outputs.length) {
          return job.outputs.map((item, idx) => ({
            index: Number.isInteger(item.index) ? item.index : idx,
            path: String(item.path || job.output_path || ""),
            name: String(item.name || procSplitDirAndName(item.path || job.output_path || "").name || "output.nii.gz"),
            role: item.role === "labels" ? "labels" : "volume",
            label: String(item.label || ""),
          }));
        }
        if (!job.output_path) return [];
        return [
          {
            index: 0,
            path: String(job.output_path),
            name: String(job.output_name || procSplitDirAndName(job.output_path).name || "output.nii.gz"),
            role: job.output_role === "labels" ? "labels" : "volume",
            label: "",
          },
        ];
      }

      // Fetch and open one output item from a completed job as a new layer in MARVIN (without reopening MARVIN).
      // Uses `GET /api/proc/output?id=<job_id>&index=<k>` directly so browser tracker blockers
      // (e.g. uBlock Origin Lite blocking `/api/stat?`) never trigger a false disconnect when auto-opening outputs.
      async function procOpenSingleOutput(job, outItem) {
        if (!job || !outItem || !outItem.path) return null;
        let loadedLayer = null;
        try {
          let fileObj = null;
          let resolvedPath = outItem.path;
          let loadErrText = "";
          if (job.job_id) {
            const direct = await launcherRequest("/api/proc/output", { id: job.job_id, index: outItem.index }, "file");
            if (direct.ok && direct.data) {
              fileObj = new File([direct.data], outItem.name);
            } else if (direct.status === 404) {
              // Compatibility fallback if talking to an older launcher without `/api/proc/output`.
              const found = await launcherFindPath(outItem.path);
              if (found && found.file) {
                fileObj = found.file;
                resolvedPath = found.path || outItem.path;
              } else {
                loadErrText = (found && found.text) || direct.text || "unavailable";
              }
            } else {
              loadErrText = direct.text || "unavailable";
            }
          } else {
            const found = await launcherFindPath(outItem.path);
            if (found && found.file) {
              fileObj = found.file;
              resolvedPath = found.path || outItem.path;
            } else {
              loadErrText = (found && found.text) || "unavailable";
            }
          }
          if (fileObj) {
            const beforeIds = new Set(layers.map((L) => L.id));
            await openFiles(
              [{ file: fileObj, role: outItem.role === "labels" ? "labels" : "volume", path: resolvedPath }],
              { replace: false, keepGoing: true },
            );
            loadedLayer = layers.find((L) => !beforeIds.has(L.id)) || layers[layers.length - 1] || null;
          } else {
            procUI.error = `Output written to ${outItem.path}, but MARVIN could not load it (${loadErrText || "unavailable"}).`;
          }
        } catch (err) {
          procUI.error = `Output written to ${outItem.path}, but loading failed: ${(err && err.message) || err}`;
        }
        return loadedLayer;
      }

      // Fetch and open EVERY output produced by `job` (1 volume/mask for standard tools; BOTH raw binary + AIS watershed for microSAM_neun).
      async function procOpenJobOutputs(job) {
        const outList = procJobOutputsList(job);
        const results = [];
        for (const outItem of outList) {
          const loaded = await procOpenSingleOutput(job, outItem);
          results.push({ output: outItem, layerId: loaded ? loaded.id : null, layer: loaded });
        }
        return results;
      }

      // Auto-load all finished container output volume(s)/mask(s) directly into MARVIN's open layers.
      async function procHandleJobCompleted(job) {
        // Avoid double-loading if a late poll arrives for an already recorded job.
        if (procUI.history.some((h) => h.job && h.job.job_id === job.job_id)) return;
        const wasInProcess = typeof ui50 === "object" && ui50 && ui50.ws === "process";
        const outList = procJobOutputsList(job);
        let openedList = outList.map((output) => ({ output, layerId: null, layer: null }));
        if (procUI.autoOpen) {
          openedList = await procOpenJobOutputs(job);
        }
        const loadedEntries = openedList.filter((x) => x.layer);
        const primaryLoaded = loadedEntries.length ? loadedEntries[loadedEntries.length - 1].layer : null;
        procUI.history.unshift({
          job,
          layerId: primaryLoaded ? primaryLoaded.id : null,
          outputLayers: openedList.map((x) => ({ output: x.output, layerId: x.layerId })),
        });
        // Keep Processing Tools visible and unfolded after loading the new output layer(s).
        if (wasInProcess && procTabVisible()) {
          if (typeof leftBar === "object" && leftBar && leftBar.open && !leftBar.open.proc && typeof setLeftSection === "function") {
            setLeftSection("proc", true);
          }
          if (typeof dpcLayout === "object" && dpcLayout) {
            dpcLayout.dockHidden = false;
            if (typeof dpcRefresh === "function") dpcRefresh();
          }
        }
        if (loadedEntries.length > 1) {
          const names = loadedEntries.map((x) => `#${layerSlot(x.layer)} ${x.layer.name}`).join(" + ");
          showToast(`${job.tool_name} finished (${job.elapsed_seconds} s) — loaded ${names}`);
        } else if (primaryLoaded) {
          showToast(`${job.tool_name} finished (${job.elapsed_seconds} s) — loaded as #${layerSlot(primaryLoaded)} ${primaryLoaded.name}`);
        } else if (!procUI.autoOpen) {
          showToast(`${job.tool_name} finished (${job.elapsed_seconds} s) — saved to ${job.output_name}`);
        }
        procRenderPanel();
      }

      // Set a freshly created volume layer as the next step's input (e.g. FONDUE -> RAVEN -> GOUHFI).
      function procUseLayerAsNextInput(layerId) {
        const L = findLayer(Number(layerId));
        if (!L || L.kind !== "volume") {
          showToast("That layer is no longer open.");
          return;
        }
        procUI.inputLayerId = L.id;
        procUI.userEditedName = false;
        const diskPath = procLayerDiskPath(L);
        if (diskPath && !procUI.userEditedDir) procUI.outputDir = procSplitDirAndName(diskPath).dir;
        const tool = procSelectedTool();
        if (tool) procUI.outputName = procBuildSuggestedOutputName(L, tool);
        procRenderPanel();
        showToast(`Next input set to #${layerSlot(L)} ${L.name}`);
      }

      // Switch straight to Display and open MARVIN's editable segmentation tools on the predicted mask layer.
      function procFineTuneLayerInDisplay(layerId) {
        const L = findLayer(Number(layerId));
        if (!L) {
          showToast("That label layer is no longer open.");
          return;
        }
        setWorkspaceMode("display");
        if (typeof openNewSegmentationDialog === "function") {
          openNewSegmentationDialog({ from: L });
        }
      }

      // MARVIN 1.7: Switch straight to Display 3D view and render 3D surfaces for every mask in a label output.
      function procRenderLayerAllIn3D(layerId) {
        const L = findLayer(Number(layerId));
        if (!L || L.kind !== "labels") {
          showToast("That label layer is no longer open.");
          return;
        }
        setWorkspaceMode("display");
        if (typeof extractAllLabelIsosurfaces === "function") {
          extractAllLabelIsosurfaces(L);
        }
      }

      // Render the inline workstation file/folder picker when `procUI.browse` is open.
      function procBrowseHtml() {
        if (!procUI.browse) return "";
        const { kind, data } = procUI.browse;
        const titles = {
          out_dir: "Choose output folder",
          sif: "Locate existing .sif container",
          checkpoint: "Select local checkpoint (.pt)",
          weights_dir: "Select model weights folder",
        };
        if (!data) return `<div class="dp-proc-card text-fs10 text-slate-400">Loading workstation folders…</div>`;
        if (!data.ok) return `<div class="dp-proc-card text-fs10 text-rose-300">${escapeHtml(data.error || data.text || "Cannot browse folder.")}</div>`;
        const roots = (data.roots || [])
          .map((r) => `<button type="button" class="dp-ss-chip ${r === data.dir ? "dp-on" : ""}" data-proc-bnav="${escapeHtml(r)}">${escapeHtml(r)}</button>`)
          .join("");
        const up = data.parent ? `<button type="button" class="dp-ss-bitem" data-proc-bnav="${escapeHtml(data.parent)}">↑ Parent folder</button>` : "";
        const entries = (data.entries || [])
          .map((e) => {
            if (e.is_dir) {
              return `<button type="button" class="dp-ss-bitem" data-proc-bnav="${escapeHtml(e.path)}">▸ ${escapeHtml(e.name)}/</button>`;
            }
            if (kind === "out_dir" || kind === "weights_dir") return "";
            return `<button type="button" class="dp-ss-bitem flex justify-between gap-2 text-slate-100" data-proc-bpick="${escapeHtml(e.path)}"><span class="truncate">${escapeHtml(e.name)}</span><span class="font-mono-tech text-fs10 text-slate-400">${fmtBytes(e.size || 0)}</span></button>`;
          })
          .filter(Boolean)
          .join("");
        const pickDirBtn =
          (kind === "out_dir" || kind === "weights_dir") && data.dir
            ? `<button type="button" class="dp-btn dp-btn-primary py-0 text-fs10" data-proc-bpick="${escapeHtml(data.dir)}">Use this folder</button>`
            : "";
        return `<div class="dp-proc-card" data-proc-browse>
          <div class="flex items-center justify-between gap-1">
            <span class="font-semibold text-slate-200">${escapeHtml(titles[kind] || "Browse")}</span>
            <div class="flex items-center gap-1">${pickDirBtn}<button type="button" class="dp-btn py-0 text-fs10" data-proc-act="bclose">Close</button></div>
          </div>
          ${data.dir ? `<div class="font-mono-tech text-fs10 text-slate-300 break-all">${escapeHtml(data.dir)}</div>` : ""}
          ${roots ? `<div class="dp-ss-chips">${roots}</div>` : `<div class="text-fs10 text-slate-400">Pass --tools-dir DIR or --root DIR to marvin to browse additional folders.</div>`}
          <div class="dp-ss-blist">${up}${entries || (data.dir ? '<div class="text-slate-400 px-2 py-1 text-fs10">No matching files here.</div>' : "")}</div>
        </div>`;
      }

      // Render dynamic parameter controls for `tool`.
      function procToolParamsHtml(tool) {
        const params = tool.params || [];
        if (!params.length) return "";
        const bag = procUI.paramsByTool[tool.id] || {};
        const rows = [];
        for (const p of params) {
          const val = bag[p.id] !== undefined ? bag[p.id] : p.default;
          const help = p.help ? `<div class="text-fs10 text-slate-400">${escapeHtml(p.help)}</div>` : "";
          if (p.type === "select") {
            const opts = (p.options || [])
              .map((o) => {
                const lbl = (p.option_labels && p.option_labels[o]) || o;
                return `<option value="${escapeHtml(o)}"${String(val) === String(o) ? " selected" : ""}>${escapeHtml(lbl)}</option>`;
              })
              .join("");
            rows.push(`<label class="flex flex-col gap-0.5"><span class="text-fs10 text-slate-300 font-medium">${escapeHtml(p.label)}</span><select class="dp-input text-fs11" data-proc-param="${escapeHtml(p.id)}">${opts}</select>${help}</label>`);
          } else if (p.type === "bool") {
            rows.push(`<label class="flex items-start gap-2 cursor-pointer"><input type="checkbox" data-proc-param="${escapeHtml(p.id)}" data-proc-ptype="bool"${val ? " checked" : ""} /><span><span class="text-fs11 text-slate-200">${escapeHtml(p.label)}</span>${help}</span></label>`);
          } else if (p.type === "int" || p.type === "float") {
            const step = p.type === "int" ? "1" : "0.05";
            rows.push(`<label class="flex flex-col gap-0.5"><span class="text-fs10 text-slate-300 font-medium">${escapeHtml(p.label)}</span><input type="number" step="${step}" min="${p.min ?? ""}" max="${p.max ?? ""}" value="${escapeHtml(val)}" class="dp-input text-fs11 font-mono-tech" data-proc-param="${escapeHtml(p.id)}" data-proc-ptype="${p.type}" />${help}</label>`);
          } else if (p.type === "file_checkpoint" || p.type === "file_optional" || p.type === "dir_optional") {
            const bkind = p.type === "dir_optional" ? "weights_dir" : "checkpoint";
            const cfgCkptCount = Array.isArray(tool.configured_checkpoints) ? tool.configured_checkpoints.length : 0;
            const placeholder =
              p.id === "folds_dir" && cfgCkptCount > 0
                ? `(using ${cfgCkptCount} configured fold checkpoints from tools.json)`
                : p.type === "dir_optional"
                  ? "(default cache folder)"
                  : "(optional: leave blank for default embedded/public weights)";
            rows.push(`<div class="flex flex-col gap-0.5"><span class="text-fs10 text-slate-300 font-medium">${escapeHtml(p.label)}</span><div class="flex gap-1"><input type="text" value="${escapeHtml(val || "")}" placeholder="${escapeHtml(placeholder)}" class="dp-input text-fs10 font-mono-tech flex-1 min-w-0" data-proc-param="${escapeHtml(p.id)}" /><button type="button" class="dp-btn py-0 text-fs10 shrink-0" data-proc-browse-kind="${bkind}" data-proc-browse-param="${escapeHtml(p.id)}">Browse…</button></div>${help}</div>`);
          } else {
            rows.push(`<label class="flex flex-col gap-0.5"><span class="text-fs10 text-slate-300 font-medium">${escapeHtml(p.label)}</span><input type="text" value="${escapeHtml(val || "")}" class="dp-input text-fs11 font-mono-tech" data-proc-param="${escapeHtml(p.id)}" />${help}</label>`);
          }
        }
        return rows.join("");
      }

      // Render the entire `#procPanelBody` UI inside the Inspector dock.
      function procRenderPanel() {
        const body = document.getElementById("procPanelBody");
        const info = document.getElementById("secInfo_proc");
        if (!body) return;
        const readyCount = procUI.tools.filter((t) => t.available).length;
        if (info) {
          info.textContent = procUI.activeJob && (procUI.activeJob.status === "running" || procUI.activeJob.status === "queued")
            ? `Running ${procUI.activeJob.tool_name}`
            : procUI.loaded
              ? `${readyCount}/${procUI.tools.length} ready`
              : "";
        }
        if (!procIsEnabled()) {
          if (procTabVisible()) {
            body.innerHTML = `<div class="dp-proc-card dp-proc-notice-warn">
              <div class="font-semibold">Terminal launcher disconnected</div>
              <div class="text-fs10">${escapeHtml((typeof launcherUI === "object" && launcherUI.error) || "Lost contact with marvin_open.py. Keep the terminal open and click Reconnect.")}</div>
              <div class="flex gap-1.5 pt-1"><button type="button" class="dp-btn dp-btn-primary py-0 text-fs10" data-proc-act="reconnect">Reconnect launcher</button></div>
            </div>`;
          } else {
            body.innerHTML = `<div class="dp-proc-card text-slate-400">Processing Tools are only active when MARVIN is opened from the terminal launcher (<code>marvin</code>).</div>`;
          }
          return;
        }

        const st = procUI.status;
        const rt = st && st.runtime;
        const gpus = (st && st.gpus) || [];
        const hasGpu = gpus.length > 0;
        const rtBadge = !st
          ? `<span class="dp-proc-badge dp-proc-badge-off">Checking…</span>`
          : rt && rt.available
            ? `<span class="dp-proc-badge dp-proc-badge-ok">${escapeHtml(rt.version || rt.kind)}</span>`
            : `<span class="dp-proc-badge dp-proc-badge-err">No Apptainer / Singularity</span>`;
        const gpuBadge = !st
          ? ""
          : hasGpu
            ? `<span class="dp-proc-badge dp-proc-badge-ok">GPU: ${escapeHtml(gpus[0].name)} (${Math.round((gpus[0].memory_free_mib || 0) / 102.4) / 10}/${Math.round((gpus[0].memory_total_mib || 0) / 102.4) / 10} GiB free)</span>`
            : `<span class="dp-proc-badge dp-proc-badge-warn">CPU only (${st.cpu_count || 1} threads)</span>`;

        const vols = procOpenVolumeLayers();
        const inputLayer = vols.find((L) => L.id === procUI.inputLayerId) || null;
        const inputPath = procLayerDiskPath(inputLayer);
        const inputCanStage = !!(inputLayer && !inputPath && typeof Blob !== "undefined" && inputLayer.sourceFile instanceof Blob);
        const inputReady = procLayerCanRun(inputLayer);
        const tool = procSelectedTool();
        const isRunning = !!(procUI.activeJob && (procUI.activeJob.status === "queued" || procUI.activeJob.status === "running"));

        // 1. Hardware banner
        let html = `<div class="dp-proc-card">
          <div class="flex items-center justify-between gap-1">
            <span class="font-semibold text-slate-200">Local Engine</span>
            <button type="button" class="dp-btn py-0 text-fs10" data-proc-act="refresh" title="Re-check GPU, Apptainer and local .sif folders">${procUI.loading ? "Refreshing…" : "Refresh"}</button>
          </div>
          <div class="flex flex-wrap gap-1">${rtBadge}${gpuBadge}</div>
        </div>`;

        if (procUI.error) {
          html += `<div class="dp-proc-card dp-proc-notice-err text-fs10">
            <div class="flex items-start justify-between gap-2">
              <span class="break-words">${escapeHtml(procUI.error)}</span>
              <button type="button" class="dp-btn py-0 text-fs10 shrink-0" data-proc-act="clearerr">✕</button>
            </div>
          </div>`;
        }

        // 2. Input volume picker
        const isMinc1Input = !!(inputLayer && inputLayer.meta && /^MINC\s*1/i.test(String(inputLayer.meta.format || "")));
        const minc1PreNotice = isMinc1Input
          ? `<div class="text-fs10 dp-proc-notice-warn rounded px-2 py-1" data-proc-minc1-notice><strong>MINC 1 (NetCDF) detected:</strong> SimpleITK containers (FONDUE, RAVEN, microSAM) require MINC 2 (HDF5). MARVIN will transparently convert a temporary copy to MINC 2 before running (via host <code>mincconvert -2</code> if available, or built-in Python <code>nibabel → SimpleITK</code> inside the container). Your original file is never modified; the output will be saved as MINC 2.</div>`
          : "";
        const volOpts = vols
          .map((L) => `<option value="${L.id}"${inputLayer && L.id === inputLayer.id ? " selected" : ""}>#${layerSlot(L)} ${escapeHtml(L.name)} (${L.dims.join("×")})</option>`)
          .join("");
        html += `<div class="dp-proc-card">
          <div class="flex items-center justify-between gap-1">
            <span class="font-semibold text-slate-200">1. Input File</span>
            <button type="button" class="dp-btn py-0 text-fs10" data-proc-act="openfiles">Open file…</button>
          </div>
          ${
            vols.length
              ? `<select id="procInputSelect" class="dp-input text-fs11" data-proc-input-layer>${volOpts}</select>
                 <div class="font-mono-tech text-fs10 ${inputPath ? "text-slate-400" : inputCanStage ? "dp-proc-text-info" : "dp-proc-text-warn"} break-all">${escapeHtml(
                   inputPath ||
                     (inputCanStage
                       ? "Dropped/picked in browser: MARVIN will stage a private local copy automatically when you click Run."
                       : "No host disk path or browser file handle available."),
                 )}</div>${minc1PreNotice}`
              : `<div class="text-fs10 text-slate-400">Open or drag-and-drop a MINC (.mnc) or NIfTI (.nii / .nii.gz) volume first.</div>`
          }
        </div>`;

        // 3. Method list + selected tool info, license, citation, and manual install / locate
        const toolButtons = procUI.tools
          .map((t) => {
            const on = tool && t.id === tool.id;
            const badge = t.available
              ? `<span class="dp-proc-badge dp-proc-badge-ok">Ready</span>`
              : `<span class="dp-proc-badge dp-proc-badge-off">Not installed</span>`;
            return `<button type="button" class="dp-proc-toolbtn${on ? " dp-on" : ""}" data-proc-select-tool="${escapeHtml(t.id)}">
              <span class="min-w-0 truncate"><strong class="text-fs11">${escapeHtml(t.name)}</strong> <span class="text-fs10 text-slate-400">· ${escapeHtml(t.category)}</span></span>
              ${badge}
            </button>`;
          })
          .join("");

        html += `<div class="dp-proc-card">
          <span class="font-semibold text-slate-200">2. Method (${readyCount}/${procUI.tools.length} ready)</span>
          <div class="dp-proc-toollist">${toolButtons || '<div class="text-fs10 text-slate-400">Loading catalog…</div>'}</div>
        </div>`;

        if (tool) {
          // Render every verified citation with high-contrast theme-aware DOI links, optional per-paper
          // GitHub links (e.g. Meta Segment Anything), and one-click BibTeX copy buttons.
          const citesHtml = (tool.citations || [])
            .map(
              (c, idx) => `<div class="text-fs10 text-slate-300 flex flex-col gap-0.5">
                <span>${escapeHtml(c.text)}</span>
                <div class="flex flex-wrap items-center gap-2">
                  ${c.doi ? `<a href="${escapeHtml(c.doi)}" target="_blank" rel="noopener" class="dp-proc-text-info underline break-all" data-proc-doi-link>${escapeHtml(c.doi)}</a>` : ""}
                  ${c.repo_url && c.repo_url !== tool.repo_url ? `<a href="${escapeHtml(c.repo_url)}" target="_blank" rel="noopener" class="dp-proc-text-info underline break-all" data-proc-cite-repo-link>GitHub</a>` : ""}
                  ${c.bibtex ? `<button type="button" class="dp-btn py-0 text-fs10" data-proc-copy-bib="${idx}">Copy BibTeX</button>` : ""}
                </div>
              </div>`,
            )
            .join("");

          // Render the tool's official GitHub repository link cleanly beside License and paper DOIs.
          const repoRowHtml = tool.repo_url
            ? `<div class="text-fs10 text-slate-400"><strong class="text-slate-300">GitHub:</strong> <a href="${escapeHtml(tool.repo_url)}" target="_blank" rel="noopener" class="dp-proc-text-info underline break-all" data-proc-repo-link>${escapeHtml(tool.repo_url)}</a></div>`
            : "";

          const installBlock = tool.available
            ? `<div class="text-fs10 dp-proc-text-ok font-mono-tech break-all">Container: ${escapeHtml(tool.sif_path)}</div>`
            : `<div class="flex flex-col gap-1.5 pt-1 border-t border-slate-800">
                <div class="text-fs10 dp-proc-text-warn">Not installed locally. MARVIN never downloads containers automatically — run this in your terminal, or locate an existing <code>.sif</code>:</div>
                <div class="dp-proc-cmd"><span>${escapeHtml(tool.download_command)}</span><button type="button" class="dp-btn py-0 text-fs10 shrink-0" data-proc-copy-cmd="${escapeHtml(tool.download_command)}">Copy</button></div>
                <div class="dp-proc-cmd"><span>${escapeHtml(tool.register_command)}</span><button type="button" class="dp-btn py-0 text-fs10 shrink-0" data-proc-copy-cmd="${escapeHtml(tool.register_command)}">Copy</button></div>
                <div class="flex flex-wrap gap-1"><button type="button" class="dp-btn py-0 text-fs10" data-proc-browse-kind="sif">Locate existing .sif…</button></div>
              </div>`;

          html += `<div class="dp-proc-card">
            <div class="flex items-center justify-between gap-1">
              <span class="font-semibold text-slate-100">${escapeHtml(tool.name)}</span>
              <span class="text-fs10 text-slate-400">${escapeHtml(tool.modality)} · ${escapeHtml(tool.estimated_gb)}</span>
            </div>
            <div class="text-fs10 text-slate-300">${escapeHtml(tool.description)}</div>
            <div class="text-fs10 text-slate-400"><strong class="text-slate-300">Authors:</strong> ${escapeHtml(tool.authors)}</div>
            <div class="text-fs10 text-slate-400"><strong class="text-slate-300">License:</strong> ${escapeHtml(tool.license)}</div>
            ${repoRowHtml}
            ${citesHtml}
            ${installBlock}
          </div>`;

          // 4. Parameters, device & output destination
          const canRun = !isRunning && !procUI.staging && !!rt && rt.available && tool.available && inputReady;
          const runTip = !tool.available
            ? "Install or locate the .sif container first"
            : !inputReady
              ? "Open or drag-and-drop a volume first"
              : procUI.staging
                ? "Staging dropped file locally…"
                : isRunning
                  ? "Wait for the active job to finish or cancel it"
                  : `Run ${tool.name} locally`;

          html += `<div class="dp-proc-card">
            <span class="font-semibold text-slate-200">3. Options &amp; Output</span>
            ${procToolParamsHtml(tool)}
            <label class="flex items-center gap-2 cursor-pointer pt-1 border-t border-slate-800">
              <input id="procUseGpu" type="checkbox" data-proc-use-gpu${procUI.useGpu && hasGpu ? " checked" : ""}${hasGpu ? "" : " disabled"} />
              <span class="text-fs11 ${hasGpu ? "text-slate-200" : "text-slate-500"}">${hasGpu ? "Use GPU (--nv, recommended)" : "GPU unavailable (will run on CPU)"}</span>
            </label>
            <div class="flex flex-col gap-0.5">
              <span class="text-fs10 text-slate-300 font-medium">Output folder</span>
              <div class="flex gap-1">
                <input id="procOutDir" type="text" value="${escapeHtml(procUI.outputDir)}" class="dp-input text-fs10 font-mono-tech flex-1 min-w-0" data-proc-outdir />
                <button type="button" class="dp-btn py-0 text-fs10 shrink-0" data-proc-browse-kind="out_dir">Browse…</button>
              </div>
            </div>
            <div class="flex flex-col gap-0.5">
              <span class="text-fs10 text-slate-300 font-medium">${tool.id === "microsam_neun" ? "AIS watershed output filename" : "Output filename"}</span>
              <input id="procOutName" type="text" value="${escapeHtml(procUI.outputName)}" class="dp-input text-fs11 font-mono-tech" data-proc-outname />
              ${tool.id === "microsam_neun" ? `<div class="text-fs10 dp-proc-text-info" data-proc-dual-out-hint>Also writes &amp; auto-opens binary raw ensemble: <span class="font-mono-tech">${escapeHtml(procDeriveNeunRawName(procUI.outputName))}</span></div>` : ""}
            </div>
            <label class="flex items-center gap-2 cursor-pointer">
              <input id="procAutoOpen" type="checkbox" data-proc-autoopen${procUI.autoOpen ? " checked" : ""} />
              <span class="text-fs10 text-slate-300">Open generated output in MARVIN automatically</span>
            </label>
            <label class="flex items-center gap-2 cursor-pointer">
              <input id="procOverwrite" type="checkbox" data-proc-overwrite${procUI.overwrite ? " checked" : ""} />
              <span class="text-fs10 text-slate-300">Overwrite existing output file</span>
            </label>
            <div class="flex items-center gap-1.5 pt-1">
              <button id="btnProcRun" type="button" class="dp-btn dp-btn-primary flex-1 justify-center" data-proc-act="run"${canRun ? "" : " disabled"} title="${escapeHtml(runTip)}">${procUI.staging ? "Staging dropped file…" : isRunning ? `Running ${escapeHtml(procUI.activeJob.tool_name)}…` : `Run ${escapeHtml(tool.name)}`}</button>
              ${isRunning ? `<button id="btnProcCancel" type="button" class="dp-btn border-rose-500/60 text-rose-300" data-proc-act="cancel">Cancel</button>` : ""}
            </div>
          </div>`;
        }

        // Inline browser if currently open
        if (procUI.browse) html += procBrowseHtml();

        // 5. Active / latest job progress and log viewer
        if (procUI.activeJob) {
          const j = procUI.activeJob;
          const stClass =
            j.status === "done"
              ? "dp-proc-badge-ok"
              : j.status === "failed"
                ? "dp-proc-badge-err"
                : j.status === "cancelled"
                  ? "dp-proc-badge-warn"
                  : "dp-proc-badge-warn";
          const logText = (j.log_lines || []).join("\n");
          const jobNoticesHtml = (Array.isArray(j.notices) ? j.notices : [])
            .map((note) => `<div class="text-fs10 dp-proc-notice-warn rounded px-2 py-1">${escapeHtml(note)}</div>`)
            .join("");
          html += `<div class="dp-proc-card" data-proc-job-card>
            <div class="flex items-center justify-between gap-1">
              <span class="font-semibold text-slate-200">${escapeHtml(j.tool_name)}</span>
              <span class="dp-proc-badge ${stClass}">${escapeHtml(j.status.toUpperCase())} · ${Number(j.elapsed_seconds || 0).toFixed(1)} s</span>
            </div>
            <div class="flex items-center justify-between gap-1 text-fs10 text-slate-400">
              <span>${j.use_gpu ? "GPU (--nv)" : "CPU"} · ${escapeHtml(j.output_name || "")}</span>
              <button type="button" class="dp-btn py-0 text-fs10" data-proc-act="togglelog">${procUI.showLog ? "Hide log" : "Show log"}</button>
            </div>
            ${jobNoticesHtml}
            ${procUI.showLog ? `<pre id="procJobLog" class="dp-proc-log">${escapeHtml(logText || "Waiting for container output…")}</pre>` : ""}
          </div>`;
        }

        // 6. Session outputs (instant chaining, Open in MARVIN, Fine-tune in Display, Compare in Register, BibTeX export)
        if (procUI.history.length) {
          const itemsHtml = procUI.history
            .map((entry, idx) => {
              const j = entry.job;
              const outRows = Array.isArray(entry.outputLayers) && entry.outputLayers.length
                ? entry.outputLayers
                : procJobOutputsList(j).map((output) => ({ output, layerId: entry.layerId }));
              const histNoticesHtml = (Array.isArray(j.notices) ? j.notices : [])
                .map((note) => `<div class="text-fs10 dp-proc-text-warn">${escapeHtml(note)}</div>`)
                .join("");
              const subItemsHtml = outRows
                .map((sub, subIdx) => {
                  const L = sub.layerId != null ? findLayer(sub.layerId) : null;
                  const openBtn = !L
                    ? `<button type="button" class="dp-btn dp-btn-primary py-0 text-fs10" data-proc-open-hist="${idx}" data-proc-open-sub="${subIdx}">Open in MARVIN</button>`
                    : "";
                  const chainBtn =
                    L && L.kind === "volume"
                      ? `<button type="button" class="dp-btn py-0 text-fs10" data-proc-chain="${L.id}">Use as next input</button>`
                      : "";
                  const editBtn =
                    L && L.kind === "labels"
                      ? `<button type="button" class="dp-btn dp-btn-primary py-0 text-fs10" data-proc-finetune="${L.id}">Fine-tune in Display</button>`
                      : "";
                  const render3DBtn =
                    L && L.kind === "labels"
                      ? `<button type="button" class="dp-btn py-0 text-fs10" data-proc-render3d="${L.id}" title="Render 3D surfaces for every mask in this label volume">Render all in 3D</button>`
                      : "";
                  const cmpBtn = L ? `<button type="button" class="dp-btn py-0 text-fs10" data-proc-act="register">Compare in Register</button>` : "";
                  const labelTag = sub.output.label
                    ? `<span class="text-fs10 dp-proc-text-info font-medium">${escapeHtml(sub.output.label)}:</span> `
                    : "";
                  return `<div class="flex flex-col gap-0.5 ${subIdx > 0 ? "pt-1 border-t border-slate-800/70" : ""}">
                    ${outRows.length > 1 ? `<div class="text-fs10 text-slate-200 truncate">${labelTag}<span class="font-mono-tech">${escapeHtml(sub.output.name)}</span></div>` : ""}
                    <div class="font-mono-tech text-fs10 text-slate-400 break-all">${escapeHtml(sub.output.path)}</div>
                    <div class="flex flex-wrap gap-1">${openBtn}${editBtn}${render3DBtn}${chainBtn}${cmpBtn}</div>
                  </div>`;
                })
                .join("");
              return `<div class="flex flex-col gap-1 pt-1.5 border-t border-slate-800">
                <div class="flex items-center justify-between gap-1">
                  <span class="font-medium text-slate-100 truncate">${escapeHtml(j.tool_name)}: ${escapeHtml(outRows.length > 1 ? `${outRows.length} outputs` : j.output_name)}</span>
                  <span class="text-fs10 text-slate-400">${Number(j.elapsed_seconds || 0).toFixed(1)} s</span>
                </div>
                ${histNoticesHtml}
                ${subItemsHtml}
              </div>`;
            })
            .join("");
          html += `<div class="dp-proc-card" data-proc-history>
            <div class="flex items-center justify-between gap-1">
              <span class="font-semibold text-slate-200">Session Results (${procUI.history.length})</span>
              <button type="button" class="dp-btn py-0 text-fs10" data-proc-act="copyallbib">Copy all citations</button>
            </div>
            ${itemsHtml}
          </div>`;
        }

        body.innerHTML = html;
        const logEl = document.getElementById("procJobLog");
        if (logEl) logEl.scrollTop = logEl.scrollHeight;
      }

      // Attach delegated click/change/input listeners on `#procPanelBody` once.
      function procBindEvents() {
        if (procUI.bound) return;
        const body = document.getElementById("procPanelBody");
        if (!body) return;
        procUI.bound = true;

        body.addEventListener("click", (e) => {
          const btn = e.target.closest("button");
          if (!btn) return;
          const act = btn.dataset.procAct;
          if (act === "refresh") return procRefreshBackend(true);
          if (act === "reconnect") {
            return (async () => {
              if (typeof launcherPing === "function") {
                const ok = await launcherPing();
                if (ok) await procRefreshBackend(true);
                else procRenderPanel();
              }
            })();
          }
          if (act === "clearerr") {
            procUI.error = "";
            return procRenderPanel();
          }
          if (act === "openfiles") return openFilesDialog();
          if (act === "run") return procRunSelectedTool();
          if (act === "cancel") return procCancelActiveJob();
          if (act === "togglelog") {
            procUI.showLog = !procUI.showLog;
            return procRenderPanel();
          }
          if (act === "bclose") {
            procUI.browse = null;
            return procRenderPanel();
          }
          if (act === "register") return setWorkspaceMode("register");
          if (act === "copyallbib") return procCopySessionBibtex();

          if (btn.dataset.procSelectTool) {
            procUI.selectedToolId = btn.dataset.procSelectTool;
            procUI.userEditedName = false;
            procUI.browse = null;
            procSyncInputSelection();
            return procRenderPanel();
          }
          if (btn.dataset.procCopyCmd) return procCopyText(btn.dataset.procCopyCmd, "terminal command");
          if (btn.dataset.procCopyBib !== undefined) {
            const tool = procSelectedTool();
            const cite = tool && tool.citations && tool.citations[Number(btn.dataset.procCopyBib)];
            if (cite && cite.bibtex) return procCopyText(cite.bibtex, `${tool.name} BibTeX`);
          }
          if (btn.dataset.procBrowseKind) {
            return procOpenBrowse(btn.dataset.procBrowseKind, btn.dataset.procBrowseParam || "");
          }
          if (btn.dataset.procBnav) return procBrowseNavigate(btn.dataset.procBnav);
          if (btn.dataset.procBpick) return procBrowseSelect(btn.dataset.procBpick);
          if (btn.dataset.procOpenHist !== undefined) {
            return (async () => {
              const entry = procUI.history[Number(btn.dataset.procOpenHist)];
              if (!entry || !entry.job) return;
              const subIdx = btn.dataset.procOpenSub !== undefined ? Number(btn.dataset.procOpenSub) : 0;
              const subEntry = Array.isArray(entry.outputLayers) ? entry.outputLayers[subIdx] : null;
              const outItem = (subEntry && subEntry.output) || procJobOutputsList(entry.job)[subIdx] || procJobOutputsList(entry.job)[0];
              if (!outItem) return;
              const loaded = await procOpenSingleOutput(entry.job, outItem);
              if (loaded) {
                if (subEntry) subEntry.layerId = loaded.id;
                if (outItem.path === entry.job.output_path || !entry.layerId) entry.layerId = loaded.id;
                showToast(`Opened #${layerSlot(loaded)} ${loaded.name}`);
              }
              procRenderPanel();
            })();
          }
          if (btn.dataset.procChain) return procUseLayerAsNextInput(btn.dataset.procChain);
          if (btn.dataset.procFinetune) return procFineTuneLayerInDisplay(btn.dataset.procFinetune);
          if (btn.dataset.procRender3d) return procRenderLayerAllIn3D(btn.dataset.procRender3d);
        });

        body.addEventListener("change", (e) => {
          const t = e.target;
          if (!t) return;
          if (t.hasAttribute("data-proc-input-layer")) {
            procUI.inputLayerId = Number(t.value);
            procUI.userEditedDir = false;
            procUI.userEditedName = false;
            procSyncInputSelection();
            return procRenderPanel();
          }
          if (t.hasAttribute("data-proc-use-gpu")) {
            procUI.useGpu = !!t.checked;
            procUI.gpuTouched = true;
            return;
          }
          if (t.hasAttribute("data-proc-autoopen")) {
            procUI.autoOpen = !!t.checked;
            return;
          }
          if (t.hasAttribute("data-proc-overwrite")) {
            procUI.overwrite = !!t.checked;
            return;
          }
          if (t.hasAttribute("data-proc-param")) {
            const tool = procSelectedTool();
            if (!tool) return;
            if (!procUI.paramsByTool[tool.id]) procUI.paramsByTool[tool.id] = {};
            const ptype = t.dataset.procPtype || "";
            if (ptype === "bool") procUI.paramsByTool[tool.id][t.dataset.procParam] = !!t.checked;
            else if (ptype === "int") procUI.paramsByTool[tool.id][t.dataset.procParam] = parseInt(t.value, 10) || 1;
            else if (ptype === "float") procUI.paramsByTool[tool.id][t.dataset.procParam] = parseFloat(t.value);
            else procUI.paramsByTool[tool.id][t.dataset.procParam] = t.value;
          }
        });

        body.addEventListener("input", (e) => {
          const t = e.target;
          if (!t) return;
          if (t.hasAttribute("data-proc-outdir")) {
            procUI.outputDir = t.value;
            procUI.userEditedDir = true;
          } else if (t.hasAttribute("data-proc-outname")) {
            procUI.outputName = t.value;
            procUI.userEditedName = true;
          } else if (t.hasAttribute("data-proc-param") && t.tagName === "INPUT" && t.type === "text") {
            const tool = procSelectedTool();
            if (tool) {
              if (!procUI.paramsByTool[tool.id]) procUI.paramsByTool[tool.id] = {};
              procUI.paramsByTool[tool.id][t.dataset.procParam] = t.value;
            }
          }
        });
      }
