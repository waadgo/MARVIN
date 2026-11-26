      /*************************************************************************
       * 31. SURFACE FILES AND FREESURFER VOLUMES: FreeSurfer surfaces, per-vertex maps and .annot
       *     parcellations, GIFTI, MNI and Wavefront .obj, binary STL, .mgh / .mgz volumes
       *************************************************************************/
      // Pure, synchronous functions, no DOM: they run in the page, in a worker and in node.
      // Input: an ArrayBuffer or Uint8Array (binary formats) or a string (text formats; bytes are
      // decoded as UTF-8). Output: plain objects holding typed arrays. Every problem throws an Error
      // whose message names the file type and what is wrong; nothing half-read is returned silently
      // (a damaged FreeSurfer footer is the one case that is reported in the result, as
      // `footerProblem`, because the vertices and faces before it are complete).
      //
      // ---------- coordinate frames (millimetres, RAS: x = left→right, y = posterior→anterior,
      //            z = inferior→superior) ----------
      //   scanner RAS  the world of the app: NIfTI / MINC headers, the MGH vox2ras matrix.
      //   surface RAS  "tkregister RAS" (tkr), FreeSurfer's surface frame. A voxel (i, j, k) of the volume
      //                the surface was made from is at  tkrVox2ras · [i, j, k, 1]  in surface RAS and at
      //                vox2ras · [i, j, k, 1]  in scanner RAS, so
      //                    scanner = vox2ras · inv(tkrVox2ras) · surface          (surfTkrToScanner)
      //                For a conformed volume (256³, 1 mm, LIA) this is a shift by c_ras; for any other
      //                volume it can also scale and turn.
      //   voxel        (i, j, k) = indices along the file's 1st, 2nd, 3rd axis, i fastest in memory.
      // Matrices: arrays of 4 rows, column vectors (p' = M · [x, y, z, 1]), as js/11_xfm_math.js.
      // Vertices: Float32Array of length 3n, vertex v at [3v, 3v + 1, 3v + 2] (mm).
      // Faces: Uint32Array of length 3m, 0-based vertex numbers, in FreeSurfer's order (counter-clockwise
      //   seen from outside, so the right-hand normal (b − a) × (c − a) points out of the surface).
      //
      // ---------- formats and byte layouts (offsets in bytes; BE = big-endian, LE = little-endian) ----------
      //   FreeSurfer triangle surface (lh.white, lh.pial, lh.inflated, …), BE:
      //     0 magic FF FF FE | "created by …" text, ended by "\n\n" | int32 nVertices | int32 nFaces |
      //     float32 x y z × nVertices | int32 a b c × nFaces | optional footer: int32 20, or int32 2,
      //     int32 useRealRAS (0 or 1), int32 20; then 8 text lines describing the volume the surface
      //     belongs to: "valid = 1  # volume info valid", "filename = …", "volume = w h d",
      //     "voxelsize = sx sy sz", "xras = …", "yras = …", "zras = …" (direction of each voxel axis),
      //     "cras = …" (scanner RAS of the volume centre, voxel (w/2, h/2, d/2)). Later tags (command
      //     lines and others) are ignored. useRealRAS 1: the vertices are already in scanner RAS.
      //   FreeSurfer quadrangle surface (old), BE: magic FF FF FF (coordinates int16 = mm × 100) or
      //     FF FF FD (float32) | 3-byte nVertices | 3-byte nQuads | x y z × nVertices |
      //     3-byte a b c d × nQuads. Each quad becomes two triangles, split as nibabel does.
      //   FreeSurfer per-vertex data ("curv" files: lh.curv, lh.sulc, lh.thickness, lh.area), BE:
      //     new: magic FF FF FF | int32 nVertices | int32 nFaces | int32 valuesPerVertex (1) | float32 × nVertices
      //     old: 3-byte nVertices | 3-byte nFaces | int16 (value × 100) × nVertices.
      //   FreeSurfer .annot (lh.aparc.annot), all numbers int32 BE: nVertices | (vertex number,
      //     annotation value) × nVertices | 1 (a colour table follows) | then either
      //     new table: −2 | maxIndex | length + text (file of the original table) | nEntries |
      //                (index, length + name, R, G, B, T) × nEntries
      //     old table: nEntries | length + text | (length + name, R, G, B, T) × nEntries.
      //     Text lengths count a closing NUL byte. An annotation value is R + 256·G + 65536·B of its
      //     entry; 0 means "no label". T is the transparency, alpha = 255 − T.
      //   GIFTI (.surf.gii, .shape.gii, .func.gii, .label.gii): XML. Each <DataArray> has the attributes
      //     Intent, DataType, ArrayIndexingOrder, Dimensionality, Dim0 …, Encoding, Endian, optional
      //     <MetaData>, <CoordinateSystemTransformMatrix> (DataSpace, TransformedSpace, MatrixData:
      //     16 numbers row by row) and <Data>: numbers as text (ASCII), base64 of the raw bytes
      //     (Base64Binary) or base64 of the compressed bytes (GZipBase64Binary). Despite its name, nibabel,
      //     FreeSurfer and Connectome Workbench compress GZipBase64Binary with zlib; zlib and gzip are read.
      //   MNI .obj (BIC polygon object of bicpl / minc-toolkit): ASCII starts with "P", binary with "p"
      //     (binary numbers in the byte order of the machine that wrote it, nearly always LE):
      //       P ambient diffuse specular specular_exponent opacity nPoints | x y z × nPoints |
      //       normal × nPoints | nItems | colour flag (0 one colour, 1 one per item, 2 one per point) and
      //       the colours (ASCII: r g b a, 0–1; binary: one uint32 = r·2²⁴ + g·2¹⁶ + b·2⁸ + a, 0–255) |
      //       end index of each item (cumulative) | the point numbers of all items.
      //     Items with more than 3 corners are split into triangles (fan from the first corner).
      //   Wavefront .obj (text): "v x y z" and "f a b c …" lines (1-based numbers, "a/t/n" forms,
      //     negative = counted back from the last vertex); polygons are fan-split.
      //   Binary STL (written only): 80-byte header | uint32 LE nTriangles | per triangle float32 LE
      //     normal, 3 corners, uint16 0 (50 bytes).
      //   MGH / MGZ volume (.mgh; .mgz = the .mgh gzip-compressed, recognised by the gzip bytes 1F 8B),
      //     BE: 0 int32 version (1) | 4 int32 width, height, depth, nFrames | 20 int32 type
      //     (0 MRI_UCHAR, 1 MRI_INT, 3 MRI_FLOAT, 4 MRI_SHORT) | 24 int32 dof | 28 int16 goodRASflag |
      //     30 float32 voxel size × 3 (mm) | 42 float32 x_r x_a x_s y_r y_a y_s z_r z_a z_s (unit direction of
      //     each voxel axis) | 78 float32 c_r c_a c_s (scanner RAS of voxel (w/2, h/2, d/2)) | 284 voxels,
      //     width fastest, frames slowest | optional float32 TR (ms), flip angle (radians), TE (ms),
      //     TI (ms), FoV (mm) | optional tags (ignored).
      //
      // ---------- limits ----------
      //   GIFTI data types: NIFTI_TYPE_FLOAT32, NIFTI_TYPE_INT32, NIFTI_TYPE_UINT8 (others refused);
      //   ExternalFileBinary refused (the data must be inside the .gii). MNI .obj: polygon objects only
      //   (lines, markers, text … refused); several polygon objects in one file are merged. MGH: types
      //   0, 1, 3, 4 (MRI_LONG, MRI_BITMAP, MRI_TENSOR, MRI_USHORT refused). Arrays above 2³¹ − 1 elements
      //   are refused (typed-array limit of browsers).
      // Compression: `opts.inflate(bytes)` → Uint8Array must undo zlib and gzip (pako.inflate does both);
      // `opts.deflate(bytes)` → Uint8Array must write zlib (pako.deflate). Without them the global `pako`
      // (pako 2.1.0, bundled with the app) is used; without either, compressed data give a clear error.

      // ---------- constants ----------
      const SURF_FS_TRIANGLE_MAGIC = 0xfffffe; // FF FF FE: FreeSurfer triangle surface
      const SURF_FS_QUAD_MAGIC = 0xffffff; // FF FF FF: old quadrangle surface (int16 coordinates), or new curv
      const SURF_FS_NEW_QUAD_MAGIC = 0xfffffd; // FF FF FD: quadrangle surface with float32 coordinates
      const SURF_FS_CURV_MAGIC = 0xffffff; // FF FF FF: new per-vertex data ("curv") file
      // Footer tags of a FreeSurfer surface (FreeSurfer's tags.h): 20 = TAG_OLD_SURF_GEOM (volume
      // geometry text follows), 2 = TAG_OLD_USEREALRAS (one int32 flag follows)
      const SURF_FS_TAG_GEOMETRY = 20;
      const SURF_FS_TAG_USE_REAL_RAS = 2;
      // The 8 lines of the volume-geometry footer, in the order FreeSurfer writes them
      const SURF_FS_FOOTER_KEYS = ["valid", "filename", "volume", "voxelsize", "xras", "yras", "zras", "cras"];
      // Largest typed array the app allocates (browsers refuse longer arrays)
      const SURF_MAX_ELEMENTS = 0x7fffffff;
      // Byte order of this machine (typed arrays use it): true on every current browser platform
      const SURF_PLATFORM_LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

      // MGH voxel types: file code → name, typed array, bytes per voxel
      const MGH_DATA_OFFSET = 284;
      const MGH_TYPES = {
        0: { name: "MRI_UCHAR", dtype: "uint8", bytes: 1 },
        1: { name: "MRI_INT", dtype: "int32", bytes: 4 },
        3: { name: "MRI_FLOAT", dtype: "float32", bytes: 4 },
        4: { name: "MRI_SHORT", dtype: "int16", bytes: 2 },
      };
      // Other MGH codes, only to name them in the refusal
      const MGH_UNSUPPORTED_TYPES = { 2: "MRI_LONG", 5: "MRI_BITMAP", 6: "MRI_TENSOR", 7: "MRI_FLOAT_COMPLEX", 10: "MRI_USHORT" };

      // GIFTI data types (NIfTI codes) that MARVIN reads, and the other NIfTI names for the refusal
      const GII_DATA_TYPES = {
        NIFTI_TYPE_UINT8: { code: 2, dtype: "uint8", bytes: 1 },
        NIFTI_TYPE_INT32: { code: 8, dtype: "int32", bytes: 4 },
        NIFTI_TYPE_FLOAT32: { code: 16, dtype: "float32", bytes: 4 },
      };
      const GII_OTHER_TYPE_NAMES = {
        4: "NIFTI_TYPE_INT16", 64: "NIFTI_TYPE_FLOAT64", 256: "NIFTI_TYPE_INT8", 512: "NIFTI_TYPE_UINT16",
        768: "NIFTI_TYPE_UINT32", 1024: "NIFTI_TYPE_INT64", 1280: "NIFTI_TYPE_UINT64", 128: "NIFTI_TYPE_RGB24",
        2304: "NIFTI_TYPE_RGBA32", 32: "NIFTI_TYPE_COMPLEX64",
      };
      // NIfTI intent codes used by GIFTI files (name → code). The file may give either; both are returned.
      const GII_INTENTS = {
        NIFTI_INTENT_NONE: 0, NIFTI_INTENT_CORREL: 2, NIFTI_INTENT_TTEST: 3, NIFTI_INTENT_FTEST: 4,
        NIFTI_INTENT_ZSCORE: 5, NIFTI_INTENT_CHISQ: 6, NIFTI_INTENT_BETA: 7, NIFTI_INTENT_BINOM: 8,
        NIFTI_INTENT_GAMMA: 9, NIFTI_INTENT_POISSON: 10, NIFTI_INTENT_NORMAL: 11, NIFTI_INTENT_PVAL: 22,
        NIFTI_INTENT_LOGPVAL: 23, NIFTI_INTENT_LOG10PVAL: 24, NIFTI_INTENT_ESTIMATE: 1001,
        NIFTI_INTENT_LABEL: 1002, NIFTI_INTENT_NEURONAME: 1003, NIFTI_INTENT_GENMATRIX: 1004,
        NIFTI_INTENT_SYMMATRIX: 1005, NIFTI_INTENT_DISPVECT: 1006, NIFTI_INTENT_VECTOR: 1007,
        NIFTI_INTENT_POINTSET: 1008, NIFTI_INTENT_TRIANGLE: 1009, NIFTI_INTENT_QUATERNION: 1010,
        NIFTI_INTENT_DIMLESS: 1011, NIFTI_INTENT_TIME_SERIES: 2001, NIFTI_INTENT_NODE_INDEX: 2002,
        NIFTI_INTENT_RGB_VECTOR: 2003, NIFTI_INTENT_RGBA_VECTOR: 2004, NIFTI_INTENT_SHAPE: 2005,
      };

      // ============================================================ bytes, text, numbers
      // The bytes of `input` as a Uint8Array view (no copy). Accepts an ArrayBuffer, a typed array,
      // a DataView or a node Buffer. `what` names the file type in the error message.
      function surfBytes(input, what) {
        if (input instanceof Uint8Array) return input;
        if (input instanceof ArrayBuffer) return new Uint8Array(input);
        if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
        throw new Error(`${what}: expected the file's bytes (an ArrayBuffer or Uint8Array), got ${typeof input}`);
      }
      // The text of `input`: a string as it is, bytes decoded as UTF-8; a leading byte-order mark is removed
      function surfText(input, what) {
        let text;
        if (typeof input === "string") text = input;
        else text = new TextDecoder("utf-8").decode(surfBytes(input, what));
        if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
        return text;
      }
      // Bytes as "FF FF FE" for messages
      function surfHex(u8, offset, count) {
        const parts = [];
        for (let k = offset; k < offset + count && k < u8.length; k++) parts.push(u8[k].toString(16).padStart(2, "0").toUpperCase());
        return parts.join(" ");
      }
      // A DataView over the same bytes as `u8` (DataView reads numbers in either byte order)
      function surfDataView(u8) {
        return new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      }
      // Unsigned 3-byte big-endian integer at `offset` (FreeSurfer's "fread3")
      function surfRead3(u8, offset) {
        return (u8[offset] << 16) | (u8[offset + 1] << 8) | u8[offset + 2];
      }
      // Throws "<what> cut short" when the file has fewer than `needed` bytes
      function surfNeedBytes(u8, needed, what, contents) {
        if (needed > u8.length)
          throw new Error(`${what} cut short: ${contents} need ${needed.toLocaleString("en-US")} bytes, the file has ${u8.length.toLocaleString("en-US")}`);
      }
      // Throws when an element count is negative, not an integer or too large for a typed array
      function surfCheckCount(n, what, name) {
        if (!Number.isSafeInteger(n) || n < 0) throw new Error(`${what}: the ${name} (${n}) is not a valid count`);
        if (n > SURF_MAX_ELEMENTS) throw new Error(`${what}: ${n.toLocaleString("en-US")} ${name} are more than a browser can hold`);
      }

      // `count` numbers of one kind starting at byte `offset`, in a new typed array of this machine.
      // kind: "uint8" | "int16" | "int32" | "uint32" | "float32"; littleEndian: byte order in the file.
      // When the file's byte order is the machine's, the bytes are copied in one go (fast path);
      // otherwise each number is read with a DataView, which swaps the bytes.
      function surfReadArray(u8, offset, count, kind, littleEndian) {
        const sizes = { uint8: 1, int16: 2, int32: 4, uint32: 4, float32: 4 };
        const size = sizes[kind];
        if (!size) throw new Error(`Internal: unknown number kind ${kind}`);
        if (offset + count * size > u8.length) throw new Error(`Internal: reading ${count} ${kind} at byte ${offset} goes past the end`);
        if (kind === "uint8") return u8.slice(offset, offset + count);
        if (littleEndian === SURF_PLATFORM_LITTLE_ENDIAN) {
          // slice() copies into a new, aligned ArrayBuffer that the typed array can view directly
          const copy = u8.slice(offset, offset + count * size).buffer;
          if (kind === "int16") return new Int16Array(copy);
          if (kind === "int32") return new Int32Array(copy);
          if (kind === "uint32") return new Uint32Array(copy);
          return new Float32Array(copy);
        }
        const dv = surfDataView(u8);
        if (kind === "int16") {
          const out = new Int16Array(count);
          for (let n = 0; n < count; n++) out[n] = dv.getInt16(offset + 2 * n, littleEndian);
          return out;
        }
        if (kind === "int32") {
          const out = new Int32Array(count);
          for (let n = 0; n < count; n++) out[n] = dv.getInt32(offset + 4 * n, littleEndian);
          return out;
        }
        if (kind === "uint32") {
          const out = new Uint32Array(count);
          for (let n = 0; n < count; n++) out[n] = dv.getUint32(offset + 4 * n, littleEndian);
          return out;
        }
        const out = new Float32Array(count);
        for (let n = 0; n < count; n++) out[n] = dv.getFloat32(offset + 4 * n, littleEndian);
        return out;
      }

      // Shortest decimal text that reads back as exactly the same float32 (6 to 9 significant digits).
      // Used for text formats (MNI .obj) so that written files read back bit for bit.
      function surfFloat32Text(value) {
        const f = Math.fround(value);
        if (!Number.isFinite(f)) throw new Error(`Cannot write the number ${value} (not finite)`);
        if (f === 0) return "0";
        for (let digits = 6; digits <= 9; digits++) {
          const text = f.toPrecision(digits);
          // String(Number(...)) drops trailing zeros ("0.500000" → "0.5") and keeps exponents short
          if (Math.fround(Number(text)) === f) return String(Number(text));
        }
        return String(f); // not reached: 9 significant digits always identify a float32
      }

      // ---------- compression (pako by default) ----------
      // Decompress zlib or gzip bytes with opts.inflate or the global pako. Throws a plain-English
      // Error for damaged or cut-short data (pako throws strings and returns undefined when cut short).
      function surfInflate(u8, opts, what) {
        let inflate = opts && typeof opts.inflate === "function" ? opts.inflate : null;
        if (!inflate && typeof pako !== "undefined" && pako && typeof pako.inflate === "function") inflate = (bytes) => pako.inflate(bytes);
        if (!inflate) throw new Error(`${what} is compressed; reading it needs a decompression function (pass opts.inflate, or load pako)`);
        let out;
        try {
          out = inflate(u8);
        } catch (e) {
          throw new Error(`${what}: the compressed data are damaged (${(e && e.message) || e})`);
        }
        if (!(out instanceof Uint8Array)) throw new Error(`${what}: the compressed data end too early (file cut short?)`);
        return out;
      }
      // Compress bytes in zlib format with opts.deflate or the global pako; null when neither exists
      function surfDeflateFunction(opts) {
        if (opts && typeof opts.deflate === "function") return opts.deflate;
        if (typeof pako !== "undefined" && pako && typeof pako.deflate === "function") return (bytes) => pako.deflate(bytes);
        return null;
      }

      // ---------- base64 (GIFTI) ----------
      const SURF_BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
      // Character code → 6-bit value, −1 for characters that are not base64
      const SURF_BASE64_VALUES = (() => {
        const table = new Int16Array(128).fill(-1);
        for (let k = 0; k < 64; k++) table[SURF_BASE64_ALPHABET.charCodeAt(k)] = k;
        return table;
      })();
      // Base64 text → bytes. White space is skipped; "=" ends the data. Throws for other characters.
      function surfBase64Decode(text, what) {
        const out = new Uint8Array(Math.floor((text.length * 3) / 4) + 3);
        let group = 0, // up to 24 bits collected from 4 characters
          inGroup = 0, // characters in `group`
          written = 0;
        for (let k = 0; k < text.length; k++) {
          const code = text.charCodeAt(k);
          if (code <= 32) continue; // space, tab, new line
          if (code === 61) break; // "=": padding, the data end here
          const value = code < 128 ? SURF_BASE64_VALUES[code] : -1;
          if (value < 0) throw new Error(`${what}: the base64 data hold a character that is not base64 ("${text[k]}")`);
          group = (group << 6) | value;
          inGroup++;
          if (inGroup === 4) {
            out[written++] = (group >> 16) & 255;
            out[written++] = (group >> 8) & 255;
            out[written++] = group & 255;
            group = 0;
            inGroup = 0;
          }
        }
        // 2 or 3 leftover characters carry 1 or 2 more bytes (12 or 18 bits, the low bits are padding)
        if (inGroup === 1) throw new Error(`${what}: the base64 data end in the middle of a byte (cut short?)`);
        if (inGroup === 2) out[written++] = (group >> 4) & 255;
        if (inGroup === 3) {
          out[written++] = (group >> 10) & 255;
          out[written++] = (group >> 2) & 255;
        }
        return out.slice(0, written);
      }
      // Bytes → base64 text (no line breaks)
      function surfBase64Encode(u8) {
        const parts = [];
        let line = "";
        for (let k = 0; k < u8.length; k += 3) {
          const b0 = u8[k],
            b1 = k + 1 < u8.length ? u8[k + 1] : 0,
            b2 = k + 2 < u8.length ? u8[k + 2] : 0;
          const group = (b0 << 16) | (b1 << 8) | b2;
          line += SURF_BASE64_ALPHABET[(group >> 18) & 63] + SURF_BASE64_ALPHABET[(group >> 12) & 63];
          line += k + 1 < u8.length ? SURF_BASE64_ALPHABET[(group >> 6) & 63] : "=";
          line += k + 2 < u8.length ? SURF_BASE64_ALPHABET[group & 63] : "=";
          // join in pieces: one string grown by millions of "+=" steps is slow in some engines
          if (line.length >= 65536) {
            parts.push(line);
            line = "";
          }
        }
        parts.push(line);
        return parts.join("");
      }

      // ============================================================ small 4×4 matrix helpers
      function surfMat4Multiply(A, B) {
        const C = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
        for (let r = 0; r < 4; r++)
          for (let c = 0; c < 4; c++) C[r][c] = A[r][0] * B[0][c] + A[r][1] * B[1][c] + A[r][2] * B[2][c] + A[r][3] * B[3][c];
        return C;
      }
      // Inverse of an affine 4×4 (last row 0 0 0 1): inv([L t; 0 1]) = [L⁻¹  −L⁻¹·t; 0 1], L⁻¹ by the
      // adjugate (cofactors / determinant). Throws when L cannot be inverted.
      function surfInvertAffine(M) {
        const [a, b, c] = M[0],
          [d, e, f] = M[1],
          [g, h, i] = M[2];
        const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
        let size = 0;
        for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) size = Math.max(size, Math.abs(M[r][k]));
        if (!(Math.abs(det) > 1e-12 * size * size * size)) throw new Error("The matrix cannot be inverted (its 3×3 part squashes space flat)");
        const L = [
          [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det],
          [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det],
          [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det],
        ];
        const t = [M[0][3], M[1][3], M[2][3]];
        const out = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 1]];
        for (let r = 0; r < 3; r++) {
          for (let k = 0; k < 3; k++) out[r][k] = L[r][k];
          out[r][3] = -(L[r][0] * t[0] + L[r][1] * t[1] + L[r][2] * t[2]);
        }
        return out;
      }
      // Vertices (Float32Array 3n, mm) moved by M: a new Float32Array; the input is not changed.
      // Example: scanner = surfApplyMatrix(surface.vertices, surfTkrToScanner(surface.volumeInfo))
      function surfApplyMatrix(vertices, M) {
        if (vertices.length % 3 !== 0) throw new Error("Vertices must be x, y, z triples");
        const out = new Float32Array(vertices.length);
        for (let v = 0; v < vertices.length; v += 3) {
          const x = vertices[v],
            y = vertices[v + 1],
            z = vertices[v + 2];
          out[v] = M[0][0] * x + M[0][1] * y + M[0][2] * z + M[0][3];
          out[v + 1] = M[1][0] * x + M[1][1] * y + M[1][2] * z + M[1][3];
          out[v + 2] = M[2][0] * x + M[2][1] * y + M[2][2] * z + M[2][3];
        }
        return out;
      }
      // Length of each of the 3 first columns of M (voxel sizes of a vox2ras matrix, mm)
      function surfColumnLengths(M) {
        return [0, 1, 2].map((c) => Math.hypot(M[0][c], M[1][c], M[2][c]));
      }

      // ---------- face checks shared by the readers and writers ----------
      // Faces (any integer typed array or plain array, length 3m) → Uint32Array, after checking that
      // every vertex number is an integer in 0 … nVertices − 1. `what` names the file type.
      function surfCheckedFaces(faces, nVertices, what) {
        if (faces.length % 3 !== 0) throw new Error(`${what}: the face list must hold vertex triples (its length ${faces.length} is not a multiple of 3)`);
        const out = faces instanceof Uint32Array ? faces : new Uint32Array(faces.length);
        for (let n = 0; n < faces.length; n++) {
          const v = faces[n];
          if (!(Number.isInteger(v) && v >= 0 && v < nVertices))
            throw new Error(`${what}: face ${Math.floor(n / 3)} uses vertex ${v}, but the surface has ${nVertices} vertices (0 to ${nVertices - 1})`);
          out[n] = v;
        }
        return out;
      }
      // Vertices (Float32Array or array, length 3n) checked to be finite x, y, z triples → Float32Array
      function surfCheckedVertices(vertices, what) {
        if (vertices.length % 3 !== 0) throw new Error(`${what}: the vertex list must hold x, y, z triples (its length ${vertices.length} is not a multiple of 3)`);
        const out = vertices instanceof Float32Array ? vertices : Float32Array.from(vertices);
        for (let n = 0; n < out.length; n++)
          if (!Number.isFinite(out[n])) throw new Error(`${what}: vertex ${Math.floor(n / 3)} has a coordinate that is not a finite number`);
        return out;
      }

      // ============================================================ FreeSurfer surfaces
      // Read a FreeSurfer surface (triangle file FF FF FE, or the old quadrangle files FF FF FF / FF FF FD).
      // input: ArrayBuffer / Uint8Array of the whole file.
      // Returns {
      //   format: "freesurfer-triangles" | "freesurfer-quads" (int16 coordinates) | "freesurfer-quads-float",
      //   vertices: Float32Array 3n (mm; surface RAS unless useRealRAS), faces: Uint32Array 3m,
      //   nVertices, nFaces, createdBy: the stamp text ("" for quad files),
      //   volumeInfo: the footer { head: [20] or [2, flag, 20], valid: true/false, validText,
      //     filename, volume: [w, h, d] (voxels), voxelsize: [3] (mm), xras, yras, zras: [3] (unit
      //     direction of voxel axes i, j, k in scanner RAS), cras: [3] (mm, scanner RAS of the volume centre) }
      //     or null when the file has none,
      //   useRealRAS: true when the footer says the vertices are already scanner RAS,
      //   coordinateSpace: "surface RAS (tkr)" | "scanner RAS",
      //   footerProblem: null, or why a footer that is present could not be read (vertices and faces are
      //     still complete; volumeInfo is then null and the app should ask which volume the surface belongs to),
      //   warnings: [] }
      // Throws for a wrong magic number, a file cut short, or a face that uses a vertex that does not exist.
      function surfReadFreeSurfer(input) {
        const what = "FreeSurfer surface";
        const u8 = surfBytes(input, what);
        if (u8.length < 3) throw new Error(`Not a FreeSurfer surface: the file has ${u8.length} bytes, fewer than its 3-byte magic number`);
        const magic = surfRead3(u8, 0);
        if (magic === SURF_FS_TRIANGLE_MAGIC) return surfReadFreeSurferTriangles(u8);
        if (magic === SURF_FS_QUAD_MAGIC || magic === SURF_FS_NEW_QUAD_MAGIC) return surfReadFreeSurferQuads(u8, magic);
        throw new Error(`Not a FreeSurfer surface: the first 3 bytes are ${surfHex(u8, 0, 3)}, not FF FF FE (triangle surface) or FF FF FF / FF FF FD (old quadrangle surface)`);
      }

      function surfReadFreeSurferTriangles(u8) {
        const what = "FreeSurfer surface";
        const dv = surfDataView(u8);
        // The stamp ("created by … on …") runs from byte 3 to the first new line
        const newline = u8.indexOf(10, 3);
        if (newline < 0) throw new Error("FreeSurfer surface cut short: the 'created by' line after the magic number never ends");
        const createdBy = new TextDecoder("utf-8").decode(u8.subarray(3, newline));
        // FreeSurfer writes the stamp followed by "\n\n". All white-space bytes after the stamp line
        // are skipped, so files with one or two new lines both read. The next byte is the high byte of
        // the vertex count, 0 for any surface below 16.7 million vertices, so no number byte is skipped.
        let pos = newline + 1;
        while (pos < u8.length && (u8[pos] === 10 || u8[pos] === 13 || u8[pos] === 32 || u8[pos] === 9 || u8[pos] === 11 || u8[pos] === 12)) pos++;
        surfNeedBytes(u8, pos + 8, what, "the vertex and face counts");
        const nVertices = dv.getInt32(pos, false);
        const nFaces = dv.getInt32(pos + 4, false);
        surfCheckCount(nVertices, what, "number of vertices");
        surfCheckCount(nFaces, what, "number of faces");
        if (3 * nVertices > SURF_MAX_ELEMENTS || 3 * nFaces > SURF_MAX_ELEMENTS) throw new Error(`${what}: too many vertices or faces for a browser`);
        const verticesAt = pos + 8;
        const facesAt = verticesAt + 12 * nVertices;
        const footerAt = facesAt + 12 * nFaces;
        surfNeedBytes(u8, footerAt, what, `${nVertices.toLocaleString("en-US")} vertices and ${nFaces.toLocaleString("en-US")} faces`);
        const vertices = surfReadArray(u8, verticesAt, 3 * nVertices, "float32", false);
        const facesSigned = surfReadArray(u8, facesAt, 3 * nFaces, "int32", false);
        const faces = surfCheckedFaces(facesSigned, nVertices, what);
        const footer = surfReadFreeSurferFooter(u8, footerAt);
        return {
          format: "freesurfer-triangles",
          vertices,
          faces,
          nVertices,
          nFaces,
          createdBy,
          volumeInfo: footer.volumeInfo,
          useRealRAS: footer.useRealRAS,
          coordinateSpace: footer.useRealRAS ? "scanner RAS" : "surface RAS (tkr)",
          footerProblem: footer.problem,
          warnings: footer.problem ? [footer.problem] : [],
        };
      }

      // The footer after the faces. Returns { volumeInfo (or null), useRealRAS, problem (or null) }.
      // No footer at all (file ends after the faces) is not a problem: volumeInfo is null.
      function surfReadFreeSurferFooter(u8, at) {
        const result = { volumeInfo: null, useRealRAS: false, problem: null };
        if (at === u8.length) return result;
        const dv = surfDataView(u8);
        if (at + 4 > u8.length) {
          result.problem = `the ${u8.length - at} bytes after the faces are too few for a footer (ignored)`;
          return result;
        }
        let head = [dv.getInt32(at, false)];
        let pos = at + 4;
        if (head[0] === SURF_FS_TAG_USE_REAL_RAS) {
          // "2, flag, 20": the flag says whether the vertices are scanner RAS
          if (pos + 8 > u8.length) {
            result.problem = "the footer is cut short after its first code";
            return result;
          }
          head = [head[0], dv.getInt32(pos, false), dv.getInt32(pos + 4, false)];
          pos += 8;
          result.useRealRAS = head[1] === 1;
          if (head[2] !== SURF_FS_TAG_GEOMETRY) {
            result.problem = `unknown footer codes ${head.join(", ")} (expected 2, 0 or 1, 20); the volume information is not read`;
            return result;
          }
        } else if (head[0] !== SURF_FS_TAG_GEOMETRY) {
          result.problem = `unknown footer code ${head[0]} (expected 20, or 2 0 20); the volume information is not read`;
          return result;
        }
        // 8 text lines "key = value"; the value of `filename` may itself hold "=" signs
        const lines = {};
        for (const key of SURF_FS_FOOTER_KEYS) {
          const end = u8.indexOf(10, pos);
          if (end < 0) {
            result.problem = `the footer is cut short before its "${key}" line`;
            return result;
          }
          const line = new TextDecoder("utf-8").decode(u8.subarray(pos, end));
          pos = end + 1;
          const equals = line.indexOf("=");
          const name = equals >= 0 ? line.slice(0, equals).trim() : "";
          if (name !== key) {
            result.problem = `the footer line "${line.slice(0, 60)}" should start with "${key} ="`;
            return result;
          }
          lines[key] = line.slice(equals + 1).trim();
        }
        // "valid = 1  # volume info valid": the first number decides
        const validNumber = parseInt(lines.valid, 10);
        const numbers = (key, count) => {
          const parts = lines[key].split(/\s+/).filter((s) => s.length > 0);
          const values = parts.slice(0, count).map(Number);
          if (values.length !== count || !values.every(Number.isFinite)) return null;
          return values;
        };
        const info = {
          head,
          valid: validNumber === 1,
          validText: lines.valid,
          filename: lines.filename,
          volume: numbers("volume", 3),
          voxelsize: numbers("voxelsize", 3),
          xras: numbers("xras", 3),
          yras: numbers("yras", 3),
          zras: numbers("zras", 3),
          cras: numbers("cras", 3),
        };
        for (const key of ["volume", "voxelsize", "xras", "yras", "zras", "cras"])
          if (!info[key]) {
            result.problem = `the footer line "${key}" does not hold 3 numbers`;
            return result;
          }
        if (!info.volume.every((n) => Number.isInteger(n))) {
          result.problem = `the footer's volume size ${info.volume.join(" ")} is not three whole numbers`;
          return result;
        }
        result.volumeInfo = info;
        return result;
      }

      // Old quadrangle surfaces: magic, 3-byte counts, coordinates, 3-byte corner numbers.
      // Each quad (a, b, c, d) becomes two triangles. The split follows nibabel (read_geometry):
      // a even → (a, b, d) and (c, d, b); a odd → (a, b, c) and (a, c, d).
      function surfReadFreeSurferQuads(u8, magic) {
        const what = "FreeSurfer quadrangle surface";
        surfNeedBytes(u8, 9, what, "the magic number and the two counts");
        const nVertices = surfRead3(u8, 3);
        const nQuads = surfRead3(u8, 6);
        const coordinateBytes = magic === SURF_FS_QUAD_MAGIC ? 2 : 4;
        const quadsAt = 9 + 3 * coordinateBytes * nVertices;
        const end = quadsAt + 12 * nQuads;
        if (end > u8.length) {
          // FF FF FF is also the magic number of a new per-vertex data file: say so when that fits
          if (magic === SURF_FS_CURV_MAGIC && u8.length >= 15) {
            const dv = surfDataView(u8);
            const n = dv.getInt32(3, false);
            if (n >= 0 && 15 + 4 * n <= u8.length && dv.getInt32(11, false) === 1)
              throw new Error("This is a FreeSurfer per-vertex data file (curv, sulc, thickness …), not a surface: read it as per-vertex values");
          }
          surfNeedBytes(u8, end, what, `${nVertices} vertices and ${nQuads} quadrangles`);
        }
        const vertices = new Float32Array(3 * nVertices);
        if (magic === SURF_FS_QUAD_MAGIC) {
          // int16 hundredths of a millimetre; dividing in double then storing as float32 gives the
          // same float32 as nibabel's float64 result converted to float32
          const raw = surfReadArray(u8, 9, 3 * nVertices, "int16", false);
          for (let n = 0; n < raw.length; n++) vertices[n] = raw[n] / 100;
        } else vertices.set(surfReadArray(u8, 9, 3 * nVertices, "float32", false));
        const faces = new Uint32Array(6 * nQuads);
        let f = 0;
        for (let q = 0; q < nQuads; q++) {
          const at = quadsAt + 12 * q;
          const a = surfRead3(u8, at),
            b = surfRead3(u8, at + 3),
            c = surfRead3(u8, at + 6),
            d = surfRead3(u8, at + 9);
          const triangles = a % 2 === 0 ? [a, b, d, c, d, b] : [a, b, c, a, c, d];
          for (const v of triangles) faces[f++] = v;
        }
        surfCheckedFaces(faces, nVertices, what);
        return {
          format: magic === SURF_FS_QUAD_MAGIC ? "freesurfer-quads" : "freesurfer-quads-float",
          vertices,
          faces,
          nVertices,
          nFaces: 2 * nQuads,
          createdBy: "",
          volumeInfo: null,
          useRealRAS: false,
          coordinateSpace: "surface RAS (tkr)",
          footerProblem: null,
          warnings: [],
        };
      }

      // ============================================================ surface RAS ↔ scanner RAS
      // FreeSurfer's tkregister voxel → surface RAS matrix of a volume of `dims` voxels [w, h, d] with
      // voxel sizes `voxelSize` [sx, sy, sz] (mm). It ignores the volume's real directions: every volume
      // is treated as coronal LIA (i → left, j → inferior, k → anterior) with its centre (w/2, h/2, d/2)
      // at 0 (FreeSurfer MRIxfmCRS2XYZtkreg; nibabel MGHHeader.get_vox2ras_tkr):
      //   [[−sx, 0, 0, sx·w/2], [0, 0, sz, −sz·d/2], [0, −sy, 0, sy·h/2], [0, 0, 0, 1]]
      function surfTkrVox2ras(dims, voxelSize) {
        const [w, h, d] = dims,
          [sx, sy, sz] = voxelSize;
        return [
          [-sx, 0, 0, (sx * w) / 2],
          [0, 0, sz, (-sz * d) / 2],
          [0, -sy, 0, (sy * h) / 2],
          [0, 0, 0, 1],
        ];
      }
      // Inverse of surfTkrVox2ras, written out: surface RAS (x, y, z) → voxel
      //   i = w/2 − x/sx,  j = h/2 − z/sy,  k = d/2 + y/sz
      function surfTkrRas2vox(dims, voxelSize) {
        const [w, h, d] = dims,
          [sx, sy, sz] = voxelSize;
        if (!(sx > 0 && sy > 0 && sz > 0)) throw new Error(`The voxel sizes ${voxelSize.join(", ")} must be positive`);
        return [
          [-1 / sx, 0, 0, w / 2],
          [0, 0, -1 / sy, h / 2],
          [0, 1 / sz, 0, d / 2],
          [0, 0, 0, 1],
        ];
      }
      // Scanner voxel → RAS matrix described by a surface footer:
      //   column a = direction a × voxel size a;  translation = cras − Σ column a · dims[a] / 2
      // (cras is the scanner RAS of voxel (w/2, h/2, d/2), as for MGH headers).
      function surfVolumeInfoVox2ras(volumeInfo) {
        const v = volumeInfo;
        const columns = [v.xras, v.yras, v.zras].map((dir, a) => dir.map((x) => x * v.voxelsize[a]));
        const M = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 1]];
        for (let r = 0; r < 3; r++) {
          let centreOffset = 0;
          for (let a = 0; a < 3; a++) {
            M[r][a] = columns[a][r];
            centreOffset += columns[a][r] * (v.volume[a] / 2);
          }
          M[r][3] = v.cras[r] - centreOffset;
        }
        return M;
      }
      // Throws unless the footer describes a volume (valid = 1, sizes and directions usable)
      function surfCheckVolumeInfo(volumeInfo) {
        if (!volumeInfo) throw new Error("The surface has no volume information (footer): ask which volume it belongs to");
        if (!volumeInfo.valid)
          throw new Error(`The surface footer says its volume information is not valid ("valid = ${volumeInfo.validText}"): ask which volume the surface belongs to`);
        if (!volumeInfo.voxelsize.every((s) => s > 0)) throw new Error(`The surface footer's voxel sizes ${volumeInfo.voxelsize.join(", ")} must be positive`);
        if (!volumeInfo.volume.every((n) => n > 0)) throw new Error(`The surface footer's volume size ${volumeInfo.volume.join(" × ")} must be positive`);
      }
      // 4×4 surface RAS → scanner RAS from a surface footer (surfReadFreeSurfer(...).volumeInfo):
      //   M = vox2ras · inv(tkrVox2ras), both built from the footer's volume size, voxel sizes,
      //   directions and centre. A conformed volume (LIA, 1 mm) gives a pure shift by cras.
      // Throws when the footer is missing or not valid (the app then asks which volume the surface belongs to).
      function surfTkrToScanner(volumeInfo) {
        surfCheckVolumeInfo(volumeInfo);
        const vox2ras = surfVolumeInfoVox2ras(volumeInfo);
        const ras2voxTkr = surfTkrRas2vox(volumeInfo.volume, volumeInfo.voxelsize);
        return surfMat4Multiply(vox2ras, ras2voxTkr);
      }
      // 4×4 scanner RAS → surface RAS (the inverse of surfTkrToScanner), to write scanner-space meshes
      // as ordinary FreeSurfer surfaces: tkrVox2ras · inv(vox2ras).
      function surfScannerToTkr(volumeInfo) {
        surfCheckVolumeInfo(volumeInfo);
        const vox2ras = surfVolumeInfoVox2ras(volumeInfo);
        const tkr = surfTkrVox2ras(volumeInfo.volume, volumeInfo.voxelsize);
        return surfMat4Multiply(tkr, surfInvertAffine(vox2ras));
      }
      // The same surface RAS → scanner RAS matrix from a volume the user picked (for a surface without
      // a footer): dims [w, h, d] in file voxel order and its voxel → scanner RAS matrix (e.g. an MGH's
      // vox2ras, or the app's file affine). Voxel sizes are the lengths of vox2ras's columns, as FreeSurfer
      // takes them.
      function surfTkrToScannerForVolume(dims, vox2ras) {
        const voxelSize = surfColumnLengths(vox2ras);
        return surfMat4Multiply(vox2ras, surfTkrRas2vox(dims, voxelSize));
      }
      // A surface footer (volumeInfo, as surfReadFreeSurfer returns it) that describes a volume of
      // `dims` voxels with voxel → scanner RAS matrix `vox2ras`, for surfWriteFreeSurfer.
      //   voxelsize = column lengths, xras/yras/zras = unit columns, cras = vox2ras · (dims / 2)
      function surfVolumeInfoFromVolume(dims, vox2ras, filename) {
        const voxelsize = surfColumnLengths(vox2ras);
        const direction = (a) => [0, 1, 2].map((r) => vox2ras[r][a] / voxelsize[a]);
        const centre = [dims[0] / 2, dims[1] / 2, dims[2] / 2];
        const cras = [0, 1, 2].map((r) => vox2ras[r][0] * centre[0] + vox2ras[r][1] * centre[1] + vox2ras[r][2] * centre[2] + vox2ras[r][3]);
        return {
          head: [SURF_FS_TAG_USE_REAL_RAS, 0, SURF_FS_TAG_GEOMETRY],
          valid: true,
          validText: "1  # volume info valid",
          filename: filename || "",
          volume: dims.slice(0, 3),
          voxelsize,
          xras: direction(0),
          yras: direction(1),
          zras: direction(2),
          cras,
        };
      }
      // Surface vertices → scanner RAS for any surface read by surfReadFreeSurfer: identity when the
      // footer says useRealRAS, else surfTkrToScanner(footer). Throws when there is no usable footer.
      function surfSurfaceToScanner(surface) {
        if (surface.useRealRAS) return [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
        return surfTkrToScanner(surface.volumeInfo);
      }

      // ============================================================ FreeSurfer per-vertex data (curv)
      // Read lh.curv, lh.sulc, lh.thickness … (new format FF FF FF, or the old 3-byte format).
      // Returns { format: "curv" | "curv-old", values: Float32Array (one per vertex; old format: the
      //   stored hundredths divided by 100), nVertices, nFaces, valuesPerVertex, warnings }.
      // Throws for a surface passed by mistake, more than one value per vertex, or a file cut short.
      function surfReadCurv(input) {
        const what = "FreeSurfer per-vertex data (curv)";
        const u8 = surfBytes(input, what);
        if (u8.length < 3) throw new Error(`Not a FreeSurfer per-vertex data file: it has only ${u8.length} bytes`);
        const magic = surfRead3(u8, 0);
        if (magic === SURF_FS_TRIANGLE_MAGIC || magic === SURF_FS_NEW_QUAD_MAGIC)
          throw new Error(`This is a FreeSurfer surface (first 3 bytes ${surfHex(u8, 0, 3)}), not per-vertex data: read it as a surface`);
        const dv = surfDataView(u8);
        const warnings = [];
        if (magic === SURF_FS_CURV_MAGIC) {
          surfNeedBytes(u8, 15, what, "the three counts");
          const nVertices = dv.getInt32(3, false);
          const nFaces = dv.getInt32(7, false);
          const valuesPerVertex = dv.getInt32(11, false);
          surfCheckCount(nVertices, what, "number of vertices");
          if (valuesPerVertex !== 1) throw new Error(`${what}: ${valuesPerVertex} values per vertex; only files with 1 value per vertex are supported`);
          surfNeedBytes(u8, 15 + 4 * nVertices, what, `${nVertices.toLocaleString("en-US")} values`);
          if (u8.length > 15 + 4 * nVertices) warnings.push(`${u8.length - 15 - 4 * nVertices} bytes after the values were ignored`);
          return { format: "curv", values: surfReadArray(u8, 15, nVertices, "float32", false), nVertices, nFaces, valuesPerVertex, warnings };
        }
        // old format: 3-byte counts, then int16 hundredths
        surfNeedBytes(u8, 6, what, "the two counts");
        const nVertices = surfRead3(u8, 0);
        const nFaces = surfRead3(u8, 3);
        surfNeedBytes(u8, 6 + 2 * nVertices, what, `${nVertices.toLocaleString("en-US")} values (old format)`);
        if (u8.length > 6 + 2 * nVertices) warnings.push(`${u8.length - 6 - 2 * nVertices} bytes after the values were ignored`);
        const raw = surfReadArray(u8, 6, nVertices, "int16", false);
        const values = new Float32Array(nVertices);
        for (let n = 0; n < nVertices; n++) values[n] = raw[n] / 100;
        return { format: "curv-old", values, nVertices, nFaces, valuesPerVertex: 1, warnings };
      }

      // ============================================================ FreeSurfer .annot
      // Read a parcellation (lh.aparc.annot …).
      // Returns {
      //   format: "annot" (colour table version 2) | "annot-old",
      //   nVertices, values: Int32Array (annotation value of each vertex as stored, 0 = no label),
      //   labels: Int32Array (index into colorTable of each vertex, −1 for a vertex without an entry),
      //   colorTable: array (length = the file's table size) of { index, name, r, g, b, t, a (0–255;
      //     a = 255 − t), value (= r + 256·g + 65536·b) }, null where the file has no entry,
      //   colorTableFile: the original table's file name stored in the annotation,
      //   warnings }.
      // A vertex value 0 always gives −1 (FreeSurfer's "no label", also nibabel's), even when an entry
      // is black. A value without an entry gives −1 too (nibabel returns an arbitrary index there).
      // When two entries share one colour, the lower index wins.
      // Throws for a file cut short, a missing colour table or an unknown table version.
      function surfReadAnnot(input) {
        const what = "FreeSurfer annotation (.annot)";
        const u8 = surfBytes(input, what);
        const dv = surfDataView(u8);
        surfNeedBytes(u8, 4, what, "the vertex count");
        const nVertices = dv.getInt32(0, false);
        surfCheckCount(nVertices, what, "number of vertices");
        surfNeedBytes(u8, 4 + 8 * nVertices + 4, what, `${nVertices.toLocaleString("en-US")} vertex labels and the colour-table flag`);
        // (vertex number, value) pairs; FreeSurfer places each value at its vertex number
        const values = new Int32Array(nVertices);
        for (let n = 0; n < nVertices; n++) {
          const vertex = dv.getInt32(4 + 8 * n, false);
          if (vertex < 0 || vertex >= nVertices) throw new Error(`${what}: pair ${n} names vertex ${vertex}, but the file has ${nVertices} vertices`);
          values[vertex] = dv.getInt32(8 + 8 * n, false);
        }
        let pos = 4 + 8 * nVertices;
        const hasTable = dv.getInt32(pos, false);
        pos += 4;
        if (hasTable !== 1 || pos + 4 > u8.length) throw new Error(`${what}: the file has no colour table, so its labels have no names or colours`);
        // a small reader of int32 and length-prefixed text that throws "cut short" at the end of the file
        const int = (name) => {
          surfNeedBytes(u8, pos + 4, what, `the colour-table fields up to the ${name}`);
          const v = dv.getInt32(pos, false);
          pos += 4;
          return v;
        };
        const text = (name) => {
          const length = int(`length of ${name}`);
          if (length < 0) throw new Error(`${what}: negative text length ${length} in the colour table (${name})`);
          surfNeedBytes(u8, pos + length, what, `the colour-table fields up to the ${name}`);
          let end = pos;
          while (end < pos + length && u8[end] !== 0) end++; // the text stops at its NUL byte
          const s = new TextDecoder("utf-8").decode(u8.subarray(pos, end));
          pos += length;
          return s;
        };
        const entry = (index, name) => {
          const r = int("red"),
            g = int("green"),
            b = int("blue"),
            t = int("transparency");
          return { index, name, r, g, b, t, a: 255 - t, value: r + 256 * g + 65536 * b };
        };
        let colorTable, colorTableFile, format;
        const first = int("version or number of entries");
        if (first > 0) {
          // old table: nEntries, file name, then nEntries × (name, R, G, B, T) at index 0, 1, 2 …
          format = "annot-old";
          colorTableFile = text("table file name");
          colorTable = [];
          for (let k = 0; k < first; k++) colorTable.push(entry(k, text(`name of entry ${k}`)));
        } else {
          if (-first !== 2) throw new Error(`${what}: unknown colour-table version ${-first} (only version 2 and the old layout are known)`);
          format = "annot";
          const maxIndex = int("table size");
          if (maxIndex < 0 || maxIndex > 1e7) throw new Error(`${what}: impossible colour-table size ${maxIndex}`);
          colorTableFile = text("table file name");
          const nEntries = int("number of entries");
          colorTable = new Array(maxIndex).fill(null);
          for (let k = 0; k < nEntries; k++) {
            const index = int(`index of entry ${k}`);
            if (index < 0 || index >= maxIndex) throw new Error(`${what}: colour-table entry ${k} has index ${index}, outside the table size ${maxIndex}`);
            colorTable[index] = entry(index, text(`name of entry ${index}`));
          }
        }
        // value → lowest index with that value (Map keeps the first one set)
        const indexOfValue = new Map();
        for (const e of colorTable) if (e && !indexOfValue.has(e.value)) indexOfValue.set(e.value, e.index);
        const labels = new Int32Array(nVertices);
        let unmatched = 0;
        for (let n = 0; n < nVertices; n++) {
          const v = values[n];
          if (v === 0) labels[n] = -1;
          else if (indexOfValue.has(v)) labels[n] = indexOfValue.get(v);
          else {
            labels[n] = -1;
            unmatched++;
          }
        }
        const warnings = unmatched ? [`${unmatched} vertices have annotation values that match no colour-table entry (label −1)`] : [];
        return { format, nVertices, values, labels, colorTable, colorTableFile, warnings };
      }

      // ============================================================ GIFTI
      // ---------- a small, tolerant XML scanner (no DOMParser in workers or node) ----------
      // Element: { name, attrs: {name: value}, children: [elements], text: the element's own text
      // (CDATA included, entities decoded, children's text not included), closed: true/false }.
      // Comments, <?…?> and <!DOCTYPE …> are skipped. A closing tag closes the nearest open element of
      // that name (and those opened inside it); a closing tag without an open element is ignored.
      function giiDecodeEntities(s) {
        if (s.indexOf("&") < 0) return s;
        const named = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
        // &name; or &#123; or &#x7B; (the regular expression: "&", then a name or "#" + digits or
        // "#x" + hex digits, then ";")
        return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (whole, body) => {
          if (body[0] === "#") {
            const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
            return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
          }
          return Object.prototype.hasOwnProperty.call(named, body) ? named[body] : whole;
        });
      }
      function giiParseXml(text) {
        const documentNode = { name: "#document", attrs: {}, children: [], parts: [], text: "", closed: false };
        const stack = [documentNode];
        const finish = (element) => {
          element.text = element.parts.join("");
          element.parts = null;
        };
        const n = text.length;
        let pos = 0;
        while (pos < n) {
          const lt = text.indexOf("<", pos);
          const top = stack[stack.length - 1];
          if (lt < 0) {
            top.parts.push(giiDecodeEntities(text.slice(pos)));
            break;
          }
          if (lt > pos) top.parts.push(giiDecodeEntities(text.slice(pos, lt)));
          if (text.startsWith("<!--", lt)) {
            const end = text.indexOf("-->", lt + 4);
            if (end < 0) throw new Error("GIFTI (XML) cut short: a comment <!-- is never closed");
            pos = end + 3;
          } else if (text.startsWith("<![CDATA[", lt)) {
            const end = text.indexOf("]]>", lt + 9);
            if (end < 0) throw new Error("GIFTI (XML) cut short: a <![CDATA[ section is never closed");
            top.parts.push(text.slice(lt + 9, end));
            pos = end + 3;
          } else if (text.startsWith("<?", lt)) {
            const end = text.indexOf("?>", lt + 2);
            if (end < 0) throw new Error("GIFTI (XML) cut short: a <? … ?> instruction is never closed");
            pos = end + 2;
          } else if (text.startsWith("<!", lt)) {
            // <!DOCTYPE …>, possibly with an internal [ … ] part
            let k = lt + 2,
              depth = 0;
            while (k < n && !(text[k] === ">" && depth === 0)) {
              if (text[k] === "[") depth++;
              else if (text[k] === "]") depth--;
              k++;
            }
            pos = k + 1;
          } else if (text[lt + 1] === "/") {
            const end = text.indexOf(">", lt);
            if (end < 0) throw new Error("GIFTI (XML) cut short inside a closing tag");
            const name = text.slice(lt + 2, end).trim();
            let k = stack.length - 1;
            while (k > 0 && stack[k].name !== name) k--;
            if (k > 0)
              while (stack.length > k) {
                const element = stack.pop();
                element.closed = stack.length === k;
                finish(element);
              }
            pos = end + 1;
          } else {
            // start tag: name, then attributes name="value" / name='value' (tolerant of unquoted values)
            let k = lt + 1;
            while (k < n && !/[\s/>]/.test(text[k])) k++;
            const element = { name: text.slice(lt + 1, k), attrs: {}, children: [], parts: [], text: "", closed: false };
            let selfClosing = false;
            for (;;) {
              while (k < n && /\s/.test(text[k])) k++;
              if (k >= n) throw new Error(`GIFTI (XML) cut short inside the <${element.name}> tag`);
              if (text[k] === ">") {
                k++;
                break;
              }
              if (text[k] === "/" && text[k + 1] === ">") {
                selfClosing = true;
                k += 2;
                break;
              }
              const nameStart = k;
              while (k < n && !/[\s=/>]/.test(text[k])) k++;
              const attrName = text.slice(nameStart, k);
              while (k < n && /\s/.test(text[k])) k++;
              let value = "";
              if (text[k] === "=") {
                k++;
                while (k < n && /\s/.test(text[k])) k++;
                const quote = text[k];
                if (quote === '"' || quote === "'") {
                  const close = text.indexOf(quote, k + 1);
                  if (close < 0) throw new Error(`GIFTI (XML) cut short inside the attribute ${attrName} of <${element.name}>`);
                  value = text.slice(k + 1, close);
                  k = close + 1;
                } else {
                  const valueStart = k;
                  while (k < n && !/[\s>]/.test(text[k])) k++;
                  value = text.slice(valueStart, k);
                }
              }
              if (attrName.length) element.attrs[attrName] = giiDecodeEntities(value);
              else k++; // a stray character: step over it
            }
            top.children.push(element);
            if (selfClosing) {
              element.closed = true;
              finish(element);
            } else stack.push(element);
            pos = k;
          }
        }
        // elements still open at the end of the text (a file cut short) keep closed = false
        while (stack.length) finish(stack.pop());
        return documentNode;
      }
      function giiChild(element, name) {
        return element.children.find((c) => c.name === name) || null;
      }
      function giiChildren(element, name) {
        return element.children.filter((c) => c.name === name);
      }
      // <MetaData><MD><Name>…</Name><Value>…</Value></MD>…</MetaData> → { name: value } (texts trimmed)
      function giiReadMetadata(element) {
        const metadata = {};
        if (!element) return metadata;
        for (const md of giiChildren(element, "MD")) {
          const name = giiChild(md, "Name");
          const value = giiChild(md, "Value");
          if (name) metadata[name.text.trim()] = value ? value.text.trim() : "";
        }
        return metadata;
      }
      // Intent attribute (a name or a number) → { name, code }; an unknown name keeps code null
      function giiIntent(attr) {
        const text = String(attr == null ? "NIFTI_INTENT_NONE" : attr).trim();
        if (/^\d+$/.test(text)) {
          const code = Number(text);
          const name = Object.keys(GII_INTENTS).find((k) => GII_INTENTS[k] === code);
          return { name: name || `intent ${code}`, code };
        }
        return { name: text, code: Object.prototype.hasOwnProperty.call(GII_INTENTS, text) ? GII_INTENTS[text] : null };
      }
      // DataType attribute (a name or a NIfTI number) → { name, dtype, bytes }; throws for the other types
      function giiDataType(attr, where) {
        const text = String(attr == null ? "" : attr).trim();
        let name = text;
        if (/^\d+$/.test(text)) {
          const code = Number(text);
          name = Object.keys(GII_DATA_TYPES).find((k) => GII_DATA_TYPES[k].code === code) || GII_OTHER_TYPE_NAMES[code] || `NIfTI type ${code}`;
        }
        if (!Object.prototype.hasOwnProperty.call(GII_DATA_TYPES, name))
          throw new Error(`GIFTI ${where}: data type ${name || "(none given)"} is not supported (MARVIN reads NIFTI_TYPE_FLOAT32, NIFTI_TYPE_INT32 and NIFTI_TYPE_UINT8)`);
        return { name, dtype: GII_DATA_TYPES[name].dtype, bytes: GII_DATA_TYPES[name].bytes };
      }
      // A typed array of `count` numbers of `dtype` read from white-space-separated text (ASCII encoding)
      function giiAsciiNumbers(text, count, dtype, where) {
        const out = dtype === "float32" ? new Float32Array(count) : dtype === "int32" ? new Int32Array(count) : new Uint8Array(count);
        const isInteger = dtype !== "float32";
        const low = dtype === "uint8" ? 0 : -2147483648,
          high = dtype === "uint8" ? 255 : 2147483647;
        let k = 0,
          n = 0;
        const length = text.length;
        while (k < length) {
          while (k < length && text.charCodeAt(k) <= 32) k++;
          if (k >= length) break;
          const start = k;
          while (k < length && text.charCodeAt(k) > 32) k++;
          const token = text.slice(start, k);
          const value = Number(token);
          if (!Number.isFinite(value)) throw new Error(`GIFTI ${where}: "${token.slice(0, 30)}" is not a number`);
          if (isInteger && !(Number.isInteger(value) && value >= low && value <= high))
            throw new Error(`GIFTI ${where}: ${token} is not a whole number in the range of ${dtype}`);
          if (n >= count) throw new Error(`GIFTI ${where}: the ASCII data hold more than the ${count} numbers given by the Dim attributes`);
          out[n++] = value; // a Float32Array rounds to the nearest float32, as numpy's conversion does
        }
        if (n !== count) throw new Error(`GIFTI ${where}: the ASCII data hold ${n} numbers, the Dim attributes say ${count} (cut short?)`);
        return out;
      }
      // Column-major array (first index fastest, Fortran order) → row-major (last index fastest)
      function giiColumnToRowMajor(source, dims) {
        const out = new source.constructor(source.length);
        if (dims.length === 2) {
          const [rows, cols] = dims;
          // element (r, c) is at c·rows + r in column-major order and at r·cols + c in row-major order
          for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out[r * cols + c] = source[c * rows + r];
          return out;
        }
        // general case: walk the row-major positions with an odometer over the indices (last fastest)
        const columnStride = [];
        let stride = 1;
        for (let a = 0; a < dims.length; a++) {
          columnStride.push(stride);
          stride *= dims[a];
        }
        const index = new Array(dims.length).fill(0);
        for (let r = 0; r < source.length; r++) {
          let c = 0;
          for (let a = 0; a < dims.length; a++) c += index[a] * columnStride[a];
          out[r] = source[c];
          for (let a = dims.length - 1; a >= 0; a--) {
            index[a]++;
            if (index[a] < dims[a]) break;
            index[a] = 0;
          }
        }
        return out;
      }
      // One <DataArray> → { index, intent, intentCode, dataType, dims, data (row-major typed array),
      //   encoding, endian, arrayIndexingOrder (as in the file), metadata, transforms: [{ dataSpace,
      //   transformedSpace, matrix 4×4 }] }
      function giiReadDataArray(element, index, opts) {
        const where = `data array ${index}`;
        const a = element.attrs;
        const intent = giiIntent(a.Intent);
        const type = giiDataType(a.DataType, where);
        const dimensionality = parseInt(a.Dimensionality, 10);
        if (!(dimensionality >= 1 && dimensionality <= 6)) throw new Error(`GIFTI ${where}: Dimensionality "${a.Dimensionality}" must be 1 to 6`);
        const dims = [];
        for (let d = 0; d < dimensionality; d++) {
          const size = Number(a[`Dim${d}`]);
          if (!(Number.isInteger(size) && size >= 0)) throw new Error(`GIFTI ${where}: Dim${d} = "${a[`Dim${d}`]}" is not a size`);
          dims.push(size);
        }
        let count = 1;
        for (const size of dims) count *= size;
        surfCheckCount(count, `GIFTI ${where}`, "numbers");
        const encoding = String(a.Encoding || "").trim();
        const endian = String(a.Endian || "LittleEndian").trim();
        if (endian !== "LittleEndian" && endian !== "BigEndian") throw new Error(`GIFTI ${where}: unknown Endian "${endian}" (LittleEndian or BigEndian)`);
        const order = String(a.ArrayIndexingOrder || "RowMajorOrder").trim();
        if (order !== "RowMajorOrder" && order !== "ColumnMajorOrder")
          throw new Error(`GIFTI ${where}: unknown ArrayIndexingOrder "${order}" (RowMajorOrder or ColumnMajorOrder)`);
        const dataElement = giiChild(element, "Data");
        const dataText = dataElement ? dataElement.text : "";
        let data;
        if (encoding === "ASCII") data = giiAsciiNumbers(dataText, count, type.dtype, where);
        else if (encoding === "Base64Binary" || encoding === "GZipBase64Binary") {
          let bytes = surfBase64Decode(dataText, `GIFTI ${where}`);
          if (encoding === "GZipBase64Binary") bytes = surfInflate(bytes, opts, `GIFTI ${where} (GZipBase64Binary)`);
          if (bytes.length !== count * type.bytes)
            throw new Error(`GIFTI ${where}: the data hold ${bytes.length} bytes, the Dim attributes and ${type.name} need ${count * type.bytes} (cut short?)`);
          data = surfReadArray(bytes, 0, count, type.dtype, endian === "LittleEndian");
        } else if (encoding === "ExternalFileBinary")
          throw new Error(`GIFTI ${where} keeps its data in an external file ("${a.ExternalFileName || ""}", Encoding ExternalFileBinary); this is not supported: only data inside the .gii file are read`);
        else throw new Error(`GIFTI ${where}: unknown Encoding "${encoding}" (ASCII, Base64Binary, GZipBase64Binary)`);
        if (order === "ColumnMajorOrder" && dims.length > 1) data = giiColumnToRowMajor(data, dims);
        const transforms = giiChildren(element, "CoordinateSystemTransformMatrix").map((t, k) => {
          const dataSpace = giiChild(t, "DataSpace");
          const transformedSpace = giiChild(t, "TransformedSpace");
          const matrixData = giiChild(t, "MatrixData");
          const numbers = (matrixData ? matrixData.text : "").split(/\s+/).filter((s) => s.length).map(Number);
          if (numbers.length !== 16 || !numbers.every(Number.isFinite))
            throw new Error(`GIFTI ${where}: transform ${k} has ${numbers.length} numbers in MatrixData instead of 16`);
          return {
            dataSpace: dataSpace ? dataSpace.text.trim() : "",
            transformedSpace: transformedSpace ? transformedSpace.text.trim() : "",
            // MatrixData lists the 16 numbers row by row
            matrix: [numbers.slice(0, 4), numbers.slice(4, 8), numbers.slice(8, 12), numbers.slice(12, 16)],
          };
        });
        return {
          index,
          intent: intent.name,
          intentCode: intent.code,
          dataType: type.name,
          dims,
          data,
          encoding,
          endian,
          arrayIndexingOrder: order,
          metadata: giiReadMetadata(giiChild(element, "MetaData")),
          transforms,
        };
      }
      // Read a GIFTI file. input: string or bytes (UTF-8). opts.inflate: see the file header.
      // Returns { version, numberOfDataArrays (as the file says), metadata: {name: value},
      //   labelTable: [{ key, name, red, green, blue, alpha (0–1 floats as stored) }] or null when the
      //   file has none, dataArrays: [see giiReadDataArray], warnings }.
      // Throws when the text has no <GIFTI> element, is cut short, or a data array cannot be read.
      function giiRead(input, opts = {}) {
        const text = surfText(input, "GIFTI");
        const tree = giiParseXml(text);
        const gifti = giiChild(tree, "GIFTI");
        if (!gifti) throw new Error("Not a GIFTI file: there is no <GIFTI> element");
        if (!gifti.closed) throw new Error("GIFTI file cut short: the <GIFTI> element is never closed");
        const labelTableElement = giiChild(gifti, "LabelTable");
        let labelTable = null;
        if (labelTableElement)
          labelTable = giiChildren(labelTableElement, "Label").map((label) => {
            const at = label.attrs;
            const number = (name, fallback) => (at[name] != null && at[name] !== "" ? Number(at[name]) : fallback);
            // GIFTI 1.0 calls the key "Key"; older files "Index"
            const key = number("Key", number("Index", NaN));
            if (!Number.isInteger(key)) throw new Error(`GIFTI label table: the label "${label.text.trim()}" has no whole-number Key`);
            return { key, name: label.text.trim(), red: number("Red", 0), green: number("Green", 0), blue: number("Blue", 0), alpha: number("Alpha", 1) };
          });
        const dataArrays = giiChildren(gifti, "DataArray").map((element, k) => giiReadDataArray(element, k, opts));
        const declared = parseInt(gifti.attrs.NumberOfDataArrays, 10);
        const warnings = [];
        if (Number.isFinite(declared) && declared !== dataArrays.length)
          warnings.push(`the file says NumberOfDataArrays = ${declared} but holds ${dataArrays.length}`);
        return {
          version: gifti.attrs.Version || "",
          numberOfDataArrays: Number.isFinite(declared) ? declared : dataArrays.length,
          metadata: giiReadMetadata(giiChild(gifti, "MetaData")),
          labelTable,
          dataArrays,
          warnings,
        };
      }
      // The surface of a GIFTI file read by giiRead: its NIFTI_INTENT_POINTSET array (n × 3 float32)
      // and NIFTI_INTENT_TRIANGLE array (m × 3 int32).
      // Returns { vertices: Float32Array 3n (mm, in the point set's own space), faces: Uint32Array 3m,
      //   nVertices, nFaces, transforms (of the point set; transforms[0].matrix maps the vertices to its
      //   TransformedSpace), pointsetMetadata, metadata (file level) }.
      // Throws when either array is missing or has the wrong shape or type.
      function giiSurface(gii) {
        const pointsets = gii.dataArrays.filter((d) => d.intent === "NIFTI_INTENT_POINTSET");
        const triangles = gii.dataArrays.filter((d) => d.intent === "NIFTI_INTENT_TRIANGLE");
        if (pointsets.length !== 1) throw new Error(`This GIFTI file has ${pointsets.length} point sets (NIFTI_INTENT_POINTSET); a surface needs exactly one`);
        if (triangles.length !== 1) throw new Error(`This GIFTI file has ${triangles.length} triangle lists (NIFTI_INTENT_TRIANGLE); a surface needs exactly one`);
        const p = pointsets[0],
          t = triangles[0];
        if (p.dims.length !== 2 || p.dims[1] !== 3 || p.dataType !== "NIFTI_TYPE_FLOAT32")
          throw new Error(`GIFTI point set: expected n × 3 NIFTI_TYPE_FLOAT32, found ${p.dims.join(" × ")} ${p.dataType}`);
        if (t.dims.length !== 2 || t.dims[1] !== 3 || t.dataType !== "NIFTI_TYPE_INT32")
          throw new Error(`GIFTI triangles: expected m × 3 NIFTI_TYPE_INT32, found ${t.dims.join(" × ")} ${t.dataType}`);
        const nVertices = p.dims[0];
        return {
          vertices: p.data,
          faces: surfCheckedFaces(t.data, nVertices, "GIFTI triangles"),
          nVertices,
          nFaces: t.dims[0],
          transforms: p.transforms,
          pointsetMetadata: p.metadata,
          metadata: gii.metadata,
        };
      }
      // Text for XML: & < > " escaped (used in attribute values and element text)
      function giiEscape(s) {
        return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      }
      function giiMetadataXml(metadata, indent) {
        const names = Object.keys(metadata || {});
        if (!names.length) return `${indent}<MetaData/>\n`;
        let xml = `${indent}<MetaData>\n`;
        for (const name of names) xml += `${indent}  <MD><Name>${giiEscape(name)}</Name><Value>${giiEscape(metadata[name])}</Value></MD>\n`;
        return xml + `${indent}</MetaData>\n`;
      }
      // Bytes of a typed array as little-endian (written explicitly, independent of the machine)
      function giiLittleEndianBytes(array, dtype) {
        const out = new Uint8Array(array.length * 4);
        const dv = surfDataView(out);
        if (dtype === "float32") for (let n = 0; n < array.length; n++) dv.setFloat32(4 * n, array[n], true);
        else for (let n = 0; n < array.length; n++) dv.setInt32(4 * n, array[n], true);
        return out;
      }
      // Write a surface as a GIFTI .surf.gii (XML text): a NIFTI_INTENT_POINTSET array (n × 3 float32)
      // and a NIFTI_INTENT_TRIANGLE array (m × 3 int32), both little-endian, row-major.
      // vertices: Float32Array / array 3n (mm); faces: integer array 3m (0-based).
      // opts: encoding "GZipBase64Binary" (default when a zlib function exists: opts.deflate or pako) or
      //   "Base64Binary"; deflate (bytes → zlib bytes); metadata {name: value} (file level);
      //   pointsetMetadata {name: value}, e.g. { AnatomicalStructurePrimary: "CortexLeft" };
      //   transform { matrix 4×4, dataSpace (default "NIFTI_XFORM_UNKNOWN"),
      //   transformedSpace (default "NIFTI_XFORM_SCANNER_ANAT") } written on the point set.
      // Returns the XML string. Throws for bad vertices or faces, or GZip asked without a zlib function.
      function giiWriteSurface(vertices, faces, opts = {}) {
        const what = "GIFTI surface writer";
        const points = surfCheckedVertices(vertices, what);
        const nVertices = points.length / 3;
        const triangles = surfCheckedFaces(faces, nVertices, what);
        const deflate = surfDeflateFunction(opts);
        const encoding = opts.encoding || (deflate ? "GZipBase64Binary" : "Base64Binary");
        if (encoding !== "Base64Binary" && encoding !== "GZipBase64Binary") throw new Error(`${what}: encoding must be Base64Binary or GZipBase64Binary, not ${encoding}`);
        if (encoding === "GZipBase64Binary" && !deflate) throw new Error(`${what}: GZipBase64Binary needs a zlib function (opts.deflate, or load pako)`);
        const dataText = (bytes) => surfBase64Encode(encoding === "GZipBase64Binary" ? deflate(bytes) : bytes);
        const arrayXml = (intent, dataType, rows, data, dtype, extra) =>
          `  <DataArray Intent="${intent}" DataType="${dataType}" ArrayIndexingOrder="RowMajorOrder" Dimensionality="2" Dim0="${rows}" Dim1="3" ` +
          `Encoding="${encoding}" Endian="LittleEndian" ExternalFileName="" ExternalFileOffset="">\n` +
          extra +
          `    <Data>${dataText(giiLittleEndianBytes(data, dtype))}</Data>\n` +
          "  </DataArray>\n";
        let transformXml = "";
        if (opts.transform) {
          const M = opts.transform.matrix;
          if (!Array.isArray(M) || M.length !== 4 || !M.every((row) => Array.isArray(row) && row.length === 4 && row.every(Number.isFinite)))
            throw new Error(`${what}: transform.matrix must be 4 rows of 4 finite numbers`);
          transformXml =
            "    <CoordinateSystemTransformMatrix>\n" +
            `      <DataSpace>${giiEscape(opts.transform.dataSpace || "NIFTI_XFORM_UNKNOWN")}</DataSpace>\n` +
            `      <TransformedSpace>${giiEscape(opts.transform.transformedSpace || "NIFTI_XFORM_SCANNER_ANAT")}</TransformedSpace>\n` +
            // String(number) is the shortest text that reads back as the same double
            `      <MatrixData>${M.map((row) => row.map((v) => String(v)).join(" ")).join("\n")}</MatrixData>\n` +
            "    </CoordinateSystemTransformMatrix>\n";
        }
        return (
          '<?xml version="1.0" encoding="UTF-8"?>\n' +
          '<!DOCTYPE GIFTI SYSTEM "http://www.nitrc.org/frs/download.php/115/gifti.dtd">\n' +
          '<GIFTI Version="1.0" NumberOfDataArrays="2">\n' +
          giiMetadataXml(opts.metadata, "  ") +
          "  <LabelTable/>\n" +
          arrayXml("NIFTI_INTENT_POINTSET", "NIFTI_TYPE_FLOAT32", nVertices, points, "float32", giiMetadataXml(opts.pointsetMetadata, "    ") + transformXml) +
          arrayXml("NIFTI_INTENT_TRIANGLE", "NIFTI_TYPE_INT32", triangles.length / 3, triangles, "int32", "    <MetaData/>\n") +
          "</GIFTI>\n"
        );
      }

      // ============================================================ MNI and Wavefront .obj
      // ---------- a token cursor over text (white-space-separated words) ----------
      function surfTokenCursor(text) {
        return { text, pos: 0 };
      }
      // Next word, or null at the end of the text
      function surfNextToken(cursor) {
        const text = cursor.text,
          n = text.length;
        let k = cursor.pos;
        while (k < n && text.charCodeAt(k) <= 32) k++;
        if (k >= n) {
          cursor.pos = n;
          return null;
        }
        const start = k;
        while (k < n && text.charCodeAt(k) > 32) k++;
        cursor.pos = k;
        return text.slice(start, k);
      }
      function surfNextNumber(cursor, what, purpose) {
        const token = surfNextToken(cursor);
        if (token === null) throw new Error(`${what} cut short: the file ends while reading ${purpose}`);
        const value = Number(token);
        if (!Number.isFinite(value)) throw new Error(`${what}: "${token.slice(0, 30)}" is not a number (${purpose})`);
        return value;
      }
      function surfNextInteger(cursor, what, purpose) {
        const value = surfNextNumber(cursor, what, purpose);
        if (!Number.isInteger(value)) throw new Error(`${what}: ${value} is not a whole number (${purpose})`);
        return value;
      }
      // Names of the other bicpl object types, for the refusal
      const SURF_MNI_OBJECT_TYPES = { L: "lines", M: "marker", m: "model", Q: "quadmesh", T: "text", V: "pixels", F: "pixels" };

      // Polygons (end indices + corner list) → triangles by fan splitting; checks the corner numbers.
      // Returns a plain array of vertex numbers (3 per triangle), already offset by `vertexOffset`.
      function surfFanTriangles(endIndices, indices, nPoints, vertexOffset, what) {
        const out = [];
        let start = 0;
        for (let item = 0; item < endIndices.length; item++) {
          const end = endIndices[item];
          if (!(end >= start && end <= indices.length)) throw new Error(`${what}: polygon ${item} ends at corner ${end}, outside the corner list`);
          if (end - start >= 3)
            for (let k = start + 1; k < end - 1; k++) out.push(indices[start] + vertexOffset, indices[k] + vertexOffset, indices[k + 1] + vertexOffset);
          start = end;
        }
        for (let k = 0; k < indices.length; k++)
          if (!(indices[k] >= 0 && indices[k] < nPoints)) throw new Error(`${what}: a polygon uses point ${indices[k]}, but the object has ${nPoints} points`);
        return out;
      }
      // Number of colours stored for a colour flag
      function surfMniColourCount(flag, nItems, nPoints, what) {
        if (flag === 0) return 1;
        if (flag === 1) return nItems;
        if (flag === 2) return nPoints;
        throw new Error(`${what}: unknown colour flag ${flag} (0 one colour, 1 per item, 2 per vertex)`);
      }
      // Combines the polygon objects of one file into one result
      function surfMergeMniObjects(objects, format) {
        let nVertices = 0,
          nTriangles = 0,
          nPolygons = 0;
        for (const o of objects) {
          nVertices += o.points.length / 3;
          nTriangles += o.triangles.length / 3;
          nPolygons += o.nItems;
        }
        const vertices = new Float32Array(3 * nVertices),
          normals = new Float32Array(3 * nVertices),
          faces = new Uint32Array(3 * nTriangles);
        let v = 0,
          f = 0;
        for (const o of objects) {
          vertices.set(o.points, v);
          normals.set(o.normals, v);
          v += o.points.length;
          faces.set(o.triangles, f);
          f += o.triangles.length;
        }
        const first = objects[0];
        return {
          format,
          vertices,
          normals,
          faces,
          nVertices,
          nFaces: nTriangles,
          nPolygons,
          nObjects: objects.length,
          surfaceProperties: first.surfaceProperties,
          colourFlag: first.colourFlag,
          colours: first.colours,
          warnings: objects.length > 1 ? [`${objects.length} polygon objects were merged; the colours are those of the first`] : [],
        };
      }
      // Read an ASCII MNI .obj (one or more "P" objects). Returns the fields of surfReadMniObj.
      function surfReadMniObjAscii(text) {
        const what = "MNI .obj (ASCII)";
        const cursor = surfTokenCursor(text);
        const objects = [];
        let vertexOffset = 0;
        for (;;) {
          const type = surfNextToken(cursor);
          if (type === null) break;
          if (type !== "P") {
            const kind = SURF_MNI_OBJECT_TYPES[type];
            throw new Error(kind ? `${what}: this file holds a ${kind} object ("${type}"); only polygon objects ("P") are supported` : `Not an MNI .obj file: it starts with "${type.slice(0, 20)}" instead of "P"`);
          }
          const surfaceProperties = {
            ambient: surfNextNumber(cursor, what, "the surface properties"),
            diffuse: surfNextNumber(cursor, what, "the surface properties"),
            specular: surfNextNumber(cursor, what, "the surface properties"),
            specularExponent: surfNextNumber(cursor, what, "the surface properties"),
            opacity: surfNextNumber(cursor, what, "the surface properties"),
          };
          const nPoints = surfNextInteger(cursor, what, "the number of points");
          surfCheckCount(3 * nPoints, what, "point coordinates");
          const points = new Float32Array(3 * nPoints);
          for (let n = 0; n < 3 * nPoints; n++) points[n] = surfNextNumber(cursor, what, "the point coordinates");
          const normals = new Float32Array(3 * nPoints);
          for (let n = 0; n < 3 * nPoints; n++) normals[n] = surfNextNumber(cursor, what, "the normals");
          const nItems = surfNextInteger(cursor, what, "the number of polygons");
          surfCheckCount(nItems, what, "polygons");
          const colourFlag = surfNextInteger(cursor, what, "the colour flag");
          const nColours = surfMniColourCount(colourFlag, nItems, nPoints, what);
          const colours = new Float32Array(4 * nColours);
          for (let n = 0; n < 4 * nColours; n++) colours[n] = surfNextNumber(cursor, what, "the colours");
          const endIndices = new Array(nItems);
          for (let n = 0; n < nItems; n++) endIndices[n] = surfNextInteger(cursor, what, "the polygon end indices");
          const nCorners = nItems ? endIndices[nItems - 1] : 0;
          surfCheckCount(nCorners, what, "polygon corners");
          const indices = new Array(nCorners);
          for (let n = 0; n < nCorners; n++) indices[n] = surfNextInteger(cursor, what, "the polygon corners");
          const triangles = surfFanTriangles(endIndices, indices, nPoints, vertexOffset, what);
          objects.push({ points, normals, nItems, triangles, surfaceProperties, colourFlag, colours });
          vertexOffset += nPoints;
        }
        if (!objects.length) throw new Error("Not an MNI .obj file: it is empty");
        return surfMergeMniObjects(objects, "mni-obj-ascii");
      }
      // Read a binary MNI .obj with one byte order; throws (with the reason) when the bytes do not fit
      // that byte order, so the caller can try the other one.
      function surfReadMniObjBinaryOrder(u8, littleEndian) {
        const what = `MNI .obj (binary, ${littleEndian ? "little" : "big"}-endian)`;
        const dv = surfDataView(u8);
        const objects = [];
        let pos = 0,
          vertexOffset = 0;
        const need = (bytes, purpose) => {
          if (pos + bytes > u8.length) throw new Error(`${what} cut short: the file ends while reading ${purpose}`);
        };
        while (pos < u8.length) {
          const type = String.fromCharCode(u8[pos]);
          if (type !== "p") {
            const kind = SURF_MNI_OBJECT_TYPES[type.toUpperCase()];
            throw new Error(kind ? `${what}: this file holds a ${kind} object; only polygon objects are supported` : `${what}: unexpected byte ${surfHex(u8, pos, 1)} where an object should start`);
          }
          pos += 1;
          need(24, "the surface properties and the number of points");
          const surfaceProperties = {
            ambient: dv.getFloat32(pos, littleEndian),
            diffuse: dv.getFloat32(pos + 4, littleEndian),
            specular: dv.getFloat32(pos + 8, littleEndian),
            specularExponent: dv.getFloat32(pos + 12, littleEndian),
            opacity: dv.getFloat32(pos + 16, littleEndian),
          };
          const nPoints = dv.getInt32(pos + 20, littleEndian);
          pos += 24;
          if (!(nPoints >= 0)) throw new Error(`${what}: impossible number of points ${nPoints}`);
          need(24 * nPoints, `the coordinates and normals of ${nPoints.toLocaleString("en-US")} points`);
          const points = surfReadArray(u8, pos, 3 * nPoints, "float32", littleEndian);
          pos += 12 * nPoints;
          const normals = surfReadArray(u8, pos, 3 * nPoints, "float32", littleEndian);
          pos += 12 * nPoints;
          need(8, "the number of polygons and the colour flag");
          const nItems = dv.getInt32(pos, littleEndian);
          const colourFlag = dv.getInt32(pos + 4, littleEndian);
          pos += 8;
          if (!(nItems >= 0)) throw new Error(`${what}: impossible number of polygons ${nItems}`);
          // checked before the colours are counted, so an absurd count stops here
          need(4 * nItems, `the end indices of ${nItems.toLocaleString("en-US")} polygons`);
          const nColours = surfMniColourCount(colourFlag, nItems, nPoints, what);
          need(4 * nColours, "the colours");
          // each colour is one uint32 r·2²⁴ + g·2¹⁶ + b·2⁸ + a (bicpl's packed Colour), returned as 0–1 floats
          const colours = new Float32Array(4 * nColours);
          for (let n = 0; n < nColours; n++) {
            const packed = dv.getUint32(pos + 4 * n, littleEndian);
            colours[4 * n] = ((packed >>> 24) & 255) / 255;
            colours[4 * n + 1] = ((packed >>> 16) & 255) / 255;
            colours[4 * n + 2] = ((packed >>> 8) & 255) / 255;
            colours[4 * n + 3] = (packed & 255) / 255;
          }
          pos += 4 * nColours;
          need(4 * nItems, "the polygon end indices");
          const endIndices = Array.from(surfReadArray(u8, pos, nItems, "int32", littleEndian));
          pos += 4 * nItems;
          const nCorners = nItems ? endIndices[nItems - 1] : 0;
          if (!(nCorners >= 0)) throw new Error(`${what}: impossible number of polygon corners ${nCorners}`);
          need(4 * nCorners, "the polygon corners");
          const indices = surfReadArray(u8, pos, nCorners, "int32", littleEndian);
          pos += 4 * nCorners;
          const triangles = surfFanTriangles(endIndices, indices, nPoints, vertexOffset, what);
          objects.push({ points, normals, nItems, triangles, surfaceProperties, colourFlag, colours });
          vertexOffset += nPoints;
        }
        return surfMergeMniObjects(objects, "mni-obj-binary");
      }
      // Read an MNI .obj, ASCII ("P …") or binary ("p" + numbers; the byte order is found by trying
      // little-endian first, then big-endian).
      // Returns { format: "mni-obj-ascii" | "mni-obj-binary", vertices: Float32Array 3n (mm, the world
      //   of the volume the surface was made on, scanner RAS for CIVET / CLASP surfaces),
      //   normals: Float32Array 3n, faces: Uint32Array 3m (triangles; larger polygons fan-split),
      //   nVertices, nFaces, nPolygons (items in the file), nObjects,
      //   surfaceProperties { ambient, diffuse, specular, specularExponent, opacity },
      //   colourFlag (0 one colour, 1 per polygon, 2 per vertex), colours: Float32Array 4 per colour
      //   (r, g, b, a, 0–1), warnings }.
      function surfReadMniObj(input) {
        const u8 = typeof input === "string" ? null : surfBytes(input, "MNI .obj");
        if (u8 && u8.length && u8[0] === 0x70) {
          let firstError;
          try {
            return surfReadMniObjBinaryOrder(u8, true);
          } catch (e) {
            firstError = e;
          }
          try {
            return surfReadMniObjBinaryOrder(u8, false);
          } catch (secondError) {
            // Both byte orders fail: report the problem of the order whose point count (int32 at byte
            // 21) is plausible. A count read in the wrong order is negative or far larger (2562 written
            // big-endian reads as 34 million little-endian), so the smaller non-negative count wins.
            if (u8.length < 25) throw firstError;
            const dv = surfDataView(u8);
            const nLittle = dv.getInt32(21, true);
            const nBig = dv.getInt32(21, false);
            const bigEndianFits = nBig >= 0 && (nLittle < 0 || nBig < nLittle);
            throw bigEndianFits ? secondError : firstError;
          }
        }
        return surfReadMniObjAscii(surfText(input, "MNI .obj"));
      }
      // Read a Wavefront .obj: "v x y z [w]" vertices and "f a b c …" faces (a, a/t, a//n or a/t/n;
      // 1-based, negative numbers count back from the last vertex read). Other lines are ignored.
      // Returns { format: "wavefront-obj", vertices: Float32Array 3n, faces: Uint32Array 3m,
      //   nVertices, nFaces, nPolygons, warnings }.
      function surfReadWavefrontObj(input) {
        const what = "Wavefront .obj";
        const text = surfText(input, what);
        const lines = text.split(/\r\n|\r|\n/);
        const vertexList = [];
        const faceList = [];
        let nPolygons = 0;
        for (let lineNumber = 0; lineNumber < lines.length; lineNumber++) {
          const line = lines[lineNumber].trim();
          if (line.startsWith("v ") || line.startsWith("v\t")) {
            const parts = line.split(/\s+/);
            const x = Number(parts[1]),
              y = Number(parts[2]),
              z = Number(parts[3]);
            if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) throw new Error(`${what} line ${lineNumber + 1}: a vertex needs three numbers`);
            vertexList.push(x, y, z);
          } else if (line.startsWith("f ") || line.startsWith("f\t")) {
            const parts = line.split(/\s+/).slice(1);
            const corners = [];
            for (const part of parts) {
              // "12/5/7" → 12: the vertex number is the text before the first "/"
              const number = parseInt(part.split("/")[0], 10);
              const nSoFar = vertexList.length / 3;
              const vertex = number > 0 ? number - 1 : nSoFar + number;
              if (!Number.isInteger(number) || number === 0 || vertex < 0 || vertex >= nSoFar)
                throw new Error(`${what} line ${lineNumber + 1}: the face corner "${part}" names no vertex read so far`);
              corners.push(vertex);
            }
            if (corners.length < 3) throw new Error(`${what} line ${lineNumber + 1}: a face needs at least 3 corners`);
            for (let k = 1; k < corners.length - 1; k++) faceList.push(corners[0], corners[k], corners[k + 1]);
            nPolygons++;
          }
        }
        if (!vertexList.length) throw new Error(`Not a Wavefront .obj file: it has no "v x y z" vertex lines`);
        const vertices = Float32Array.from(vertexList);
        return { format: "wavefront-obj", vertices, faces: Uint32Array.from(faceList), nVertices: vertices.length / 3, nFaces: faceList.length / 3, nPolygons, warnings: [] };
      }
      // Read any .obj, choosing the format from the content (never from the name):
      //   first byte "p" and the bytes fit a binary MNI object → MNI binary;
      //   first word "P" → MNI ASCII; a line "v x y z" → Wavefront; anything else → Error.
      function surfReadObj(input) {
        const u8 = typeof input === "string" ? null : surfBytes(input, ".obj");
        if (u8 && u8.length && u8[0] === 0x70) {
          try {
            return surfReadMniObj(u8);
          } catch (binaryError) {
            // a Wavefront file may start with a "p x" point statement; otherwise report the binary problem
            const text = surfText(u8, ".obj");
            if (/^[ \t]*v[ \t]/m.test(text)) return surfReadWavefrontObj(text);
            throw binaryError;
          }
        }
        const text = surfText(input, ".obj");
        const first = surfNextToken(surfTokenCursor(text.slice(0, 200)));
        if (first === "P" || (first && SURF_MNI_OBJECT_TYPES[first])) return surfReadMniObjAscii(text);
        if (/^[ \t]*v[ \t]/m.test(text)) return surfReadWavefrontObj(text);
        throw new Error('Not an .obj file MARVIN knows: neither an MNI object (starting with "P" or binary "p") nor a Wavefront file ("v x y z" lines)');
      }
      // Unit normal of each vertex: the sum of the (b − a) × (c − a) vectors of its faces (so larger
      // faces count more), divided by its length; 0 0 0 for a vertex in no face or only flat faces.
      // Returns a Float32Array 3n.
      function surfVertexNormals(vertices, faces) {
        const sums = new Float64Array(vertices.length);
        for (let f = 0; f < faces.length; f += 3) {
          const a = 3 * faces[f],
            b = 3 * faces[f + 1],
            c = 3 * faces[f + 2];
          const ux = vertices[b] - vertices[a],
            uy = vertices[b + 1] - vertices[a + 1],
            uz = vertices[b + 2] - vertices[a + 2];
          const wx = vertices[c] - vertices[a],
            wy = vertices[c + 1] - vertices[a + 1],
            wz = vertices[c + 2] - vertices[a + 2];
          const nx = uy * wz - uz * wy,
            ny = uz * wx - ux * wz,
            nz = ux * wy - uy * wx;
          for (const v of [a, b, c]) {
            sums[v] += nx;
            sums[v + 1] += ny;
            sums[v + 2] += nz;
          }
        }
        const out = new Float32Array(vertices.length);
        for (let v = 0; v < vertices.length; v += 3) {
          const length = Math.hypot(sums[v], sums[v + 1], sums[v + 2]);
          if (length > 0) {
            out[v] = sums[v] / length;
            out[v + 1] = sums[v + 1] / length;
            out[v + 2] = sums[v + 2] / length;
          }
        }
        return out;
      }
      // Write an ASCII MNI .obj (one polygon object of triangles, one colour), laid out as bicpl writes it.
      // vertices: 3n (mm); faces: 3m (0-based). opts: normals (3n; default surfVertexNormals),
      //   colour [r, g, b, a] 0–1 (default white), surfaceProperties { ambient 0.3, diffuse 0.3,
      //   specular 0.4, specularExponent 10, opacity 1 } (the values of minc-toolkit's create_tetra).
      // Numbers are written with the fewest digits that read back as the same float32. Returns text.
      function surfWriteMniObj(vertices, faces, opts = {}) {
        const what = "MNI .obj writer";
        const points = surfCheckedVertices(vertices, what);
        const nPoints = points.length / 3;
        const triangles = surfCheckedFaces(faces, nPoints, what);
        const nItems = triangles.length / 3;
        const normals = opts.normals ? surfCheckedVertices(opts.normals, `${what} (normals)`) : surfVertexNormals(points, triangles);
        if (normals.length !== points.length) throw new Error(`${what}: ${normals.length / 3} normals for ${nPoints} vertices`);
        const colour = opts.colour || [1, 1, 1, 1];
        if (colour.length !== 4 || !colour.every((c) => c >= 0 && c <= 1)) throw new Error(`${what}: the colour must be 4 numbers from 0 to 1 (r, g, b, a)`);
        const sp = Object.assign({ ambient: 0.3, diffuse: 0.3, specular: 0.4, specularExponent: 10, opacity: 1 }, opts.surfaceProperties || {});
        const out = [];
        out.push(`P ${[sp.ambient, sp.diffuse, sp.specular, sp.specularExponent, sp.opacity].map(surfFloat32Text).join(" ")} ${nPoints}\n`);
        for (let v = 0; v < points.length; v += 3) out.push(` ${surfFloat32Text(points[v])} ${surfFloat32Text(points[v + 1])} ${surfFloat32Text(points[v + 2])}\n`);
        out.push("\n");
        for (let v = 0; v < normals.length; v += 3) out.push(` ${surfFloat32Text(normals[v])} ${surfFloat32Text(normals[v + 1])} ${surfFloat32Text(normals[v + 2])}\n`);
        out.push(`\n ${nItems}\n`);
        out.push(` 0 ${colour.map(surfFloat32Text).join(" ")}\n\n`);
        // end index of each triangle (3, 6, 9 …) and the corner list, 8 numbers per line as bicpl writes
        const writeEight = (count, valueAt) => {
          for (let start = 0; start < count; start += 8) {
            let line = "";
            for (let k = start; k < Math.min(start + 8, count); k++) line += ` ${valueAt(k)}`;
            out.push(line + "\n");
          }
        };
        writeEight(nItems, (k) => 3 * (k + 1));
        out.push("\n");
        writeEight(triangles.length, (k) => triangles[k]);
        out.push("\n");
        return out.join("");
      }

      // ============================================================ binary STL
      // Write a binary STL: 80-byte header (opts.header text, never starting with "solid", which would
      // make readers take it for ASCII STL), uint32 LE triangle count, then per triangle the unit normal
      // (b − a) × (c − a) (0 0 0 for a flat triangle), the 3 corners (float32 LE, mm) and uint16 0.
      // Returns a Uint8Array.
      function surfWriteStl(vertices, faces, opts = {}) {
        const what = "STL writer";
        const points = surfCheckedVertices(vertices, what);
        const triangles = surfCheckedFaces(faces, points.length / 3, what);
        const nTriangles = triangles.length / 3;
        const out = new Uint8Array(84 + 50 * nTriangles);
        const dv = surfDataView(out);
        let header = String(opts.header || "binary STL written by MARVIN");
        if (/^solid/i.test(header)) header = "binary " + header;
        for (let k = 0; k < 80; k++) out[k] = k < header.length ? header.charCodeAt(k) & 127 : 32;
        dv.setUint32(80, nTriangles, true);
        for (let t = 0; t < nTriangles; t++) {
          const at = 84 + 50 * t;
          const a = 3 * triangles[3 * t],
            b = 3 * triangles[3 * t + 1],
            c = 3 * triangles[3 * t + 2];
          const ux = points[b] - points[a],
            uy = points[b + 1] - points[a + 1],
            uz = points[b + 2] - points[a + 2];
          const wx = points[c] - points[a],
            wy = points[c + 1] - points[a + 1],
            wz = points[c + 2] - points[a + 2];
          let nx = uy * wz - uz * wy,
            ny = uz * wx - ux * wz,
            nz = ux * wy - uy * wx;
          const length = Math.hypot(nx, ny, nz);
          if (length > 0) {
            nx /= length;
            ny /= length;
            nz /= length;
          }
          dv.setFloat32(at, nx, true);
          dv.setFloat32(at + 4, ny, true);
          dv.setFloat32(at + 8, nz, true);
          for (let corner = 0; corner < 3; corner++) {
            const v = [a, b, c][corner];
            dv.setFloat32(at + 12 + 12 * corner, points[v], true);
            dv.setFloat32(at + 16 + 12 * corner, points[v + 1], true);
            dv.setFloat32(at + 20 + 12 * corner, points[v + 2], true);
          }
          dv.setUint16(at + 48, 0, true);
        }
        return out;
      }

      // ============================================================ FreeSurfer writers
      // The footer text lines (after the int32 codes) for a volumeInfo object; numbers are written as
      // the shortest text that reads back as the same double.
      function surfFooterText(info) {
        const three = (values, name) => {
          if (!Array.isArray(values) || values.length < 3 || !values.slice(0, 3).every(Number.isFinite)) throw new Error(`FreeSurfer surface writer: volumeInfo.${name} must be 3 numbers`);
          return values.slice(0, 3).map((v) => String(v)).join(" ");
        };
        return (
          `valid = ${info.valid === false ? "0  # volume info invalid" : "1  # volume info valid"}\n` +
          `filename = ${String(info.filename || "").replace(/[\r\n]+/g, " ")}\n` +
          `volume = ${three(info.volume, "volume")}\n` +
          `voxelsize = ${three(info.voxelsize, "voxelsize")}\n` +
          `xras   = ${three(info.xras, "xras")}\n` +
          `yras   = ${three(info.yras, "yras")}\n` +
          `zras   = ${three(info.zras, "zras")}\n` +
          `cras   = ${three(info.cras, "cras")}\n`
        );
      }
      // Write a FreeSurfer triangle surface. vertices: 3n (mm, surface RAS unless opts.useRealRAS);
      // faces: 3m (0-based). opts: createdBy (stamp text, default "created by MARVIN"),
      //   volumeInfo (footer, e.g. from surfVolumeInfoFromVolume; without it Freeview cannot place the
      //   surface), useRealRAS (true: the vertices are scanner RAS; written as the footer codes 2 1 20).
      // Returns a Uint8Array. Throws for bad vertices, faces or footer values.
      function surfWriteFreeSurfer(vertices, faces, opts = {}) {
        const what = "FreeSurfer surface writer";
        const points = surfCheckedVertices(vertices, what);
        const nVertices = points.length / 3;
        const triangles = surfCheckedFaces(faces, nVertices, what);
        const nFaces = triangles.length / 3;
        const stamp = String(opts.createdBy == null ? "created by MARVIN" : opts.createdBy).replace(/[\r\n]+/g, " ");
        const stampBytes = new TextEncoder().encode(stamp + "\n\n");
        let footerBytes = new Uint8Array(0);
        if (opts.volumeInfo) {
          const text = new TextEncoder().encode(surfFooterText(opts.volumeInfo));
          footerBytes = new Uint8Array(12 + text.length);
          const fdv = surfDataView(footerBytes);
          fdv.setInt32(0, SURF_FS_TAG_USE_REAL_RAS, false);
          fdv.setInt32(4, opts.useRealRAS ? 1 : 0, false);
          fdv.setInt32(8, SURF_FS_TAG_GEOMETRY, false);
          footerBytes.set(text, 12);
        } else if (opts.useRealRAS) throw new Error(`${what}: useRealRAS needs a volumeInfo footer as well`);
        const headerLength = 3 + stampBytes.length + 8;
        const out = new Uint8Array(headerLength + 12 * nVertices + 12 * nFaces + footerBytes.length);
        const dv = surfDataView(out);
        out[0] = 0xff;
        out[1] = 0xff;
        out[2] = 0xfe;
        out.set(stampBytes, 3);
        dv.setInt32(3 + stampBytes.length, nVertices, false);
        dv.setInt32(7 + stampBytes.length, nFaces, false);
        let pos = headerLength;
        for (let n = 0; n < points.length; n++, pos += 4) dv.setFloat32(pos, points[n], false);
        for (let n = 0; n < triangles.length; n++, pos += 4) dv.setInt32(pos, triangles[n], false);
        out.set(footerBytes, pos);
        return out;
      }
      // Write per-vertex values as a new-format FreeSurfer curv file (FF FF FF, nVertices, nFaces, 1,
      // float32 BE values). opts.nFaces: face count of the surface (default 0, as nibabel writes).
      // Returns a Uint8Array.
      function surfWriteCurv(values, opts = {}) {
        const what = "FreeSurfer curv writer";
        const nVertices = values.length;
        surfCheckCount(nVertices, what, "values");
        const nFaces = opts.nFaces || 0;
        const out = new Uint8Array(15 + 4 * nVertices);
        const dv = surfDataView(out);
        out[0] = 0xff;
        out[1] = 0xff;
        out[2] = 0xff;
        dv.setInt32(3, nVertices, false);
        dv.setInt32(7, nFaces, false);
        dv.setInt32(11, 1, false);
        for (let n = 0; n < nVertices; n++) {
          if (!Number.isFinite(values[n]) && !Number.isNaN(values[n])) throw new Error(`${what}: value ${n} is infinite`);
          dv.setFloat32(15 + 4 * n, values[n], false);
        }
        return out;
      }

      // ============================================================ MGH / MGZ volumes
      // The 284-byte MGH header → geometry and data layout (no voxels read). bytes: at least 284 bytes
      // of the uncompressed file. opts.defaultGeometry: what a header with goodRASflag ≤ 0 means:
      //   "freesurfer" (default) as FreeSurfer reads it (mri_info, FreeSurfer 7.2, tested 2026-11-12):
      //       voxel sizes 1 mm, directions LIA (i → left, j → inferior, k → anterior), c_ras 0;
      //   "nibabel" as nibabel 5.3 reads it: voxel sizes 1 mm, c_ras 0, its default direction block
      //       [[−1, 0, 0], [0, 0, 1], [0, −1, 0]] taken as rows x_ras, y_ras, z_ras, which gives
      //       i → left, j → superior, k → posterior (LSP) — different from FreeSurfer.
      // Returns { version, dims [w, h, d], nframes, typeCode, typeName ("MRI_FLOAT" …), dtype ("float32" …),
      //   bytesPerVoxel, dof, goodRASflag (as stored), geometry ("header" | "freesurfer-default" |
      //   "nibabel-default"), voxelSize [3] (mm, as used), xras, yras, zras [3] (unit direction of axes
      //   i, j, k in scanner RAS, as used), cras [3] (mm, scanner RAS of voxel (w/2, h/2, d/2)),
      //   vox2ras 4×4 (voxel → scanner RAS), tkrVox2ras 4×4 (voxel → surface RAS), dataOffset (284),
      //   dataBytes, frameLength (w·h·d) }.
      // Throws "Not an MGH volume" for a wrong version or impossible sizes, "… is not supported" for an
      // unsupported voxel type, "cut short" for a file shorter than the header.
      function mghParseHeader(bytes, opts = {}) {
        const what = "MGH volume";
        const u8 = surfBytes(bytes, what);
        if (u8.length < MGH_DATA_OFFSET) throw new Error(`MGH volume cut short: the file has ${u8.length} bytes, fewer than the ${MGH_DATA_OFFSET} of the header`);
        const dv = surfDataView(u8);
        const version = dv.getInt32(0, false);
        if (version !== 1) throw new Error(`Not an MGH volume: the version number (first 4 bytes, big-endian) is ${version} instead of 1`);
        const dims = [dv.getInt32(4, false), dv.getInt32(8, false), dv.getInt32(12, false)];
        const nframes = dv.getInt32(16, false);
        if (!dims.every((n) => n >= 1) || !(nframes >= 1)) throw new Error(`Not an MGH volume: impossible size ${dims.join(" × ")} with ${nframes} frames`);
        const typeCode = dv.getInt32(20, false);
        const type = MGH_TYPES[typeCode];
        if (!type)
          throw new Error(`MGH volume: voxel type ${typeCode}${MGH_UNSUPPORTED_TYPES[typeCode] ? ` (${MGH_UNSUPPORTED_TYPES[typeCode]})` : ""} is not supported (MRI_UCHAR, MRI_SHORT, MRI_INT, MRI_FLOAT)`);
        const frameLength = dims[0] * dims[1] * dims[2];
        const count = frameLength * nframes;
        surfCheckCount(count, what, "voxels");
        const dof = dv.getInt32(24, false);
        const goodRASflag = dv.getInt16(28, false);
        let voxelSize, xras, yras, zras, cras, geometry;
        if (goodRASflag > 0) {
          geometry = "header";
          voxelSize = [0, 1, 2].map((k) => dv.getFloat32(30 + 4 * k, false));
          const m = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((k) => dv.getFloat32(42 + 4 * k, false));
          xras = m.slice(0, 3);
          yras = m.slice(3, 6);
          zras = m.slice(6, 9);
          cras = [0, 1, 2].map((k) => dv.getFloat32(78 + 4 * k, false));
        } else if (opts.defaultGeometry === "nibabel") {
          geometry = "nibabel-default";
          voxelSize = [1, 1, 1];
          xras = [-1, 0, 0];
          yras = [0, 0, 1];
          zras = [0, -1, 0];
          cras = [0, 0, 0];
        } else {
          geometry = "freesurfer-default";
          voxelSize = [1, 1, 1];
          xras = [-1, 0, 0];
          yras = [0, 0, -1];
          zras = [0, 1, 0];
          cras = [0, 0, 0];
        }
        if (!voxelSize.every((s) => s > 0 && Number.isFinite(s))) throw new Error(`MGH volume: the voxel sizes ${voxelSize.join(", ")} must be positive`);
        // vox2ras: column a = direction a × voxel size a; translation puts voxel (w/2, h/2, d/2) at cras
        const columns = [xras, yras, zras].map((dir, a) => dir.map((x) => x * voxelSize[a]));
        const vox2ras = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 1]];
        for (let r = 0; r < 3; r++) {
          let centreOffset = 0;
          for (let a = 0; a < 3; a++) {
            vox2ras[r][a] = columns[a][r];
            centreOffset += columns[a][r] * (dims[a] / 2);
          }
          vox2ras[r][3] = cras[r] - centreOffset;
        }
        surfInvertAffine(vox2ras); // throws for directions that squash space flat
        return {
          version,
          dims,
          nframes,
          typeCode,
          typeName: type.name,
          dtype: type.dtype,
          bytesPerVoxel: type.bytes,
          dof,
          goodRASflag,
          geometry,
          voxelSize,
          xras,
          yras,
          zras,
          cras,
          vox2ras,
          tkrVox2ras: surfTkrVox2ras(dims, voxelSize),
          dataOffset: MGH_DATA_OFFSET,
          dataBytes: count * type.bytes,
          frameLength,
        };
      }
      // Read a whole .mgh or .mgz volume (gzip recognised by its first bytes 1F 8B, not by the name).
      // opts: inflate (see the file header), defaultGeometry (see mghParseHeader).
      // Returns the fields of mghParseHeader plus {
      //   format: "mgh" | "mgz", magicHex (first 4 bytes of the file as given),
      //   data: Uint8Array | Int16Array | Int32Array | Float32Array of w·h·d·nframes voxels in this
      //     machine's byte order, voxel (i, j, k) of frame f at ((f·d + k)·h + j)·w + i (frame stride
      //     frameLength = w·h·d); the values as stored (MGH has no scaling),
      //   scanParameters: { tr (ms), flipAngle (radians), te (ms), ti (ms), fov (mm) } for the numbers
      //     present after the voxels (missing ones null), or null when the file ends with the voxels,
      //   warnings }.
      // Throws for a file cut short, damaged compression, or the header problems of mghParseHeader.
      function mghRead(input, opts = {}) {
        let u8 = surfBytes(input, "MGH volume");
        const magicHex = surfHex(u8, 0, 4);
        let format = "mgh";
        if (u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b) {
          u8 = surfInflate(u8, opts, "MGZ volume");
          format = "mgz";
        }
        const header = mghParseHeader(u8, opts);
        const what = format === "mgz" ? "MGZ volume" : "MGH volume";
        surfNeedBytes(u8, MGH_DATA_OFFSET + header.dataBytes, what, `${header.dims.join(" × ")} × ${header.nframes} frames of ${header.typeName}`);
        const count = header.frameLength * header.nframes;
        const data = surfReadArray(u8, MGH_DATA_OFFSET, count, header.dtype, false);
        // optional scan parameters after the voxels: TR, flip angle, TE, TI, FoV (float32 BE each)
        const footerAt = MGH_DATA_OFFSET + header.dataBytes;
        const nPresent = Math.min(5, Math.floor((u8.length - footerAt) / 4));
        let scanParameters = null;
        if (nPresent > 0) {
          const dv = surfDataView(u8);
          const value = (k) => (k < nPresent ? dv.getFloat32(footerAt + 4 * k, false) : null);
          scanParameters = { tr: value(0), flipAngle: value(1), te: value(2), ti: value(3), fov: value(4) };
        }
        const warnings = header.geometry === "header" ? [] : [`goodRASflag is ${header.goodRASflag}: the header has no position, so the ${header.geometry} geometry is used`];
        return Object.assign(header, { format, magicHex, data, scanParameters, warnings });
      }
      // The volume description the app's buildLayout (js/08_io.js) expects, for an MGH read by mghRead
      // (the same fields as parseNiftiHeader's layoutInfo). The app's spatialDims list the file axes
      // slowest first: zspace = depth, yspace = height, xspace = width (MGH width is fastest).
      // affineOverride is the scanner vox2ras; axisMeta repeats it as MINC-style start / step / cosines.
      function mghLayoutInfo(mgh, filename) {
        const axes = [mgh.xras, mgh.yras, mgh.zras];
        const origin = [mgh.vox2ras[0][3], mgh.vox2ras[1][3], mgh.vox2ras[2][3]];
        // MINC start along axis a = origin · cosines a (exact for orthonormal directions)
        const start = (a) => origin[0] * axes[a][0] + origin[1] * axes[a][1] + origin[2] * axes[a][2];
        return {
          filename,
          format: `FreeSurfer ${mgh.format === "mgz" ? "MGZ (BE + GZIP)" : "MGH (BE)"}`,
          magicHex: mgh.magicHex,
          endian: "Big-Endian",
          datatype: mgh.typeName,
          spatialDims: [
            { name: "zspace", length: mgh.dims[2] },
            { name: "yspace", length: mgh.dims[1] },
            { name: "xspace", length: mgh.dims[0] },
          ],
          axisMeta: {
            xspace: { step: mgh.voxelSize[0], start: start(0), cosines: axes[0].slice() },
            yspace: { step: mgh.voxelSize[1], start: start(1), cosines: axes[1].slice() },
            zspace: { step: mgh.voxelSize[2], start: start(2), cosines: axes[2].slice() },
          },
          affineOverride: mgh.vox2ras.map((row) => row.slice()),
          frames: mgh.nframes,
          sformCode: 0,
          niftiGeom: null,
          scalingText: `no scaling (MGH stores the values) | goodRASflag=${mgh.goodRASflag} (${mgh.geometry})`,
          history: `FreeSurfer ${mgh.format.toUpperCase()} volume (${mgh.dims.join("×")}${mgh.nframes > 1 ? `×${mgh.nframes}` : ""}, ${mgh.typeName})`,
        };
      }

      // ============================================================ format detection
      // Which reader fits a file, from its content (the name is used only for .annot and old curv
      // files, which have no magic number). Returns one of "freesurfer-surface", "freesurfer-curv",
      // "freesurfer-annot", "gifti", "mni-obj", "wavefront-obj", "mgh", "mgz", or null.
      function surfDetectFormat(input, filename) {
        const name = String(filename || "").toLowerCase();
        const u8 = typeof input === "string" ? new TextEncoder().encode(input.slice(0, 4096)) : surfBytes(input, "file");
        if (u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b) return "mgz";
        if (u8.length >= 3) {
          const magic = surfRead3(u8, 0);
          if (magic === SURF_FS_TRIANGLE_MAGIC || magic === SURF_FS_NEW_QUAD_MAGIC) return "freesurfer-surface";
          if (magic === SURF_FS_QUAD_MAGIC) {
            // new curv: int32 count, int32 faces, int32 1, then exactly 4 bytes per value
            if (u8.length >= 15) {
              const dv = surfDataView(u8);
              const n = dv.getInt32(3, false);
              if (dv.getInt32(11, false) === 1 && n >= 0 && 15 + 4 * n === u8.length) return "freesurfer-curv";
            }
            return "freesurfer-surface";
          }
        }
        if (u8.length >= MGH_DATA_OFFSET) {
          const dv = surfDataView(u8);
          const dims = [4, 8, 12, 16].map((o) => dv.getInt32(o, false));
          const type = MGH_TYPES[dv.getInt32(20, false)];
          if (dv.getInt32(0, false) === 1 && type && dims.every((d) => d >= 1) && MGH_DATA_OFFSET + dims[0] * dims[1] * dims[2] * dims[3] * type.bytes <= u8.length) return "mgh";
        }
        const head = new TextDecoder("utf-8").decode(u8.subarray(0, Math.min(u8.length, 4096)));
        if (/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<GIFTI[\s>]/.test(head.replace(/^﻿/, ""))) return "gifti";
        if (u8.length && u8[0] === 0x70 && u8.length >= 25) {
          // binary MNI object: a plausible point count in either byte order
          const dv = surfDataView(u8);
          for (const little of [true, false]) {
            const nPoints = dv.getInt32(21, little);
            if (nPoints >= 0 && 25 + 24 * nPoints + 8 <= u8.length) return "mni-obj";
          }
        }
        const firstWord = surfNextToken(surfTokenCursor(head.slice(0, 200)));
        if (firstWord === "P") return "mni-obj";
        if (name.endsWith(".annot") && u8.length >= 4) {
          const n = surfDataView(u8).getInt32(0, false);
          if (n >= 0 && 4 + 8 * n + 4 <= u8.length) return "freesurfer-annot";
        }
        if (/^[ \t]*v[ \t]+[-+0-9.]/m.test(head)) return "wavefront-obj";
        if (u8.length >= 6) {
          // old curv: 3-byte count, 3-byte faces, then exactly 2 bytes per value
          const n = surfRead3(u8, 0);
          if (6 + 2 * n === u8.length) return "freesurfer-curv";
        }
        return null;
      }

      // For node tests only (the app page has no `module`): the public functions
      if (typeof module !== "undefined" && module.exports)
        module.exports = {
          surfReadFreeSurfer,
          surfReadCurv,
          surfReadAnnot,
          surfTkrVox2ras,
          surfVolumeInfoVox2ras,
          surfTkrToScanner,
          surfScannerToTkr,
          surfTkrToScannerForVolume,
          surfVolumeInfoFromVolume,
          surfSurfaceToScanner,
          surfApplyMatrix,
          surfInvertAffine,
          surfWriteFreeSurfer,
          surfWriteCurv,
          giiParseXml,
          giiRead,
          giiSurface,
          giiWriteSurface,
          surfReadObj,
          surfReadMniObj,
          surfReadWavefrontObj,
          surfWriteMniObj,
          surfVertexNormals,
          surfWriteStl,
          mghParseHeader,
          mghRead,
          mghLayoutInfo,
          surfDetectFormat,
          surfFloat32Text,
          surfBase64Decode,
          surfBase64Encode,
        };
