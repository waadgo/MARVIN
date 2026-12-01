      /*************************************************************************
       * 30b. FILES SENT BY THE LAUNCHER (marvin_open.py, plan WP3)
       *************************************************************************/
      // v5.0d (stage D, WP3): the page side of the companion launcher src/launcher/marvin_open.py
      // (and its Bash wrapper marvin_open.sh). The launcher is a small Python program that runs a web
      // server on this computer only (127.0.0.1), opens this page from it at
      //   http://127.0.0.1:<port>/?launcher=<key>
      // and gives the page the files named on its command line or in its --list files, plus, with --root
      // DIR, any file below DIR whose path is pasted in Open files ▸ Paste a list of paths. The page stays
      // one offline HTML file: without launcher=<key> in its address nothing here runs, and the page
      // works exactly as before.
      //
      // Privacy: the launcher sends files only to the browser of the person who started it (loopback, or
      // that person's own ssh tunnel); every request carries the random key it printed, and it reads only
      // the listed files and files below its --root folders. This page sends nothing anywhere else.
      //
      // The routes (all GET, all with key=<key>; see the module docstring of marvin_open.py):
      //   /api/ping            {"app": "marvin_open", "version": 1, "files": n, "roots": [...]}
      //   /api/list            {"files": [{"i", "name", "path", "size"}, ...]}  in the launcher's order
      //   /api/file?i=<n>      the bytes of listed file n
      //   /api/stat?p=<path>   {"ok": true, "name", "path", "size"} or {"ok": false, "reason":
      //                        "outside" | "missing" | "not a file"}
      //   /api/path?p=<path>   the bytes of that file (403 outside the roots, 404 missing)
      // "path" is the launcher's absolute real path of the file (os.path.realpath; under WSL the Windows
      // form K:\… when the path was given that way). The page keeps it as L.givenPath (16_open.js,
      // WP2 point 7), so every file opened through the launcher shows its full path in the Files list and
      // the Header dialog. Files opened this way have no folder handle: saving works as for dropped files.
      //
      // At start (launcherStart, called by bootDisplayPad in 10_boot.js once History has opened its
      // store): ping (the answer must be app "marvin_open", version 1), list, fetch each file, then
      // ONE openFiles call with all of them (the launcher's order becomes the Files list order). In the
      // pasted-paths dialog (openPathList, 28_pathlist.js) each path is asked from the launcher first
      // (launcherFindPath: /api/stat, then /api/path); only the paths it cannot give go on to the
      // remembered folders and, if none holds them, to the folder question.
      //
      // launcherUI: key = from the address (empty: no launcher); state = "off" (no key), "checking",
      // "on" (ping answered), "gone" (no answer: the program was stopped), "refused" (wrong key),
      // "wrong" (another program or version answered); roots = the --root folders as the launcher shows
      // them; files = the /api/list entries; error = the sentence for the person (empty when "on");
      // opened = how many listed files were opened at start; requests = the last request addresses
      // (route and query, for the Details and suite v50d part 4); ready = the promise of launcherStart.
      // MARVIN 1.0 (only the new names): the launcher is now marvin_open.py, and only it
      // is accepted; the 5.0d launcher displaypad_open.py is "another program" (replace it by hand).
      const LAUNCHER_APP_NAME = "marvin_open";
      const LAUNCHER_API_VERSION = 1;
      const LAUNCHER_REQUESTS_KEPT = 200;
      // MARVIN 1.1 added: png = the file name of --png (null without it), view = true with --view,
      // tables = number of --lut tables (from /api/ping); roles = per listed file { name, role, reason } (the
      // role used and why, for the Details and tests_v11.js); picture = the --png outcome ("" not asked,
      // "sent", "skipped: <why>", "failed: <why>"); keepAlive = the timer of the keep-alive pings.
      const launcherUI = { key: "", state: "off", roots: [], files: [], error: "", opened: 0, requests: [], ready: null, png: null, view: false, tables: 0, save: false, processing: false, hadProcessing: false, roles: [], picture: "", keepAlive: null };
      // MARVIN 1.1: with --png the launcher stops by itself (exit 3) after 120 s without any request.
      // While the page still means to send the picture it asks
      // /api/ping every LAUNCHER_KEEPALIVE_MS, so a long load does not end the launcher.
      const LAUNCHER_KEEPALIVE_MS = 25000;

      // The key from the page's address: the value of launcher=<key> in the query ("" when absent).
      // URLSearchParams decodes %XX escapes; the launcher's keys are URL-safe text (A-Z a-z 0-9 _ -).
      function launcherKeyFromAddress(search = location.search) {
        const query = new URLSearchParams(search || "");
        return query.get("launcher") || "";
      }

      // The address of one route with its parameters and the key, relative to the page's own server
      // (the launcher serves the page and the API at the same origin). Each value is written with
      // encodeURIComponent, so a path with spaces, #, &, + or % reaches the launcher whole
      // (example: launcherAddress("/api/stat", { p: "/data/a b.nii" }) -> "/api/stat?p=%2Fdata%2Fa%20b.nii&key=…").
      function launcherAddress(route, params = {}) {
        const pieces = [];
        for (const [name, value] of Object.entries(params)) pieces.push(`${name}=${encodeURIComponent(String(value))}`);
        pieces.push(`key=${encodeURIComponent(launcherUI.key)}`);
        return `${route}?${pieces.join("&")}`;
      }

      // The sentence for each way the launcher can fail (shown in the paste block and as a message)
      const LAUNCHER_GONE_TEXT = "The launcher (marvin_open.py) does not answer: it was stopped or its terminal was closed. Start it again, or open the files with Open files.";
      const LAUNCHER_REFUSED_TEXT = "The launcher (marvin_open.py) refused this page's key: open the address it printed (with its key), or start it again.";

      // Marks the launcher as failed with `state` and `text`; shows the text once per change of state
      function launcherFailed(state, text) {
        const changed = launcherUI.state !== state || launcherUI.error !== text;
        launcherUI.state = state;
        launcherUI.error = text;
        if (state !== "on") {
          // MARVIN 1.6: keep `hadProcessing` intact so the Processing Tools tab never vanishes on a
          // transient error; instead it stays open with an inline Reconnect button.
          launcherUI.processing = false;
          if (typeof procSyncLauncherState === "function") procSyncLauncherState();
        }
        if (changed) showToast(text);
      }

      // One request to the launcher. as = "json" (the parsed answer) or "file" (a Blob).
      // Returns { ok: true, status, data } or { ok: false, status, code, text }: code "gone" (no answer:
      // fetch itself failed), "refused" (403 for a wrong key), "http" (another status; text = the
      // launcher's own message). window.fetch is read at each call (the tests replace it to stop the
      // launcher). Every address is kept in launcherUI.requests.
      async function launcherRequest(route, params = {}, as = "json", opts = {}) {
        const address = launcherAddress(route, params);
        launcherUI.requests.push(address);
        if (launcherUI.requests.length > LAUNCHER_REQUESTS_KEPT) launcherUI.requests.shift();
        let answer;
        // MARVIN 1.6: when the launcher is already connected, retry transient fetch errors (150 ms, 350 ms)
        // before declaring the launcher "gone" (protects against HTTP/1.0 socket resets and brief load stalls).
        // `opts.silentGone` lets callers (e.g. `/api/stat` -> `/api/path_info` ad-blocker fallback) try an
        // alternate route before marking the entire launcher disconnected.
        const retryDelaysMs = !opts.noRetry && launcherUI.state === "on" && route !== "/api/ping" ? [150, 350] : [];
        for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
          try {
            answer = await window.fetch(address, { cache: "no-store" });
            break;
          } catch (err) {
            if (attempt < retryDelaysMs.length) {
              await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
              continue;
            }
            if (!opts.silentGone) launcherFailed("gone", LAUNCHER_GONE_TEXT);
            return { ok: false, status: 0, code: "gone", text: LAUNCHER_GONE_TEXT };
          }
        }
        if (!answer.ok) {
          let message = "";
          try {
            message = (await answer.text()).trim();
          } catch (err) {
            message = "";
          }
          // 403 on a route that needs no path is the key; for /api/path it is "outside the roots"
          const keyRefused = answer.status === 403 && /wrong or missing key/i.test(message);
          if (keyRefused) launcherFailed("refused", LAUNCHER_REFUSED_TEXT);
          return { ok: false, status: answer.status, code: keyRefused ? "refused" : "http", text: message || `status ${answer.status}` };
        }
        try {
          const data = as === "file" ? await answer.blob() : await answer.json();
          return { ok: true, status: answer.status, data };
        } catch (err) {
          // the connection broke in the middle, or the answer is not JSON (another program)
          return { ok: false, status: answer.status, code: "http", text: `unreadable answer (${(err && err.message) || err})` };
        }
      }

      // Asks /api/ping and checks that the launcher of this page answers. Sets launcherUI.state to
      // "on" (roots kept), or "gone" / "refused" / "wrong" with launcherUI.error. Returns true when "on".
      async function launcherPing() {
        if (!launcherUI.key) {
          launcherUI.state = "off";
          return false;
        }
        launcherUI.state = "checking";
        launcherUI.error = "";
        const r = await launcherRequest("/api/ping", {}, "json");
        if (!r.ok) {
          // gone and refused were set by launcherRequest; another status means another program
          if (r.code === "http") launcherFailed("wrong", `This page was opened with launcher=<key>, but the program at ${location.host} did not answer as the launcher (marvin_open.py) does (${r.text}).`);
          return false;
        }
        const d = r.data || {};
        if (d.app !== LAUNCHER_APP_NAME || d.version !== LAUNCHER_API_VERSION) {
          launcherFailed("wrong", `This page was opened with launcher=<key>, but the program at ${location.host} is "${d.app} ${d.version}", not ${LAUNCHER_APP_NAME} version ${LAUNCHER_API_VERSION}: use the marvin_open.py that came with this page.`);
          return false;
        }
        launcherUI.state = "on";
        launcherUI.error = "";
        launcherUI.roots = Array.isArray(d.roots) ? d.roots.map(String) : [];
        // MARVIN 1.1+ fields (absent from a 1.0 launcher: no picture, no view, no tables, no save)
        launcherUI.png = typeof d.png === "string" && d.png ? d.png : null;
        launcherUI.view = d.view === true;
        launcherUI.tables = Number.isInteger(d.tables) ? d.tables : 0;
        launcherUI.save = d.save === true;
        launcherUI.saveCheck = d.save_check === true;
        launcherUI.browse = d.browse === true;
        launcherUI.history = d.history === true;
        // MARVIN 1.6: Processing Tools tab is enabled strictly when the terminal launcher advertises processing=true.
        launcherUI.processing = d.processing === true;
        if (launcherUI.processing) launcherUI.hadProcessing = true;
        if (typeof procSyncLauncherState === "function") procSyncLauncherState();
        return true;
      }

      // MARVIN 1.4: real write-permission probe via POST /api/history_probe (creates+fsyncs+removes a probe file).
      async function launcherHistoryProbe(dirPath) {
        if (!launcherUI.key || launcherUI.state !== "on" || !launcherUI.history) {
          return { ok: false, writable: false, dir: dirPath, reason: "Launcher history endpoint is not connected." };
        }
        const url = launcherAddress("/api/history_probe", { dir: dirPath });
        try {
          const answer = await window.fetch(url, { method: "POST", headers: { "Content-Length": "0" }, cache: "no-store" });
          const text = (await answer.text()).trim();
          if (!answer.ok) return { ok: false, writable: false, dir: dirPath, reason: text || `HTTP ${answer.status}` };
          return JSON.parse(text);
        } catch (err) {
          return { ok: false, writable: false, dir: dirPath, reason: (err && err.message) || "launcher did not answer" };
        }
      }

      // MARVIN 1.4 / 1.5: atomic verified write/append/delete inside <baseDir>/<folderName>/<relPath> via POST /api/history_write.
      async function launcherHistoryWrite(baseDir, folderName, relPath, blobOrText, mode = "replace") {
        if (!launcherUI.key || launcherUI.state !== "on" || !launcherUI.history) {
          return { ok: false, status: 0, text: "Launcher history endpoint is not connected." };
        }
        const safeMode = mode === "append" ? "append" : mode === "delete" ? "delete" : "replace";
        const blob =
          safeMode === "delete"
            ? new Blob([])
            : blobOrText instanceof Blob
              ? blobOrText
              : new Blob([String(blobOrText)], { type: "application/octet-stream" });
        const url = launcherAddress("/api/history_write", { dir: baseDir, folder: folderName, rel: relPath, mode: safeMode });
        try {
          const answer = await window.fetch(url, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: blob, cache: "no-store" });
          const text = (await answer.text()).trim();
          if (!answer.ok) return { ok: false, status: answer.status, text: text || `HTTP ${answer.status}` };
          const parsed = JSON.parse(text);
          return Object.assign({ ok: true, status: answer.status }, parsed);
        } catch (err) {
          return { ok: false, status: 0, text: (err && err.message) || "launcher did not answer" };
        }
      }

      // MARVIN 1.4 / 1.5: discover existing *_marvin_reg and *_marvin_tags sessions in allowed roots / opened folders / history_index.json.
      async function launcherHistoryDiscover() {
        if (!launcherUI.key || launcherUI.state !== "on" || !launcherUI.history) return { ok: false, sessions: [], tag_sessions: [] };
        const got = await launcherRequest("/api/history_discover", {}, "json");
        if (!got.ok) return { ok: false, sessions: [], tag_sessions: [] };
        return Object.assign({ ok: true, sessions: [], tag_sessions: [] }, got.data || {});
      }

      // MARVIN 1.4: read one file from a discovered *_marvin_reg folder via GET /api/history_read.
      async function launcherHistoryRead(sessionDir, relPath) {
        if (!launcherUI.key || launcherUI.state !== "on" || !launcherUI.history) return { ok: false, text: "Launcher not connected" };
        const got = await launcherRequest("/api/history_read", { dir: sessionDir, rel: relPath }, "file");
        if (!got.ok) return { ok: false, text: got.text || "Could not read history file" };
        return { ok: true, blob: got.data };
      }

      // MARVIN 1.3: pre-flight destination & permission check via GET /api/save_check.
      async function launcherSaveCheck(dirPath, filename, byteCount = 0) {
        if (!launcherUI.key || launcherUI.state !== "on" || !launcherUI.save) {
          return { ok: false, reason: "Launcher save endpoint is not connected." };
        }
        if (!launcherUI.saveCheck) {
          return { ok: true, allowed: true, dir_exists: true, writable: true, exists: false, path: `${dirPath}/${filename}`, reason: "" };
        }
        const got = await launcherRequest("/api/save_check", { dir: dirPath, name: filename, bytes: String(byteCount || 0) }, "json");
        if (!got.ok) return { ok: false, reason: got.text || "Could not verify save destination." };
        return got.data || { ok: false, reason: "Empty verification response from launcher." };
      }

      // MARVIN 1.3: safe server-side folder browser via GET /api/browse.
      async function launcherBrowse(dirPath = "") {
        if (!launcherUI.key || launcherUI.state !== "on" || !launcherUI.browse) {
          return { ok: false, text: "Launcher folder browser is not connected." };
        }
        const params = dirPath ? { dir: dirPath } : {};
        const got = await launcherRequest("/api/browse", params, "json");
        if (!got.ok) return { ok: false, text: got.text || "Cannot browse folder." };
        return Object.assign({ ok: true }, got.data || {});
      }

      // MARVIN 1.2 / 1.3: save any allowed MARVIN output file via POST /api/save (atomic + chmod 600 + verified).
      // Returns `{ ok: true, path, bytes, mode, verified }` or `{ ok: false, status, text }`.
      async function launcherSaveFile(dirPath, filename, blob, overwrite = false) {
        if (!launcherUI.key || launcherUI.state !== "on" || !launcherUI.save) {
          return { ok: false, status: 0, text: "launcher save endpoint is not available" };
        }
        const url = launcherAddress("/api/save", { dir: dirPath, name: filename, overwrite: overwrite ? "1" : "0" });
        let answer;
        try {
          answer = await window.fetch(url, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: blob, cache: "no-store" });
        } catch (err) {
          return { ok: false, status: 0, text: `launcher did not answer (${err.message || "connection closed"})` };
        }
        const text = (await answer.text()).trim();
        if (!answer.ok) return { ok: false, status: answer.status, text: text || `HTTP ${answer.status}` };
        try {
          const j = JSON.parse(text);
          return {
            ok: true,
            status: answer.status,
            path: j.path || filename,
            bytes: Number.isFinite(j.bytes) ? j.bytes : blob.size,
            mode: j.mode || "600",
            verified: j.verified !== false,
          };
        } catch (err) {
          return { ok: true, status: answer.status, path: filename, bytes: blob.size, mode: "600", verified: false };
        }
      }

      // MARVIN 1.1: the colour-map key for a --colormap name: a key of LUT_NAMES ("hot", "viridis"; an old
      // 5.0d key through lutCurrentKey), or a shown name ("Hot metal"), upper / lower case ignored.
      // Returns null for an unknown name. Example: launcherColormapKey("Viridis") -> "viridis".
      function launcherColormapKey(text) {
        const wanted = String(text || "").trim().toLowerCase();
        if (!wanted) return null;
        for (const key of Object.keys(LUT_NAMES)) {
          if (key.toLowerCase() === wanted || String(LUT_NAMES[key]).toLowerCase() === wanted) return key;
        }
        const current = lutCurrentKey(wanted);
        return LUT_NAMES[current] ? current : null;
      }

      // MARVIN 1.1: the colour tables of --lut, fetched once each (/api/table?i=n) and parsed with
      // parseLabelTableText (12_layers.js). Returns a Map table number -> { rows, name } or { error }.
      async function launcherFetchTables(entries) {
        const tables = new Map();
        for (const entry of entries) {
          const lut = entry && entry.lut;
          if (!lut || !Number.isInteger(lut.i) || tables.has(lut.i)) continue;
          const name = String(lut.name || `table ${lut.i}`);
          const got = await launcherRequest("/api/table", { i: lut.i }, "file");
          if (!got.ok) {
            tables.set(lut.i, { error: `${name}: ${got.text}` });
            continue;
          }
          try {
            const rows = parseLabelTableText(await got.data.text(), name).filter((r) => r.id > 0 && r.id <= LABEL_ID_MAX);
            tables.set(lut.i, rows.length ? { rows, name } : { error: `${name}: no labels found` });
          } catch (err) {
            tables.set(lut.i, { error: `${name}: ${err.message}` });
          }
        }
        return tables;
      }

      // MARVIN 1.1: the openFiles item of one listed file. entry = its /api/list entry; file = its bytes;
      // tables = launcherFetchTables's Map; problems = an array the refused options are pushed to.
      // Role: the launcher's role when a role flag gave one ("volume", "labels", "segmentation"); for "auto"
      // (no flag, or a 1.0 launcher that sends no role) the page decides: transforms, colour tables, tags,
      // surfaces by the name (guessRole), images by decideAutoImageRole (16_open.js: whole label words of
      // the name, then the stored type and the voxel values). Returns { item, reason }.
      async function launcherItemFor(entry, file, tables, problems) {
        const given = entry.role === "volume" || entry.role === "labels" || entry.role === "segmentation" ? entry.role : "auto";
        let role = given;
        let reason = "role flag";
        if (given === "auto") {
          const byName = guessRole(file.name);
          if (byName === "volume" || byName === "labels") {
            const decided = await decideAutoImageRole(file, openUI.defaultMode);
            role = decided.role;
            reason = decided.reason;
          } else {
            role = byName;
            reason = "file type from the name";
          }
        }
        const item = { file, role, mode: openUI.defaultMode, handle: null, dir: null, path: String(entry.path || "") };
        if (typeof entry.colormap === "string") {
          const key = launcherColormapKey(entry.colormap);
          if (key) item.colormap = key;
          else problems.push(`${file.name}: unknown colour map "${entry.colormap}" (gray kept). Names: ${Object.keys(LUT_NAMES).join(", ")}`);
        }
        if (typeof entry.opacity === "number" && entry.opacity >= 0 && entry.opacity <= 1) item.opacity = entry.opacity;
        if (entry.lut && Number.isInteger(entry.lut.i)) {
          const table = tables.get(entry.lut.i);
          if (table && table.rows) item.lutTable = table;
          else problems.push(`${file.name}: colour table not used (${table ? table.error : "not sent"})`);
        }
        return { item, reason };
      }

      // MARVIN 1.1: keep-alive pings while the picture is still to be sent (see LAUNCHER_KEEPALIVE_MS)
      function launcherKeepAlive(on) {
        if (launcherUI.keepAlive) clearInterval(launcherUI.keepAlive);
        launcherUI.keepAlive = null;
        if (on) launcherUI.keepAlive = setInterval(() => launcherRequest("/api/ping", {}, "json"), LAUNCHER_KEEPALIVE_MS);
      }

      // MARVIN 1.1: --view FILE: the launcher's view file, applied after the files are open
      async function launcherApplyView() {
        const got = await launcherRequest("/api/view", {}, "json");
        if (!got.ok) {
          showToast(`The launcher's --view file could not be read: ${got.text}`);
          return false;
        }
        const r = applyViewState(got.data);
        showToast(r.ok ? `${r.text} (from the launcher's --view file)` : r.text);
        return r.ok;
      }

      // MARVIN 1.1: --png FILE: the picture, once, to POST /api/png. Never sent when a listed file failed
      // or no scan is open (the demo phantom would be saved instead of the person's files): the launcher
      // then stops by itself (exit 3, no file written). Returns the outcome text kept in launcherUI.picture.
      async function launcherSendPicture(failures) {
        if (failures.length) return `skipped: ${failures.length} file${failures.length === 1 ? "" : "s"} could not be opened (${failures.slice(0, 2).join("; ")})`;
        if (!anchorLayer || isDemo) return "skipped: no scan is open";
        let blob;
        try {
          blob = await pictureBlob();
        } catch (err) {
          return `failed: ${err.message}`;
        }
        let answer;
        try {
          answer = await window.fetch(launcherAddress("/api/png"), { method: "POST", headers: { "Content-Type": "image/png" }, body: blob, cache: "no-store" });
        } catch (err) {
          return "failed: the launcher does not answer";
        }
        let text = "";
        try {
          text = await answer.text();
        } catch (err) {
          text = "";
        }
        if (!answer.ok) return `failed: status ${answer.status} ${text.trim()}`;
        let path = launcherUI.png;
        try {
          path = JSON.parse(text).path || path;
        } catch (err) {}
        return `sent: ${path} (${fmtBytes(blob.size)})`;
      }

      // At start: the files the launcher was given, opened in its order. `historyReady` = the promise of
      // History.init (10_boot.js): the browser store must be open before files are opened. Nothing
      // happens without launcher=<key> in the address. Returns the number of files opened.
      // MARVIN 1.1: each file's role (launcherItemFor), its --colormap / --opacity / --lut; one failing file
      // no longer stops the files after it (openFiles keepGoing); then --view, then --png.
      async function launcherStart(historyReady = null) {
        launcherUI.key = launcherKeyFromAddress();
        if (!launcherUI.key) return 0;
        if (historyReady) await historyReady;
        if (!(await launcherPing())) return 0;
        // the keep-alive starts before anything is fetched: reading big files can take minutes
        if (launcherUI.png) launcherKeepAlive(true);
        const failures = [];
        const opened = await launcherOpenListedFiles(failures);
        if (launcherUI.view && anchorLayer && !isDemo) await launcherApplyView();
        if (launcherUI.png) {
          launcherUI.picture = await launcherSendPicture(failures);
          launcherKeepAlive(false);
          if (launcherUI.picture.startsWith("sent")) showToast(`Picture saved by the launcher: ${launcherUI.picture.slice(6)}. The launcher has stopped; this page keeps working without it.`);
          else showToast(`No picture was saved (${launcherUI.picture}). The launcher stops by itself in about 2 minutes.`);
        }
        return opened;
      }

      // The listed files: fetched, their roles decided, opened in one openFiles call. failures collects
      // the files that could not be sent, decided or opened (the --png flow reads it).
      async function launcherOpenListedFiles(failures) {
        const listed = await launcherRequest("/api/list", {}, "json");
        if (!listed.ok) {
          if (listed.code === "http") showToast(`The launcher (marvin_open.py) could not list its files: ${listed.text}`);
          failures.push(`file list: ${listed.text}`);
          return 0;
        }
        launcherUI.files = Array.isArray(listed.data && listed.data.files) ? listed.data.files : [];
        if (!launcherUI.files.length) return 0; // started with --root only: pasted paths will ask it
        const tables = await launcherFetchTables(launcherUI.files);
        const items = [];
        const problems = [];
        launcherUI.roles = [];
        for (const entry of launcherUI.files) {
          showToast(`Receiving ${launcherUI.files.length} file${launcherUI.files.length === 1 ? "" : "s"} from the launcher (${items.length + failures.length + 1} of ${launcherUI.files.length}: ${entry.name})…`);
          const got = await launcherRequest("/api/file", { i: entry.i }, "file");
          if (!got.ok) {
            failures.push(`${entry.name}: ${got.text}`);
            if (got.code === "gone" || got.code === "refused") break;
            continue;
          }
          // a File (name, size, slice) as a dropped file has; no folder handle
          const file = new File([got.data], String(entry.name || "file"));
          const { item, reason } = await launcherItemFor(entry, file, tables, problems);
          launcherUI.roles.push({ name: file.name, role: item.role, reason });
          items.push(item);
        }
        if (failures.length) showToast(`The launcher (marvin_open.py) could not send ${failures.length} file${failures.length === 1 ? "" : "s"}: ${failures.slice(0, 3).join("; ")}${failures.length > 3 ? "; …" : ""}`);
        if (problems.length) showToast(problems.join(" · "));
        if (!items.length) return 0;
        // as the Open dialog's "Open" does: replace the demo phantom, else add as layers
        const openFailures = [];
        await openFiles(items, {
          replace: !anchorLayer || isDemo,
          pct: openUI.pct.slice(),
          ignoreZero: dpSettings.openZeros === "ignore",
          keepGoing: true,
          failures: openFailures,
          unattended: !!launcherUI.png,
        });
        for (const f of openFailures) failures.push(f);
        launcherUI.opened = items.length - openFailures.length;
        return launcherUI.opened;
      }

      // For the pasted-paths dialog: makes sure the launcher was asked in this run (a launcher that was
      // gone may be back: "Add these files" asks again). Returns true when it answers.
      async function launcherReadyForPaths() {
        if (!launcherUI.key) return false;
        if (launcherUI.state === "on") return true;
        return launcherPing();
      }

      // One pasted path through the launcher: /api/stat (may the page read it? its real path, name,
      // size), then /api/path (the bytes). Returns null without a launcher, else
      //   { file, path, name, size }               found (path = the launcher's real path)
      //   { code: "outside" | "missing" | "gone" | "error", text }   not given, with the reason
      async function launcherFindPath(path) {
        if (!launcherUI.key || launcherUI.state !== "on") return null;
        // Try `/api/stat` first (MARVIN 1.0+ contract). If a browser privacy/ad-blocker extension
        // (such as uBlock Origin Lite / EasyPrivacy) intercepts `/api/stat?` locally (`code === "gone"`),
        // transparently retry via `/api/path_info` before declaring the launcher disconnected.
        let st = await launcherRequest("/api/stat", { p: path }, "json", { silentGone: true, noRetry: true });
        if (!st.ok && st.code === "gone") {
          st = await launcherRequest("/api/path_info", { p: path }, "json");
        }
        if (!st.ok) return { code: st.code === "gone" || st.code === "refused" ? "gone" : "error", text: st.code === "http" ? st.text : launcherUI.error };
        const info = st.data || {};
        if (!info.ok) {
          if (info.reason === "outside") return { code: "outside", text: "not below the launcher's --root folders and not one of its files" };
          if (info.reason === "not a file") return { code: "missing", text: "the launcher found a folder there, not a file" };
          return { code: "missing", text: "not found (the launcher found no file at this path)" };
        }
        const got = await launcherRequest("/api/path", { p: path }, "file");
        if (!got.ok) return { code: got.code === "gone" || got.code === "refused" ? "gone" : "error", text: got.code === "http" ? got.text : launcherUI.error };
        const file = new File([got.data], String(info.name || "file"));
        return { file, path: String(info.path || path), name: file.name, size: file.size };
      }

      // The line of the paste block about the launcher ("" without one): its folders while it answers,
      // the reason while it does not
      function launcherPathLineHtml() {
        if (!launcherUI.key) return "";
        if (launcherUI.state === "on") {
          const roots = launcherUI.roots.length ? launcherUI.roots.join(" | ") : "none (only the files it was given)";
          return `<div class="text-slate-400" data-pathlist-launcher>The launcher (marvin_open.py) answers: paths below its --root folders open with no question. --root: <span class="font-mono-tech text-slate-300 break-all">${escapeHtml(roots)}</span></div>`;
        }
        if (launcherUI.error) return `<div class="text-rose-300" data-pathlist-launcher>${escapeHtml(launcherUI.error)}</div>`;
        return "";
      }
