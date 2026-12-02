      /*************************************************************************
       * 20. OPENING FILES: several at once, as layers, full precision or 8-bit
       *************************************************************************/
      // Every file gets a role: volume (MRI), label map (shown with a colour table),
      // segmentation (editable labels on the view grid), transform, colour table, tag
      // points, or annotation project (.zip / project folder). Files load in this order:
      // colour tables, volumes, label maps, segmentations, transforms, tags.
      // Volumes load either at full precision (Float32, 4 bytes per voxel) or in 8-bit
      // compact mode (1 byte per voxel): the intensities between two robust percentiles
      // (default 1 % and 99 %, zeros ignored) are scaled linearly to 0…255; values outside
      // are clipped. NIfTI files are read twice in compact mode (statistics, then
      // quantisation) so the full-precision copy never exists.
      // v5.0c: surfaces (FreeSurfer, GIFTI, MNI / Wavefront .obj) and surface colours (curv, sulc,
      // thickness, .annot, .shape.gii / .func.gii / .label.gii) open after the volumes (section 33)
      const ROLE_ORDER = { lut: 0, volume: 1, labels: 2, segmentation: 3, xfm: 4, tag: 5, tag_display: 5, tag_register: 5.1, surface: 5.5, overlay: 5.7, project: 6, skip: 9 };
      const ROLE_NAMES = {
        volume: "Volume (MRI)",
        labels: "Label map + colour table",
        segmentation: "Segmentation (edit)",
        xfm: "Transform → selected layer",
        lut: "Colour table",
        tag_display: "Tag points → Display",
        tag_register: "Landmarks → Register",
        surface: "Surface (3D + outlines)",
        overlay: "Surface colours → surface",
        project: "Segmentation project",
        skip: "Skip",
      };
      const openUI = {
        rows: [],
        replace: false,
        pct: [1, 99],
        // v5.0c (the 5.0c request list item 8): zeros count in the 8-bit range unless Settings ▸ Files says
        // "Left out" (openFilesDialog starts the checkbox from the setting)
        ignoreZero: false,
        defaultMode: "full",
        folder: null, // FileSystemDirectoryHandle chosen with "Open folder…"
        fileHandles: new Map(), // name → FileSystemFileHandle (Chrome / Edge picker)
      };
      let lastScanLocation = null; // { dir } or { file } handle of the reference scan, for project folders
      const FSA_OPEN = typeof window.showOpenFilePicker === "function";
      const FSA_DIR = typeof window.showDirectoryPicker === "function";

      function fileBase(name) {
        return String(name || "volume")
          .replace(/\.(nii|mnc|img|hdr)(\.gz)?$|\.mg[hz]$/i, "")
          .replace(/\.gz$/i, "");
      }
      // ---------- MARVIN 1.1: label map or scan, from the name ----------
      // The words of a file name that mark a label map. WHOLE words
      // only, so "brainmask", "wmparc" or "synthseg" are not label words; "roi" is not
      // in the list any more (it usually means a cropped region of interest, which is a scan).
      // 5.0d looked for these letters anywhere in the name (and "roi").
      const LABEL_NAME_WORDS = new Set(["seg", "segmentation", "label", "labels", "mask", "masks", "aseg", "aparc", "dseg", "parc", "atlas"]);

      // The words of a file name: the lower-case name split at every character that is not a letter or
      // a digit (_ - . + space …), empty pieces dropped.
      // Example: nameWords("case-01_aparc+aseg.nii.gz") -> ["case", "01", "aparc", "aseg", "nii", "gz"].
      function nameWords(name) {
        // `split(/[^a-z0-9]+/)`: the regular expression is one or more (+) characters that are NOT ([^ … ])
        // a lower-case letter a-z or a digit 0-9; split cuts the text at each such run
        const pieces = String(name || "").toLowerCase().split(/[^a-z0-9]+/);
        // filter keeps the non-empty pieces (a name starting with "." gives an empty first piece)
        return pieces.filter((piece) => piece.length > 0);
      }

      // True when one word of the name (nameWords) is a label word (LABEL_NAME_WORDS).
      // Examples: "aseg.mgz" true, "mov_labels.nii.gz" true, "brainmask.mgz" false, "T1_roi.mnc" false.
      function nameSaysLabels(name) {
        const words = nameWords(name);
        return words.some((word) => LABEL_NAME_WORDS.has(word));
      }

      // MARVIN 1.5: distinguish 1-volume Display tag files (`Tags_for_MarvinDisplay.tag`) from
      // 2-volume Register landmark files (`Landmarks_for_MarvinRegister.tag`). Authoritative header
      // inspection (`Volumes = 2` vs `Volumes = 1`) always wins when text is available.
      function detectTagRoleFromText(text, fileName = "") {
        const head = String(text || "").slice(0, 600);
        const m = /^\s*Volumes\s*=\s*(\d+)/im.exec(head);
        if (m) {
          const nVols = Number(m[1]);
          if (nVols === 2) return "tag_register";
          if (nVols === 1) return "tag_display";
        }
        const low = String(fileName || "").toLowerCase();
        if (/landmarks_for_marvinregister|landmarks?\.tag$/.test(low)) return "tag_register";
        return "tag_display";
      }

      function guessRole(name) {
        const n = String(name).toLowerCase();
        if (/\.zip$/.test(n)) return "project";
        if (/\.tag$/.test(n)) {
          if (/landmarks_for_marvinregister|landmarks?\.tag$/.test(n)) return "tag_register";
          return "tag_display";
        }
        if (/\.(xfm|lta|tfm|mat)$/.test(n) || /(affine|transform|_to_|2std|warp).*\.txt$/.test(n)) return "xfm";
        if (/\.(txt|tsv|csv|json|ctbl|lut)$/.test(n)) return "lut";
        // MARVIN 1.1: whole words of the name, not pieces of words (nameSaysLabels below)
        if (/\.(nii|mnc)(\.gz)?$|\.img$|\.mg[hz]$/.test(n)) return nameSaysLabels(n) ? "labels" : "volume";
        if (typeof surfRoleFromName === "function") return surfRoleFromName(n);
        return "skip";
      }

      // ---------- quick look at a header (no voxels read; MINC 2 is not opened) ----------
      async function probeFile(file) {
        try {
          const o = await openNeuroBlob(file, file.name, false, true);
          o.close();
          if (o.kind === "minc2-probe") return { kind: "minc2", count: 0, approx: true };
          if (!o.layout) return { kind: o.kind };
          return { kind: o.kind, dims: o.layout.dims, count: o.layout.count, datatype: o.layout.meta.datatype, meta: o.layout.meta };
        } catch (err) {
          return { kind: "error", error: err.message };
        }
      }
      // Peak bytes while loading and bytes kept afterwards
      function estimateRow(row) {
        const p = row.probe || {};
        let N = p.count || 0;
        if (!N && p.kind === "minc2") N = Math.round((row.file.size * (/\.gz$/i.test(row.file.name) ? 3 : 1)) / 2);
        const mincTemp = p.kind === "minc1" || p.kind === "minc2";
        const fileCopy = p.kind === "minc2" ? row.file.size * (/\.gz$/i.test(row.file.name) ? 4 : 2) : 0;
        if (row.role === "volume") {
          if (row.mode === "compact") return { keep: N, peak: N + (mincTemp ? 4 * N : 0) + fileCopy, approx: !p.count };
          return { keep: 4 * N, peak: 4 * N + fileCopy, approx: !p.count };
        }
        if (row.role === "labels" || row.role === "segmentation") return { keep: N, peak: N + (mincTemp ? 4 * N : 0) + fileCopy, approx: !p.count };
        return { keep: 0, peak: 0 };
      }

      // ---------- sinks used while streaming ----------
      // Content fingerprint: 4096 voxel values spread over the file, in file order. It does
      // not depend on the loading mode, so a project finds its scan in full or 8-bit mode.
      function makeFingerprintTap(count, sink) {
        const f32 = new Float32Array(1),
          u32 = new Uint32Array(f32.buffer);
        let pos = 0,
          k = 0,
          h1 = 2166136261,
          h2 = 0x9e3779b9;
        let target = 0;
        const tap = (vals, cnt) => {
          while (k < 4096 && target < pos + cnt) {
            const v = vals[target - pos];
            f32[0] = v === v ? v : 0;
            const b = u32[0];
            h1 = Math.imul(h1 ^ b, 16777619) >>> 0;
            h2 = Math.imul(h2 ^ b, 2246822519) >>> 0;
            k++;
            target = Math.floor((k * count) / 4096);
          }
          pos += cnt;
          return sink(vals, cnt);
        };
        tap.digest = () => h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
        return tap;
      }
      // (grid of the file as stored, so v4.0 projects of reoriented scans keep their key)
      function layerFingerprint(meta, hash) {
        const dims = meta.fileDims || meta.dims,
          A = meta.fileAffine || meta.affine4x4;
        return `${dims.join("x")}|${A.slice(0, 3).flat().map((v) => (+v).toFixed(4)).join(",")}|${hash}`;
      }
      // Statistics for 8-bit mode: exact min / max, and up to 4 M values for percentiles
      function makeStatsSink(count, ignoreZero) {
        const step = Math.max(1, Math.ceil(count / 4e6));
        const sample = new Float32Array(Math.ceil(count / step) + 1);
        const st = { min: Infinity, max: -Infinity, n: 0, sample, step };
        let pos = 0;
        const sink = (vals, cnt) => {
          let mn = st.min,
            mx = st.max;
          for (let q = 0; q < cnt; q++) {
            const v = vals[q];
            if (v < mn) mn = v;
            if (v > mx) mx = v;
          }
          st.min = mn;
          st.max = mx;
          let first = (step - (pos % step)) % step;
          for (let q = first; q < cnt; q += step) {
            const v = vals[q];
            if (!Number.isFinite(v) || (ignoreZero && v === 0)) continue;
            sample[st.n++] = v;
          }
          pos += cnt;
        };
        sink.stats = st;
        return sink;
      }
      function robustRange(st, pct) {
        const n = st.n;
        let lo = st.min,
          hi = st.max;
        if (!Number.isFinite(lo) || !Number.isFinite(hi)) lo = hi = 0;
        if (n > 0) {
          const s = st.sample.subarray(0, n).sort();
          const at = (p) => s[Math.min(n - 1, Math.max(0, Math.round((p / 100) * (n - 1))))];
          lo = at(pct[0]);
          hi = at(pct[1]);
        }
        if (!(hi > lo)) hi = lo + (st.max > lo ? st.max - lo : 1);
        return [lo, hi];
      }
      // Quantising sink: real value → 0…255 at its native index.
      // MARVIN 1.2: when non-finite voxels appear, allocate a 1-bit nanMask on demand (zero overhead
      // for ordinary volumes without NaNs) so 8-bit compact mode still renders NaN transparently or coloured.
      function quantSink(dest, P, lo, hi) {
        const k = 255 / (hi - lo);
        let nanMask = null;
        const markNaN = (index) => {
          if (!nanMask) nanMask = new Uint8Array((dest.length + 7) >> 3);
          nanMask[index >> 3] |= 1 << (index & 7);
        };
        const q8 = (v, index) => {
          if (!Number.isFinite(v)) {
            markNaN(index);
            return 0;
          }
          let q = Math.round((v - lo) * k);
          return q > 0 ? (q < 255 ? q : 255) : 0;
        };
        const sink = (vals, count) => {
          if (P.identity) {
            const o = P.n;
            for (let q = 0; q < count; q++) dest[o + q] = q8(vals[q], o + q);
            P.n += count;
            return;
          }
          let { c0, c1, c2, idx } = P;
          const [, l1, l2] = P.len,
            [s0, s1, s2] = P.st;
          for (let q = 0; q < count; q++) {
            dest[idx] = q8(vals[q], idx);
            idx += s2;
            if (++c2 === l2) {
              c2 = 0;
              idx += s1 - l2 * s2;
              if (++c1 === l1) {
                c1 = 0;
                idx += s0 - l1 * s1;
                c0++;
              }
            }
          }
          Object.assign(P, { c0, c1, c2, idx });
          P.n += count;
        };
        sink.getNanMask = () => nanMask;
        return sink;
      }
      async function quantiseFloat32(src, pct, ignoreZero) {
        const st = makeStatsSink(src.length, ignoreZero);
        const CH = 1 << 22;
        for (let s = 0; s < src.length; s += CH) {
          st(src.subarray(s, Math.min(src.length, s + CH)), Math.min(CH, src.length - s));
          await yieldToUI();
        }
        const [lo, hi] = robustRange(st.stats, pct);
        const out = new Uint8Array(src.length);
        const P = makePlacement([{ name: "zspace", length: 1 }, { name: "yspace", length: 1 }, { name: "xspace", length: src.length }], [src.length, 1, 1]);
        const qs = quantSink(out, P, lo, hi);
        for (let s = 0; s < src.length; s += CH) {
          qs(src.subarray(s, Math.min(src.length, s + CH)), Math.min(CH, src.length - s));
          await yieldToUI();
        }
        return { data: out, nanMask: qs.getNanMask(), lo, hi, min: st.stats.min, max: st.stats.max };
      }

      // Opens a neuro file, retrying with pako for gzip variants the browser rejects
      async function openWithRetry(file, fn) {
        let usePako = false;
        for (let attempt = 0; ; attempt++) {
          let opened = null;
          try {
            ioProgress.read = 0;
            opened = await openNeuroBlob(file, file.name || "volume", usePako);
            return await fn(opened);
          } catch (err) {
            if (err instanceof GzipError && !usePako && attempt === 0 && typeof pako !== "undefined") {
              usePako = true;
              continue;
            }
            throw err;
          } finally {
            if (opened) opened.close();
          }
        }
      }
      function allocOrExplain(Ctor, n, what) {
        try {
          return new Ctor(n);
        } catch (err) {
          throw new Error(
            `Not enough memory for ${what} (${fmtBytes(n * Ctor.BYTES_PER_ELEMENT)}). ${Ctor === Float32Array ? "Load it in 8-bit compact mode, or " : ""}close other layers / tabs.`,
          );
        }
      }

      // ---------- one volume → a layer ----------
      async function loadVolumeLayer(file, { mode = "full", pct = [1, 99], ignoreZero = false } = {}) {
        const name = file.name || "volume";
        let result = null;
        await openWithRetry(file, async (opened) => {
          if (opened.kind === "tag") throw new Error("This is a tag file, not a volume");
          const { layout } = opened;
          const meta = layout.meta,
            count = layout.count;
          const P = makePlacement(layout.fileDims, layout.dims, layout.orient);
          const integerSource = !!(opened.hdr && opened.hdr.integerSource);
          let data,
            nanMask = null,
            scale = 1,
            range,
            compact = null,
            hash;
          if (mode !== "compact") {
            data = allocOrExplain(Float32Array, count, name);
            const tap = makeFingerprintTap(count, floatSink(data, P));
            const scaler = await opened.readInto(tap);
            hash = tap.digest();
            setLoadPhase("Scaling intensities");
            await yieldToUI();
            if (scaler && !scaler.identity) scaler.apply(data);
            range = normalizeToDisplay(data);
            meta.integerSource = integerSource && !(scaler && !scaler.identity);
          } else if (opened.kind === "nifti") {
            setLoadPhase("8-bit pass 1 of 2: statistics");
            const stats = makeStatsSink(count, ignoreZero);
            const tap = makeFingerprintTap(count, stats);
            await opened.readInto(tap);
            hash = tap.digest();
            const [lo, hi] = robustRange(stats.stats, pct);
            data = allocOrExplain(Uint8Array, count, name);
            await openWithRetry(file, async (again) => {
              setLoadPhase("8-bit pass 2 of 2: quantising");
              const qs = quantSink(data, makePlacement(again.layout.fileDims, again.layout.dims, again.layout.orient), lo, hi);
              await again.readInto(qs);
              nanMask = qs.getNanMask();
            });
            scale = 1000 / 255;
            range = [lo, hi];
            compact = { pct: pct.slice(), ignoreZero, min: stats.stats.min, max: stats.stats.max };
            meta.integerSource = false;
          } else {
            // MINC: read once into a temporary Float32 copy (needed for the slice scaling)
            const tmp = allocOrExplain(Float32Array, count, `${name} (temporary copy)`);
            const tap = makeFingerprintTap(count, floatSink(tmp, P));
            const scaler = await opened.readInto(tap);
            hash = tap.digest();
            if (scaler && !scaler.identity) scaler.apply(tmp);
            setLoadPhase("8-bit: quantising");
            const q = await quantiseFloat32(tmp, pct, ignoreZero);
            data = q.data;
            nanMask = q.nanMask;
            scale = 1000 / 255;
            range = [q.lo, q.hi];
            compact = { pct: pct.slice(), ignoreZero, min: q.min, max: q.max };
            meta.integerSource = false;
          }
          result = makeLayer("volume", { meta, data, nanMask, scale, realRange: range, compact, fingerprint: layerFingerprint(meta, hash), name });
        });
        return result;
      }

      // ---------- one label file → an integer array ----------
      async function loadLabelArray(file) {
        let out = null;
        await openWithRetry(file, async (opened) => {
          if (!opened.layout) throw new Error("Not a label volume");
          const { layout } = opened;
          const n = layout.count;
          let arr = new Uint8Array(n);
          const put = (q, r) => {
            if (r > 255 && (arr.BYTES_PER_ELEMENT === 1 || (r > 65535 && arr.BYTES_PER_ELEMENT === 2)))
              arr = r > 65535 ? new Uint32Array(arr) : new Uint16Array(arr);
            arr[q] = r;
          };
          const P = makePlacement(layout.fileDims, layout.dims, layout.orient);
          const needsTemp = opened.kind === "minc1" ? !!opened.hdr.scaling : opened.kind === "minc2";
          if (!needsTemp) await opened.readInto(labelSink(P, put));
          else {
            const raw = allocOrExplain(Float32Array, n, `${file.name} (temporary copy)`);
            const scaler = await opened.readInto(floatSink(raw, P));
            if (scaler && !scaler.identity) scaler.apply(raw);
            labelSink(makePlacement([{ name: "zspace", length: 1 }, { name: "yspace", length: 1 }, { name: "xspace", length: n }], [n, 1, 1]), put)(raw, n);
          }
          out = { meta: layout.meta, labels: arr };
        });
        return out;
      }
      // ---------- MARVIN 1.1: label map or scan, from the voxel values ----------
      // A launcher file given with no role flag ("auto", marvin_open.py) and whose name has no label word
      // is looked at once before it opens. Rule:
      //   label map  <=>  stored type is an integer type
      //                   AND every value is a whole number (|v - round(v)| < 1e-3, after the file's scaling)
      //                   AND at most LABEL_RULE_MAX_VALUES distinct values
      //                   AND 0 is the most frequent value (the background; on a tie the smallest value wins)
      //                   AND equal-neighbour fraction >= LABEL_RULE_MIN_EQUAL_NEIGHBOURS
      //   anything else, or anything unsure: a scan.
      // Equal-neighbour fraction: for each file axis of length >= 2, the share of voxels with a non-zero
      // value whose next voxel along that axis (in the FILE's order) has the same value; then the mean over
      // those axes. Scans 0.07-0.25, label maps 0.82-0.99 (measured on scans and label
      // maps, for example FreeSurfer's sample subject bert: aseg 0.874, wmparc 0.838, brain 0.210).
      // reference_stats in mkdata11.py has the same definitions in Python. Change the two constants here only (0 drops the neighbour
      // condition).
      const LABEL_RULE_MAX_VALUES = 1000;
      const LABEL_RULE_MIN_EQUAL_NEIGHBOURS = 0.6;
      const LABEL_RULE_WHOLE_TOLERANCE = 1e-3;

      // Reads a volume's first 3D frame into a temporary Float32Array in the page's canonical order
      // (x fastest), with the file's intensity scaling applied (MINC image-min / image-max, NIfTI slope).
      // Returns { values, dims, placement, storedInteger, kind } or { storedInteger: false, values: null }
      // when `stopWhenFloat` is true and the stored type is floating point (nothing is read then).
      // `placement` (makePlacement, 08_io.js) keeps the signed strides of the file's axes in the canonical
      // array: labelContentStats uses them to walk the voxels in the file's own order.
      async function readValuesForRole(file, stopWhenFloat) {
        let out = null;
        await openWithRetry(file, async (opened) => {
          if (!opened.layout) throw new Error("not a volume");
          // storedInteger is set by every reader (08_io.js, MARVIN 1.1); undefined (an older reader) = not sure = scan
          const storedInteger = !!(opened.hdr && opened.hdr.storedInteger);
          if (stopWhenFloat && !storedInteger) {
            out = { storedInteger: false, values: null };
            return;
          }
          const layout = opened.layout;
          const placement = makePlacement(layout.fileDims, layout.dims, layout.orient);
          const values = allocOrExplain(Float32Array, layout.count, `${file.name} (looked at once to tell a scan from a label map)`);
          // floatSink writes each streamed value at its canonical index; readInto returns the scaler
          const scaler = await opened.readInto(floatSink(values, placement));
          if (scaler && !scaler.identity) scaler.apply(values);
          out = { storedInteger, values, dims: layout.dims.slice(0, 3), placement, kind: opened.kind };
        });
        return out;
      }

      // The numbers of the rule above for one canonical array.
      // values: Float32Array, canonical order (index = x + nx * (y + ny * z)); dims: [nx, ny, nz];
      // placement: { st: signed canonical strides of the file axes (slowest first), len: their lengths }.
      // Returns { whole, distinct, distinctCapped, mostFrequent, equalNeighbourFraction, axesUsed }.
      // distinct stops counting above LABEL_RULE_MAX_VALUES (distinctCapped true: the rule says scan).
      function labelContentStats(values, dims, placement) {
        const count = values.length;
        // 1. whole numbers and the value counts (a Map from value to count, stopped when too many values)
        let whole = true;
        const counts = new Map();
        let distinctCapped = false;
        for (let n = 0; n < count; n++) {
          const v = values[n];
          // NaN gives false in the comparison, so a NaN voxel makes the file "not whole" (as numpy does)
          if (!(Math.abs(v - Math.round(v)) < LABEL_RULE_WHOLE_TOLERANCE)) {
            whole = false;
            break;
          }
          if (!distinctCapped) {
            const seen = counts.get(v);
            if (seen === undefined) {
              if (counts.size >= LABEL_RULE_MAX_VALUES) distinctCapped = true;
              else counts.set(v, 1);
            } else counts.set(v, seen + 1);
          }
        }
        const stats = { whole, distinct: counts.size, distinctCapped, mostFrequent: null, equalNeighbourFraction: null, axesUsed: 0 };
        if (!whole || distinctCapped) return stats;
        // 2. the most frequent value; on a tie the smallest value (numpy.unique sorts, argmax takes the first)
        let bestValue = null;
        let bestCount = -1;
        for (const [value, seen] of counts) {
          if (seen > bestCount || (seen === bestCount && value < bestValue)) {
            bestValue = value;
            bestCount = seen;
          }
        }
        stats.mostFrequent = bestValue;
        // 3. equal-neighbour fraction, per FILE axis, in the file's direction
        const [nx, ny, nz] = dims;
        const canonicalStride = [1, nx, nx * ny];
        const fractions = [];
        for (let a = 0; a < placement.st.length; a++) {
          const fileStride = placement.st[a];
          const axisLength = placement.len[a];
          // the reference skips axes shorter than 2 voxels (no pairs there)
          if (axisLength < 2) continue;
          // the canonical axis w of this file axis: |stride| and length both match
          let w = -1;
          for (let c = 0; c < 3; c++) if (canonicalStride[c] === Math.abs(fileStride) && dims[c] === axisLength) w = c;
          if (w < 0) return stats; // unexpected layout: unsure, so the caller opens a scan
          const step = canonicalStride[w];
          // forward: the file's next voxel is the canonical next voxel; else the canonical previous one
          const forward = fileStride > 0;
          let nonZero = 0;
          let equal = 0;
          for (let z = 0; z < nz; z++)
            for (let y = 0; y < ny; y++)
              for (let x = 0; x < nx; x++) {
                const coordinate = w === 0 ? x : w === 1 ? y : z;
                if (coordinate === dims[w] - 1) continue; // no next voxel along w
                const n = x + nx * (y + ny * z);
                // first = the voxel the file reaches first; second = its next voxel in the file
                const first = forward ? values[n] : values[n + step];
                const second = forward ? values[n + step] : values[n];
                if (first !== 0) {
                  nonZero++;
                  if (first === second) equal++;
                }
              }
          // an axis with no non-zero voxel counts as 1.0, as in the reference
          fractions.push(nonZero ? equal / nonZero : 1.0);
        }
        stats.axesUsed = fractions.length;
        if (fractions.length) stats.equalNeighbourFraction = fractions.reduce((sum, f) => sum + f, 0) / fractions.length;
        return stats;
      }

      // The rule of this section on the numbers of labelContentStats: true = label map.
      function contentSaysLabels(stats) {
        if (!stats.whole || stats.distinctCapped) return false;
        if (stats.mostFrequent !== 0) return false;
        if (stats.equalNeighbourFraction === null) return false;
        return stats.equalNeighbourFraction >= LABEL_RULE_MIN_EQUAL_NEIGHBOURS;
      }

      // The role of one image file whose role is "auto" (launcher, no role flag). mode = "full" or
      // "compact" (8-bit compact mode decides from the name only, as the plan says).
      // Returns { role: "volume" | "labels", reason } (reason: plain words, shown in the launcher Details
      // and checked by tests_v11.js).
      async function decideAutoImageRole(file, mode) {
        const nameHint = nameSaysLabels(file.name);
        if (mode === "compact") return { role: nameHint ? "labels" : "volume", reason: nameHint ? "name (8-bit mode: name only)" : "no label word in the name (8-bit mode: name only)" };
        try {
          if (nameHint) {
            // a label word: a label map unless a value is not a whole number (then it is a scan after all)
            // (whole is checked after the file's scaling, so a scaled integer file counts as it is shown)
            const got = await readValuesForRole(file, false);
            const stats = labelContentStats(got.values, got.dims, got.placement);
            return stats.whole ? { role: "labels", reason: "label word in the name, whole values" } : { role: "volume", reason: "label word in the name, but values are not whole numbers" };
          }
          const got = await readValuesForRole(file, true);
          if (!got.storedInteger) return { role: "volume", reason: "floating-point type" };
          const stats = labelContentStats(got.values, got.dims, got.placement);
          const labels = contentSaysLabels(stats);
          const fraction = stats.equalNeighbourFraction === null ? "–" : stats.equalNeighbourFraction.toFixed(3);
          return {
            role: labels ? "labels" : "volume",
            reason: `contents: ${stats.whole ? "whole" : "not whole"}, ${stats.distinctCapped ? `> ${LABEL_RULE_MAX_VALUES}` : stats.distinct} values, most frequent ${stats.mostFrequent}, equal neighbours ${fraction}`,
            stats,
          };
        } catch (err) {
          // unreadable here: openFiles will report the error when it opens the file as a scan
          return { role: "volume", reason: `not looked at (${(err && err.message) || err})` };
        }
      }

      function labelIdsOf(arr) {
        const seen = new Set();
        if (arr instanceof Uint8Array || arr instanceof Uint16Array) {
          const c = new Uint8Array(arr instanceof Uint8Array ? 256 : 65536);
          for (let n = 0; n < arr.length; n++) c[arr[n]] = 1;
          for (let id = 1; id < c.length; id++) if (c[id]) seen.add(id);
        } else for (let n = 0; n < arr.length; n++) if (arr[n]) seen.add(arr[n]);
        return seen;
      }

      // ---------- the first volume becomes the view grid ----------
      function installAnchorLayer(L) {
        isDemo = false;
        resetLayers();
        setWorkspace(L.meta, { t1: L.data, labels: null, scale: L.scale });
        realRange.T1 = L.realRange;
        L.disp = { lutName: settingsDefaultLut(), lutInvert: false, lutMin: 0, lutMax: 1000, under: false, over: false };
        layers.push(L);
        anchorLayer = selectedLayer = L;
        dispLayer = null;
        setDispLayer(L);
        updateLayerMatrices();
        histogramStale = true;
        computeVolumeHistogram();
        autoRangeLUT(true);
        captureDisp(L);
        renderHeaderInspectorModal();
        renderLayersPanelSoon();
      }
      function addVolumeLayer(L) {
        // v5.0: every volume opens with the same colour map (Settings, gray unless changed) at
        // 100 % opacity; nothing is guessed from the order or the file name.
        // v5.0c (the 5.0c request list item 8): its voxels below Mmin are shown (under: false) unless
        // Settings ▸ Files ▸ "Voxels below Mmin in a new volume" is Transparent (as in 5.0b)
        L.disp = { lutName: settingsDefaultLut(), lutInvert: false, lutMin: 0, lutMax: 1000, under: settingsNewBackgroundHidden(), over: false };
        L.opacity = 1;
        addLayer(L);
        histogramStale = true;
        computeVolumeHistogram();
        autoRangeLUT(true);
        captureDisp(L);
      }

      // MARVIN 1.1: the launcher's --colormap and --opacity for one volume layer L (item `it` of
      // openFiles). it.colormap is a key of LUT_NAMES (checked before, launcherItemFor); it.opacity 0…1.
      // The layer shown in the Colour panel (dispLayer) keeps its colour map in `state`, so changeLUT
      // (02_luts.js) is used for it; any other layer keeps it in L.disp.
      function applyFileOptionsToVolume(L, it) {
        if (it.colormap && LUT_NAMES[it.colormap]) {
          if (L === dispLayer) changeLUT(it.colormap);
          else L.disp.lutName = it.colormap;
        }
        if (typeof it.opacity === "number" && it.opacity >= 0 && it.opacity <= 1) L.opacity = it.opacity;
      }

      // ---------- the batch loader ----------
      // items: [{ file, role, mode }] ; opts: { replace, pct, ignoreZero }
      // MARVIN 1.1: items may carry colormap, opacity, lutTable { rows, name } (launcher per-file
      // options); opts may carry keepGoing (go on after a failed file), failures (an array the failed files are
      // pushed to) and unattended (--png: no dialogs).
      async function openFiles(items, opts = {}) {
        if (ioProgress.active) return showToast("Another file is still loading");
        const list = items.filter((it) => it.role !== "skip").sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role]);
        if (!list.length) return;
        // MARVIN 1.1: label maps are drawn on top of a scan. When no scan is open
        // (or only the demo phantom) and this batch has no scan either, the first label file is opened as
        // the scan, with a note, instead of stopping with "Open the scan first". The item is copied, so the
        // caller's list does not change. Sorting again keeps it before the other label files.
        const safetyNotes = [];
        const noScanOpen = !anchorLayer || isDemo;
        const batchHasScan = list.some((it) => it.role === "volume");
        if (noScanOpen && !batchHasScan) {
          const firstLabel = list.findIndex((it) => it.role === "labels" || it.role === "segmentation");
          if (firstLabel >= 0) {
            const asScan = { ...list[firstLabel], role: "volume" };
            list[firstLabel] = asScan;
            list.sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role]);
            safetyNotes.push(`${asScan.file.name || "file"} opened as the scan: no scan was open, and label maps are shown on top of one`);
          }
        }
        let batchLut = null;
        let replaced = !opts.replace;
        const report = [];
        const newLayers = [];
        for (const it of list) {
          const f = it.file,
            name = f.name || "file";
          if (it.role === "project") {
            if (it.dirHandle) await History.importProjectFolder(it.dirHandle);
            else await History.importZip(f);
            continue;
          }
          if (it.role === "lut") {
            try {
              const rows = parseLabelTableText(await f.text(), name).filter((r) => r.id > 0 && r.id <= LABEL_ID_MAX);
              if (!rows.length) throw new Error("no labels found");
              batchLut = { rows, name };
              // MARVIN 1.0 (N2, 12_layers.js): a table opened by the user is kept as the default colour table of
              // label files opened later without their own table
              rememberLabelTable(rows, name);
              const target = newLayers.find((L) => L.kind === "labels") || (selectedLayer && selectedLayer.kind === "labels" ? selectedLayer : null);
              if (target) {
                target.lut = makeLabelLut(rows, name);
                markViewsDirty();
              } else if (!list.some((x) => x.role === "labels")) applyRowsToSegmentationTable(rows, name);
              report.push(`${name}: ${rows.length} colours`);
            } catch (err) {
              showToast(`Colour table ${name}: ${err.message}`);
            }
            continue;
          }
          if (it.role === "tag" || it.role === "tag_display" || it.role === "tag_register") {
            try {
              const text = await f.text();
              if (!/MNI Tag Point File/.test(text.slice(0, 200))) throw new Error("not an MNI tag file");
              const detected = detectTagRoleFromText(text, name);
              const route =
                it.role === "tag_register"
                  ? "tag_register"
                  : it.role === "tag_display" && it.userPickedRole
                    ? "tag_display"
                    : detected;
              if (route === "tag_register") {
                const vols = typeof regVolumes === "function" ? regVolumes() : volumeLayers();
                if (vols.length < 2) {
                  throw new Error("2-volume Register landmarks require at least two open volumes (Target and Moving)");
                }
                if (typeof setWorkspaceMode === "function" && typeof ui50 === "object" && ui50.ws !== "register") {
                  setWorkspaceMode("register");
                }
                if (typeof regFilesChanged === "function") regFilesChanged();
                const nLm = lmLoadTagText(text, name);
                report.push(`${name}: ${nLm} Register landmark${nLm === 1 ? "" : "s"}`);
              } else {
                const nTags = importTagText(text);
                report.push(`${name}: ${nTags} Display tag point${nTags === 1 ? "" : "s"}`);
              }
            } catch (err) {
              showToast(`Tags ${name}: ${err.message}`);
            }
            continue;
          }
          if (it.role === "surface" || it.role === "overlay") {
            try {
              const msg = it.role === "surface" ? await openSurfaceFile(f) : await openSurfaceOverlayFile(f);
              report.push(msg);
            } catch (err) {
              console.error(err);
              showToast(`${it.role === "surface" ? "Surface" : "Surface colours"} ${name}: ${err.message}`);
            }
            continue;
          }
          if (it.role === "xfm") {
            const L = newLayers.find((x) => x !== anchorLayer) || (selectedLayer !== anchorLayer ? selectedLayer : null) || selectedLayer;
            if (!L) {
              showToast(`Transform ${name}: open the volumes first`);
              continue;
            }
            await loadTransformFile(f, L);
            continue;
          }
          showLoadProgress(name, f.size || 0);
          const seq = ++loadSequence;
          try {
            if (it.role === "volume") {
              if (!replaced) {
                await History.beforeWorkspaceChange();
                releaseWorkspaceMemory();
                replaced = true;
              }
              const L = await loadVolumeLayer(f, { mode: it.mode, pct: opts.pct || openUI.pct, ignoreZero: opts.ignoreZero ?? openUI.ignoreZero });
              if (seq !== loadSequence) return;
              // where the file is, for its full path (History.refreshLayerPaths)
              L.fileHandle = it.handle || null;
              L.fileDir = it.dir || null;
              // v5.0d (stage D, WP2): the path the file was given by (a pasted path; the launcher's path
              // in WP3). Kept apart from fullPath, which refreshLayerPaths recomputes (and may set to "").
              L.givenPath = it.path || "";
              // MARVIN 1.6: keep a lightweight handle to the original browser File/Blob so dragged-and-dropped
              // files (which browsers strip host paths from) can be staged locally into Processing Tools on demand.
              L.sourceFile = f instanceof Blob ? f : null;
              const first = !anchorLayer || isDemo || workspaceReleased;
              if (first) {
                installAnchorLayer(L);
                // where the scan is: the project folder dialog starts there
                lastScanLocation = it.dir || it.handle ? { dir: it.dir || null, file: it.handle || null } : null;
                await History.openProjectForWorkspace();
              } else {
                addVolumeLayer(L);
                History.checkLayerForProjects(L);
              }
              // MARVIN 1.1: the launcher's per-file options (--colormap NAME, --opacity X), checked by
              // launcherItemFor (29_launcher.js): colormap = a key of LUT_NAMES, opacity = 0…1
              applyFileOptionsToVolume(L, it);
              newLayers.push(L);
              History.logEvent({ type: "layer-added", kind: "volume", file: name, mode: L.compact ? "8-bit" : "full", dims: L.dims });
              // (v5.0d, WP1c: { L, rest }: the file's number by place is put before its name when the
              // report is shown, after every file of this call is open)
              report.push({
                L,
                rest: `: ${L.dims.join("×")}${L.compact ? `, 8-bit (${formatReal(L.realRange[0])}…${formatReal(L.realRange[1])})` : ""}${L.meta.frames > 1 ? ", first 3D frame" : ""}`,
              });
            } else if (it.role === "labels" || it.role === "segmentation") {
              if (!anchorLayer || isDemo) throw new Error("Open the scan first: label maps are shown on top of a volume");
              setLoadPhase("Reading labels");
              const { meta, labels } = await loadLabelArray(f);
              const onGrid = sameGrid(meta);
              // MARVIN 1.1: a colour table given for THIS file (launcher --lut) wins over a colour
              // table opened in the same batch. It is also remembered as the default table (as a table
              // opened by the user is, MARVIN 1.0 N2): the person chose it on purpose.
              const fileLut = it.lutTable && it.lutTable.rows && it.lutTable.rows.length ? it.lutTable : null;
              if (fileLut) rememberLabelTable(fileLut.rows, fileLut.name);
              const tableForFile = fileLut || batchLut;
              // MARVIN 1.1: with --png nobody is there to answer the New segmentation dialog or the "copy into
              // the open segmentation?" question, so an editable segmentation (-s) is shown as a label map
              // (opts.unattended, set by the launcher's --png flow); the role line says so
              const unattendedSegmentation = it.role === "segmentation" && !!opts.unattended;
              if (unattendedSegmentation) report.push(`${name}: shown as a label map (the picture is saved without anyone at the page)`);
              if (it.role === "segmentation" && onGrid && !unattendedSegmentation) {
                hideLoadProgress();
                if (tableForFile) applyRowsToSegmentationTable(tableForFile.rows, tableForFile.name);
                if (labelVolume && !isDemo) {
                  // A segmentation is open: copy the file into it (one undoable, journaled edit)
                  const box = document.getElementById("chkMergeLabels");
                  const additive = box ? box.checked : true;
                  const add = confirm(
                    `Copy the labels of ${name} into the open segmentation "${History.segmentationName()}"?\n\n${
                      additive ? "Additive: only voxels where the file has a label change; your other labels stay." : "Replace: the whole segmentation becomes the file's labels."
                    }\nIt is one edit: Undo removes it.`,
                  );
                  if (add) await mergeLabelsIntoSegmentation(labels, name, additive);
                  report.push(`${name}: ${add ? "copied into the segmentation" : "not copied"}`);
                } else {
                  openNewSegmentationDialog({ initial: labels, initialName: name, lutRows: tableForFile ? tableForFile.rows : null, file: f });
                  report.push(`${name}: opened as segmentation`);
                }
                continue;
              }
              const lut = tableForFile ? makeLabelLut(tableForFile.rows, tableForFile.name) : defaultLabelLut();
              // MARVIN 1.1: --opacity X of the launcher, else 50 % as before
              const labelOpacity = typeof it.opacity === "number" && it.opacity >= 0 && it.opacity <= 1 ? it.opacity : 0.5;
              const L = makeLayer("labels", { meta, data: labels, lut, name, opacity: labelOpacity });
              L.fileHandle = it.handle || null;
              L.fileDir = it.dir || null;
              L.givenPath = it.path || ""; // v5.0d (WP2), as for volumes above
              L.sourceFile = f instanceof Blob ? f : null;
              addLayer(L);
              newLayers.push(L);
              const ids = labelIdsOf(labels);
              const unknown = [...ids].filter((id) => !lut.map.has(id)).length;
              History.logEvent({ type: "layer-added", kind: "labels", file: name, dims: L.dims, labels: ids.size });
              report.push({ L, rest: `: ${ids.size} labels${unknown ? ` (${unknown} not in the colour table)` : ""}${!onGrid ? ", other grid (resampled for display)" : ""}` });
              if (it.role === "segmentation" && !onGrid && !unattendedSegmentation)
                showToast(`${fileTag(L)} is on another grid: shown as a label map. Use "Edit as segmentation…" in Layers to copy it onto the view grid.`);
            }
          } catch (err) {
            console.error(err);
            showToast(err instanceof LoadCancelled ? "Loading cancelled" : `Load error (${name}): ${err.message}`);
            if (workspaceReleased) restoreDemoAfterFailedLoad();
            hideLoadProgress();
            // MARVIN 1.1: a launcher batch (opts.keepGoing) goes on with the next file, and the
            // failure is counted (opts.failures, read by the --png flow of 29_launcher.js); the other entry
            // points stop at the first error, as before
            if (Array.isArray(opts.failures)) opts.failures.push(`${name}: ${err.message}`);
            if (opts.keepGoing) continue;
            break;
          } finally {
            hideLoadProgress();
          }
        }
        markViewsDirty();
        renderLayersPanelSoon();
        // v5.0d: files were opened (or replaced) while Register is shown: its columns and its moving
        // volume follow the new Files list (24_register.js)
        if (typeof regFilesChanged === "function") regFilesChanged();
        if (typeof renderViewMaskControls === "function") renderViewMaskControls();
        if (typeof regObjDiscoverSavedSessions === "function") regObjDiscoverSavedSessions().catch(() => {});
        History.refreshLayerPaths().catch(() => {});
        // v5.0d (WP1c): an opened file is named with its number by place ("#3 mov.nii.gz: 64×64×48"); the
        // other lines of the report (colour tables, tags, surfaces) are plain texts
        const reportTexts = report.map((r) => (typeof r === "string" ? r : `${fileTag(r.L)}${r.rest}`));
        // MARVIN 1.1: the safety-net note comes last in the same message
        for (const note of safetyNotes) reportTexts.push(note);
        if (reportTexts.length) showToast(`Opened ${reportTexts.join(" · ")}`);
        // MARVIN 1.7 (item 7): keep the right-bar Files section collapsed by default instead of
        // force-expanding it on multi-file open; update its collapsed header summary counter instead.
        if (typeof renderLeftBarInfo === "function") renderLeftBarInfo();
      }
      function applyRowsToSegmentationTable(rows, name) {
        for (const r of rows) {
          const d = labelTable.get(r.id);
          putLabelDef({ id: r.id, name: r.name || (d && d.name) || `Label ${r.id}`, short: r.short || undefined, color: r.color || (d && d.color) || autoLabelColor(r.id), visible: r.visible !== false, auto: false }, true);
        }
        labelTableVersion++;
        labelTableChanged();
        showToast(`Label table: ${rows.length} labels from ${name}`);
      }

      // Older entry points (File menu inputs): a scan replaces the workspace, a label file
      // opens as an editable segmentation
      async function loadNeuroFile(file, role = "volume") {
        if (role === "label") return openFiles([{ file, role: "segmentation" }], {});
        const guessed = guessRole(file.name);
        return openFiles([{ file, role: /^tag/.test(guessed) ? guessed : "volume", mode: openUI.defaultMode }], { replace: true });
      }

      // ---------- the Open files dialog ----------
      async function addFilesToDialog(files, extra = {}) {
        for (const f of files) {
          const itemPath = extra.path || f.webkitRelativePath || "";
          // MARVIN 1.3: fix (name, size) dedup collision bug — distinct files with the same
          // basename and byte size in different folders or timestamps are never silently dropped.
          const isDup = openUI.rows.some((r) => {
            if (itemPath && r.path) return r.path === itemPath;
            return !itemPath && !r.path && r.file.name === f.name && r.file.size === f.size && r.file.lastModified === f.lastModified && r.dir === (extra.dir || null);
          });
          if (isDup) continue;
          const role = guessRole(f.name);
          const row = { file: f, role, userPickedRole: false, mode: openUI.defaultMode, probe: null, handle: extra.handles ? extra.handles.get(f.name) : null, dir: extra.dir || null, path: itemPath };
          if (role === "surface" || role === "overlay") row.probe = { kind: role === "surface" ? "surface" : "colours for a surface" };
          openUI.rows.push(row);
        }
        renderOpenDialog();
        for (const row of openUI.rows) {
          if (!row.probe && /^tag/.test(row.role)) {
            try {
              const txt = await row.file.text();
              if (!row.userPickedRole) row.role = detectTagRoleFromText(txt, row.file.name);
              row.probe = { kind: row.role === "tag_register" ? "2-vol Register landmarks (.tag)" : "1-vol Display tags (.tag)" };
            } catch (err) {
              row.probe = { kind: ".tag file" };
            }
            renderOpenDialog();
          } else if (!row.probe && /^(volume|labels|segmentation)$/.test(row.role)) {
            row.probe = await probeFile(row.file);
            if (row.probe.kind === "error") row.role = "skip";
            else if (row.probe.datatype && /FLOAT/.test(row.probe.datatype) && row.role === "labels") row.role = "volume";
            else if (!row.userPickedRole && row.role === "volume" && typeof decideAutoImageRole === "function") {
              // MARVIN 1.3: run content-based label detection consistently in the Open dialog.
              try {
                const decided = await decideAutoImageRole(row.file, row.mode || openUI.defaultMode);
                if (decided && decided.role === "labels") row.role = "labels";
              } catch (err) {}
            }
            renderOpenDialog();
          }
        }
      }
      function openFilesDialog(files = null) {
        openUI.rows = [];
        openUI.replace = !anchorLayer || isDemo;
        // "ignore zeros (background)" starts as Settings ▸ Files says (v5.0c: counted, i.e. unticked)
        openUI.ignoreZero = dpSettings.openZeros === "ignore";
        // MARVIN 1.3: clear stale Paste-Paths diagnostics on reopening Open files.
        if (typeof pathUI === "object" && pathUI) {
          pathUI.info = "";
          pathUI.note = "";
          pathUI.pending = null;
          pathUI.again = [];
          pathUI.details = null;
        }
        openUI.browseOpen = false;
        openUI.browseData = null;
        openModal("openFilesModal");
        renderOpenDialog();
        if (files && files.length) addFilesToDialog(files);
      }
      // MARVIN 1.3: server-side workstation folder browser inside Open files (via GET /api/browse).
      async function openDialogBrowse(dirPath = "") {
        if (typeof launcherBrowse !== "function" || launcherUI.state !== "on" || !launcherUI.browse) return;
        const target = dirPath || (Array.isArray(launcherUI.roots) && launcherUI.roots.length ? launcherUI.roots[0] : "");
        const res = await launcherBrowse(target);
        openUI.browseData = res;
        openUI.browseOpen = true;
        renderOpenDialog();
      }
      async function openDialogAddFromLauncherPath(fullPath) {
        if (!fullPath || typeof launcherFindPath !== "function") return;
        const sent = await launcherFindPath(fullPath);
        if (!sent || !sent.file) {
          showToast(`Cannot open ${fullPath}: ${(sent && sent.text) || "unavailable"}`);
          return;
        }
        await addFilesToDialog([sent.file], { path: sent.path || fullPath });
      }
      function openDialogBrowseHtml() {
        if (!openUI.browseOpen) return "";
        const d = openUI.browseData;
        if (!d) return `<div class="dp-panel text-fs11 text-slate-400">Loading workstation folders…</div>`;
        if (!d.ok) return `<div class="dp-panel text-fs11 text-rose-300">${escapeHtml(d.text || "Cannot browse workstation folders")}</div>`;
        const roots = (d.roots || [])
          .map((r) => `<button type="button" class="dp-ss-chip ${r === d.dir ? "dp-on" : ""}" data-f="browsedir" data-bpath="${escapeHtml(r)}">${escapeHtml(r)}</button>`)
          .join("");
        const up = d.parent ? `<button type="button" class="dp-ss-bitem" data-f="browsedir" data-bpath="${escapeHtml(d.parent)}">↑ Parent folder</button>` : "";
        const entries = (d.entries || [])
          .map((e) =>
            e.is_dir
              ? `<button type="button" class="dp-ss-bitem" data-f="browsedir" data-bpath="${escapeHtml(e.path)}">▸ ${escapeHtml(e.name)}/</button>`
              : `<button type="button" class="dp-ss-bitem flex justify-between gap-2${e.is_neuro ? " text-slate-100" : " text-slate-400"}" data-f="browsefile" data-bpath="${escapeHtml(e.path)}"><span class="truncate">${escapeHtml(e.name)}</span><span class="font-mono-tech text-fs10 text-slate-400">${fmtBytes(e.size || 0)}</span></button>`,
          )
          .join("");
        return `<div class="dp-panel text-fs11 flex flex-col gap-2" data-launcher-browse>
            <div class="flex items-center justify-between gap-2">
              <span class="font-mono-tech text-slate-200 truncate">${escapeHtml(d.dir || "Choose an allowed workstation folder")}</span>
              <button type="button" class="dp-btn py-0" data-f="browseclose">Close browser</button>
            </div>
            ${roots ? `<div class="dp-ss-chips">${roots}</div>` : '<div class="text-slate-400">No allowed root folders configured. Launch marvin_open.py with --root /data/your_project.</div>'}
            <div class="dp-ss-blist">${up}${entries || (d.dir ? '<div class="text-slate-400 px-2 py-1">Empty folder.</div>' : "")}</div>
          </div>`;
      }
      async function pickFilesForDialog() {
        if (FSA_OPEN) {
          try {
            const hs = await window.showOpenFilePicker({ multiple: true, id: "mni-displaypad-open" });
            const files = [],
              handles = new Map();
            for (const h of hs) {
              const f = await h.getFile();
              files.push(f);
              handles.set(f.name, h);
            }
            return addFilesToDialog(files, { handles });
          } catch (err) {
            if (err && err.name === "AbortError") return;
          }
        }
        document.getElementById("openFilesInput").click();
      }
      async function pickFolderForDialog() {
        if (!FSA_DIR) return showToast("This browser cannot open folders (Safari / iPad / Firefox): choose the files instead");
        let dir;
        try {
          dir = await window.showDirectoryPicker({ id: "mni-displaypad-scans", mode: "readwrite" });
        } catch (err) {
          if (err && err.name !== "AbortError") showToast(`Folder: ${err.message}`);
          return;
        }
        // MARVIN 1.3: removed abrupt blocking window.prompt("Full path of the folder ...") here.
        await listFolderIntoDialog(dir);
      }
      // Lists a folder's scans, label maps, transforms, colour tables and project folders
      async function listFolderIntoDialog(dir) {
        openUI.folder = dir;
        const files = [];
        for await (const [name, h] of dir.entries()) {
          if (h.kind === "file") {
            if (/^\./.test(name)) continue;
            const role = guessRole(name);
            if (role !== "skip") files.push(await h.getFile());
          } else if (!/^\./.test(name)) {
            try {
              await h.getFileHandle("project.json"); // a segmentation project folder
              openUI.rows.push({ file: { name: `${name}/`, size: 0 }, role: "project", dirHandle: h, probe: { kind: "project" } });
            } catch (e) {}
          }
        }
        files.sort((a, b) => a.name.localeCompare(b.name));
        await addFilesToDialog(files, { dir });
        // In a folder, only the volumes are ticked by default; label maps keep their role
        renderOpenDialog();
      }
      function renderOpenDialog() {
        const body = document.getElementById("openFilesBody");
        if (!body) return;
        // the list of paths keeps its focus and cursor while the dialog is drawn again (headers being read)
        const typing = document.activeElement && document.activeElement.id === "pathListText" ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
        renderOpenDialogBody(body);
        if (typing) {
          const ta = document.getElementById("pathListText");
          if (ta) {
            ta.focus();
            ta.setSelectionRange(typing[0], typing[1]);
          }
        }
      }
      function renderOpenDialogBody(body) {
        const budget = memoryBudgetBytes();
        const current = openUI.replace ? 0 : totalLayerBytes();
        let keep = current,
          peakMax = current;
        const rows = openUI.rows.map((r, n) => {
          const est = estimateRow(r);
          peakMax = Math.max(peakMax, keep + est.peak);
          keep += est.keep;
          const p = r.probe;
          const info = !p
            ? '<span class="text-slate-500">…</span>'
            : p.kind === "error"
              ? `<span class="text-rose-300">${escapeHtml(p.error)}</span>`
              : p.dims
                ? `${p.dims.join("×")} · ${escapeHtml(p.datatype || "")}`
                : p.kind === "minc2"
                  ? "MINC 2 (size known after reading)"
                  : escapeHtml(p.kind || "");
          const roleSel = `<select class="dp-input py-0 text-fs11" data-row="${n}" data-f="role">${Object.entries(ROLE_NAMES)
            .filter(([k]) => r.role === "project" ? k === "project" || k === "skip" : k !== "project" || /\.zip$/i.test(r.file.name))
            .map(([k, v]) => `<option value="${k}"${k === r.role ? " selected" : ""}>${v}</option>`)
            .join("")}</select>`;
          const modeSel =
            r.role === "volume"
              ? `<select class="dp-input py-0 text-fs11" data-row="${n}" data-f="mode"><option value="full"${r.mode !== "compact" ? " selected" : ""}>Full precision</option><option value="compact"${r.mode === "compact" ? " selected" : ""}>8-bit compact</option></select>`
              : "";
          return `<tr><td class="max-w-[16rem] truncate" title="${escapeHtml(r.path || r.file.name)}">${escapeHtml(r.file.name)}</td>
            <td class="text-slate-400 whitespace-nowrap">${r.file.size ? fmtBytes(r.file.size) : ""}</td><td class="text-slate-400">${info}</td>
            <td>${roleSel}</td><td>${modeSel}</td>
            <td class="text-right whitespace-nowrap">${est.keep ? `${est.approx ? "≈ " : ""}${fmtBytes(est.keep)}` : ""}</td>
            <td><button type="button" class="dp-icon-btn" data-row="${n}" data-f="remove" title="Remove from the list">✕</button></td></tr>`;
        });
        const over = peakMax > budget;
        const canBrowse = typeof launcherUI === "object" && launcherUI.state === "on" && launcherUI.browse;
        const openableCount = openUI.rows.filter((r) => r.role !== "skip").length;
        body.innerHTML = `
          <div class="flex flex-wrap gap-2 items-center">
            ${
              FSA_OPEN
                ? '<button type="button" class="dp-btn dp-btn-primary" data-f="pick">Choose files…</button>'
                : '<label class="dp-btn dp-btn-primary">Choose files…<input type="file" multiple data-f="files"/></label>'
            }
            ${FSA_DIR ? '<button type="button" class="dp-btn" data-f="folder" title="List the scans of a folder; segmentation projects are then saved next to them">Open folder…</button>' : ""}
            ${canBrowse ? `<button type="button" class="dp-btn${openUI.browseOpen ? " dp-on" : ""}" data-f="browseopen" title="Browse allowed folders on the machine running marvin_open.py">Browse workstation…</button>` : ""}
            <button type="button" class="dp-btn${pathUI.open ? " dp-on" : ""}" data-f="pathlist" aria-expanded="${pathUI.open}" title="Open files from full paths copied from a terminal (ls, find …) or from a .txt / .csv file">Paste a list of paths…</button>
            <span class="text-fs11 text-slate-400">or drop files here. Several files open as layers (like Freeview).</span>
          </div>
          ${openDialogBrowseHtml()}
          ${pathListBlockHtml()}
          <div class="dp-panel text-fs11 text-slate-300 flex flex-wrap gap-x-5 gap-y-2 items-center">
            <span class="flex items-center gap-2">${
              !anchorLayer || isDemo
                ? "<b>First volume = view grid</b> (the slices follow its voxels)"
                : `<label class="flex items-center gap-1"><input type="radio" name="openReplace" data-f="replace" value="0" ${openUI.replace ? "" : "checked"}/> Add as layers</label>
                   <label class="flex items-center gap-1"><input type="radio" name="openReplace" data-f="replace" value="1" ${openUI.replace ? "checked" : ""}/> Replace everything</label>`
            }</span>
            <span class="flex items-center gap-1" title="8-bit compact mode: intensities between these percentiles are scaled to 0…255">8-bit range:
              <input type="number" class="dp-input w-14 py-0" min="0" max="49" step="0.5" value="${openUI.pct[0]}" data-f="plo"/> % to
              <input type="number" class="dp-input w-14 py-0" min="51" max="100" step="0.5" value="${openUI.pct[1]}" data-f="phi"/> %</span>
            <label class="flex items-center gap-1"><input type="checkbox" data-f="zero" ${openUI.ignoreZero ? "checked" : ""}/> ignore zeros (background)</label>
            <button type="button" class="dp-btn" data-f="allcompact" title="Load every volume in 8-bit compact mode (4× less memory)">All volumes 8-bit</button>
          </div>
          <div class="dp-table-wrap"><table class="dp-table"><thead><tr><th>File</th><th>Size</th><th>Contents</th><th>Open as</th><th>Volume mode</th><th class="text-right">Memory</th><th></th></tr></thead>
          <tbody>${rows.join("") || '<tr><td colspan="7" class="text-slate-500">No files yet</td></tr>'}</tbody></table></div>
          <div class="text-fs11 ${over ? "text-amber-300" : "text-slate-400"}">Memory after opening: ${fmtBytes(keep)} (peak while loading ≈ ${fmtBytes(peakMax)}) · this ${
            IS_IPAD ? "iPad" : "browser"
          } allows a page about ${fmtBytes(budget)}.${over ? " <b>This may not fit:</b> switch large volumes to 8-bit compact, open fewer files or choose Replace." : ""}</div>
          <div class="sticky bottom-0 bg-slate-900 pt-2 pb-1 border-t border-slate-800 flex justify-end gap-2"><button type="button" class="dp-btn" data-f="cancel">Cancel</button>
            <button type="button" class="dp-btn dp-btn-primary" data-f="open" ${openableCount ? "" : "disabled"}>Open${openableCount ? ` (${openableCount})` : ""}</button></div>`;
      }
      function bindOpenDialog() {
        const body = document.getElementById("openFilesBody");
        const input = document.getElementById("openFilesInput");
        if (input)
          input.addEventListener("change", () => {
            const files = [...(input.files || [])];
            input.value = "";
            addFilesToDialog(files);
          });
        if (!body) return;
        body.addEventListener("click", (e) => {
          const b = e.target.closest("[data-f]");
          if (!b || b.tagName === "SELECT" || b.tagName === "INPUT") return;
          const f = b.dataset.f;
          if (f === "pick") pickFilesForDialog();
          else if (f === "folder") pickFolderForDialog();
          else if (f === "browseopen") {
            if (openUI.browseOpen) {
              openUI.browseOpen = false;
              renderOpenDialog();
            } else {
              openDialogBrowse("");
            }
          } else if (f === "browseclose") {
            openUI.browseOpen = false;
            renderOpenDialog();
          } else if (f === "browsedir") openDialogBrowse(b.dataset.bpath || "");
          else if (f === "browsefile") openDialogAddFromLauncherPath(b.dataset.bpath || "");
          // v5.0c: open from a list of full paths (28_pathlist.js)
          else if (f === "pathlist") {
            pathUI.open = !pathUI.open;
            renderOpenDialog();
            if (pathUI.open) requestAnimationFrame(() => document.getElementById("pathListText") && document.getElementById("pathListText").focus());
          } else if (f === "pathgo") openPathList();
          else if (f === "pathgoopen") {
            openPathList().then((res) => {
              if (res && res.found > 0 && !pathUI.pending && openUI.rows.some((r) => r.role !== "skip")) {
                const openBtn = body.querySelector('[data-f="open"]');
                if (openBtn && !openBtn.disabled) openBtn.click();
              }
            });
          } else if (f === "pathcopycmd" || f === "pathcopyssh") {
            if (typeof marvinOpenCommandSuggestion === "function" && typeof safeSaveCopyText === "function") {
              const parsed = parsePathList(pathUI.text || "");
              const sug = marvinOpenCommandSuggestion({ paths: parsed.paths });
              const cmd = f === "pathcopyssh" ? sug.sshCmd : sug.localCmd;
              const pre = body.querySelector("[data-pathlist-cmd]");
              if (pre) pre.textContent = cmd;
              safeSaveCopyText(cmd, b);
            }
          } else if (f === "pathfolder") pickPathListFolder();
          else if (f === "pathbyname") pickPathListFilesByName();
          // v5.0d (stage D, WP2): the Details fold's "Copy details", and "Allow <folder> again"
          else if (f === "pathcopy") pathCopyDetails();
          else if (f === "pathagain") pathAllowAgain();
          else if (f === "cancel") closeModal("openFilesModal");
          else if (f === "remove") {
            openUI.rows.splice(Number(b.dataset.row), 1);
            renderOpenDialog();
          } else if (f === "allcompact") {
            openUI.rows.forEach((r) => r.role === "volume" && (r.mode = "compact"));
            openUI.defaultMode = "compact";
            renderOpenDialog();
          } else if (f === "open") {
            // (v5.0d, WP2: path = the pasted path of a row, kept as L.givenPath by openFiles)
            const items = openUI.rows.map((r) => ({ file: r.file, role: r.role, mode: r.mode, handle: r.handle, dir: r.dir || null, dirHandle: r.dirHandle, path: r.path || "" }));
            const opts = { replace: openUI.replace || !anchorLayer || isDemo, pct: openUI.pct.slice(), ignoreZero: openUI.ignoreZero };
            closeModal("openFilesModal");
            openFiles(items, opts);
            pathUI.pending = null;
            pathUI.info = "";
            pathUI.text = "";
          }
        });
        // the list of paths is kept while typing (also dynamically updates the standalone marvin_open.py command preview)
        body.addEventListener("input", (e) => {
          if (e.target.dataset.f === "pathtext") {
            pathUI.text = e.target.value;
            const pre = body.querySelector("[data-pathlist-cmd]");
            if (pre && typeof marvinOpenCommandSuggestion === "function") {
              const parsed = parsePathList(pathUI.text || "");
              pre.textContent = marvinOpenCommandSuggestion({ paths: parsed.paths }).localCmd;
            }
          }
        });
        // v5.0d (WP2): the Details fold of the path list stays open or closed while the dialog is drawn
        // again ("toggle" does not bubble, so it is caught on the way down: capture = true)
        body.addEventListener(
          "toggle",
          (e) => {
            if (e.target.matches && e.target.matches("[data-pathlist-details]")) pathUI.detailsOpen = e.target.open;
          },
          true,
        );
        body.addEventListener("change", (e) => {
          const t = e.target,
            f = t.dataset.f;
          if (f === "files") {
            const files = [...(t.files || [])];
            t.value = "";
            addFilesToDialog(files);
            return;
          }
          if (f === "pathfile" || f === "pathnamefiles") {
            const files = [...(t.files || [])];
            t.value = "";
            if (f === "pathfile") readPathListFile(files[0]);
            else pathListFilesChosen(files);
            return;
          }
          if (f === "pathtext") return;
          if (f === "role" || f === "mode") {
            const r = openUI.rows[Number(t.dataset.row)];
            if (r) {
              r[f] = t.value;
              if (f === "role") r.userPickedRole = true;
            }
            if (f === "role" && r && /^(volume|labels|segmentation)$/.test(t.value) && !r.probe) addFilesToDialog([]);
          } else if (f === "replace") openUI.replace = t.value === "1";
          else if (f === "plo" || f === "phi") {
            const v = Number(t.value);
            if (Number.isFinite(v)) openUI.pct[f === "plo" ? 0 : 1] = Math.max(0, Math.min(100, v));
            if (openUI.pct[0] >= openUI.pct[1]) openUI.pct = [1, 99];
          } else if (f === "zero") openUI.ignoreZero = t.checked;
          renderOpenDialog();
        });
        const modal = document.getElementById("openFilesModal");
        if (modal) {
          modal.addEventListener("dragover", (e) => e.preventDefault());
          modal.addEventListener("drop", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const dropped = [...(e.dataTransfer ? e.dataTransfer.files : [])];
            // v5.0d (WP2): while pasted paths wait for their files, dropped files are picked by name
            // for them, as "Choose the files…" does (the dialog says so)
            if (pathUI.open && pathUI.pending && dropped.length) return pathListFilesChosen(dropped);
            addFilesToDialog(dropped);
          });
        }
      }
      // Dropping files anywhere opens the dialog with them listed (roles can be checked first)
      function bindFileDrop() {
        let depth = 0;
        const zone = document.getElementById("dropOverlay");
        const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes("Files");
        window.addEventListener("dragenter", (e) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          depth++;
          if (!isModalOpen("openFilesModal")) zone.classList.remove("hidden");
        });
        window.addEventListener("dragover", (e) => {
          if (hasFiles(e)) e.preventDefault();
        });
        window.addEventListener("dragleave", (e) => {
          if (!hasFiles(e)) return;
          depth = Math.max(0, depth - 1);
          if (!depth) zone.classList.add("hidden");
        });
        window.addEventListener("drop", (e) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          depth = 0;
          zone.classList.add("hidden");
          const files = [...e.dataTransfer.files];
          // Chrome / Edge: file-system handles of the dropped items (folders, and the scan's
          // location for the project folder). They must be requested during the drop event.
          const hp = [...(e.dataTransfer.items || [])]
            .filter((i) => i.kind === "file" && typeof i.getAsFileSystemHandle === "function")
            .map((i) => i.getAsFileSystemHandle().catch(() => null));
          if (!files.length && !hp.length) return;
          if (!isModalOpen("openFilesModal")) openFilesDialog([]);
          (async () => {
            const hs = (await Promise.all(hp)).filter(Boolean);
            const handles = new Map();
            for (const h of hs) if (h.kind === "file") handles.set(h.name, h);
            const dirs = hs.filter((h) => h.kind === "directory");
            const plain = files.filter((f) => !dirs.some((d) => d.name === f.name));
            if (plain.length) await addFilesToDialog(plain, { handles });
            for (const d of dirs) await listFolderIntoDialog(d);
          })();
        });
        bindOpenDialog();
      }
