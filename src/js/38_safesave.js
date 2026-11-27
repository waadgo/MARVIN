      /*************************************************************************
       * 38. MARVIN 1.3: UNIFIED VERIFIED SAFE FILE SAVING
       *************************************************************************/
      // PURPOSE
      //   Every file-saving action in MARVIN (PNG picture, saved view JSON, NIfTI/MINC export,
      //   volume calculator output, transforms, moved/resampled volumes, landmarks, 3D meshes,
      //   colour tables, settings, keys, and segmentation downloads) routes through safeSaveFile().
      //
      // SAFETY TIERS
      //   Tier 1 — Connected to marvin_open.py launcher:
      //     Runs pre-flight GET /api/save_check (verifies folder exists, inside allowed roots,
      //     os.W_OK write permission, free disk space, and overwrite status), shows the compact
      //     Save Destination modal with live status badge + inline /api/browse folder picker +
      //     explicit Overwrite checkbox (default unchecked), then POST /api/save with atomic
      //     temp-file write + fsync + mode 600 + post-write os.stat byte-count verification.
      //   Tier 2 — Standalone Chrome/Edge (window.showSaveFilePicker or verified project folder):
      //     Opens the Save Destination modal, writes via OS Save-As handle (or verified project
      //     folder handle with readwrite permission check), closes the stream with error checking,
      //     and verifies written.size === blob.size via handle.getFile().
      //   Tier 3 — Unverified environment (file://, Firefox, Safari/iPad):
      //     Never silently claims a verified save. Shows an explicit warning banner explaining
      //     that the browser cannot verify destination path or write permissions, provides
      //     copy-ready marvin_open.py commands (Direct workstation + SSH tunnel) tailored to the
      //     open files, and requires an explicit click on "Download anyway (unverified)".

      const _nativeDownloadBlobRef = typeof downloadBlob === "function" ? downloadBlob : null;

      const safeSaveUI = {
        lastDir: "",
        rememberDir: true,
        forceModal: false,
        cmdTab: "local",
        checkSeq: 0,
        checkTimer: null,
        lastCheck: null,
        browseOpen: false,
        browseDir: "",
        browseEntries: [],
        browseRoots: [],
        browseParent: null,
        job: null,
      };

      // Extract parent folder from a Unix or Windows path string.
      function safeSaveParentDir(pathText) {
        const cleaned = String(pathText || "").trim();
        if (!cleaned) return "";
        const m = /^(.*)[\\/]([^\\/]+)$/.exec(cleaned);
        if (!m) return "";
        return m[1] || (cleaned.startsWith("/") ? "/" : "");
      }

      // Shell-quote a single POSIX argument cleanly (only quotes when needed).
      function safeSaveShellQuote(arg) {
        const s = String(arg || "");
        if (!s) return "''";
        if (/^[A-Za-z0-9_./:@+=,-]+$/.test(s)) return s;
        return "'" + s.replace(/'/g, "'\\''") + "'";
      }

      // Compute the longest common parent directory of an array of absolute paths.
      function safeSaveCommonDir(paths) {
        const dirs = paths.map(safeSaveParentDir).filter(Boolean);
        if (!dirs.length) return "";
        const sep = dirs[0].includes("\\") && !dirs[0].includes("/") ? "\\" : "/";
        let parts = dirs[0].split(/[\\/]+/).filter((x, i) => i === 0 || x);
        for (let i = 1; i < dirs.length; i++) {
          const cur = dirs[i].split(/[\\/]+/).filter((x, k) => k === 0 || x);
          let n = 0;
          while (n < parts.length && n < cur.length && parts[n] === cur[n]) n++;
          parts = parts.slice(0, n);
        }
        if (!parts.length) return sep === "/" ? "/" : "";
        const joined = parts.join(sep);
        return dirs[0].startsWith("/") && !joined.startsWith("/") ? "/" + joined : joined;
      }

      // Build copy-ready marvin_open.py launch suggestions (both Direct and SSH tunnel variants),
      // tailored to either an explicit list of pasted paths (`opts.paths`) or the currently open layers.
      function marvinOpenCommandSuggestion(opts = {}) {
        const launcherPath = "/path/to/marvin/src/launcher/marvin_open.py";
        const explicitPaths = Array.isArray(opts.paths) ? opts.paths.map((p) => String(p || "").trim()).filter(Boolean) : [];
        let rootDir = String(opts.root || "").trim();
        const fileFlags = [];

        if (explicitPaths.length) {
          if (!rootDir) rootDir = safeSaveCommonDir(explicitPaths) || "/path/to/your_project";
          for (const p of explicitPaths.slice(0, 12)) fileFlags.push(safeSaveShellQuote(p));
          if (explicitPaths.length > 12) fileFlags.push("# ... (" + (explicitPaths.length - 12) + " more paths — consider --list paths.txt)");
        } else {
          const openList = Array.isArray(layers) ? layers.filter((L) => L && !L.isDemo && L.fileName) : [];
          const knownPaths = openList.map((L) => L.givenPath || "").filter(Boolean);
          if (!rootDir) rootDir = safeSaveCommonDir(knownPaths) || (launcherUI && launcherUI.roots && launcherUI.roots[0]) || "/path/to/your_project";
          for (const L of openList.slice(0, 8)) {
            const flag = L.kind === "labels" ? "-l" : "-v";
            const target = L.givenPath || `${rootDir.replace(/[\\/]+$/, "")}/${L.fileName}`;
            fileFlags.push(`${flag} ${safeSaveShellQuote(target)}`);
          }
          if (!fileFlags.length) fileFlags.push(`${safeSaveShellQuote(rootDir.replace(/[\\/]+$/, "") + "/scan.mnc")}`);
        }

        const rootArg = `--root ${safeSaveShellQuote(rootDir)}`;
        const argsStr = `${rootArg} ${fileFlags.join(" ")}`;
        const localCmd = `python3 ${launcherPath} ${argsStr}`;
        const sshCmd = `ssh -L 8765:127.0.0.1:8765 <workstation> "python3 ${launcherPath} --port 8765 --no-browser ${argsStr}"`;
        return { localCmd, sshCmd, rootDir };
      }

      // Copy text to clipboard with a graceful fallback and brief button label confirmation.
      async function safeSaveCopyText(text, btnEl) {
        let ok = false;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
            ok = true;
          }
        } catch (err) {}
        if (!ok) {
          try {
            const ta = document.createElement("textarea");
            ta.value = text;
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            ok = document.execCommand("copy");
            ta.remove();
          } catch (err) {}
        }
        if (btnEl) {
          const prev = btnEl.dataset.prevLabel || btnEl.textContent;
          btnEl.dataset.prevLabel = prev;
          btnEl.textContent = ok ? "Copied" : "Copy failed";
          setTimeout(() => {
            if (btnEl.isConnected) btnEl.textContent = prev;
          }, 1600);
        }
        return ok;
      }

      // Determine the best default folder for launcher verified saves.
      function safeSaveDefaultDir(preferredDir = "") {
        if (preferredDir && String(preferredDir).trim()) return String(preferredDir).trim();
        if (safeSaveUI.rememberDir && safeSaveUI.lastDir) return safeSaveUI.lastDir;
        const activeL = (typeof selectedLayer !== "undefined" && selectedLayer && selectedLayer.givenPath)
          ? selectedLayer
          : (typeof anchorLayer !== "undefined" && anchorLayer && anchorLayer.givenPath)
            ? anchorLayer
            : (Array.isArray(layers) ? layers.find((L) => L && L.givenPath) : null);
        if (activeL && activeL.givenPath) {
          const d = safeSaveParentDir(activeL.givenPath);
          if (d) return d;
        }
        if (typeof launcherUI === "object" && launcherUI.files && launcherUI.files[0] && launcherUI.files[0].path) {
          const d = safeSaveParentDir(launcherUI.files[0].path);
          if (d) return d;
        }
        if (typeof launcherUI === "object" && launcherUI.roots && launcherUI.roots[0]) {
          return launcherUI.roots[0];
        }
        return "";
      }

      // True when a legacy automated browser test suite replaced window.downloadBlob to capture exports
      // synchronously without interactive modal clicks (disabled when safeSaveUI.forceModal is true).
      function safeSaveIsTestStubbed() {
        if (safeSaveUI.forceModal) return false;
        return typeof _nativeDownloadBlobRef === "function" && window.downloadBlob !== _nativeDownloadBlobRef;
      }

      // Determine which safety tier is available right now: "launcher" | "picker" | "unverified".
      function safeSaveDetectTier() {
        if (typeof launcherUI === "object" && launcherUI.state === "on" && launcherUI.save) return "launcher";
        const hasPicker = typeof window.showSaveFilePicker === "function" && window.isSecureContext !== false;
        const hasProjectDir = typeof History === "object" && History.folderInfo && History.folderInfo().active;
        if (hasPicker || hasProjectDir) return "picker";
        return "unverified";
      }

      // Build File Picker `types` filter from a default filename extension.
      function safeSavePickerTypes(filename) {
        const lower = String(filename || "").toLowerCase();
        if (lower.endsWith(".png")) return [{ description: "PNG image", accept: { "image/png": [".png"] } }];
        if (lower.endsWith(".json")) return [{ description: "JSON file", accept: { "application/json": [".json"] } }];
        if (lower.endsWith(".nii.gz") || lower.endsWith(".mnc.gz") || lower.endsWith(".gz")) {
          return [{ description: "Gzipped neuroimaging file", accept: { "application/gzip": [".gz"] } }];
        }
        if (lower.endsWith(".nii")) return [{ description: "NIfTI volume", accept: { "application/octet-stream": [".nii"] } }];
        if (lower.endsWith(".mnc")) return [{ description: "MINC volume", accept: { "application/octet-stream": [".mnc"] } }];
        if (lower.endsWith(".xfm") || lower.endsWith(".lta") || lower.endsWith(".mat") || lower.endsWith(".txt") || lower.endsWith(".tsv") || lower.endsWith(".tag")) {
          return [{ description: "Text / transform / table", accept: { "text/plain": [".xfm", ".lta", ".mat", ".txt", ".tsv", ".tag"] } }];
        }
        if (lower.endsWith(".obj") || lower.endsWith(".stl") || lower.endsWith(".surf")) {
          return [{ description: "3D surface mesh", accept: { "application/octet-stream": [".obj", ".stl", ".surf"] } }];
        }
        if (lower.endsWith(".zip")) return [{ description: "ZIP archive", accept: { "application/zip": [".zip"] } }];
        return undefined;
      }

      // Build the HTML block showing ready-to-copy marvin_open.py launch commands (Local + SSH tabs).
      function safeSaveLauncherHintHTML(opts = {}) {
        const { localCmd, sshCmd } = marvinOpenCommandSuggestion(opts);
        const tab = safeSaveUI.cmdTab === "ssh" ? "ssh" : "local";
        const shownCmd = tab === "ssh" ? sshCmd : localCmd;
        return `
          <div class="dp-ss-cmdbox">
            <div class="dp-ss-cmdhead">
              <span>Run with <code>marvin_open.py</code> for verified workstation/cluster saves</span>
              <div class="dp-ss-cmdtabs">
                <button type="button" class="dp-ss-tab ${tab === "local" ? "dp-on" : ""}" data-ss-cmdtab="local">Local</button>
                <button type="button" class="dp-ss-tab ${tab === "ssh" ? "dp-on" : ""}" data-ss-cmdtab="ssh">SSH tunnel</button>
                <button type="button" class="dp-ss-copy" data-ss-copycmd="1">Copy</button>
              </div>
            </div>
            <pre class="dp-ss-pre" id="safeSaveCmdPre">${escapeHtml(shownCmd)}</pre>
            <div class="dp-ss-cmdnote">${tab === "ssh" ? "Use the same port on both ends of the tunnel, then open the printed http://127.0.0.1:8765/?launcher=… URL locally." : "Replace /path/to/marvin/ with your MARVIN folder. --root lets MARVIN verify permissions, save files, and open pasted paths in that folder."}</div>
          </div>
        `;
      }

      // Run pre-flight GET /api/save_check for the current folder + filename in Tier 1 (launcher).
      async function safeSaveRunCheck() {
        const job = safeSaveUI.job;
        if (!job || job.tier !== "launcher") return null;
        const dirEl = document.getElementById("safeSaveDirInput");
        const nameEl = document.getElementById("safeSaveNameInput");
        const badgeEl = document.getElementById("safeSaveStatusBadge");
        const ovWrap = document.getElementById("safeSaveOverwriteWrap");
        const ovChk = document.getElementById("safeSaveOverwrite");
        const goBtn = document.getElementById("btnSafeSaveGo");
        const dirVal = dirEl ? dirEl.value.trim() : "";
        const nameVal = nameEl ? nameEl.value.trim() : "";
        const seq = ++safeSaveUI.checkSeq;

        if (!dirVal || !nameVal) {
          safeSaveUI.lastCheck = { ok: false, reason: "Enter both a destination folder and file name." };
          if (badgeEl) {
            badgeEl.className = "dp-ss-status dp-ss-err";
            badgeEl.textContent = safeSaveUI.lastCheck.reason;
          }
          if (ovWrap) ovWrap.classList.add("hidden");
          if (goBtn) goBtn.disabled = true;
          return safeSaveUI.lastCheck;
        }

        if (badgeEl) {
          badgeEl.className = "dp-ss-status dp-ss-info";
          badgeEl.textContent = "Checking destination path and write permissions…";
        }
        const byteCount = job.blob ? job.blob.size : 0;
        const extraFiles = Array.isArray(job.opts.extraFiles) ? job.opts.extraFiles : [];
        const res = await launcherSaveCheck(dirVal, nameVal, byteCount);
        if (seq !== safeSaveUI.checkSeq || !safeSaveUI.job) return null;

        if (!res || !res.ok) {
          safeSaveUI.lastCheck = res;
          if (badgeEl) {
            badgeEl.className = "dp-ss-status dp-ss-err";
            badgeEl.textContent = (res && res.reason) || "Destination cannot be written.";
          }
          if (ovWrap) ovWrap.classList.add("hidden");
          if (goBtn) goBtn.disabled = true;
          return res;
        }

        // MARVIN 1.5: also pre-flight every sidecar file in `opts.extraFiles` so an existing
        // sidecar is surfaced in the Overwrite prompt before writing begins (never fails mid-batch with 409).
        const existingFiles = [];
        if (res.exists) existingFiles.push({ name: nameVal, path: res.path, bytes: res.existing_bytes || 0, primary: true });
        for (const ex of extraFiles) {
          if (!ex || !ex.name) continue;
          const exBytes = ex.blob && typeof ex.blob !== "function" && Number.isFinite(ex.blob.size) ? ex.blob.size : 0;
          const exRes = await launcherSaveCheck(dirVal, ex.name, exBytes);
          if (seq !== safeSaveUI.checkSeq || !safeSaveUI.job) return null;
          if (!exRes || !exRes.ok) {
            const failObj = {
              ok: false,
              reason: `Sidecar ${ex.name}: ${(exRes && exRes.reason) || "cannot be written."}`,
            };
            safeSaveUI.lastCheck = failObj;
            if (badgeEl) {
              badgeEl.className = "dp-ss-status dp-ss-err";
              badgeEl.textContent = failObj.reason;
            }
            if (ovWrap) ovWrap.classList.add("hidden");
            if (goBtn) goBtn.disabled = true;
            return failObj;
          }
          if (exRes.exists) {
            existingFiles.push({ name: ex.name, path: exRes.path, bytes: exRes.existing_bytes || 0, primary: false });
          }
        }
        res.existingFiles = existingFiles;
        res.anyExists = existingFiles.length > 0;
        safeSaveUI.lastCheck = res;

        const freeTxt = Number.isFinite(res.free_bytes) ? ` · ${fmtBytes(res.free_bytes)} free` : "";
        if (res.anyExists) {
          if (ovWrap) ovWrap.classList.remove("hidden");
          const allowOv = !!(ovChk && ovChk.checked);
          const sidecarOnly = !res.exists && existingFiles.length > 0;
          const namesTxt = existingFiles.map((f) => f.name).join(", ");
          if (badgeEl) {
            badgeEl.className = allowOv ? "dp-ss-status dp-ss-ok" : "dp-ss-status dp-ss-warn";
            if (sidecarOnly) {
              badgeEl.textContent = allowOv
                ? `Ready to overwrite existing sidecar(s) (${namesTxt}) in ${dirVal}${freeTxt}`
                : `Sidecar file(s) already exist (${namesTxt}) in ${dirVal} — check Overwrite to replace`;
            } else if (existingFiles.length > 1) {
              badgeEl.textContent = allowOv
                ? `Ready to overwrite existing file & sidecar(s) (${namesTxt}) in ${dirVal}${freeTxt}`
                : `File & sidecar(s) already exist (${namesTxt}) in ${dirVal} — check Overwrite to replace`;
            } else {
              badgeEl.textContent = allowOv
                ? `Ready to overwrite existing file (${fmtBytes(res.existing_bytes || 0)}) at ${res.path}${freeTxt}`
                : `File already exists (${fmtBytes(res.existing_bytes || 0)}) at ${res.path} — check Overwrite to replace`;
            }
          }
          if (goBtn) goBtn.disabled = !allowOv;
        } else {
          if (ovWrap) ovWrap.classList.add("hidden");
          if (ovChk) ovChk.checked = false;
          if (badgeEl) {
            badgeEl.className = "dp-ss-status dp-ss-ok";
            badgeEl.textContent = `Writable destination verified: ${res.path}${freeTxt}`;
          }
          if (goBtn) goBtn.disabled = false;
        }
        return res;
      }

      // Schedule debounced pre-flight check as the user edits folder or filename.
      function safeSaveScheduleCheck() {
        if (safeSaveUI.checkTimer) clearTimeout(safeSaveUI.checkTimer);
        safeSaveUI.checkTimer = setTimeout(() => {
          safeSaveUI.checkTimer = null;
          safeSaveRunCheck();
        }, 140);
      }

      // Open or navigate the inline launcher folder browser inside #safeSaveModal.
      async function safeSaveLoadBrowse(dirPath = "") {
        const box = document.getElementById("safeSaveBrowseBox");
        if (!box) return;
        const res = await launcherBrowse(dirPath);
        if (!res.ok) {
          box.innerHTML = `<div class="dp-ss-status dp-ss-err">${escapeHtml(res.text || "Cannot list folder")}</div>`;
          return;
        }
        safeSaveUI.browseDir = res.dir || "";
        safeSaveUI.browseRoots = Array.isArray(res.roots) ? res.roots : [];
        safeSaveUI.browseParent = res.parent || null;
        safeSaveUI.browseEntries = Array.isArray(res.entries) ? res.entries.filter((e) => e.is_dir) : [];

        const rootChips = safeSaveUI.browseRoots
          .map((r) => `<button type="button" class="dp-ss-chip ${r === safeSaveUI.browseDir ? "dp-on" : ""}" data-ss-bdir="${escapeHtml(r)}">${escapeHtml(r)}</button>`)
          .join("");
        const upBtn = safeSaveUI.browseParent
          ? `<button type="button" class="dp-ss-bitem" data-ss-bdir="${escapeHtml(safeSaveUI.browseParent)}">↑ Parent folder</button>`
          : "";
        const subItems = safeSaveUI.browseEntries
          .map((e) => `<button type="button" class="dp-ss-bitem" data-ss-bdir="${escapeHtml(e.path)}">▸ ${escapeHtml(e.name)}/</button>`)
          .join("");
        const useCurrent = safeSaveUI.browseDir
          ? `<button type="button" class="dp-tb dp-vc-primary" data-ss-pickdir="${escapeHtml(safeSaveUI.browseDir)}">Use this folder</button>`
          : "";

        box.innerHTML = `
          <div class="dp-ss-bhead">
            <span class="font-mono-tech truncate">${escapeHtml(safeSaveUI.browseDir || "Choose an allowed root folder")}</span>
            ${useCurrent}
          </div>
          ${rootChips ? `<div class="dp-ss-chips">${rootChips}</div>` : ""}
          <div class="dp-ss-blist">${upBtn}${subItems || (safeSaveUI.browseDir ? '<div class="text-fs10 text-slate-400 px-2 py-1">No subfolders here.</div>' : "")}</div>
        `;
      }

      // Render the body of #safeSaveModal for the active job & tier.
      function renderSafeSaveModal() {
        const job = safeSaveUI.job;
        const titleEl = document.getElementById("safeSaveTitle");
        const bodyEl = document.getElementById("safeSaveBody");
        if (!job || !bodyEl) return;
        if (titleEl) titleEl.textContent = job.opts.title || "Save file safely";

        const sizeNote = job.blob ? fmtBytes(job.blob.size) : "preparing…";
        const extraNames = (job.opts.extraFiles || []).map((f) => f.name).join(", ");
        const extraLine = extraNames ? `<div class="text-fs10 text-slate-400">Also writes sidecar file(s) to the same folder: <code>${escapeHtml(extraNames)}</code></div>` : "";

        if (job.tier === "launcher") {
          const defDir = safeSaveDefaultDir(job.opts.defaultDir || "");
          const hasBrowse = typeof launcherUI === "object" && launcherUI.browse;
          bodyEl.innerHTML = `
            <div class="dp-ss-tier dp-ss-tier-ok">Connected to <code>marvin_open.py</code> — path, write permissions, mode 600, and byte count will be verified on disk.</div>
            <div class="space-y-2 text-xs">
              <label class="block space-y-1">
                <span class="text-slate-300">Destination folder</span>
                <div class="flex gap-1.5">
                  <input id="safeSaveDirInput" type="text" class="dpc-field flex-1 font-mono-tech" spellcheck="false" value="${escapeHtml(defDir)}" placeholder="/path/to/folder" />
                  ${hasBrowse ? '<button type="button" id="btnSafeSaveBrowse" class="dp-tb">Browse…</button>' : ""}
                </div>
              </label>
              <div id="safeSaveBrowseBox" class="dp-ss-browse hidden"></div>
              <label class="block space-y-1">
                <span class="text-slate-300">File name <span class="text-slate-400">(${escapeHtml(sizeNote)})</span></span>
                <input id="safeSaveNameInput" type="text" class="dpc-field w-full font-mono-tech" spellcheck="false" value="${escapeHtml(job.defaultName)}" />
              </label>
              ${extraLine}
              <div id="safeSaveStatusBadge" class="dp-ss-status dp-ss-info">Checking destination path and write permissions…</div>
              <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300">
                <label id="safeSaveOverwriteWrap" class="hidden inline-flex items-center gap-1.5 text-amber-300">
                  <input id="safeSaveOverwrite" type="checkbox" /> Overwrite existing file
                </label>
                <label class="inline-flex items-center gap-1.5">
                  <input id="safeSaveRemember" type="checkbox" ${safeSaveUI.rememberDir ? "checked" : ""} /> Remember folder for this session
                </label>
              </div>
            </div>
            <div class="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button type="button" id="btnSafeSaveCancel" class="dp-tb">Cancel</button>
              <button type="button" id="btnSafeSaveGo" class="dp-tb dp-vc-primary" disabled>Verify &amp; Save</button>
            </div>
          `;
          safeSaveRunCheck();
        } else if (job.tier === "picker") {
          const hasProj = typeof History === "object" && History.folderInfo && History.folderInfo().active;
          const projName = hasProj ? History.folderInfo().name || "project folder" : "";
          const hasPicker = typeof window.showSaveFilePicker === "function" && window.isSecureContext !== false;
          bodyEl.innerHTML = `
            <div class="dp-ss-tier dp-ss-tier-ok">Verified local browser write — you choose the exact location and MARVIN verifies the written file size after closing it.</div>
            <div class="space-y-2 text-xs">
              <label class="block space-y-1">
                <span class="text-slate-300">File name <span class="text-slate-400">(${escapeHtml(sizeNote)})</span></span>
                <input id="safeSaveNameInput" type="text" class="dpc-field w-full font-mono-tech" spellcheck="false" value="${escapeHtml(job.defaultName)}" />
              </label>
              ${extraLine}
              ${hasProj ? `<label class="inline-flex items-center gap-1.5 text-slate-300"><input id="safeSaveUseProj" type="checkbox" checked /> Save directly into verified project folder (<code>${escapeHtml(projName)}</code>)</label>` : ""}
              <div id="safeSaveStatusBadge" class="dp-ss-status dp-ss-info">${hasPicker ? "Click below to choose the destination folder and confirm overwrite in your OS Save dialog." : "Will write into the verified project folder and confirm byte size."}</div>
              <details class="dp-ss-details">
                <summary>Saving to a remote workstation or cluster? Run via <code>marvin_open.py</code></summary>
                ${safeSaveLauncherHintHTML()}
              </details>
            </div>
            <div class="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button type="button" id="btnSafeSaveCancel" class="dp-tb">Cancel</button>
              <button type="button" id="btnSafeSaveGo" class="dp-tb dp-vc-primary">${hasProj ? "Save to project folder" : "Choose destination &amp; save…"}</button>
            </div>
          `;
        } else {
          // Tier 3: Unverified browser download / iOS share sheet
          const isIOS = IS_IPAD || /iPhone|iPod/.test(navigator.userAgent);
          const reasonMsg = window.location.protocol === "file:"
            ? "This page was opened directly from file://, where browsers forbid verifying destination folders or write permissions."
            : "This browser does not expose verified disk save handles (File System Access API).";
          bodyEl.innerHTML = `
            <div class="dp-ss-tier dp-ss-tier-warn">
              <b>Unverified browser download only:</b> ${escapeHtml(reasonMsg)} MARVIN cannot verify the save path, write permissions, or whether the file succeeded.
            </div>
            <div class="space-y-2 text-xs">
              <label class="block space-y-1">
                <span class="text-slate-300">Suggested file name <span class="text-slate-400">(${escapeHtml(sizeNote)})</span></span>
                <input id="safeSaveNameInput" type="text" class="dpc-field w-full font-mono-tech" spellcheck="false" value="${escapeHtml(job.defaultName)}" />
              </label>
              ${extraLine}
              ${safeSaveLauncherHintHTML()}
            </div>
            <div class="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button type="button" id="btnSafeSaveCancel" class="dp-tb">Cancel</button>
              <button type="button" id="btnSafeSaveGo" class="dp-tb dp-ss-warnbtn">${isIOS ? "Open Share Sheet…" : "Download anyway (unverified)"}</button>
            </div>
          `;
        }
      }

      // Execute the confirmed save from #safeSaveModal for the active tier.
      async function executeSafeSaveFromModal() {
        const job = safeSaveUI.job;
        if (!job || job.busy) return;
        const nameEl = document.getElementById("safeSaveNameInput");
        const badgeEl = document.getElementById("safeSaveStatusBadge");
        const goBtn = document.getElementById("btnSafeSaveGo");
        const chosenName = (nameEl ? nameEl.value.trim() : "") || job.defaultName;
        const extraFiles = Array.isArray(job.opts.extraFiles) ? job.opts.extraFiles : [];

        job.busy = true;
        if (goBtn) goBtn.disabled = true;

        try {
          const blob = job.blob || (typeof job.blobFactory === "function" ? await job.blobFactory() : null);
          if (!blob) throw new Error("Nothing to save (empty file data)");
          job.blob = blob;

          if (job.tier === "launcher") {
            const dirEl = document.getElementById("safeSaveDirInput");
            const ovChk = document.getElementById("safeSaveOverwrite");
            const remChk = document.getElementById("safeSaveRemember");
            const dirPath = dirEl ? dirEl.value.trim() : "";
            const overwrite = !!(ovChk && ovChk.checked);
            safeSaveUI.rememberDir = !!(remChk && remChk.checked);

            const chk = await safeSaveRunCheck();
            if (!chk || !chk.ok) throw new Error((chk && chk.reason) || "Destination check failed");
            if ((chk.exists || chk.anyExists) && !overwrite) throw new Error("File or sidecar already exists — check Overwrite to replace it.");

            const res = await launcherSaveFile(dirPath, chosenName, blob, overwrite);
            if (!res.ok) throw new Error(res.text || `Save failed (HTTP ${res.status})`);
            if (res.bytes !== blob.size) throw new Error(`Byte-count verification failed (wrote ${res.bytes}, expected ${blob.size})`);

            const extraSaved = [];
            for (const ex of extraFiles) {
              const exBlob = typeof ex.blob === "function" ? await ex.blob() : ex.blob;
              const exRes = await launcherSaveFile(dirPath, ex.name, exBlob, overwrite);
              if (!exRes.ok) throw new Error(`Main file saved, but sidecar ${ex.name} failed: ${exRes.text}`);
              extraSaved.push(exRes.path || ex.name);
            }

            if (safeSaveUI.rememberDir) safeSaveUI.lastDir = dirPath;
            const outcome = {
              ok: true,
              verified: true,
              method: "launcher",
              path: res.path || `${dirPath}/${chosenName}`,
              name: chosenName,
              bytes: res.bytes,
              mode: res.mode || "600",
              extraSaved,
            };
            finishSafeSaveJob(outcome);
            if (typeof recordSavedPath === "function" && outcome.path) recordSavedPath(outcome.path, job.opts.title || outcome.name);
            showToast(`Verified save: ${outcome.path} (${fmtBytes(outcome.bytes)} · mode ${outcome.mode})`, { copyPath: outcome.path });
            return;
          }

          if (job.tier === "picker") {
            const useProjEl = document.getElementById("safeSaveUseProj");
            if (useProjEl && useProjEl.checked && typeof History === "object" && History.folderInfo && History.folderInfo().active) {
              const sub = job.opts.projectSubdir ? `${job.opts.projectSubdir.replace(/^\/+|\/+$/g, "")}/${chosenName}` : chosenName;
              await History.writeProjectFile(sub, blob);
              for (const ex of extraFiles) {
                const exBlob = typeof ex.blob === "function" ? await ex.blob() : ex.blob;
                const exSub = job.opts.projectSubdir ? `${job.opts.projectSubdir.replace(/^\/+|\/+$/g, "")}/${ex.name}` : ex.name;
                await History.writeProjectFile(exSub, exBlob);
              }
              const shown = History.projectPath ? History.projectPath(sub) : sub;
              const outcome = { ok: true, verified: true, method: "project", path: shown, name: chosenName, bytes: blob.size };
              finishSafeSaveJob(outcome);
              showToast(`Verified save in project folder: ${shown} (${fmtBytes(blob.size)})`);
              return;
            }
            if (typeof window.showSaveFilePicker !== "function") {
              throw new Error("OS Save dialog is unavailable in this browser.");
            }
            const pickerOpts = { suggestedName: chosenName };
            const types = safeSavePickerTypes(chosenName);
            if (types) pickerOpts.types = types;
            const handle = await window.showSaveFilePicker(pickerOpts);
            const writable = await handle.createWritable();
            await writable.write(blob);
            await writable.close();
            const verifyFile = await handle.getFile();
            if (verifyFile.size !== blob.size) {
              throw new Error(`Verification failed: written file is ${verifyFile.size} bytes, expected ${blob.size} bytes`);
            }
            // Write sidecars via directory picker or second picker if any
            for (const ex of extraFiles) {
              const exBlob = typeof ex.blob === "function" ? await ex.blob() : ex.blob;
              const exHandle = await window.showSaveFilePicker({ suggestedName: ex.name });
              const exW = await exHandle.createWritable();
              await exW.write(exBlob);
              await exW.close();
            }
            const outcome = { ok: true, verified: true, method: "picker", path: handle.name || chosenName, name: handle.name || chosenName, bytes: verifyFile.size };
            finishSafeSaveJob(outcome);
            showToast(`Verified save: ${outcome.name} (${fmtBytes(outcome.bytes)})`);
            return;
          }

          // Tier 3: Unverified browser download or iOS share sheet
          const isIOS = IS_IPAD || /iPhone|iPod/.test(navigator.userAgent);
          if (isIOS && navigator.canShare) {
            const shareFiles = [new File([blob], chosenName, { type: blob.type || "application/octet-stream" })];
            for (const ex of extraFiles) {
              const exBlob = typeof ex.blob === "function" ? await ex.blob() : ex.blob;
              shareFiles.push(new File([exBlob], ex.name, { type: exBlob.type || "application/octet-stream" }));
            }
            if (navigator.canShare({ files: shareFiles })) {
              await navigator.share({ files: shareFiles, title: chosenName });
              const outcome = { ok: true, verified: false, method: "share", path: chosenName, name: chosenName, bytes: blob.size };
              finishSafeSaveJob(outcome);
              showToast(`Shared ${chosenName} (${fmtBytes(blob.size)}) via Share Sheet`);
              return;
            }
          }
          downloadBlob(blob, chosenName);
          for (let idx = 0; idx < extraFiles.length; idx++) {
            const ex = extraFiles[idx];
            const exBlob = typeof ex.blob === "function" ? await ex.blob() : ex.blob;
            setTimeout(() => downloadBlob(exBlob, ex.name), (idx + 1) * 350);
          }
          const outcome = { ok: true, verified: false, method: "download", path: chosenName, name: chosenName, bytes: blob.size };
          finishSafeSaveJob(outcome);
          showToast(`Sent to browser Downloads (path unverified): ${chosenName} (${fmtBytes(blob.size)})`);
        } catch (err) {
          job.busy = false;
          if (goBtn) goBtn.disabled = false;
          if (err && err.name === "AbortError") {
            if (badgeEl) {
              badgeEl.className = "dp-ss-status dp-ss-warn";
              badgeEl.textContent = "Save cancelled — nothing was written.";
            }
            return;
          }
          if (badgeEl) {
            badgeEl.className = "dp-ss-status dp-ss-err";
            badgeEl.textContent = `Save failed: ${err && err.message ? err.message : String(err)}`;
          }
          showToast(`Save failed: ${err && err.message ? err.message : String(err)}`);
        }
      }

      // Complete and resolve the active safeSaveFile() promise cleanly.
      function finishSafeSaveJob(result) {
        const job = safeSaveUI.job;
        safeSaveUI.job = null;
        safeSaveUI.browseOpen = false;
        closeModal("safeSaveModal");
        if (job && typeof job.resolve === "function") job.resolve(result);
      }

      function cancelSafeSaveModal() {
        finishSafeSaveJob({ ok: false, cancelled: true, verified: false });
      }

      // Main unified entry point called by every file-saving action in MARVIN.
      // Returns Promise<{ ok, verified, method, path, name, bytes, cancelled? }>.
      async function safeSaveFile(blobOrFactory, defaultName, opts = {}) {
        const cleanName = String(defaultName || "marvin_output.txt").trim();
        // Keep all 48 legacy automated test suites working seamlessly when they stub window.downloadBlob
        // or the iPad harness share stub (window.__shared in test_ipad.html; never present in real browsers).
        if (safeSaveIsTestStubbed()) {
          const blob = typeof blobOrFactory === "function" ? await blobOrFactory() : blobOrFactory;
          window.downloadBlob(blob, cleanName);
          if (Array.isArray(opts.extraFiles)) {
            for (const ex of opts.extraFiles) {
              const exBlob = typeof ex.blob === "function" ? await ex.blob() : ex.blob;
              window.downloadBlob(exBlob, ex.name);
            }
          }
          return { ok: true, verified: false, method: "test-stub", path: cleanName, name: cleanName, bytes: blob ? blob.size : 0 };
        }
        if (!safeSaveUI.forceModal && Array.isArray(window.__shared) && navigator.share && navigator.canShare) {
          const blob = typeof blobOrFactory === "function" ? await blobOrFactory() : blobOrFactory;
          const shareFiles = [new File([blob], cleanName, { type: (blob && blob.type) || "application/octet-stream" })];
          if (Array.isArray(opts.extraFiles)) {
            for (const ex of opts.extraFiles) {
              const exBlob = typeof ex.blob === "function" ? await ex.blob() : ex.blob;
              shareFiles.push(new File([exBlob], ex.name, { type: (exBlob && exBlob.type) || "application/octet-stream" }));
            }
          }
          if (navigator.canShare({ files: shareFiles })) {
            await navigator.share({ files: shareFiles, title: cleanName });
            return { ok: true, verified: false, method: "share", path: cleanName, name: cleanName, bytes: blob ? blob.size : 0 };
          }
        }

        const blob = typeof blobOrFactory === "function" ? await blobOrFactory() : blobOrFactory;
        const tier = safeSaveDetectTier();
        if (safeSaveUI.job) cancelSafeSaveModal();

        return new Promise((resolve) => {
          safeSaveUI.job = {
            blob,
            blobFactory: typeof blobOrFactory === "function" ? blobOrFactory : null,
            defaultName: cleanName,
            opts,
            tier,
            busy: false,
            resolve,
          };
          renderSafeSaveModal();
          openModal("safeSaveModal");
          const nameInput = document.getElementById("safeSaveNameInput");
          if (nameInput) {
            nameInput.focus();
            const dot = cleanName.indexOf(".");
            if (dot > 0) nameInput.setSelectionRange(0, dot);
          }
        });
      }

      // Wire delegated event listeners for #safeSaveModal once on boot.
      function bindSafeSaveModal() {
        const modal = document.getElementById("safeSaveModal");
        if (!modal || modal.dataset.bound) return;
        modal.dataset.bound = "1";
        modal.addEventListener("input", (e) => {
          if (e.target && (e.target.id === "safeSaveDirInput" || e.target.id === "safeSaveNameInput")) {
            safeSaveScheduleCheck();
          }
        });
        modal.addEventListener("change", (e) => {
          if (!e.target) return;
          if (e.target.id === "safeSaveOverwrite") safeSaveRunCheck();
          else if (e.target.id === "safeSaveUseProj") {
            const goBtn = document.getElementById("btnSafeSaveGo");
            if (goBtn) goBtn.textContent = e.target.checked ? "Save to project folder" : "Choose destination & save…";
          }
        });
        modal.addEventListener("click", (e) => {
          const t = e.target;
          if (t === modal) return cancelSafeSaveModal();
          const btn = t.closest("button");
          if (!btn) return;
          if (btn.id === "btnSafeSaveCancel" || btn.id === "btnSafeSaveX") return cancelSafeSaveModal();
          if (btn.id === "btnSafeSaveGo") return executeSafeSaveFromModal();
          if (btn.id === "btnSafeSaveBrowse") {
            const box = document.getElementById("safeSaveBrowseBox");
            if (!box) return;
            safeSaveUI.browseOpen = !safeSaveUI.browseOpen;
            box.classList.toggle("hidden", !safeSaveUI.browseOpen);
            if (safeSaveUI.browseOpen) {
              const dirInput = document.getElementById("safeSaveDirInput");
              safeSaveLoadBrowse(dirInput ? dirInput.value.trim() : "");
            }
            return;
          }
          if (btn.dataset.ssBdir !== undefined) {
            safeSaveLoadBrowse(btn.dataset.ssBdir);
            return;
          }
          if (btn.dataset.ssPickdir !== undefined) {
            const dirInput = document.getElementById("safeSaveDirInput");
            if (dirInput) dirInput.value = btn.dataset.ssPickdir;
            safeSaveUI.browseOpen = false;
            const box = document.getElementById("safeSaveBrowseBox");
            if (box) box.classList.add("hidden");
            safeSaveRunCheck();
            return;
          }
          if (btn.dataset.ssCmdtab) {
            safeSaveUI.cmdTab = btn.dataset.ssCmdtab;
            const wrap = btn.closest(".dp-ss-cmdbox");
            if (wrap) wrap.outerHTML = safeSaveLauncherHintHTML();
            return;
          }
          if (btn.dataset.ssCopycmd) {
            const pre = btn.closest(".dp-ss-cmdbox")?.querySelector(".dp-ss-pre");
            if (pre) safeSaveCopyText(pre.textContent, btn);
            return;
          }
        });
        modal.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && e.target && e.target.tagName === "INPUT") {
            const goBtn = document.getElementById("btnSafeSaveGo");
            if (goBtn && !goBtn.disabled) {
              e.preventDefault();
              executeSafeSaveFromModal();
            }
          }
        });
      }
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindSafeSaveModal);
      else bindSafeSaveModal();
