      /*************************************************************************
       * 37. MARVIN 1.2: IN-BROWSER VOLUME CALCULATOR
       *     Scalar math, two-volume math, threshold masks, and minccalc-style
       *     expressions — evaluated locally in real file units (preserving
       *     NaN), added as Volume #N, and saved into the source folder via
       *     marvin_open.py (POST /api/save) or downloaded when standalone.
       *************************************************************************/

      // State of the Volume Calculator modal. `mode` selects which guided builder is visible
      // ("mask" | "scalar" | "binary" | "expr"); all guided builders live-sync the expression input
      // so the user always sees the exact mathematical formula that will run.
      const volCalcUI = {
        mode: "mask",
        busy: false,
      };

      // Named single-argument and multi-argument math functions allowed in expressions.
      // Using an explicit allow-list instead of `eval` or `new Function` keeps expression
      // evaluation deterministic, auditable, and free of arbitrary code execution.
      const VOLCALC_FUNCS = {
        abs: (a) => Math.abs(a),
        sqrt: (a) => Math.sqrt(a),
        log: (a) => Math.log(a),
        log10: (a) => Math.log10(a),
        exp: (a) => Math.exp(a),
        floor: (a) => Math.floor(a),
        ceil: (a) => Math.ceil(a),
        round: (a) => Math.round(a),
        sin: (a) => Math.sin(a),
        cos: (a) => Math.cos(a),
        isnan: (a) => (Number.isNaN(a) ? 1 : 0),
        isfinite: (a) => (Number.isFinite(a) ? 1 : 0),
        min: (a, b) => Math.min(a, b),
        max: (a, b) => Math.max(a, b),
        clamp: (x, lo, hi) => Math.max(lo, Math.min(hi, x)),
      };

      // Named scalar constants accepted inside calculator expressions (case-insensitive for NaN/pi).
      const VOLCALC_CONSTS = {
        nan: NaN,
        NaN: NaN,
        pi: Math.PI,
        PI: Math.PI,
        e: Math.E,
        E: Math.E,
      };

      // Convert a text expression into a flat array of tokens `{ type, value, pos }`.
      // INPUT:  `text` (string) — e.g. "v3 < 0.05 ? 1 : 0" or "A[0] * (A[1] > 0)".
      // OUTPUT: array of tokens ending with `{ type: "eof", value: "", pos }`.
      // THROWS: Error with exact 1-based character position when an unknown symbol appears.
      function volCalcTokenize(text) {
        const src = String(text || "");
        const tokens = [];
        let i = 0;
        const len = src.length;
        // Walk character by character so multi-character operators (<=, >=, ==, !=, &&, ||) match first.
        while (i < len) {
          const ch = src[i];
          // Skip ASCII whitespace characters.
          if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
            i++;
            continue;
          }
          // Numeric literal: digits with optional decimal point and scientific exponent (e.g. 1e-4, .05).
          if ((ch >= "0" && ch <= "9") || (ch === "." && i + 1 < len && src[i + 1] >= "0" && src[i + 1] <= "9")) {
            const start = i;
            let seenDot = false;
            while (i < len && ((src[i] >= "0" && src[i] <= "9") || (src[i] === "." && !seenDot))) {
              if (src[i] === ".") seenDot = true;
              i++;
            }
            if (i < len && (src[i] === "e" || src[i] === "E")) {
              let j = i + 1;
              if (j < len && (src[j] === "+" || src[j] === "-")) j++;
              const expStart = j;
              while (j < len && src[j] >= "0" && src[j] <= "9") j++;
              if (j > expStart) i = j;
            }
            const rawNum = src.slice(start, i);
            const parsedNum = Number(rawNum);
            if (!Number.isFinite(parsedNum)) throw new Error(`Invalid number "${rawNum}" at position ${start + 1}`);
            tokens.push({ type: "num", value: parsedNum, pos: start });
            continue;
          }
          // Identifier: volume reference (v1, v2, A), function name (abs, isnan), or constant (NaN, pi).
          if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_") {
            const start = i;
            while (i < len && ((src[i] >= "a" && src[i] <= "z") || (src[i] >= "A" && src[i] <= "Z") || (src[i] >= "0" && src[i] <= "9") || src[i] === "_")) i++;
            tokens.push({ type: "id", value: src.slice(start, i), pos: start });
            continue;
          }
          // Two-character comparison and logical operators.
          const two = src.slice(i, i + 2);
          if (two === "<=" || two === ">=" || two === "==" || two === "!=" || two === "&&" || two === "||") {
            tokens.push({ type: "op", value: two, pos: i });
            i += 2;
            continue;
          }
          // Single-character operators and delimiters.
          if ("+-*/^<>!?():[],".includes(ch)) {
            tokens.push({ type: "op", value: ch, pos: i });
            i++;
            continue;
          }
          throw new Error(`Unexpected character "${ch}" at position ${i + 1}`);
        }
        tokens.push({ type: "eof", value: "", pos: len });
        return tokens;
      }

      // Recursive-descent parser turning a calculator expression into an AST plus the set of
      // 1-based MARVIN volume slot numbers referenced by the formula.
      // Supported volume references:
      //   - `v1`, `v2`, `v3`, ...  (1-based MARVIN file numbers, matching #1, #2, #3 in the UI)
      //   - `A[0]`, `A[1]`, ...    (0-based minccalc-style aliases: A[0] maps to #1, A[1] to #2, ...)
      // OUTPUT: `{ ast, slots }` where `slots` is a sorted array of unique 1-based integers.
      function volCalcParse(text) {
        const tokens = volCalcTokenize(text);
        let cursor = 0;
        const slotSet = new Set();
        const peek = () => tokens[cursor];
        const next = () => tokens[cursor++];
        const expectOp = (sym) => {
          const tok = peek();
          if (tok.type !== "op" || tok.value !== sym) throw new Error(`Expected "${sym}" at position ${tok.pos + 1}`);
          return next();
        };

        // Precedence level 1 (lowest): ternary conditional `cond ? thenExpr : elseExpr`.
        function parseTernary() {
          const cond = parseOr();
          if (peek().type === "op" && peek().value === "?") {
            next();
            const yesNode = parseTernary();
            expectOp(":");
            const noNode = parseTernary();
            return { kind: "ternary", cond, yes: yesNode, no: noNode };
          }
          return cond;
        }
        // Precedence level 2: logical OR `||`.
        function parseOr() {
          let left = parseAnd();
          while (peek().type === "op" && peek().value === "||") {
            next();
            left = { kind: "bin", op: "||", left, right: parseAnd() };
          }
          return left;
        }
        // Precedence level 3: logical AND `&&`.
        function parseAnd() {
          let left = parseEq();
          while (peek().type === "op" && peek().value === "&&") {
            next();
            left = { kind: "bin", op: "&&", left, right: parseEq() };
          }
          return left;
        }
        // Precedence level 4: equality `==`, `!=`.
        function parseEq() {
          let left = parseCmp();
          while (peek().type === "op" && (peek().value === "==" || peek().value === "!=")) {
            const op = next().value;
            left = { kind: "bin", op, left, right: parseCmp() };
          }
          return left;
        }
        // Precedence level 5: ordering `<`, `<=`, `>`, `>=`.
        function parseCmp() {
          let left = parseAdd();
          while (peek().type === "op" && (peek().value === "<" || peek().value === "<=" || peek().value === ">" || peek().value === ">=")) {
            const op = next().value;
            left = { kind: "bin", op, left, right: parseAdd() };
          }
          return left;
        }
        // Precedence level 6: addition and subtraction `+`, `-`.
        function parseAdd() {
          let left = parseMul();
          while (peek().type === "op" && (peek().value === "+" || peek().value === "-")) {
            const op = next().value;
            left = { kind: "bin", op, left, right: parseMul() };
          }
          return left;
        }
        // Precedence level 7: multiplication and division `*`, `/`.
        function parseMul() {
          let left = parseUnary();
          while (peek().type === "op" && (peek().value === "*" || peek().value === "/")) {
            const op = next().value;
            left = { kind: "bin", op, left, right: parseUnary() };
          }
          return left;
        }
        // Precedence level 8: unary prefix `-`, `+`, `!`.
        function parseUnary() {
          if (peek().type === "op" && (peek().value === "-" || peek().value === "+" || peek().value === "!")) {
            const op = next().value;
            return { kind: "unary", op, arg: parseUnary() };
          }
          return parsePow();
        }
        // Precedence level 9: exponentiation `^` (right-associative so `2^3^2 == 2^(3^2)`).
        function parsePow() {
          const base = parseAtom();
          if (peek().type === "op" && peek().value === "^") {
            next();
            return { kind: "bin", op: "^", left: base, right: parseUnary() };
          }
          return base;
        }
        // Precedence level 10 (highest): numbers, constants, volume variables, function calls, parentheses.
        function parseAtom() {
          const tok = peek();
          if (tok.type === "num") {
            next();
            return { kind: "num", value: tok.value };
          }
          if (tok.type === "op" && tok.value === "(") {
            next();
            const inner = parseTernary();
            expectOp(")");
            return inner;
          }
          if (tok.type === "id") {
            next();
            const name = tok.value;
            // minccalc-style indexed input `A[0]`, `A[1]`, ... (0-based -> MARVIN 1-based slot index + 1).
            if ((name === "A" || name === "a") && peek().type === "op" && peek().value === "[") {
              next();
              const idxTok = next();
              if (idxTok.type !== "num" || !Number.isInteger(idxTok.value) || idxTok.value < 0) {
                throw new Error(`Expected non-negative integer inside ${name}[...] at position ${idxTok.pos + 1}`);
              }
              expectOp("]");
              const slot = idxTok.value + 1;
              slotSet.add(slot);
              return { kind: "vol", slot };
            }
            // MARVIN slot variable `v1`, `v2`, `v3`, ... (1-based).
            const volMatch = /^[vV](\d+)$/.exec(name);
            if (volMatch) {
              const slot = Number(volMatch[1]);
              if (!Number.isInteger(slot) || slot < 1) throw new Error(`Invalid volume number "${name}" at position ${tok.pos + 1}`);
              slotSet.add(slot);
              return { kind: "vol", slot };
            }
            // Function call `fn(arg1, arg2, ...)`.
            if (peek().type === "op" && peek().value === "(") {
              const fnKey = name.toLowerCase();
              const fn = VOLCALC_FUNCS[fnKey];
              if (!fn) throw new Error(`Unknown function "${name}" at position ${tok.pos + 1}`);
              next();
              const args = [];
              if (!(peek().type === "op" && peek().value === ")")) {
                args.push(parseTernary());
                while (peek().type === "op" && peek().value === ",") {
                  next();
                  args.push(parseTernary());
                }
              }
              expectOp(")");
              if (args.length !== fn.length) throw new Error(`${name}() expects ${fn.length} argument${fn.length === 1 ? "" : "s"}, got ${args.length}`);
              return { kind: "call", fn, name: fnKey, args };
            }
            // Named scalar constant (NaN, pi, e).
            if (Object.prototype.hasOwnProperty.call(VOLCALC_CONSTS, name)) {
              return { kind: "num", value: VOLCALC_CONSTS[name] };
            }
            throw new Error(`Unknown name "${name}" at position ${tok.pos + 1}. Use v1, v2, ... or A[0], A[1], ...`);
          }
          throw new Error(`Unexpected token "${tok.value || "end of expression"}" at position ${tok.pos + 1}`);
        }

        const ast = parseTernary();
        if (peek().type !== "eof") {
          throw new Error(`Unexpected "${peek().value}" at position ${peek().pos + 1}`);
        }
        const slots = [...slotSet].sort((a, b) => a - b);
        return { ast, slots };
      }

      // Evaluate a parsed AST node at voxel index `idx` using pre-prepared slot readers `slotReaders`.
      // Each reader maps `idx -> real file value (float, possibly NaN)`.
      // Note on boolean operations: comparisons return 1 (true) or 0 (false); NaN comparisons return 0
      // (matching IEEE 754 and minccalc, so `q_fdr < 0.05` is false/0 on NaN background voxels).
      function volCalcEvalNode(node, idx, slotReaders) {
        switch (node.kind) {
          case "num":
            return node.value;
          case "vol":
            return slotReaders[node.slot](idx);
          case "unary": {
            const x = volCalcEvalNode(node.arg, idx, slotReaders);
            if (node.op === "-") return -x;
            if (node.op === "+") return +x;
            return x && !Number.isNaN(x) ? 0 : 1;
          }
          case "ternary": {
            const c = volCalcEvalNode(node.cond, idx, slotReaders);
            return c && !Number.isNaN(c) ? volCalcEvalNode(node.yes, idx, slotReaders) : volCalcEvalNode(node.no, idx, slotReaders);
          }
          case "call": {
            const a = node.args;
            if (a.length === 1) return node.fn(volCalcEvalNode(a[0], idx, slotReaders));
            if (a.length === 2) return node.fn(volCalcEvalNode(a[0], idx, slotReaders), volCalcEvalNode(a[1], idx, slotReaders));
            return node.fn(volCalcEvalNode(a[0], idx, slotReaders), volCalcEvalNode(a[1], idx, slotReaders), volCalcEvalNode(a[2], idx, slotReaders));
          }
          case "bin": {
            const op = node.op;
            if (op === "&&") {
              const l = volCalcEvalNode(node.left, idx, slotReaders);
              if (!l || Number.isNaN(l)) return 0;
              const r = volCalcEvalNode(node.right, idx, slotReaders);
              return r && !Number.isNaN(r) ? 1 : 0;
            }
            if (op === "||") {
              const l = volCalcEvalNode(node.left, idx, slotReaders);
              if (l && !Number.isNaN(l)) return 1;
              const r = volCalcEvalNode(node.right, idx, slotReaders);
              return r && !Number.isNaN(r) ? 1 : 0;
            }
            const l = volCalcEvalNode(node.left, idx, slotReaders);
            const r = volCalcEvalNode(node.right, idx, slotReaders);
            if (op === "+") return l + r;
            if (op === "-") return l - r;
            if (op === "*") return l * r;
            if (op === "/") return r === 0 ? NaN : l / r;
            if (op === "^") return Math.pow(l, r);
            if (op === "<") return l < r ? 1 : 0;
            if (op === "<=") return l <= r ? 1 : 0;
            if (op === ">") return l > r ? 1 : 0;
            if (op === ">=") return l >= r ? 1 : 0;
            if (op === "==") return l === r ? 1 : 0;
            if (op === "!=") return l !== r ? 1 : 0;
            return NaN;
          }
          default:
            return NaN;
        }
      }

      // Build a fast per-voxel real-unit reader function for layer `L`.
      // For intensity volumes, converts stored display units back into file real units and preserves NaN.
      // For label maps, returns the exact integer label ID at voxel `idx`.
      function volCalcMakeReader(L) {
        const D = L.data;
        if (L.kind === "labels") return (idx) => D[idx];
        const nm = L.nanMask;
        const [lo, hi] = L.realRange || [0, 1000];
        const k = ((hi - lo) / 1000) * L.scale;
        if (nm) {
          return (idx) => (nm[idx >> 3] & (1 << (idx & 7)) ? NaN : lo + D[idx] * k);
        }
        return (idx) => {
          const raw = D[idx];
          return raw !== raw ? NaN : lo + raw * k;
        };
      }

      // Return the parent directory of an absolute file path (supports both POSIX "/" and Windows "\\").
      function volCalcParentDir(filePath) {
        const p = String(filePath || "").trim();
        if (!p) return "";
        const slash = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
        return slash > 0 ? p.slice(0, slash) : slash === 0 ? "/" : "";
      }

      // Suggest a clean, human-readable output filename matching the reference volume's format (.mnc / .nii.gz).
      function volCalcSuggestName(refLayer, mode) {
        const raw = String((refLayer && (refLayer.fileName || refLayer.name)) || "volume.nii.gz");
        const extMatch = /\.(mnc|nii)(\.gz)?$/i.exec(raw);
        const ext = extMatch ? extMatch[0].toLowerCase() : ".nii.gz";
        const stem = raw.replace(/\.(mnc|nii|mgz|mgh)(\.gz)?$/i, "").replace(/[^\w.-]+/g, "_") || "volume";
        const suffix = mode === "mask" ? "_mask" : mode === "scalar" ? "_scaled" : "_calc";
        return `${stem}${suffix}${ext}`;
      }

      // Evaluate a calculator expression across open MARVIN layers, verify grid compatibility,
      // add the result as a new layer (#N), and optionally save it to the source folder (via launcher)
      // or download it (standalone). Returns `{ layer, savedPath, downloaded, finiteCount, nanCount, nonzeroCount }`.
      async function volCalcEvaluateAndAdd({ expr, outName, outRole = "volume", saveToDisk = false, overwrite = false }) {
        const trimmed = String(expr || "").trim();
        if (!trimmed) throw new Error("Enter an operation or expression first");
        // Step 1: Parse the expression and extract referenced 1-based MARVIN slots.
        const parsed = volCalcParse(trimmed);
        if (!parsed.slots.length) throw new Error("Reference at least one open volume (for example v1, v2, or A[0])");
        // Step 2: Map each referenced slot number to its live layer in `layers`.
        const slotMap = new Map();
        const slotReaders = {};
        const refLayers = [];
        for (const slot of parsed.slots) {
          const L = layers[slot - 1];
          if (!L || !L.data) throw new Error(`Volume #${slot} (v${slot}) is not open (${layers.length} file${layers.length === 1 ? "" : "s"} open)`);
          slotMap.set(slot, L);
          slotReaders[slot] = volCalcMakeReader(L);
          refLayers.push(L);
        }
        // Step 3: Neuroimaging safeguard — refuse silently combining volumes on mismatched voxel grids.
        const ref = refLayers[0];
        const refGeom = geomOf(ref);
        for (let k = 1; k < refLayers.length; k++) {
          const other = refLayers[k];
          if (!sameGeom(refGeom, geomOf(other), 1e-3)) {
            throw new Error(`Grid mismatch between #${layerSlot(ref)} ${ref.name} (${ref.dims.join("×")}) and #${layerSlot(other)} ${other.name} (${other.dims.join("×")}). Resample to a common grid first.`);
          }
        }
        // Step 4: Allocate output buffer and evaluate voxel by voxel, yielding periodically so the UI stays responsive.
        const totalVoxels = ref.dims[0] * ref.dims[1] * ref.dims[2];
        const rawOut = allocOrExplain(Float32Array, totalVoxels, outName || "calculated volume");
        const chunk = 1 << 19; // 524,288 voxels per slice yield
        let finiteCount = 0;
        let nanCount = 0;
        let nonzeroCount = 0;
        let maxLabel = 0;
        for (let start = 0; start < totalVoxels; start += chunk) {
          const end = Math.min(totalVoxels, start + chunk);
          for (let idx = start; idx < end; idx++) {
            const val = volCalcEvalNode(parsed.ast, idx, slotReaders);
            if (Number.isFinite(val)) {
              rawOut[idx] = val;
              finiteCount++;
              if (val !== 0) nonzeroCount++;
              if (val > maxLabel) maxLabel = val;
            } else {
              rawOut[idx] = NaN;
              nanCount++;
            }
          }
          if (end < totalVoxels) await yieldToUI();
        }
        // Step 5: Build provenance metadata cloned from the reference volume.
        const finalName = String(outName || volCalcSuggestName(ref, outRole === "labels" ? "mask" : "expr")).trim() || "calculated.nii.gz";
        const newMeta = JSON.parse(JSON.stringify(ref.meta));
        newMeta.filename = finalName;
        newMeta.datatype = outRole === "labels" ? "UINT8/UINT16 (MARVIN mask)" : "FLOAT32 (MARVIN calculator)";
        newMeta.integerSource = outRole === "labels";
        const stamp = new Date().toISOString().replace("T", " ").slice(0, 19);
        const inputSummary = refLayers.map((L) => `#${layerSlot(L)}=${L.name}`).join(", ");
        const histLine = `${stamp} >>> MARVIN calculator: expr="${trimmed}" inputs=[${inputSummary}] -> ${finalName}`;
        newMeta.history = newMeta.history ? `${newMeta.history}\n${histLine}` : histLine;

        // Step 6: Package as either a label map (integer array) or an intensity volume (display-scaled Float32 preserving NaN).
        let newLayer;
        let exportSpec;
        if (outRole === "labels") {
          const maxInt = Math.max(0, Math.round(maxLabel));
          const labelArr = maxInt <= 255 ? new Uint8Array(totalVoxels) : maxInt <= 65535 ? new Uint16Array(totalVoxels) : new Uint32Array(totalVoxels);
          for (let idx = 0; idx < totalVoxels; idx++) {
            const v = rawOut[idx];
            labelArr[idx] = Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
          }
          newLayer = makeLayer("labels", { meta: newMeta, data: labelArr, scale: 1, name: finalName });
          exportSpec = labelSpec(labelArr, { dims: ref.dims, A: ref.A, geom: ref.meta.niftiGeom || null, max: maxInt, descrip: "MARVIN calculator mask", history: newMeta.history, orient: orientOf(ref) });
        } else {
          const displayCopy = new Float32Array(rawOut);
          const range = normalizeToDisplay(displayCopy);
          newLayer = makeLayer("volume", { meta: newMeta, data: displayCopy, scale: 1, realRange: range, name: finalName });
          exportSpec = volumeLayerSpec(newLayer);
        }

        // Preserve source directory path when reference came from the launcher.
        const sourceDir = volCalcParentDir(ref.givenPath || (launcherUI.files[0] && launcherUI.files[0].path) || "");
        if (sourceDir) {
          const sep = sourceDir.includes("\\") && !sourceDir.includes("/") ? "\\" : "/";
          newLayer.givenPath = `${sourceDir}${sep}${finalName}`;
        }

        // Step 7: Add the new layer into MARVIN as Volume #N immediately.
        addLayer(newLayer, { select: true });
        if (newLayer.kind === "labels" && typeof labelHostOf === "function") labelHostOf(newLayer, ref);
        if (typeof regFilesChanged === "function") regFilesChanged();
        markViewsDirty(true);

        // Step 8: Optionally save to the source folder via launcher (`POST /api/save`) or unified safeSaveFile().
        let savedPath = "";
        let downloaded = false;
        if (saveToDisk) {
          const { format, gzip } = formatOfName(finalName);
          const blob = await specToBlob(exportSpec, format, gzip);
          if (typeof launcherSaveFile === "function" && launcherUI.state === "on" && launcherUI.save && sourceDir) {
            const res = await launcherSaveFile(sourceDir, finalName, blob, overwrite);
            if (!res.ok) throw new Error(`Created #${layerSlot(newLayer)} in MARVIN, but saving to disk failed: ${res.text}`);
            savedPath = res.path || newLayer.givenPath || finalName;
          } else if (typeof safeSaveFile === "function") {
            const res = await safeSaveFile(blob, finalName, {
              title: "Save calculated volume",
              defaultDir: sourceDir,
            });
            if (res && res.ok) {
              savedPath = res.verified ? (res.path || finalName) : "";
              downloaded = !res.verified;
            }
          } else {
            downloadBlob(blob, finalName);
            downloaded = true;
          }
        }
        return { layer: newLayer, savedPath, downloaded, finiteCount, nanCount, nonzeroCount };
      }

      // Build an expression string from the currently selected guided mode controls.
      function volCalcBuildGuidedExpr() {
        const mode = volCalcUI.mode;
        if (mode === "mask") {
          const v = document.getElementById("vcMaskVol")?.value || "1";
          const op = document.getElementById("vcMaskOp")?.value || "<";
          const a = document.getElementById("vcMaskThr")?.value.trim() || "0.05";
          const b = document.getElementById("vcMaskThrHi")?.value.trim() || "1";
          if (op === "between") return `(v${v} >= ${a}) && (v${v} <= ${b})`;
          return `v${v} ${op} ${a}`;
        }
        if (mode === "scalar") {
          const v = document.getElementById("vcScalarVol")?.value || "1";
          const op = document.getElementById("vcScalarOp")?.value || "*";
          const c = document.getElementById("vcScalarVal")?.value.trim() || "1";
          return `v${v} ${op} ${c}`;
        }
        if (mode === "binary") {
          const va = document.getElementById("vcBinA")?.value || "1";
          const vb = document.getElementById("vcBinB")?.value || (layers.length > 1 ? "2" : "1");
          const op = document.getElementById("vcBinOp")?.value || "*";
          if (op === "mask_nan") return `(v${vb} != 0) ? v${va} : NaN`;
          if (op === "mask_zero") return `(v${vb} != 0) ? v${va} : 0`;
          return `v${va} ${op} v${vb}`;
        }
        return document.getElementById("vcExprInput")?.value || "";
      }

      // Switch active mode tab inside #volCalcModal and sync guided defaults cleanly.
      function setVolCalcMode(mode) {
        volCalcUI.mode = ["mask", "scalar", "binary", "expr"].includes(mode) ? mode : "mask";
        for (const btn of document.querySelectorAll("[data-vc-tab]")) {
          const on = btn.dataset.vcTab === volCalcUI.mode;
          btn.classList.toggle("dp-on", on);
          btn.setAttribute("aria-selected", String(on));
        }
        for (const pane of document.querySelectorAll("[data-vc-pane]")) {
          pane.classList.toggle("hidden", pane.dataset.vcPane !== volCalcUI.mode);
        }
        const roleSel = document.getElementById("vcOutRole");
        if (roleSel && volCalcUI.mode === "mask") roleSel.value = "labels";
        else if (roleSel && (volCalcUI.mode === "scalar" || volCalcUI.mode === "binary")) roleSel.value = "volume";
        volCalcSyncPreview();
      }

      // Refresh the synced expression input, suggested filename, and save-folder hint.
      function volCalcSyncPreview() {
        const exprEl = document.getElementById("vcExprInput");
        if (exprEl && volCalcUI.mode !== "expr") {
          exprEl.value = volCalcBuildGuidedExpr();
        }
        const hiWrap = document.getElementById("vcMaskHiWrap");
        const maskOp = document.getElementById("vcMaskOp")?.value || "<";
        if (hiWrap) hiWrap.classList.toggle("hidden", maskOp !== "between");
        const nameEl = document.getElementById("vcOutName");
        if (nameEl && !nameEl.dataset.touched) {
          const refIdx = Number(document.getElementById(volCalcUI.mode === "mask" ? "vcMaskVol" : volCalcUI.mode === "scalar" ? "vcScalarVol" : "vcBinA")?.value || 1) - 1;
          const refL = layers[refIdx] || layers[0];
          nameEl.value = volCalcSuggestName(refL, volCalcUI.mode);
        }
        const destEl = document.getElementById("vcSaveDest");
        const saveChk = document.getElementById("vcSaveDisk");
        const ovWrap = document.getElementById("vcOverwriteWrap");
        if (destEl) {
          const refIdx = Number(document.getElementById(volCalcUI.mode === "mask" ? "vcMaskVol" : volCalcUI.mode === "scalar" ? "vcScalarVol" : "vcBinA")?.value || 1) - 1;
          const refL = layers[refIdx] || layers[0];
          const dir = volCalcParentDir((refL && refL.givenPath) || (launcherUI.files[0] && launcherUI.files[0].path) || "");
          if (launcherUI.state === "on" && launcherUI.save && dir) {
            destEl.textContent = `Saves in ${dir}`;
            if (ovWrap) ovWrap.classList.remove("hidden");
          } else {
            destEl.textContent = "Downloads via browser (launch via marvin_open.py to save directly into the source folder)";
            if (ovWrap) ovWrap.classList.add("hidden");
            if (saveChk && !saveChk.dataset.touched) saveChk.checked = false;
          }
        }
      }

      // Open the Volume Calculator modal, populating dropdowns and clickable chips for all open layers.
      function openVolCalcModal() {
        if (!layers.length) return showToast("Open at least one volume first");
        const optsHtml = layers
          .map((L, idx) => `<option value="${idx + 1}">#${idx + 1} (v${idx + 1}) ${escapeHtml(L.name)}</option>`)
          .join("");
        for (const id of ["vcMaskVol", "vcScalarVol", "vcBinA", "vcBinB"]) {
          const sel = document.getElementById(id);
          if (!sel) continue;
          const prev = sel.value;
          sel.innerHTML = optsHtml;
          if (prev && Number(prev) <= layers.length) sel.value = prev;
          else if (id === "vcBinB" && layers.length > 1) sel.value = "2";
          else if (selectedLayer && layers.includes(selectedLayer)) sel.value = String(layers.indexOf(selectedLayer) + 1);
        }
        const chipsEl = document.getElementById("vcVolChips");
        if (chipsEl) {
          chipsEl.innerHTML = layers
            .map((L, idx) => `<button type="button" class="dp-vc-chip" data-vc-ins="v${idx + 1}" title="Insert v${idx + 1} (or A[${idx}]) — ${escapeHtml(L.name)}"><b>v${idx + 1}</b> ${escapeHtml(L.name)}</button>`)
            .join("");
        }
        const nameEl = document.getElementById("vcOutName");
        if (nameEl) delete nameEl.dataset.touched;
        const saveChk = document.getElementById("vcSaveDisk");
        if (saveChk) {
          delete saveChk.dataset.touched;
          saveChk.checked = !!(launcherUI.state === "on" && launcherUI.save);
        }
        const errEl = document.getElementById("vcError");
        if (errEl) {
          errEl.textContent = "";
          errEl.classList.add("hidden");
        }
        setVolCalcMode(volCalcUI.mode || "mask");
        openModal("volCalcModal");
      }

      // Handle clicking "Create Volume" inside #volCalcModal.
      async function runVolCalcFromModal() {
        if (volCalcUI.busy) return;
        const errEl = document.getElementById("vcError");
        const runBtn = document.getElementById("btnVcRun");
        if (errEl) {
          errEl.textContent = "";
          errEl.classList.add("hidden");
        }
        volCalcUI.busy = true;
        if (runBtn) runBtn.disabled = true;
        try {
          const expr = document.getElementById("vcExprInput")?.value || volCalcBuildGuidedExpr();
          const outName = document.getElementById("vcOutName")?.value || "";
          const outRole = document.getElementById("vcOutRole")?.value || "volume";
          const saveToDisk = !!document.getElementById("vcSaveDisk")?.checked;
          const overwrite = !!document.getElementById("vcOverwrite")?.checked;
          const res = await volCalcEvaluateAndAdd({ expr, outName, outRole, saveToDisk, overwrite });
          closeModal("volCalcModal");
          const savedNote = res.savedPath ? ` · saved to ${res.savedPath}` : res.downloaded ? " · downloaded" : "";
          showToast(`Created #${layerSlot(res.layer)} ${res.layer.name} (${res.nonzeroCount.toLocaleString()} non-zero${res.nanCount ? `, ${res.nanCount.toLocaleString()} NaN` : ""})${savedNote}`);
        } catch (err) {
          if (errEl) {
            errEl.textContent = err.message || String(err);
            errEl.classList.remove("hidden");
          } else showToast(`Calculator error: ${err.message}`);
        } finally {
          volCalcUI.busy = false;
          if (runBtn) runBtn.disabled = false;
        }
      }

      // Wire #volCalcModal DOM events once on boot.
      function bindVolCalcModal() {
        const modal = document.getElementById("volCalcModal");
        if (!modal || modal.dataset.bound) return;
        modal.dataset.bound = "1";
        modal.addEventListener("click", (e) => {
          const tab = e.target.closest("[data-vc-tab]");
          if (tab) return setVolCalcMode(tab.dataset.vcTab);
          const chip = e.target.closest("[data-vc-ins]");
          if (chip) {
            const inp = document.getElementById("vcExprInput");
            if (inp) {
              setVolCalcMode("expr");
              const ins = chip.dataset.vcIns;
              const s = inp.selectionStart ?? inp.value.length;
              const end = inp.selectionEnd ?? inp.value.length;
              inp.value = inp.value.slice(0, s) + ins + inp.value.slice(end);
              inp.focus();
              inp.setSelectionRange(s + ins.length, s + ins.length);
            }
          }
        });
        modal.addEventListener("input", (e) => {
          if (e.target.id === "vcOutName") e.target.dataset.touched = "1";
          else if (e.target.id === "vcSaveDisk") e.target.dataset.touched = "1";
          else if (e.target.id === "vcExprInput") {
            if (volCalcUI.mode !== "expr") setVolCalcMode("expr");
          } else volCalcSyncPreview();
        });
        modal.addEventListener("change", (e) => {
          if (e.target.id === "vcSaveDisk") e.target.dataset.touched = "1";
          else if (e.target.id !== "vcExprInput" && e.target.id !== "vcOutName" && e.target.id !== "vcOverwrite") volCalcSyncPreview();
        });
      }
