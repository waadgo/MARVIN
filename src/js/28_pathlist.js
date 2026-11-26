      /*************************************************************************
       * 30. OPEN FROM A LIST OF FULL PATHS (Open dialog ▸ Paste a list of paths…)
       *************************************************************************/
      // v5.0c, the 5.0c request list item 6: "One should be able to generate a list of full paths on a
      // terminal, and then copy and paste that list (either comma separated, space separated, or on a
      // csv or txt file) to open a set of files."
      //
      // A web page cannot open a file from its path alone: the browser only gives it the files or
      // folders the user picks. MARVIN keeps, for folders picked once, their full path
      // (History.setLocation, 09_history.js: { handle, path } in browser storage). A pasted path inside
      // such a folder is opened by walking from that folder's handle down the rest of the path
      // (getDirectoryHandle / getFileHandle). For paths outside every known folder, the dialog shows
      // their folder chain and asks to allow one of those folders once (Chrome / Edge); its path is
      // then known for the next lists too. Browsers that cannot open folders (Safari, Firefox, the iPad)
      // get a file chooser instead, and the list picks the chosen files by name.
      //
      // v5.0d (stage D, WP2): any folder above the files can be allowed, with no typed path
      // (pathPlacePickedFolder works out the folder's full path from the names of the pasted paths, so
      // 5.0c's typed prompt is gone); a folder that is not part of the paths is said in the dialog; a
      // "Details" fold lists, per path, the drive, the folder chain, the remembered folder that matched
      // and every failed step with the browser's error name ("Copy details" puts it on the clipboard:
      // names only, no file content); a remembered folder whose permission the browser forgot gets one
      // button "Allow <folder> again"; the parser also reads file://server/… and UNC paths, WSL paths
      // /mnt/k/… (the same folder as K:\…), a .csv / .tsv with a header line (its path column only),
      // and leaves out empty lines and # comment lines. The path a file was opened by is kept as
      // L.givenPath (16_open.js) and shown in the Files list and the Header dialog.
      //
      // Separators: new lines, commas, semicolons and tabs; spaces too, where a new full path starts
      // after them (so "/data/my scans/a.nii" stays one path). Quotes ("…" or '…') keep a path whole.
      // Lines that are not full paths (a one-column header such as "path") are counted and left out.
      //
      // pathUI: open = the block is shown; text = the text box; info = the result line; pending =
      // { paths, parent } of the paths in no known folder; note = a sentence about the last folder pick
      // (refused by the browser, not part of the paths); details = the Details of the last run
      // ({ rows, more, known }, see openPathList); events = what happened since "Add these files"
      // (folder chooser, picks, asking again), shown in the Details; again = remembered folders whose
      // permission was refused (the "Allow … again" buttons); detailsOpen = the Details fold is open
      // (kept while the dialog is drawn again, 16_open.js); lastText = the text of the last run.
      const pathUI = { open: false, text: "", info: "", pending: null, note: "", details: null, events: [], again: [], detailsOpen: false, lastText: "" };
      // the Details list at most this many paths (a list of thousands stays readable and copyable)
      const PATH_DETAILS_MAX = 200;

      // ---------- the list ----------
      // A file://… address → a path. file:///K:/a and file:///data/a are read by History.cleanPath;
      // here only file://server/share/… (a network share) → \\server\share\… ("" when not that form).
      function pathFromHostFileUrl(raw) {
        const m = /^file:\/\/([^/\\]+)(\/.*)?$/i.exec(String(raw || "").trim());
        if (!m || m[1].toLowerCase() === "localhost") return "";
        let rest = m[2] || "";
        try {
          rest = decodeURIComponent(rest);
        } catch (e) {}
        return `\\\\${m[1]}${rest.replace(/\//g, "\\")}`;
      }
      // One pasted piece → a cleaned path (quotes, file://, host:/ prefix, shell-escaped spaces, separators)
      function cleanListedPath(raw) {
        const hostUrl = pathFromHostFileUrl(raw);
        let p = History.cleanPath(hostUrl || raw);
        // MARVIN 1.3: strip workstation/cluster prefix such as "workstation:/data/a.mnc"
        // (require >= 2 hostname chars before ":/" so Windows drive letters "K:/..." are never stripped).
        const hm = /^([A-Za-z0-9][A-Za-z0-9_.-]+):(\/.*)$/.exec(p);
        if (hm) p = hm[2];
        // Unescape shell-escaped spaces ("\ " -> " ") in POSIX paths.
        if ((p.startsWith("/") || p.startsWith("~/")) && p.includes("\\ ")) p = p.replace(/\\ /g, " ");
        // a network path written with / (\\server/share/a) gets one form: \\server\share\a
        if (p.startsWith("\\\\")) p = p.replace(/\//g, "\\");
        return p;
      }
      const isListedFullPath = (p) => p.startsWith("/") || p.startsWith("~/") || /^[A-Za-z]:\\/.test(p) || /^\\\\[^\\]/.test(p);
      // One line of a table → its cells (sep = "," ";" or tab). A cell in double quotes may hold the
      // separator; "" inside quotes is one quote character (the csv rule).
      function csvCells(line, sep) {
        const cells = [];
        let cur = "",
          inQuote = false;
        for (let k = 0; k < line.length; k++) {
          const ch = line[k];
          if (inQuote) {
            if (ch === '"' && line[k + 1] === '"') {
              cur += '"';
              k++;
            } else if (ch === '"') inQuote = false;
            else cur += ch;
          } else if (ch === '"' && !cur.trim()) {
            cur = "";
            inQuote = true;
          } else if (ch === sep) {
            cells.push(cur.trim());
            cur = "";
          } else cur += ch;
        }
        cells.push(cur.trim());
        return cells;
      }
      // The header line of a table with several columns, one of them named like a path column
      // (path, file, filename, file_path, full path …): → { sep, index, name }, else null. A table of one
      // column is read as a plain list (its header is counted as left out, as in 5.0c).
      const PATH_COLUMN_RE = /^(full[ _]?)?path$|^file([ _]?(name|path))?$/i;
      function pathListHeader(line) {
        if (!line) return null;
        for (const sep of ["\t", ",", ";"]) {
          const cells = csvCells(line, sep);
          if (cells.length < 2 || cells.some((c) => isListedFullPath(cleanListedPath(c)))) continue;
          const index = cells.findIndex((c) => PATH_COLUMN_RE.test(c));
          if (index >= 0) return { sep, index, name: cells[index] };
        }
        return null;
      }
      // Plain text → pieces { text, quoted } (split at new lines , ; and tabs; quotes keep a piece whole)
      function pathListPieces(text) {
        const pieces = [];
        let cur = "",
          quote = "",
          quoted = false;
        const flush = () => {
          const t = cur.trim();
          if (t) pieces.push({ text: t, quoted });
          cur = "";
          quoted = false;
        };
        for (const ch of String(text || "")) {
          if (quote) {
            if (ch === quote) quote = "";
            else cur += ch;
            continue;
          }
          if ((ch === '"' || ch === "'") && !cur.trim()) {
            quote = ch;
            quoted = true;
            continue;
          }
          if (ch === "\n" || ch === "\r" || ch === "," || ch === ";" || ch === "\t") flush();
          else cur += ch;
        }
        flush();
        return pieces;
      }
      // Text → full paths, in order, without repeats. Returns { paths, skipped, notes }: skipped =
      // pieces that are not full paths; notes = sentences for the result line (a table read by its
      // column; a line split at spaces into pieces that are not paths).
      function parsePathList(text) {
        const notes = [];
        // empty lines and comment lines (# …) are not part of the list (a full path never starts with #)
        const lines = String(text || "")
          .split(/\r\n|\r|\n/)
          .filter((l) => l.trim() && !/^\s*#/.test(l));
        let pieces;
        const header = pathListHeader(lines[0]);
        if (header) {
          // a table: only the path column of the lines below the header
          pieces = [];
          for (const line of lines.slice(1)) {
            const cell = csvCells(line, header.sep)[header.index];
            if (cell) pieces.push({ text: cell, quoted: true });
          }
          notes.push(`read the column "${header.name}" of the table`);
        } else pieces = pathListPieces(lines.join("\n"));
        // an unquoted piece with spaces: split where a new full path starts (/…, C:\…, \\server…, file://…)
        const parts = [];
        let splitBad = "";
        for (const p of pieces) {
          if (p.quoted) {
            parts.push(p.text);
            continue;
          }
          const split = p.text.split(/\s+(?=\/|~\/|[A-Za-z]:[\\/]|\\\\|file:\/\/|[A-Za-z0-9][A-Za-z0-9_.-]+:\/)/i);
          if (split.length > 1 && !splitBad) splitBad = split.find((s) => !isListedFullPath(cleanListedPath(s))) || "";
          for (const s of split) parts.push(s);
        }
        if (splitBad) notes.push(`a line was split at spaces into pieces that are not full paths (such as "${splitBad}"): put quotes around paths whose names hold a space`);
        const paths = [],
          skipped = [];
        for (const raw of parts) {
          const p = cleanListedPath(raw);
          if (!p) continue;
          if (!isListedFullPath(p)) {
            skipped.push(raw);
            continue;
          }
          if (!paths.includes(p)) paths.push(p);
        }
        return { paths, skipped, notes };
      }
      // The parts of a full path: { win, wsl, unc, parts }. win = a Windows path (names compared without
      // case). A WSL path /mnt/k/a is the folder K:\a of Windows: its parts start with "K:" (wsl = true),
      // so that K:\a\x and /mnt/k/a/y are compared as one folder. A network path \\server\share\a has
      // the parts server, share, a (unc = true).
      function pathParts(p) {
        const s = String(p || "");
        const wsl = /^\/mnt\/([A-Za-z])(?=\/|$)/.exec(s);
        if (wsl) return { win: true, wsl: true, unc: false, parts: [`${wsl[1].toUpperCase()}:`, ...s.slice(wsl[0].length).split(/[\\/]+/).filter(Boolean)] };
        return { win: /^[A-Za-z]:|^\\\\/.test(s), wsl: false, unc: s.startsWith("\\\\"), parts: s.split(/[\\/]+/).filter(Boolean) };
      }
      // The folder made of the first n parts of a path, written in that path's own form (pathParts):
      // "K:\a", "K:\" (n = 1 on a drive), "/mnt/k/a", "\\server\share\a", "/data/a", "/" (n = 0)
      function pathFromParts(info, n) {
        const parts = info.parts.slice(0, n);
        if (info.wsl) return `/mnt/${parts[0].slice(0, 1).toLowerCase()}${parts.length > 1 ? "/" + parts.slice(1).join("/") : ""}`;
        if (info.unc) return `\\\\${parts.join("\\")}`;
        if (info.win) return parts.length === 1 ? `${parts[0]}\\` : parts.join("\\");
        return `/${parts.join("/")}`;
      }
      // path inside the folder base? → the names below base, else null
      function pathBelow(path, base) {
        const a = pathParts(path),
          b = pathParts(base);
        if (a.win !== b.win || a.parts.length <= b.parts.length) return null;
        const same = (x, y) => (a.win ? x.toLowerCase() === y.toLowerCase() : x === y);
        for (let k = 0; k < b.parts.length; k++) if (!same(a.parts[k], b.parts[k])) return null;
        return a.parts.slice(b.parts.length);
      }
      // the deepest folder that holds every path of the list (in the first path's form; "" when the
      // paths share no folder, "/" for Unix paths that share only the root)
      function commonParentOf(paths) {
        if (!paths.length) return "";
        const first = pathParts(paths[0]);
        let n = first.parts.length - 1; // the file name is never part of the folder
        for (const p of paths.slice(1)) {
          const q = pathParts(p);
          if (q.win !== first.win) return "";
          let k = 0;
          while (k < n && k < q.parts.length - 1 && (first.win ? q.parts[k].toLowerCase() === first.parts[k].toLowerCase() : q.parts[k] === first.parts[k])) k++;
          n = k;
        }
        if (n === 0) return first.win ? "" : "/";
        // a network path needs its server and share (\\server alone is no folder)
        if (first.unc && n < 2) return "";
        return pathFromParts(first, n);
      }
      // A folder path as the chain the dialog shows: "K: › bme › outputs › anat" (the root first:
      // a drive, \\server\share, /mnt/k or /)
      function pathChainText(folder) {
        const info = pathParts(folder);
        if (!info.parts.length) return folder;
        if (info.unc) return [`\\\\${info.parts.slice(0, 2).join("\\")}`, ...info.parts.slice(2)].join(" › ");
        if (info.wsl) return [`/mnt/${info.parts[0].slice(0, 1).toLowerCase()}`, ...info.parts.slice(1)].join(" › ");
        if (info.win) return info.parts.join(" › ");
        return ["/", ...info.parts].join(" › ");
      }
      // an error of the browser as one short text: "NotFoundError: A requested file … could not be found"
      const pathErrText = (err) => `${(err && err.name) || "Error"}: ${(err && err.message) || String(err)}`;

      // ---------- opening the files ----------
      // read access to a stored folder handle (a browser asks again after the page is reloaded);
      // steps (optional) receives one line per question and its answer, for the Details
      async function pathFolderReadable(h, steps = null) {
        try {
          if (!h.queryPermission) return true; // the page's own storage (tests): always readable
          const now = await h.queryPermission({ mode: "read" });
          if (now === "granted") return true;
          const answer = await h.requestPermission({ mode: "read" });
          if (steps) steps.push(`permission "${now}", asked: "${answer}"`);
          return answer === "granted";
        } catch (err) {
          if (steps) steps.push(`permission: ${pathErrText(err)}`);
          return false;
        }
      }
      // One path → { path, file, handle, matched, steps } or { path, error, code, matched, steps }.
      // code "outside" (error "outside") = in no known folder; "noaccess" = the browser refused the
      // permission (folder = that location); "notfound" / "error" = a step of the walk failed. Each
      // known folder that holds the path is tried, the deepest first; steps lists every failed step.
      async function resolveListedPath(path, locations) {
        const steps = [];
        let first = null;
        for (const loc of locations) {
          const rel = pathBelow(path, loc.path);
          if (!rel) continue;
          if (!(await pathFolderReadable(loc.handle, steps))) {
            const name = loc.handle.name || loc.path;
            first = first || { path, error: `no access to ${loc.path} (press "Allow ${name} again")`, code: "noaccess", folder: loc, matched: loc.path };
            continue;
          }
          try {
            let dir = loc.handle;
            for (const name of rel.slice(0, -1)) dir = await dir.getDirectoryHandle(name);
            const handle = await dir.getFileHandle(rel[rel.length - 1]);
            return { path, file: await handle.getFile(), handle, matched: loc.path, steps };
          } catch (err) {
            steps.push(`below ${loc.path}: ${pathErrText(err)}`);
            const notFound = err && err.name === "NotFoundError";
            first = first || { path, error: notFound ? "not found" : (err && err.message) || "cannot be read", code: notFound ? "notfound" : "error", matched: loc.path };
          }
        }
        return first ? { ...first, steps } : { path, error: "outside", code: "outside", matched: "", steps };
      }
      // The known folders, deepest first (a path inside two of them is walked from the nearer one)
      async function pathKnownFolders() {
        const all = (await History.locations()) || [];
        return all.filter((l) => l.path && l.handle && l.handle.kind === "directory").sort((a, b) => pathParts(b.path).parts.length - pathParts(a.path).parts.length);
      }
      // Adds the files of the pasted list to the dialog; the rest is reported.
      // opts.again = true when the run follows a folder pick or "Allow … again" (the Details keep what
      // happened since "Add these files"); a new list starts the Details afresh.
      async function openPathList(text = pathUI.text, opts = {}) {
        const { paths, skipped, notes } = parsePathList(text);
        if (!opts.again) pathUI.events = [];
        pathUI.note = "";
        pathUI.again = [];
        pathUI.lastText = text;
        if (!paths.length) {
          pathUI.info = skipped.length ? `No full path found (${skipped.length} entries are not full paths, such as "${skipped[0]}")` : "Paste one or more full paths first";
          return renderOpenDialog();
        }
        pathUI.info = `Looking for ${paths.length} file${paths.length === 1 ? "" : "s"}…`;
        renderOpenDialog();
        const folders = await pathKnownFolders();
        const found = [],
          missing = [],
          outside = [],
          rows = [];
        // v5.0d (stage D, WP3): with the launcher (29_launcher.js, marvin_open.py) each path is asked
        // from it first (/api/stat, /api/path); only what it cannot give goes on to the remembered folders
        // and then to the folder question. A launcher that was gone is asked again here.
        const viaLauncher = await launcherReadyForPaths();
        for (const p of paths) {
          const sent = viaLauncher ? await launcherFindPath(p) : null;
          if (sent && sent.file) {
            // found: the launcher's real path becomes the row's path (L.givenPath), no folder handle
            const r = { path: sent.path, file: sent.file, handle: null, matched: "the launcher", steps: [] };
            found.push(r);
            if (rows.length < PATH_DETAILS_MAX) rows.push(pathDetailRow(p, r));
            continue;
          }
          let r = await resolveListedPath(p, folders);
          if (sent) {
            r.steps.unshift(`launcher: ${sent.text}`);
            // below its --root but not there: the launcher's answer stands (no folder question)
            if (sent.code === "missing" && r.code === "outside") r = { ...r, error: sent.text, code: "missing", matched: "the launcher" };
          }
          if (r.file) found.push(r);
          else if (r.code === "outside") outside.push(p);
          else missing.push(r);
          if (r.code === "noaccess" && !pathUI.again.some((a) => a.handle === r.folder.handle)) pathUI.again.push({ handle: r.folder.handle, path: r.folder.path, name: r.folder.handle.name || r.folder.path });
          if (rows.length < PATH_DETAILS_MAX) rows.push(pathDetailRow(p, r));
        }
        const added = addPathRowsToDialog(found);
        pathUI.pending = outside.length ? { paths: outside, parent: commonParentOf(outside) } : null;
        const bits = [`${added} of ${paths.length} added${found.length > added ? ` (${found.length - added} already listed)` : ""}`];
        if (missing.length) bits.push(`${missing.length} not opened (${missing.slice(0, 3).map((m) => `${m.path}: ${m.error}`).join("; ")}${missing.length > 3 ? "; …" : ""})`);
        if (outside.length) bits.push(`${outside.length} in a folder MARVIN does not know yet`);
        if (skipped.length) bits.push(`${skipped.length} entries left out (not full paths)`);
        for (const n of notes) bits.push(n);
        if (launcherUI.key && launcherUI.state !== "on" && launcherUI.error) bits.push(launcherUI.error);
        pathUI.info = bits.join(" · ");
        pathUI.details = { rows, more: Math.max(0, paths.length - rows.length), known: folders.map((l) => l.path) };
        renderOpenDialog();
        return { found: found.length, missing: missing.length, outside: outside.length, skipped: skipped.length };
      }
      // One row of the Details: the path, its drive or root, its folder chain, the remembered folder
      // that matched, the result and every failed step (names and error texts only)
      function pathDetailRow(path, r) {
        const info = pathParts(path);
        const rootCount = info.unc ? 2 : info.win ? 1 : 0;
        const root = rootCount ? pathFromParts(info, rootCount) : "/";
        const folders = info.parts.slice(rootCount, -1);
        const result = r.file ? "found" : r.code === "outside" ? "in no remembered folder" : r.code === "noaccess" ? "permission refused" : r.error;
        return { path, root, chain: folders.join(" › "), matched: r.matched || "", result, steps: r.steps || [] };
      }
      // Rows of the dialog for files found from their paths (two files of the same name in different
      // folders stay apart; a path already listed is not added again). Returns how many were added.
      function addPathRowsToDialog(found) {
        let added = 0;
        for (const r of found) {
          if (openUI.rows.some((x) => x.path === r.path)) continue;
          openUI.rows.push({ file: r.file, role: guessRole(r.file.name), mode: openUI.defaultMode, probe: null, handle: r.handle, dir: null, path: r.path });
          added++;
        }
        addFilesToDialog([]); // reads the headers of the new rows (sizes, roles)
        return added;
      }
      // Chrome / Edge: "Allow a folder…": pick any folder that holds the paths outside the known folders
      async function pickPathListFolder() {
        const pend = pathUI.pending;
        if (!pend) return;
        if (!FSA_DIR) return pickPathListFilesByName();
        let dir;
        try {
          dir = await window.showDirectoryPicker({ id: "mni-displaypad-pathlist", mode: "read" });
        } catch (err) {
          pathUI.events.push(`Folder chooser: ${pathErrText(err)}`);
          // AbortError = the chooser was closed without a folder: nothing to say in the dialog
          if (err && err.name !== "AbortError") pathUI.note = `The browser refused that folder (${pathErrText(err)}). Pick the next folder down.`;
          return renderOpenDialog();
        }
        await pathFolderPicked(dir, pend.parent);
      }
      // v5.0d (stage D, WP2): where a picked folder sits in the pasted paths. For each path, every
      // position where a folder name of the path equals dir.name (without case for Windows paths) is
      // tried: the rest of the path is walked below dir (getDirectoryHandle … getFileHandle); the first
      // position where the file is found gives the folder's full path. A folder with an empty name or a
      // name such as "K:" is the root of the path (a drive, \\server\share, or /). The full path is
      // stored with History.setLocation (opts.store = false: only worked out, for tests).
      // Returns { ok: true, path, tried } or { ok: false, text, tried }; tried = the failed walks.
      async function pathPlacePickedFolder(dir, paths, opts = {}) {
        const store = opts.store !== false;
        const name = String((dir && dir.name) || "");
        const isRoot = !name || /^[A-Za-z]:$/.test(name);
        const tried = [];
        let nameSeen = false;
        for (const p of paths || []) {
          const info = pathParts(p);
          const same = (x, y) => (info.win ? x.toLowerCase() === y.toLowerCase() : x === y);
          // positions = how many parts of the path the picked folder stands for (the walk starts below)
          const positions = [];
          const rootCount = info.unc ? 2 : info.win ? 1 : 0;
          if (isRoot && (!name || (info.win && !info.unc && same(info.parts[0], name)))) positions.push(rootCount);
          if (!isRoot) for (let k = rootCount; k < info.parts.length - 1; k++) if (same(info.parts[k], name)) positions.push(k + 1);
          // (a network share itself may be picked: its name is the share's)
          if (!isRoot && info.unc && info.parts.length > 2 && same(info.parts[1], name)) positions.unshift(2);
          if (positions.length) nameSeen = true;
          for (const n of positions) {
            const rest = info.parts.slice(n);
            const folderPath = pathFromParts(info, n);
            try {
              let d = dir;
              for (const sub of rest.slice(0, -1)) d = await d.getDirectoryHandle(sub);
              await d.getFileHandle(rest[rest.length - 1]);
            } catch (err) {
              tried.push(`${name || "the top folder"} as ${folderPath}: ${pathErrText(err)}`);
              continue;
            }
            try {
              if (store) await History.setLocation(dir, folderPath);
            } catch (err) {
              return { ok: false, text: err.message, tried };
            }
            return { ok: true, path: folderPath, tried };
          }
        }
        const shown = name || "you picked";
        const text = nameSeen ? `The files were not found in the folder ${shown} (${tried[0] || "no file"}). Pick it again or one higher.` : `The folder ${shown} is not part of these paths.`;
        return { ok: false, text, tried };
      }
      // A folder picked for the pending paths: its place in the paths is worked out from the names (no
      // typed path); then the pending paths are looked up again. parent = the folder the dialog named
      // (written into the Details only).
      async function pathFolderPicked(dir, parent) {
        const pend = pathUI.pending;
        const paths = pend ? pend.paths : [];
        const placed = await pathPlacePickedFolder(dir, paths);
        const name = (dir && dir.name) || "(a drive or top folder)";
        pathUI.events.push(placed.ok ? `Picked folder ${name}: ${placed.path}` : `Picked folder ${name}: ${placed.text}${parent ? ` (the dialog named ${parent})` : ""}`);
        for (const t of placed.tried) pathUI.events.push(`  ${t}`);
        if (!placed.ok) {
          pathUI.note = placed.text;
          renderOpenDialog();
          return null;
        }
        return paths.length ? openPathList(paths.join("\n"), { again: true }) : null;
      }
      // "Allow <folder> again": the browser forgot the permission of a remembered folder (or it was
      // refused once); a button press may ask again (requestPermission needs a user action)
      async function pathAllowAgain() {
        const list = pathUI.again.slice();
        for (const a of list) {
          let answer = "";
          try {
            answer = await a.handle.requestPermission({ mode: "read" });
          } catch (err) {
            answer = pathErrText(err);
          }
          pathUI.events.push(`Asked again for ${a.path}: "${answer}"`);
        }
        return openPathList(pathUI.lastText || pathUI.text, { again: true });
      }
      // The Details as plain text (Copy details): browser, kind of page address, the remembered
      // folders, the events, one block per path. Names and error texts only, never file contents.
      function pathDetailsText() {
        const d = pathUI.details;
        const version = (document.title.match(/v\d+(\.\d+)*\w*/) || [""])[0];
        const lines = [`MARVIN ${version} · pasted paths · ${new Date().toISOString()}`];
        lines.push(`Browser: ${navigator.userAgent}`);
        lines.push(`Page opened as: ${location.protocol}//… · folder chooser: ${FSA_DIR ? "yes" : "no"}`);
        if (d) lines.push(`Remembered folders: ${d.known.length ? d.known.join(" | ") : "none"}`);
        for (const e of pathUI.events) lines.push(e);
        if (d)
          for (const r of d.rows) {
            lines.push(r.path);
            lines.push(`  root ${r.root} · folders ${r.chain || "(none)"} · remembered folder ${r.matched || "none"} · ${r.result}`);
            for (const s of r.steps) lines.push(`  ${s}`);
          }
        if (d && d.more) lines.push(`… ${d.more} more paths not listed`);
        return lines.join("\n");
      }
      // "Copy details" (no prompt as a fallback: the text stays readable in the open fold)
      async function pathCopyDetails() {
        const text = pathDetailsText();
        try {
          await navigator.clipboard.writeText(text);
          showToast(`Details copied (${text.split("\n").length} lines)`);
        } catch (err) {
          showToast(`The browser did not allow copying (${pathErrText(err)}): open Details and select the text`);
        }
      }
      // Safari / Firefox / iPad (or no folder access): choose the files; the list picks them by name
      function pickPathListFilesByName() {
        const input = document.querySelector('#openFilesBody [data-f="pathnamefiles"]');
        if (input) input.click();
      }
      function pathListFilesChosen(files) {
        const pend = pathUI.pending;
        const want = pend ? pend.paths : parsePathList(pathUI.text).paths;
        const nameOf = (p) => pathParts(p).parts.pop();
        const found = [];
        const used = new Set();
        for (const p of want) {
          const f = files.find((x) => x.name === nameOf(p) && !used.has(x));
          if (!f) continue;
          used.add(f);
          found.push({ path: p, file: f, handle: null });
        }
        addPathRowsToDialog(found);
        const left = want.length - found.length;
        pathUI.pending = left ? { paths: want.filter((p) => !found.some((r) => r.path === p)), parent: pend ? pend.parent : commonParentOf(want) } : null;
        pathUI.info = `${found.length} of ${want.length} chosen by name${left ? ` · ${left} not among the chosen files` : ""}${files.length > used.size ? ` · ${files.length - used.size} chosen files are not in the list (left out)` : ""}`;
        renderOpenDialog();
      }
      // A .txt / .csv / .tsv file with the list
      async function readPathListFile(file) {
        if (!file) return;
        pathUI.text = await file.text();
        pathUI.open = true;
        return openPathList(pathUI.text);
      }

      // ---------- the block in the Open dialog ----------
      // The folder chains of the pending paths: their common folder, or (paths on several drives) the
      // folder of each path, at most three
      function pathPendingChains(pend) {
        if (pend.parent) return [pathChainText(pend.parent)];
        const chains = [];
        for (const p of pend.paths) {
          const c = pathChainText(commonParentOf([p]));
          if (!chains.includes(c)) chains.push(c);
        }
        return chains.slice(0, 3);
      }
      // The Details fold (closed unless the user opened it; 16_open.js keeps pathUI.detailsOpen).
      // dirPicker: "Choose the files instead…" lives here when the dialog's own button is "Allow a folder…"
      function pathDetailsHtml(dirPicker) {
        const d = pathUI.details;
        if (!d && !pathUI.events.length) return "";
        const rowHtml = (r) => `<div class="dp-pathlist-detail" data-pathlist-detail-row><div class="font-mono-tech text-slate-200 break-all">${escapeHtml(r.path)}</div>
            <div class="text-slate-400">root <b>${escapeHtml(r.root)}</b> · folders ${escapeHtml(r.chain || "(none)")} · remembered folder ${escapeHtml(r.matched || "none")} · ${escapeHtml(r.result)}</div>${r.steps
              .map((s) => `<div class="text-slate-400 font-mono-tech break-all">${escapeHtml(s)}</div>`)
              .join("")}</div>`;
        return `<details class="dp-pathlist-details" data-pathlist-details${pathUI.detailsOpen ? " open" : ""}>
            <summary class="text-slate-300 cursor-pointer">Details</summary>
            <div class="flex flex-wrap items-center gap-2 py-1">
              <button type="button" class="dp-btn py-0" data-f="pathcopy" title="Puts these lines on the clipboard: paths, folder names and the browser's messages, never file contents">Copy details</button>
              ${dirPicker ? '<button type="button" class="dp-btn py-0" data-f="pathbyname" title="Choose the files themselves; the list picks them by name">Choose the files instead…</button>' : ""}
              <span class="text-slate-400">Page opened as ${escapeHtml(location.protocol)} · remembered folders: ${d && d.known.length ? d.known.map(escapeHtml).join(" | ") : "none"}</span>
            </div>
            ${pathUI.events.map((e) => `<div class="text-slate-400 font-mono-tech break-all" data-pathlist-event>${escapeHtml(e)}</div>`).join("")}
            ${d ? d.rows.map(rowHtml).join("") : ""}${d && d.more ? `<div class="text-slate-400">… ${d.more} more paths (Copy details lists them too)</div>` : ""}
          </details>`;
      }
      // dirPicker: the browser has a folder chooser (FSA_DIR); a parameter so that the tests can draw
      // the block of a browser without one
      function pathListBlockHtml(dirPicker = FSA_DIR) {
        if (!pathUI.open) return "";
        const pend = pathUI.pending;
        const launcherOn = typeof launcherUI === "object" && launcherUI.state === "on";
        const parsedNow = parsePathList(pathUI.text || "");
        const cmdSuggestion = !launcherOn && typeof marvinOpenCommandSuggestion === "function"
          ? marvinOpenCommandSuggestion({ paths: parsedNow.paths })
          : null;
        const upfrontBanner = launcherOn
          ? `<div class="dp-ss-status dp-ss-ok">Connected to <code>marvin_open.py</code> — pasted paths (including <code>host:/path</code> and <code>~/…</code>) inside allowed folders open directly.</div>`
          : `<div class="dp-ss-status dp-ss-warn flex flex-col gap-1.5" data-pathlist-standalone>
              <div><b>Standalone browser mode:</b> web browsers block reading arbitrary disk paths directly. Use <code>marvin_open.py</code> for instant path pasting, or authorize a parent folder below.</div>
              ${cmdSuggestion ? `<div class="flex flex-wrap items-center gap-1.5">
                <button type="button" class="dp-btn py-0" data-f="pathcopycmd" title="Copy a ready-to-run marvin_open.py command for these pasted paths">Copy marvin_open.py command</button>
                <button type="button" class="dp-btn py-0" data-f="pathcopyssh" title="Copy an SSH tunnel + marvin_open.py command for remote workstation use">Copy SSH command</button>
              </div>
              <pre class="dp-ss-pre" data-pathlist-cmd>${escapeHtml(cmdSuggestion.localCmd)}</pre>` : ""}
            </div>`;
        const noteHtml = pathUI.note ? `<div class="text-rose-300" data-pathlist-note>${escapeHtml(pathUI.note)}</div>` : "";
        const againHtml = pathUI.again.length
          ? `<div class="flex flex-wrap gap-2">${pathUI.again
              .map((a) => `<button type="button" class="dp-btn py-0" data-f="pathagain" title="The browser no longer lets the page read ${escapeHtml(a.path)}: allow it again">Allow ${escapeHtml(a.name)} again</button>`)
              .join("")}</div>`
          : "";
        const pendHtml = !pend
          ? noteHtml
          : dirPicker
            ? `<div class="text-fs11 text-amber-300 flex flex-col gap-1" data-pathlist-pending>
                ${pathPendingChains(pend)
                  .map((c) => `<div class="font-mono-tech text-slate-200 break-all" data-pathlist-chain>${escapeHtml(c)}</div>`)
                  .join("")}
                <div>Browsers do not let a page open a file from its path. Allow one of these folders once; a higher one covers more files later.</div>
                <div><button type="button" class="dp-btn py-0" data-f="pathfolder" title="Any folder of this chain works. If the browser refuses one (a whole drive, for example), pick the next folder down.">Allow a folder…</button></div>
                ${noteHtml}</div>`
            : `<div class="text-fs11 text-amber-300" data-pathlist-pending>This browser cannot open a file from its path. <button type="button" class="dp-btn py-0" data-f="pathbyname">Choose the ${pend.paths.length} files…</button> (several at once; the list picks them by name). Dragging the files onto this window does the same.${noteHtml}</div>`;
        return `<div class="dp-panel text-fs11 flex flex-col gap-2" data-pathlist>
            ${upfrontBanner}
            <label class="text-slate-300" for="pathListText">Full paths (supports <code>workstation:/…</code>, <code>~/…</code>, quotes, commas, tabs, spaces, or CSV):</label>
            <textarea id="pathListText" class="dp-input font-mono-tech text-fs11" rows="4" spellcheck="false" data-f="pathtext" placeholder="/data/study/sub-01/anat/sub-01_T1w.nii.gz&#10;workstation:/data/study/sub-02_T1w.mnc">${escapeHtml(pathUI.text)}</textarea>
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" class="dp-btn dp-btn-primary py-0" data-f="pathgo">Add these files</button>
              <button type="button" class="dp-btn py-0" data-f="pathgoopen" title="Add the pasted files and immediately open them in MARVIN">Add &amp; Open</button>
              <label class="dp-btn py-0" title="A text or csv file with the paths (as written by ls, find or a spreadsheet)">Read a .txt / .csv…<input type="file" accept=".txt,.csv,.tsv,text/plain,text/csv" data-f="pathfile" class="hidden"/></label>
              <input type="file" multiple data-f="pathnamefiles" class="hidden" aria-hidden="true" tabindex="-1"/>
              <span class="text-slate-400" data-pathlist-info>${escapeHtml(pathUI.info)}</span>
            </div>${launcherPathLineHtml()}${againHtml}${pendHtml}${pathDetailsHtml(dirPicker)}
          </div>`;
      }
