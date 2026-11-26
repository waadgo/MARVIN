      /*************************************************************************
       * 39. MARVIN 1.4: DISK-BACKED REGISTRATION HISTORY, COLLAPSIBLE PAIR
       *     CARDS, YELLOW FAILED-CHECKPOINT WARNING BAR & COPYABLE PATHS
       *************************************************************************/
      // PURPOSE
      //   Implements MARVIN 1.4's core safety and usability upgrades:
      //   1. Unambiguous extension-preserving naming (locked decision N1 A):
      //      "volume_ukbb.mnc" + "volume_target.nii.gz" ->
      //      "volume_ukbb_mnc_to_volume_target_nii_gz" (used for history folders,
      //      .xfm / .lta / .txt / .mat transforms, .tag landmarks, and resampled files).
      //   2. Explicit collapsible Registration objects (`regObjUI`) in the Register
      //      Inspector: each Moving -> Target pair has its own collapsible card showing
      //      Moving, Target, Active/Applied/Draft/Saved status, pair-scoped landmarks
      //      (locked decision N2 A) with a 1-click "Copy points from another registration"
      //      helper, chain/cycle/conflict indicators for 3+ volume sessions, and a
      //      copyable on-disk history folder path.
      //   3. Automatic verified disk checkpoints via marvin_open.py (`/api/history_probe`,
      //      `/api/history_write`, `/api/history_discover`, `/api/history_read`) or
      //      Chrome/Edge File System Access handles, with a REAL write-permission probe
      //      before trusting any folder (locked decision R1 A).
      //   4. Non-overlapping high-contrast yellow warning bar (`#historyWarnBar`, locked
      //      decision 2A) docked in normal flex flow above `#workspacePanel` (0 px overlap
      //      with brain slices). Re-pops on EVERY failed checkpoint attempt, displays
      //      attempt count + timestamp + selectable reason, and provides an explicit
      //      Close (`×`) button on every individual warning message plus 1-click
      //      "Choose folder…" and "Save manually…" actions.
      //   5. Selectable/copyable paths and a recent-saved-paths ledger (`recentSavedPaths`).
      //
      // DEPENDENCIES
      //   Uses globals from `01_core.js`, `01e_ui.js`, `09_history.js`, `11_xfm_math.js`,
      //   `12_layers.js`, `14_align.js`, `22_lm_math.js`, `23_warp.js`, `24_register.js`,
      //   `25_landmarks.js`, `27_record.js`, `29_launcher.js`, `38_safesave.js`.
      //   Documentation level: ULTRA (AGENTS.md §6).

      // =========================================================================
      // SECTION 1. Unambiguous Extension-Preserving Naming (Locked Decision N1 A)
      // =========================================================================

      // Sanitize one file or volume name while PRESERVING its file extension(s) so that
      // `.mnc`, `.nii`, and `.nii.gz` siblings never collide on disk.
      // INPUT: `rawName` (string, e.g. `"/data/volume_ukbb.mnc"` or `"volume_target.nii.gz"`).
      // OUTPUT: safe ASCII identifier (e.g. `"volume_ukbb_mnc"` or `"volume_target_nii_gz"`).
      // DEBUG CHECK: `regSanitizeFilePart("volume_ukbb.mnc") === "volume_ukbb_mnc"`.
      function regSanitizeFilePart(rawName) {
        // Convert input to string and strip any leading Unix or Windows directory path.
        const base = String(rawName || "").trim().replace(/^.*[\\/]/, "");
        // Replace dots and any non-alphanumeric characters (except hyphens/underscores) with "_".
        const cleaned = base
          .replace(/\./g, "_")
          .replace(/[^A-Za-z0-9_-]+/g, "_")
          .replace(/_+/g, "_")
          .replace(/^_+|_+$/g, "");
        // Truncate overly long names cleanly to stay well within filesystem path limits.
        return (cleaned || "volume").slice(0, 72);
      }

      // Build the canonical unambiguous `<moving>_to_<target>` base stem for a pair of layers.
      // INPUT:
      //   `movingLayer` - layer object being moved (or null)
      //   `targetLayer` - reference/target layer object (or null for `"world"`)
      // OUTPUT: string such as `"volume_ukbb_mnc_to_volume_target_nii_gz"`.
      // REASON: if two open volumes have identical basenames (e.g. two `t1.nii.gz` from different
      //   folders), appending their numeric layer IDs prevents overwriting one with the other.
      function regPairBaseName(movingLayer, targetLayer) {
        const mRaw = movingLayer ? movingLayer.fileName || movingLayer.name || "moving" : "moving";
        const tRaw = targetLayer ? targetLayer.fileName || targetLayer.name || "target" : "world";
        let mPart = regSanitizeFilePart(mRaw);
        let tPart = targetLayer ? regSanitizeFilePart(tRaw) : "world";
        // Disambiguate identically named basenames using their stable in-session layer IDs.
        if (movingLayer && targetLayer && movingLayer !== targetLayer && mPart === tPart) {
          mPart = `${mPart}_id${movingLayer.id}`;
          tPart = `${tPart}_id${targetLayer.id}`;
        }
        return `${mPart}_to_${tPart}`;
      }

      // Build the on-disk registration history directory name for `(movingLayer, targetLayer)`.
      // Matches `HISTORY_FOLDER_SUFFIXES = ("_marvin_reg", "_seg")` enforced by `marvin_open.py`.
      // OUTPUT: string such as `"volume_ukbb_mnc_to_volume_target_nii_gz_marvin_reg"`.
      function regHistoryFolderName(movingLayer, targetLayer) {
        return `${regPairBaseName(movingLayer, targetLayer)}_marvin_reg`;
      }

      // =========================================================================
      // SECTION 2. Copyable Paths & Recent Saved Paths Ledger
      // =========================================================================

      // In-memory ring buffer (newest first, up to 25 entries) of saved files/folders announced
      // during this session so users can inspect or copy any recent output path with one click.
      const recentSavedPaths = [];
      const RECENT_PATHS_MAX = 25;

      // Extract the first plausible absolute Unix (`/a/b/c`) or Windows (`C:\a\b\c`) path from
      // a toast or announcement string. Returns `""` when no absolute path is present.
      // INPUT: `text` (string, e.g. `"Verified save: /data/out.xfm (1.2 KB · mode 600)"`).
      // OUTPUT: string (e.g. `"/data/out.xfm"`) or `""`.
      function extractPathFromText(text) {
        const s = String(text || "");
        // Match a Windows drive path like `C:\folder\file.nii.gz` first.
        const winMatch = /(?:^|[\s:(])([A-Za-z]:\\[^\s,;:()'"<>]+)/.exec(s);
        if (winMatch && winMatch[1]) {
          return winMatch[1].replace(/[.,;:!?)]+$/, "");
        }
        // Match a POSIX absolute path with at least one slash and a non-trivial segment
        // (avoids matching fractions like `1/2` or `Ctrl/Cmd`).
        const unixMatch = /(?:^|[\s:(])(\/[A-Za-z0-9_.~@+-][^\s,;:()'"<>]*)/.exec(s);
        if (unixMatch && unixMatch[1] && unixMatch[1].length >= 3) {
          return unixMatch[1].replace(/[.,;:!?)]+$/, "");
        }
        return "";
      }

      // Record a saved file or folder path into `recentSavedPaths` (deduplicated, newest first).
      function recordSavedPath(pathText, label = "") {
        const clean = String(pathText || "").trim();
        if (!clean) return;
        // Remove any prior duplicate entry for the same path.
        const existingIdx = recentSavedPaths.findIndex((item) => item.path === clean);
        if (existingIdx >= 0) recentSavedPaths.splice(existingIdx, 1);
        // Prepend the new entry with timestamp and optional short label.
        recentSavedPaths.unshift({ path: clean, label: String(label || ""), at: Date.now() });
        if (recentSavedPaths.length > RECENT_PATHS_MAX) recentSavedPaths.length = RECENT_PATHS_MAX;
      }

      // Copy a path string to the user's clipboard using `safeSaveCopyText` when available,
      // falling back to `navigator.clipboard` or a hidden textarea selection.
      // Returns `Promise<boolean>`.
      async function copyPathToClipboard(pathText, btnEl = null) {
        const text = String(pathText || "").trim();
        if (!text) return false;
        if (typeof safeSaveCopyText === "function") {
          return safeSaveCopyText(text, btnEl);
        }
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
        return ok;
      }

      // =========================================================================
      // SECTION 3. Non-Overlapping Yellow Failed-Checkpoint Warning Bar (2A)
      // =========================================================================

      // State store for active and dismissed failed-checkpoint warnings.
      // `items`: array of warning objects keyed by logical source (`"reg:<id>"` or `"seg:<id>"`).
      // `seq`: monotonically increasing integer ID for DOM matching.
      // `totalFailures`: cumulative count of failed checkpoint save attempts across the session.
      const historyWarnUI = {
        items: [],
        seq: 0,
        totalFailures: 0,
      };

      // Format a timestamp in milliseconds as `HH:MM:SS` in the user's local clock.
      function historyWarnClock(ms) {
        const d = new Date(ms || Date.now());
        const two = (n) => String(n).padStart(2, "0");
        return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
      }

      // Record a failed history checkpoint attempt and display (or RE-OPEN) its yellow warning
      // banner in `#historyWarnBar`.
      //
      // CRITICAL INVARIANT (Locked Decision 2A):
      //   Even if the user previously clicked Close (`×`) to dismiss this warning, a NEW failed
      //   checkpoint attempt MUST set `item.dismissed = false` and visibly re-open the warning
      //   with the incremented attempt count so silent work loss can never occur.
      //
      // INPUT: object `{ key, scope, title, reason, onChooseFolder, onManualSave }`.
      // OUTPUT: the updated or newly created warning item object.
      function historyWarnPush(spec = {}) {
        const key = String(spec.key || `warn_${Date.now()}`);
        const now = Date.now();
        historyWarnUI.totalFailures += 1;
        let item = historyWarnUI.items.find((x) => x.key === key);
        if (item) {
          // Existing warning source failed again: increment count, update reason, and RE-SHOW it!
          item.attempts += 1;
          item.lastAt = now;
          item.title = String(spec.title || item.title);
          if (typeof spec.titleFn === "function") item.titleFn = spec.titleFn;
          item.reason = String(spec.reason || item.reason || "Could not write checkpoint to disk.");
          item.scope = spec.scope || item.scope || "register";
          if (typeof spec.onChooseFolder === "function") item.onChooseFolder = spec.onChooseFolder;
          if (typeof spec.onManualSave === "function") item.onManualSave = spec.onManualSave;
          item.dismissed = false;
        } else {
          // Brand-new warning source: allocate a unique numeric id and append to the stack.
          item = {
            id: ++historyWarnUI.seq,
            key,
            scope: spec.scope || "register",
            title: String(spec.title || "No history saved on disk"),
            titleFn: typeof spec.titleFn === "function" ? spec.titleFn : null,
            reason: String(spec.reason || "Could not write checkpoint to disk."),
            attempts: 1,
            lastAt: now,
            onChooseFolder: typeof spec.onChooseFolder === "function" ? spec.onChooseFolder : null,
            onManualSave: typeof spec.onManualSave === "function" ? spec.onManualSave : null,
            dismissed: false,
          };
          historyWarnUI.items.push(item);
        }
        renderHistoryWarnBar();
        historyWarnSyncTopBadge();
        return item;
      }

      // Dismiss ONE specific warning banner by its numeric `id` (explicit Close `×` button).
      // The warning stays in `historyWarnUI.items` with `dismissed = true` so the top-bar amber
      // indicator still knows disk history is missing, and the next failed save re-pops it.
      function historyWarnDismiss(id) {
        const numId = Number(id);
        const item = historyWarnUI.items.find((x) => x.id === numId);
        if (!item) return false;
        item.dismissed = true;
        renderHistoryWarnBar();
        historyWarnSyncTopBadge();
        return true;
      }

      // Clear one warning permanently once a verified on-disk checkpoint succeeds for `key`,
      // or clear all warnings when called with no argument (`key == null`).
      function historyWarnClear(key = null) {
        const before = historyWarnUI.items.length;
        if (key == null) historyWarnUI.items = [];
        else historyWarnUI.items = historyWarnUI.items.filter((x) => x.key !== key);
        if (historyWarnUI.items.length !== before) {
          renderHistoryWarnBar();
          historyWarnSyncTopBadge();
        }
      }

      // Return `true` when any unresolved disk-history failure exists (even if currently dismissed).
      function historyWarnHasUnresolved() {
        return historyWarnUI.items.length > 0;
      }

      // Update the `#btnHistory` top-bar indicator when unresolved history save failures exist.
      function historyWarnSyncTopBadge() {
        const btn = document.getElementById("btnHistory");
        const dot = document.getElementById("historyDot");
        if (!btn) return;
        const unresolved = historyWarnUI.items.length;
        btn.classList.toggle("dp-hist-warn-active", unresolved > 0);
        if (unresolved > 0 && dot) {
          dot.className = "dp-dot dp-dot-amber";
        }
      }

      // Render `#historyWarnBar` (normal flex-flow yellow warning stack directly above
      // `#workspacePanel`, guaranteeing 0 px overlap with any slice viewport).
      function renderHistoryWarnBar() {
        const bar = document.getElementById("historyWarnBar");
        if (!bar) return;
        // Drop registration warnings whose moving/target layer was closed.
        historyWarnUI.items = historyWarnUI.items.filter((x) => {
          if (x && typeof x.key === "string" && x.key.startsWith("reg:") && x.scope === "register") {
            const regId = x.key.slice(4);
            const r = regObjFind(regId);
            if (r) {
              const p = regObjLayers(r);
              return !!(p.moving && p.target);
            }
          }
          return true;
        });
        const visible = historyWarnUI.items.filter((x) => !x.dismissed);
        if (!visible.length) {
          bar.classList.add("hidden");
          bar.innerHTML = "";
          document.body.classList.remove("dp-hwarn-shown");
          if (typeof markViewsDirty === "function") markViewsDirty();
          return;
        }
        const rowsHtml = visible
          .map((item) => {
            const liveTitle = typeof item.titleFn === "function" ? item.titleFn() || item.title : item.title;
            const countLabel = item.attempts > 1 ? ` (attempt #${item.attempts}, ${historyWarnClock(item.lastAt)})` : ` (${historyWarnClock(item.lastAt)})`;
            const chooseBtn = item.onChooseFolder
              ? `<button type="button" class="dp-hwarn-btn" data-hwarn-act="choose" data-hwarn-id="${item.id}" title="Choose a writable folder for automatic disk history">Choose folder…</button>`
              : "";
            const manualBtn = item.onManualSave
              ? `<button type="button" class="dp-hwarn-btn dp-hwarn-btn-strong" data-hwarn-act="manual" data-hwarn-id="${item.id}" title="Save your current work manually right now">Save manually…</button>`
              : "";
            return `<div class="dp-hwarn-row" role="alert" data-hwarn-row="${item.id}" data-hwarn-key="${escapeHtml(item.key)}">
              <span class="dp-hwarn-ico" aria-hidden="true">⚠</span>
              <span class="dp-hwarn-text">
                <b>No history saved on file — save manually:</b>
                <span class="dp-hwarn-title">${escapeHtml(liveTitle)}</span>${escapeHtml(countLabel)} ·
                <span class="dp-hwarn-reason">${escapeHtml(item.reason)}</span>
              </span>
              <span class="dp-hwarn-acts">
                ${chooseBtn}
                ${manualBtn}
                <button type="button" class="dp-hwarn-close" data-hwarn-act="close" data-hwarn-id="${item.id}" aria-label="Close warning" title="Dismiss this reminder until the next failed save attempt">✕</button>
              </span>
            </div>`;
          })
          .join("");
        bar.innerHTML = rowsHtml;
        bar.classList.remove("hidden");
        document.body.classList.add("dp-hwarn-shown");
        // Views automatically refit to the slightly shorter flex workspace via ResizeObserver;
        // also re-sync Register headers and corner text placement in the next animation frame.
        if (typeof markViewsDirty === "function") markViewsDirty();
        requestAnimationFrame(() => {
          if (typeof regActive === "function" && regActive() && typeof regFitHeads === "function") regFitHeads();
          if (typeof dpcPlaceCornerTexts === "function") dpcPlaceCornerTexts();
        });
      }

      // Attach click handlers on `#historyWarnBar` once at boot.
      function bindHistoryWarnBar() {
        const bar = document.getElementById("historyWarnBar");
        if (!bar || bar.dataset.bound) return;
        bar.dataset.bound = "1";
        bar.addEventListener("click", (e) => {
          const btn = e.target.closest("[data-hwarn-act]");
          if (!btn) return;
          const act = btn.dataset.hwarnAct;
          const id = Number(btn.dataset.hwarnId);
          const item = historyWarnUI.items.find((x) => x.id === id);
          if (!item) return;
          if (act === "close") {
            historyWarnDismiss(id);
          } else if (act === "choose" && typeof item.onChooseFolder === "function") {
            item.onChooseFolder();
          } else if (act === "manual" && typeof item.onManualSave === "function") {
            item.onManualSave();
          }
        });
      }

      // =========================================================================
      // SECTION 4. Explicit Collapsible Registration Objects & Disk Persistence
      // =========================================================================

      // Global registry of explicit Registration objects for the current workspace session.
      // Each object represents ONE unambiguous `(Moving -> Target)` transformation pair with:
      //   - its own collapsible card in the Register Inspector
      //   - its own pair-scoped landmarks list (locked decision N2 A)
      //   - its own stored transform snapshot (allowing clean switching when two pairs share
      //     the same moving volume)
      //   - its own verified on-disk history folder (`<moving>_to_<target>_marvin_reg/`)
      const regObjUI = {
        list: [],
        activeId: null,
        seq: 0,
        discovered: [],
        newPairOpen: false,
        syncing: false,
        writeChains: new Map(),
      };

      // Deep-clone a landmarks array (`[{ id, name, on, pts: { [layerId]: [x, y, z] } }]`)
      // so each Registration object owns an independent copy of its landmarks (N2 A).
      function regObjCloneLandmarks(list) {
        if (!Array.isArray(list)) return [];
        return list.map((lm) => {
          const ptsCopy = {};
          if (lm && lm.pts && typeof lm.pts === "object") {
            for (const key of Object.keys(lm.pts)) {
              const p = lm.pts[key];
              if (Array.isArray(p) && p.length === 3) ptsCopy[key] = [p[0], p[1], p[2]];
            }
          }
          return { id: lm.id, name: lm.name, on: lm.on !== false, pts: ptsCopy };
        });
      }

      // Snapshot the transform state (`T`, `T0`, `p`, `c`, `source`, `warp`) of a layer `L`.
      function regObjCloneXfm(L) {
        if (!L || !L.xfm) return null;
        return {
          T: m4Copy(L.T),
          T0: m4Copy(L.xfm.T0),
          p: { ...L.xfm.p },
          c: L.xfm.c.slice(),
          source: L.xfm.source || "",
          warp: typeof warpCopy === "function" ? warpCopy(L.warp) : null,
        };
      }

      // Compute a lightweight FNV-1a 32-bit hex checksum of a UTF-8 string for `steps.jsonl`
      // integrity verification.
      function regObjChecksum(text) {
        const s = String(text || "");
        let h = 2166136261 >>> 0;
        for (let i = 0; i < s.length; i++) {
          h ^= s.charCodeAt(i);
          h = Math.imul(h, 16777619) >>> 0;
        }
        return h.toString(16).padStart(8, "0");
      }

      // Look up a Registration object by its string `id`.
      function regObjFind(id) {
        return regObjUI.list.find((r) => r.id === id) || null;
      }

      // Look up a Registration object matching a specific `(movingId, targetId)` pair.
      function regObjFindPair(movingId, targetId) {
        return regObjUI.list.find((r) => r.movingId === movingId && r.targetId === targetId) || null;
      }

      // Return the currently active Registration object, or `null`.
      function regObjActive() {
        return regObjUI.activeId ? regObjFind(regObjUI.activeId) : null;
      }

      // Resolve the live moving and target `layer` objects for a Registration object `reg`.
      function regObjLayers(reg) {
        if (!reg) return { moving: null, target: null };
        const moving = typeof findLayer === "function" ? findLayer(reg.movingId) : null;
        const target = reg.targetId ? (typeof findLayer === "function" ? findLayer(reg.targetId) : null) : null;
        return { moving, target };
      }

      // Return the displayed disk path of a Registration object's history folder (or `""`).
      function regObjFolderPath(reg) {
        if (!reg) return "";
        if (reg.baseDir) {
          const sep = reg.baseDir.includes("\\") && !reg.baseDir.includes("/") ? "\\" : "/";
          const trimmed = reg.baseDir.replace(/[\\/]+$/, "");
          return `${trimmed}${sep}${reg.folderName}`;
        }
        if (reg.dirHandle) {
          return `${reg.dirHandle.name}/${reg.folderName}`;
        }
        return "";
      }

      // Detect whether `reg` forms part of a registration chain (for example, `#3 -> #1` when
      // `#1` is itself moved by an applied registration `#1 -> #2`).
      // Returns a plain-English explanation string, or `""`.
      function regObjChainNote(reg) {
        if (!reg || !reg.targetId) return "";
        const parent = regObjUI.list.find((r) => r !== reg && r.movingId === reg.targetId && r.applied);
        if (!parent) return "";
        const pLayers = regObjLayers(parent);
        const rLayers = regObjLayers(reg);
        if (!pLayers.moving || !pLayers.target || !rLayers.moving || !rLayers.target) return "";
        return `Chained via ${fileTag(pLayers.moving)} → ${fileTag(pLayers.target)} (display composes ${fileTag(rLayers.moving)} → ${fileTag(pLayers.moving)} → ${fileTag(pLayers.target)}; saved .xfm stays relative ${fileTag(rLayers.moving)} → ${fileTag(rLayers.target)})`;
      }

      // Detect whether adding/applying `movingId -> targetId` would create a directed cycle
      // among applied registrations (e.g. `#1 -> #2` and `#2 -> #1`).
      function regObjHasCycle(movingId, targetId) {
        if (!movingId || !targetId) return false;
        if (movingId === targetId) return true;
        let cur = targetId;
        const seen = new Set([movingId]);
        for (let hop = 0; hop < 32 && cur; hop++) {
          if (seen.has(cur)) return true;
          seen.add(cur);
          const nextReg = regObjUI.list.find((r) => r.movingId === cur && r.applied);
          cur = nextReg ? nextReg.targetId : null;
        }
        return false;
      }

      // Return all OTHER registrations that share the same moving volume as `reg`.
      function regObjSharedMovingSiblings(reg) {
        if (!reg) return [];
        return regObjUI.list.filter((r) => r !== reg && r.movingId === reg.movingId);
      }

      // Save the currently live `lmUI` landmarks and moving layer transform snapshot back into
      // Registration object `reg` before switching away or checkpointing.
      function regObjCaptureLive(reg) {
        if (!reg) return;
        const { moving } = regObjLayers(reg);
        if (typeof lmUI === "object" && lmUI) {
          reg.landmarks = {
            list: regObjCloneLandmarks(lmUI.list),
            seq: lmUI.seq || 0,
            active: lmUI.active || null,
            kind: lmUI.kind || "rigid",
          };
        }
        if (moving && reg.applied) {
          reg.xfm = regObjCloneXfm(moving);
        }
      }

      // Load a Registration object's pair-scoped landmarks (`N2 A`) into live `lmUI`.
      function regObjApplyLandmarksToLive(reg) {
        if (!reg || typeof lmUI !== "object" || !lmUI) return;
        const lm = reg.landmarks || { list: [], seq: 0, active: null, kind: "rigid" };
        lmUI.list = regObjCloneLandmarks(lm.list);
        lmUI.seq = lm.seq || 0;
        lmUI.active = lm.active || null;
        lmUI.kind = lm.kind || "rigid";
        lmUI.drag = null;
        lmUI.fitKey = "";
        lmUI.kindKey = "";
        if (typeof renderLandmarkPanel === "function") renderLandmarkPanel();
      }

      // Create (or reuse) an explicit Registration object for `(movingLayer, targetLayer)`.
      // INPUT:
      //   `movingLayer` - volume/label layer being registered
      //   `targetLayer` - target volume layer
      //   `opts`: `{ activate: boolean, inheritMatchingLandmarks: boolean, id?: string }`
      // OUTPUT: the Registration object.
      function regObjCreate(movingLayer, targetLayer, opts = {}) {
        if (!movingLayer || !targetLayer || movingLayer === targetLayer) return null;
        const existing = regObjFindPair(movingLayer.id, targetLayer.id);
        if (existing) {
          if (opts.activate) regObjActivate(existing.id, { skipPairUiSync: !!opts.skipPairUiSync });
          return existing;
        }
        // Check if another registration already owns `movingLayer` as its moving volume.
        const hasSiblingApplied = regObjUI.list.some((r) => r.movingId === movingLayer.id && r.applied);
        // Decide initial landmarks for the new pair:
        // Under locked decision N2 A, each pair owns its own isolated landmark list by default.
        // Only when auto-initializing the first/matching pair while `lmUI.list` ALREADY holds
        // landmarks for BOTH `movingLayer` and `targetLayer` (e.g. legacy scripts/tests that
        // pre-populated `lmUI.list`) do we inherit those matching points cleanly.
        let initLandmarks = { list: [], seq: 0, active: null, kind: (typeof lmUI === "object" && lmUI.kind) || "rigid" };
        if (opts.inheritMatchingLandmarks && typeof lmUI === "object" && Array.isArray(lmUI.list) && lmUI.list.length) {
          const matching = lmUI.list.filter((x) => x && x.pts && (x.pts[movingLayer.id] || x.pts[targetLayer.id]));
          if (matching.length) {
            initLandmarks = {
              list: regObjCloneLandmarks(matching),
              seq: lmUI.seq || matching.length,
              active: lmUI.active || null,
              kind: lmUI.kind || "rigid",
            };
          }
        }
        const preferredBaseDir =
          typeof safeSaveParentDir === "function"
            ? safeSaveParentDir(movingLayer.givenPath || "") ||
              (typeof launcherUI === "object" && launcherUI.roots && launcherUI.roots[0]) ||
              ""
            : "";
        const reg = {
          id: opts.id || `reg_${++regObjUI.seq}`,
          movingId: movingLayer.id,
          targetId: targetLayer.id,
          movingName: movingLayer.fileName || movingLayer.name || `Layer ${movingLayer.id}`,
          targetName: targetLayer.fileName || targetLayer.name || `Layer ${targetLayer.id}`,
          movingFp: movingLayer.fingerprint || "",
          targetFp: targetLayer.fingerprint || "",
          pairKey: `${movingLayer.id}->${targetLayer.id}`,
          folderName: regHistoryFolderName(movingLayer, targetLayer),
          baseDir: opts.baseDir !== undefined ? opts.baseDir : preferredBaseDir,
          dirHandle: opts.dirHandle || null,
          diskState: opts.diskState || "uninitialized", // uninitialized | probing | ok | readonly | unsupported | error
          diskError: "",
          lastSavedAt: 0,
          stepCount: 0,
          unsavedSteps: 0,
          collapsed: false,
          applied: !hasSiblingApplied,
          xfm: regObjCloneXfm(movingLayer),
          landmarks: initLandmarks,
          stepsLog: [],
        };
        // Collapse other cards gently so the newly added registration is immediately clear.
        if (opts.activate) {
          for (const other of regObjUI.list) other.collapsed = true;
        }
        regObjUI.list.push(reg);
        if (opts.activate || !regObjUI.activeId) {
          regObjActivate(reg.id, { skipPairUiSync: !!opts.skipPairUiSync, isFresh: true });
        } else {
          renderRegObjectsPanel();
        }
        return reg;
      }

      // Switch the active Registration card to `id`:
      //   1. Saves live landmarks & transform snapshot into the previously active card.
      //   2. Marks `id` active and expands its collapsible card.
      //   3. Restores `id`'s pair-scoped landmarks into `lmUI` (N2 A).
      //   4. Synchronizes Register's Target & Moving pair (`alignUI.ref`, `alignUI.layer`).
      function regObjActivate(id, opts = {}) {
        const next = regObjFind(id);
        if (!next) return null;
        if (regObjUI.syncing) return next;
        regObjUI.syncing = true;
        try {
          const prev = regObjActive();
          if (prev && prev !== next) {
            regObjCaptureLive(prev);
            prev.collapsed = true;
          }
          regObjUI.activeId = next.id;
          next.collapsed = false;
          // Load this registration's pair-scoped landmarks into `lmUI` (unless freshly inheriting).
          if (!opts.isFresh) {
            regObjApplyLandmarksToLive(next);
          } else {
            regObjApplyLandmarksToLive(next);
          }
          // Synchronize Register target/moving selectors unless called from inside `regSetTarget`/`regSetMoving`.
          const { moving, target } = regObjLayers(next);
          if (!opts.skipPairUiSync && moving && target) {
            alignUI.ref = target;
            alignUI.layer = moving;
            if (selectedLayer !== moving && typeof selectLayer === "function") {
              selectLayer(moving);
            } else if (typeof regFilesChanged === "function") {
              regFilesChanged();
            }
            if (alignUI.open && typeof renderAlignPanel === "function") renderAlignPanel();
          }
          if (typeof regActive === "function" && regActive()) {
            for (const v of regViews()) v.overlayDirty = true;
          }
          if (typeof scheduleRender === "function") scheduleRender();
        } finally {
          regObjUI.syncing = false;
        }
        renderRegObjectsPanel();
        return next;
      }

      // Called whenever Register's active Target/Moving pair changes (e.g. user clicks T/M badges
      // or switches volumes). Ensures a Registration object exists and is active for `(m, t)`.
      function regObjSyncActivePair(movingLayer, targetLayer) {
        if (regObjUI.syncing || isDemo) return null;
        if (!movingLayer || !targetLayer || movingLayer === targetLayer) {
          renderRegObjectsPanel();
          return null;
        }
        const cur = regObjActive();
        if (cur && cur.movingId === movingLayer.id && cur.targetId === targetLayer.id) {
          renderRegObjectsPanel();
          return cur;
        }
        const existing = regObjFindPair(movingLayer.id, targetLayer.id);
        if (existing) {
          return regObjActivate(existing.id, { skipPairUiSync: true });
        }
        return regObjCreate(movingLayer, targetLayer, {
          activate: true,
          skipPairUiSync: true,
          inheritMatchingLandmarks: true,
        });
      }

      // Toggle a Registration card's collapsed/expanded state without deactivating it.
      function regObjToggleCollapse(id) {
        const reg = regObjFind(id);
        if (!reg) return;
        reg.collapsed = !reg.collapsed;
        renderRegObjectsPanel();
      }

      // When multiple registrations share the same moving volume (e.g. `#1 -> #2` and `#1 -> #3`),
      // apply `reg`'s stored transform snapshot onto `movingLayer` as an undoable step and mark
      // competing registrations for that moving volume as `Draft` (`applied = false`).
      function regObjApplyTransform(id) {
        const reg = regObjFind(id);
        if (!reg) return false;
        const { moving, target } = regObjLayers(reg);
        if (!moving || !target) return false;
        if (regObjHasCycle(reg.movingId, reg.targetId)) {
          showToast(`Cannot apply ${fileTag(moving)} → ${fileTag(target)}: cycle detected in registration chain.`);
          return false;
        }
        // Snapshot whatever was previously applied on `moving`.
        for (const sib of regObjSharedMovingSiblings(reg)) {
          if (sib.applied) {
            sib.xfm = regObjCloneXfm(moving);
            sib.applied = false;
          }
        }
        reg.applied = true;
        if (reg.xfm) {
          recPush("xfm", `switched to ${fileTag(moving)} → ${fileTag(target)}`, moving);
          moving.xfm.T0 = m4Copy(reg.xfm.T0);
          moving.xfm.p = { ...reg.xfm.p };
          moving.xfm.c = reg.xfm.c.slice();
          moving.xfm.source = reg.xfm.source || "";
          moving.warp = reg.xfm.warp && typeof warpCopy === "function" ? warpCopy(reg.xfm.warp) : null;
          alignChanged(moving, `switched registration ${fileTag(moving)} → ${fileTag(target)}`);
        }
        regObjActivate(reg.id);
        showToast(`Applied registration ${fileTag(moving)} → ${fileTag(target)} onto ${fileTag(moving)}.`);
        return true;
      }

      // Pair-scoped landmark copy helper (Locked Decision N2 A):
      // Copies landmark coordinates from `sourceRegId` into `targetRegId` for every volume shared
      // by both registrations (e.g. copying `#1`'s placed coordinates from `#1 -> #2` into `#3 -> #1`),
      // without modifying `sourceRegId`. Returns the number of landmarks copied.
      function regObjCopyLandmarksFrom(targetRegId, sourceRegId) {
        const dst = regObjFind(targetRegId);
        const src = regObjFind(sourceRegId);
        if (!dst || !src || dst === src) return 0;
        // Flush live edits into the active card before reading.
        const active = regObjActive();
        if (active) regObjCaptureLive(active);
        const sharedIds = [dst.movingId, dst.targetId];
        const srcList = (src.landmarks && src.landmarks.list) || [];
        let copied = 0;
        if (!dst.landmarks) dst.landmarks = { list: [], seq: 0, active: null, kind: "rigid" };
        for (const lm of srcList) {
          const matchedPts = {};
          let hasAny = false;
          for (const lid of sharedIds) {
            if (lm.pts && lm.pts[lid]) {
              matchedPts[lid] = lm.pts[lid].slice();
              hasAny = true;
            }
          }
          if (!hasAny) continue;
          const newId = ++dst.landmarks.seq;
          dst.landmarks.list.push({
            id: newId,
            name: lm.name || `L${newId}`,
            on: lm.on !== false,
            pts: matchedPts,
          });
          copied += 1;
        }
        if (dst === regObjActive()) {
          regObjApplyLandmarksToLive(dst);
          if (typeof lmChanged === "function") lmChanged();
        }
        renderRegObjectsPanel();
        if (copied > 0) {
          const sp = regObjLayers(src);
          const srcLabel = sp.moving && sp.target ? `${fileTag(sp.moving)} → ${fileTag(sp.target)}` : `${src.movingName} → ${src.targetName}`;
          showToast(`Copied ${copied} landmark point${copied === 1 ? "" : "s"} for shared volume(s) from ${srcLabel}.`);
          regObjCheckpoint(dst, `copied ${copied} landmarks from ${src.id}`);
        } else {
          showToast("No landmark coordinates on shared volumes were found in that registration.");
        }
        return copied;
      }

      // Build the serializable `registration.json` manifest for Registration object `reg`.
      function regObjManifestJson(reg) {
        const { moving, target } = regObjLayers(reg);
        const M = moving && target ? m4Mul(m4Inv(target.T || m4Identity()), moving.T || m4Identity()) : m4Identity();
        return JSON.stringify(
          {
            app: "MARVIN",
            appVersion: APP_VERSION,
            schema: "marvin-registration-v1",
            id: reg.id,
            folderName: reg.folderName,
            moving: {
              name: moving ? moving.fileName || moving.name : reg.movingName,
              path: moving ? moving.givenPath || moving.fullPath || "" : "",
              fingerprint: moving ? moving.fingerprint || "" : reg.movingFp,
              dims: moving ? moving.dims.slice() : null,
            },
            target: {
              name: target ? target.fileName || target.name : reg.targetName,
              path: target ? target.givenPath || target.fullPath || "" : "",
              fingerprint: target ? target.fingerprint || "" : reg.targetFp,
              dims: target ? target.dims.slice() : null,
            },
            applied: !!reg.applied,
            transform_type: (reg.landmarks && reg.landmarks.kind) || "rigid",
            matrix_moving_to_target: M,
            xfm_source: moving && moving.xfm ? moving.xfm.source || "" : "",
            xfm_params: moving && moving.xfm ? { ...moving.xfm.p, centre_mm: moving.xfm.c.slice() } : null,
            landmark_count: (reg.landmarks && reg.landmarks.list && reg.landmarks.list.length) || 0,
            step_count: reg.stepCount,
            updated: new Date().toISOString(),
          },
          null,
          2,
        ) + "\n";
      }

      // Build the current MNI `.xfm` text for `reg` (supports both affine and thin-plate spline).
      function regObjXfmText(reg) {
        const { moving, target } = regObjLayers(reg);
        if (!moving) return "";
        try {
          return alignTransformText(moving, target, "xfm");
        } catch (err) {
          const M = target ? m4Mul(m4Inv(target.T || m4Identity()), moving.T || m4Identity()) : moving.T || m4Identity();
          return writeXfmText(M, `${reg.movingName} -> ${reg.targetName}`);
        }
      }

      // Build the current MNI two-volume `.tag` text for `reg` (or `""` if no paired landmarks).
      function regObjTagText(reg) {
        const { moving, target } = regObjLayers(reg);
        if (!moving || !target || !reg.landmarks || !Array.isArray(reg.landmarks.list)) return "";
        const P = [];
        const Q = [];
        const labels = [];
        for (const lm of reg.landmarks.list) {
          if (!lm || !lm.pts) continue;
          const p = lm.pts[moving.id];
          const q = lm.pts[target.id];
          if (p && q) {
            P.push(p);
            Q.push(q);
            labels.push(lm.name || "L");
          }
        }
        if (!P.length || typeof lmTagFromPairs !== "function" || typeof lmWriteTag !== "function") return "";
        const tag = lmTagFromPairs(P, Q, labels);
        tag.comment = `MARVIN ${APP_VERSION}: registration ${reg.movingName} -> ${reg.targetName}\n${tag.comment}`;
        return lmWriteTag(tag);
      }

      // Write one file inside `reg`'s File System Access directory handle (Tier 2).
      async function regObjFsaWriteFile(dirHandle, folderName, relPath, textOrBlob, append = false) {
        let dir = await dirHandle.getDirectoryHandle(folderName, { create: true });
        const parts = relPath.split("/").filter(Boolean);
        const fileName = parts.pop();
        for (const sub of parts) {
          dir = await dir.getDirectoryHandle(sub, { create: true });
        }
        const fh = await dir.getFileHandle(fileName, { create: true });
        if (append) {
          const existing = await fh.getFile();
          const w = await fh.createWritable({ keepExistingData: true });
          await w.seek(existing.size);
          await w.write(textOrBlob);
          await w.close();
        } else {
          const w = await fh.createWritable();
          await w.write(textOrBlob);
          await w.close();
        }
        // Verify written file exists and is non-empty.
        const verified = await fh.getFile();
        return verified.size;
      }

      // Perform a REAL write-permission probe (R1 A) on `reg`'s configured destination.
      // Returns `{ ok: boolean, tier: "launcher" | "fsa" | "none", reason: string }`.
      async function regObjProbeDisk(reg) {
        if (!reg) return { ok: false, tier: "none", reason: "No registration object." };
        // Tier 1: connected marvin_open.py launcher with /api/history_probe
        if (typeof launcherUI === "object" && launcherUI.state === "on" && launcherUI.history) {
          const dir = reg.baseDir || (launcherUI.roots && launcherUI.roots[0]) || "";
          if (!dir) {
            return { ok: false, tier: "none", reason: "No allowed launcher folder found; pass --root <folder> or click Choose folder…." };
          }
          const probe = await launcherHistoryProbe(dir);
          if (probe && probe.ok && probe.writable) {
            reg.baseDir = probe.dir || dir;
            return { ok: true, tier: "launcher", reason: "" };
          }
          return {
            ok: false,
            tier: "launcher",
            reason: (probe && probe.reason) || `Folder is not writable: ${dir}`,
          };
        }
        // Tier 2: Chrome / Edge File System Access directory handle with readwrite probe
        if (reg.dirHandle) {
          try {
            let perm = reg.dirHandle.queryPermission ? await reg.dirHandle.queryPermission({ mode: "readwrite" }) : "granted";
            if (perm !== "granted") {
              return { ok: false, tier: "fsa", reason: `Write permission not granted for folder "${reg.dirHandle.name}".` };
            }
            const sub = await reg.dirHandle.getDirectoryHandle(reg.folderName, { create: true });
            const probeFh = await sub.getFileHandle(".marvin_write_probe.tmp", { create: true });
            const w = await probeFh.createWritable();
            await w.write("ok\n");
            await w.close();
            await sub.removeEntry(".marvin_write_probe.tmp").catch(() => {});
            return { ok: true, tier: "fsa", reason: "" };
          } catch (err) {
            return { ok: false, tier: "fsa", reason: (err && err.message) || "Cannot write into the selected browser folder." };
          }
        }
        // Tier 2 without folder selected yet vs Tier 3 unsupported browser
        if (typeof window.showDirectoryPicker === "function" && window.isSecureContext !== false) {
          return { ok: false, tier: "none", reason: "No writable history folder selected yet — click Choose folder… to enable automatic saving." };
        }
        return {
          ok: false,
          tier: "none",
          reason: "This browser/mode cannot write history automatically to disk (launch via marvin_open.py or use Chrome/Edge).",
        };
      }

      // Queue and execute a verified on-disk checkpoint for Registration object `reg`.
      // Writes: `registration.json`, append-only checksummed `steps.jsonl`, `latest.xfm`,
      // `landmarks.tag` (when landmarks exist), and `checkpoints/step_NNNN.json`.
      // On ANY failure, fires `historyWarnPush` so the yellow bar visibly reminds the user
      // every single time a checkpoint fails (Locked Decision 2A).
      function regObjCheckpoint(reg, reasonText = "step", stepMeta = null) {
        if (!reg || isDemo) return Promise.resolve(false);
        const prevChain = regObjUI.writeChains.get(reg.id) || Promise.resolve();
        const task = prevChain.then(async () => {
          // Capture live state if this registration is the active one.
          if (reg === regObjActive()) regObjCaptureLive(reg);
          const { moving, target } = regObjLayers(reg);
          const stepNum = reg.stepCount + 1;
          const stepPad = String(stepNum).padStart(4, "0");
          const stepPayload = {
            seq: stepNum,
            time: new Date().toISOString(),
            reason: String(reasonText || "step"),
            area: (stepMeta && stepMeta.area) || "xfm",
            what: (stepMeta && stepMeta.what) || reasonText,
            moving: reg.movingName,
            target: reg.targetName,
            matrix: moving && target ? m4Mul(m4Inv(target.T || m4Identity()), moving.T || m4Identity()) : m4Identity(),
            landmarks: regObjCloneLandmarks((reg.landmarks && reg.landmarks.list) || []),
          };
          const payloadStr = JSON.stringify(stepPayload);
          const lineObj = { ...stepPayload, fnv32: regObjChecksum(payloadStr) };
          const jsonlLine = JSON.stringify(lineObj) + "\n";
          const manifestText = regObjManifestJson(reg);
          const xfmText = regObjXfmText(reg);
          const tagText = regObjTagText(reg);

          const failNow = (errMsg) => {
            reg.diskState = errMsg && /browser\/mode cannot/i.test(errMsg) ? "unsupported" : "readonly";
            reg.diskError = String(errMsg || "Could not write checkpoint to disk.");
            reg.unsavedSteps += 1;
            const livePairTitle = () => {
              const pair = regObjLayers(reg);
              return pair.moving && pair.target
                ? `Register (${fileTag(pair.moving)} → ${fileTag(pair.target)})`
                : `Register (${reg.movingName} → ${reg.targetName})`;
            };
            historyWarnPush({
              key: `reg:${reg.id}`,
              scope: "register",
              title: livePairTitle(),
              titleFn: livePairTitle,
              reason: reg.diskError,
              onChooseFolder: () => regObjChooseFolder(reg.id),
              onManualSave: () => regObjManualSave(reg.id),
            });
            renderRegObjectsPanel();
            return false;
          };

          // Always verify write access before the first write or after a previous error (R1 A).
          let tier = reg.diskState === "ok" ? (reg.dirHandle ? "fsa" : "launcher") : "probe";
          if (tier === "probe") {
            const p = await regObjProbeDisk(reg);
            if (!p.ok) return failNow(p.reason);
            tier = p.tier;
          }

          try {
            if (tier === "launcher") {
              const r1 = await launcherHistoryWrite(reg.baseDir, reg.folderName, "registration.json", manifestText, "replace");
              if (!r1.ok) return failNow(r1.text || "Failed writing registration.json");
              const r2 = await launcherHistoryWrite(reg.baseDir, reg.folderName, "steps.jsonl", jsonlLine, "append");
              if (!r2.ok) return failNow(r2.text || "Failed appending steps.jsonl");
              if (xfmText) {
                const r3 = await launcherHistoryWrite(reg.baseDir, reg.folderName, "latest.xfm", xfmText, "replace");
                if (!r3.ok) return failNow(r3.text || "Failed writing latest.xfm");
              }
              if (tagText) {
                const r4 = await launcherHistoryWrite(reg.baseDir, reg.folderName, "landmarks.tag", tagText, "replace");
                if (!r4.ok) return failNow(r4.text || "Failed writing landmarks.tag");
              }
              const r5 = await launcherHistoryWrite(
                reg.baseDir,
                reg.folderName,
                `checkpoints/step_${stepPad}.json`,
                JSON.stringify(lineObj, null, 2) + "\n",
                "replace",
              );
              if (!r5.ok) return failNow(r5.text || `Failed writing checkpoints/step_${stepPad}.json`);
            } else if (tier === "fsa" && reg.dirHandle) {
              await regObjFsaWriteFile(reg.dirHandle, reg.folderName, "registration.json", manifestText, false);
              await regObjFsaWriteFile(reg.dirHandle, reg.folderName, "steps.jsonl", jsonlLine, true);
              if (xfmText) await regObjFsaWriteFile(reg.dirHandle, reg.folderName, "latest.xfm", xfmText, false);
              if (tagText) await regObjFsaWriteFile(reg.dirHandle, reg.folderName, "landmarks.tag", tagText, false);
              await regObjFsaWriteFile(
                reg.dirHandle,
                reg.folderName,
                `checkpoints/step_${stepPad}.json`,
                JSON.stringify(lineObj, null, 2) + "\n",
                false,
              );
            } else {
              return failNow("No writable history backend connected.");
            }
          } catch (err) {
            return failNow((err && err.message) || String(err));
          }

          // Verified on-disk checkpoint succeeded!
          reg.stepCount = stepNum;
          reg.unsavedSteps = 0;
          reg.diskState = "ok";
          reg.diskError = "";
          reg.lastSavedAt = Date.now();
          reg.stepsLog.push({ seq: stepNum, time: lineObj.time, reason: reasonText });
          const fullDir = regObjFolderPath(reg);
          if (fullDir) recordSavedPath(fullDir, `Register history (${reg.movingName} → ${reg.targetName})`);
          historyWarnClear(`reg:${reg.id}`);
          renderRegObjectsPanel();
          return true;
        });
        regObjUI.writeChains.set(reg.id, task.catch(() => false));
        return task;
      }

      // Hook called from `27_record.js` (`recPush`, `recUndo`, `recRedo`) so every Register
      // transform / landmark step automatically checkpoints to disk (or pops the yellow bar).
      function regObjRecordStep(stepObj, how = "done") {
        if (isDemo || !stepObj) return;
        if (stepObj.area !== "xfm" && stepObj.area !== "lm") return;
        const t = typeof regTarget === "function" ? regTarget() : alignUI.ref;
        const m = stepObj.L && stepObj.L !== t ? stepObj.L : typeof regMoving === "function" ? regMoving() : alignUI.layer;
        if (!t || !m || t === m) return;
        let reg = regObjFindPair(m.id, t.id) || regObjActive();
        if (!reg) {
          reg = regObjCreate(m, t, { activate: true, skipPairUiSync: true, inheritMatchingLandmarks: true });
        }
        if (!reg) return;
        regObjCheckpoint(reg, `${how}: ${stepObj.what || stepObj.area}`, stepObj);
      }

      // Let the user choose a writable folder for Registration object `id` (Tier 1 launcher
      // folder prompt with real probe, or Tier 2 Chrome/Edge `showDirectoryPicker`).
      async function regObjChooseFolder(id) {
        const reg = regObjFind(id) || regObjActive();
        if (!reg) return false;
        // Tier 1: launcher connected — ask for a writable folder path inside `--root`
        if (typeof launcherUI === "object" && launcherUI.state === "on" && launcherUI.history) {
          const defDir = reg.baseDir || (launcherUI.roots && launcherUI.roots[0]) || "";
          const rootsNote = launcherUI.roots && launcherUI.roots.length ? `\nAllowed roots: ${launcherUI.roots.join(", ")}` : "";
          const chosen = window.prompt(
            `Enter a writable workstation folder for "${reg.folderName}":${rootsNote}`,
            defDir,
          );
          if (chosen === null || !chosen.trim()) return false;
          const probe = await launcherHistoryProbe(chosen.trim());
          if (!probe || !probe.ok || !probe.writable) {
            const why = (probe && probe.reason) || `Folder is not writable: ${chosen.trim()}`;
            showToast(`Cannot use folder: ${why}`);
            historyWarnPush({
              key: `reg:${reg.id}`,
              scope: "register",
              title: `Register (${reg.movingName} → ${reg.targetName})`,
              reason: why,
              onChooseFolder: () => regObjChooseFolder(reg.id),
              onManualSave: () => regObjManualSave(reg.id),
            });
            return false;
          }
          reg.baseDir = probe.dir || chosen.trim();
          reg.diskState = "ok";
          reg.diskError = "";
          const ok = await regObjCheckpoint(reg, "folder selected");
          if (ok) showToast(`Registration history saving to ${regObjFolderPath(reg)}`);
          return ok;
        }
        // Tier 2: Chrome / Edge directory picker
        if (typeof window.showDirectoryPicker === "function" && window.isSecureContext !== false) {
          try {
            const handle = await window.showDirectoryPicker({ id: "marvin-reg-history", mode: "readwrite" });
            reg.dirHandle = handle;
            reg.baseDir = "";
            const probe = await regObjProbeDisk(reg);
            if (!probe.ok) {
              showToast(`Cannot write to "${handle.name}": ${probe.reason}`);
              return false;
            }
            reg.diskState = "ok";
            reg.diskError = "";
            const ok = await regObjCheckpoint(reg, "folder selected");
            if (ok) showToast(`Registration history saving to ${regObjFolderPath(reg)}`);
            return ok;
          } catch (err) {
            if (err && err.name !== "AbortError") showToast(`Folder picker error: ${err.message}`);
            return false;
          }
        }
        // Tier 3: unsupported browser — explain clearly and offer manual save
        showToast("This browser cannot write folders automatically. Launch MARVIN with marvin_open.py, use Chrome/Edge, or click Save manually….");
        return false;
      }

      // Manual save fallback for Registration object `id` (exports `.xfm`, plus `.tag` and
      // `registration.json` sidecars through verified `safeSaveFile()`).
      async function regObjManualSave(id) {
        const reg = regObjFind(id) || regObjActive();
        if (!reg) return;
        const { moving, target } = regObjLayers(reg);
        if (!moving) return showToast("Moving volume is no longer open.");
        if (reg === regObjActive()) regObjCaptureLive(reg);
        const pairBase = regPairBaseName(moving, target);
        const xfmKind = (reg.landmarks && reg.landmarks.kind) || "manual";
        const xfmName = `${pairBase}_${xfmKind}.xfm`;
        const xfmBlob = new Blob([regObjXfmText(reg)], { type: "text/plain" });
        const extraFiles = [
          { name: `${pairBase}_registration.json`, blob: new Blob([regObjManifestJson(reg)], { type: "application/json" }) },
        ];
        const tagText = regObjTagText(reg);
        if (tagText) {
          extraFiles.push({ name: `${pairBase}.tag`, blob: new Blob([tagText], { type: "text/plain" }) });
        }
        const defaultDir = typeof safeSaveParentDir === "function" ? safeSaveParentDir(moving.givenPath || "") : "";
        const res = await safeSaveFile(xfmBlob, xfmName, {
          title: `Manual save — ${reg.movingName} → ${reg.targetName}`,
          defaultDir,
          extraFiles,
        });
        if (res && res.ok && !res.cancelled) {
          if (res.path) recordSavedPath(res.path, `Manual registration save (${pairBase})`);
        }
      }

      // =========================================================================
      // SECTION 5. Auto-Discovery & Restoration on Re-Open
      // =========================================================================

      // Match a discovered `*_marvin_reg` session's moving & target descriptors against the
      // currently open `layers` (by content fingerprint first, then by basename).
      function regObjMatchDiscoveredSession(sess) {
        const mf = sess && (sess.registration || sess.manifest);
        if (!mf || !Array.isArray(layers) || layers.length < 2) return null;
        const findMatch = (info) => {
          if (!info) return null;
          if (info.fingerprint) {
            const byFp = layers.find((L) => L && L.fingerprint && L.fingerprint === info.fingerprint);
            if (byFp) return byFp;
          }
          if (info.name) {
            const wanted = String(info.name).toLowerCase();
            const byName = layers.find((L) => L && ((L.fileName || "").toLowerCase() === wanted || (L.name || "").toLowerCase() === wanted));
            if (byName) return byName;
          }
          return null;
        };
        const moving = findMatch(mf.moving);
        const target = findMatch(mf.target);
        if (!moving || !target || moving === target) return null;
        return { moving, target };
      }

      // Query `GET /api/history_discover` after files open via the launcher and list any
      // matching saved `*_marvin_reg` sessions so the user can restore in one click.
      async function regObjDiscoverSavedSessions() {
        if (isDemo || typeof launcherUI !== "object" || launcherUI.state !== "on" || !launcherUI.history) return [];
        const res = await launcherHistoryDiscover();
        if (!res || !res.ok || !Array.isArray(res.sessions)) return [];
        const matched = [];
        for (const sess of res.sessions) {
          const pair = regObjMatchDiscoveredSession(sess);
          if (!pair) continue;
          // Skip if already loaded & active from the same folder.
          const already = regObjUI.list.find((r) => regObjFolderPath(r) === sess.session_dir);
          if (already) continue;
          matched.push({ sess, moving: pair.moving, target: pair.target });
        }
        regObjUI.discovered = matched;
        renderRegObjectsPanel();
        return matched;
      }

      // Restore a discovered `*_marvin_reg` session (`idx` in `regObjUI.discovered`) into a live
      // Registration card: reloads `latest.xfm`, `landmarks.tag`, links its existing disk folder,
      // and applies its saved transform onto the moving volume.
      async function regObjRestoreDiscovered(idx) {
        const entry = regObjUI.discovered[idx];
        if (!entry) return false;
        const { sess, moving, target } = entry;
        const sessionDir = sess.session_dir;
        const parentDir = typeof safeSaveParentDir === "function" ? safeSaveParentDir(sessionDir) : "";
        const reg = regObjCreate(moving, target, {
          activate: true,
          baseDir: parentDir,
          diskState: "ok",
        });
        if (!reg) return false;
        const mf = sess.registration || sess.manifest || {};
        reg.folderName = sess.folder || sess.folder_name || reg.folderName;
        reg.stepCount = Number(mf.step_count || sess.step_count || 0);
        // Restore saved transform (`latest.xfm`) when present.
        const xfmGot = await launcherHistoryRead(sessionDir, "latest.xfm");
        if (xfmGot && xfmGot.ok && xfmGot.blob) {
          try {
            const xfmText = await xfmGot.blob.text();
            if (typeof warpIsTpsXfmText === "function" && warpIsTpsXfmText(xfmText)) {
              warpLoadXfmText(xfmText, "latest.xfm", moving, target);
            } else {
              const M = parseXfmText(xfmText).M;
              if (m4Valid(M)) {
                alignUI.layer = moving;
                alignUI.ref = target;
                alignSetMatrix(moving, M, `restored from ${reg.folderName}/latest.xfm`, `restored ${reg.folderName}`);
              }
            }
          } catch (err) {
            console.warn("Could not restore latest.xfm:", err);
          }
        }
        // Restore saved landmarks (`landmarks.tag`) when present.
        const tagGot = await launcherHistoryRead(sessionDir, "landmarks.tag");
        if (tagGot && tagGot.ok && tagGot.blob) {
          try {
            const tagText = await tagGot.blob.text();
            lmLoadTagText(tagText, "landmarks.tag");
            regObjCaptureLive(reg);
          } catch (err) {
            console.warn("Could not restore landmarks.tag:", err);
          }
        }
        regObjUI.discovered.splice(idx, 1);
        reg.diskState = "ok";
        reg.lastSavedAt = Date.now();
        historyWarnClear(`reg:${reg.id}`);
        renderRegObjectsPanel();
        showToast(`Restored registration ${fileTag(moving)} → ${fileTag(target)} from ${sessionDir}`);
        recordSavedPath(sessionDir, `Restored registration (${reg.movingName} → ${reg.targetName})`);
        return true;
      }

      // =========================================================================
      // SECTION 6. Collapsible Registration Cards UI (`#regObjectsBody`)
      // =========================================================================

      // Render the explicit collapsible Registration cards panel (`#regObjectsBody`) inside
      // `#sec_xfm` (Register right Inspector). Each Moving -> Target pair renders as its own
      // collapsible object card showing Moving, Target, status badges, landmarks/RMS summary,
      // chain/cycle/conflict helpers, copyable disk path, and `+ New registration…` creator.
      function renderRegObjectsPanel() {
        const host = document.getElementById("regObjectsBody");
        if (!host) return;
        const vols = Array.isArray(layers) ? layers.filter((L) => L && L.kind === "volume" && L.data) : [];
        if (vols.length < 2 || isDemo) {
          host.innerHTML = `<div class="text-fs10 text-slate-400">Open two or more volumes to create explicit Registration pairs (Moving → Target) with automatic disk history.</div>`;
          return;
        }
        // Prune registrations whose layers were closed.
        regObjUI.list = regObjUI.list.filter((r) => findLayer(r.movingId) && findLayer(r.targetId));
        if (regObjUI.activeId && !regObjFind(regObjUI.activeId)) {
          regObjUI.activeId = regObjUI.list.length ? regObjUI.list[0].id : null;
        }
        // Ensure the currently displayed Register pair has an explicit Registration card.
        const curT = typeof regTarget === "function" ? regTarget() : alignUI.ref;
        const curM = typeof regMoving === "function" ? regMoving() : alignUI.layer;
        if (!regObjUI.list.length && curM && curT && curM !== curT && !regObjUI.syncing) {
          regObjCreate(curM, curT, { activate: true, skipPairUiSync: true, inheritMatchingLandmarks: true });
          return;
        }

        // Discovered saved sessions offer banner (when reopening previously registered files).
        let html = "";
        if (regObjUI.discovered.length) {
          html += `<div class="dp-regobj-disc">`;
          for (let i = 0; i < regObjUI.discovered.length; i++) {
            const d = regObjUI.discovered[i];
            const dSteps = (d.sess && ((d.sess.registration && d.sess.registration.step_count) || d.sess.step_count)) || 0;
            html += `<div class="dp-regobj-disc-row">
              <span><b>Saved registration found:</b> ${escapeHtml(fileTag(d.moving))} → ${escapeHtml(fileTag(d.target))} (${dSteps} steps)</span>
              <span class="flex gap-1">
                <button type="button" class="dp-btn dp-btn-primary" data-regobj="restore-disc" data-idx="${i}">Continue</button>
                <button type="button" class="dp-btn" data-regobj="drop-disc" data-idx="${i}">Dismiss</button>
              </span>
            </div>`;
          }
          html += `</div>`;
        }

        // Top header bar with count and `+ New registration…` toggle button.
        html += `<div class="dp-regobj-headbar">
          <span class="dp-regobj-headtitle">Registrations (${regObjUI.list.length})</span>
          <button type="button" class="dp-btn" data-regobj="toggle-new" title="Create a new collapsible Moving → Target registration pair">+ New pair…</button>
        </div>`;

        // Inline `+ New registration…` creator when open.
        if (regObjUI.newPairOpen) {
          const optHtml = (selId) =>
            vols.map((L) => `<option value="${L.id}"${L.id === selId ? " selected" : ""}>${escapeHtml(fileTag(L))}</option>`).join("");
          const defM = vols[vols.length - 1].id;
          const defT = vols[0].id;
          html += `<div class="dp-regobj-newbox">
            <label>Moving <select class="dpc-field" data-regobj-new="moving">${optHtml(defM)}</select></label>
            <label>Target <select class="dpc-field" data-regobj-new="target">${optHtml(defT)}</select></label>
            <div class="flex gap-1 justify-end">
              <button type="button" class="dp-btn" data-regobj="cancel-new">Cancel</button>
              <button type="button" class="dp-btn dp-btn-primary" data-regobj="create-new">Add registration</button>
            </div>
          </div>`;
        }

        // Render one collapsible card per Registration object.
        for (const reg of regObjUI.list) {
          const { moving, target } = regObjLayers(reg);
          if (!moving || !target) continue;
          const isActive = reg.id === regObjUI.activeId;
          const lmCount = isActive && typeof lmUI === "object" ? lmUI.list.length : (reg.landmarks && reg.landmarks.list && reg.landmarks.list.length) || 0;
          const diskBadge =
            reg.diskState === "ok"
              ? `<span class="dp-regobj-pill dp-regobj-ok" title="Verified on-disk history (${reg.stepCount} steps)">Saved</span>`
              : reg.diskState === "uninitialized"
                ? `<span class="dp-regobj-pill dp-regobj-idle" title="History writes automatically on the first transform or landmark step">Ready</span>`
                : `<span class="dp-regobj-pill dp-regobj-warn" title="${escapeHtml(reg.diskError || "Not saved to disk")}">Not on disk</span>`;
          const applyBadge = reg.applied
            ? `<span class="dp-regobj-pill dp-regobj-applied">Applied</span>`
            : `<span class="dp-regobj-pill dp-regobj-draft">Draft</span>`;
          const chainNote = regObjChainNote(reg);
          const hasCycle = regObjHasCycle(reg.movingId, reg.targetId);
          const siblings = regObjSharedMovingSiblings(reg);
          const folderPath = regObjFolderPath(reg);
          const otherWithLm = regObjUI.list.filter((o) => o !== reg && ((o === regObjActive() ? (lmUI && lmUI.list.length) : (o.landmarks && o.landmarks.list && o.landmarks.list.length)) || 0) > 0);
          const xfmDesc = moving && target ? m4Describe(m4Mul(m4Inv(target.T || m4Identity()), moving.T || m4Identity())).text : "identity";

          html += `<div class="dp-regobj-card${isActive ? " dp-regobj-active" : ""}${reg.collapsed ? " dp-regobj-collapsed" : ""}" data-regobj-card="${escapeHtml(reg.id)}">
            <div class="dp-regobj-cardhead">
              <button type="button" class="dp-regobj-chev" data-regobj="collapse" data-id="${escapeHtml(reg.id)}" aria-expanded="${!reg.collapsed}" title="Expand or collapse this registration card">${reg.collapsed ? "▸" : "▾"}</button>
              <button type="button" class="dp-regobj-title" data-regobj="activate" data-id="${escapeHtml(reg.id)}" title="Activate ${escapeHtml(fileTag(moving))} → ${escapeHtml(fileTag(target))}">
                <span class="truncate">${escapeHtml(fileTag(moving))} → ${escapeHtml(fileTag(target))}</span>
              </button>
              ${applyBadge}
              ${diskBadge}
            </div>`;

          if (!reg.collapsed) {
            html += `<div class="dp-regobj-body">
              <div class="dp-regobj-meta">
                <div><b>Moving:</b> ${escapeHtml(fileTag(moving))}</div>
                <div><b>Target:</b> ${escapeHtml(fileTag(target))}</div>
                <div><b>Transform:</b> ${escapeHtml(xfmDesc)} · <b>Landmarks:</b> ${lmCount} · <b>Steps:</b> ${reg.stepCount}</div>
                <div class="dp-regobj-pathrow">
                  <span><b>History:</b> <span class="dp-copyable-path font-mono-tech">${escapeHtml(folderPath || `${reg.folderName}/ (not linked yet)`)}</span></span>
                  ${folderPath ? `<button type="button" class="dp-btn dp-btn-xs" data-regobj="copypath" data-path="${escapeHtml(folderPath)}" title="Copy full history folder path">Copy</button>` : ""}
                </div>
              </div>
              ${chainNote ? `<div class="dp-regobj-note dp-regobj-note-info">${escapeHtml(chainNote)}</div>` : ""}
              ${hasCycle ? `<div class="dp-regobj-note dp-regobj-note-warn">Cycle detected in registration chain — avoid applying circular transforms at the same time.</div>` : ""}
              ${siblings.length && !reg.applied ? `<div class="dp-regobj-note dp-regobj-note-warn">Another registration currently drives ${escapeHtml(fileTag(moving))}. Click <b>Apply this pair</b> to switch.</div>` : ""}
              ${reg.diskError ? `<div class="dp-regobj-note dp-regobj-note-warn">${escapeHtml(reg.diskError)}</div>` : ""}
              <div class="flex flex-wrap gap-1 pt-1">
                ${!isActive ? `<button type="button" class="dp-btn dp-btn-primary" data-regobj="activate" data-id="${escapeHtml(reg.id)}">Work on pair</button>` : ""}
                ${!reg.applied ? `<button type="button" class="dp-btn dp-btn-primary" data-regobj="apply" data-id="${escapeHtml(reg.id)}">Apply this pair</button>` : ""}
                <button type="button" class="dp-btn" data-regobj="folder" data-id="${escapeHtml(reg.id)}">Folder…</button>
                <button type="button" class="dp-btn" data-regobj="manual" data-id="${escapeHtml(reg.id)}">Save .xfm/.tag…</button>
                ${
                  otherWithLm.length
                    ? `<select class="dp-input py-0 text-fs10" data-regobj-copyfrom="${escapeHtml(reg.id)}" title="Copy landmark points for shared volumes from another registration">
                        <option value="">Copy points from…</option>
                        ${otherWithLm
                          .map((o) => {
                            const op = regObjLayers(o);
                            const olbl = op.moving && op.target ? `${fileTag(op.moving)} → ${fileTag(op.target)}` : `${o.movingName} → ${o.targetName}`;
                            return `<option value="${escapeHtml(o.id)}">${escapeHtml(olbl)}</option>`;
                          })
                          .join("")}
                      </select>`
                    : ""
                }
              </div>
            </div>`;
          }
          html += `</div>`;
        }
        host.innerHTML = html;
      }

      // Attach delegated event listeners on `#regObjectsBody` once on boot.
      function bindRegObjectsPanel() {
        const host = document.getElementById("regObjectsBody");
        if (!host || host.dataset.bound) return;
        host.dataset.bound = "1";
        host.addEventListener("click", (e) => {
          const btn = e.target.closest("[data-regobj]");
          if (!btn) return;
          const act = btn.dataset.regobj;
          const id = btn.dataset.id || "";
          if (act === "toggle-new") {
            regObjUI.newPairOpen = !regObjUI.newPairOpen;
            renderRegObjectsPanel();
          } else if (act === "cancel-new") {
            regObjUI.newPairOpen = false;
            renderRegObjectsPanel();
          } else if (act === "create-new") {
            const mSel = host.querySelector('[data-regobj-new="moving"]');
            const tSel = host.querySelector('[data-regobj-new="target"]');
            const mL = mSel ? findLayer(Number(mSel.value)) : null;
            const tL = tSel ? findLayer(Number(tSel.value)) : null;
            if (!mL || !tL || mL === tL) {
              return showToast("Choose two different volumes for Moving and Target.");
            }
            regObjUI.newPairOpen = false;
            regObjCreate(mL, tL, { activate: true, inheritMatchingLandmarks: false });
          } else if (act === "collapse") {
            regObjToggleCollapse(id);
          } else if (act === "activate") {
            regObjActivate(id);
          } else if (act === "apply") {
            regObjApplyTransform(id);
          } else if (act === "folder") {
            regObjChooseFolder(id);
          } else if (act === "manual") {
            regObjManualSave(id);
          } else if (act === "copypath") {
            copyPathToClipboard(btn.dataset.path || "", btn);
          } else if (act === "restore-disc") {
            regObjRestoreDiscovered(Number(btn.dataset.idx));
          } else if (act === "drop-disc") {
            regObjUI.discovered.splice(Number(btn.dataset.idx), 1);
            renderRegObjectsPanel();
          }
        });
        host.addEventListener("change", (e) => {
          const sel = e.target.closest("[data-regobj-copyfrom]");
          if (!sel || !sel.value) return;
          const dstId = sel.dataset.regobjCopyfrom;
          const srcId = sel.value;
          sel.value = "";
          regObjCopyLandmarksFrom(dstId, srcId);
        });
      }

      // Initialize MARVIN 1.4 warning bar, registration cards panel, and beforeunload guard.
      function bindRegHistoryV14() {
        bindHistoryWarnBar();
        bindRegObjectsPanel();
        window.addEventListener("beforeunload", (e) => {
          const unsavedReg = regObjUI.list.some((r) => r.unsavedSteps > 0);
          if (unsavedReg || historyWarnHasUnresolved()) {
            e.preventDefault();
            e.returnValue = "";
          }
        });
      }
