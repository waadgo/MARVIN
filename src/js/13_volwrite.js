      /*************************************************************************
       * 17. WRITING VOLUMES: NIfTI-1 / MINC 1 streamed in slabs (constant memory)
       *************************************************************************/
      // A "volume spec" describes a file without holding it in memory:
      //   { dims, A (voxel → world 4×4), geom (NIfTI geometry copied from a reference file,
      //     or null), type "u8" | "i16" | "i32" | "f32", label (true for label maps),
      //     min, max, fill(start, m, out): writes voxels start … start+m−1 (x fastest) into
      //     the Float64Array `out`, descrip (NIfTI, 80 chars), history (MINC), onProgress(f) }
      // Slabs of 4 Mi voxels go through CompressionStream, so writing a 500³ volume needs a
      // few tens of MB beyond the data that already exist.
      const VW_SLAB = 1 << 22;
      const VW_TYPES = {
        u8: { size: 1, nifti: 2, nc: 1, min: 0, max: 255 },
        i16: { size: 2, nifti: 4, nc: 3, min: -32768, max: 32767 },
        i32: { size: 4, nifti: 8, nc: 4, min: -2147483648, max: 2147483647 },
        f32: { size: 4, nifti: 16, nc: 5, min: -Infinity, max: Infinity },
      };
      function labelTypeFor(max) {
        return max <= 255 ? "u8" : max <= 32767 ? "i16" : "i32";
      }

      // NIfTI quaternion from a 4×4 affine. Ported from nifti_mat44_to_quatern in nifti1_io.c (Robert W Cox,
      // NIH; "This code is released to the public domain", nifti1_io.c line 8; copy read in BIC-MNI/libminc
      // nifti/nifti1_io.c), without its polar-decomposition step. MARVIN 1.0 (LP6): credit only, no licence owed.
      function mat44ToQuatern(A) {
        let r11 = A[0][0], r12 = A[0][1], r13 = A[0][2];
        let r21 = A[1][0], r22 = A[1][1], r23 = A[1][2];
        let r31 = A[2][0], r32 = A[2][1], r33 = A[2][2];
        let dx = Math.hypot(r11, r21, r31),
          dy = Math.hypot(r12, r22, r32),
          dz = Math.hypot(r13, r23, r33);
        if (dx === 0) { r11 = 1; r21 = r31 = 0; dx = 1; }
        if (dy === 0) { r22 = 1; r12 = r32 = 0; dy = 1; }
        if (dz === 0) { r33 = 1; r13 = r23 = 0; dz = 1; }
        r11 /= dx; r21 /= dx; r31 /= dx;
        r12 /= dy; r22 /= dy; r32 /= dy;
        r13 /= dz; r23 /= dz; r33 /= dz;
        let det = r11 * r22 * r33 - r11 * r32 * r23 - r21 * r12 * r33 + r21 * r32 * r13 + r31 * r12 * r23 - r31 * r22 * r13;
        let qfac = 1;
        if (det < 0) {
          qfac = -1;
          r13 = -r13; r23 = -r23; r33 = -r33;
        }
        let a = r11 + r22 + r33 + 1, b, c, d;
        if (a > 0.5) {
          a = 0.5 * Math.sqrt(a);
          b = (0.25 * (r32 - r23)) / a;
          c = (0.25 * (r13 - r31)) / a;
          d = (0.25 * (r21 - r12)) / a;
        } else {
          const xd = 1 + r11 - (r22 + r33), yd = 1 + r22 - (r11 + r33), zd = 1 + r33 - (r11 + r22);
          if (xd > 1) {
            b = 0.5 * Math.sqrt(xd); c = (0.25 * (r12 + r21)) / b; d = (0.25 * (r13 + r31)) / b; a = (0.25 * (r32 - r23)) / b;
          } else if (yd > 1) {
            c = 0.5 * Math.sqrt(yd); b = (0.25 * (r12 + r21)) / c; d = (0.25 * (r23 + r32)) / c; a = (0.25 * (r13 - r31)) / c;
          } else {
            d = 0.5 * Math.sqrt(zd); b = (0.25 * (r13 + r31)) / d; c = (0.25 * (r23 + r32)) / d; a = (0.25 * (r21 - r12)) / d;
          }
          if (a < 0) { b = -b; c = -c; d = -d; }
        }
        return { b, c, d, x: A[0][3], y: A[1][3], z: A[2][3], dx, dy, dz, qfac };
      }

      // 352-byte NIfTI-1 header. With `geom` (from a reference NIfTI on the same grid) the
      // orientation fields are copied byte for byte; otherwise qform and sform both come
      // from A (code 2 = aligned to another file's world, or the reference's code).
      function niftiHeaderFor(spec) {
        const T = VW_TYPES[spec.type];
        const h = new ArrayBuffer(352), dv = new DataView(h), u8 = new Uint8Array(h);
        dv.setInt32(0, 348, true);
        u8[39] = spec.geom ? spec.geom.dimInfo || 0 : 0;
        dv.setInt16(40, 3, true);
        spec.dims.forEach((n, a) => {
          if (n > 32767) throw new Error("A dimension exceeds the NIfTI-1 limit (32767)");
          dv.setInt16(42 + 2 * a, n, true);
        });
        for (let a = 4; a <= 7; a++) dv.setInt16(40 + 2 * a, 1, true);
        if (spec.label) dv.setInt16(68, 1002, true); // NIFTI_INTENT_LABEL
        dv.setInt16(70, T.nifti, true);
        dv.setInt16(72, T.size * 8, true);
        dv.setFloat32(108, 352, true);
        dv.setFloat32(112, 1, true); // scl_slope
        dv.setFloat32(116, 0, true); // scl_inter
        dv.setFloat32(124, Number.isFinite(spec.max) ? spec.max : 0, true);
        dv.setFloat32(128, Number.isFinite(spec.min) ? spec.min : 0, true);
        const g = spec.geom;
        if (g) {
          dv.setFloat32(76, g.qfac < 0 ? -1 : 1, true);
          g.pixdim.forEach((v, a) => dv.setFloat32(80 + 4 * a, v, true));
          u8[123] = g.unitsByte;
          dv.setInt16(252, g.qformCode, true);
          dv.setInt16(254, g.sformCode, true);
          g.quatern.forEach((v, n) => dv.setFloat32(256 + 4 * n, v, true));
          g.srow.forEach((row, r) => row.forEach((v, c) => dv.setFloat32(280 + 16 * r + 4 * c, v, true)));
        } else {
          const q = mat44ToQuatern(spec.A);
          const code = spec.sformCode || 2;
          dv.setFloat32(76, q.qfac, true);
          [q.dx, q.dy, q.dz].forEach((v, a) => dv.setFloat32(80 + 4 * a, v, true));
          u8[123] = 2; // mm
          dv.setInt16(252, code, true);
          dv.setInt16(254, code, true);
          [q.b, q.c, q.d, q.x, q.y, q.z].forEach((v, n) => dv.setFloat32(256 + 4 * n, v, true));
          for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) dv.setFloat32(280 + 16 * r + 4 * c, spec.A[r][c], true);
        }
        u8.set(new TextEncoder().encode(String(spec.descrip || "MARVIN").slice(0, 79)), 148);
        u8.set([110, 43, 49, 0], 344); // "n+1\0"
        return u8;
      }
      // NIfTI geometry worth copying, read from a header (see parseNiftiHeader)
      function niftiGeomFromHeader(dv, le) {
        const f = (o) => dv.getFloat32(o, le);
        return {
          dimInfo: dv.getUint8(39),
          qfac: f(76) < 0 ? -1 : 1,
          pixdim: [f(80), f(84), f(88)],
          unitsByte: dv.getUint8(123),
          qformCode: dv.getInt16(252, le),
          sformCode: dv.getInt16(254, le),
          quatern: [256, 260, 264, 268, 272, 276].map(f),
          srow: [280, 296, 312].map((o) => [0, 1, 2, 3].map((c) => f(o + 4 * c))),
        };
      }

      // MINC 1 (netCDF classic) header + coordinate block for spec
      function mincHeaderFor(spec) {
        const [nx, ny, nz] = spec.dims;
        const head = [];
        let len = 0;
        const push = (u8) => {
          head.push(u8);
          len += u8.byteLength;
        };
        const i32 = (v) => {
          const b = new Uint8Array(4);
          new DataView(b.buffer).setInt32(0, v, false);
          push(b);
        };
        const f64 = (v) => {
          const b = new Uint8Array(8);
          new DataView(b.buffer).setFloat64(0, v, false);
          push(b);
        };
        const str = (s) => {
          const e = new TextEncoder().encode(s);
          i32(e.byteLength);
          const p = new Uint8Array((e.byteLength + 3) & ~3);
          p.set(e);
          push(p);
        };
        const attrChar = (n, s) => {
          str(n);
          i32(2);
          str(s);
        };
        const attrDouble = (n, vals) => {
          str(n);
          i32(6);
          i32(vals.length);
          vals.forEach(f64);
        };
        push(new Uint8Array([0x43, 0x44, 0x46, 0x01]));
        i32(0);
        i32(10);
        i32(3);
        [["zspace", nz], ["yspace", ny], ["xspace", nx]].forEach(([n, l]) => {
          str(n);
          i32(l);
        });
        i32(12);
        i32(2);
        attrChar("ident", "MARVIN");
        attrChar("history", String(spec.history || "") + `\n${new Date().toISOString()} >>> MARVIN ${spec.descrip || "export"}`);
        i32(11);
        i32(6);
        const affine = spec.A,
          steps = axisLengths(affine);
        const cos = [0, 1, 2].map((c) => [0, 1, 2].map((r) => affine[r][c] / steps[c]));
        const directions = [0, 1, 2].map((r) => [cos[0][r], cos[1][r], cos[2][r], 0]).concat([[0, 0, 0, 1]]);
        const starts = transformPoint(inverseAffine(directions), affine.slice(0, 3).map((row) => row[3]));
        const patches = [];
        [["zspace", 2], ["yspace", 1], ["xspace", 0]].forEach(([n, a]) => {
          str(n);
          i32(0);
          i32(12);
          i32(4);
          attrChar("spacing", "regular__");
          attrDouble("step", [steps[a]]);
          attrDouble("start", [starts[a]]);
          attrDouble("direction_cosines", cos[a]);
          i32(6);
          i32(8);
          patches.push({ at: len, size: 8 });
          i32(0);
        });
        ["image-min", "image-max"].forEach((n) => {
          str(n);
          i32(0);
          i32(0);
          i32(0);
          i32(6);
          i32(8);
          patches.push({ at: len, size: 8 });
          i32(0);
        });
        const T = VW_TYPES[spec.type];
        const valid = spec.type === "f32" ? [spec.min, spec.max] : spec.label ? [T.min < 0 ? 0 : 0, T.max] : [spec.min, spec.max];
        str("image");
        i32(3);
        i32(0);
        i32(1);
        i32(2);
        i32(12);
        i32(2);
        attrChar("signtype", spec.type === "u8" ? "unsigned" : "signed__");
        attrDouble("valid_range", valid);
        const imgBytes = nx * ny * nz * T.size;
        i32(T.nc);
        i32(Math.min(imgBytes, 0x7fffffff));
        patches.push({ at: len, size: imgBytes });
        i32(0);
        const header = new Uint8Array(len);
        let o = 0;
        for (const c of head) {
          header.set(c, o);
          o += c.byteLength;
        }
        let run = len;
        const begins = patches.map((p) => {
          const b = run;
          run += (p.size + 3) & ~3;
          return b;
        });
        const hv = new DataView(header.buffer);
        patches.forEach((p, n) => hv.setInt32(p.at, begins[n], false));
        const extra = new Uint8Array(begins[5] - len);
        const ev = new DataView(extra.buffer);
        ev.setFloat64(begins[3] - len, valid[0], false);
        ev.setFloat64(begins[4] - len, valid[1], false);
        return [header, extra];
      }

      // Encoded slab of voxels start … start+m−1 in the file's type and byte order
      const vwScratch = { buf: null };
      function encodeSlab(spec, start, m, littleEndian) {
        const T = VW_TYPES[spec.type];
        if (!vwScratch.buf || vwScratch.buf.length < m) vwScratch.buf = new Float64Array(m);
        const vals = vwScratch.buf;
        spec.fill(start, m, vals);
        const out = new Uint8Array(m * T.size);
        const ctor = { u8: Uint8Array, i16: Int16Array, i32: Int32Array, f32: Float32Array }[spec.type];
        const typed = T.size === 1 || littleEndian === HOST_LE ? new ctor(out.buffer) : null;
        const dv = typed ? null : new DataView(out.buffer);
        const integer = spec.type !== "f32";
        for (let q = 0; q < m; q++) {
          let v = vals[q];
          if (integer) {
            v = Math.round(v);
            if (!(v >= T.min)) v = v > T.max ? T.max : T.min; // NaN → min
            else if (v > T.max) v = T.max;
          }
          if (typed) typed[q] = v;
          else if (spec.type === "i16") dv.setInt16(q * 2, v, littleEndian);
          else if (spec.type === "i32") dv.setInt32(q * 4, v, littleEndian);
          else dv.setFloat32(q * 4, v, littleEndian);
        }
        return out;
      }
      // Pull-based stream of the whole file: the next slab is made only when it is read
      function specStream(spec, format) {
        const nifti = format !== "mnc";
        const N = spec.dims[0] * spec.dims[1] * spec.dims[2];
        const heads = nifti ? [niftiHeaderFor(spec)] : mincHeaderFor(spec);
        let s = 0,
          h = 0;
        return new ReadableStream(
          {
            async pull(ctrl) {
              if (h < heads.length) return ctrl.enqueue(heads[h++]);
              if (s >= N) {
                if (!nifti) {
                  const pad = (4 - ((N * VW_TYPES[spec.type].size) % 4)) % 4;
                  if (pad) ctrl.enqueue(new Uint8Array(pad));
                }
                return ctrl.close();
              }
              const m = Math.min(VW_SLAB, N - s);
              ctrl.enqueue(encodeSlab(spec, s, m, nifti));
              s += m;
              if (spec.onProgress) spec.onProgress(s / N);
              await yieldToUI();
            },
          },
          { highWaterMark: 1 },
        );
      }
      async function specToBlob(spec, format, gzip) {
        const type = gzip ? "application/gzip" : "application/octet-stream";
        if (gzip && typeof CompressionStream === "undefined") {
          if (typeof pako === "undefined") throw new Error("gzip compression is not available in this browser");
          const out = [];
          const d = new pako.Deflate({ gzip: true, level: 6 });
          d.onData = (c) => out.push(c.slice());
          const r = specStream(spec, format).getReader();
          for (;;) {
            const { value, done } = await r.read();
            if (done) break;
            d.push(value, false);
          }
          d.push(new Uint8Array(0), true);
          if (d.err) throw new Error(d.msg);
          return new Blob(out, { type });
        }
        let st = specStream(spec, format);
        if (gzip) st = st.pipeThrough(new CompressionStream("gzip"));
        const blob = await new Response(st).blob();
        return blob.type ? blob : new Blob([blob], { type });
      }
      // Writes straight into a FileSystemWritableFileStream (Chrome / Edge project folder)
      async function specToWritable(spec, format, gzip, writable) {
        let st = specStream(spec, format);
        if (gzip) {
          if (typeof CompressionStream === "undefined") {
            const blob = await specToBlob(spec, format, true);
            await writable.write(blob);
            return writable.close();
          }
          st = st.pipeThrough(new CompressionStream("gzip"));
        }
        await st.pipeTo(writable);
      }
      // ".nii.gz" → { format: "nii", gzip: true }
      function formatOfName(name) {
        const n = String(name).toLowerCase();
        return { format: /\.mnc(\.gz)?$/.test(n) ? "mnc" : "nii", gzip: /\.gz$/.test(n) };
      }

      // ---------- specs used by the app ----------
      // Labels of an integer array on a grid (segmentation, versions, label layers).
      // With `orient` (see orientFor) the array is in memory order and the file is written
      // in the reference file's own voxel order and header.
      function labelSpec(arr, { dims, A, geom = null, max = null, descrip = "MARVIN labels", history = "", orient = null }) {
        let mx = max;
        if (mx === null) {
          mx = 0;
          for (let n = 0; n < arr.length; n++) if (arr[n] > mx) mx = arr[n];
        }
        return specInNativeOrder({
          dims,
          A,
          geom,
          type: labelTypeFor(mx),
          label: true,
          min: 0,
          max: mx,
          descrip,
          history,
          fill(start, m, out) {
            for (let q = 0; q < m; q++) out[q] = arr[start + q];
          },
        }, orient, (ci) => arr[ci]);
      }
      // Real intensities of a volume layer (its own grid, written in its file's voxel order).
      // MARVIN 1.2: preserves NaN voxels (including 8-bit nanMask) by forcing f32 when NaNs exist.
      function volumeLayerSpec(L) {
        const [lo, hi] = L.realRange;
        const k = ((hi - lo) / 1000) * L.scale;
        const D = L.data;
        const nm = L.nanMask;
        let hasNaN = !!nm;
        if (!hasNaN && D instanceof Float32Array) {
          for (let n = 0; n < D.length; n++) {
            if (D[n] !== D[n]) {
              hasNaN = true;
              break;
            }
          }
        }
        let type = "f32";
        if (!hasNaN && L.meta.integerSource && !L.compact) {
          if (lo >= -32768 && hi <= 32767) type = "i16";
          else if (lo >= -2147483648 && hi <= 2147483647) type = "i32";
        } else if (L.compact) type = "f32";
        const readVal = (ci) => {
          if (nm && (nm[ci >> 3] & (1 << (ci & 7)))) return NaN;
          const v = D[ci];
          return v !== v ? NaN : lo + v * k;
        };
        return specInNativeOrder({
          dims: L.dims,
          A: L.A,
          geom: L.meta.niftiGeom || null,
          type,
          label: false,
          min: lo,
          max: hi,
          descrip: `MARVIN ${L.compact ? "8-bit " : ""}volume`,
          history: L.meta.history || "",
          fill(start, m, out) {
            for (let q = 0; q < m; q++) out[q] = readVal(start + q);
          },
        }, orientOf(L), readVal);
      }
      // Layer L resampled onto the grid of layer G: q_L = inv(A_L)·inv(T_L)·T_G·A_G · q_G
      // (q_G in the voxel order of G's file, so the output has G's header byte for byte).
      // With { own: true } the grid is L's own (L's file header), moved by M_own (see 14).
      // With { memory: true } the voxels come in memory (canonical) order, for arrays in the app.
      // v5.0d (stage D, WP5): while L is drawn through a thin-plate spline warp (warpOfPlaced,
      // 23_warp.js) and no matrix opts.M is given, every voxel q_G is sampled through the warp, as
      // Display and Merged draw it and as mincresample -transformation <the saved .xfm> -like G does:
      //   x = inverse(T_target) · T_G · A_G · q_G   (the warp target's file world)
      //   q_L = inverse(A_L) · f(x)                  (warpVoxelOf of the map below)
      // The linear path (no warp) is unchanged.
      function resampleSpec(L, G, interp, opts = {}) {
        const og = opts.memory ? ORIENT_NONE : orientOf(G);
        const gDims = og.identity ? G.dims : og.nativeDims,
          gA = og.identity ? G.A : og.nativeA;
        const toCanon = og.identity ? m4Identity() : m4Inv(og.R);
        const M = opts.M ? m4Mul(opts.M, toCanon) : m4Mul(m4Inv(L.A), m4Inv(L.T), G.T, G.A, toCanon);
        // the warp of L, and its map from a voxel of G's file order to L's voxels (or null)
        const warp = !opts.M && typeof warpOfPlaced === "function" ? warpOfPlaced(L) : null;
        const wmap = warp ? warpMap(warp, m4Mul(m4Inv(warpTarget(warp).T || m4Identity()), G.T, G.A, toCanon), m4Inv(L.A)) : null;
        const [gx, gy] = gDims;
        const [nx, ny, nz] = L.dims,
          nxy = nx * ny;
        const D = L.data;
        const isLabel = L.kind === "labels";
        const [lo, hi] = isLabel ? [0, 0] : L.realRange;
        const k = isLabel ? 1 : ((hi - lo) / 1000) * L.scale;
        const off = isLabel ? 0 : lo;
        const nearest = isLabel || interp === "nearest";
        let max = 0;
        if (isLabel) for (let n = 0; n < D.length; n++) if (D[n] > max) max = D[n];
        return {
          dims: gDims.slice(),
          A: opts.A || gA,
          geom: opts.A ? null : G.meta.niftiGeom || null,
          sformCode: opts.sformCode || G.meta.sformCode || 2,
          type: isLabel ? labelTypeFor(max) : "f32",
          label: isLabel,
          min: isLabel ? 0 : lo,
          max: isLabel ? max : hi,
          descrip: `MARVIN resample (${nearest ? "nearest" : "trilinear"})`.slice(0, 79),
          history: wmap
            ? `${L.meta.history || ""}\nresampled from ${L.fileName} onto the grid of ${G.fileName} (${nearest ? "nearest" : "trilinear"}) through the thin-plate spline ${warp.source} (${warp.tps.n} points, from the world of ${warpTarget(warp).fileName})`
            : `${L.meta.history || ""}\nresampled from ${L.fileName} onto the grid of ${G.fileName} (${nearest ? "nearest" : "trilinear"}); matrix voxel(G)->voxel(L): ${M.slice(0, 3).map((r) => r.map((v) => +v.toFixed(8)).join(" ")).join("; ")}`,
          fill(start, m, out) {
            // v5.0d (WP5): through the warp: one evaluation of f per voxel (warpVoxelOf), the sample by
            // warpSampleAt (the same edges and trilinear arithmetic as below; null outside the file)
            if (wmap) {
              let i = start % gx,
                r = (start - i) / gx,
                j = r % gy,
                kk = (r - j) / gy;
              for (let q = 0; q < m; q++) {
                const [x, y, z] = warpVoxelOf(wmap, [i, j, kk]);
                const raw = warpSampleAt(L, x, y, z, !nearest);
                const v = raw === null ? (isLabel ? 0 : NaN) : raw;
                out[q] = isLabel ? v : v === v ? off + v * k : 0;
                if (++i === gx) {
                  i = 0;
                  if (++j === gy) {
                    j = 0;
                    kk++;
                  }
                }
              }
              return;
            }
            let i = start % gx,
              r = (start - i) / gx,
              j = r % gy,
              kk = (r - j) / gy;
            for (let q = 0; q < m; q++) {
              const x = M[0][0] * i + M[0][1] * j + M[0][2] * kk + M[0][3],
                y = M[1][0] * i + M[1][1] * j + M[1][2] * kk + M[1][3],
                z = M[2][0] * i + M[2][1] * j + M[2][2] * kk + M[2][3];
              let v;
              if (x < -0.5 || y < -0.5 || z < -0.5 || x >= nx - 0.5 || y >= ny - 0.5 || z >= nz - 0.5) v = isLabel ? 0 : NaN;
              else if (nearest) v = D[((x + 0.5) | 0) + ((y + 0.5) | 0) * nx + ((z + 0.5) | 0) * nxy];
              else {
                const xc = x < 0 ? 0 : x > nx - 1 ? nx - 1 : x,
                  yc = y < 0 ? 0 : y > ny - 1 ? ny - 1 : y,
                  zc = z < 0 ? 0 : z > nz - 1 ? nz - 1 : z;
                const x0 = xc | 0,
                  y0 = yc | 0,
                  z0 = zc | 0;
                const fx = xc - x0,
                  fy = yc - y0,
                  fz = zc - z0;
                const dx = x0 < nx - 1 ? 1 : 0,
                  dy = y0 < ny - 1 ? nx : 0,
                  dz = z0 < nz - 1 ? nxy : 0;
                const b = x0 + y0 * nx + z0 * nxy;
                const v00 = D[b] + (D[b + dx] - D[b]) * fx,
                  v10 = D[b + dy] + (D[b + dy + dx] - D[b + dy]) * fx,
                  v01 = D[b + dz] + (D[b + dz + dx] - D[b + dz]) * fx,
                  v11 = D[b + dz + dy] + (D[b + dz + dy + dx] - D[b + dz + dy]) * fx;
                const v0 = v00 + (v10 - v00) * fy,
                  v1 = v01 + (v11 - v01) * fy;
                v = v0 + (v1 - v0) * fz;
              }
              out[q] = isLabel ? v : v === v ? off + v * k : 0;
              if (++i === gx) {
                i = 0;
                if (++j === gy) {
                  j = 0;
                  kk++;
                }
              }
            }
          },
        };
      }

      // ---------- the File-menu export (same names as before) ----------
      function maxLabelValue() {
        let max = 0;
        for (const id of countLabelVoxels().keys()) if (id > max) max = id;
        return max;
      }
      function exportPlan(target) {
        if (target === "labels") {
          const max = maxLabelValue();
          return { target, type: labelTypeFor(max), min: 0, max, real: false };
        }
        const s = volumeLayerSpec(anchorLayer);
        return { target, type: s.type, min: s.min, max: s.max, real: true };
      }
      function segmentationSpec(arr = labelVolume) {
        const L = anchorLayer;
        return labelSpec(arr, {
          dims: [NX, NY, NZ],
          A: L ? L.A : state.volumeMeta.affine4x4,
          geom: L && L.meta.niftiGeom ? L.meta.niftiGeom : null,
          descrip: `MARVIN labels${History.segmentationName() ? `: ${History.segmentationName()}` : ""}`,
          history: (L && L.meta.history) || "",
          orient: orientOf(L),
        });
      }
      async function buildExportBlob(format, gzip, target) {
        if (target === "labels" && !labelVolume) throw new Error("There is no segmentation to export");
        const spec = target === "labels" ? segmentationSpec() : volumeLayerSpec(anchorLayer);
        const blob = await specToBlob(spec, format, gzip);
        return { blob, plan: { target, type: spec.type, min: spec.min, max: spec.max } };
      }
