      /*************************************************************************
       * 14. ANNOTATION HISTORY: journal of every edit, versions, auto-backup
       *************************************************************************/
      // How segmentations are kept safe (one "project" per segmentation):
      //  * MARVIN opens scans as a VIEWER. A segmentation exists only after "New
      //    segmentation" (name, file format, folder, autosave interval). It lives on the
      //    voxel grid of the view-grid volume and is written with that volume's header.
      //  * Journal (write-ahead log): every committed edit, undo and redo is written to
      //    IndexedDB right away as a compact gzipped diff (voxel indices + values).
      //  * Versions: a full label snapshot (.labels.nii.gz) every N minutes (1-30, default
      //    10) while there are unsaved edits, on Ctrl/Cmd+S (named) and when the
      //    segmentation or the scan is closed. Each has a CRC-32 and SHA-256 checksum.
      //  * Project folder (Chrome / Edge): <scan folder>/<name>/ holds the current labels
      //    (<name>.nii.gz, .nii, .mnc or .mnc.gz), the colour table, versions/,
      //    transforms/, resampled/, history.jsonl and project.json as ordinary files.
      //    Safari / iPad / Firefox: browser storage plus "Save project (ZIP)".
      //  * Restore: any version, or any edit in the journal window (nearest version +
      //    journal replay). A restore is itself an undoable, journaled edit.
      //  * Retention: all named versions, the first version and the newest 48 autosaves.
      //  * The scan is recognised by a content fingerprint (grid + 4096 voxel values),
      //    the same in full-precision and 8-bit loading.
      const History = (() => {
        const DB_NAME = "mni-displaypad-history";
        let autosaveMinGlobal = 10; // minutes between automatic versions (1-30, a setting)
        const sessionEvents = []; // events before a segmentation exists (layers, transforms)
        const KEEP_AUTOSAVES = 48;
        const JOURNAL_SNAPSHOT_BYTES = 96 * 1048576;
        const STORES = ["projects", "versions", "journal", "settings"];
        const FOLDER_SUPPORTED = typeof window.showDirectoryPicker === "function";

        let db = null;
        let storage = "starting"; // starting | idb | memory
        let ready = null;
        let project = null;
        let releaseLock = null;
        let decision = null; // pending "restore or new" choice for a re-opened scan
        let dirtyOps = 0;
        let journalBytesSince = 0;
        let pendingWrites = 0;
        let writeChain = Promise.resolve();
        let snapshotPromise = null;
        let lastError = null;
        let persisted = null;
        let metaTimer = 0;
        let historyLines = [];
        let modalView = { journal: 80 };
        const folder = { handle: null, launcherDir: "", launcherSub: "", state: FOLDER_SUPPORTED ? "none" : "unsupported", error: "", mayCreate: null }; // state: none | ok | permission | missing | error | unsupported
        const mem = Object.fromEntries(STORES.map((s) => [s, new Map()]));

        // ---------- small utilities ----------
        const CRC_TABLE = (() => {
          const t = new Uint32Array(256);
          for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            t[n] = c >>> 0;
          }
          return t;
        })();
        function crc32(u8, crc = 0) {
          let c = ~crc >>> 0;
          for (let n = 0; n < u8.length; n++) c = CRC_TABLE[(c ^ u8[n]) & 255] ^ (c >>> 8);
          return ~c >>> 0;
        }
        async function sha256Hex(u8) {
          try {
            if (!crypto || !crypto.subtle) return "";
            const d = await crypto.subtle.digest("SHA-256", u8);
            return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
          } catch (e) {
            return "";
          }
        }
        function fnv(str, seed) {
          let h = seed >>> 0;
          for (let n = 0; n < str.length; n++) {
            h ^= str.charCodeAt(n);
            h = Math.imul(h, 16777619) >>> 0;
          }
          return h.toString(16).padStart(8, "0");
        }
        const pad = (n, w) => String(n).padStart(w, "0");
        const pid = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
        const vid = (p, num) => `${p}|v${pad(num, 6)}`;
        const jid = (p, seq) => `${p}|j${pad(seq, 10)}`;
        function stamp(t) {
          const d = new Date(t);
          return `${d.getFullYear()}${pad(d.getMonth() + 1, 2)}${pad(d.getDate(), 2)}-${pad(d.getHours(), 2)}${pad(
            d.getMinutes(),
            2,
          )}${pad(d.getSeconds(), 2)}`;
        }
        function when(t) {
          if (!t) return "—";
          const d = new Date(t),
            now = new Date();
          const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          return d.toDateString() === now.toDateString()
            ? time
            : `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${time}`;
        }
        const slug = (s) =>
          String(s || "scan")
            .replace(/\.(nii|mnc|img|hdr)(\.gz)?$/i, "")
            .replace(/[^\w.-]+/g, "_")
            .slice(0, 60) || "scan";
        async function toBytes(x) {
          if (x instanceof Uint8Array) return x;
          if (x instanceof ArrayBuffer) return new Uint8Array(x);
          if (ArrayBuffer.isView(x)) return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
          return new Uint8Array(await x.arrayBuffer());
        }
        async function gzipBlob(blob) {
          if (typeof CompressionStream !== "undefined" && blob.stream) {
            try {
              return await new Response(blob.stream().pipeThrough(new CompressionStream("gzip"))).blob();
            } catch (e) {}
          }
          if (typeof pako !== "undefined") return new Blob([pako.gzip(await toBytes(blob))]);
          return blob; // stored uncompressed; readers detect gzip by its magic bytes
        }
        async function gunzipAny(data) {
          const u8 = await toBytes(data);
          if (!(u8[0] === 0x1f && u8[1] === 0x8b)) return u8;
          if (typeof DecompressionStream !== "undefined") {
            try {
              const out = await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
              return new Uint8Array(out);
            } catch (e) {
              if (typeof pako === "undefined") throw e;
            }
          }
          return pako.ungzip(u8);
        }

        // ---------- storage: IndexedDB, or memory when the browser blocks it ----------
        function openDB() {
          return new Promise((resolve, reject) => {
            if (typeof indexedDB === "undefined" || !indexedDB) return reject(new Error("IndexedDB unavailable"));
            const timer = setTimeout(() => reject(new Error("IndexedDB did not answer")), 5000);
            let req;
            try {
              req = indexedDB.open(DB_NAME, 1);
            } catch (e) {
              clearTimeout(timer);
              return reject(e);
            }
            req.onupgradeneeded = () => {
              const d = req.result;
              for (const s of STORES) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: "id" });
            };
            req.onsuccess = () => {
              clearTimeout(timer);
              const d = req.result;
              d.onversionchange = () => d.close();
              resolve(d);
            };
            req.onerror = () => {
              clearTimeout(timer);
              reject(req.error || new Error("IndexedDB error"));
            };
            req.onblocked = () => {
              clearTimeout(timer);
              reject(new Error("IndexedDB is blocked by another tab"));
            };
          });
        }
        function txDone(t) {
          return new Promise((res, rej) => {
            t.oncomplete = () => res();
            t.onerror = () => rej(t.error || new Error("storage error"));
            t.onabort = () => rej(t.error || new Error("storage write aborted"));
          });
        }
        async function sPut(store, rec) {
          if (!db) return void mem[store].set(rec.id, rec);
          const t = db.transaction(store, "readwrite");
          t.objectStore(store).put(rec);
          await txDone(t);
        }
        async function sGet(store, id) {
          if (!db) return mem[store].get(id) || null;
          const t = db.transaction(store, "readonly");
          const req = t.objectStore(store).get(id);
          await txDone(t);
          return req.result || null;
        }
        async function sDel(store, id) {
          if (!db) return void mem[store].delete(id);
          const t = db.transaction(store, "readwrite");
          t.objectStore(store).delete(id);
          await txDone(t);
        }
        async function sRange(store, lo, hi, { limit = 0, reverse = false } = {}) {
          if (!db) {
            const rows = [...mem[store].values()].filter((r) => r.id >= lo && r.id <= hi);
            rows.sort((a, b) => (a.id < b.id ? -1 : 1));
            if (reverse) rows.reverse();
            return limit ? rows.slice(0, limit) : rows;
          }
          const t = db.transaction(store, "readonly");
          const out = [];
          const req = t.objectStore(store).openCursor(IDBKeyRange.bound(lo, hi), reverse ? "prev" : "next");
          req.onsuccess = () => {
            const c = req.result;
            if (!c || (limit && out.length >= limit)) return;
            out.push(c.value);
            c.continue();
          };
          await txDone(t);
          return out;
        }
        async function sDelRange(store, lo, hi) {
          if (!db) {
            for (const id of [...mem[store].keys()]) if (id >= lo && id <= hi) mem[store].delete(id);
            return;
          }
          const t = db.transaction(store, "readwrite");
          t.objectStore(store).delete(IDBKeyRange.bound(lo, hi));
          await txDone(t);
        }
        const allProjects = () => sRange("projects", "", "￿");
        const listVersions = (p) => sRange("versions", vid(p, 0), vid(p, 999999));
        async function putWithData(store, rec, data) {
          rec.data = data;
          try {
            await sPut(store, rec);
          } catch (err) {
            if (err && err.name === "DataCloneError" && data instanceof Blob) {
              rec.data = await data.arrayBuffer(); // older Safari cannot store Blobs
              await sPut(store, rec);
            } else throw err;
          }
        }
        function queueWrite(fn) {
          pendingWrites++;
          updateStatusChip();
          const run = writeChain.then(fn);
          writeChain = run
            .catch((err) => reportError(err))
            .finally(() => {
              pendingWrites--;
              updateStatusChip();
            });
          return run;
        }
        function reportError(err) {
          console.error("History:", err);
          const quota = err && (err.name === "QuotaExceededError" || /quota/i.test(err.message || ""));
          const msg = quota
            ? "Browser storage is full: export a ZIP and delete old projects (Versions window)"
            : `Backup error: ${(err && err.message) || err}`;
          if (!lastError || lastError.message !== msg) showToast(msg);
          lastError = new Error(msg);
          updateStatusChip();
        }

        // ---------- edit diffs: DPJ1 binary records (gzipped in the journal) ----------
        // Header (32 bytes, little-endian): "DPJ1", version, form (0 list, 1 mask), n,
        // value bytes (0 = one constant value), constant, voxel count. Then the voxel
        // list as index deltas (u32) or a bitmask, then n values (u16 / u32).
        function encodeOp(e, which, o = ORIENT_NONE) {
          if (!o.identity) return encodeOpNative(e, which, o);
          const N = TOTAL_VOXELS,
            n = e.n;
          const vals = which === "old" ? e.old : e.nw;
          const cst = which === "old" ? e.oldConst : e.newConst;
          const vb = vals ? (e.maxVal > 65535 ? 4 : 2) : 0;
          const idxBytes = e.form === "mask" ? e.mask.byteLength : n * 4;
          const valOff = 32 + ((idxBytes + 3) & ~3);
          const out = new Uint8Array(valOff + n * vb);
          const dv = new DataView(out.buffer);
          out.set([68, 80, 74, 49]);
          dv.setUint32(4, 1, true);
          dv.setUint32(8, e.form === "mask" ? 1 : 0, true);
          dv.setUint32(12, n, true);
          dv.setUint32(16, vb, true);
          dv.setUint32(20, cst == null ? 0 : cst, true);
          dv.setUint32(24, N, true);
          if (e.form === "mask") out.set(e.mask, 32);
          else {
            const d = new Uint32Array(out.buffer, 32, n);
            let prev = 0,
              q = 0;
            for (const c of e.idx)
              for (let p = 0; p < c.length; p++) {
                d[q++] = (c[p] - prev) >>> 0;
                prev = c[p];
              }
          }
          if (vb) {
            const V = vb === 4 ? new Uint32Array(out.buffer, valOff, n) : new Uint16Array(out.buffer, valOff, n);
            if (e.form === "mask") V.set(vals);
            else {
              let q = 0;
              for (const c of vals) {
                V.set(c, q);
                q += c.length;
              }
            }
          }
          return out;
        }
        // The same record with the voxel indices in the file's voxel order (list form)
        function encodeOpNative(e, which, o) {
          const N = TOTAL_VOXELS,
            n = e.n;
          const vals = which === "old" ? e.old : e.nw;
          const cst = which === "old" ? e.oldConst : e.newConst;
          const vb = vals ? (e.maxVal > 65535 ? 4 : 2) : 0;
          const valOff = 32 + n * 4;
          const out = new Uint8Array(valOff + n * vb);
          const dv = new DataView(out.buffer);
          out.set([68, 80, 74, 49]);
          dv.setUint32(4, 1, true);
          dv.setUint32(8, 0, true);
          dv.setUint32(12, n, true);
          dv.setUint32(16, vb, true);
          dv.setUint32(20, cst == null ? 0 : cst, true);
          dv.setUint32(24, N, true);
          const d = new Uint32Array(out.buffer, 32, n);
          let prev = 0,
            q = 0;
          const put = (v) => {
            const u = orientNativeIndex(o, v);
            d[q++] = (u - prev) >>> 0;
            prev = u;
          };
          if (e.form === "mask") forEachSetBit(e.mask, (v) => put(v));
          else for (const c of e.idx) for (let k = 0; k < c.length; k++) put(c[k]);
          if (vb) {
            const V = vb === 4 ? new Uint32Array(out.buffer, valOff, n) : new Uint16Array(out.buffer, valOff, n);
            if (e.form === "mask") V.set(vals);
            else {
              let k = 0;
              for (const c of vals) {
                V.set(c, k);
                k += c.length;
              }
            }
          }
          return out;
        }
        // Apply a DPJ1 record to `target` (any integer typed array of the grid size).
        // Records hold voxel indices in the reference file's voxel order (as v4.0 wrote
        // them); `o` (orientFor of the project grid) maps them to the memory order.
        function applyOpBytes(u8, target, o = ORIENT_NONE) {
          if (u8.byteOffset % 4) u8 = u8.slice();
          const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
          if (dv.getUint32(0, true) !== 0x314a5044) throw new Error("Damaged journal record");
          const form = dv.getUint32(8, true),
            n = dv.getUint32(12, true),
            vb = dv.getUint32(16, true),
            cst = dv.getUint32(20, true),
            N = dv.getUint32(24, true);
          if (N !== target.length) throw new Error("Journal record is for a different grid");
          const idxBytes = form ? (N + 7) >>> 3 : n * 4;
          const valOff = 32 + ((idxBytes + 3) & ~3);
          if (u8.byteLength < valOff + n * vb) throw new Error("Truncated journal record");
          const V = vb === 4 ? new Uint32Array(u8.buffer, u8.byteOffset + valOff, n) : vb === 2 ? new Uint16Array(u8.buffer, u8.byteOffset + valOff, n) : null;
          const id = o.identity;
          if (form) {
            const mask = u8.subarray(32, 32 + idxBytes);
            if (V) forEachSetBit(mask, (v, q) => (target[id ? v : orientCanonIndex(o, v)] = V[q]));
            else forEachSetBit(mask, (v) => (target[id ? v : orientCanonIndex(o, v)] = cst));
          } else {
            const d = new Uint32Array(u8.buffer, u8.byteOffset + 32, n);
            let v = 0;
            for (let q = 0; q < n; q++) {
              v = (v + d[q]) >>> 0;
              target[id ? v : orientCanonIndex(o, v)] = V ? V[q] : cst;
            }
          }
          return n;
        }
        // Orientation of a project's grid (its dims / affine are the file's, see orientFor)
        function projOrient(p) {
          return p && Array.isArray(p.dims) && Array.isArray(p.affine) ? orientFor(p.dims, p.affine) : ORIENT_NONE;
        }


        // ---------- small helpers ----------
        function clampMin(m) {
          return Math.max(1, Math.min(30, Math.round(Number(m) || 10)));
        }
        function autosaveMs() {
          return clampMin((project && project.autosaveMin) || autosaveMinGlobal) * 60000;
        }
        // Path inside the chosen folder: <folder>/<name>/... or the folder itself
        const fbase = (p) => (p.folderSub != null ? p.folderSub : p.folderName || "");
        const fpath = (p, rel) => [fbase(p), rel].filter(Boolean).join("/");
        function segFormatParts(fmt) {
          const f = fmt || "nii.gz";
          return { format: f.startsWith("mnc") ? "mnc" : "nii", gzip: f.endsWith(".gz"), ext: f };
        }
        function segSpecFor(p, arr) {
          const o = projOrient(p);
          return labelSpec(arr, {
            dims: o.identity ? p.dims : o.dims,
            A: o.identity ? p.affine : o.A,
            orient: o,
            geom: p.niftiGeom || null,
            descrip: `MARVIN labels ${p.name || ""}`.slice(0, 79),
            history: `segmentation "${p.name || ""}" of ${p.filename} (MARVIN ${APP_VERSION})`,
          });
        }
        function segFileOf(p) {
          return p.segFile || `${slug(p.name || p.filename)}_labels.${segFormatParts(p.segFormat).ext}`;
        }
        function lutFileOf(p) {
          return p.lutFile || `${slug(p.name || p.filename)}.lut.txt`;
        }
        // v5.0d (stage D, WP1b): a label file's record has the optional key "host": the file number (place
        // in the Files list, #1 = layers[0]) of the volume it sits on in Register (24_register.js
        // labelHost). No key when it sits on none. 5.0c reads such a record and ignores the key.
        function layerRecords() {
          return layers.map((L) => {
            const rec = {
              name: L.name,
              file: L.fileName,
              kind: L.kind,
              dims: L.dims,
              fingerprint: L.fingerprint || "",
              viewGrid: L === anchorLayer,
              compact: !!L.compact,
              transform: L.T.map((r) => r.slice()),
              source: L.xfm.source || "",
            };
            const host = L.kind === "labels" && typeof labelHost === "function" ? labelHost(L) : null;
            if (host) rec.host = layers.indexOf(host) + 1;
            return rec;
          });
        }
        // Event log: transforms, layers, resampling, settings (also before a segmentation exists)
        function logEvent(obj) {
          const e = { time: new Date().toISOString(), ...obj };
          if (project) {
            e.seq = project.head.seq;
            (project.events || (project.events = [])).push(e);
            if (project.events.length > 5000) project.events.splice(0, project.events.length - 5000);
            addHistoryLine(e);
            saveProjectMetaSoon();
          } else {
            sessionEvents.push(e);
            if (sessionEvents.length > 500) sessionEvents.shift();
          }
        }

        // ---------- projects ----------
        function keyOfFingerprint(fp) {
          return fnv(fp, 2166136261) + fnv(fp, 0x9e3779b9);
        }
        // Project key of a volume: its content fingerprint (grid + 4096 file values)
        function workspaceKey(L = anchorLayer) {
          if (L && L.fingerprint) return keyOfFingerprint(`v4|${L.fingerprint}`);
          const m = state.volumeMeta;
          const N = TOTAL_VOXELS;
          let sample = "";
          for (let s = 0; s < 4096; s++) sample += Math.round(volumeT1[Math.floor((s * N) / 4096)] * volumeScale * 10) + ",";
          const text = [m.dims.join("x"), m.affine4x4.flat().map((v) => (+v).toFixed(4)).join(","), realRange.T1.map((v) => (+v).toPrecision(6)).join(","), sample].join("|");
          return keyOfFingerprint(text);
        }
        function hasWork(p) {
          return p && (p.head.seq > 0 || p.nextVersion > 2);
        }
        function sameGeometry(p) {
          if (!p || !Array.isArray(p.dims) || !Array.isArray(p.affine)) return false;
          const o = projOrient(p);
          const d = o.identity ? p.dims : o.dims,
            A = o.identity ? p.affine : o.A;
          if (d.join() !== [NX, NY, NZ].join()) return false;
          const a = state.volumeMeta.affine4x4;
          return A.every((row, r) => row.every((v, c) => Math.abs(v - a[r][c]) < 1e-3));
        }
        function projectRecord(p) {
          if (p === project) {
            p.labelTable = labelTableToJSON();
            p.quickBar = { ids: [...state.quickBar.ids], visible: state.quickBar.visible };
            p.tags = state.tagMarkers.map((t) => ({ name: t.name, ijk: orientNativeVoxel(projOrient(p), t.ijk), color: t.color }));
            p.paintLabelID = state.paintLabelID;
            p.layers = layerRecords();
          }
          p.updated = Date.now();
          return p;
        }
        function saveProjectMetaSoon() {
          if (!project || metaTimer) return;
          metaTimer = setTimeout(() => {
            metaTimer = 0;
            if (project) {
              const p = project;
              queueWrite(() => sPut("projects", projectRecord(p)));
            }
          }, 1500);
        }
        // v5.0: after a change of the drawing order (Files drag) the project record and
        // project.json are written at once, so the list, the views and the file agree
        let orderTimer = 0;
        function writeProjectJsonSoon() {
          if (!project) return Promise.resolve(false);
          clearTimeout(orderTimer);
          return new Promise((resolve) => {
            orderTimer = setTimeout(async () => {
              orderTimer = 0;
              const p = project;
              if (!p) return resolve(false);
              await queueWrite(() => sPut("projects", projectRecord(p)));
              await folderOp(() => folderWrite(fpath(p, "project.json"), projectJson(projectRecord(p))));
              resolve(folder.state === "ok");
            }, 300);
          });
        }
        // The drawing order kept in a project: layers are put in its order (bottom to top);
        // files the project does not list keep their place above them
        function applyProjectOrder(p) {
          if (!Array.isArray(p.layers) || p.layers.length < 2) return false;
          const rank = new Map();
          p.layers.forEach((rec, n) => rank.set(rec.fingerprint || `name:${rec.name}`, n));
          const keyOf = (L) => (L.fingerprint && rank.has(L.fingerprint) ? L.fingerprint : `name:${L.name}`);
          const known = layers.filter((L) => rank.has(keyOf(L)));
          if (known.length < 2) return false;
          const sorted = [...known].sort((a, b) => rank.get(keyOf(a)) - rank.get(keyOf(b)));
          if (sorted.every((L, n) => L === known[n])) return false;
          let k = 0;
          const next = layers.map((L) => (rank.has(keyOf(L)) ? sorted[k++] : L));
          layers.splice(0, layers.length, ...next);
          markViewsDirty();
          // v5.0d: the Register columns stand in the order of the Files list (24_register.js)
          if (typeof regFilesChanged === "function") regFilesChanged();
          return true;
        }
        // v5.0d (stage D, WP1b): the hosts kept in a project. For each label-file record with a "host"
        // number, the label file and the volume of record number `host` (p.layers[host - 1]) are found
        // among the open files (by fingerprint, else by name, as applyProjectOrder does), and the label
        // file is put on that volume. A record without the key, or whose files are not open, leaves the
        // host the rule gave (24_register.js labelHostOf). Returns the number of label files changed.
        function applyProjectHosts(p) {
          if (!Array.isArray(p.layers) || typeof labelHost !== "function") return 0;
          const find = (rec, kind) => {
            if (!rec || typeof rec !== "object") return null;
            return layers.find((x) => x.kind === kind && rec.fingerprint && x.fingerprint === rec.fingerprint) || layers.find((x) => x.kind === kind && x.name === rec.name) || null;
          };
          let n = 0;
          for (const rec of p.layers) {
            if (!rec || rec.kind !== "labels" || !Number.isInteger(rec.host) || rec.host < 1 || rec.host > p.layers.length) continue;
            const lab = find(rec, "labels");
            const host = find(p.layers[rec.host - 1], "volume");
            if (!lab || !host || labelHost(lab) === host) continue;
            lab.hostId = host.id;
            n++;
          }
          if (n) {
            markViewsDirty();
            if (typeof renderLayersPanelSoon === "function") renderLayersPanelSoon();
            // the hosts are part of the Register columns' signature (regSig): their heads are built again
            if (typeof regFilesChanged === "function") regFilesChanged();
          }
          return n;
        }
        // Projects with work, newest first (start screen)
        async function recentProjects(n = 5) {
          await ready;
          const all = (await allProjects()).filter(hasWork).sort((a, b) => b.updated - a.updated);
          return all.slice(0, n).map((p) => ({ id: p.id, name: p.name || "", filename: p.filename, head: { seq: p.head.seq }, updated: p.updated }));
        }
        function acquireLock(id) {
          if (!navigator.locks || !navigator.locks.request) return Promise.resolve(() => {});
          return new Promise((resolve) => {
            navigator.locks
              .request(`mni-displaypad:${id}`, { ifAvailable: true }, (lock) => {
                if (!lock) return resolve(null);
                return new Promise((release) => resolve(release));
              })
              .catch(() => resolve(() => {}));
          });
        }
        function closeProject() {
          if (releaseLock) releaseLock();
          releaseLock = null;
          project = null;
          dirtyOps = 0;
          journalBytesSince = 0;
          historyLines = [];
          folder.handle = null;
          folder.launcherDir = "";
          folder.launcherSub = "";
          folder.state = FOLDER_SUPPORTED ? "none" : "unsupported";
          folder.error = "";
          folder.mayCreate = null;
          paths.project = "";
        }
        // A new segmentation on the view grid. o: { name, format, autosaveMin, folderHandle,
        // folderSelf, initial (label array or null), initialName }
        async function createSegmentationProject(o = {}) {
          await ready;
          if (!anchorLayer || isDemo) throw new Error("Open a scan first");
          if (project) await closeSegmentation({ quiet: true });
          const m = state.volumeMeta;
          const id = pid();
          const name = String(o.name || "segmentation").trim().slice(0, 100) || "segmentation";
          const fmt = ["nii.gz", "nii", "mnc", "mnc.gz"].includes(o.format) ? o.format : "nii.gz";
          const p = {
            id,
            key: workspaceKey(),
            name,
            filename: anchorLayer.fileName || m.filename || "scan",
            format: m.format || "",
            segFormat: fmt,
            segFile: `${slug(name)}.${fmt}`,
            lutFile: `${slug(name)}.lut.txt`,
            ...(({ dims, A }) => ({ dims, affine: A.map((r) => [...r]) }))(fileGridOf(anchorLayer)),
            sformCode: m.sformCode || 2,
            niftiGeom: anchorLayer.meta.niftiGeom || null,
            fingerprint: anchorLayer.fingerprint || "",
            created: Date.now(),
            updated: Date.now(),
            head: { seq: 0 },
            nextVersion: 1,
            journalFrom: 1,
            lastSnapshotTime: 0,
            lastSnapshotSeq: 0,
            folderName: slug(name),
            folderSub: null,
            autosaveMin: clampMin(o.autosaveMin || autosaveMinGlobal),
            app: APP_VERSION,
            events: sessionEvents.splice(0).slice(-500),
            startedFrom: o.initialName || "",
          };
          labelVolume = o.initial && o.initial.length === TOTAL_VOXELS ? o.initial : new Uint8Array(TOTAL_VOXELS);
          checkViewFrame(); // the views now follow the segmented volume
          labelCountsStale = true;
          labelCountsCache = null;
          state.undoStack = [];
          state.redoStack = [];
          state.undoBytes = 0;
          updateUndoBadge();
          releaseLock = (await acquireLock(id)) || (() => {});
          project = p;
          // events logged while the lock was awaited (a transform's delayed entry) belong here too
          if (sessionEvents.length) p.events.push(...sessionEvents.splice(0));
          folder.mayCreate = id; // the new project's folder is created by its first version
          if (o.folderHandle) await setFolder(o.folderHandle, !!o.folderSelf);
          else if (typeof launcherUI === "object" && launcherUI.state === "on" && launcherUI.history && typeof launcherHistoryProbe === "function") {
            // MARVIN 1.4: when connected to marvin_open.py, automatically probe and enable on-disk
            // segmentation history in the scan's folder (or first --root) without a Chrome folder picker.
            const prefDir =
              (typeof safeSaveParentDir === "function" && anchorLayer && anchorLayer.givenPath && safeSaveParentDir(anchorLayer.givenPath)) ||
              (launcherUI.roots && launcherUI.roots[0]) ||
              "";
            if (prefDir) {
              const probe = await launcherHistoryProbe(prefDir);
              if (probe && probe.ok && probe.writable) {
                folder.launcherDir = probe.dir || prefDir;
                folder.launcherSub = `${slug(name)}_marvin_seg`;
                folder.state = "ok";
                folder.error = "";
                paths.project = joinPath(folder.launcherDir, folder.launcherSub);
              } else {
                folder.state = "error";
                folder.error = (probe && probe.reason) || `Folder is not writable: ${prefDir}`;
              }
            }
          }
          await refreshPaths();
          // what happened before the segmentation existed (layers opened, transforms) opens its history.jsonl
          for (const e of p.events) addHistoryLine(e);
          logEvent({
            type: "segmentation-created",
            name,
            file: p.segFile,
            reference: p.filename,
            dims: p.dims,
            startedFrom: p.startedFrom || "empty",
            autosaveMinutes: p.autosaveMin,
            folder: folderInfo().path || "browser storage",
          });
          await queueWrite(() => sPut("projects", projectRecord(p)));
          await snapshot("initial", o.initialName ? `Started from ${o.initialName}` : "New segmentation");
          if (persisted === false && navigator.storage && navigator.storage.persist) {
            try {
              persisted = await navigator.storage.persist();
            } catch (e) {}
          }
          markViewsDirty(true);
          updateStatusChip();
          return p;
        }
        // Saves and closes the segmentation; the app is a viewer again
        async function closeSegmentation({ quiet = false } = {}) {
          await ready;
          if (project) {
            const p = project;
            try {
              if (edit.active) commitEdit();
              if (dirtyOps > 0) await snapshot("auto", "Closed the segmentation");
              await writeChain;
              logEvent({ type: "segmentation-closed", name: p.name, edits: p.head.seq });
              await queueWrite(() => sPut("projects", projectRecord(p)));
              await flushHistoryLines();
            } catch (err) {
              reportError(err);
            }
            closeProject();
            if (!quiet) showToast(`Segmentation "${p.name || p.filename}" saved and closed. It is offered again when you open this scan.`);
          }
          if (!isDemo) {
            if (edit.active) abortEdit();
            labelVolume = null;
            checkViewFrame(); // back to the world-fixed frame
            state.undoStack = [];
            state.redoStack = [];
            state.undoBytes = 0;
            updateUndoBadge();
            labelCountsStale = true;
            labelCountsCache = null;
            disposeLabelMeshes();
            markViewsDirty(true);
          }
          updateStatusChip();
          renderLayersPanelSoon();
          if (isModalOpen("historyModal")) renderModal();
        }
        async function deleteProjectData(id) {
          await sDelRange("versions", vid(id, 0), vid(id, 999999));
          await sDelRange("journal", jid(id, 0), jid(id, 9999999999));
          await sDel("projects", id);
        }

        // A new scan: the app is a viewer; saved segmentations of this scan are offered
        async function openProjectForWorkspace() {
          await ready;
          closeProject();
          hideBanner();
          decision = null;
          if (isDemo) return updateStatusChip();
          try {
            await offerProjectsFor(anchorLayer);
          } catch (err) {
            reportError(err);
          }
          updateStatusChip();
        }
        async function matchingProjects(L) {
          if (!L) return [];
          const key = workspaceKey(L);
          return (await allProjects()).filter((p) => p.key === key).sort((a, b) => b.updated - a.updated);
        }
        async function offerProjectsFor(L) {
          if (project || decision || !L) return;
          const list = await matchingProjects(L);
          if (!list.length) return;
          decision = { prev: list[0], list, layer: L };
          showDecisionBanner();
        }
        // Called for every volume added as a layer (the saved segmentation may be on its grid)
        async function checkLayerForProjects(L) {
          await ready;
          if (isDemo || project || !L) return;
          try {
            await offerProjectsFor(L);
          } catch (err) {
            reportError(err);
          }
          updateStatusChip();
        }
        function showDecisionBanner() {
          const b = document.getElementById("recoveryBanner");
          const d = decision;
          if (!b || !d) return;
          const p = d.prev;
          b.innerHTML = `<span><b>${d.layer && d.layer !== anchorLayer ? `${escapeHtml(fileTag(d.layer))} has` : "This scan has"} a saved segmentation:</b>
            "${escapeHtml(p.name || p.filename)}" · ${p.head.seq.toLocaleString()} edits · last change ${escapeHtml(when(p.updated))}${d.list.length > 1 ? ` · ${d.list.length - 1} more in Versions` : ""}.</span>
            <span class="flex gap-2 shrink-0">
              <button type="button" class="dp-btn dp-btn-primary" data-act="b-continue">Continue it</button>
              <button type="button" class="dp-btn" data-act="b-versions">Versions…</button>
              <button type="button" class="dp-btn" data-act="b-x" title="Keep viewing; the segmentation stays saved">Not now</button></span>`;
          b.onclick = (e) => {
            const a = e.target.closest("[data-act]");
            if (!a) return;
            if (a.dataset.act === "b-continue") resolveDecision("restore", p.id);
            else if (a.dataset.act === "b-versions") openModalView();
            else {
              decision = null;
              hideBanner();
              updateStatusChip();
            }
          };
          b.classList.remove("hidden");
        }
        async function resolveDecision(choice, id = null) {
          const d = decision;
          decision = null;
          hideBanner();
          if (choice !== "restore") {
            updateStatusChip();
            if (isModalOpen("historyModal")) renderModal();
            return;
          }
          const p = (id && (await sGet("projects", id))) || (d && d.prev);
          if (p) await continueProject(p, d && d.layer);
        }
        // Re-applies the layer transforms saved with a project (layers found by fingerprint)
        function applyProjectTransforms(p) {
          if (!Array.isArray(p.layers)) return 0;
          let n = 0;
          for (const rec of p.layers) {
            if (!rec.fingerprint || !rec.transform || !m4Valid(rec.transform)) continue;
            const L = layers.find((x) => x.fingerprint === rec.fingerprint);
            if (!L || m4Close(L.T, rec.transform, 1e-9)) continue;
            // a step of the record (27_record.js): Undo brings back the position from before the restore
            recPush("xfm", "restored with the project", L);
            L.xfm.lastWhat = null;
            L.xfm.T0 = m4Copy(rec.transform);
            L.xfm.p = xfmParamsIdentity();
            L.xfm.source = rec.source ? `${rec.source} (restored with the project)` : "restored with the project";
            n++;
          }
          if (n) {
            updateLayerMatrices();
            markViewsDirty();
          }
          return n;
        }
        // Opens a saved segmentation on the current scan (its grid becomes the view grid)
        async function continueProject(p, L = null) {
          await ready;
          if (project && project.id === p.id) return;
          try {
            const target = L || layers.find((x) => x.kind === "volume" && workspaceKey(x) === p.key) || null;
            if (project || (labelVolume && !isDemo)) await closeSegmentation({ quiet: true });
            if (target && target !== anchorLayer) setAnchorLayer(target);
            if (!sameGeometry(p)) throw new Error(`it needs the grid ${p.dims.join("×")} of ${p.filename}`);
            showToast(`Opening the segmentation "${p.name || p.filename}"…`);
            await writeChain;
            const { labels, base } = await reconstruct(p, p.head.seq);
            releaseLock = (await acquireLock(p.id)) || (() => {});
            project = p;
            if (!p.events) p.events = [];
            writeLabelsDirect(labels);
            if (Array.isArray(p.labelTable) && p.labelTable.length) resetLabelTable(p.labelTable, true);
            if (p.quickBar && Array.isArray(p.quickBar.ids)) state.quickBar = { ids: [...p.quickBar.ids], visible: p.quickBar.visible || 8 };
            if (p.paintLabelID) state.paintLabelID = p.paintLabelID;
            if (Array.isArray(p.tags) && p.tags.length) {
              // the steps of the old tag points no longer apply to this list (27_record.js)
              recForgetArea("tags");
              state.tagMarkers = p.tags.map((t, k) => ({ id: k + 1, name: t.name, ijk: orientCanonVoxel(projOrient(p), t.ijk), color: t.color }));
              rebuild3DTagMarkers();
              renderObjectDrawerList();
            }
            labelTableChanged();
            const nx = applyProjectTransforms(p);
            if (applyProjectOrder(p) && typeof renderLayersPanelSoon === "function") renderLayersPanelSoon();
            // v5.0d (WP1b): the label files back on the volumes the project names (after the order)
            applyProjectHosts(p);
            await loadFolderFor(p);
            await verifyFolder();
            if (folder.handle && !(await refreshPaths()) && folder.state !== "missing") {
              await askLocation(folder.handle);
              await refreshPaths();
            }
            // events since the scan was opened (layers, transforms) join the project's log
            for (const e of sessionEvents.splice(0)) {
              e.seq = p.head.seq;
              p.events.push(e);
              addHistoryLine(e);
            }
            dirtyOps = p.head.seq - base.seq;
            state.showLabels = true;
            logEvent({ type: "segmentation-continued", name: p.name || p.filename, edits: p.head.seq, transformsRestored: nx });
            showToast(
              `Segmentation "${p.name || p.filename}" restored (${p.head.seq.toLocaleString()} edits, last change ${when(p.updated)})${nx ? `, ${nx} layer transform${nx > 1 ? "s" : ""}` : ""}${
                folder.state === "permission"
                  ? `. Reconnect its folder ${shownPath("", true)} in Versions.`
                  : folder.state === "ok"
                    ? `. Files: ${shownPath("", true)}`
                    : folder.state === "missing"
                      ? `. ${missingFolderText()}`
                      : ""
              }`,
            );
          } catch (err) {
            console.error(err);
            if (project === p) closeProject();
            showToast(`Could not open the segmentation: ${err.message}`);
          }
          renderLayersPanelSoon();
          if (isModalOpen("historyModal")) renderModal();
          updateStatusChip();
        }
        function modalClosed() {
          if (decision) resolveDecision("new"); // nothing is lost: the old project stays listed
        }
        function writeLabelsDirect(arr) {
          if (arr.length !== TOTAL_VOXELS) throw new Error("The saved labels have a different grid");
          labelVolume = arr; // already the smallest integer type that holds its IDs
          checkViewFrame();
          labelCountsStale = true;
          labelCountsCache = null;
          state.undoStack = [];
          state.redoStack = [];
          state.undoBytes = 0;
          updateUndoBadge();
          markViewsDirty(true);
        }
        async function beforeWorkspaceChange() {
          await ready;
          sessionEvents.length = 0;
          if (decision) {
            decision = null;
            hideBanner();
            closeModal("historyModal");
          }
          if (!project) return;
          try {
            if (edit.active) commitEdit();
            if (dirtyOps > 0) await snapshot("auto", "Before closing the scan");
            await writeChain;
            await flushHistoryLines();
          } catch (err) {
            reportError(err);
          }
          closeProject();
          updateStatusChip();
        }

        // ---------- journal ----------
        function addHistoryLine(obj) {
          if (folder.state === "ok") historyLines.push(JSON.stringify(obj));
        }
        function recordOp(entry, which, name) {
          if (!project) return;
          const p = project;
          const seq = ++p.head.seq;
          let bytes;
          try {
            bytes = encodeOp(entry, which, projOrient(p));
          } catch (err) {
            return reportError(err);
          }
          const rec = { id: jid(p.id, seq), project: p.id, seq, time: Date.now(), name, which, n: entry.n, bbox: entry.bbox };
          dirtyOps++;
          addHistoryLine({ type: "edit", seq, time: new Date(rec.time).toISOString(), name, voxels: entry.n, bbox: entry.bbox });
          queueWrite(async () => {
            const data = await gzipBlob(new Blob([bytes]));
            rec.bytes = data.size;
            journalBytesSince += data.size;
            await putWithData("journal", rec, data);
            if (journalBytesSince > JOURNAL_SNAPSHOT_BYTES && !snapshotPromise) snapshot("auto").catch(reportError);
          });
          saveProjectMetaSoon();
          updateStatusChip();
        }

        // ---------- versions ----------
        function versionFile(rec) {
          return `v${pad(rec.num, 4)}_${stamp(rec.time)}_${rec.kind}.labels.nii.gz`;
        }
        async function snapshot(kind = "auto", name = "") {
          if (!project) return null;
          while (snapshotPromise) {
            await snapshotPromise.catch(() => {});
            if (kind === "auto" && !dirtyOps) return null;
          }
          const run = (async () => {
            while (edit.active) await waitForEditIdle();
            const p = project;
            if (!p) return null;
            const seq = p.head.seq;
            const num = p.nextVersion++;
            const frozen = labelVolume.slice(); // fixed copy: edits may continue while files are written
            const counts = countLabelVoxels();
            let labelled = 0;
            counts.forEach((c) => (labelled += c));
            const opsSince = dirtyOps;
            dirtyOps = 0;
            journalBytesSince = 0;
            const time = Date.now();
            p.lastSnapshotTime = time;
            p.lastSnapshotSeq = seq;
            const data = await specToBlob(segSpecFor(p, frozen), "nii", true);
            const bytes = await toBytes(data);
            const rec = {
              id: vid(p.id, num),
              project: p.id,
              num,
              time,
              kind,
              name:
                name ||
                { auto: "Autosave", manual: "Checkpoint", initial: "New segmentation", restore: "Restore" }[kind] ||
                kind,
              seq,
              ops: opsSince,
              labelled,
              labels: counts.size,
              bytes: data.size,
              crc32: crc32(bytes),
              sha256: await sha256Hex(bytes),
              labelTable: labelTableToJSON(),
              dims: p.dims.slice(),
            };
            rec.file = versionFile(rec);
            await queueWrite(() => putWithData("versions", rec, data));
            await queueWrite(() => sPut("projects", projectRecord(p)));
            addHistoryLine({
              type: "version",
              version: num,
              kind,
              name: rec.name,
              seq,
              time: new Date(time).toISOString(),
              file: `versions/${rec.file}`,
              crc32: rec.crc32.toString(16).padStart(8, "0"),
              sha256: rec.sha256,
            });
            if (folder.state === "ok") {
              await mirrorVersion(p, rec, data, frozen);
              if (folder.state === "ok" && typeof historyWarnClear === "function") historyWarnClear(`seg:${p.id}`);
            } else if (!isDemo && typeof historyWarnPush === "function" && kind !== "initial") {
              // MARVIN 1.4 (2A): warn on EVERY failed/diskless segmentation checkpoint attempt!
              const why =
                folder.state === "missing"
                  ? `Project folder not found (${shownPath("", true)}).`
                  : folder.state === "permission"
                    ? "Project folder write permission needs reconnecting."
                    : folder.state === "error" && folder.error
                      ? folder.error
                      : folder.state === "unsupported"
                        ? "This browser cannot write project folders automatically (use marvin_open.py or export ZIP)."
                        : "No disk project folder is linked (stored in browser IndexedDB only).";
              historyWarnPush({
                key: `seg:${p.id}`,
                scope: "segmentation",
                title: `Segmentation "${p.name || p.filename}"`,
                reason: why,
                onChooseFolder: FOLDER_SUPPORTED ? () => chooseFolder() : null,
                onManualSave: () => exportZip(),
              });
            }
            await applyRetention(p);
            // 3D surfaces whose label changed are rebuilt with each version (setting; section 32)
            if (typeof meshesAfterVersion === "function") meshesAfterVersion();
            updateStatusChip();
            if (isModalOpen("historyModal")) renderModal();
            return rec;
          })();
          snapshotPromise = run;
          try {
            return await run;
          } finally {
            if (snapshotPromise === run) snapshotPromise = null;
          }
        }
        async function applyRetention(p) {
          const vs = await listVersions(p.id);
          const autos = vs.filter((v) => v.kind === "auto").sort((a, b) => b.num - a.num);
          const drop = autos.slice(KEEP_AUTOSAVES);
          for (const v of drop) {
            await sDel("versions", v.id);
            if (folder.state === "ok") await folderRemove(fpath(p, `versions/${v.file}`), fpath(p, `versions/${v.file}.json`));
          }
          const kept = vs.filter((v) => !drop.includes(v)).sort((a, b) => b.seq - a.seq);
          if (kept.length > KEEP_AUTOSAVES) {
            const cut = kept[KEEP_AUTOSAVES - 1].seq;
            if (cut >= p.journalFrom) {
              await sDelRange("journal", jid(p.id, 0), jid(p.id, cut));
              p.journalFrom = cut + 1;
            }
          }
        }
        async function readVersionLabels(v, p) {
          const bytes = await toBytes(v.data);
          if (v.crc32 != null && crc32(bytes) !== v.crc32) throw new Error(`Version v${v.num} is damaged (checksum mismatch)`);
          const { labels } = await readLabelsFromBlob(new Blob([bytes]), v.file || "version.nii.gz");
          if (labels.length !== p.dims[0] * p.dims[1] * p.dims[2]) throw new Error(`Version v${v.num} has a different grid`);
          return labels;
        }
        // Largest label value a DPJ1 record writes (to widen a Uint8 / Uint16 array first)
        function opMaxValue(u8) {
          if (u8.byteOffset % 4) u8 = u8.slice();
          const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
          const form = dv.getUint32(8, true),
            n = dv.getUint32(12, true),
            vb = dv.getUint32(16, true),
            cst = dv.getUint32(20, true),
            N = dv.getUint32(24, true);
          if (!vb) return cst;
          const idxBytes = form ? (N + 7) >>> 3 : n * 4;
          const valOff = 32 + ((idxBytes + 3) & ~3);
          const V = vb === 4 ? new Uint32Array(u8.buffer, u8.byteOffset + valOff, n) : new Uint16Array(u8.buffer, u8.byteOffset + valOff, n);
          let mx = 0;
          for (let q = 0; q < n; q++) if (V[q] > mx) mx = V[q];
          return mx;
        }
        function widenFor(arr, max) {
          if (max > 65535 && arr.BYTES_PER_ELEMENT < 4) return new Uint32Array(arr);
          if (max > 255 && arr.BYTES_PER_ELEMENT === 1) return new Uint16Array(arr);
          return arr;
        }
        // Labels of project p after journal step S: nearest version at or before S + replay
        async function reconstruct(p, S) {
          const vs = (await listVersions(p.id)).filter((v) => v.seq <= S).sort((a, b) => b.seq - a.seq || b.num - a.num);
          if (!vs.length) throw new Error("No saved version before this point");
          const base = vs[0];
          let labels = await readVersionLabels(base, p);
          if (S > base.seq) {
            const ops = await sRange("journal", jid(p.id, base.seq + 1), jid(p.id, S));
            let expect = base.seq + 1;
            let arr = labels;
            for (const op of ops) {
              if (op.seq !== expect) break;
              const u8 = await gunzipAny(op.data);
              arr = widenFor(arr, opMaxValue(u8));
              applyOpBytes(u8, arr, projOrient(p));
              expect++;
            }
            labels = arr;
            if (expect !== S + 1)
              throw new Error(`Edits ${expect}–${S} are missing from the journal (restore a version instead)`);
          }
          return { labels, base };
        }
        function applyLabelsAsEdit(arr, name) {
          if (edit.active) commitEdit();
          beginEdit(name);
          let L = labelVolume;
          for (let v = 0; v < TOTAL_VOXELS; v++)
            if (L[v] !== arr[v]) {
              setVoxel(v, arr[v]);
              L = labelVolume;
            }
          return commitEdit();
        }
        function mergeLabelTable(defs) {
          if (!Array.isArray(defs)) return;
          for (const d of defs) {
            const cur = labelTable.get(d.id);
            if (!cur || cur.auto) putLabelDef(d, true);
          }
          labelTableChanged();
        }
        async function restoreVersion(num, fromProject = null) {
          const p = fromProject || project;
          if (!project || !p) return;
          try {
            const v = await sGet("versions", vid(p.id, num));
            if (!v) throw new Error("Version not found");
            showToast(`Restoring v${num}…`);
            const labels = await readVersionLabels(v, p);
            if (labels.length !== TOTAL_VOXELS) throw new Error("That version has a different grid");
            mergeLabelTable(v.labelTable);
            const e = applyLabelsAsEdit(labels, `Restore v${num} (${v.name})`);
            showToast(e ? `Restored v${num} "${v.name}" (${e.n.toLocaleString()} voxels changed; Undo reverts)` : `v${num} equals the current labels`);
          } catch (err) {
            showToast(`Restore failed: ${err.message}`);
          }
          renderModal();
        }
        async function restoreToStep(seq, fromProject = null) {
          const p = fromProject || project;
          if (!project || !p) return;
          try {
            if (edit.active) commitEdit();
            await writeChain;
            showToast(`Rebuilding the labels after edit ${seq}…`);
            const { labels, base } = await reconstruct(p, seq);
            if (labels.length !== TOTAL_VOXELS) throw new Error("Different grid");
            if (!labelVolume) throw new Error("No segmentation is open");
            mergeLabelTable(p !== project && p.labelTable ? p.labelTable : base.labelTable);
            const label = p === project ? `Restore to edit ${seq}` : `Load labels from ${p.filename}`;
            const e = applyLabelsAsEdit(labels, label);
            showToast(e ? `${label} (${e.n.toLocaleString()} voxels changed; Undo reverts)` : "Already identical");
          } catch (err) {
            showToast(`Restore failed: ${err.message}`);
          }
          renderModal();
        }
        async function downloadVersion(id, num) {
          const v = await sGet("versions", vid(id, num));
          if (!v) return;
          const p = await sGet("projects", id);
          const name = `${slug(p && (p.name || p.filename))}_${v.file}`;
          const how = await saveOrShare(v.data instanceof Blob ? v.data : new Blob([v.data]), name);
          if (how === "downloaded") showToast(`v${num} downloaded as ${name} to ${DOWNLOADS_PLACE}`);
        }
        // Current labels in the segmentation's own format (same header as the scan)
        async function downloadLatest(id) {
          try {
            if (project && id === project.id) await writeChain;
            const p = project && id === project.id ? project : await sGet("projects", id);
            const arr = p === project && labelVolume ? labelVolume.slice() : (await reconstruct(p, p.head.seq)).labels;
            const f = segFormatParts(p.segFormat);
            const blob = await specToBlob(segSpecFor(p, arr), f.format, f.gzip);
            const name = segFileOf(p);
            const how = await saveOrShare(blob, name);
            if (how === "downloaded") showToast(`${name} downloaded to ${DOWNLOADS_PLACE}`);
            if (p === project) noteExport(name);
          } catch (err) {
            showToast(`Download failed: ${err.message}`);
          }
        }
        // MARVIN 1.3: route segmentation/archive downloads through unified safeSaveFile().
        async function saveOrShare(blob, name) {
          if (typeof safeSaveFile === "function") {
            const res = await safeSaveFile(blob, name, { title: "Save segmentation / archive" });
            if (!res || res.cancelled) return "cancelled";
            if (res.method === "share") return "shared";
            return res.verified ? "verified" : "downloaded";
          }
          if (IS_IPAD || /iPhone|iPod/.test(navigator.userAgent)) {
            try {
              const file = new File([blob], name, { type: blob.type || "application/octet-stream" });
              if (navigator.canShare && navigator.canShare({ files: [file] })) {
                await navigator.share({ files: [file], title: name });
                return "shared";
              }
            } catch (err) {
              if (err && err.name === "AbortError") return "cancelled";
            }
          }
          downloadBlob(blob, name);
          return "downloaded";
        }
        async function promptSaveVersion() {
          if (!project) {
            return showToast(
              isDemo
                ? "The demo phantom is not tracked: open a scan and create a segmentation to keep versions"
                : "No segmentation is open: create one first (Layers ▸ New segmentation…)",
            );
          }
          let name = "";
          try {
            name = window.prompt("Name for this version:", `Checkpoint ${new Date().toLocaleString()}`);
          } catch (e) {
            name = "Checkpoint";
          }
          if (name === null) return;
          try {
            const rec = await snapshot("manual", String(name).trim().slice(0, 120) || "Checkpoint");
            if (rec)
              showToast(
                `Saved version v${rec.num} "${rec.name}"${
                  folder.state === "ok" ? ` as ${shownPath(`versions/${rec.file}`)}` : " in browser storage only (no project folder: Versions ▸ Choose project folder)"
                }`,
              );
          } catch (err) {
            reportError(err);
          }
        }
        function noteExport(filename) {
          addHistoryLine({ type: "export", file: filename, time: new Date().toISOString(), seq: project ? project.head.seq : 0 });
        }

        // ---------- backup folder (File System Access API) ----------
        // v4.4: the project's own folder is never created quietly. Only a new segmentation (or a
        // folder chosen on purpose with Change folder) may create it (folder.mayCreate = its id);
        // later, when it is gone (renamed, moved or deleted in Explorer), writing stops with the
        // state "missing" and the user points MARVIN to it (Find project folder…).
        async function folderDir(path) {
          let d = folder.handle;
          const sub = project ? fbase(project) : "";
          const parts = path.split("/").filter(Boolean);
          for (let i = 0; i < parts.length; i++) {
            const isProjectDir = i === 0 && sub && parts[0] === sub;
            d = await d.getDirectoryHandle(parts[i], { create: !isProjectDir || (!!project && folder.mayCreate === project.id) });
          }
          return d;
        }
        function missingFolderText() {
          return `Project folder ${shownPath("", true)} not found: it was renamed, moved or deleted. Your edits are safe in this browser. Use Find project folder… (Segmentation section or Versions) to point to it.`;
        }
        function setFolderMissing() {
          folder.state = "missing";
          folder.error = "";
          showToast(missingFolderText());
          updateStatusChip();
          if (typeof renderLeftBarInfo === "function") renderLeftBarInfo();
          if (isModalOpen("historyModal")) renderModal();
        }
        async function folderOp(fn) {
          if (folder.state !== "ok") return;
          try {
            await fn();
          } catch (err) {
            if (err && err.name === "NotFoundError") {
              setFolderMissing();
            } else {
              folder.state = err && err.name === "NotAllowedError" ? "permission" : "error";
              folder.error = (err && err.message) || String(err);
              showToast(`Project folder: ${folder.error}`);
              updateStatusChip();
            }
            if (project && !isDemo && typeof historyWarnPush === "function") {
              historyWarnPush({
                key: `seg:${project.id}`,
                scope: "segmentation",
                title: `Segmentation "${project.name || project.filename}"`,
                reason: folder.error || missingFolderText(),
                onChooseFolder: FOLDER_SUPPORTED ? () => chooseFolder() : null,
                onManualSave: () => exportZip(),
              });
            }
          }
        }
        // { id } of the project.json in a folder, null when there is none
        async function projectJsonIn(dir) {
          try {
            const f = await (await dir.getFileHandle("project.json")).getFile();
            const j = JSON.parse(await f.text());
            return { id: j.id || "", name: j.name || "" };
          } catch (e) {
            return null;
          }
        }
        // Is the open project's folder where MARVIN expects it (and is it this project)?
        // Sets the state "missing" when it is not.
        async function verifyFolder() {
          if (!project || folder.state !== "ok" || !folder.handle) return folder.state;
          const p = project;
          try {
            const sub = fbase(p);
            const dir = sub ? await folder.handle.getDirectoryHandle(sub) : folder.handle;
            // listing a folder that is gone throws NotFoundError
            for await (const k of dir.keys()) break; // eslint-disable-line no-unused-vars
            const j = await projectJsonIn(dir);
            if (j && j.id && j.id !== p.id) {
              folder.state = "missing";
              folder.error = `${shownPath("", true)} now holds another segmentation ("${j.name}")`;
            }
          } catch (err) {
            if (err && err.name === "NotAllowedError") folder.state = "permission";
            else if (err && err.name === "NotFoundError") folder.state = "missing";
          }
          if (folder.state === "missing") {
            updateStatusChip();
            if (typeof renderLeftBarInfo === "function") renderLeftBarInfo();
          }
          return folder.state;
        }
        function launcherRelPath(path) {
          const sub = project ? fbase(project) : "";
          const prefix = sub ? `${sub}/` : "";
          const rel = prefix && path.startsWith(prefix) ? path.slice(prefix.length) : path;
          return rel.replace(/^\/+/, "");
        }
        async function folderWrite(path, data) {
          if (folder.launcherDir && folder.launcherSub && typeof launcherHistoryWrite === "function") {
            const rel = launcherRelPath(path);
            const res = await launcherHistoryWrite(folder.launcherDir, folder.launcherSub, rel, data, "replace");
            if (!res || !res.ok) throw new Error((res && res.text) || `Could not write ${rel} via launcher`);
            return;
          }
          const parts = path.split("/"),
            name = parts.pop();
          const fh = await (await folderDir(parts.join("/"))).getFileHandle(name, { create: true });
          const w = await fh.createWritable();
          await w.write(data);
          await w.close();
        }
        async function folderAppend(path, text) {
          if (folder.launcherDir && folder.launcherSub && typeof launcherHistoryWrite === "function") {
            const rel = launcherRelPath(path);
            const res = await launcherHistoryWrite(folder.launcherDir, folder.launcherSub, rel, text, "append");
            if (!res || !res.ok) throw new Error((res && res.text) || `Could not append ${rel} via launcher`);
            return;
          }
          const parts = path.split("/"),
            name = parts.pop();
          const fh = await (await folderDir(parts.join("/"))).getFileHandle(name, { create: true });
          const file = await fh.getFile();
          const w = await fh.createWritable({ keepExistingData: true });
          await w.seek(file.size);
          await w.write(text);
          await w.close();
        }
        async function folderRemove(...paths) {
          if (folder.launcherDir && folder.launcherSub) return; // launcher history is non-destructive (never deletes)
          await folderOp(async () => {
            for (const path of paths) {
              const parts = path.split("/");
              const name = parts.pop();
              try {
                await (await folderDir(parts.join("/"))).removeEntry(name);
              } catch (e) {}
            }
          });
        }
        async function folderHas(path) {
          if (folder.launcherDir && folder.launcherSub) return false;
          const parts = path.split("/"),
            name = parts.pop();
          try {
            await (await folderDir(parts.join("/"))).getFileHandle(name);
            return true;
          } catch (e) {
            return false;
          }
        }
        function sidecar(v, p) {
          const { data, ...meta } = v;
          return JSON.stringify(
            {
              ...meta,
              segmentation: p.name || "",
              scan: p.filename,
              crc32: (v.crc32 >>> 0).toString(16).padStart(8, "0"),
              created: new Date(v.time).toISOString(),
              restore: "Open the same scan in MARVIN and continue the segmentation (Versions ▸ Restore), or open this file as a segmentation on that scan",
            },
            null,
            1,
          );
        }
        function projectJson(p) {
          return JSON.stringify(
            {
              app: "MARVIN",
              appVersion: APP_VERSION,
              format: 2,
              id: p.id,
              key: p.key || "",
              name: p.name || "",
              segmentationFile: segFileOf(p),
              segmentationFormat: p.segFormat || "nii.gz",
              colourTable: lutFileOf(p),
              reference: { file: p.filename, format: p.format || "", dims: p.dims, affine: p.affine, fingerprint: p.fingerprint || "" },
              niftiGeom: p.niftiGeom || null,
              filename: p.filename,
              dims: p.dims,
              affine: p.affine,
              created: new Date(p.created).toISOString(),
              updated: new Date(p.updated).toISOString(),
              edits: p.head.seq,
              autosaveMinutes: p.autosaveMin || autosaveMinGlobal,
              startedFrom: p.startedFrom || "",
              labelTable: p.labelTable,
              quickBar: p.quickBar,
              tags: p.tags,
              layers: p.layers || [],
            },
            null,
            1,
          );
        }
        function readmeFor(p) {
          return (
            `MARVIN segmentation "${p.name || p.filename}"\n\n` +
            `${segFileOf(p)}  the current labels (rewritten with every version), same grid and header as ${p.filename}\n` +
            `${lutFileOf(p)}  label names and colours (FreeSurfer colour-table format)\n` +
            "versions/*.labels.nii.gz  every saved version (NIfTI-1, same grid)\n" +
            "versions/*.json           time, edits, label table, checksums (CRC-32, SHA-256)\n" +
            "transforms/               layer transforms (.xfm, .lta, ITK .txt, FSL .mat)\n" +
            "resampled/                volumes written with Resample & save, with a .json record each\n" +
            "history.jsonl             one line per edit, version, transform and other event\n" +
            "project.json              reference scan, autosave interval, layers and their transforms\n\n" +
            "To continue: open the same scan in MARVIN (the segmentation is offered), or\n" +
            "Versions ▸ Open project folder / Import project ZIP.\n"
          );
        }
        async function writeCurrentLabels(p, arr, niiGz = null) {
          const f = segFormatParts(p.segFormat);
          const name = fpath(p, segFileOf(p));
          if (f.ext === "nii.gz" && niiGz) await folderWrite(name, niiGz);
          else if (folder.launcherDir && folder.launcherSub) {
            const blob = await specToBlob(segSpecFor(p, arr), f.format, f.gzip);
            await folderWrite(name, blob);
          } else {
            const parts = name.split("/"),
              file = parts.pop();
            const fh = await (await folderDir(parts.join("/"))).getFileHandle(file, { create: true });
            const w = await fh.createWritable();
            try {
              await specToWritable(segSpecFor(p, arr), f.format, f.gzip, w);
            } catch (err) {
              try {
                await w.abort();
              } catch (e) {}
              throw err;
            }
          }
          await folderWrite(fpath(p, lutFileOf(p)), labelTableFsText(p === project ? null : p.labelTable));
        }
        async function mirrorVersion(p, rec, data, frozen = null) {
          await folderOp(async () => {
            if (!(await folderHas(fpath(p, "README.txt")))) await folderWrite(fpath(p, "README.txt"), readmeFor(p));
            await folderWrite(fpath(p, `versions/${rec.file}`), data);
            await folderWrite(fpath(p, `versions/${rec.file}.json`), sidecar(rec, p));
            if (frozen) await writeCurrentLabels(p, frozen, data);
            await folderWrite(fpath(p, "project.json"), projectJson(projectRecord(p)));
            await flushHistoryLines();
            if (folder.mayCreate === p.id) folder.mayCreate = null;
          });
        }
        async function flushHistoryLines() {
          if (!project || !historyLines.length || folder.state !== "ok") return;
          const lines = historyLines.join("\n") + "\n";
          historyLines = [];
          const p = project;
          await folderOp(() => folderAppend(fpath(p, "history.jsonl"), lines));
        }
        // Every version, edit and event of a project, in order (history.jsonl)
        async function buildHistoryLines(p) {
          const lines = [];
          for (const v of await listVersions(p.id))
            lines.push({ type: "version", version: v.num, kind: v.kind, name: v.name, seq: v.seq, time: new Date(v.time).toISOString(), file: `versions/${v.file}`, crc32: ((v.crc32 >>> 0) || 0).toString(16).padStart(8, "0"), sha256: v.sha256 });
          for (const op of await sRange("journal", jid(p.id, 0), jid(p.id, 9999999999)))
            lines.push({ type: "edit", seq: op.seq, time: new Date(op.time).toISOString(), name: op.name, voxels: op.n, bbox: op.bbox });
          for (const e of p.events || []) lines.push(e);
          const rank = { edit: 0, version: 2 };
          lines.sort((a, b) => (a.seq || 0) - (b.seq || 0) || (rank[a.type] ?? 1) - (rank[b.type] ?? 1) || String(a.time).localeCompare(String(b.time)));
          return lines;
        }
        async function mirrorAll() {
          if (!project || folder.state !== "ok") return;
          const p = project;
          for (const v of await listVersions(p.id))
            if (!(await folderHas(fpath(p, `versions/${v.file}`)))) await mirrorVersion(p, v, v.data instanceof Blob ? v.data : new Blob([v.data]));
          await folderOp(async () => {
            historyLines = [];
            await folderWrite(fpath(p, "history.jsonl"), (await buildHistoryLines(p)).map((l) => JSON.stringify(l)).join("\n") + "\n");
            if (labelVolume && p === project) await writeCurrentLabels(p, labelVolume.slice());
            if (!(await folderHas(fpath(p, "README.txt")))) await folderWrite(fpath(p, "README.txt"), readmeFor(p));
            await folderWrite(fpath(p, "project.json"), projectJson(projectRecord(p)));
          });
        }
        async function setFolder(handle, self = false) {
          folder.handle = handle;
          folder.error = "";
          let perm = "granted";
          try {
            if (handle.queryPermission) perm = await handle.queryPermission({ mode: "readwrite" });
            if (perm !== "granted" && handle.requestPermission) perm = await handle.requestPermission({ mode: "readwrite" });
          } catch (e) {
            perm = "prompt";
          }
          folder.state = perm === "granted" ? "ok" : "permission";
          paths.project = "";
          if (project) {
            project.folderSub = self ? "" : null;
            try {
              await sPut("settings", { id: `folder:${project.id}`, handle, self: !!self });
            } catch (e) {}
          }
        }
        async function loadFolderFor(p) {
          folder.handle = null;
          folder.state = FOLDER_SUPPORTED ? "none" : "unsupported";
          folder.error = "";
          if (!FOLDER_SUPPORTED || !db) return;
          try {
            const s = await sGet("settings", `folder:${p.id}`);
            if (s && s.handle) {
              folder.handle = s.handle;
              const perm = s.handle.queryPermission ? await s.handle.queryPermission({ mode: "readwrite" }) : "prompt";
              folder.state = perm === "granted" ? "ok" : "permission";
            }
          } catch (e) {}
        }
        // path: the project folder's full path when it is known, else "folder/sub-folder";
        // dir: the same with a closing separator; rel: always "folder/sub-folder"; full: "" or the full path
        function folderInfo() {
          const hasLauncher = !!(folder.launcherDir && folder.launcherSub);
          return {
            supported: FOLDER_SUPPORTED || hasLauncher,
            active: !!project && folder.state === "ok",
            state: folder.state,
            name: hasLauncher ? folder.launcherSub : folder.handle ? folder.handle.name : "",
            path: shownPath(),
            dir: shownPath("", true),
            rel: hasLauncher ? folder.launcherSub : project && folder.handle ? [folder.handle.name, fbase(project)].filter(Boolean).join("/") : "",
            full: hasLauncher ? joinPath(folder.launcherDir, folder.launcherSub) : project && folder.handle ? paths.project : "",
          };
        }

        // ---------- full paths on this computer ----------
        // A web page only learns the NAME of a folder or file you pick, never where it is on the
        // computer. So MARVIN asks once for the full path of a folder you pick (pasted from
        // the address bar of Explorer or Finder) and keeps { handle, path } in browser storage.
        // Every file or folder inside it, and every folder that contains it, then gets its full
        // path from FileSystemHandle.isSameEntry() and FileSystemDirectoryHandle.resolve().
        let locations = null; // [{ handle, path }]; path "" = the user skipped this folder
        const paths = { project: "" }; // full path of the open project's folder ("" = unknown)
        const LOCATION_HELP =
          "Browsers never tell a web page where a folder is (only its name), so MARVIN asks once. Everything inside it is then shown with its full path.\n\n" +
          "Windows: in Explorer, click the address bar and copy it, or right-click the folder ▸ Copy as path.\n" +
          "Mac: in Finder, select the folder and press Option + Cmd + C.\n\n" +
          "Leave it empty to skip (Versions ▸ Set full path… asks again).";
        const isWinPath = (s) => /^[A-Za-z]:([\\/]|$)/.test(s) || /^\\\\[^\\]/.test(s);
        const pathSep = (s) => (isWinPath(s) ? "\\" : "/");
        const isFullPath = (s) => isWinPath(s) || s.startsWith("/");
        const lastPart = (s) => s.split(/[\\/]/).filter(Boolean).pop() || s;
        function cleanPath(input) {
          let t = String(input || "")
            .trim()
            .replace(/^["']+|["']+$/g, "")
            .trim();
          if (/^file:\/\//i.test(t)) {
            try {
              t = decodeURIComponent(t.replace(/^file:\/\/(localhost)?/i, ""));
            } catch (e) {}
            if (/^\/[A-Za-z]:/.test(t)) t = t.slice(1);
          }
          if (/^[A-Za-z]:/.test(t)) t = t.replace(/\//g, "\\");
          // no closing separator, except on a drive (C:\) or the root (/)
          while (t.length > 1 && /[\\/]$/.test(t) && !/^[A-Za-z]:\\$/.test(t)) t = t.slice(0, -1);
          return t;
        }
        // base + "a/b" (or ["a", "b"]) with the separator of base; "" when base is unknown
        function joinPath(base, rel) {
          if (!base) return "";
          const parts = (Array.isArray(rel) ? rel : String(rel || "").split("/")).filter(Boolean);
          if (!parts.length) return base;
          const sep = pathSep(base);
          return (/[\\/]$/.test(base) ? base : base + sep) + parts.join(sep);
        }
        // the folder n levels above path
        function dropParts(path, n) {
          const sep = pathSep(path);
          const parts = path.split(/[\\/]/);
          let out = parts.slice(0, Math.max(1, parts.length - n)).join(sep);
          if (/^[A-Za-z]:$/.test(out)) out += sep;
          return out || sep;
        }
        async function loadLocations() {
          if (locations) return locations;
          await ready;
          let list = [];
          try {
            const s = await sGet("settings", "folderLocations");
            if (s && Array.isArray(s.list)) list = s.list.filter((l) => l && l.handle && typeof l.path === "string");
          } catch (e) {}
          if (!locations) locations = list;
          return locations;
        }
        async function saveLocations() {
          try {
            await sPut("settings", { id: "folderLocations", list: locations.slice(0, 60) });
          } catch (e) {}
        }
        // Full path of a picked folder or file handle, "" when no stored folder leads to it
        async function locate(handle) {
          if (!handle) return "";
          for (const loc of await loadLocations()) {
            if (!loc.path) continue;
            try {
              if (await loc.handle.isSameEntry(handle)) return loc.path;
              if (loc.handle.kind === "directory") {
                const rel = await loc.handle.resolve(handle);
                if (rel) return joinPath(loc.path, rel);
              }
              if (handle.kind === "directory") {
                const up = await handle.resolve(loc.handle);
                if (up && up.length) return dropParts(loc.path, up.length);
              }
            } catch (e) {}
          }
          return "";
        }
        // Is the folder stored already (with a path, or skipped), itself or inside a stored one?
        async function covered(handle) {
          for (const loc of await loadLocations())
            try {
              if (await loc.handle.isSameEntry(handle)) return true;
              if (loc.handle.kind === "directory" && (await loc.handle.resolve(handle))) return true;
            } catch (e) {}
          return false;
        }
        // Stores the full path typed for a folder ("" = skip); throws when it is not a full path
        // or does not end with the folder's name
        async function setLocation(handle, input) {
          await loadLocations();
          const path = cleanPath(input);
          if (path) {
            if (!isFullPath(path)) throw new Error(`"${path}" is not a full path (it starts with a drive such as C:\\ or with /)`);
            const norm = (x) => String(x).replace(/[\\/:]+$/, "").toLowerCase();
            if (handle.name && norm(lastPart(path)) !== norm(handle.name)) throw new Error(`"${path}" does not end with the folder name "${handle.name}"`);
          }
          const kept = [];
          for (const loc of locations) {
            let same = false;
            try {
              same = await loc.handle.isSameEntry(handle);
            } catch (e) {}
            if (!same) kept.push(loc);
          }
          locations = [{ handle, path }, ...kept].slice(0, 60);
          await saveLocations();
          await refreshPaths();
          return path;
        }
        // Asks once for the full path of a folder that was just picked; returns it ("" = unknown)
        async function askLocation(handle) {
          if (!handle || handle.kind !== "directory") return "";
          const known = await locate(handle);
          if (known) return known;
          if (await covered(handle)) return ""; // skipped before
          let input = null;
          try {
            input = window.prompt(`Full path of the folder "${handle.name}" on this computer?\n\n${LOCATION_HELP}`, "");
          } catch (e) {}
          try {
            return await setLocation(handle, input || "");
          } catch (err) {
            await setLocation(handle, "").catch(() => {});
            showToast(`${err.message}. Versions ▸ Set full path… tries again.`);
            return "";
          }
        }
        // Versions ▸ Set full path…: (re)type the full path of the project's folder
        async function promptLocation(handle = folder.handle) {
          if (!handle) return showToast("Choose a project folder first");
          const cur = await locate(handle);
          let input = null;
          try {
            input = window.prompt(`Full path of the folder "${handle.name}" on this computer?\n\n${LOCATION_HELP}`, cur);
          } catch (e) {}
          if (input === null) return;
          try {
            const p = await setLocation(handle, input);
            showToast(p ? `Project folder: ${shownPath("", true)}` : `Full path of "${handle.name}" cleared`);
          } catch (err) {
            showToast(err.message);
          }
          updateStatusChip();
          renderModal();
        }
        // Recomputes the full paths of the project folder and of the open files
        async function refreshPaths() {
          const p = project;
          const base = p && folder.handle ? await locate(folder.handle) : "";
          if (p === project) {
            if (folder.launcherDir && folder.launcherSub) paths.project = joinPath(folder.launcherDir, folder.launcherSub);
            else paths.project = base ? joinPath(base, fbase(p)) : "";
          }
          await refreshLayerPaths();
          updateStatusChip();
          if (isModalOpen("historyModal")) renderModal();
          return paths.project;
        }
        async function refreshLayerPaths() {
          let changed = false;
          for (const L of layers) {
            if (!L.fileHandle && !L.fileDir) continue;
            let full = L.fileHandle ? await locate(L.fileHandle) : "";
            if (!full && L.fileDir) full = joinPath(await locate(L.fileDir), [L.fileName]);
            if (full !== (L.fullPath || "")) {
              L.fullPath = full;
              changed = true;
            }
          }
          if (changed) renderLayersPanelSoon();
        }
        // A file or folder of the project, as shown to people: the full path when it is known,
        // else "folder/sub-folder/rel". isDir adds the closing separator.
        function shownPath(rel = "", isDir = false) {
          if (!project) return "";
          if (folder.launcherDir && folder.launcherSub) {
            const base = joinPath(folder.launcherDir, folder.launcherSub);
            const full = joinPath(base, rel);
            return isDir ? full + pathSep(full) : full;
          }
          if (!folder.handle) return "";
          const full = paths.project ? joinPath(paths.project, rel) : "";
          const s = full || [folder.handle.name, fbase(project), ...String(rel).split("/")].filter(Boolean).join("/");
          return isDir ? s + (full ? pathSep(full) : "/") : s;
        }
        // Where browser downloads go: the page cannot know the folder
        const DOWNLOADS_PLACE = "your browser's download folder (normally Downloads)";
        async function copyText(text) {
          try {
            await navigator.clipboard.writeText(text);
            showToast(`Copied: ${text}`);
          } catch (e) {
            window.prompt("Copy this path:", text);
          }
        }
        // Writes a file into the project folder (transforms/, resampled/ …) when there is one
        async function writeProjectFile(rel, blob) {
          if (!project || folder.state !== "ok") return false;
          const p = project;
          await folderOp(() => folderWrite(fpath(p, rel), blob));
          return folder.state === "ok";
        }
        async function chooseFolder() {
          if (!FOLDER_SUPPORTED) return showToast("This browser cannot write to your folders (Safari, iPad, Firefox): use Save project (ZIP)");
          if (!project) return showToast("Create or continue a segmentation first");
          try {
            const opts = { id: "mni-displaypad-project", mode: "readwrite" };
            const start = lastScanLocation ? lastScanLocation.dir || lastScanLocation.file : null;
            if (start) opts.startIn = start;
            const h = await window.showDirectoryPicker(opts);
            // v4.4: the picked folder may be the project folder itself (no folder inside a folder),
            // and another segmentation's folder is never used
            const own = await projectJsonIn(h);
            if (own && own.id && own.id !== project.id) return showToast(`${h.name} holds another segmentation ("${own.name}"): choose the folder that should hold the project folder`);
            if (!own || own.id !== project.id) {
              let inner = null;
              try {
                inner = await projectJsonIn(await h.getDirectoryHandle(project.folderName || slug(project.name)));
              } catch (e) {}
              if (inner && inner.id && inner.id !== project.id)
                return showToast(`${h.name}/${project.folderName || slug(project.name)}/ holds another segmentation ("${inner.name}"): rename this one first, or choose another folder`);
            }
            await setFolder(h, !!(own && own.id === project.id));
            await askLocation(h);
            await refreshPaths();
            showToast(`Segmentation files now go to ${folderInfo().dir}`);
            logEvent({ type: "folder", folder: folderInfo().path });
            folder.mayCreate = project.id; // chosen on purpose: the project folder may be made there
            await mirrorAll();
            if (project && folder.mayCreate === project.id) folder.mayCreate = null;
          } catch (err) {
            if (err && err.name !== "AbortError") showToast(`Folder: ${err.message}`);
          }
          updateStatusChip();
          renderModal();
        }
        async function reconnectFolder() {
          if (!folder.handle) return chooseFolder();
          try {
            const r = await folder.handle.requestPermission({ mode: "readwrite" });
            folder.state = r === "granted" ? "ok" : "permission";
            if (folder.state === "ok" && (await verifyFolder()) === "missing") showToast(missingFolderText());
            if (folder.state === "ok") {
              if (!(await refreshPaths())) {
                await askLocation(folder.handle);
                await refreshPaths();
              }
              showToast(`Project folder ${folderInfo().dir} reconnected`);
              await mirrorAll();
            }
          } catch (err) {
            folder.state = "error";
            folder.error = err.message;
          }
          updateStatusChip();
          renderModal();
        }
        // ---------- v4.4: find a renamed or moved project folder; rename a project ----------
        async function ensureWrite(h) {
          try {
            let perm = h.queryPermission ? await h.queryPermission({ mode: "readwrite" }) : "granted";
            if (perm !== "granted" && h.requestPermission) perm = await h.requestPermission({ mode: "readwrite" });
            return perm === "granted";
          } catch (e) {
            return false;
          }
        }
        async function childDir(dir, name) {
          try {
            return await dir.getDirectoryHandle(name);
          } catch (e) {
            return null;
          }
        }
        function pickerStart() {
          const opts = { id: "mni-displaypad-project", mode: "readwrite" };
          const start = lastScanLocation ? lastScanLocation.dir || lastScanLocation.file : null;
          if (start) opts.startIn = start;
          return opts;
        }
        // Find project folder…: the picked folder is accepted when its project.json, or that of a
        // folder directly inside it, belongs to the open segmentation
        async function findFolder() {
          if (!FOLDER_SUPPORTED) return showToast("This browser cannot write to your folders (Safari, iPad, Firefox): use Save project (ZIP)");
          if (!project) return showToast("Create or continue a segmentation first");
          let d;
          try {
            d = await window.showDirectoryPicker(pickerStart());
          } catch (err) {
            if (err && err.name !== "AbortError") showToast(`Folder: ${err.message}`);
            return false;
          }
          return linkProjectFolder(d);
        }
        async function linkProjectFolder(d) {
          const p = project;
          if (!p) return false;
          let dir = null,
            parent = null;
          const own = await projectJsonIn(d);
          if (own && own.id === p.id) dir = d;
          else
            for await (const [, h] of d.entries()) {
              if (h.kind !== "directory") continue;
              const j = await projectJsonIn(h);
              if (j && j.id === p.id) {
                dir = h;
                parent = d;
                break;
              }
            }
          if (!dir) {
            showToast(`${d.name} is not the folder of "${p.name || p.filename}": ${own ? `it holds "${own.name}"` : "neither it nor a folder inside it has this segmentation's project.json"}`);
            return false;
          }
          await setFolder(parent || dir, !parent);
          if (parent) p.folderName = dir.name;
          if (folder.state !== "ok") {
            showToast("MARVIN may not write into that folder: allow it, or choose it again");
            updateStatusChip();
            if (isModalOpen("historyModal")) renderModal();
            return false;
          }
          await askLocation(parent || dir);
          await refreshPaths();
          logEvent({ type: "folder", folder: folderInfo().path, found: true });
          await queueWrite(() => sPut("projects", projectRecord(p)));
          await mirrorAll();
          showToast(`Project folder found: ${folderInfo().dir}`);
          // renamed in Explorer: offer the same name for the segmentation, its labels file and colour table
          if (dir.name !== slug(p.name || "") && window.confirm(`The project folder is now called "${dir.name}".\n\nGive the segmentation the same name, with its labels file and colour table (${dir.name}.${segFormatParts(p.segFormat).ext}, ${dir.name}.lut.txt)?`))
            await renameProject(dir.name);
          updateStatusChip();
          if (typeof renderLeftBarInfo === "function") renderLeftBarInfo();
          if (isModalOpen("historyModal")) renderModal();
          return true;
        }
        // The folder that holds a project folder: from a stored folder above it, else picked
        async function parentFolderOf(dir) {
          for (const loc of await loadLocations()) {
            if (!loc.handle || loc.handle.kind !== "directory") continue;
            try {
              if (await loc.handle.isSameEntry(dir)) continue;
              const rel = await loc.handle.resolve(dir);
              if (!rel || !rel.length || !(await ensureWrite(loc.handle))) continue;
              let d = loc.handle;
              for (const part of rel.slice(0, -1)) d = await d.getDirectoryHandle(part);
              return d;
            } catch (e) {}
          }
          if (!window.confirm(`To rename the folder "${dir.name}", MARVIN needs the folder that holds it (one level up).\n\nOK = choose that folder`)) return null;
          const d = await window.showDirectoryPicker({ id: "mni-displaypad-project", mode: "readwrite", startIn: dir });
          const rel = await d.resolve(dir);
          if (!rel || rel.length !== 1) throw new Error(`${d.name} does not hold ${dir.name} directly`);
          return d;
        }
        // true when two files hold the same bytes (read in 16 MB pieces)
        async function sameBytes(a, b) {
          if (a.size !== b.size) return false;
          const step = 16 * 1048576;
          for (let o = 0; o < a.size; o += step) {
            const [x, y] = await Promise.all([a.slice(o, o + step).arrayBuffer(), b.slice(o, o + step).arrayBuffer()]);
            const u = new Uint8Array(x),
              v = new Uint8Array(y);
            for (let i = 0; i < u.length; i++) if (u[i] !== v[i]) return false;
          }
          return true;
        }
        // Copies every file of src into dst and checks each copy byte for byte; returns the count
        async function copyTree(src, dst, prefix = "") {
          let n = 0;
          for await (const [name, h] of src.entries()) {
            if (h.kind === "directory") n += await copyTree(h, await dst.getDirectoryHandle(name, { create: true }), `${prefix}${name}/`);
            else {
              const f = await h.getFile();
              const nh = await dst.getFileHandle(name, { create: true });
              const w = await nh.createWritable();
              await w.write(f);
              await w.close();
              if (!(await sameBytes(f, await nh.getFile()))) throw new Error(`the copy of ${prefix}${name} differs from the original`);
              n++;
            }
          }
          return n;
        }
        // Renames the project folder to sub (in place when the browser can, else copy + check +
        // remove the old folder). Returns { parent, from, how }.
        async function renameProjectDir(p, sub) {
          let parent = null;
          const oldSub = fbase(p);
          const dir = oldSub ? await folder.handle.getDirectoryHandle(oldSub) : folder.handle;
          const j = await projectJsonIn(dir);
          if (!j || j.id !== p.id) throw new Error(`${dir.name} is not this segmentation's folder`);
          const from = dir.name;
          if (from === sub) return { parent: null, from, how: "same" }; // only the files get the new name
          if (oldSub) parent = folder.handle;
          else {
            parent = await parentFolderOf(dir);
            if (!parent) throw new Error("the folder that holds the project folder was not chosen");
          }
          if (!(await ensureWrite(parent))) throw new Error(`MARVIN may not write into ${parent.name}`);
          const other = await childDir(parent, sub);
          if (other && !(await other.isSameEntry(dir))) throw new Error(`a folder "${sub}" already exists in ${parent.name}`);
          const caseOnly = !!other; // the same folder under another upper / lower case (Windows, Mac)
          let moved = false;
          if (typeof dir.move === "function")
            try {
              await dir.move(sub);
              moved = true;
            } catch (e) {}
          if (moved) {
            const nd = await childDir(parent, sub);
            const nj = nd && (await projectJsonIn(nd));
            if (!nj || nj.id !== p.id) throw new Error(`the folder was renamed to ${sub} but cannot be read back: check it in Explorer, then use Find project folder…`);
            return { parent, from, how: "renamed" };
          }
          if (caseOnly) throw new Error("this browser cannot change only the upper / lower case of a folder name: rename the folder in Explorer, then use Find project folder…");
          const nd = await parent.getDirectoryHandle(sub, { create: true });
          if (await nd.isSameEntry(dir)) throw new Error("the new folder is the old one");
          let n = 0;
          try {
            n = await copyTree(dir, nd);
          } catch (err) {
            await parent.removeEntry(sub, { recursive: true }).catch(() => {});
            throw err;
          }
          // the copy is complete and checked: from here on the new folder is the project folder
          try {
            await parent.removeEntry(from, { recursive: true });
          } catch (err) {
            return { parent, from, how: `copied (${n} files checked byte for byte); the old folder could not be removed (${err.message})`, warn: `Delete the old folder ${from} in Explorer: everything is in ${sub}` };
          }
          return { parent, from, how: `copied (${n} files checked byte for byte), old folder removed` };
        }
        // Rename…: one name for the segmentation, its project folder, labels file and colour table.
        // Version files keep their numbered names.
        async function renameProject(input) {
          const p = project;
          if (!p) return showToast("Create or continue a segmentation first"), false;
          const name = String(input || "").trim().slice(0, 100);
          const sub = slug(name);
          if (!name) return showToast("Give the segmentation a name"), false;
          if (folder.handle && folder.state !== "ok")
            return (
              showToast(
                folder.state === "missing"
                  ? "Find the project folder first (Find project folder…), so that its files are renamed too"
                  : "Reconnect the project folder first (Versions), so that its files are renamed too",
              ),
              false
            );
          const oldName = p.name || p.filename,
            oldSeg = segFileOf(p),
            oldLut = lutFileOf(p);
          const newSeg = `${sub}.${segFormatParts(p.segFormat).ext}`,
            newLut = `${sub}.lut.txt`;
          if (name === p.name && newSeg === oldSeg && newLut === oldLut && (!folder.handle || fbase(p) === sub || (!fbase(p) && folder.handle.name === sub)))
            return showToast(`The segmentation is already called "${name}"`), false;
          let how = "",
            from = "",
            warn = "";
          if (folder.handle) {
            while (snapshotPromise) await snapshotPromise.catch(() => {});
            await writeChain;
            await flushHistoryLines();
            const dirNow = fbase(p) ? await childDir(folder.handle, fbase(p)) : folder.handle;
            // the new file names must not belong to other files of the folder
            for (const [o, n] of [
              [oldSeg, newSeg],
              [oldLut, newLut],
            ])
              if (o !== n && dirNow)
                try {
                  await dirNow.getFileHandle(n);
                  return showToast(`Not renamed: the project folder already has a file ${n}`), false;
                } catch (e) {}
            const oldFull = paths.project;
            folder.state = "busy"; // nothing is written while the folder moves
            updateStatusChip();
            let r;
            try {
              r = await renameProjectDir(p, sub);
            } catch (err) {
              folder.state = "ok";
              updateStatusChip();
              showToast(`Not renamed: ${err.message}`);
              return false;
            }
            how = r.how;
            warn = r.warn || "";
            from = r.how === "same" ? "" : r.from;
            if (r.parent) {
              p.folderName = sub;
              await setFolder(r.parent, false);
            } else folder.state = "ok";
            // stored paths of the old folder (and of folders inside it) are dropped: the folder above leads there now
            if (oldFull && r.how !== "same") {
              await loadLocations();
              const sep = pathSep(oldFull);
              locations = locations.filter((l) => !(l.path === oldFull || l.path.startsWith(oldFull + sep)));
              await saveLocations();
            }
          }
          p.name = name;
          p.segFile = newSeg;
          p.lutFile = newLut;
          if (!folder.handle) p.folderName = sub;
          logEvent({ type: "renamed", from: oldName, to: name, folder: from ? `${from} → ${sub}` : "", how, labelsFile: `${oldSeg} → ${newSeg}` });
          await queueWrite(() => sPut("projects", projectRecord(p)));
          if (folder.handle && folder.state === "ok") {
            await refreshPaths();
            await mirrorAll(); // the labels file and colour table under the new names, project.json, history.jsonl
            await folderOp(() => folderWrite(fpath(p, "README.txt"), readmeFor(p)));
            const gone = [oldSeg, oldLut].filter((f) => f !== newSeg && f !== newLut).map((f) => fpath(p, f));
            if (gone.length && folder.state === "ok") await folderRemove(...gone);
          }
          showToast(
            (folder.handle && folder.state === "ok"
              ? `Renamed "${oldName}" to "${name}": ${folderInfo().dir} with ${newSeg} and ${newLut}`
              : `Renamed "${oldName}" to "${name}" (labels file ${newSeg} in the project ZIP)`) + (warn ? `. ${warn}` : ""),
          );
          updateStatusChip();
          if (typeof renderLeftBarInfo === "function") renderLeftBarInfo();
          if (isModalOpen("historyModal")) renderModal();
          return true;
        }
        async function promptRename() {
          if (!project) return showToast("Create or continue a segmentation first");
          let input = null;
          try {
            input = window.prompt(
              `New name for the segmentation "${project.name || project.filename}"?\n\nThe project folder, the labels file and the colour table get this name too. Version files keep their numbered names.`,
              project.name || "",
            );
          } catch (e) {}
          if (input === null || !String(input).trim()) return;
          return renameProject(input);
        }
        // Where another segmentation's project folder is (full path when known), "" = browser storage only
        async function projectDirOf(o) {
          try {
            const st = await sGet("settings", `folder:${o.id}`);
            if (!st || !st.handle) return "";
            const sub = st.self ? "" : fbase(o) || slug(o.name || o.filename);
            const base = await locate(st.handle);
            if (base) {
              const full = joinPath(base, sub);
              return full + pathSep(full);
            }
            return [st.handle.name, sub].filter(Boolean).join("/") + "/";
          } catch (e) {
            return "";
          }
        }
        async function forgetFolder() {
          const id = project && project.id;
          folder.handle = null;
          folder.state = FOLDER_SUPPORTED ? "none" : "unsupported";
          paths.project = "";
          if (id)
            try {
              await sDel("settings", `folder:${id}`);
            } catch (e) {}
          updateStatusChip();
          if (typeof renderLeftBarInfo === "function") renderLeftBarInfo();
          renderModal();
        }

        // ---------- ZIP export / import (stored entries, CRC-32) ----------
        async function exportZip(id = project && project.id) {
          if (!id) return showToast("No segmentation to save");
          try {
            if (project && id === project.id) {
              if (edit.active) commitEdit();
              const cur = project;
              await queueWrite(() => sPut("projects", projectRecord(cur)));
              await writeChain;
            }
            showToast("Building the project ZIP…");
            const p = await sGet("projects", id);
            const files = [];
            const enc = (s) => new TextEncoder().encode(s);
            files.push({ name: "README.txt", data: enc(readmeFor(p)) });
            files.push({ name: "project.json", data: enc(projectJson(p)) });
            const arr = project && id === project.id && labelVolume ? labelVolume.slice() : (await reconstruct(p, p.head.seq)).labels;
            const f = segFormatParts(p.segFormat);
            files.push({ name: segFileOf(p), data: await specToBlob(segSpecFor(p, arr), f.format, f.gzip) });
            files.push({ name: lutFileOf(p), data: enc(labelTableFsText(project && id === project.id ? null : p.labelTable)) });
            for (const v of await listVersions(id)) {
              files.push({ name: `versions/${v.file}`, data: v.data });
              files.push({ name: `versions/${v.file}.json`, data: enc(sidecar(v, p)) });
            }
            const ops = await sRange("journal", jid(id, 0), jid(id, 9999999999));
            for (const op of ops) files.push({ name: `journal/e${pad(op.seq, 10)}.dpj.gz`, data: op.data });
            files.push({ name: "history.jsonl", data: enc((await buildHistoryLines(p)).map((l) => JSON.stringify(l)).join("\n") + "\n") });
            const zip = await buildZip(files);
            const name = `${slug(p.name || p.filename)}_project_${stamp(Date.now())}.zip`;
            const how = await saveOrShare(zip, name);
            if (project && id === project.id) noteExport(name);
            if (how !== "cancelled") showToast(`Project ZIP ${how}${how === "downloaded" ? ` to ${DOWNLOADS_PLACE}` : ""}: ${files.length} files, ${fmtBytes(zip.size)}`);
          } catch (err) {
            showToast(`ZIP export failed: ${err.message}`);
          }
        }
        async function buildZip(files) {
          const parts = [],
            central = [];
          let offset = 0;
          const now = new Date();
          const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
          const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
          for (const f of files) {
            const bytes = await toBytes(f.data);
            const name = new TextEncoder().encode(f.name);
            const crc = crc32(bytes);
            if (offset + bytes.length > 0xfffffff0) throw new Error("Project is larger than 4 GB: export fewer versions");
            const h = new DataView(new ArrayBuffer(30));
            h.setUint32(0, 0x04034b50, true);
            h.setUint16(4, 20, true);
            h.setUint16(6, 0x0800, true); // UTF-8 names
            h.setUint16(10, dosTime, true);
            h.setUint16(12, dosDate, true);
            h.setUint32(14, crc, true);
            h.setUint32(18, bytes.length, true);
            h.setUint32(22, bytes.length, true);
            h.setUint16(26, name.length, true);
            parts.push(h.buffer, name, f.data instanceof Blob ? f.data : bytes);
            const c = new DataView(new ArrayBuffer(46));
            c.setUint32(0, 0x02014b50, true);
            c.setUint16(4, 20, true);
            c.setUint16(6, 20, true);
            c.setUint16(8, 0x0800, true);
            c.setUint16(12, dosTime, true);
            c.setUint16(14, dosDate, true);
            c.setUint32(16, crc, true);
            c.setUint32(20, bytes.length, true);
            c.setUint32(24, bytes.length, true);
            c.setUint16(28, name.length, true);
            c.setUint32(42, offset, true);
            central.push(c.buffer, name);
            offset += 30 + name.length + bytes.length;
          }
          const cdSize = central.reduce((s, x) => s + x.byteLength, 0);
          const end = new DataView(new ArrayBuffer(22));
          end.setUint32(0, 0x06054b50, true);
          end.setUint16(8, files.length, true);
          end.setUint16(10, files.length, true);
          end.setUint32(12, cdSize, true);
          end.setUint32(16, offset, true);
          return new Blob([...parts, ...central, end.buffer], { type: "application/zip" });
        }
        async function readZip(file) {
          const u8 = new Uint8Array(await file.arrayBuffer());
          const dv = new DataView(u8.buffer);
          let e = u8.length - 22;
          while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
          if (e < 0) throw new Error("Not a ZIP file");
          const count = dv.getUint16(e + 10, true);
          let p = dv.getUint32(e + 16, true);
          const out = new Map();
          for (let n = 0; n < count; n++) {
            if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("Damaged ZIP directory");
            const method = dv.getUint16(p + 10, true),
              csize = dv.getUint32(p + 20, true),
              nlen = dv.getUint16(p + 28, true),
              xlen = dv.getUint16(p + 30, true),
              clen = dv.getUint16(p + 32, true),
              local = dv.getUint32(p + 42, true);
            const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
            const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
            let data = u8.subarray(start, start + csize);
            if (method === 8) {
              if (typeof DecompressionStream !== "undefined") {
                try {
                  data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
                } catch (err) {
                  data = pako.inflateRaw(data);
                }
              } else data = pako.inflateRaw(data);
            } else if (method !== 0) throw new Error(`Unsupported ZIP compression (${method})`);
            out.set(name, data);
            p += 46 + nlen + xlen + clen;
          }
          return out;
        }
        async function importZip(file) {
          try {
            const files = await readZip(file);
            const strip = (name) => name.replace(/^[^/]*\/(?=project\.json$|history\.jsonl$|versions\/|journal\/)/, "");
            await importProjectFiles(new Map([...files].map(([k, v]) => [strip(k), v])), file.name, null);
          } catch (err) {
            showToast(`ZIP import failed: ${err.message}`);
          }
        }
        // "Open project folder…" (Chrome / Edge): a <name>/ folder written by MARVIN (or by MNI DisplayPad up to 5.0d)
        async function importProjectFolder(dir) {
          try {
            const byName = new Map();
            const walk = async (d, prefix) => {
              for await (const [name, h] of d.entries()) {
                if (h.kind === "directory") {
                  if (!prefix && /^(versions|journal)$/.test(name)) await walk(h, `${name}/`);
                } else if (prefix || /^(project\.json|history\.jsonl)$/.test(name))
                  byName.set(`${prefix}${name}`, new Uint8Array(await (await h.getFile()).arrayBuffer()));
              }
            };
            await walk(dir, "");
            const full = await askLocation(dir);
            await importProjectFiles(byName, full ? full + pathSep(full) : `${dir.name}/`, dir);
          } catch (err) {
            showToast(`Project folder not opened: ${err.message}`);
          }
        }
        async function importProjectFiles(byName, sourceName, dirHandle) {
          const pj = byName.get("project.json");
          if (!pj) throw new Error("project.json is missing: not a MARVIN project");
          const meta = JSON.parse(new TextDecoder().decode(pj));
          // The same project is still in this browser: only reconnect its folder
          const existing = meta.id ? await sGet("projects", meta.id) : null;
          if (existing && dirHandle && project && existing.id === project.id) {
            await linkProjectFolder(dirHandle); // the open segmentation: its folder is found again
            return project;
          }
          if (existing && dirHandle) {
            await sPut("settings", { id: `folder:${existing.id}`, handle: dirHandle, self: true });
            existing.folderSub = "";
            await sPut("projects", existing);
            const full = await locate(dirHandle);
            showToast(`"${existing.name || existing.filename}" is already in this browser: its folder is now ${full ? full + pathSep(full) : `${dirHandle.name}/`}`);
            return afterImport(existing);
          }
          const id = pid();
          const versions = [],
            ops = [];
          for (const [name, data] of byName) {
            const m = /^versions\/(.+\.labels\.nii(?:\.gz)?)$/.exec(name);
            if (m) {
              const side = byName.get(`${name}.json`);
              let info = {};
              try {
                info = side ? JSON.parse(new TextDecoder().decode(side)) : {};
              } catch (e) {}
              const num = info.num || Number((/^v(\d+)/.exec(m[1]) || [])[1]) || versions.length + 1;
              versions.push({
                ...info,
                id: vid(id, num),
                project: id,
                num,
                seq: info.seq || 0,
                time: info.time || Date.now(),
                kind: info.kind || "import",
                name: info.name || m[1],
                file: m[1],
                crc32: crc32(data),
                bytes: data.length,
                data: new Blob([data]),
              });
            }
            const j = /^journal\/e(\d+)\.dpj(?:\.gz)?$/.exec(name);
            if (j) ops.push({ seq: Number(j[1]), data });
          }
          if (!versions.length) throw new Error("no label versions found");
          const lines = byName.get("history.jsonl");
          const opMeta = new Map(),
            events = [];
          if (lines)
            new TextDecoder()
              .decode(lines)
              .split("\n")
              .forEach((l) => {
                try {
                  const o = JSON.parse(l);
                  if (o.type === "edit") opMeta.set(o.seq, o);
                  else if (o.type !== "version") events.push(o);
                } catch (e) {}
              });
          const head = Math.max(0, ...versions.map((v) => v.seq), ...ops.map((o) => o.seq));
          const ref = meta.reference || {};
          const p = {
            id,
            key: meta.key || "",
            name: meta.name || "",
            filename: ref.file || meta.filename || sourceName,
            format: ref.format || "",
            segFormat: meta.segmentationFormat || "nii.gz",
            segFile: meta.segmentationFile || "",
            lutFile: meta.colourTable || "",
            dims: ref.dims || meta.dims,
            affine: ref.affine || meta.affine,
            sformCode: 2,
            niftiGeom: meta.niftiGeom || null,
            fingerprint: ref.fingerprint || "",
            created: Date.parse(meta.created) || Date.now(),
            updated: Date.now(),
            head: { seq: head },
            nextVersion: Math.max(...versions.map((v) => v.num)) + 1,
            journalFrom: ops.length ? Math.min(...ops.map((o) => o.seq)) : head + 1,
            lastSnapshotTime: Date.now(),
            lastSnapshotSeq: head,
            folderName: slug(meta.name || meta.filename || "segmentation"),
            folderSub: dirHandle ? "" : null,
            autosaveMin: clampMin(meta.autosaveMinutes || autosaveMinGlobal),
            labelTable: meta.labelTable || [],
            quickBar: meta.quickBar,
            tags: meta.tags || [],
            layers: meta.layers || [],
            events: events.concat([{ type: "imported", from: sourceName, time: new Date().toISOString(), seq: head }]),
            imported: sourceName,
          };
          if (!Array.isArray(p.dims) || !Array.isArray(p.affine)) throw new Error("project.json has no scan geometry");
          for (const v of versions) await putWithData("versions", v, v.data);
          for (const o of ops) {
            const m = opMeta.get(o.seq) || {};
            await putWithData(
              "journal",
              { id: jid(id, o.seq), project: id, seq: o.seq, time: Date.parse(m.time) || 0, name: m.name || "Edit", n: m.voxels || 0, bbox: m.bbox || null, bytes: o.data.length },
              new Blob([o.data]),
            );
          }
          // Older projects (format 1) have no content key: match by geometry
          if (!p.key && anchorLayer && !isDemo && sameGeometry(p)) p.key = workspaceKey();
          await sPut("projects", p);
          if (dirHandle)
            try {
              await sPut("settings", { id: `folder:${id}`, handle: dirHandle, self: true });
            } catch (e) {}
          showToast(`Imported "${p.name || p.filename}" (${versions.length} versions, ${ops.length} journal edits) from ${sourceName}`);
          return afterImport(p);
        }
        // Offers the imported project when one of the open volumes is its scan
        async function afterImport(p) {
          const L = layers.find((x) => x.kind === "volume" && workspaceKey(x) === p.key);
          if (L && !project) {
            decision = { prev: p, list: [p], layer: L };
            showDecisionBanner();
          } else if (!L) showToast(`Open ${p.filename} to continue "${p.name || p.filename}" (it is listed in Versions)`);
          openModalView();
          return p;
        }

        // ---------- status chip, banner and the Versions window ----------
        function statusInfo() {
          if (storage === "starting") return { tone: "slate", text: "History…" };
          if (!project) {
            if (decision) return { tone: "amber", text: "Segmentation found", title: "This scan has a saved segmentation: Continue it in the banner or in Versions" };
            if (isDemo) return { tone: "slate", text: "Demo · not tracked" };
            return { tone: "slate", text: "Viewer · no segmentation", title: "Create one with Layers ▸ New segmentation… (or start painting)" };
          }
          if (lastError) return { tone: "rose", text: "Backup error", title: lastError.message };
          if (folder.state === "missing") return { tone: "amber", text: "Folder not found · edits safe in browser", title: folder.error ? `${folder.error}. ${missingFolderText()}` : missingFolderText() };
          if (folder.state === "busy") return { tone: "amber", text: "Renaming…", title: "The project folder is being renamed; nothing is written to it meanwhile" };
          const folderBit = folder.state === "ok" ? " · 📁" : folder.state === "permission" ? " · 📁?" : "";
          const nm = project.name || project.filename;
          if (pendingWrites > 0 || snapshotPromise) return { tone: "amber", text: `Saving…${folderBit}`, title: `${nm}${folder.state === "ok" ? ` · ${shownPath("", true)}` : ""}` };
          const memNote = storage === "memory" ? " (memory only)" : "";
          const every = clampMin(project.autosaveMin || autosaveMinGlobal);
          if (dirtyOps > 0) {
            const left = Math.max(0, autosaveMs() - (Date.now() - project.lastSnapshotTime));
            return {
              tone: storage === "memory" ? "rose" : "sky",
              text: `${dirtyOps} edit${dirtyOps > 1 ? "s" : ""} journaled · version in ${Math.ceil(left / 60000)} min${folderBit}`,
              title: `${nm}: every edit is already stored${memNote}; a full version is saved every ${every} min${folder.state === "ok" ? ` and written to ${shownPath("", true)}` : ""}.`,
            };
          }
          return {
            tone: storage === "memory" ? "rose" : "emerald",
            text: `Saved ${when(project.lastSnapshotTime)} · v${project.nextVersion - 1}${folderBit}${memNote}`,
            title: `${nm}${folder.state === "ok" ? ` · ${shownPath("", true)}` : " · browser storage"} · version every ${every} min`,
          };
        }
        function updateStatusChip() {
          const dot = document.getElementById("historyDot"),
            txt = document.getElementById("historyText"),
            btn = document.getElementById("btnHistory");
          if (!dot || !txt) return;
          const s = statusInfo();
          dot.className = `dp-dot dp-dot-${s.tone}`;
          txt.textContent = s.text;
          if (btn) btn.title = s.title || "Versions and backups (Ctrl/⌘+S saves a named version)";
          if (typeof renderLeftBarInfo === "function") renderLeftBarInfo(); // the project folder line follows the folder state
        }
        function hideBanner() {
          const b = document.getElementById("recoveryBanner");
          if (b) b.classList.add("hidden");
        }
        async function showRecoveryBanner() {
          const b = document.getElementById("recoveryBanner");
          if (!b) return;
          const recent = (await allProjects()).filter(hasWork).sort((a, b2) => b2.updated - a.updated)[0];
          if (!recent || Date.now() - recent.updated > 60 * 86400000 || project || decision) return;
          b.innerHTML = `<span><b>Saved segmentation:</b> "${escapeHtml(recent.name || recent.filename)}" on ${escapeHtml(recent.filename)} (${recent.dims.join("×")}),
            ${recent.head.seq.toLocaleString()} edits, last change ${escapeHtml(when(recent.updated))}.
            Open the same scan to continue it.</span>
            <span class="flex gap-2 shrink-0">
              <button type="button" class="dp-btn" data-act="banner-open">Versions…</button>
              <button type="button" class="dp-btn" data-act="banner-dl">Download labels</button>
              <button type="button" class="dp-btn" data-act="banner-x">✕</button></span>`;
          b.onclick = (e) => {
            const a = e.target.closest("[data-act]");
            if (!a) return;
            if (a.dataset.act === "banner-open") openModalView();
            if (a.dataset.act === "banner-dl") downloadLatest(recent.id);
            hideBanner();
          };
          b.classList.remove("hidden");
        }

        function openModalView() {
          renderModal();
          openModal("historyModal");
        }
        async function renderModal() {
          const body = document.getElementById("historyModalBody");
          if (!body) return;
          const token = (renderModal.token = (renderModal.token || 0) + 1);
          const projects = (await allProjects()).sort((a, b) => b.updated - a.updated);
          const p = project;
          const versions = p ? (await listVersions(p.id)).sort((a, b) => b.num - a.num) : [];
          const ops = p ? await sRange("journal", jid(p.id, 0), jid(p.id, 9999999999), { limit: modalView.journal, reverse: true }) : [];
          let est = null;
          try {
            if (navigator.storage && navigator.storage.estimate) est = await navigator.storage.estimate();
          } catch (e) {}
          if (token !== renderModal.token) return;
          const minVersionSeq = versions.length ? Math.min(...versions.map((v) => v.seq)) : Infinity;
          const btn = (act, label, extra = "", tone = "") =>
            `<button type="button" class="dp-btn ${tone}" data-act="${act}" ${extra}>${label}</button>`;
          let html = "";
          const autosaveInput = `<label class="flex items-center gap-1" title="Minutes between automatic versions (1 to 30)">Version every
                <input type="number" min="1" max="30" step="1" value="${clampMin((p && p.autosaveMin) || autosaveMinGlobal)}" data-act="autosave" class="dp-input w-14 py-0 text-right"/> min</label>`;
          const importBtns = `<label class="dp-btn cursor-pointer">Import project ZIP<input type="file" accept=".zip,application/zip" class="hidden" data-act="import"></label>
                ${FOLDER_SUPPORTED ? btn("open-folder", "Open project folder…") : ""}`;
          if (decision) {
            html += `<div class="dp-panel dp-panel-amber">
              <div class="font-bold text-amber-200 text-sm">${decision.layer && decision.layer !== anchorLayer ? `${escapeHtml(fileTag(decision.layer))} has` : "This scan has"} ${decision.list.length > 1 ? `${decision.list.length} saved segmentations` : "a saved segmentation"}</div>
              ${decision.list
                .map(
                  (d) => `<div class="flex flex-wrap items-center gap-2 mt-2 text-xs text-slate-300"><span class="flex-1">"${escapeHtml(d.name || d.filename)}" · ${d.head.seq.toLocaleString()} edits ·
                ${d.nextVersion - 1} versions · last change ${escapeHtml(when(d.updated))}</span>${btn("continue", "Continue it", `data-id="${d.id}"`, "dp-btn-primary")}</div>`,
                )
                .join("")}
              <div class="flex flex-wrap gap-2 mt-3">${btn("decide-new", "Not now (keep viewing)")}</div></div>`;
          }
          if (p) {
            const left = Math.max(0, autosaveMs() - (Date.now() - p.lastSnapshotTime));
            html += `<div class="dp-panel"><div class="flex flex-wrap items-baseline justify-between gap-2">
                <div><div class="text-sm font-bold text-slate-100 flex flex-wrap items-center gap-2"><span data-hist="name">${escapeHtml(p.name || p.filename)}</span>${btn(
                  "rename",
                  "Rename…",
                  'title="One new name for the segmentation, its project folder, labels file and colour table (version files keep their names)"',
                )}</div>
                <div class="text-fs11 text-slate-400">on ${escapeHtml(p.filename)} · ${p.dims.join("×")} voxels · labels file <span class="font-mono-tech text-slate-300 break-all dp-copyable-path">${escapeHtml(folder.handle || folder.launcherDir ? shownPath(segFileOf(p)) : segFileOf(p))}</span> · started ${escapeHtml(when(p.created))} ·
                  ${p.head.seq.toLocaleString()} edits · ${versions.length} versions kept</div></div>
                <div class="text-fs11 ${dirtyOps ? "text-sky-300" : "text-emerald-300"}">${
                  dirtyOps ? `${dirtyOps} edits since the last version · next version in ${Math.ceil(left / 60000)} min` : "All edits are in a saved version"
                }</div></div>
              <div class="flex flex-wrap items-center gap-2 mt-3">${btn("save", "Save version now (Ctrl/⌘+S)", "", "dp-btn-primary")}
                ${btn("zip", IS_IPAD ? "Save project (ZIP) to Files" : "Save project (ZIP)")}${btn("dl-latest", `Download labels (.${escapeHtml(segFormatParts(p.segFormat).ext)})`)}
                ${autosaveInput}${btn("close-seg", "Close segmentation", "", "dp-btn-danger")}</div>
              <div class="flex flex-wrap gap-2 mt-2">${importBtns}</div></div>`;
          } else if (!decision) {
            html += `<div class="dp-panel text-xs text-slate-300">${
              isDemo
                ? "The demo phantom is not tracked. Open a scan (Ctrl/⌘+O or drag and drop), then create a segmentation: every edit is then journaled and versions are saved automatically."
                : "MARVIN is a viewer until you create a segmentation for this scan: Layers ▸ New segmentation…, or simply start painting."
            }<div class="flex flex-wrap items-center gap-2 mt-2">${!isDemo && anchorLayer ? btn("new-seg", "New segmentation…", "", "dp-btn-primary") : ""}${importBtns}${autosaveInput}</div></div>`;
          }
          const storeLine =
            storage === "idb"
              ? `Browser storage (IndexedDB)${persisted ? ", persistent" : ", may be cleared by the browser when space runs low or after weeks unused (Safari: 7 days)"}`
              : "Memory only: this browser blocks storage here, so versions disappear when the page closes. Use Export ZIP.";
          const folderLine = !p
            ? FOLDER_SUPPORTED
              ? "Project folder: chosen when you create a segmentation (normally the scan's folder)."
              : "Project folder: not available in this browser (Safari, iPad, Firefox): segmentations live in browser storage; save the project ZIP to Files regularly."
            : folder.state === "unsupported"
              ? "Project folder: not available in this browser (Safari, iPad, Firefox). Save the project ZIP to Files regularly."
              : folder.state === "ok"
                ? `Project folder: <b class="font-mono-tech break-all" data-hist="folder-path">${escapeHtml(shownPath("", true))}</b> — current labels, versions, transforms and history.jsonl are written there.${
                    paths.project ? "" : ` <span class="text-amber-300">Full path unknown: use Set full path… to show it everywhere.</span>`
                  }`
                : folder.state === "missing"
                  ? `<span class="text-amber-300 font-bold">Project folder not found:</span> <b class="font-mono-tech break-all" data-hist="folder-path">${escapeHtml(shownPath("", true))}</b> ${
                      folder.error ? escapeHtml(folder.error) : "was renamed, moved or deleted"
                    }. Nothing is written to disk until you find it; your edits are safe in this browser.`
                  : folder.state === "permission"
                  ? `Project folder <b class="font-mono-tech break-all" data-hist="folder-path">${escapeHtml(shownPath("", true))}</b> needs permission again.`
                  : folder.state === "error"
                    ? `Project folder error: ${escapeHtml(folder.error)}`
                    : "Project folder: none (browser storage only). Choose one to also get the labels and every version as ordinary files.";
          html += `<div class="dp-panel text-fs11 text-slate-300 space-y-1.5">
            <div>${storeLine}${est && est.quota ? ` · using ${fmtBytes(est.usage || 0)} of ${fmtBytes(est.quota)}` : ""}</div>
            <div class="flex flex-wrap items-center gap-2">${folderLine}
              ${folder.state === "missing" && p ? btn("folder-find", "Find project folder…", 'title="Point to the project folder where it is now (its project.json must belong to this segmentation)"', "dp-btn-primary") : ""}
              ${folder.state === "unsupported" || !p ? "" : folder.state === "permission" ? btn("folder-reconnect", "Reconnect folder", "", "dp-btn-primary") : btn("folder-choose", folder.state === "ok" ? "Change folder" : folder.state === "missing" ? "Use another folder…" : "Choose project folder")}
              ${folder.handle && p && folder.state !== "missing" ? btn("folder-path", paths.project ? "Change full path…" : "Set full path…", 'title="Type or paste where this folder is on the computer"') : ""}
              ${(folder.handle || folder.launcherDir) && p && paths.project && folder.state !== "missing" ? btn("copy-path", "Copy path", `data-path="${escapeHtml(shownPath("", true))}"`) : ""}
              ${folder.handle || folder.launcherDir ? btn("folder-forget", "Stop using folder") : ""}</div>
            ${lastError ? `<div class="text-rose-300">${escapeHtml(lastError.message)} ${btn("clear-error", "Dismiss")}</div>` : ""}</div>`;
          if (p) {
            html += `<div class="dp-section-title">Versions</div><div class="dp-table-wrap"><table class="dp-table"><thead><tr>
              <th>#</th><th>Saved</th><th>Kind</th><th>Name · file</th><th class="text-right">Edits</th><th class="text-right">Labelled voxels</th><th class="text-right">Size</th><th></th></tr></thead><tbody>`;
            for (const v of versions)
              html += `<tr><td class="font-mono-tech">v${v.num}</td><td>${escapeHtml(when(v.time))}</td>
                <td><span class="dp-kind dp-kind-${v.kind}">${v.kind}</span></td><td>${escapeHtml(v.name)}${
                  folder.state === "ok" && v.file
                    ? `<div class="font-mono-tech text-fs10 text-slate-400 break-all" data-hist="vpath">${escapeHtml(shownPath(`versions/${v.file}`))}</div>`
                    : ""
                }</td>
                <td class="text-right">${(v.ops || 0).toLocaleString()}</td><td class="text-right">${(v.labelled || 0).toLocaleString()} (${v.labels || 0} IDs)</td>
                <td class="text-right">${fmtBytes(v.bytes)}</td>
                <td class="whitespace-nowrap">${btn("restore-v", "Restore", `data-num="${v.num}"`)}${btn("dl-v", "⬇", `data-num="${v.num}" title="Download this version (.nii.gz)"`)}${
                  folder.state === "ok" && v.file && paths.project ? btn("copy-path", "⧉", `data-path="${escapeHtml(shownPath(`versions/${v.file}`))}" title="Copy the full path of this version's file"`) : ""
                }</td></tr>`;
            html += `</tbody></table></div>`;
            html += `<div class="dp-section-title">Edit journal <span class="text-slate-500 font-normal">(newest first; restore any step since edit ${Math.max(
              p.journalFrom - 1,
              minVersionSeq,
            )})</span></div><div class="dp-table-wrap"><table class="dp-table"><thead><tr><th>Edit</th><th>Time</th><th>Action</th><th class="text-right">Voxels</th><th></th></tr></thead><tbody>`;
            for (const op of ops)
              html += `<tr><td class="font-mono-tech">${op.seq}</td><td>${escapeHtml(when(op.time))}</td><td>${escapeHtml(op.name)}</td>
                <td class="text-right">${(op.n || 0).toLocaleString()}</td><td>${btn("restore-s", "Restore to here", `data-seq="${op.seq}"`)}</td></tr>`;
            if (!ops.length) html += `<tr><td colspan="5" class="text-slate-500">No edits yet</td></tr>`;
            html += `</tbody></table></div>`;
            if (ops.length >= modalView.journal) html += `<div class="mt-1">${btn("more-journal", "Show more edits")}</div>`;
          }
          const others = projects.filter((x) => !p || x.id !== p.id);
          const otherDirs = new Map();
          for (const o of others) otherDirs.set(o.id, await projectDirOf(o));
          if (token !== renderModal.token) return;
          if (others.length) {
            html += `<div class="dp-section-title">Other segmentations in this browser</div><div class="dp-table-wrap"><table class="dp-table"><thead><tr>
              <th>Scan</th><th>Grid</th><th>Last change</th><th class="text-right">Edits</th><th></th></tr></thead><tbody>`;
            for (const o of others)
              html += `<tr><td>${escapeHtml(o.name ? `${o.name} · ${o.filename}` : o.filename)}${o.imported ? ' <span class="text-slate-500">(imported)</span>' : ""}${
                otherDirs.get(o.id)
                  ? `<div class="font-mono-tech text-fs10 text-slate-400 break-all" data-hist="other-path">${escapeHtml(otherDirs.get(o.id))}</div>`
                  : '<div class="text-fs10 text-slate-500">browser storage only</div>'
              }</td><td>${(o.dims || []).join("×")}</td>
                <td>${escapeHtml(when(o.updated))}</td><td class="text-right">${o.head.seq.toLocaleString()}</td>
                <td class="whitespace-nowrap">${anchorLayer && !isDemo && (layers.some((x) => x.kind === "volume" && x.fingerprint && workspaceKey(x) === o.key) || sameGeometry(o)) ? btn("continue", "Continue", `data-id="${o.id}"`, "dp-btn-primary") : ""}
                ${p && sameGeometry(o) ? btn("load-into", "Copy into this segmentation", `data-id="${o.id}"`) : ""}
                ${btn("rename-other", "Rename…", `data-id="${o.id}" title="Continue it to rename"`)}${btn("dl-other", "⬇ labels", `data-id="${o.id}"`)}${btn("zip-other", "ZIP", `data-id="${o.id}"`)}${btn("del-other", "Delete", `data-id="${o.id}" title="Deletes the stored history of this segmentation in this browser. Cannot be undone (export a ZIP first)."`, "dp-btn-danger")}</td></tr>`;
            html += `</tbody></table></div>`;
          }
          if (typeof recentSavedPaths !== "undefined" && Array.isArray(recentSavedPaths) && recentSavedPaths.length) {
            html += `<div class="dp-section-title">Recent saved paths (this session)</div><div class="dp-panel space-y-1 text-fs11">`;
            for (const rp of recentSavedPaths.slice(0, 12)) {
              html += `<div class="flex items-center gap-2"><span class="dp-copyable-path font-mono-tech text-slate-200 break-all flex-1">${escapeHtml(rp.path)}</span>${btn("copy-path", "Copy", `data-path="${escapeHtml(rp.path)}"`)}</div>`;
            }
            html += `</div>`;
          }
          body.innerHTML = html;
        }
        function bindModal() {
          const body = document.getElementById("historyModalBody");
          if (!body) return;
          body.addEventListener("change", (e) => {
            if (e.target.dataset && e.target.dataset.act === "autosave") {
              setAutosaveMinutes(e.target.value).then((v) => {
                e.target.value = v;
                showToast(`A version is saved every ${v} min while there are new edits`);
              });
              return;
            }
            const input = e.target.closest('input[data-act="import"]');
            if (input && input.files && input.files[0]) {
              const f = input.files[0];
              input.value = "";
              importZip(f);
            }
          });
          body.addEventListener("click", async (e) => {
            const b = e.target.closest("button[data-act]");
            if (!b) return;
            const act = b.dataset.act,
              num = Number(b.dataset.num),
              seq = Number(b.dataset.seq),
              id = b.dataset.id;
            if (act === "decide-restore") return resolveDecision("restore");
            if (act === "decide-new") return resolveDecision("new");
            if (act === "continue") {
              const o = await sGet("projects", id);
              decision = null;
              hideBanner();
              if (o) await continueProject(o);
              return;
            }
            if (act === "close-seg") {
              if (!window.confirm("Save and close the segmentation? The app becomes a viewer; the segmentation is offered again when you open this scan.")) return;
              return closeSegmentation();
            }
            if (act === "new-seg") {
              closeModal("historyModal");
              return openNewSegmentationDialog({});
            }
            if (act === "open-folder") {
              try {
                const d = await window.showDirectoryPicker({ id: "mni-displaypad-project", mode: "readwrite" });
                return importProjectFolder(d);
              } catch (err) {
                if (err && err.name !== "AbortError") showToast(`Folder: ${err.message}`);
                return;
              }
            }
            if (act === "save") return promptSaveVersion();
            if (act === "zip") return exportZip();
            if (act === "dl-latest") return project && downloadLatest(project.id);
            if (act === "folder-choose") return chooseFolder();
            if (act === "folder-find") return findFolder();
            if (act === "rename") return promptRename();
            if (act === "rename-other") return showToast("Continue that segmentation first (Continue), then use Rename…: its files are renamed while it is open");
            if (act === "folder-reconnect") return reconnectFolder();
            if (act === "folder-forget") return forgetFolder();
            if (act === "folder-path") return promptLocation();
            if (act === "copy-path") return copyText(b.dataset.path || "");
            if (act === "clear-error") {
              lastError = null;
              updateStatusChip();
              return renderModal();
            }
            if (act === "restore-v") return restoreVersion(num);
            if (act === "dl-v") return project && downloadVersion(project.id, num);
            if (act === "restore-s") return restoreToStep(seq);
            if (act === "more-journal") {
              modalView.journal += 200;
              return renderModal();
            }
            const other = id ? await sGet("projects", id) : null;
            if (act === "load-into" && other) return restoreToStep(other.head.seq, other);
            if (act === "dl-other" && other) return downloadLatest(other.id);
            if (act === "zip-other" && other) return exportZip(other.id);
            if (act === "del-other" && other) {
              if (!window.confirm(`Delete the stored history of "${other.filename}" (${other.head.seq} edits)? Export a ZIP first if unsure.`)) return;
              await deleteProjectData(other.id);
              showToast(`Deleted the history of ${other.filename}`);
              return renderModal();
            }
          });
        }

        // ---------- start-up ----------
        async function init() {
          bindModal();
          ready = (async () => {
            try {
              db = await openDB();
              storage = "idb";
            } catch (err) {
              console.warn("History: IndexedDB unavailable, keeping versions in memory", err);
              db = null;
              storage = "memory";
            }
            try {
              if (navigator.storage && navigator.storage.persisted) persisted = await navigator.storage.persisted();
            } catch (e) {}
            try {
              const s = await sGet("settings", "autosaveMin");
              if (s && s.value) autosaveMinGlobal = clampMin(s.value);
            } catch (e) {}
          })();
          await ready;
          updateStatusChip();
          setInterval(tick, 15000);
          window.addEventListener("beforeunload", (e) => {
            if (edit.active) commitEdit();
            if (pendingWrites > 0 || (storage === "memory" && project && project.head.seq > 0)) {
              e.preventDefault();
              e.returnValue = "";
            }
          });
          // a project folder renamed, moved or deleted in Explorer while MARVIN is open
          window.addEventListener("focus", async () => {
            if (!project || folder.state !== "ok") return;
            try {
              if ((await verifyFolder()) === "missing") showToast(missingFolderText());
            } catch (e) {}
          });
          document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "hidden") {
              if (edit.active) commitEdit(); // e.g. iPad app switch in the middle of a stroke
              flushHistoryLines();
            }
          });
          showRecoveryBanner().catch(() => {});
        }
        function tick() {
          updateStatusChip();
          flushHistoryLines();
          if (!project || !dirtyOps || snapshotPromise) return;
          if (Date.now() - project.lastSnapshotTime >= autosaveMs()) snapshot("auto").catch(reportError);
        }
        async function setAutosaveMinutes(m) {
          const v = clampMin(m);
          autosaveMinGlobal = v;
          try {
            await sPut("settings", { id: "autosaveMin", value: v });
          } catch (e) {}
          if (project) {
            project.autosaveMin = v;
            logEvent({ type: "setting", autosaveMinutes: v });
          }
          updateStatusChip();
          return v;
        }

        return {
          init,
          recordOp,
          saveProjectMetaSoon,
          writeProjectJsonSoon,
          recentProjects,
          updateStatusChip,
          beforeWorkspaceChange,
          openProjectForWorkspace,
          openModal: openModalView,
          modalClosed,
          promptSaveVersion,
          snapshot,
          noteExport,
          importZip,
          exportZip,
          restoreVersion,
          restoreToStep,
          logEvent,
          createSegmentationProject,
          closeSegmentation,
          continueProject,
          checkLayerForProjects,
          setAutosaveMinutes,
          chooseFolder,
          findFolder,
          linkProjectFolder,
          verifyFolder,
          renameProject,
          promptRename,
          folderInfo,
          projectPath: shownPath,
          locate,
          locations: loadLocations, // [{ handle, path }] of the folders picked once (28_pathlist.js)
          askLocation,
          setLocation,
          promptLocation,
          refreshPaths,
          refreshLayerPaths,
          joinPath,
          pathSep,
          cleanPath,
          copyText,
          DOWNLOADS_PLACE,
          writeProjectFile,
          importProjectFolder,
          saveOrShare,
          downloadCurrent: () => project && downloadLatest(project.id),
          segmentationName: () => (project ? project.name || project.filename : null),
          slug,
          autosaveMinutes: () => clampMin((project && project.autosaveMin) || autosaveMinGlobal),
          // for the self-test
          _sessionEvents: () => sessionEvents.slice(),
          _encodeOp: encodeOp,
          _applyOpBytes: applyOpBytes,
          get project() {
            return project;
          },
          get storage() {
            return storage;
          },
        };
      })();
