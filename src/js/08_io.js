      /*************************************************************************
       * 13. STREAMING FILE I/O: .nii, .nii.gz, .mnc (MINC 1 / MINC 2), .mnc.gz, .tag
       *************************************************************************/
      // Files are read as a stream: gzip is inflated on the fly and voxels go straight
      // into the Float32 workspace (display units), so a 300 MB .nii.gz with 90 M voxels
      // needs ~6 bytes per voxel instead of several full-size Float64 copies.
      class LoadCancelled extends Error {}
      class GzipError extends Error {}
      const ioProgress = { active: false, cancel: false, name: "", total: 0, read: 0, phase: "", shownAt: 0 };

      function showLoadProgress(name, total) {
        Object.assign(ioProgress, { active: true, cancel: false, name, total, read: 0, phase: "Opening", shownAt: 0 });
        document.getElementById("loadOverlayName").textContent = name;
        document.getElementById("loadOverlay").classList.remove("hidden");
        renderLoadProgress(true);
      }
      function renderLoadProgress(force = false) {
        const now = performance.now();
        if (!force && now - ioProgress.shownAt < 90) return;
        ioProgress.shownAt = now;
        const pct = ioProgress.total ? Math.min(100, (100 * ioProgress.read) / ioProgress.total) : 0;
        document.getElementById("loadOverlayBar").style.width = `${pct.toFixed(1)}%`;
        document.getElementById("loadOverlayText").textContent =
          `${ioProgress.phase} · ${fmtBytes(ioProgress.read)} of ${fmtBytes(ioProgress.total)} (${pct.toFixed(0)} %)`;
      }
      function setLoadPhase(phase) {
        ioProgress.phase = phase;
        renderLoadProgress(true);
      }
      function hideLoadProgress() {
        ioProgress.active = false;
        document.getElementById("loadOverlay").classList.add("hidden");
      }
      function cancelLoad() {
        if (ioProgress.active) ioProgress.cancel = true;
      }
      function checkCancelled() {
        if (ioProgress.cancel) throw new LoadCancelled("Loading cancelled");
      }
      const yieldToUI = () => new Promise((r) => setTimeout(r, 0));

      // ---------- byte sources: Blob -> (gzip inflate) -> chunks ----------
      function blobChunks(blob) {
        if (blob.stream) {
          const reader = blob.stream().getReader();
          return {
            async next() {
              const r = await reader.read();
              if (!r.done && ioProgress.active) ioProgress.read += r.value.byteLength;
              return r;
            },
            cancel() {
              try {
                reader.cancel();
              } catch (e) {}
            },
          };
        }
        let pos = 0;
        return {
          async next() {
            if (pos >= blob.size) return { done: true };
            const end = Math.min(blob.size, pos + 4194304);
            const value = new Uint8Array(await blob.slice(pos, end).arrayBuffer());
            pos = end;
            if (ioProgress.active) ioProgress.read += value.byteLength;
            return { done: false, value };
          },
          cancel() {},
        };
      }
      // Native DecompressionStream: Chrome/Edge 80+, Safari 16.4+, Firefox 113+
      function gunzipNative(src) {
        const ds = new DecompressionStream("gzip");
        const writer = ds.writable.getWriter(),
          reader = ds.readable.getReader();
        let failed = null;
        (async () => {
          try {
            for (;;) {
              const r = await src.next();
              if (r.done) break;
              await writer.write(r.value);
            }
            await writer.close();
          } catch (err) {
            failed = err;
            try {
              await writer.abort(err);
            } catch (e) {}
          }
        })();
        return {
          async next() {
            try {
              return await reader.read();
            } catch (err) {
              throw new GzipError(`gzip: ${(failed || err).message}`);
            }
          },
          cancel() {
            try {
              reader.cancel().catch(() => {});
            } catch (e) {}
            src.cancel();
          },
        };
      }
      // pako streaming inflate (older Safari; also handles multi-member gzip)
      function gunzipPako(src) {
        if (typeof pako === "undefined") throw new Error("This browser cannot decompress gzip (pako not loaded)");
        const out = [];
        let ended = false;
        const inf = new pako.Inflate({ chunkSize: 1 << 20 });
        inf.onData = (c) => out.push(c.slice());
        return {
          async next() {
            while (!out.length) {
              if (ended) return { done: true };
              const r = await src.next();
              if (r.done) {
                inf.push(new Uint8Array(0), true);
                ended = true;
              } else inf.push(r.value, false);
              if (inf.err) throw new GzipError(`gzip: ${inf.msg || "corrupt data"}`);
            }
            return { done: false, value: out.shift() };
          },
          cancel() {
            src.cancel();
          },
        };
      }

      class ByteReader {
        constructor(src) {
          this.src = src;
          this.q = [];
          this.off = 0;
          this.avail = 0;
          this.pos = 0;
          this.eof = false;
          this.lastYield = performance.now();
        }
        async more() {
          checkCancelled();
          const r = await this.src.next();
          if (r.done) {
            this.eof = true;
            return false;
          }
          if (r.value && r.value.byteLength) {
            this.q.push(r.value);
            this.avail += r.value.byteLength;
          }
          const now = performance.now();
          if (now - this.lastYield > 60) {
            this.lastYield = now;
            renderLoadProgress();
            await yieldToUI();
          }
          return true;
        }
        async ensure(n) {
          while (this.avail < n && !this.eof) await this.more();
          return this.avail >= n;
        }
        peek(n) {
          n = Math.min(n, this.avail);
          const out = new Uint8Array(n);
          let o = 0,
            off = this.off;
          for (const c of this.q) {
            if (o >= n) break;
            const take = Math.min(c.byteLength - off, n - o);
            out.set(c.subarray(off, off + take), o);
            o += take;
            off = 0;
          }
          return out;
        }
        consume(n) {
          this.avail -= n;
          this.pos += n;
          while (n > 0) {
            const left = this.q[0].byteLength - this.off;
            if (n < left) {
              this.off += n;
              n = 0;
            } else {
              n -= left;
              this.q.shift();
              this.off = 0;
            }
          }
        }
        async read(n) {
          if (!(await this.ensure(n))) throw new Error("The file ended early (truncated download?)");
          const out = this.peek(n);
          this.consume(n);
          return out;
        }
        async skipTo(p) {
          if (p < this.pos) throw new Error("Unsupported file layout (data overlaps the header)");
          let n = p - this.pos;
          while (n > 0) {
            if (!this.avail && !(await this.more())) throw new Error("The file ended early (truncated download?)");
            const t = Math.min(n, this.avail);
            this.consume(t);
            n -= t;
          }
        }
        // Pass exactly `bytes` bytes to fn(piece) in pieces that hold whole elements
        async pipe(bytes, elem, fn) {
          let left = bytes;
          const carry = new Uint8Array(elem);
          let carryLen = 0;
          while (left > 0) {
            if (!this.avail && !(await this.more()))
              throw new Error(`The image data is truncated (${fmtBytes(left)} missing)`);
            const c = this.q[0];
            const take = Math.min(c.byteLength - this.off, left);
            let piece = c.subarray(this.off, this.off + take);
            this.consume(take);
            left -= take;
            if (carryLen) {
              const need = elem - carryLen;
              if (piece.byteLength < need) {
                carry.set(piece, carryLen);
                carryLen += piece.byteLength;
                continue;
              }
              carry.set(piece.subarray(0, need), carryLen);
              fn(carry);
              piece = piece.subarray(need);
              carryLen = 0;
            }
            const whole = piece.byteLength - (piece.byteLength % elem);
            if (whole) fn(piece.subarray(0, whole));
            if (whole < piece.byteLength) {
              carry.set(piece.subarray(whole), 0);
              carryLen = piece.byteLength - whole;
            }
          }
        }
        async readAll(sizeHint = 0) {
          let cap = Math.max(1 << 20, sizeHint || 0),
            buf = new Uint8Array(cap),
            n = 0;
          const put = (c) => {
            if (n + c.byteLength > cap) {
              cap = Math.max(cap * 2, n + c.byteLength);
              const g = new Uint8Array(cap);
              g.set(buf.subarray(0, n));
              buf = g;
            }
            buf.set(c, n);
            n += c.byteLength;
          };
          for (;;) {
            while (this.q.length) {
              const c = this.q.shift();
              put(this.off ? c.subarray(this.off) : c);
              this.off = 0;
            }
            this.avail = 0;
            if (this.eof || !(await this.more())) break;
          }
          this.pos += n;
          return n === buf.byteLength ? buf : buf.slice(0, n);
        }
      }

      // ---------- element decoders (file bytes -> Float64 scratch) ----------
      const DECODERS = {
        u8: [1, Uint8Array, "getUint8"],
        i8: [1, Int8Array, "getInt8"],
        i16: [2, Int16Array, "getInt16"],
        u16: [2, Uint16Array, "getUint16"],
        i32: [4, Int32Array, "getInt32"],
        u32: [4, Uint32Array, "getUint32"],
        f32: [4, Float32Array, "getFloat32"],
        f64: [8, Float64Array, "getFloat64"],
      };
      function makeDecoder(type, littleEndian, slope = 1, inter = 0) {
        const [size, Ctor, getter] = DECODERS[type];
        let scratch = new Float64Array(1 << 16);
        const scaled = slope !== 1 || inter !== 0;
        return {
          size,
          type,
          decode(piece) {
            const n = (piece.byteLength / size) | 0;
            if (scratch.length < n) scratch = new Float64Array(n);
            const out = scratch;
            if (size === 1 || (littleEndian === HOST_LE && piece.byteOffset % size === 0)) {
              out.set(new Ctor(piece.buffer, piece.byteOffset, n));
            } else {
              const dv = new DataView(piece.buffer, piece.byteOffset, piece.byteLength);
              for (let q = 0; q < n; q++) out[q] = dv[getter](q * size, littleEndian);
            }
            if (scaled) for (let q = 0; q < n; q++) out[q] = out[q] * slope + inter;
            return n;
          },
          get values() {
            return scratch;
          },
        };
      }

      // ---------- standard orientation: the closest RAS voxel order ----------
      // Every volume is held in memory with its voxel axes in the order closest to
      // R (x), A (y), S (z), each increasing: the stored axes are only swapped and
      // reversed, never resampled, so every voxel keeps its exact value and position.
      // "native" = the voxel order of the file (x = i fastest), "canonical" = in memory.
      //   native voxel n = R · canonical voxel c, canonical affine = A_file · R
      // Files written by the app go back to the native order with the file's own header.
      const orientCache = new Map();
      function orientFor(dims, A) {
        const key = `${dims.join(",")}|${A.slice(0, 3).flat().join(",")}`;
        const hit = orientCache.get(key);
        if (hit) return hit;
        const cos = [0, 1, 2].map((a) => {
          const l = Math.hypot(A[0][a], A[1][a], A[2][a]) || 1;
          return [0, 1, 2].map((r) => A[r][a] / l);
        });
        // greedy: the largest |cosine| first (as nibabel's io_orientation for grids whose axes are near the world axes)
        const perm = [-1, -1, -1],
          used = [false, false, false];
        for (let step = 0; step < 3; step++) {
          let best = -1,
            bw = -1,
            ba = -1;
          for (let w = 0; w < 3; w++)
            if (perm[w] < 0)
              for (let a = 0; a < 3; a++)
                if (!used[a] && Math.abs(cos[a][w]) > best + 1e-9) {
                  best = Math.abs(cos[a][w]);
                  bw = w;
                  ba = a;
                }
          perm[bw] = ba;
          used[ba] = true;
        }
        const flip = perm.map((a, w) => cos[a][w] < 0);
        const inv = [0, 0, 0];
        perm.forEach((a, w) => (inv[a] = w));
        const C = perm.map((a) => dims[a]);
        const R = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 1]];
        perm.forEach((a, w) => {
          R[a][w] = flip[w] ? -1 : 1;
          R[a][3] = flip[w] ? dims[a] - 1 : 0;
        });
        const canonA = [0, 1, 2]
          .map((r) => [0, 1, 2, 3].map((c) => A[r][0] * R[0][c] + A[r][1] * R[1][c] + A[r][2] * R[2][c] + (c === 3 ? A[r][3] : 0)))
          .concat([[0, 0, 0, 1]]);
        const ns = [1, dims[0], dims[0] * dims[1]],
          cs = [1, C[0], C[0] * C[1]];
        // canonical index = baseC + Σ native coordinate · tc ; native index = baseN + Σ canonical coordinate · tn
        const tc = [0, 0, 0],
          tn = [0, 0, 0];
        let baseC = 0,
          baseN = 0;
        for (let a = 0; a < 3; a++) {
          const w = inv[a];
          tc[a] = flip[w] ? -cs[w] : cs[w];
          if (flip[w]) baseC += (dims[a] - 1) * cs[w];
        }
        for (let w = 0; w < 3; w++) {
          const a = perm[w];
          tn[w] = flip[w] ? -ns[a] : ns[a];
          if (flip[w]) baseN += (dims[a] - 1) * ns[a];
        }
        // letters of the file axes, e.g. "LIA" (FreeSurfer conformed) or "RAS"
        const code = [0, 1, 2].map((a) => (flip[inv[a]] ? "LPI" : "RAS")[inv[a]]).join("");
        const o = {
          perm,
          flip,
          inv,
          R,
          code,
          identity: perm[0] === 0 && perm[1] === 1 && perm[2] === 2 && !flip.some(Boolean),
          nativeDims: dims.slice(),
          nativeA: A.map((r) => r.slice()),
          dims: C,
          A: canonA,
          tc,
          tn,
          baseC,
          baseN,
        };
        if (orientCache.size > 64) orientCache.clear();
        orientCache.set(key, o);
        return o;
      }
      const ORIENT_NONE = { identity: true, code: "RAS" };
      // Orientation record of a layer or a meta object (identity when unknown, e.g. the demo)
      function orientOf(x) {
        if (!x) return ORIENT_NONE;
        if (x.meta && x.meta.orient) return x.meta.orient;
        if (x.orient) return x.orient;
        return ORIENT_NONE;
      }
      // Grid of a layer as its file stores it: { dims, A } (transform files, FSL, LTA, records)
      function fileGridOf(L) {
        const o = orientOf(L);
        return o.identity ? { dims: L.dims.slice(), A: L.A } : { dims: o.nativeDims.slice(), A: o.nativeA };
      }
      // native linear index → canonical linear index
      function orientCanonIndex(o, u) {
        if (o.identity) return u;
        const [n0, n1] = o.nativeDims;
        const i = u % n0,
          r = (u - i) / n0,
          j = r % n1,
          k = (r - j) / n1;
        return o.baseC + i * o.tc[0] + j * o.tc[1] + k * o.tc[2];
      }
      // canonical linear index → native linear index
      function orientNativeIndex(o, v) {
        if (o.identity) return v;
        const [c0, c1] = o.dims;
        const i = v % c0,
          r = (v - i) / c0,
          j = r % c1,
          k = (r - j) / c1;
        return o.baseN + i * o.tn[0] + j * o.tn[1] + k * o.tn[2];
      }
      // canonical voxel [i, j, k] → native voxel, and back
      function orientNativeVoxel(o, c) {
        return o.identity ? c.slice() : m4Apply(o.R, c).map((v) => Math.round(v * 1e6) / 1e6);
      }
      function orientCanonVoxel(o, n) {
        return o.identity ? n.slice() : m4Apply(m4Inv(o.R), n).map((v) => Math.round(v * 1e6) / 1e6);
      }
      // fill(start, m, out) in the file's voxel order, reading canonical indices with get(ci)
      function nativeOrderFill(o, get) {
        const [n0, n1] = o.nativeDims;
        const [t0, t1, t2] = o.tc;
        return (start, m, out) => {
          let i = start % n0,
            r = (start - i) / n0,
            j = r % n1,
            k = (r - j) / n1;
          let ci = o.baseC + i * t0 + j * t1 + k * t2;
          for (let q = 0; q < m; q++) {
            out[q] = get(ci);
            ci += t0;
            if (++i === n0) {
              i = 0;
              ci += t1 - n0 * t0;
              if (++j === n1) {
                j = 0;
                ci += t2 - n1 * t1;
                k++;
              }
            }
          }
        };
      }
      // A write spec in the file's own voxel order and header (see 13_volwrite.js)
      function specInNativeOrder(spec, o, get) {
        if (!o || o.identity) return spec;
        return { ...spec, dims: o.nativeDims.slice(), A: o.nativeA, fill: nativeOrderFill(o, get) };
      }

      // ---------- file order -> memory order ----------
      // The file's three axes (slowest first) step through the canonical array with
      // signed strides; a reversed axis starts at its far end.
      function makePlacement(fileDims, dims, orient = null) {
        const o = orient && !orient.identity ? orient : null;
        const native = { xspace: 0, yspace: 1, zspace: 2 };
        let st,
          idx = 0;
        if (!o) {
          const strideOf = { xspace: 1, yspace: dims[0], zspace: dims[0] * dims[1] };
          st = fileDims.map((d) => strideOf[d.name]);
        } else {
          st = fileDims.map((d) => o.tc[native[d.name]]);
          idx = o.baseC;
        }
        return {
          identity: !o && fileDims[2].name === "xspace" && fileDims[1].name === "yspace",
          len: fileDims.map((d) => d.length),
          st,
          c0: 0,
          c1: 0,
          c2: 0,
          idx,
          n: 0,
        };
      }
      // Float sink: writes values into a Float32Array at their native index
      function floatSink(dest, P) {
        return (vals, count) => {
          if (P.identity) {
            dest.set(count === vals.length ? vals : vals.subarray(0, count), P.n);
            P.n += count;
            return;
          }
          let { c0, c1, c2, idx } = P;
          const [, l1, l2] = P.len,
            [s0, s1, s2] = P.st;
          for (let q = 0; q < count; q++) {
            dest[idx] = vals[q];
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
      }
      // Label sink: checks integer IDs and hands (nativeIndex, id) to put()
      function labelSink(P, put) {
        return (vals, count) => {
          let { c0, c1, c2, idx } = P;
          const [, l1, l2] = P.len,
            [s0, s1, s2] = P.st;
          for (let q = 0; q < count; q++) {
            const v = vals[q];
            const r = Math.round(v);
            if (!(r >= 0 && r <= LABEL_ID_MAX && Math.abs(v - r) <= 1e-3))
              throw new Error(`Label files need integer IDs from 0 to ${LABEL_ID_MAX} (found ${v})`);
            put(P.identity ? P.n + q : idx, r);
            if (!P.identity) {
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
          }
          Object.assign(P, { c0, c1, c2, idx });
          P.n += count;
        };
      }

      // ---------- headers ----------
      function parseNiftiHeader(h, filename, gzSuffix, magicHex) {
        const dv = new DataView(h.buffer, h.byteOffset, h.byteLength);
        const hdrLE = dv.getInt32(0, true);
        const isNifti2 = hdrLE === 540 || dv.getInt32(0, false) === 540;
        const le = hdrLE === 348 || hdrLE === 540;
        let nx, ny, nz, nt, datatype, voxOffset, dx, dy, dz, qfac, sclSlope, sclInter;
        let qformCode, sformCode, qb, qc, qd, qx, qy, qz, srowX, srowY, srowZ, descrip, units;
        const text = (o, n) => new TextDecoder().decode(h.subarray(o, o + n)).replace(/\0[\s\S]*$/, "");
        if (!isNifti2) {
          const ndim = dv.getInt16(40, le);
          const dim = (a) => (a <= Math.max(3, ndim) ? Math.max(1, dv.getInt16(40 + 2 * a, le)) : 1);
          [nx, ny, nz, nt] = [dim(1), dim(2), dim(3), dim(4)];
          datatype = dv.getInt16(70, le);
          qfac = dv.getFloat32(76, le) < 0 ? -1 : 1;
          dx = Math.abs(dv.getFloat32(80, le)) || 1;
          dy = Math.abs(dv.getFloat32(84, le)) || 1;
          dz = Math.abs(dv.getFloat32(88, le)) || 1;
          voxOffset = Math.max(352, Math.floor(dv.getFloat32(108, le)));
          sclSlope = dv.getFloat32(112, le);
          sclInter = dv.getFloat32(116, le);
          qformCode = dv.getInt16(252, le);
          sformCode = dv.getInt16(254, le);
          [qb, qc, qd, qx, qy, qz] = [256, 260, 264, 268, 272, 276].map((o) => dv.getFloat32(o, le));
          const row = (o) => [0, 1, 2, 3].map((c) => dv.getFloat32(o + 4 * c, le));
          [srowX, srowY, srowZ] = [row(280), row(296), row(312)];
          descrip = text(148, 80);
          units = dv.getUint8(123) & 7;
          var niftiGeom = niftiGeomFromHeader(dv, le);
        } else {
          const big = (o) => Number(dv.getBigInt64(o, le));
          const ndim = big(16);
          const dim = (a) => (a <= Math.max(3, ndim) ? Math.max(1, big(16 + 8 * a)) : 1);
          [nx, ny, nz, nt] = [dim(1), dim(2), dim(3), dim(4)];
          datatype = dv.getInt16(12, le);
          qfac = dv.getFloat64(104, le) < 0 ? -1 : 1;
          dx = Math.abs(dv.getFloat64(112, le)) || 1;
          dy = Math.abs(dv.getFloat64(120, le)) || 1;
          dz = Math.abs(dv.getFloat64(128, le)) || 1;
          voxOffset = Math.max(544, big(168));
          sclSlope = dv.getFloat64(176, le);
          sclInter = dv.getFloat64(184, le);
          qformCode = dv.getInt32(344, le);
          sformCode = dv.getInt32(348, le);
          [qb, qc, qd, qx, qy, qz] = [352, 360, 368, 376, 384, 392].map((o) => dv.getFloat64(o, le));
          const row = (o) => [0, 1, 2, 3].map((c) => dv.getFloat64(o + 8 * c, le));
          [srowX, srowY, srowZ] = [row(400), row(432), row(464)];
          descrip = text(240, 80);
          units = dv.getInt32(500, le) & 7;
        }
        if (!Number.isFinite(sclSlope) || sclSlope === 0) {
          sclSlope = 1;
          sclInter = 0;
        }
        if (!Number.isFinite(sclInter)) sclInter = 0;
        let affine4x4;
        if (sformCode > 0) affine4x4 = [[...srowX], [...srowY], [...srowZ], [0, 0, 0, 1]];
        else if (qformCode > 0) {
          const qn = Math.hypot(qb, qc, qd);
          if (qn > 1) [qb, qc, qd] = [qb / qn, qc / qn, qd / qn];
          const qa = Math.sqrt(Math.max(0, 1 - (qb * qb + qc * qc + qd * qd)));
          affine4x4 = [
            [(qa * qa + qb * qb - qc * qc - qd * qd) * dx, 2 * (qb * qc - qa * qd) * dy, 2 * (qb * qd + qa * qc) * dz * qfac, qx],
            [2 * (qb * qc + qa * qd) * dx, (qa * qa + qc * qc - qb * qb - qd * qd) * dy, 2 * (qc * qd - qa * qb) * dz * qfac, qy],
            [2 * (qb * qd - qa * qc) * dx, 2 * (qc * qd + qa * qb) * dy, (qa * qa + qd * qd - qc * qc - qb * qb) * dz * qfac, qz],
            [0, 0, 0, 1],
          ];
        } else
          affine4x4 = [
            [dx, 0, 0, 0],
            [0, dy, 0, 0],
            [0, 0, dz, 0],
            [0, 0, 0, 1],
          ];
        const mm = units === 1 ? 1000 : units === 3 ? 0.001 : 1;
        affine4x4 = affine4x4.map((row, r) => (r < 3 ? row.map((v) => v * mm) : row));
        const types = { 2: "u8", 256: "i8", 4: "i16", 512: "u16", 8: "i32", 768: "u32", 16: "f32", 64: "f64" };
        const names = { 2: "DT_UINT8", 4: "DT_INT16", 8: "DT_INT32", 16: "DT_FLOAT32", 64: "DT_FLOAT64", 256: "DT_INT8", 512: "DT_UINT16", 768: "DT_UINT32" };
        if (!types[datatype])
          throw new Error(
            datatype === 128 || datatype === 2304
              ? "RGB colour NIfTI files are not supported"
              : `Unsupported NIfTI datatype ${datatype}`,
          );
        const integer = datatype !== 16 && datatype !== 64;
        return {
          kind: "nifti",
          decoder: makeDecoder(types[datatype], le, sclSlope, sclInter),
          dataOffset: voxOffset,
          integerSource: integer && sclSlope === 1 && sclInter === 0,
          // MARVIN 1.1: the STORED type is an integer type, whatever the scaling (integerSource above is
          // false as soon as a slope is set). The automatic scan-or-labels decision (16_open.js) reads it.
          storedInteger: integer,
          layoutInfo: {
            filename,
            format: `NIfTI-${isNifti2 ? "2" : "1"} (${le ? "LE" : "BE"}${gzSuffix})`,
            magicHex,
            endian: le ? "Little-Endian" : "Big-Endian",
            datatype: names[datatype],
            spatialDims: [
              { name: "zspace", length: nz },
              { name: "yspace", length: ny },
              { name: "xspace", length: nx },
            ],
            axisMeta: {
              xspace: { step: dx, start: affine4x4[0][3], cosines: [1, 0, 0] },
              yspace: { step: dy, start: affine4x4[1][3], cosines: [0, 1, 0] },
              zspace: { step: dz, start: affine4x4[2][3], cosines: [0, 0, 1] },
            },
            affineOverride: affine4x4,
            frames: nt,
            sformCode: sformCode || qformCode,
            niftiGeom: typeof niftiGeom !== "undefined" ? niftiGeom : null,
            scalingText: `scl_slope=${sclSlope.toFixed(4)}, scl_inter=${sclInter.toFixed(4)} | sform=${sformCode}, qform=${qformCode}`,
            history: descrip || `NIfTI-${isNifti2 ? "2" : "1"} file (${nx}×${ny}×${nz}${nt > 1 ? `×${nt}` : ""})`,
          },
        };
      }

      // NetCDF classic / 64-bit offset header (MINC 1). Throws RangeError when `u8` is too short.
      function parseNetcdfHeader(u8) {
        const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
        const version = u8[3];
        let pos = 4;
        const readInt = () => {
          const v = dv.getInt32(pos, false);
          pos += 4;
          return v;
        };
        const readOffset = () => {
          if (version === 1) return readInt() >>> 0;
          const hi = dv.getUint32(pos, false),
            lo = dv.getUint32(pos + 4, false);
          pos += 8;
          return hi * 4294967296 + lo;
        };
        const align4 = (n) => (n + 3) & ~3;
        const bytesAt = (n) => {
          if (pos + n > u8.byteLength) throw new RangeError("header continues");
          return u8.subarray(pos, pos + n);
        };
        const readString = () => {
          const len = readInt();
          const s = new TextDecoder().decode(bytesAt(len));
          pos += align4(len);
          return s;
        };
        const readValues = (ncType, n) => {
          const size = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 4, 6: 8 }[ncType];
          if (!size) throw new Error(`Unknown NetCDF type ${ncType}`);
          bytesAt(n * size);
          let v;
          if (ncType === 2) v = new TextDecoder().decode(u8.subarray(pos, pos + n)).replace(/\0+$/, "");
          else {
            const arr = [];
            for (let k = 0; k < n; k++) {
              const o = pos + k * size;
              arr.push(
                ncType === 1
                  ? dv.getInt8(o)
                  : ncType === 3
                    ? dv.getInt16(o, false)
                    : ncType === 4
                      ? dv.getInt32(o, false)
                      : ncType === 5
                        ? dv.getFloat32(o, false)
                        : dv.getFloat64(o, false),
              );
            }
            v = arr.length === 1 ? arr[0] : arr;
          }
          pos += align4(n * size);
          return v;
        };
        const readAttrList = () => {
          const tag = readInt(),
            count = readInt(),
            attrs = {};
          if (tag !== 12) return attrs;
          for (let a = 0; a < count; a++) {
            const name = readString();
            const ncType = readInt();
            attrs[name] = readValues(ncType, readInt());
          }
          return attrs;
        };
        const numrecs = readInt();
        const dims = [];
        if (readInt() === 10) {
          const n = readInt();
          for (let d = 0; d < n; d++) {
            const name = readString();
            const len = readInt();
            dims.push({ name, length: len === 0 ? Math.max(1, numrecs === -1 ? 1 : numrecs) : len, record: len === 0 });
          }
        } else readInt();
        const globalAttrs = readAttrList();
        const vars = {};
        if (readInt() === 11) {
          const n = readInt();
          for (let v = 0; v < n; v++) {
            const name = readString();
            const nd = readInt();
            const dimIds = [];
            for (let d = 0; d < nd; d++) dimIds.push(readInt());
            const attrs = readAttrList();
            const ncType = readInt();
            const vsize = readInt() >>> 0;
            const begin = readOffset();
            vars[name] = { name, dimIds, attrs, ncType, vsize, begin };
          }
        } else readInt();
        return { version, numrecs, dims, globalAttrs, vars, headerBytes: pos };
      }

      function mincScalingDims(dimNames) {
        return dimNames.filter((n) => n !== "time" && /space$/.test(n));
      }

      async function parseMinc1Header(reader, filename, gzSuffix, magicHex) {
        let want = 1 << 16,
          hdr = null;
        for (;;) {
          await reader.ensure(want);
          try {
            hdr = parseNetcdfHeader(reader.peek(want));
            break;
          } catch (err) {
            if (!(err instanceof RangeError) || reader.eof || want >= 1 << 28) throw err;
            want *= 4;
          }
        }
        const { version, dims, globalAttrs, vars } = hdr;
        const img = vars.image;
        if (!img) throw new Error('MINC file has no "image" variable');
        const imgDims = img.dimIds.map((id) => dims[id]);
        const spatial = imgDims.slice(-3);
        if (imgDims.slice(0, -3).some((d) => /^[xyz]space$/.test(d.name)))
          throw new Error("Spatial dimensions must be the last three MINC dimensions");
        if (spatial.some((d) => !/^[xyz]space$/.test(d.name)))
          throw new Error(`Unsupported MINC dimensions (${imgDims.map((d) => d.name).join(", ")})`);
        const axisMeta = {};
        ["xspace", "yspace", "zspace"].forEach((ax, a) => {
          const attrs = (vars[ax] && vars[ax].attrs) || {};
          if (String(attrs.spacing || "").includes("irregular"))
            throw new Error("Irregularly spaced MINC dimensions are unsupported");
          axisMeta[ax] = {
            step: typeof attrs.step === "number" ? attrs.step : 1,
            start: typeof attrs.start === "number" ? attrs.start : 0,
            cosines:
              Array.isArray(attrs.direction_cosines) && attrs.direction_cosines.length === 3
                ? attrs.direction_cosines
                : [+(a === 0), +(a === 1), +(a === 2)],
          };
        });
        const st = String(img.attrs.signtype || "").trim();
        const unsigned = st ? st.startsWith("unsigned") : img.ncType === 1;
        const type = { 1: unsigned ? "u8" : "i8", 3: unsigned ? "u16" : "i16", 4: unsigned ? "u32" : "i32", 5: "f32", 6: "f64" }[img.ncType];
        if (!type) throw new Error(`Unsupported MINC image type ${img.ncType}`);
        const limits = {
          1: unsigned ? [0, 255] : [-128, 127],
          3: unsigned ? [0, 65535] : [-32768, 32767],
          4: unsigned ? [0, 4294967295] : [-2147483648, 2147483647],
        };
        let valid = img.attrs.valid_range;
        if (!Array.isArray(valid) && typeof img.attrs.valid_max === "number")
          valid = [img.attrs.valid_min ?? 0, img.attrs.valid_max];
        if (!Array.isArray(valid) || valid.length !== 2) valid = limits[img.ncType] || [0, 1];
        valid = [Math.min(valid[0], valid[1]), Math.max(valid[0], valid[1])];
        const scaleVar = (name) => {
          const v = vars[name];
          if (!v) return null;
          const names = v.dimIds.map((id) => dims[id].name);
          const keep = names.map((n) => n !== "time");
          const n = v.dimIds.reduce((p, id, a) => p * (keep[a] ? dims[id].length : 1), 1);
          return { v, names: names.filter((x, a) => keep[a]), count: n };
        };
        const lo = scaleVar("image-min"),
          hi = scaleVar("image-max");
        const integer = [1, 3, 4].includes(img.ncType);
        const count = spatial.reduce((p, d) => p * d.length, 1);
        const ncNames = { 1: "NC_BYTE", 3: "NC_SHORT", 4: "NC_INT", 5: "NC_FLOAT", 6: "NC_DOUBLE" };
        return {
          kind: "minc1",
          decoder: makeDecoder(type, false),
          imageBegin: img.begin,
          imageBytes: count * DECODERS[type][0],
          scaling: integer && lo && hi ? { lo, hi, valid } : null,
          integerSource: integer && !(lo && hi),
          // MARVIN 1.1: stored type is NC_BYTE / NC_SHORT / NC_INT, with or without image-min / image-max
          storedInteger: integer,
          layoutInfo: {
            filename,
            format: `MINC 1.0 (NetCDF v${version}${gzSuffix})`,
            magicHex: `${magicHex} (CDF\\x0${version})`,
            endian: "Big-Endian (XDR)",
            datatype: `${ncNames[img.ncType]} (${type})`,
            spatialDims: spatial,
            axisMeta,
            frames: imgDims.slice(0, -3).reduce((p, d) => p * d.length, 1),
            scalingText: `valid_range=[${valid[0]}, ${valid[1]}]${lo && hi ? " | image-min / image-max scaling" : ""}`,
            history: String(globalAttrs.history || "MINC 1.0 volume"),
          },
        };
      }

      function buildLayout(info) {
        const { spatialDims, axisMeta } = info;
        const names = spatialDims.map((d) => d.name);
        if (names.length !== 3 || !["xspace", "yspace", "zspace"].every((n) => names.includes(n)))
          throw new Error("Expected three spatial dimensions (xspace, yspace, zspace)");
        const dims = ["xspace", "yspace", "zspace"].map((n) => spatialDims[names.indexOf(n)].length);
        const count = dims[0] * dims[1] * dims[2];
        if (!dims.every((n) => Number.isSafeInteger(n) && n > 0) || !Number.isSafeInteger(count) || count > 0x7fffffff)
          throw new Error(`Invalid volume dimensions ${dims.join(" × ")}`);
        const axes = ["xspace", "yspace", "zspace"].map((n) => axisMeta[n]);
        const affine =
          info.affineOverride ||
          [0, 1, 2]
            .map((r) => [...axes.map((a) => a.step * a.cosines[r]), axes.reduce((s, a) => s + a.start * a.cosines[r], 0)])
            .concat([[0, 0, 0, 1]]);
        inverseAffine(affine); // throws for a singular transform
        const orient = orientFor(dims, affine);
        return {
          dims: orient.dims.slice(),
          count,
          fileDims: spatialDims,
          orient,
          nativeDims: dims,
          meta: {
            filename: info.filename,
            format: info.format,
            magicHex: info.magicHex,
            endian: info.endian,
            datatype: info.datatype,
            dims: orient.dims.slice(),
            dimOrder: orient.identity
              ? `x, y, z = file axes (${orient.code}; file order ${names.join(", ")})`
              : `file axes ${orient.code} shown as RAS by swapping / reversing axes (file ${dims.join(" × ")}, order ${names.join(", ")})`,
            step: axisLengths(orient.A),
            start: orient.A.slice(0, 3).map((r) => r[3]),
            dirCosines: axes.map((a) => a.cosines),
            affine4x4: orient.A,
            fileAffine: affine,
            fileDims: dims,
            orient,
            scalingText: info.scalingText,
            history: info.history,
            frames: info.frames || 1,
            sformCode: info.sformCode || 0,
            niftiGeom: info.niftiGeom || null,
            fileSize: info.fileSize || 0,
          },
        };
      }

      // MINC image-min / image-max scaling, applied in native order after the data are read
      // (layout from buildLayout: the data are already in canonical order, see orientFor)
      function makeMincScaler(sc, layout, loVals, hiVals) {
        const nd = layout.nativeDims || layout.dims;
        const o = layout.orient || ORIENT_NONE;
        const lens = { xspace: nd[0], yspace: nd[1], zspace: nd[2] };
        const names = sc.lo.names;
        const strides = names.map((_, a) => names.slice(a + 1).reduce((p, n) => p * lens[n], 1));
        const nativeContrib = ["xspace", "yspace", "zspace"].map((ax) => {
          const a = names.indexOf(ax);
          const arr = new Float64Array(lens[ax]);
          if (a >= 0) for (let c = 0; c < arr.length; c++) arr[c] = c * strides[a];
          return arr;
        });
        // per canonical axis: canonical coordinate → its part of the scale index
        const contrib = o.identity
          ? nativeContrib
          : [0, 1, 2].map((w) => {
              const src = nativeContrib[o.perm[w]],
                n = src.length,
                arr = new Float64Array(n);
              for (let c = 0; c < n; c++) arr[c] = src[o.flip[w] ? n - 1 - c : c];
              return arr;
            });
        const dims = layout.dims;
        const [vmin, vmax] = sc.valid;
        if (!(vmax > vmin)) throw new Error("Invalid MINC valid_range");
        const nS = Math.max(loVals.length, 1);
        const A = new Float64Array(nS),
          B = new Float64Array(nS);
        let identity = true;
        for (let s = 0; s < nS; s++) {
          const lo = loVals[s],
            hi = hiVals[s];
          if (!Number.isFinite(lo) || !Number.isFinite(hi)) throw new Error("Invalid MINC intensity scaling");
          A[s] = (hi - lo) / (vmax - vmin);
          B[s] = lo - vmin * A[s];
          if (Math.abs(A[s] - 1) > 1e-9 || Math.abs(B[s]) > 1e-9) identity = false;
        }
        return {
          identity,
          // fn(nativeIndex, scaleIndexA, scaleIndexB) over every voxel
          apply(arr) {
            const [cx, cy, cz] = contrib;
            let n = 0;
            for (let k = 0; k < dims[2]; k++)
              for (let j = 0; j < dims[1]; j++) {
                const base = cz[k] + cy[j];
                for (let i = 0; i < dims[0]; i++, n++) {
                  const s = base + cx[i];
                  arr[n] = arr[n] * A[s] + B[s];
                }
              }
          },
        };
      }

      // ---------- open a file: detect format, read header, return a streaming reader ----------
      async function openNeuroBlob(blob, name, usePako = false, probe = false) {
        const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
        const gz = head[0] === 0x1f && head[1] === 0x8b;
        let src = blobChunks(blob);
        if (gz) src = !usePako && typeof DecompressionStream !== "undefined" ? gunzipNative(src) : gunzipPako(src);
        const reader = new ByteReader(src);
        const close = () => {
          try {
            src.cancel();
          } catch (e) {}
        };
        try {
          await reader.ensure(552);
          const u8 = reader.peek(552);
          if (u8.byteLength < 4) throw new Error("File too small");
          const magicHex = Array.from(u8.slice(0, 4))
            .map((b) => b.toString(16).padStart(2, "0").toUpperCase())
            .join(" ");
          const gzSuffix = gz ? " + GZIP" : "";
          const isCDF = u8[0] === 0x43 && u8[1] === 0x44 && u8[2] === 0x46 && (u8[3] === 1 || u8[3] === 2);
          const isHDF = u8[0] === 0x89 && u8[1] === 0x48 && u8[2] === 0x44 && u8[3] === 0x46;
          const dv = new DataView(u8.buffer);
          const sz = u8.byteLength >= 4 ? [dv.getInt32(0, true), dv.getInt32(0, false)] : [0, 0];
          const isNii = u8.byteLength >= 348 && (sz.includes(348) || sz.includes(540));
          let hdr;
          if (isCDF) hdr = await parseMinc1Header(reader, name, gzSuffix, magicHex);
          else if (isNii) {
            const n = sz.includes(540) ? 540 : 348;
            hdr = parseNiftiHeader(reader.peek(n), name, gzSuffix, magicHex);
          } else if (isHDF) {
            if (probe) {
              close();
              return { kind: "minc2-probe", close, gz };
            }
            setLoadPhase("Reading MINC 2 (HDF5)");
            let hint = 0;
            if (gz && blob.size >= 18) {
              const t = new DataView(await blob.slice(blob.size - 4).arrayBuffer());
              hint = t.getUint32(0, true);
            } else if (!gz) hint = blob.size;
            const all = await reader.readAll(hint);
            close();
            return { kind: "minc2", ...openMinc2(all, name, gzSuffix, magicHex), close };
          } else if (isMghHeader(dv, u8.byteLength)) {
            // v5.0c: FreeSurfer MGH / MGZ (big-endian header of 284 bytes, then the voxels; .mgz is the
            // gzip of it, already unpacked by the stream above). The reader is mghRead (js/31_surf_io.js),
            // checked against nibabel and FreeSurfer's mri_info by check_surf_io.py.
            const mghName = gz ? "MGZ" : "MGH";
            if (probe) {
              await reader.ensure(MGH_DATA_OFFSET);
              const header = mghParseHeader(reader.peek(MGH_DATA_OFFSET));
              close();
              const probeLayout = buildLayout({ ...mghLayoutInfo({ ...header, format: gz ? "mgz" : "mgh", magicHex }, name), fileSize: blob.size });
              return { kind: "mgh", layout: probeLayout, close };
            }
            setLoadPhase(`Reading ${mghName}`);
            let hint = 0;
            if (gz && blob.size >= 18) hint = new DataView(await blob.slice(blob.size - 4).arrayBuffer()).getUint32(0, true);
            else if (!gz) hint = blob.size;
            const all = await reader.readAll(hint);
            close();
            const mgh = mghRead(all);
            mgh.format = gz ? "mgz" : "mgh";
            mgh.magicHex = magicHex;
            for (const w of mgh.warnings) showToast(`${name}: ${w}`);
            const layout = buildLayout({ ...mghLayoutInfo(mgh, name), fileSize: blob.size });
            return {
              kind: "mgh",
              layout,
              // MARVIN 1.1: storedInteger = the stored type is not MRI_FLOAT (MGH has no scaling)
              hdr: { integerSource: mgh.typeName !== "MRI_FLOAT", storedInteger: mgh.typeName !== "MRI_FLOAT" },
              close,
              // the first 3D frame, in file order (i fastest, as NIfTI); no scaling (MGH stores the values)
              readInto: async (sink) => {
                setLoadPhase("Copying voxels");
                const first = mgh.data.subarray(0, mgh.frameLength);
                const block = 1 << 20;
                for (let n = 0; n < first.length; n += block) {
                  const piece = first.subarray(n, Math.min(first.length, n + block));
                  sink(piece, piece.length);
                  if ((n / block) % 8 === 7) {
                    checkCancelled();
                    await yieldToUI();
                  }
                }
                return null;
              },
            };
          } else {
            const text = new TextDecoder().decode(u8.slice(0, 64));
            if (text.includes("MNI Tag Point File")) {
              if (probe) {
                close();
                return { kind: "tag", close };
              }
              const all = await reader.readAll(blob.size);
              close();
              return { kind: "tag", text: new TextDecoder().decode(all), close };
            }
            throw new Error(`Unrecognised file (first bytes ${magicHex}). Expected .nii, .nii.gz, .mnc, .mnc.gz, .mgh, .mgz or .tag`);
          }
          const layout = buildLayout({ ...hdr.layoutInfo, fileSize: blob.size });
          return { kind: hdr.kind, hdr, layout, reader, close, readInto: (sink) => streamVolumeData(reader, hdr, layout, sink) };
        } catch (err) {
          close();
          throw err;
        }
      }

      // An MGH header (FreeSurfer): version 1 (int32 big-endian), then width, height, depth, frames ≥ 1
      // and a known voxel type. NIfTI (348 / 540) and MINC (CDF / HDF5) are tested before this.
      function isMghHeader(dv, n) {
        if (n < 24 || dv.getInt32(0, false) !== 1) return false;
        for (let o = 4; o <= 16; o += 4) if (!(dv.getInt32(o, false) >= 1)) return false;
        return typeof MGH_TYPES !== "undefined" && !!MGH_TYPES[dv.getInt32(20, false)];
      }

      // Streams the first 3D frame into sink(vals, count); returns a MINC scaler or null
      async function streamVolumeData(reader, hdr, layout, sink) {
        const dec = hdr.decoder;
        // decode first: decode() may replace its scratch buffer with a larger one
        const piece = (p) => {
          const n = dec.decode(p);
          return sink(dec.values, n);
        };
        setLoadPhase("Reading voxels");
        if (hdr.kind === "nifti") {
          await reader.skipTo(hdr.dataOffset);
          await reader.pipe(layout.count * dec.size, dec.size, piece);
          return null;
        }
        // MINC 1: image and image-min / image-max are read in file order
        const regions = [{ what: "image", begin: hdr.imageBegin, bytes: hdr.imageBytes }];
        const sc = hdr.scaling;
        const scaleVals = {};
        if (sc)
          for (const [what, s] of [
            ["lo", sc.lo],
            ["hi", sc.hi],
          ]) {
            const size = s.v.ncType === 6 ? 8 : s.v.ncType === 5 ? 4 : 0;
            if (!size) throw new Error("Unsupported MINC scaling datatype");
            regions.push({ what, begin: s.v.begin, bytes: s.count * size, size, ncType: s.v.ncType });
          }
        regions.sort((a, b) => a.begin - b.begin);
        for (const r of regions) {
          await reader.skipTo(r.begin);
          if (r.what === "image") await reader.pipe(r.bytes, dec.size, piece);
          else {
            const b = await reader.read(r.bytes);
            const dvs = new DataView(b.buffer, b.byteOffset, b.byteLength);
            const vals = new Float64Array(r.bytes / r.size);
            for (let q = 0; q < vals.length; q++)
              vals[q] = r.ncType === 6 ? dvs.getFloat64(q * 8, false) : dvs.getFloat32(q * 4, false);
            scaleVals[r.what] = vals;
          }
        }
        return sc ? makeMincScaler(sc, layout, scaleVals.lo, scaleVals.hi) : null;
      }

      // MINC 2 (HDF5) needs the whole file in memory: jsfive reads it, then voxels are copied
      function openMinc2(u8, filename, gzSuffix, magicHex) {
        if (typeof hdf5 === "undefined" || !hdf5.File)
          throw new Error("The HDF5 reader (jsfive) did not start in this browser. Reload the page.");
        const buffer = u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength ? u8.buffer : u8.slice().buffer;
        const file = new hdf5.File(buffer, filename);
        const image = file.get("minc-2.0/image/0/image");
        if (!image) throw new Error("MINC 2 image dataset is missing");
        const str = (v) => (Array.isArray(v) ? String(v[0]) : String(v)).replace(/\0/g, "");
        const num = (v) => Number(Array.isArray(v) || ArrayBuffer.isView(v) ? v[0] : v);
        const order = str(image.attrs.dimorder || "zspace,yspace,xspace")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        const shape = image.shape;
        const allDims = order.map((name, a) => ({ name, length: shape[a] }));
        const spatial = allDims.slice(-3);
        if (allDims.slice(0, -3).some((d) => /^[xyz]space$/.test(d.name)))
          throw new Error("Spatial dimensions must be the last three MINC dimensions");
        const axisMeta = {};
        ["xspace", "yspace", "zspace"].forEach((name, a) => {
          let attrs = {};
          try {
            attrs = file.get("minc-2.0/dimensions/" + name).attrs || {};
          } catch (e) {}
          if (attrs.spacing && str(attrs.spacing).includes("irregular"))
            throw new Error("Irregularly spaced MINC dimensions are unsupported");
          axisMeta[name] = {
            step: num(attrs.step ?? 1),
            start: num(attrs.start ?? 0),
            cosines: Array.from(attrs.direction_cosines || [+(a === 0), +(a === 1), +(a === 2)]),
          };
        });
        const dtype = String(image.dtype);
        const integer = /[iu]/.test(dtype);
        let scaling = null;
        if (integer) {
          let low = null,
            high = null;
          try {
            low = file.get("minc-2.0/image/0/image-min");
            high = file.get("minc-2.0/image/0/image-max");
          } catch (e) {}
          if (low && high) {
            const bits = Number((dtype.match(/(\d+)$/) || [])[1] || 2) * 8,
              uns = dtype.includes("u");
            const vr = image.attrs.valid_range;
            const valid = vr
              ? Array.from(vr).sort((a, b) => a - b)
              : [uns ? 0 : -(2 ** (bits - 1)), uns ? 2 ** bits - 1 : 2 ** (bits - 1) - 1];
            const names = str(low.attrs.dimorder || order.slice(0, (low.shape || []).length).join(","))
              .split(",")
              .map((s) => s.trim())
              .filter((n) => n && n !== "time");
            scaling = { lo: { names }, hi: { names }, valid, loVals: Array.from(low.value), hiVals: Array.from(high.value) };
          }
        }
        const root = file.get("minc-2.0");
        const layoutInfo = {
          filename,
          format: `MINC 2.0 (HDF5${gzSuffix})`,
          magicHex,
          endian: "HDF5",
          datatype: dtype,
          spatialDims: spatial,
          axisMeta,
          frames: allDims.slice(0, -3).reduce((v, d) => v * d.length, 1),
          scalingText: scaling ? "image-min / image-max scaling" : "no scaling",
          history: str((root && root.attrs.history) || "MINC 2 volume"),
        };
        const layout = buildLayout(layoutInfo);
        return {
          layout,
          // MARVIN 1.1: storedInteger = the HDF5 dtype is an (un)signed integer type, scaled or not
          hdr: { integerSource: integer && !scaling, storedInteger: integer },
          readInto: async (sink) => {
            setLoadPhase("Copying voxels");
            const values = image.value;
            const block = new Float64Array(1 << 20);
            for (let n = 0; n < layout.count; n += block.length) {
              const m = Math.min(block.length, layout.count - n);
              for (let q = 0; q < m; q++) block[q] = values[n + q];
              sink(block, m);
              if ((n / block.length) % 8 === 7) {
                checkCancelled();
                await yieldToUI();
              }
            }
            return scaling ? makeMincScaler(scaling, layout, scaling.loVals, scaling.hiVals) : null;
          },
        };
      }

      // Display units 0..1000 from real values held in a Float32Array; returns [min, max].
      // MARVIN 1.2: NaN / non-finite voxels are preserved as NaN (not overwritten with lo) so the
      // renderer can draw them transparent by default or with a chosen NaN colour, and readouts show "NaN".
      function normalizeToDisplay(arr) {
        let lo = Infinity,
          hi = -Infinity;
        let hasNonFinite = false;
        for (let n = 0; n < arr.length; n++) {
          const v = arr[n];
          if (!Number.isFinite(v)) {
            hasNonFinite = true;
            continue;
          }
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
        if (!Number.isFinite(lo) || !Number.isFinite(hi)) lo = hi = 0;
        const k = hi > lo ? 1000 / (hi - lo) : 0;
        if (hasNonFinite) {
          for (let n = 0; n < arr.length; n++) {
            const v = arr[n];
            arr[n] = Number.isFinite(v) ? (v - lo) * k : NaN;
          }
        } else {
          for (let n = 0; n < arr.length; n++) arr[n] = (arr[n] - lo) * k;
        }
        return [lo, hi > lo ? hi : lo + 1];
      }

      // Memory for a new workspace; frees the current scan first when both would not fit

      function importTagText(text, opts = {}) {
        let count = 0;
        const step = opts.skipUndo ? null : recPush("tags", "imported Display tag points");
        if (opts.replace) {
          state.tagMarkers = [];
          state.activeMarkerIdx = -1;
        }
        let usedParser = false;
        if (typeof lmParseTag === "function") {
          try {
            const parsed = lmParseTag(text);
            if (parsed && Array.isArray(parsed.points) && parsed.points.length) {
              usedParser = true;
              for (let idx = 0; idx < parsed.points.length; idx++) {
                const p = parsed.points[idx];
                const xyz = p && Array.isArray(p.a) ? p.a : null;
                if (!xyz || !xyz.every(Number.isFinite)) continue;
                const ijk = worldMMToVoxel(xyz[0], xyz[1], xyz[2]);
                if (!inBounds(...ijk)) continue;
                state.tagMarkers.push({
                  id: state.tagMarkers.length + 1,
                  name: String(p.label || `Tag_${state.tagMarkers.length + 1}`).trim() || `Tag_${state.tagMarkers.length + 1}`,
                  ijk,
                  color: "#e879f9",
                });
                count++;
              }
            }
          } catch (err) {
            usedParser = false;
          }
        }
        if (!usedParser) {
          for (const line of String(text || "").split(/\r?\n/)) {
            const m = line.trim().match(/^([+-]?[\d.eE+-]+)\s+([+-]?[\d.eE+-]+)\s+([+-]?[\d.eE+-]+)(.*)$/);
            if (!m) continue;
            const xyz = m.slice(1, 4).map(Number);
            if (!xyz.every(Number.isFinite)) continue;
            const ijk = worldMMToVoxel(...xyz);
            if (!inBounds(...ijk)) continue;
            state.tagMarkers.push({
              id: state.tagMarkers.length + 1,
              name: ((m[4].match(/"((?:[^"\\]|\\.)*)"/) || [])[1] || `Tag_${count + 1}`).replace(/\\"/g, '"'),
              ijk,
              color: "#e879f9",
            });
            count++;
          }
        }
        if (state.tagMarkers.length && state.activeMarkerIdx < 0) state.activeMarkerIdx = state.tagMarkers.length - 1;
        if (step) {
          if (!count) recCancel(step);
          else recDescribe(step, `imported ${count} Display tag point${count === 1 ? "" : "s"}`);
        }
        tagsChanged();
        if (!opts.silent) showToast(`Imported ${count} Display tag point${count === 1 ? "" : "s"}`);
        return count;
      }

      function restoreDemoAfterFailedLoad() {
        isDemo = true;
        setWorkspace(JSON.parse(JSON.stringify(demoMeta)));
        generateMniBrainPhantom(true);
        installDemoLayer();
        renderHeaderInspectorModal();
        History.openProjectForWorkspace();
        markViewsDirty();
      }

      // ---------- the loader used by the file inputs and drag & drop ----------


      async function handleUniversalFileUpload(event, role = "volume") {
        const input = event && event.target;
        const file = input && input.files ? input.files[0] : event;
        if (input && input.files) input.value = "";
        if (!file) return;
        // "volume-add" (File I/O dialog): the file gets the next slot, like Open files
        if (role === "volume-add") {
          const g = guessRole(file.name);
          return openFiles([{ file, role: /^tag/.test(g) ? g : "volume", mode: openUI.defaultMode }], { replace: !anchorLayer || isDemo });
        }
        await loadNeuroFile(file, role);
      }

      // Read a label file into a new array (used by the round-trip self-test)
      // Read a label file into a new array of the smallest type that holds its IDs
      async function readLabelsFromBlob(blob, name) {
        const opened = await openNeuroBlob(blob, name);
        try {
          const { layout } = opened;
          const n = layout.count;
          let out = new Uint8Array(n);
          const put = (q, r) => {
            if (r > 255 && (out.BYTES_PER_ELEMENT === 1 || (r > 65535 && out.BYTES_PER_ELEMENT === 2)))
              out = r > 65535 ? new Uint32Array(out) : new Uint16Array(out);
            out[q] = r;
          };
          const P = makePlacement(layout.fileDims, layout.dims, layout.orient);
          const needsTemp = opened.kind === "minc1" ? !!opened.hdr.scaling : opened.kind === "minc2";
          if (!needsTemp) {
            await opened.readInto(labelSink(P, put));
            return { meta: layout.meta, labels: out };
          }
          const raw = new Float32Array(n);
          const scaler = await opened.readInto(floatSink(raw, P));
          if (scaler && !scaler.identity) scaler.apply(raw);
          const flat = makePlacement([{ name: "zspace", length: 1 }, { name: "yspace", length: 1 }, { name: "xspace", length: n }], [n, 1, 1]);
          labelSink(flat, put)(raw, n);
          return { meta: layout.meta, labels: out };
        } finally {
          opened.close();
        }
      }

      /*************************************************************************
       * 13B. EXPORT: NIfTI-1 and MINC 1 written in slabs, gzip as a stream
       *************************************************************************/
      function downloadBlob(blob, filename) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
      function exportBaseName(target) {
        const base = String(state.volumeMeta.filename || "volume")
          .replace(/\.(nii|mnc|img|hdr)(\.gz)?$/i, "")
          .replace(/[^\w.-]+/g, "_");
        return `${base}_${target === "labels" ? "labels" : "mri"}`;
      }
      async function exportNeuroBinary(format = "mnc", gzip = false) {
        try {
          const sel = document.getElementById("selectExportTarget");
          const target = sel ? sel.value : "labels";
          if (edit.active) commitEdit();
          if (target === "labels" && !labelVolume) return requireSegmentation();
          showToast("Preparing export…");
          await yieldToUI();
          const { blob, plan } = await buildExportBlob(format, gzip, target);
          const filename = `${exportBaseName(target)}.${format}${gzip ? ".gz" : ""}`;
          const res = await safeSaveFile(blob, filename, {
            title: `Export ${target === "labels" ? "segmentation labels" : "volume"} (${format}${gzip ? ".gz" : ""})`,
          });
          if (!res || res.cancelled) return;
          if (res.method === "test-stub") {
            showToast(`Exported ${filename} (${fmtBytes(blob.size)}, ${plan.type}) to ${History.DOWNLOADS_PLACE}`);
          }
          if (target === "labels") History.noteExport(res.name || filename);
        } catch (err) {
          console.error(err);
          showToast(`Export failed: ${err.message}`);
        }
      }

      async function runFormatRoundTripTest(format = "mnc", gzip = false) {
        const statusEl = document.getElementById("lblSelfTestStatus");
        const ext = `.${format}${gzip ? ".gz" : ""}`;
        try {
          if (statusEl) statusEl.textContent = `Testing ${ext}...`;
          if (!labelVolume) throw new Error("No segmentation open");
          const { blob } = await buildExportBlob(format, gzip, "labels");
          const parsed = await readLabelsFromBlob(blob, `roundtrip_test${ext}`);
          if (!sameGrid(parsed.meta)) throw new Error("Geometry mismatch");
          const L = labelVolume,
            R = parsed.labels;
          for (let n = 0; n < TOTAL_VOXELS; n++)
            if (R[n] !== L[n]) throw new Error(`Label mismatch at voxel ${n} (${R[n]} vs ${L[n]})`);
          if (statusEl) statusEl.textContent = `PASS: ${ext} (${fmtBytes(blob.size)})`;
          showToast(`Round trip verified: wrote, ${gzip ? "compressed, decompressed and " : ""}read back ${ext}`);
          return true;
        } catch (err) {
          if (statusEl) statusEl.textContent = `FAIL: ${err.message}`;
          showToast(`Self-test error: ${err.message}`);
          return false;
        }
      }

      // The Display tag points as an MNI Tag Point File (Volumes = 1): " x y z "name"" per point, in
      // world mm. v5.0c: written by the same writer as the landmark .tag (lmWriteTag, 22_lm_math.js).
      // Before, each line had 2 of the 3 optional numbers (weight, structure id, patient id), and
      // MINC tools stop on such a line ("input_tag_points(): error reading tag point"); MINC needs
      // all three or none, so none are written (MINC reads them as 0, -1, -1).
      async function exportMniTagFile() {
        if (!state.tagMarkers.length) return showToast("No Display tag points to export");
        const points = state.tagMarkers.map((m) => ({ a: voxelToWorldMM(m.ijk[0], m.ijk[1], m.ijk[2]), label: m.name }));
        const scanRaw = (anchorLayer && (anchorLayer.fileName || anchorLayer.name)) || (state.volumeMeta && state.volumeMeta.filename) || "scan";
        const scanStem = typeof regSanitizeFilePart === "function" ? regSanitizeFilePart(scanRaw) : exportBaseName("labels");
        const text = lmWriteTag({ volumes: 1, comment: `Exported from MARVIN ${APP_VERSION} (Display tag points for ${scanRaw})`, points });
        const filename = `${scanStem}_Tags_for_MarvinDisplay.tag`;
        const defaultDir = typeof safeSaveParentDir === "function" && anchorLayer ? safeSaveParentDir(anchorLayer.givenPath || "") : "";
        const res = await safeSaveFile(new Blob([text], { type: "text/plain" }), filename, {
          title: "Export Display tag points (Tags_for_MarvinDisplay.tag)",
          defaultDir,
        });
        if (res && res.method === "test-stub") {
          showToast(`Exported ${state.tagMarkers.length} Display tag points as ${filename} to ${History.DOWNLOADS_PLACE}`);
        }
      }
