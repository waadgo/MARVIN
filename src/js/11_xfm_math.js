      /*************************************************************************
       * 15. AFFINE TRANSFORMS: 4×4 maths and the MINC / FreeSurfer / ITK / FSL files
       *************************************************************************/
      // Convention used everywhere in MARVIN:
      //   a layer's transform T maps points from the layer's own world coordinates
      //   ("moving", from its file header) to the common world of the views
      //   ("reference"), in millimetres, RAS (x = left→right, y = posterior→anterior,
      //   z = inferior→superior; the MINC and NIfTI world).
      //   T = identity means "use the file's own position".
      // File conventions (what each program stores, converted on load and save):
      //   MINC .xfm   source→target world: T = M (mincresample -transformation x.xfm).
      //   LTA type 1  RAS→RAS from src to dst volume: T = M when src = moving.
      //   LTA type 0  voxel→voxel; converted with the src / dst geometry in the file.
      //   ITK .txt/.tfm/.mat (ANTs, ITK-SNAP): maps fixed (reference) → moving points, LPS:
      //               T = inv(D · M_itk · D), D = diag(−1, −1, 1, 1).
      //   FSL .mat (FLIRT): moving → reference in FSL "scaled voxel" coordinates:
      //               T = A_ref · inv(S_ref F_ref) · M · S_mov F_mov · inv(A_mov).
      // 4×4 matrices are arrays of 4 rows; points are [x, y, z].
      function m4Identity() {
        return [
          [1, 0, 0, 0],
          [0, 1, 0, 0],
          [0, 0, 1, 0],
          [0, 0, 0, 1],
        ];
      }
      function m4Copy(A) {
        return A.map((r) => r.slice());
      }
      function m4Mul(...ms) {
        let out = ms[0];
        for (let n = 1; n < ms.length; n++) {
          const A = out,
            B = ms[n],
            C = [[], [], [], []];
          for (let r = 0; r < 4; r++)
            for (let c = 0; c < 4; c++) C[r][c] = A[r][0] * B[0][c] + A[r][1] * B[1][c] + A[r][2] * B[2][c] + A[r][3] * B[3][c];
          out = C;
        }
        return out;
      }
      // General 4×4 inverse (Gauss-Jordan, partial pivoting); throws when singular
      function m4Inv(A) {
        const M = A.map((r, i) => [...r, ...[0, 1, 2, 3].map((c) => +(c === i))]);
        for (let c = 0; c < 4; c++) {
          let p = c;
          for (let r = c + 1; r < 4; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
          if (!(Math.abs(M[p][c]) > 1e-12)) throw new Error("The transform matrix cannot be inverted");
          [M[c], M[p]] = [M[p], M[c]];
          const d = M[c][c];
          for (let k = 0; k < 8; k++) M[c][k] /= d;
          for (let r = 0; r < 4; r++)
            if (r !== c && M[r][c] !== 0) {
              const f = M[r][c];
              for (let k = 0; k < 8; k++) M[r][k] -= f * M[c][k];
            }
        }
        return M.map((r) => r.slice(4));
      }
      function m4Apply(A, p) {
        return [0, 1, 2].map((r) => A[r][0] * p[0] + A[r][1] * p[1] + A[r][2] * p[2] + A[r][3]);
      }
      function m4Det3(A) {
        return (
          A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) -
          A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) +
          A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0])
        );
      }
      function m4Close(A, B, tol = 1e-6) {
        for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (!(Math.abs(A[r][c] - B[r][c]) <= tol)) return false;
        return true;
      }
      function m4IsIdentity(A, tol = 1e-9) {
        return m4Close(A, m4Identity(), tol);
      }
      function m4Valid(A) {
        return (
          Array.isArray(A) &&
          A.length === 4 &&
          A.every((r) => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite)) &&
          Math.abs(A[3][0]) + Math.abs(A[3][1]) + Math.abs(A[3][2]) < 1e-9 &&
          Math.abs(A[3][3] - 1) < 1e-9
        );
      }
      function m4Translate(t) {
        const M = m4Identity();
        M[0][3] = t[0];
        M[1][3] = t[1];
        M[2][3] = t[2];
        return M;
      }
      function m4Diag(d) {
        const M = m4Identity();
        M[0][0] = d[0];
        M[1][1] = d[1];
        M[2][2] = d[2];
        return M;
      }
      // Rotation about x, y, z (degrees), applied x first: R = Rz · Ry · Rx
      function m4Rotation(rx, ry, rz) {
        const [a, b, c] = [rx, ry, rz].map((d) => (d * Math.PI) / 180);
        const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
        const Rx = [[1, 0, 0, 0], [0, ca, -sa, 0], [0, sa, ca, 0], [0, 0, 0, 1]];
        const Ry = [[cb, 0, sb, 0], [0, 1, 0, 0], [-sb, 0, cb, 0], [0, 0, 0, 1]];
        const Rz = [[cc, -sc, 0, 0], [sc, cc, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
        return m4Mul(Rz, Ry, Rx);
      }
      // Rotation by `deg` about a unit axis through point c (Rodrigues)
      function m4AxisRotation(axis, deg, c = [0, 0, 0]) {
        const n = Math.hypot(...axis) || 1;
        const [x, y, z] = axis.map((v) => v / n);
        const t = (deg * Math.PI) / 180,
          C = Math.cos(t),
          S = Math.sin(t),
          K = 1 - C;
        const R = [
          [C + x * x * K, x * y * K - z * S, x * z * K + y * S, 0],
          [y * x * K + z * S, C + y * y * K, y * z * K - x * S, 0],
          [z * x * K - y * S, z * y * K + x * S, C + z * z * K, 0],
          [0, 0, 0, 1],
        ];
        return m4Mul(m4Translate(c), R, m4Translate(c.map((v) => -v)));
      }
      const XFM_PARAM_KEYS = ["tx", "ty", "tz", "rx", "ry", "rz", "sx", "sy", "sz"];
      function xfmParamsIdentity() {
        return { tx: 0, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1 };
      }
      // Interactive adjustment D about centre c (reference-world mm):
      //   D(x) = R · S · (x − c) + c + t   (t in mm, R = Rz·Ry·Rx in degrees, S = scale)
      function m4FromParams(p, c = [0, 0, 0]) {
        return m4Mul(
          m4Translate([p.tx + c[0], p.ty + c[1], p.tz + c[2]]),
          m4Rotation(p.rx, p.ry, p.rz),
          m4Diag([p.sx, p.sy, p.sz]),
          m4Translate(c.map((v) => -v)),
        );
      }
      function m4ToText(A, digits = 6) {
        return A.map((r) => r.map((v) => (Math.abs(v) < 5e-13 ? 0 : v).toFixed(digits).padStart(digits + 6)).join(" ")).join("\n");
      }
      // Rough summary of a matrix: translation, rotation angle, scales (for the UI and logs)
      function m4Describe(A) {
        const s = [0, 1, 2].map((c) => Math.hypot(A[0][c], A[1][c], A[2][c]));
        const R = [0, 1, 2].map((r) => [0, 1, 2].map((c) => A[r][c] / (s[c] || 1)));
        const tr = Math.max(-1, Math.min(1, (R[0][0] + R[1][1] + R[2][2] - 1) / 2));
        const angle = (Math.acos(tr) * 180) / Math.PI;
        return {
          t: [A[0][3], A[1][3], A[2][3]],
          scale: s,
          angle,
          det: m4Det3(A),
          text: `shift ${[A[0][3], A[1][3], A[2][3]].map((v) => v.toFixed(2)).join(", ")} mm · rotation ${angle.toFixed(2)}° · scale ${s.map((v) => v.toFixed(3)).join(", ")}${m4Det3(A) < 0 ? " · mirrored" : ""}`,
        };
      }

      // ---------- numbers in text files ----------
      function xfmNumbers(text) {
        return (String(text).match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || []).map(Number);
      }
      function m4From12(v, rowMajor = true) {
        // 12 numbers: 3 rows of 4 (rowMajor) → 4×4
        const M = m4Identity();
        for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) M[r][c] = v[r * 4 + c];
        return M;
      }
      const LPS = m4Diag([-1, -1, 1]);

      // ---------- MINC .xfm ----------
      function parseXfmText(text) {
        if (!/MNI Transform File/i.test(text)) throw new Error("Not an MNI transform file (.xfm)");
        const body = text.replace(/%[^\n]*/g, "");
        const blocks = body.split(/Transform_Type\s*=/).slice(1);
        if (!blocks.length) throw new Error("The .xfm file contains no transform");
        let M = m4Identity();
        for (const b of blocks) {
          const type = (/^\s*([A-Za-z_]+)/.exec(b) || [])[1] || "";
          if (!/^Linear$/i.test(type))
            throw new Error(`Only linear .xfm transforms are supported (found ${type || "unknown"}: grid / thin-plate transforms are non-linear)`);
          const m = /Linear_Transform\s*=([^;]*);/.exec(b);
          if (!m) throw new Error("Linear_Transform matrix missing in the .xfm file");
          const v = xfmNumbers(m[1]);
          if (v.length !== 12) throw new Error(`Linear_Transform needs 12 numbers (found ${v.length})`);
          let B = m4From12(v);
          if (/Invert_Flag\s*=\s*True/i.test(b)) B = m4Inv(B);
          M = m4Mul(B, M); // concatenated transforms are applied in file order
        }
        return { M, format: "MINC .xfm" };
      }
      function writeXfmText(T, comment = "") {
        const rows = [0, 1, 2].map((r) => " " + T[r].map((v) => (Math.abs(v) < 5e-13 ? 0 : v).toPrecision(12)).join(" "));
        return (
          "MNI Transform File\n" +
          String(comment)
            .split("\n")
            .filter(Boolean)
            .map((l) => `% ${l}\n`)
            .join("") +
          "\nTransform_Type = Linear;\nLinear_Transform =\n" +
          rows.join("\n") +
          ";\n"
        );
      }

      // ---------- FreeSurfer .lta ----------
      // Geometry: { dims:[nx,ny,nz], A: vox→RAS 4×4, filename }
      function ltaGeomFromBlock(lines) {
        const get = (k) => {
          const l = lines.find((s) => new RegExp(`^\\s*${k}\\s*=`).test(s));
          return l ? xfmNumbers(l.split("=")[1]) : null;
        };
        const valid = get("valid");
        if (!valid || valid[0] !== 1) return null;
        const dims = get("volume"),
          vs = get("voxelsize"),
          xr = get("xras"),
          yr = get("yras"),
          zr = get("zras"),
          cr = get("cras");
        if (![dims, vs, xr, yr, zr, cr].every((a) => a && a.length >= 3)) return null;
        const fl = lines.find((s) => /^\s*filename\s*=/.test(s));
        const A = m4Identity();
        for (let r = 0; r < 3; r++) {
          A[r][0] = xr[r] * vs[0];
          A[r][1] = yr[r] * vs[1];
          A[r][2] = zr[r] * vs[2];
        }
        // cras is the RAS of voxel (dims / 2)
        const half = [dims[0] / 2, dims[1] / 2, dims[2] / 2];
        for (let r = 0; r < 3; r++) A[r][3] = cr[r] - (A[r][0] * half[0] + A[r][1] * half[1] + A[r][2] * half[2]);
        return { dims: dims.slice(0, 3), A, filename: fl ? fl.split("=").slice(1).join("=").trim() : "" };
      }
      function parseLtaText(text) {
        const lines = String(text).split(/\r?\n/);
        const typeLine = lines.find((l) => /^\s*type\s*=/.test(l));
        if (!typeLine) throw new Error("Not a FreeSurfer .lta file (no 'type =' line)");
        const type = xfmNumbers(typeLine.split("=")[1].replace(/#.*/, ""))[0];
        const at = lines.findIndex((l) => /^\s*1\s+4\s+4\s*$/.test(l));
        if (at < 0) throw new Error("No 4×4 matrix in the .lta file");
        const v = xfmNumbers(lines.slice(at + 1, at + 5).join(" "));
        if (v.length < 16) throw new Error("The .lta matrix is incomplete");
        const M = [0, 1, 2, 3].map((r) => v.slice(r * 4, r * 4 + 4));
        const si = lines.findIndex((l) => /^\s*src volume info/.test(l)),
          di = lines.findIndex((l) => /^\s*dst volume info/.test(l));
        const src = si >= 0 ? ltaGeomFromBlock(lines.slice(si + 1, di > si ? di : undefined)) : null;
        const dst = di >= 0 ? ltaGeomFromBlock(lines.slice(di + 1, di + 12)) : null;
        let T;
        if (type === 1) T = M;
        else if (type === 0) {
          if (!src || !dst) throw new Error("A voxel-to-voxel .lta needs valid src and dst volume info");
          T = m4Mul(dst.A, M, m4Inv(src.A));
        } else throw new Error(`Unsupported .lta type ${type} (supported: 0 = voxel→voxel, 1 = RAS→RAS)`);
        if (!m4Valid(T)) throw new Error("The .lta matrix is not an affine transform");
        return { M: T, format: `FreeSurfer .lta (type ${type})`, src, dst };
      }
      function ltaGeomText(g) {
        const vs = [0, 1, 2].map((c) => Math.hypot(g.A[0][c], g.A[1][c], g.A[2][c]));
        const col = (c) => [0, 1, 2].map((r) => g.A[r][c] / vs[c]);
        const c = m4Apply(g.A, g.dims.map((n) => n / 2));
        const f = (a) => a.map((x) => x.toFixed(15)).join(" ");
        return [
          "valid = 1  # volume info valid",
          `filename = ${g.filename || "unknown"}`,
          `volume = ${g.dims.join(" ")}`,
          `voxelsize = ${f(vs)}`,
          `xras   = ${f(col(0))}`,
          `yras   = ${f(col(1))}`,
          `zras   = ${f(col(2))}`,
          `cras   = ${f(c)}`,
        ].join("\n");
      }
      function writeLtaText(T, mov, ref, comment = "") {
        const rows = T.map((r) => r.map((v) => (Math.abs(v) < 5e-13 ? 0 : v).toExponential(15)).join(" "));
        return [
          `# transform file written by MARVIN ${String(comment).replace(/\n/g, " ")}`,
          "type      = 1 # LINEAR_RAS_TO_RAS",
          "nxforms   = 1",
          "mean      = 0.0000 0.0000 0.0000",
          "sigma     = 1.0000",
          "1 4 4",
          ...rows,
          "src volume info",
          ltaGeomText(mov),
          "dst volume info",
          ltaGeomText(ref),
          "",
        ].join("\n");
      }

      // ---------- ITK / ANTs / ITK-SNAP ----------
      // ITK parameters → 4×4 that maps fixed → moving points in LPS
      function itkMatrix(kind, P, F) {
        const c = F && F.length >= 3 ? F.slice(0, 3) : [0, 0, 0];
        let A, t;
        if (/^(Affine|MatrixOffset|ScaleSkewVersor|Similarity3D|Rigid3D)/.test(kind) && P.length >= 12) {
          A = [P.slice(0, 3), P.slice(3, 6), P.slice(6, 9)];
          t = P.slice(9, 12);
          if (/^Similarity3D/.test(kind) && P.length === 7) A = null; // handled below
        }
        if (/^Euler3D/.test(kind) && P.length >= 6) {
          // angles (rad) about x, y, z; ITK default order is Z·X·Y (ComputeZYX off)
          const [ax, ay, az] = P.slice(0, 3);
          const Rx = m4Rotation((ax * 180) / Math.PI, 0, 0),
            Ry = m4Rotation(0, (ay * 180) / Math.PI, 0),
            Rz = m4Rotation(0, 0, (az * 180) / Math.PI);
          const R = m4Mul(Rz, Rx, Ry);
          A = [0, 1, 2].map((r) => R[r].slice(0, 3));
          t = P.slice(3, 6);
        } else if (/^(VersorRigid3D|Similarity3D)/.test(kind) && (P.length === 6 || P.length === 7)) {
          const [vx, vy, vz] = P.slice(0, 3);
          const w = Math.sqrt(Math.max(0, 1 - (vx * vx + vy * vy + vz * vz)));
          const s = P.length === 7 ? P[6] : 1;
          const R = [
            [1 - 2 * (vy * vy + vz * vz), 2 * (vx * vy - w * vz), 2 * (vx * vz + w * vy)],
            [2 * (vx * vy + w * vz), 1 - 2 * (vx * vx + vz * vz), 2 * (vy * vz - w * vx)],
            [2 * (vx * vz - w * vy), 2 * (vy * vz + w * vx), 1 - 2 * (vx * vx + vy * vy)],
          ];
          A = R.map((r) => r.map((v) => v * s));
          t = P.slice(3, 6);
        } else if (/^Translation/.test(kind) && P.length >= 3) {
          A = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
          t = P.slice(0, 3);
        }
        if (!A) throw new Error(`Unsupported ITK transform type "${kind}" with ${P.length} parameters`);
        // y = A (x − c) + t + c
        const M = m4Identity();
        for (let r = 0; r < 3; r++) {
          for (let k = 0; k < 3; k++) M[r][k] = A[r][k];
          M[r][3] = t[r] + c[r] - (A[r][0] * c[0] + A[r][1] * c[1] + A[r][2] * c[2]);
        }
        return M;
      }
      function itkToT(Mitk) {
        return m4Inv(m4Mul(LPS, Mitk, LPS));
      }
      function parseItkText(text) {
        if (!/#Insight Transform File/i.test(text) && !/^\s*Transform:/m.test(text)) throw new Error("Not an ITK transform text file");
        const blocks = String(text).split(/^\s*#?\s*Transform\s+\d+\s*$/m);
        const list = [];
        for (const b of blocks) {
          const k = /^\s*Transform:\s*(\S+)/m.exec(b);
          if (!k) continue;
          const P = xfmNumbers((/^\s*Parameters:(.*)$/m.exec(b) || [, ""])[1]);
          const F = xfmNumbers((/^\s*FixedParameters:(.*)$/m.exec(b) || [, ""])[1]);
          if (/^CompositeTransform/.test(k[1])) continue;
          list.push(itkMatrix(k[1], P, F));
        }
        if (!list.length) throw new Error("No transform found in the ITK file");
        // ITK composite: the last listed transform is applied first to a fixed point
        let Mitk = m4Identity();
        for (const M of list) Mitk = m4Mul(Mitk, M);
        return { M: itkToT(Mitk), format: `ITK text (${list.length} transform${list.length > 1 ? "s" : ""})` };
      }
      // MATLAB v4 .mat (ANTs *GenericAffine.mat): variables AffineTransform_*_3_3 and fixed
      function parseItkMat(u8) {
        const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
        let p = 0;
        const vars = {};
        while (p + 20 <= u8.length) {
          let le = true;
          let type = dv.getInt32(p, true);
          if (type < 0 || type > 9999) {
            le = false;
            type = dv.getInt32(p, false);
          }
          const rows = dv.getInt32(p + 4, le),
            cols = dv.getInt32(p + 8, le),
            imag = dv.getInt32(p + 12, le),
            nlen = dv.getInt32(p + 16, le);
          if (rows < 0 || cols < 0 || nlen <= 0 || nlen > 256 || rows * cols > 1e6) throw new Error("Not a MATLAB v4 .mat file");
          const name = new TextDecoder().decode(u8.subarray(p + 20, p + 20 + nlen)).replace(/\0.*$/, "");
          p += 20 + nlen;
          const prec = Math.floor(type / 10) % 10;
          const size = [8, 4, 4, 2, 2, 1][prec];
          if (!size) throw new Error("Unsupported .mat number type");
          const n = rows * cols * (imag ? 2 : 1);
          const get = [
            (o) => dv.getFloat64(o, le),
            (o) => dv.getFloat32(o, le),
            (o) => dv.getInt32(o, le),
            (o) => dv.getInt16(o, le),
            (o) => dv.getUint16(o, le),
            (o) => dv.getUint8(o),
          ][prec];
          const vals = [];
          for (let q = 0; q < rows * cols; q++) vals.push(get(p + q * size));
          vars[name] = vals;
          p += n * size;
        }
        const key = Object.keys(vars).find((k) => /^(Affine|MatrixOffset)Transform_(double|float)_3_3$/.test(k));
        if (!key) throw new Error("No AffineTransform_*_3_3 in the .mat file");
        return { M: itkToT(itkMatrix("AffineTransform", vars[key], vars.fixed || vars.m_FixedParameters || [0, 0, 0])), format: "ITK / ANTs .mat" };
      }
      function writeItkText(T) {
        const M = m4Mul(LPS, m4Inv(T), LPS); // fixed (reference) → moving, LPS
        const P = [...M[0].slice(0, 3), ...M[1].slice(0, 3), ...M[2].slice(0, 3), M[0][3], M[1][3], M[2][3]];
        const f = (v) => (Math.abs(v) < 5e-16 ? 0 : v).toPrecision(17).replace(/\.?0+(e|$)/, "$1");
        return (
          "#Insight Transform File V1.0\n#Transform 0\nTransform: AffineTransform_double_3_3\n" +
          `Parameters: ${P.map(f).join(" ")}\nFixedParameters: 0 0 0\n`
        );
      }

      // ---------- FSL FLIRT .mat ----------
      // FSL scaled-voxel coordinates: x = S · F · v, with F flipping i when det(A) > 0
      function fslVox2Fsl(g) {
        const s = [0, 1, 2].map((c) => Math.hypot(g.A[0][c], g.A[1][c], g.A[2][c]));
        let F = m4Identity();
        if (m4Det3(g.A) > 0) F = [[-1, 0, 0, g.dims[0] - 1], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
        return m4Mul(m4Diag(s), F);
      }
      function parseFslMatText(text) {
        const v = xfmNumbers(text);
        if (v.length !== 16) throw new Error(`An FSL .mat needs 16 numbers (found ${v.length})`);
        const M = [0, 1, 2, 3].map((r) => v.slice(r * 4, r * 4 + 4));
        if (!m4Valid(M)) throw new Error("The FSL matrix is not affine (last row must be 0 0 0 1)");
        return M;
      }
      function fslToT(Mfsl, mov, ref) {
        return m4Mul(ref.A, m4Inv(fslVox2Fsl(ref)), Mfsl, fslVox2Fsl(mov), m4Inv(mov.A));
      }
      function tToFsl(T, mov, ref) {
        return m4Mul(fslVox2Fsl(ref), m4Inv(ref.A), T, mov.A, m4Inv(fslVox2Fsl(mov)));
      }
      function writeFslMatText(M) {
        return M.map((r) => r.map((v) => (Math.abs(v) < 5e-13 ? 0 : v).toFixed(10)).join("  ")).join("\n") + "\n";
      }

      // Detect the format from the name and the first bytes; FSL needs the two grids
      function parseTransformFile(name, u8, mov, ref) {
        const lower = String(name).toLowerCase();
        const text = new TextDecoder().decode(u8.subarray(0, Math.min(u8.length, 1 << 20)));
        const isText = !/[\0-\x08\x0e-\x1f]/.test(text.slice(0, 512));
        if (/MNI Transform File/i.test(text)) return parseXfmText(text);
        if (/#Insight Transform File/i.test(text) || /^\s*Transform:\s*\S+/m.test(text)) return parseItkText(text);
        if (/^\s*type\s*=\s*\d/m.test(text) && /^\s*1\s+4\s+4\s*$/m.test(text)) return parseLtaText(text);
        if (lower.endsWith(".mat") && !isText) return parseItkMat(u8);
        if (isText && xfmNumbers(text).length === 16) {
          if (!mov || !ref) throw new Error("An FSL .mat needs a moving and a reference layer");
          return { M: fslToT(parseFslMatText(text), mov, ref), format: "FSL FLIRT .mat", fsl: parseFslMatText(text) };
        }
        throw new Error(`Unrecognised transform file ${name} (supported: .xfm, .lta, ITK .txt/.tfm/.mat, FSL .mat)`);
      }
