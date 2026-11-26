      /*************************************************************************
       * 25. LANDMARK FIT: a transform from paired landmarks, leave-one-out, .tag files,
       *     thin-plate splines and their .xfm files (stage D: the six types of MNI register)
       *************************************************************************/
      // Pure functions, no DOM. Points are [x, y, z] in world millimetres (RAS).
      // P = landmarks in the moving volume, Q = the same landmarks in the target, same order.
      // lmFit returns the 4×4 T (app convention of 11_xfm_math.js: moving world → target
      // world, column vectors, m4Apply(T, p)) that makes the sum of the squared distances
      // |T·p_i − q_i|² as small as possible within one family of transforms:
      //   rigid   6 numbers   T(x) = R·x + t           R a proper rotation (det +1, never a mirror)
      //   sim7    7 numbers   T(x) = s·R·x + t         one overall scale s > 0
      //   scale9  9 numbers   T(x) = S·R·x + t         S = diag(sx, sy, sz), all > 0
      //   lsq10  10 numbers   T(x) = Rx(φ)·S·R·x + t   scale9, then a turn by φ about the x axis
      //   affine 12 numbers   T(x) = A·x + t           any 3×3 matrix A
      // R = Rz·Ry·Rx (m4Rotation of 11_xfm_math.js) wherever three angles are shown.
      // scale9: the scales act AFTER the rotation, along the target's x, y, z axes. This is the
      // family of minc-toolkit "tagtoxfm -lsq9" (tested 2026-11-12, MINC 1.9.18: the 3×3 part M
      // of every -lsq9 result has M·Mᵀ diagonal to 1e-15, i.e. M = S·R; Mᵀ·M, which would be
      // diagonal for M = R·S, is not). tagtoxfm finds it by an iterative search that stops
      // about 0.001 to 0.07 mm (sometimes millimetres) before the minimum; lmFit goes to it.
      // lsq10: register's "3 Rot'ns & 3 Transl'ns & 3 Scales & X shear" and tagtoxfm -lsq10. The
      // "X shear" is not a shear matrix but a turn about x after the scales (bicpl builds it with
      // make_rots); tagtoxfm writes it as x' = Rx(φ)·S·R·(x + t − c) + c, the same family. Tested
      // 2026-11-13 (MINC 1.9.18.2): the 3×3 part M of a -lsq10 result has (M·Mᵀ)[0][1] and
      // (M·Mᵀ)[0][2] zero to 1e-16, the mark of Rx(φ)·S·R (M·Mᵀ = Rx(φ)·S²·Rx(φ)ᵀ, whose first
      // row is [sx², 0, 0]). tagtoxfm's search stops early here too; lmFit goes to the minimum.
      // rigid, sim7 and affine equal tagtoxfm -lsq6, -lsq7, -lsq12 to about 1e-13 mm.
      // The sixth type of register, thin-plate splines ("tps"), is not a matrix: lmFitTps below.
      const LM_KINDS = { rigid: 6, sim7: 7, scale9: 9, lsq10: 10, affine: 12 };
      // Minimum number of pairs (decision D5 of the stage D plan): 3 for rigid and sim7 (one
      // more than mathematics needs to see an error; register and tagtoxfm ask for 4, see
      // lmKindNote), 4 for the other linear types, 5 for thin-plate splines (tagtoxfm: "Need at
      // least 5 points"; with 4 the spline would be the affine part alone).
      const LM_MIN_POINTS = { rigid: 3, sim7: 3, scale9: 4, lsq10: 4, affine: 4, tps: 5 };
      // The six types as MNI register lists them (Register User_interface/transform_popup/
      // xform_selection.c; the same words are in the register binary of minc-toolkit 1.9.18.2):
      //   order        place in register's menu (1 = its default)
      //   registerName register's own words
      //   flag         the tagtoxfm option that computes the same type
      //   numbers      how many numbers the type has (null: not a matrix)
      //   label        the plain first line of the app's menu entry
      //   detail       the second line, in small text (the option's title and the line under the menu)
      // The internal keys (rigid, sim7, scale9, lsq10, affine, tps) are stored in projects, tests
      // and the step record: never rename them.
      const LM_KIND_INFO = {
        rigid: {
          order: 1,
          registerName: "3 Rot'ns & 3 Transl'ns",
          flag: "-lsq6",
          numbers: 6,
          label: "6 · 3 rotations, 3 translations",
          detail: "rigid · tagtoxfm -lsq6 · register's default",
        },
        sim7: {
          order: 2,
          registerName: "3 Rot'ns & 3 Transl'ns & 1 Scale",
          flag: "-lsq7",
          numbers: 7,
          label: "7 · 3 rotations, 3 translations, 1 scale",
          detail: "tagtoxfm -lsq7",
        },
        scale9: {
          order: 3,
          registerName: "3 Rot'ns & 3 Transl'ns & 3 Scales",
          flag: "-lsq9",
          numbers: 9,
          label: "9 · 3 rotations, 3 translations, 3 scales",
          detail: "tagtoxfm -lsq9",
        },
        lsq10: {
          order: 4,
          registerName: "3 Rot'ns & 3 Transl'ns & 3 Scales & X shear",
          flag: "-lsq10",
          numbers: 10,
          label: "10 · 3 rotations, 3 translations, 3 scales, X shear",
          detail: "tagtoxfm -lsq10",
        },
        affine: {
          order: 5,
          registerName: "Full Affine 12 Parameter",
          flag: "-lsq12",
          numbers: 12,
          label: "12 · full affine",
          detail: "tagtoxfm -lsq12",
        },
        tps: {
          order: 6,
          registerName: "Thin Plate Splines (Non-linear)",
          flag: "-tps",
          numbers: null,
          label: "Thin-plate spline (non-linear)",
          detail: "tagtoxfm -tps",
        },
      };
      // The six keys in register's menu order: ["rigid", "sim7", "scale9", "lsq10", "affine", "tps"]
      const LM_KIND_ORDER = Object.keys(LM_KIND_INFO).sort((a, b) => LM_KIND_INFO[a].order - LM_KIND_INFO[b].order);
      // Relative size below which a spread of points counts as zero: perpendicular spread
      // under 1e-6 × the spread along the line (variances, hence 1e-12) means "on one line".
      const LM_FLAT = 1e-12;

      // Minimum number of landmark pairs for one kind of fit (all six kinds, tps included)
      function lmMinPoints(kind) {
        if (!Object.prototype.hasOwnProperty.call(LM_MIN_POINTS, kind))
          throw new Error(`Unknown kind of landmark fit "${kind}" (rigid, sim7, scale9, lsq10, affine or tps)`);
        return LM_MIN_POINTS[kind];
      }

      // A note (not a refusal) for a type with this many pairs, or null. The app fits rigid and
      // sim7 with 3 pairs (decision D5), but register and tagtoxfm refuse fewer than 4
      // (tagtoxfm 1.9.18.2: "Need at least 4 points (only 3 in …)", tested 2026-11-13), so a
      // .tag file of 3 pairs cannot be fitted again by them.
      function lmKindNote(kind, pairCount) {
        if ((kind === "rigid" || kind === "sim7") && pairCount === 3) return "register and tagtoxfm need 4";
        return null;
      }

      // ---------- small linear algebra (3×3 and n×n as arrays of rows) ----------
      function lmCentroid(P) {
        const c = [0, 0, 0];
        for (const p of P) for (let k = 0; k < 3; k++) c[k] += p[k];
        return c.map((v) => v / P.length);
      }
      function lmCentred(P, c) {
        return P.map((p) => [p[0] - c[0], p[1] - c[1], p[2] - c[2]]);
      }
      // Sum over the points of a_i · b_iᵀ (3×3); with a = b it is the scatter matrix
      function lmOuterSum(A, B) {
        const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
        for (let i = 0; i < A.length; i++)
          for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) M[r][c] += A[i][r] * B[i][c];
        return M;
      }
      function lmMat3Vec(M, v) {
        return [0, 1, 2].map((r) => M[r][0] * v[0] + M[r][1] * v[1] + M[r][2] * v[2]);
      }
      function lmMat3Mul(A, B) {
        return [0, 1, 2].map((r) => [0, 1, 2].map((c) => A[r][0] * B[0][c] + A[r][1] * B[1][c] + A[r][2] * B[2][c]));
      }
      // 4×4 T from a 3×3 linear part L and a shift t: T(x) = L·x + t
      function lmMatrix4(L, t) {
        return [
          [L[0][0], L[0][1], L[0][2], t[0]],
          [L[1][0], L[1][1], L[1][2], t[1]],
          [L[2][0], L[2][1], L[2][2], t[2]],
          [0, 0, 0, 1],
        ];
      }
      // Rotation by `angle` (radians) about the x axis, 3×3: y turns towards z for angle > 0
      // (the Rx of m4Rotation in 11_xfm_math.js)
      function lmRotX(angle) {
        const c = Math.cos(angle),
          s = Math.sin(angle);
        return [
          [1, 0, 0],
          [0, c, -s],
          [0, s, c],
        ];
      }
      // Each point turned by `angle` about the x axis: Rx(angle)·p (new arrays)
      function lmTurnAboutX(points, angle) {
        const c = Math.cos(angle),
          s = Math.sin(angle);
        return points.map((p) => [p[0], c * p[1] - s * p[2], s * p[1] + c * p[2]]);
      }
      // The three angles (degrees) of a rotation matrix R = Rz(rz)·Ry(ry)·Rx(rx), the order of
      // m4Rotation(rx, ry, rz). With c = cos, s = sin:
      //   R[2][0] = −s(ry),  R[2][1] = c(ry)·s(rx),  R[2][2] = c(ry)·c(rx),
      //   R[1][0] = s(rz)·c(ry),  R[0][0] = c(rz)·c(ry);
      // so ry = atan2(−R[2][0], c(ry)) in [−90°, 90°] (c(ry) = |(R[0][0], R[1][0])|, more accurate
      // than asin near ±90°), rx and rz from atan2. At ry = ±90° (c(ry) = 0) only rz − rx or
      // rz + rx is fixed: rx = 0 is chosen, and then R[0][1] = −s(rz), R[1][1] = c(rz).
      // Returns [rx, ry, rz].
      function lmRotationAngles(R) {
        const toDegrees = 180 / Math.PI;
        const cosY = Math.hypot(R[0][0], R[1][0]);
        let rx, ry, rz;
        if (cosY > 1e-12) {
          rx = Math.atan2(R[2][1], R[2][2]);
          ry = Math.atan2(-R[2][0], cosY);
          rz = Math.atan2(R[1][0], R[0][0]);
        } else {
          rx = 0;
          ry = Math.atan2(-R[2][0], cosY);
          rz = Math.atan2(-R[0][1], R[1][1]);
        }
        return [rx * toDegrees, ry * toDegrees, rz * toDegrees];
      }

      // Eigenvalues and unit eigenvectors of a small symmetric matrix (cyclic Jacobi rotations,
      // deterministic, accurate to rounding). Returns { values, vectors }, largest value first;
      // vectors[k] belongs to values[k].
      function lmSymmetricEigen(A) {
        const n = A.length;
        const a = A.map((row) => row.slice());
        const V = a.map((row, i) => row.map((_, j) => (i === j ? 1 : 0)));
        for (let sweep = 0; sweep < 60; sweep++) {
          let offDiagonal = 0;
          for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) offDiagonal += Math.abs(a[p][q]);
          if (offDiagonal === 0) break;
          for (let p = 0; p < n; p++)
            for (let q = p + 1; q < n; q++) {
              const apq = a[p][q];
              if (apq === 0) continue;
              // negligible next to both diagonal entries: set to zero (Numerical Recipes, jacobi)
              if (Math.abs(apq) <= 1e-18 * (Math.abs(a[p][p]) + Math.abs(a[q][q]))) {
                a[p][q] = a[q][p] = 0;
                continue;
              }
              // rotation by φ in the (p, q) plane with cot 2φ = theta; t = tan φ, the smaller root
              const theta = (a[q][q] - a[p][p]) / (2 * apq);
              const t = Math.abs(theta) > 1e150 ? 1 / (2 * theta) : (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
              const c = 1 / Math.sqrt(t * t + 1),
                s = t * c;
              for (let k = 0; k < n; k++) {
                const akp = a[k][p],
                  akq = a[k][q];
                a[k][p] = c * akp - s * akq;
                a[k][q] = s * akp + c * akq;
              }
              for (let k = 0; k < n; k++) {
                const apk = a[p][k],
                  aqk = a[q][k];
                a[p][k] = c * apk - s * aqk;
                a[q][k] = s * apk + c * aqk;
              }
              a[p][q] = a[q][p] = 0;
              for (let k = 0; k < n; k++) {
                const vkp = V[k][p],
                  vkq = V[k][q];
                V[k][p] = c * vkp - s * vkq;
                V[k][q] = s * vkp + c * vkq;
              }
            }
        }
        const order = a.map((_, k) => k).sort((i, j) => a[j][j] - a[i][i]);
        return {
          values: order.map((k) => a[k][k]),
          vectors: order.map((k) => V.map((row) => row[k])),
        };
      }

      // Solve A·x = b (small n×n, Gaussian elimination with partial pivoting); null when singular
      function lmSolveLinear(A, b) {
        const n = b.length;
        const M = A.map((row, i) => [...row, b[i]]);
        for (let c = 0; c < n; c++) {
          let pivot = c;
          for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[pivot][c])) pivot = r;
          if (!(Math.abs(M[pivot][c]) > 0)) return null;
          [M[c], M[pivot]] = [M[pivot], M[c]];
          for (let r = c + 1; r < n; r++) {
            const f = M[r][c] / M[c][c];
            if (f !== 0) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
          }
        }
        const x = new Array(n).fill(0);
        for (let r = n - 1; r >= 0; r--) {
          let sum = M[r][n];
          for (let k = r + 1; k < n; k++) sum -= M[r][k] * x[k];
          x[r] = sum / M[r][r];
        }
        return x;
      }

      // Rotation matrix exp([w]×) for a rotation vector w (axis × angle in radians), Rodrigues
      function lmRotationFromVector(w) {
        const angle = Math.hypot(w[0], w[1], w[2]);
        if (angle === 0) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
        const [x, y, z] = w.map((v) => v / angle);
        const C = Math.cos(angle),
          S = Math.sin(angle),
          K = 1 - C;
        return [
          [C + x * x * K, x * y * K - z * S, x * z * K + y * S],
          [y * x * K + z * S, C + y * y * K, y * z * K - x * S],
          [z * x * K - y * S, z * y * K + x * S, C + z * z * K],
        ];
      }

      // ---------- checks on the landmark positions ----------
      // The same test as a short code: null when the points spread in 3D (or in 2D when
      // allowFlat), else "same_place", "line" or "plane". X = centred points, scatterEigen =
      // lmSymmetricEigen of their scatter matrix, maxAbs = largest |coordinate| (lmMaxAbs).
      function lmSpreadCode(X, scatterEigen, maxAbs, allowFlat) {
        const [l1, l2, l3] = scatterEigen.values;
        // RMS distance from the centre below 1e-9 of the coordinates' size: all at one place
        if (!(Math.sqrt(Math.max(l1, 0) / X.length) > 1e-9 * (1 + maxAbs))) return "same_place";
        if (!(l2 > LM_FLAT * l1)) return "line";
        if (!allowFlat && !(l3 > LM_FLAT * l1)) return "plane";
        return null;
      }
      // null when the points spread in 3D (or in 2D when allowFlat), else the reason in plain words.
      // `which` names the set in the message ("" for the moving landmarks, "target " for the target).
      function lmSpreadProblem(X, scatterEigen, maxAbs, which, allowFlat) {
        const code = lmSpreadCode(X, scatterEigen, maxAbs, allowFlat);
        if (code === "same_place") return `the ${which}landmarks are all at the same place`;
        if (code === "line") return `the ${which}landmarks lie on one line`;
        if (code === "plane") return `the ${which}landmarks lie in one plane`;
        return null;
      }
      function lmMaxAbs(P) {
        let m = 0;
        for (const p of P) for (const v of p) m = Math.max(m, Math.abs(v));
        return m;
      }

      // ---------- the four fits (x, y = centred moving and target points) ----------
      // Rotation (and for sim7 the scale) by Horn's quaternion method (J Opt Soc Am A 4:629, 1987):
      // the unit quaternion of the best rotation is the eigenvector of the largest eigenvalue
      // of a 4×4 symmetric matrix N built from M = Σ x_i·y_iᵀ. That eigenvalue equals
      // Σ y_i·(R·x_i), so the best overall scale is s = λmax / Σ|x_i|² (moving → target, the
      // direction of the least-squares sum; tagtoxfm -lsq7 gives the same scale).
      function lmFitRotation(x, y) {
        const M = lmOuterSum(x, y);
        const [[Sxx, Sxy, Sxz], [Syx, Syy, Syz], [Szx, Szy, Szz]] = M;
        const N = [
          [Sxx + Syy + Szz, Syz - Szy, Szx - Sxz, Sxy - Syx],
          [Syz - Szy, Sxx - Syy - Szz, Sxy + Syx, Szx + Sxz],
          [Szx - Sxz, Sxy + Syx, -Sxx + Syy - Szz, Syz + Szy],
          [Sxy - Syx, Szx + Sxz, Syz + Szy, -Sxx - Syy + Szz],
        ];
        const eig = lmSymmetricEigen(N);
        let norms = 0;
        for (let i = 0; i < x.length; i++) norms += Math.hypot(...x[i]) * Math.hypot(...y[i]);
        // two equal largest eigenvalues: a whole family of rotations fits equally well
        if (!(eig.values[0] - eig.values[1] > 1e-10 * norms)) return { ok: false, reason: "the landmarks do not fix the rotation" };
        const qn = Math.hypot(...eig.vectors[0]);
        const [q0, qx, qy, qz] = eig.vectors[0].map((v) => v / qn);
        const R = [
          [q0 * q0 + qx * qx - qy * qy - qz * qz, 2 * (qx * qy - q0 * qz), 2 * (qx * qz + q0 * qy)],
          [2 * (qy * qx + q0 * qz), q0 * q0 - qx * qx + qy * qy - qz * qz, 2 * (qy * qz - q0 * qx)],
          [2 * (qz * qx - q0 * qy), 2 * (qz * qy + q0 * qx), q0 * q0 - qx * qx - qy * qy + qz * qz],
        ];
        let sumX2 = 0;
        for (const p of x) sumX2 += p[0] * p[0] + p[1] * p[1] + p[2] * p[2];
        return { ok: true, R, scale: eig.values[0] / sumX2 };
      }

      // Sum of squared residuals |S·R·x_i − y_i|² for the scale9 family
      function lmScale9Cost(x, y, R, s) {
        let cost = 0;
        for (let i = 0; i < x.length; i++) {
          const u = lmMat3Vec(R, x[i]);
          for (let k = 0; k < 3; k++) cost += (s[k] * u[k] - y[i][k]) ** 2;
        }
        return cost;
      }
      // Normal equations H·δ = −g of the residuals r_i = S·R·x_i − y_i, for a small rotation ω
      // applied after R (R → exp([ω]×)·R, so d(R·x)/dω = −[u]× with u = R·x) and a change of s.
      // Unknowns: δ = [ωx, ωy, ωz, dsx, dsy, dsz].
      function lmScale9Normal(x, y, R, s) {
        const H = [0, 1, 2, 3, 4, 5].map(() => [0, 0, 0, 0, 0, 0]);
        const g = [0, 0, 0, 0, 0, 0];
        for (let i = 0; i < x.length; i++) {
          const u = lmMat3Vec(R, x[i]);
          // row k of −S·[u]×, then u_k for the scale s_k
          const rows = [
            [0, s[0] * u[2], -s[0] * u[1], u[0], 0, 0],
            [-s[1] * u[2], 0, s[1] * u[0], 0, u[1], 0],
            [s[2] * u[1], -s[2] * u[0], 0, 0, 0, u[2]],
          ];
          for (let k = 0; k < 3; k++) {
            const J = rows[k],
              r = s[k] * u[k] - y[i][k];
            for (let a = 0; a < 6; a++) {
              g[a] += J[a] * r;
              for (let b = 0; b < 6; b++) H[a][b] += J[a] * J[b];
            }
          }
        }
        return { H, g };
      }
      // The Levenberg-Marquardt search of the scale9 family from the start (rotation R0, scales
      // sStart = [sx, sy, sz]). Returns { R, s, cost } at the end of the search; the scales may
      // still carry signs (lmScale9Finish turns two negative ones into a 180° turn and refuses a
      // mirror). Used by lmFitScale9 (start: the sim7 result) and by the lsq10 search.
      function lmScale9Minimise(x, y, R0, sStart) {
        let R = R0.map((row) => row.slice());
        let s = sStart.slice();
        let cost = lmScale9Cost(x, y, R, s);
        let damping = 1e-6;
        for (let iteration = 0; iteration < 500; iteration++) {
          const { H, g } = lmScale9Normal(x, y, R, s);
          // damping in proportion to the largest curvature, so that a direction the landmarks
          // do not constrain cannot take a huge step (all six unknowns are unitless: rad, scale)
          let largest = 0;
          for (let a = 0; a < 6; a++) largest = Math.max(largest, H[a][a]);
          let accepted = false,
            stepSize = 0;
          while (!accepted && damping < 1e16) {
            const A = H.map((row, a) => row.map((v, b) => (a === b ? v + damping * largest : v)));
            const step = lmSolveLinear(
              A,
              g.map((v) => -v),
            );
            if (!step) {
              damping *= 10;
              continue;
            }
            const trialR = lmMat3Mul(lmRotationFromVector(step.slice(0, 3)), R);
            const trialS = [s[0] + step[3], s[1] + step[4], s[2] + step[5]];
            const trialCost = lmScale9Cost(x, y, trialR, trialS);
            if (trialCost < cost) {
              accepted = true;
              R = trialR;
              s = trialS;
              cost = trialCost;
              stepSize = Math.max(...step.map(Math.abs));
              damping = Math.max(damping / 10, 1e-12);
            } else damping *= 10;
          }
          // no step lowers the sum any more, or the last step changed nothing that matters
          if (!accepted || stepSize < 1e-13) break;
        }
        return { R, s, cost };
      }
      // The checks at the end of a scale9 search (R, s from lmScale9Minimise). Returns
      // { ok: true, L = S·R, R, s } with R a proper rotation and s > 0, or { ok: false, reason, code }
      // (code "scales" or "mirrored").
      function lmScale9Finish(x, y, R, s) {
        // The 9 numbers are fixed only when the normal matrix (in mm², the unknowns being unitless)
        // is far from singular; it is not when, for example, all target landmarks lie in one
        // plane along two target axes (the third scale then changes nothing).
        const { H } = lmScale9Normal(x, y, R, s);
        const values = lmSymmetricEigen(H).values;
        if (!(values[5] > 1e-12 * values[0]))
          return { ok: false, reason: "the landmarks do not fix the three scales (they lie in one plane along the target axes)", code: "scales" };
        // Two negative scales are a 180° turn: diag(d)·R is still a rotation and S·R is unchanged.
        // One or three negative scales mean the best fit is a mirror image.
        const d = s.map((v) => (v < 0 ? -1 : 1));
        if (d[0] * d[1] * d[2] < 0) return { ok: false, reason: "the best fit is mirrored: check that the landmarks are paired correctly", code: "mirrored" };
        R = R.map((row, r) => row.map((v) => v * d[r]));
        s = s.map((v) => Math.abs(v));
        return { ok: true, L: s.map((sk, r) => R[r].map((v) => sk * v)), R, s };
      }
      // scale9 by Levenberg-Marquardt from the sim7 result (rotation R0, scale s0)
      function lmFitScale9(x, y, R0, s0) {
        const search = lmScale9Minimise(x, y, R0, [s0, s0, s0]);
        return lmScale9Finish(x, y, search.R, search.s);
      }

      // affine: A = (Σ y_i·x_iᵀ) · (Σ x_i·x_iᵀ)⁻¹, the inverse from the scatter's eigenvectors
      function lmFitAffine(x, y, scatterEigen) {
        const Cyx = lmOuterSum(y, x);
        const inverse = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
        for (let k = 0; k < 3; k++) {
          const v = scatterEigen.vectors[k],
            l = scatterEigen.values[k];
          for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) inverse[r][c] += (v[r] * v[c]) / l;
        }
        return lmMat3Mul(Cyx, inverse);
      }

      // ---------- lsq10: scale9 followed by a turn φ about the x axis (the "X shear") ----------
      // Why a one-dimensional search is enough. A rotation keeps lengths, so for every landmark
      //   |Rx(φ)·S·R·x_i + t − y_i| = |Rx(−φ)·(Rx(φ)·S·R·x_i + t − y_i)| = |S·R·x_i + t' − Rx(−φ)·y_i|
      // with t' = Rx(−φ)·t. For a fixed φ the best 9 other numbers are therefore the scale9 fit of
      // the moving points onto the target points turned by −φ about x, and
      //   cost(φ) = smallest sum of squares of that scale9 fit.
      // lsq10 = the φ with the smallest cost(φ), and then L = Rx(φ)·(S·R) (and t = Rx(φ)·t').
      // cost(φ) repeats every 90°: Rx(90°)·diag(sx, sy, sz)·Rx(90°)ᵀ = diag(sx, sz, sy), so
      //   Rx(φ)·S·R = Rx(φ − 90°)·diag(sx, sz, sy)·(Rx(90°)·R),
      // the same matrix with φ − 90°, sy and sz swapped and R turned. The search scans φ from −60°
      // to +60° in 5° steps (more than one period, so that a minimum near ±45° is bracketed from
      // both sides), refines the best scan angle by a golden-section search to 1e-10 rad, and the
      // angle shown is brought into (−45°, 45°] with the equivalence above (T does not change).
      const LM_LSQ10_SCAN_DEGREES = 60;
      const LM_LSQ10_STEP_DEGREES = 5;
      const LM_LSQ10_TOLERANCE_RAD = 1e-10;

      // cost(φ) by the scale9 search on (x, Rx(−φ)·y), started from each entry of `starts`:
      // { R, s } of an earlier solution, or null for the sim7 start that lmFit uses for scale9.
      // Returns the best { phi, R, s, cost } (cost = Infinity when its scales say "mirror", so
      // that a mirror image is never chosen), or null when no start could be made.
      function lmLsq10Evaluate(x, y, phi, starts) {
        const turned = lmTurnAboutX(y, -phi);
        let best = null;
        for (const start of starts) {
          let R0, s0;
          if (start) {
            R0 = start.R;
            s0 = start.s;
          } else {
            const rotation = lmFitRotation(x, turned);
            if (!rotation.ok) continue;
            R0 = rotation.R;
            s0 = [rotation.scale, rotation.scale, rotation.scale];
          }
          const found = lmScale9Minimise(x, turned, R0, s0);
          const mirrored = found.s[0] * found.s[1] * found.s[2] < 0;
          const candidate = { phi, R: found.R, s: found.s, cost: mirrored ? Infinity : found.cost };
          if (!best || candidate.cost < best.cost) best = candidate;
        }
        return best;
      }

      // The φ of a given lsq10-like matrix T (for the search started from it): the lower right
      // 2×2 block B of M·Mᵀ (M = 3×3 part of T) is Rot(φ)·diag(sy², sz²)·Rot(φ)ᵀ, so
      //   B11 − B22 = (sy² − sz²)·cos 2φ,  2·B12 = (sy² − sz²)·sin 2φ,  φ = atan2(2·B12, B11 − B22) / 2
      // (when sz > sy this gives φ + 90°, the same matrix: see the equivalence above).
      function lmLsq10StartAngle(T) {
        const M = [0, 1, 2].map((r) => T[r].slice(0, 3));
        const G = lmMat3Mul(
          M,
          [0, 1, 2].map((r) => [0, 1, 2].map((c) => M[c][r])),
        );
        return Math.atan2(2 * G[1][2], G[1][1] - G[2][2]) / 2;
      }

      // lsq10 on centred points x (moving), y (target). start: null, or a 4×4 matrix whose φ
      // (lmLsq10StartAngle) replaces the scan: from it the search walks downhill in 5° steps and
      // then runs the golden-section search (check_lm.py starts it from tagtoxfm's answer, whose φ
      // can be more than 5° from the minimum). Returns { ok: true, L, R, s, phi }
      // (L = Rx(phi)·diag(s)·R, phi in (−π/4, π/4], s > 0, R proper) or { ok: false, reason }.
      function lmFitLsq10Centred(x, y, start) {
        // Two costs closer than 1e-13 of Σ|y_i|² count as equal (rounding). Among equal costs the
        // angle nearest 0 is chosen: when sy = sz, Rx(φ) commutes with S and every φ gives the same
        // T (cost(φ) is flat), and φ = 0 then shows the fit as the scale9 fit it is.
        let costScale = 0;
        for (const q of y) costScale += q[0] * q[0] + q[1] * q[1] + q[2] * q[2];
        const tie = 1e-13 * costScale;
        const step = (LM_LSQ10_STEP_DEGREES * Math.PI) / 180;
        let best = null,
          atZero = null;
        if (start) {
          // (a') from the start's angle, steps of 5° in the direction in which the cost falls, until
          // it no longer falls (at most 90°, one period of cost(φ)); the minimum is then within 5°
          // of the lowest angle, as after the scan, which the golden-section bracket below needs
          const startPhi = lmLsq10StartAngle(start);
          best = lmLsq10Evaluate(x, y, startPhi, [null]);
          if (best && Number.isFinite(best.cost)) {
            const atStart = best;
            const stepsPerPeriod = Math.round(90 / LM_LSQ10_STEP_DEGREES);
            for (const direction of [1, -1]) {
              let lowest = atStart;
              for (let k = 1; k <= stepsPerPeriod; k++) {
                const found = lmLsq10Evaluate(x, y, startPhi + direction * k * step, [lowest, null]);
                if (!found || !(found.cost < lowest.cost)) break;
                lowest = found;
              }
              if (lowest.cost < best.cost) best = lowest;
            }
          }
        } else {
          // (a) the scan, each scale9 search started from the previous angle's solution and from
          // the sim7 start (the better of the two is kept; a warm start alone can follow a
          // local minimum of the scale9 search from one angle to the next)
          const steps = Math.round(LM_LSQ10_SCAN_DEGREES / LM_LSQ10_STEP_DEGREES);
          const scan = [];
          let previous = null;
          for (let k = -steps; k <= steps; k++) {
            const found = lmLsq10Evaluate(x, y, k * step, previous ? [previous, null] : [null]);
            if (!found) continue;
            scan.push(found);
            if (Number.isFinite(found.cost)) previous = found;
            if (k === 0) atZero = found;
          }
          for (const found of scan) if (!best || found.cost < best.cost) best = found;
          if (best && Number.isFinite(best.cost)) {
            const lowest = best.cost;
            for (const found of scan) if (found.cost <= lowest + tie && Math.abs(found.phi) < Math.abs(best.phi)) best = found;
          }
        }
        if (!best) return { ok: false, reason: "the landmarks do not fix the rotation" };
        if (!Number.isFinite(best.cost)) return { ok: false, reason: "the best fit is mirrored: check that the landmarks are paired correctly", code: "mirrored" };

        // (b) golden-section search in [φ − 5°, φ + 5°] around the best angle: the bracket shrinks
        // by 0.618 per step (about 45 steps from 10° to 1e-10 rad); each scale9 search starts
        // from the best solution found so far, which is never more than a few degrees away.
        const golden = (Math.sqrt(5) - 1) / 2;
        let a = best.phi - step,
          b = best.phi + step;
        const costNear = (phi) => {
          const found = lmLsq10Evaluate(x, y, phi, [best]);
          if (found && found.cost < best.cost) best = found;
          return found ? found.cost : Infinity;
        };
        let c = b - golden * (b - a),
          d = a + golden * (b - a);
        let costC = costNear(c),
          costD = costNear(d);
        while (b - a > LM_LSQ10_TOLERANCE_RAD) {
          if (costC < costD) {
            b = d;
            d = c;
            costD = costC;
            c = b - golden * (b - a);
            costC = costNear(c);
          } else {
            a = c;
            c = d;
            costC = costD;
            d = a + golden * (b - a);
            costD = costNear(d);
          }
        }
        // a flat cost (sy = sz): keep φ = 0 when it is as good (see `tie` above)
        if (atZero && Number.isFinite(atZero.cost) && atZero.cost <= best.cost + tie) best = atZero;

        // (c) the checks of scale9 at the chosen angle (fixed scales, no mirror), then L = Rx(φ)·S·R
        const finish = lmScale9Finish(x, lmTurnAboutX(y, -best.phi), best.R, best.s);
        if (!finish.ok) return finish;
        const L = lmMat3Mul(lmRotX(best.phi), finish.L);

        // (d) the same matrix written with φ in (−45°, 45°]: φ ∓ 90°, sy ↔ sz, R → Rx(±90°)·R
        let phi = best.phi,
          R = finish.R,
          s = finish.s;
        while (phi > Math.PI / 4) {
          phi -= Math.PI / 2;
          s = [s[0], s[2], s[1]];
          R = lmMat3Mul(lmRotX(Math.PI / 2), R);
        }
        while (phi <= -Math.PI / 4) {
          phi += Math.PI / 2;
          s = [s[0], s[2], s[1]];
          R = lmMat3Mul(lmRotX(-Math.PI / 2), R);
        }
        return { ok: true, L, R, s, phi };
      }

      // The checks lmFit makes before it fits, and the centred points it fits (shared with
      // lmKindProblem, so that the menu greys exactly the types that lmFit refuses).
      // Returns { problem: { code, reason } } or { problem: null, pc, qc, x, y, scatterP, movingFlat }:
      //   code: unknown_kind, bad_input, too_few, same_place, line, plane (moving landmarks),
      //         target_same_place, target_line (target landmarks)
      //   movingFlat: the moving landmarks lie in one plane (allowed for rigid, sim7 and scale9)
      function lmPrepare(P, Q, kind) {
        if (!Object.prototype.hasOwnProperty.call(LM_KINDS, kind)) return { problem: { code: "unknown_kind", reason: `unknown kind of fit "${kind}"` } };
        if (!Array.isArray(P) || !Array.isArray(Q) || P.length !== Q.length)
          return { problem: { code: "bad_input", reason: "the moving and target lists must have the same number of landmarks" } };
        for (const p of P.concat(Q))
          if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite)) return { problem: { code: "bad_input", reason: "a landmark position is not three numbers" } };
        const minimum = LM_MIN_POINTS[kind];
        if (P.length < minimum) return { problem: { code: "too_few", reason: `needs at least ${minimum} landmarks` } };

        const pc = lmCentroid(P),
          qc = lmCentroid(Q);
        const x = lmCentred(P, pc),
          y = lmCentred(Q, qc);
        const scatterP = lmSymmetricEigen(lmOuterSum(x, x));
        const maxAbsP = lmMaxAbs(P);
        // Moving landmarks in one plane fix only the two in-plane columns of the 3×3 part (6
        // numbers): enough for rigid, sim7 and (when the scales come out fixed) scale9, never for
        // lsq10 (7 numbers in its 3×3 part) or affine (9).
        const allowFlat = kind !== "affine" && kind !== "lsq10";
        const movingCode = lmSpreadCode(x, scatterP, maxAbsP, allowFlat);
        if (movingCode) return { problem: { code: movingCode, reason: lmSpreadProblem(x, scatterP, maxAbsP, "", allowFlat) } };
        if (kind !== "affine") {
          // a rotation is not fixed by target landmarks on one line (any turn about that line fits)
          const scatterQ = lmSymmetricEigen(lmOuterSum(y, y));
          const maxAbsQ = lmMaxAbs(Q);
          const targetCode = lmSpreadCode(y, scatterQ, maxAbsQ, true);
          if (targetCode) return { problem: { code: `target_${targetCode}`, reason: lmSpreadProblem(y, scatterQ, maxAbsQ, "target ", true) } };
        }
        const movingFlat = lmSpreadCode(x, scatterP, maxAbsP, false) === "plane";
        return { problem: null, pc, qc, x, y, scatterP, movingFlat };
      }

      // Fit one kind of transform to the pairs (P[i] → Q[i]); kind = rigid, sim7, scale9, lsq10
      // or affine (thin-plate splines: lmFitTps). options (optional): { start: 4×4 } starts the
      // lsq10 search from that matrix's φ instead of the scan (ignored by the other kinds).
      // Returns { ok: true, T, rms, errors, params } with errors[i] = |T·p_i − q_i| in mm,
      // rms = sqrt(mean(errors²)) and params = the fitted numbers (lmFitParams; null for affine),
      // or { ok: false, reason } in plain words.
      function lmFit(P, Q, kind, options) {
        if (kind === "tps") return { ok: false, reason: "a thin-plate spline is not one 4×4 matrix: fit it with lmFitTps(target, moving)" };
        const prepared = lmPrepare(P, Q, kind);
        if (prepared.problem) return { ok: false, reason: prepared.problem.reason };
        const { pc, qc, x, y, scatterP } = prepared;
        const start = options && options.start ? options.start : null;
        if (kind === "lsq10" && start && !m4Valid(start)) return { ok: false, reason: "the start of the lsq10 search must be a 4×4 affine matrix" };

        // L = the 3×3 part; fitted = what the fit itself found, for the parameters shown
        let L, fitted;
        if (kind === "affine") {
          L = lmFitAffine(x, y, scatterP);
          fitted = null;
        } else if (kind === "lsq10") {
          const fit10 = lmFitLsq10Centred(x, y, start);
          if (!fit10.ok) return fit10;
          L = fit10.L;
          fitted = { R: fit10.R, scales: fit10.s, shearX: fit10.phi };
        } else {
          const rotation = lmFitRotation(x, y);
          if (!rotation.ok) return rotation;
          if (kind === "rigid") {
            L = rotation.R;
            fitted = { R: rotation.R };
          } else if (kind === "sim7") {
            L = rotation.R.map((row) => row.map((v) => rotation.scale * v));
            fitted = { R: rotation.R, scale: rotation.scale };
          } else {
            const fit9 = lmFitScale9(x, y, rotation.R, rotation.scale);
            if (!fit9.ok) return fit9;
            L = fit9.L;
            fitted = { R: fit9.R, scales: fit9.s };
          }
        }
        // T must be invertible for the app (m4Inv); an affine fit to flat target landmarks is not
        const det = m4Det3(lmMatrix4(L, [0, 0, 0]));
        let size2 = 0;
        for (const row of L) for (const v of row) size2 += v * v;
        if (!(Math.abs(det) > 1e-9 * (size2 / 3) ** 1.5)) return { ok: false, reason: "the fit squashes the volume flat (the target landmarks lie in one plane)" };

        // the best shift puts the moving centre onto the target centre: t = q̄ − L·p̄
        const Lp = lmMat3Vec(L, pc);
        const T = lmMatrix4(L, [qc[0] - Lp[0], qc[1] - Lp[1], qc[2] - Lp[2]]);
        const errors = P.map((p, i) => {
          const moved = m4Apply(T, p);
          return Math.hypot(moved[0] - Q[i][0], moved[1] - Q[i][1], moved[2] - Q[i][2]);
        });
        let sum2 = 0;
        for (const e of errors) sum2 += e * e;
        return { ok: true, T, rms: Math.sqrt(sum2 / errors.length), errors, params: lmFitParams(kind, fitted, T) };
      }

      // lsq10 fit of the pairs (P[i] → Q[i]): the same as lmFit(P, Q, "lsq10"), with an optional
      // start (a 4×4 matrix, e.g. tagtoxfm's answer) whose φ replaces the scan of the search.
      // Returns what lmFit returns; params = { rx, ry, rz, tx, ty, tz, sx, sy, sz, shearX }.
      function lmFitLsq10(P, Q, start) {
        return lmFit(P, Q, "lsq10", start ? { start } : undefined);
      }

      // The numbers of a fit, taken from the fit itself (R, scales, φ), never from a decomposition
      // of T (there are several for lsq10: see the 90° equivalence above). Angles in degrees,
      // shifts in mm:
      //   rigid  { rx, ry, rz, tx, ty, tz }
      //   sim7   { rx, ry, rz, tx, ty, tz, scale }
      //   scale9 { rx, ry, rz, tx, ty, tz, sx, sy, sz }
      //   lsq10  { rx, ry, rz, tx, ty, tz, sx, sy, sz, shearX }   shearX = φ in (−45°, 45°]
      //   affine null (12 free numbers; m4Describe(T) of 11_xfm_math.js gives a summary)
      // Meaning: T(x) = Rx(shearX)·diag(sx, sy, sz)·Rz(rz)·Ry(ry)·Rx(rx)·x + [tx, ty, tz] (missing
      // scales are 1, missing shearX is 0; sim7: sx = sy = sz = scale). [tx, ty, tz] is the shift
      // column of T, i.e. where the moving world's origin lands; register and tagtoxfm write the
      // same matrix with a centre c (x' = … (x + t − c) + c), so their t differs from this one.
      // lmParamsMatrix(params) rebuilds T.
      function lmFitParams(kind, fitted, T) {
        if (!fitted) return null;
        const [rx, ry, rz] = lmRotationAngles(fitted.R);
        const params = { rx, ry, rz, tx: T[0][3], ty: T[1][3], tz: T[2][3] };
        if (kind === "sim7") params.scale = fitted.scale;
        if (kind === "scale9" || kind === "lsq10") {
          params.sx = fitted.scales[0];
          params.sy = fitted.scales[1];
          params.sz = fitted.scales[2];
        }
        if (kind === "lsq10") params.shearX = (fitted.shearX * 180) / Math.PI;
        return params;
      }
      // The 4×4 T of a params object of lmFitParams (any of the four kinds)
      function lmParamsMatrix(params) {
        let scales = [1, 1, 1];
        if (params.sx !== undefined) scales = [params.sx, params.sy, params.sz];
        else if (params.scale !== undefined) scales = [params.scale, params.scale, params.scale];
        return m4Mul(m4Translate([params.tx, params.ty, params.tz]), m4Rotation(params.shearX || 0, 0, 0), m4Diag(scales), m4Rotation(params.rx, params.ry, params.rz));
      }

      // For each landmark i: the error at i of the fit made without landmark i (mm), or null
      // when that fit is impossible. Shows how well the fit predicts a landmark it has not seen.
      // kind "tps": lmTpsLeaveOneOut(Q, P), whose distances are in the MOVING volume's mm (the
      // spline maps target → moving); every other kind measures in the target's mm.
      function lmLeaveOneOut(P, Q, kind) {
        if (kind === "tps") return lmTpsLeaveOneOut(Q, P);
        return P.map((p, i) => {
          const fit = lmFit(
            P.filter((_, k) => k !== i),
            Q.filter((_, k) => k !== i),
            kind,
          );
          if (!fit.ok) return null;
          const moved = m4Apply(fit.T, p);
          return Math.hypot(moved[0] - Q[i][0], moved[1] - Q[i][1], moved[2] - Q[i][2]);
        });
      }

      // ---------- which types the present landmarks can determine (the greyed menu entries) ----------
      // null when lmFit (or lmFitTps for "tps") gets past its checks of the landmark positions,
      // else { code, text } (plus need and have for code "too_few", pairs for "duplicate").
      // P = moving landmarks, Q = target landmarks, as for lmFit. names (optional): { moving,
      // target }, the file names written into the text (without them: "the moving volume",
      // "the target volume"). text is ready to show, e.g.
      //   too_few            "needs 4 pairs, you have 3"
      //   line               "the landmarks of rB.mnc lie on one line"
      //   plane              "the landmarks of rB.mnc lie in one plane (for example a single slice):
      //                       only 6 and 7 can be determined"
      // Other codes: unknown_kind, bad_input, same_place, target_same_place, target_line,
      // target_plane and duplicate (tps only). null does not promise that the fit works: it can
      // still find that the best fit is mirrored or squashes the volume (lmFit's reason then).
      function lmKindProblem(P, Q, kind, names) {
        const moving = (names && names.moving) || "the moving volume";
        const target = (names && names.target) || "the target volume";
        if (!Object.prototype.hasOwnProperty.call(LM_KIND_INFO, kind)) return { code: "unknown_kind", text: `unknown transform type "${kind}"` };
        if (Array.isArray(P) && Array.isArray(Q) && P.length === Q.length && P.length < LM_MIN_POINTS[kind])
          return { code: "too_few", text: `needs ${LM_MIN_POINTS[kind]} pairs, you have ${P.length}`, need: LM_MIN_POINTS[kind], have: P.length };
        const prepared = kind === "tps" ? null : lmPrepare(P, Q, kind);
        const problem = kind === "tps" ? lmTpsProblem(Q, P) : prepared.problem;
        if (!problem) {
          // scale9 accepts moving landmarks in one plane when its search finds the three scales
          // fixed (an oblique plane); a plane along the target axes leaves one scale free.
          if (kind === "scale9" && prepared.movingFlat) {
            const fit9 = lmFit(P, Q, "scale9");
            if (!fit9.ok && fit9.code === "scales") return { code: "plane", text: lmPlaneText(P, Q, kind, moving, names) };
          }
          return null;
        }
        const code = problem.code;
        if (code === "same_place") return { code, text: `the landmarks of ${moving} are all at the same place` };
        if (code === "line") return { code, text: `the landmarks of ${moving} lie on one line` };
        if (code === "plane") return { code, text: lmPlaneText(P, Q, kind, moving, names) };
        if (code === "target_same_place") return { code, text: `the landmarks of ${target} are all at the same place` };
        if (code === "target_line") return { code, text: `the landmarks of ${target} lie on one line` };
        if (code === "target_plane") return { code, text: `the landmarks of ${target} lie in one plane (for example a single slice): a thin-plate spline needs them spread in 3D` };
        if (code === "duplicate") return { code, text: `two landmarks of ${target} are at the same place (pairs ${problem.pairs[0] + 1} and ${problem.pairs[1] + 1})`, pairs: problem.pairs };
        return { code, text: problem.reason };
      }
      // The text for moving landmarks in one plane: which of 6, 7 and 9 the landmarks still
      // determine (rigid and sim7 accept a plane; scale9 when its three scales come out fixed).
      function lmPlaneText(P, Q, kind, moving, names) {
        const candidates = kind === "scale9" ? ["rigid", "sim7"] : ["rigid", "sim7", "scale9"];
        const possible = candidates.filter((k) => lmKindProblem(P, Q, k, names) === null).map((k) => LM_KIND_INFO[k].numbers);
        const text = `the landmarks of ${moving} lie in one plane (for example a single slice)`;
        if (!possible.length) return text;
        const list = possible.length === 1 ? `${possible[0]}` : `${possible.slice(0, -1).join(", ")} and ${possible[possible.length - 1]}`;
        return `${text}: only ${list} can be determined`;
      }

      // ---------- thin-plate splines (register's sixth type, tagtoxfm -tps) ----------
      // What MNI computes (bicpl Transforms/compute_tps.c, libminc volume_io/MNI_formats/
      // thin_plate_spline.c): a function f from the TARGET world to the MOVING world,
      //   f(x) = Σ_i w_i·U(|x − p_i|) + a0 + A·x,   U(r) = r in 3D,
      // p_i = the target landmarks, f(p_i) = q_i = the moving landmarks exactly (no smoothing).
      // The n + 4 unknown rows [w_1 … w_n; a0; the 3 rows of A] solve the (n + 4) × (n + 4) system
      //   [ K   1   P ] [ w  ]   [ q ]      K[i][j] = U(|p_i − p_j|) (zero diagonal), 1 = a column
      //   [ 1ᵀ  0   0 ] [ a0 ] = [ 0 ]      of ones, P = the n × 3 target coordinates; the last four
      //   [ Pᵀ  0   0 ] [ A  ]   [ 0 ]      equations keep the w_i free of any affine part.
      // A tps object: { ok: true, points, weights, n } with points = the n target landmarks
      // [x, y, z] and weights = n + 4 rows of 3 numbers: rows 0 … n−1 the w_i, row n a0, row
      // n + 1 + d the coefficients of coordinate d (x, y, z) for the 3 outputs, so that
      //   f_v(x) = weights[n][v] + Σ_d weights[n+1+d][v]·x_d + Σ_i weights[i][v]·|x − p_i|.
      // This is the order in which libminc stores and writes "Displacements" (tested 2026-11-13,
      // MINC 1.9.18.2: tagtoxfm -tps on 6 pairs wrote Points = the volume-1 (target) landmarks,
      // and f built from its Displacements in this order gave the volume-2 (moving) landmarks to
      // 1e-13 mm; a double-precision solve of the system above equals its numbers to 1e-13).
      // Direction: the .xfm file means moving → target, like the linear ones, and stores f, the
      // inverse, with Invert_Flag = True. Resampling the moving volume onto the target's grid
      // (mincresample, the app's warped layer) needs exactly f: no inverse is ever computed.
      function lmTpsU(r) {
        return r;
      }

      // The checks of lmFitTps: null, or { code, reason } (plus pairs [i, j] for "duplicate").
      // targetPts = the spline's landmarks p_i, movingPts = its values q_i.
      function lmTpsProblem(targetPts, movingPts) {
        if (!Array.isArray(targetPts) || !Array.isArray(movingPts) || targetPts.length !== movingPts.length)
          return { code: "bad_input", reason: "the moving and target lists must have the same number of landmarks" };
        for (const p of targetPts.concat(movingPts))
          if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite)) return { code: "bad_input", reason: "a landmark position is not three numbers" };
        const minimum = LM_MIN_POINTS.tps;
        if (targetPts.length < minimum) return { code: "too_few", reason: `needs at least ${minimum} landmarks` };
        // Target landmarks in one plane (or on a line) make the system singular: a0 + A·x is then
        // not fixed off the plane.
        const y = lmCentred(targetPts, lmCentroid(targetPts));
        const maxAbsTarget = lmMaxAbs(targetPts);
        const targetScatter = lmSymmetricEigen(lmOuterSum(y, y));
        const targetCode = lmSpreadCode(y, targetScatter, maxAbsTarget, false);
        if (targetCode) return { code: `target_${targetCode}`, reason: lmSpreadProblem(y, targetScatter, maxAbsTarget, "target ", false) };
        // Two target landmarks at one place give two equal rows of K: singular as well (and if
        // their moving landmarks differ, no function can pass through both).
        const closest = 1e-9 * (1 + maxAbsTarget);
        for (let i = 0; i < targetPts.length; i++)
          for (let j = i + 1; j < targetPts.length; j++) {
            const p = targetPts[i],
              q = targetPts[j];
            if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) <= closest)
              return { code: "duplicate", reason: `two target landmarks are at the same place (pairs ${i + 1} and ${j + 1})`, pairs: [i, j] };
          }
        // Moving landmarks in one plane: the system is solvable (tagtoxfm writes a spline), but
        // f then sends every target point into that plane, so the resampled volume would be one
        // moving slice repeated through the whole target. The app refuses it (stage D builder's
        // decision, 2026-11-13; remove these three lines to accept it as tagtoxfm does).
        const x = lmCentred(movingPts, lmCentroid(movingPts));
        const maxAbsMoving = lmMaxAbs(movingPts);
        const movingScatter = lmSymmetricEigen(lmOuterSum(x, x));
        const movingCode = lmSpreadCode(x, movingScatter, maxAbsMoving, false);
        if (movingCode) return { code: movingCode, reason: lmSpreadProblem(x, movingScatter, maxAbsMoving, "", false) };
        return null;
      }

      // The thin-plate spline through the pairs (targetPts[i] → movingPts[i]); note the order of
      // the arguments: target first, as f maps target → moving. Dense Gaussian elimination with
      // partial pivoting (lmSolveLinear; needed, as K has a zero diagonal), one right-hand side per
      // output coordinate. Returns { ok: true, points, weights, n } (see above) or
      // { ok: false, reason, code }.
      function lmFitTps(targetPts, movingPts) {
        const problem = lmTpsProblem(targetPts, movingPts);
        if (problem) return { ok: false, reason: problem.reason, code: problem.code };
        const n = targetPts.length;
        const size = n + 4;
        // the matrix of the system, row by row
        const system = [];
        for (let i = 0; i < size; i++) system.push(new Array(size).fill(0));
        for (let i = 0; i < n; i++) {
          const p = targetPts[i];
          for (let j = 0; j < n; j++) {
            const q = targetPts[j];
            system[i][j] = lmTpsU(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
          }
          system[i][n] = 1;
          system[n][i] = 1;
          for (let d = 0; d < 3; d++) {
            system[i][n + 1 + d] = p[d];
            system[n + 1 + d][i] = p[d];
          }
        }
        const weights = [];
        for (let r = 0; r < size; r++) weights.push([0, 0, 0]);
        for (let v = 0; v < 3; v++) {
          const rightSide = new Array(size).fill(0);
          for (let i = 0; i < n; i++) rightSide[i] = movingPts[i][v];
          const solution = lmSolveLinear(system, rightSide);
          if (!solution) return { ok: false, reason: "the thin-plate spline system is singular (the target landmarks are too close to one plane or to each other)", code: "singular" };
          for (let r = 0; r < size; r++) weights[r][v] = solution[r];
        }
        const tps = { ok: true, points: targetPts.map((p) => p.slice()), weights, n };
        // f must pass through the landmarks; a nearly singular system (landmarks almost in one
        // plane) would give weights that do not, and is refused rather than shown
        let worst = 0;
        for (let i = 0; i < n; i++) {
          const f = lmTpsApply(tps, targetPts[i]);
          worst = Math.max(worst, Math.hypot(f[0] - movingPts[i][0], f[1] - movingPts[i][1], f[2] - movingPts[i][2]));
        }
        if (!(worst <= 1e-8 * (1 + lmMaxAbs(targetPts) + lmMaxAbs(movingPts))))
          return { ok: false, reason: "the thin-plate spline cannot be computed accurately (the target landmarks are too close to one plane or to each other)", code: "singular" };
        return tps;
      }

      // f(x) for one point x = [x, y, z] of the target world: the moving-world point [x', y', z']
      function lmTpsApply(tps, x) {
        const n = tps.n,
          W = tps.weights;
        const out = [W[n][0], W[n][1], W[n][2]];
        for (let d = 0; d < 3; d++) for (let v = 0; v < 3; v++) out[v] += W[n + 1 + d][v] * x[d];
        for (let i = 0; i < n; i++) {
          const p = tps.points[i];
          const u = lmTpsU(Math.hypot(x[0] - p[0], x[1] - p[1], x[2] - p[2]));
          for (let v = 0; v < 3; v++) out[v] += W[i][v] * u;
        }
        return out;
      }

      // A fast f for the slice renderer: evaluator(x, y, z, out) writes f([x, y, z]) into out (a
      // Float64Array(3), or any array of 3) and returns out. Nothing is allocated per call: the
      // landmarks and weights are copied once into typed arrays, one per coordinate, and U(r) = r
      // is written out (one Math.sqrt per landmark). Equal to lmTpsApply up to rounding (the
      // terms are added in another order).
      function lmTpsMakeEvaluator(tps) {
        const n = tps.n,
          W = tps.weights;
        const px = new Float64Array(n),
          py = new Float64Array(n),
          pz = new Float64Array(n),
          wx = new Float64Array(n),
          wy = new Float64Array(n),
          wz = new Float64Array(n);
        for (let i = 0; i < n; i++) {
          px[i] = tps.points[i][0];
          py[i] = tps.points[i][1];
          pz[i] = tps.points[i][2];
          wx[i] = W[i][0];
          wy[i] = W[i][1];
          wz[i] = W[i][2];
        }
        // a0, then axv = the coefficient of input a ∈ {x, y, z} in output v
        const [a0x, a0y, a0z] = W[n];
        const [xx, xy, xz] = W[n + 1];
        const [yx, yy, yz] = W[n + 2];
        const [zx, zy, zz] = W[n + 3];
        return function tpsEvaluate(x, y, z, out) {
          let fx = a0x + xx * x + yx * y + zx * z;
          let fy = a0y + xy * x + yy * y + zy * z;
          let fz = a0z + xz * x + yz * y + zz * z;
          for (let i = 0; i < n; i++) {
            const dx = x - px[i],
              dy = y - py[i],
              dz = z - pz[i];
            const r = Math.sqrt(dx * dx + dy * dy + dz * dz);
            fx += wx[i] * r;
            fy += wy[i] * r;
            fz += wz[i] * r;
          }
          out[0] = fx;
          out[1] = fy;
          out[2] = fz;
          return out;
        };
      }

      // For each pair i: |f_without_i(p_i) − q_i| in the MOVING volume's mm, where f_without_i is
      // the spline through all other pairs (null when that spline is impossible, e.g. with 5 pairs).
      // The plain error |f(p_i) − q_i| is 0 by construction; this one shows how well the spline
      // predicts a landmark it has not seen.
      function lmTpsLeaveOneOut(targetPts, movingPts) {
        return targetPts.map((p, i) => {
          const fit = lmFitTps(
            targetPts.filter((_, k) => k !== i),
            movingPts.filter((_, k) => k !== i),
          );
          if (!fit.ok) return null;
          const f = lmTpsApply(fit, p);
          const q = movingPts[i];
          return Math.hypot(f[0] - q[0], f[1] - q[1], f[2] - q[2]);
        });
      }

      // Text of the MNI .xfm file of a spline, in the layout libminc writes (output_transform in
      // gen_xf_io.c; checked against tagtoxfm -tps of minc-toolkit 1.9.18.2):
      //   MNI Transform File / % comment lines / blank / Transform_Type = Thin_Plate_Spline_Transform;
      //   Invert_Flag = True; / Number_Dimensions = 3; / Points = / " x y z" per landmark, ";" after
      //   the last / Displacements = / " w_x w_y w_z" per row (n + 4 rows), ";" after the last.
      // Numbers as lmTagNumber writes them (15 significant digits, MINC's %.15g value; the text
      // can differ from C's in the exponent form, e.g. "1e-7" for "1e-07", never in the value).
      // commentLines: an array of lines or one text with line breaks (empty lines are left out).
      function lmWriteTpsXfm(tps, commentLines) {
        const n = tps && tps.n;
        if (!Number.isInteger(n) || n < 1 || !Array.isArray(tps.points) || tps.points.length !== n || !Array.isArray(tps.weights) || tps.weights.length !== n + 4)
          throw new Error("A thin-plate spline needs n points and n + 4 rows of weights");
        for (const row of tps.points.concat(tps.weights))
          if (!Array.isArray(row) || row.length !== 3 || !row.every(Number.isFinite)) throw new Error("Every point and weight row of a thin-plate spline needs 3 finite numbers");
        const comments = Array.isArray(commentLines) ? commentLines : String(commentLines == null ? "" : commentLines).split(/\r\n|\r|\n/);
        const lines = ["MNI Transform File"];
        for (const line of comments) if (String(line) !== "") lines.push(`% ${line}`);
        lines.push("", "Transform_Type = Thin_Plate_Spline_Transform;", "Invert_Flag = True;", "Number_Dimensions = 3;", "Points =");
        tps.points.forEach((p, i) => lines.push(" " + p.map(lmTagNumber).join(" ") + (i === n - 1 ? ";" : "")));
        lines.push("Displacements =");
        tps.weights.forEach((w, i) => lines.push(" " + w.map(lmTagNumber).join(" ") + (i === n + 3 ? ";" : "")));
        return lines.join("\n") + "\n";
      }

      // Read the .xfm of one thin-plate spline (as lmWriteTpsXfm, tagtoxfm -tps and register
      // write it). Returns { ok: true, points, weights, n } or { ok: false, reason }. Refused:
      // not an MNI transform file, several transforms one after the other, another type,
      // Invert_Flag missing or False (the spline would then map moving → target, and the app
      // would need its inverse), Number_Dimensions other than 3, numbers missing or extra.
      function lmParseTpsXfm(text) {
        const content = String(text).replace(/^﻿/, "");
        if (!/^\s*MNI Transform File/.test(content)) return { ok: false, reason: 'This is not an MNI transform file: its first line must be "MNI Transform File"' };
        // a "%" starts a comment up to the end of its line
        const body = content.replace(/%[^\n]*/g, "");
        const blocks = body.split(/Transform_Type\s*=/).slice(1);
        if (!blocks.length) return { ok: false, reason: "The .xfm file contains no transform" };
        if (blocks.length > 1) return { ok: false, reason: `The .xfm file holds ${blocks.length} transforms one after the other; a thin-plate spline file must hold exactly one` };
        const block = blocks[0];
        const type = (/^\s*([A-Za-z_]+)\s*;/.exec(block) || [])[1] || "";
        if (type !== "Thin_Plate_Spline_Transform") return { ok: false, reason: `The .xfm file holds a ${type || "unknown"} transform, not a thin-plate spline (Thin_Plate_Spline_Transform)` };
        const invert = (/Invert_Flag\s*=\s*([A-Za-z]+)\s*;/.exec(block) || [])[1] || "";
        if (invert !== "True")
          return { ok: false, reason: "Only thin-plate splines with Invert_Flag = True can be read (as tagtoxfm and register write them: the stored spline maps target → moving)" };
        const dimensions = (/Number_Dimensions\s*=\s*([^;]*);/.exec(block) || [])[1];
        if (dimensions === undefined || dimensions.trim() !== "3") return { ok: false, reason: `Only 3-dimensional thin-plate splines can be read (Number_Dimensions = ${dimensions === undefined ? "missing" : dimensions.trim()})` };
        const pointsText = /\bPoints\s*=([^;]*);/.exec(block);
        const weightsText = /\bDisplacements\s*=([^;]*);/.exec(block);
        if (!pointsText || !weightsText) return { ok: false, reason: 'The thin-plate spline needs a "Points =" and a "Displacements =" list, each closed by ";"' };
        const pointNumbers = xfmNumbers(pointsText[1]);
        const weightNumbers = xfmNumbers(weightsText[1]);
        if (pointNumbers.length === 0 || pointNumbers.length % 3 !== 0)
          return { ok: false, reason: `Points needs 3 numbers per landmark (found ${pointNumbers.length})` };
        const n = pointNumbers.length / 3;
        if (weightNumbers.length !== 3 * (n + 4))
          return { ok: false, reason: `Displacements needs ${3 * (n + 4)} numbers for ${n} points (n + 4 rows of 3; found ${weightNumbers.length})` };
        if (!pointNumbers.concat(weightNumbers).every(Number.isFinite)) return { ok: false, reason: "The thin-plate spline holds a number that is not finite" };
        const points = [],
          weights = [];
        for (let i = 0; i < n; i++) points.push(pointNumbers.slice(3 * i, 3 * i + 3));
        for (let i = 0; i < n + 4; i++) weights.push(weightNumbers.slice(3 * i, 3 * i + 3));
        return { ok: true, points, weights, n };
      }

      // ---------- MNI .tag files ----------
      // Which column of a two-volume .tag file holds the target. tagtoxfm "maps volume two to
      // volume one", and the .xfm it writes resamples volume two's image onto volume one with
      // mincresample: so the target landmarks go in volume 1, the moving ones in volume 2.
      // Tested 2026-11-12 (MINC 1.9.18): volume 2 = volume 1 − 10 mm gives a +10 mm .xfm, and
      // tagtoxfm -lsq6/7/12 on lmTagFromPairs files equal lmFit(moving, target), and -lsq9 once
      // its early stop is polished (check_lm.py); lmFit(target, moving) is 100 mm away.
      const LM_TAG_TARGET_VOLUME = 1;

      // Numbers as MINC writes them ("%.15g"): 15 significant digits, no trailing zeros
      function lmTagNumber(v) {
        return String(Number(Number(v).toPrecision(15)));
      }
      // MINC reads a label up to the next double quote and knows no escapes: a double quote
      // becomes ' and a backslash / (so that old DisplayPad escapes \" stay unambiguous)
      function lmTagLabel(label) {
        return String(label).replace(/"/g, "'").replace(/\\/g, "/").replace(/[\r\n]+/g, " ");
      }

      // Text of an MNI Tag Point File, in the layout MINC itself writes:
      //   MNI Tag Point File / Volumes = N; / % comments / blank / Points = / one point per line / ;
      // A point line is " x y z" (and " x y z" of volume 2), then " weight structure_id patient_id"
      // when the point has any of them (MINC needs all three or none; missing ones get MINC's
      // defaults 0, -1, -1), then the label in double quotes when there is one.
      function lmWriteTag(tag) {
        const volumes = tag.volumes;
        if (volumes !== 1 && volumes !== 2) throw new Error("A tag file has 1 or 2 volumes");
        const lines = ["MNI Tag Point File", `Volumes = ${volumes};`];
        if (tag.comment) for (const line of String(tag.comment).split(/\r\n|\r|\n/)) lines.push(`% ${line}`);
        lines.push("");
        const points = tag.points || [];
        if (!points.length) lines.push("Points =;");
        else lines.push("Points =");
        points.forEach((pt, i) => {
          const coords = volumes === 2 ? [...(pt.a || []), ...(pt.b || [])] : [...(pt.a || [])];
          if (coords.length !== 3 * volumes || !coords.every(Number.isFinite))
            throw new Error(`Tag point ${i + 1} needs ${3 * volumes} finite coordinates`);
          let text = " " + coords.map(lmTagNumber).join(" ");
          if (pt.weight != null || pt.structureId != null || pt.patientId != null) {
            const weight = pt.weight != null ? pt.weight : 0;
            const structureId = pt.structureId != null ? Math.round(pt.structureId) : -1;
            const patientId = pt.patientId != null ? Math.round(pt.patientId) : -1;
            text += ` ${lmTagNumber(weight)} ${structureId} ${patientId}`;
          }
          if (pt.label != null) text += ` "${lmTagLabel(pt.label)}"`;
          if (i === points.length - 1) text += ";";
          lines.push(text);
        });
        return lines.join("\n") + "\n";
      }

      // Words, quoted labels, "=" and ";" of one line; a "%" outside quotes starts a comment.
      // Returns { tokens: [{ kind: "word" | "label" | "=" | ";", text }], comment: text or null }.
      function lmTagTokens(line, lineNumber) {
        const tokens = [];
        let k = 0;
        while (k < line.length) {
          const ch = line[k];
          if (/\s/.test(ch)) k++;
          else if (ch === "%") return { tokens, comment: line.slice(k + 1).replace(/^ /, "") };
          else if (ch === "=" || ch === ";") {
            tokens.push({ kind: ch, text: ch });
            k++;
          } else if (ch === '"') {
            // quoted label; \" and \\ are escapes (DisplayPad 4.x wrote them)
            let text = "";
            k++;
            while (k < line.length && line[k] !== '"') {
              if (line[k] === "\\" && (line[k + 1] === '"' || line[k + 1] === "\\")) k++;
              text += line[k];
              k++;
            }
            if (k >= line.length) throw new Error(`Tag file line ${lineNumber}: a label has no closing quote`);
            k++;
            tokens.push({ kind: "label", text });
          } else {
            let end = k;
            while (end < line.length && !/[\s=;"%]/.test(line[end])) end++;
            tokens.push({ kind: "word", text: line.slice(k, end) });
            k = end;
          }
        }
        return { tokens, comment: null };
      }

      // One point line of the "Points =" list: 3 (or 6) coordinates, then optionally weight,
      // structure id, patient id (old DisplayPad files have only the first two), then a label
      // (quoted, or one word without quotes).
      function lmTagPoint(tokens, volumes, lineNumber) {
        const numberPattern = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
        const numbers = [];
        let k = 0;
        while (k < tokens.length && tokens[k].kind === "word" && numberPattern.test(tokens[k].text)) numbers.push(Number(tokens[k++].text));
        let label = null;
        if (k < tokens.length && (tokens[k].kind === "label" || tokens[k].kind === "word")) label = tokens[k++].text;
        const nCoords = 3 * volumes;
        if (k < tokens.length || numbers.length < nCoords || numbers.length > nCoords + 3)
          throw new Error(
            `Tag file line ${lineNumber}: expected ${nCoords} coordinates (${volumes === 2 ? "x y z of volume 1, x y z of volume 2" : "x y z"}), ` +
              "then optionally weight, structure id, patient id and a label, one point per line",
          );
        return {
          a: numbers.slice(0, 3),
          b: volumes === 2 ? numbers.slice(3, 6) : null,
          weight: numbers.length > nCoords ? numbers[nCoords] : null,
          structureId: numbers.length > nCoords + 1 ? numbers[nCoords + 1] : null,
          patientId: numbers.length > nCoords + 2 ? numbers[nCoords + 2] : null,
          label,
        };
      }

      // Read an MNI Tag Point File (CRLF or LF). Returns { volumes: 1 | 2, points, comment }:
      // points[i] = { a: [x, y, z], b: [x, y, z] or null, weight, structureId, patientId, label },
      // absent values are null; comment = the "%" lines joined with "\n". Throws a plain-English
      // Error for a file that is not a tag file or is cut short.
      function lmParseTag(text) {
        const lines = String(text).replace(/^﻿/, "").split(/\r\n|\r|\n/);
        let n = 0;
        while (n < lines.length && lines[n].trim() === "") n++;
        if (n >= lines.length || lines[n].trim() !== "MNI Tag Point File")
          throw new Error('This is not an MNI tag file: its first line must be "MNI Tag Point File"');
        const comments = [];
        const header = []; // tokens before the point list
        const points = [];
        let volumes = 0,
          inPoints = false,
          closed = false;
        for (n = n + 1; n < lines.length && !closed; n++) {
          const { tokens, comment } = lmTagTokens(lines[n], n + 1);
          if (comment !== null) comments.push(comment);
          let lineTokens = tokens;
          if (!inPoints) {
            header.push(...tokens);
            // "Volumes = N ;" then "Points =" (MINC allows the first point on the same line)
            const h = header.map((t) => t.text).join(" ");
            const pointsAt = header.findIndex((t, i) => t.text === "Points" && header[i + 1] && header[i + 1].kind === "=");
            if (pointsAt < 0) continue;
            const volumesMatch = /^Volumes = (\d+) ;/.exec(h);
            if (!volumesMatch) throw new Error('The tag file has no "Volumes = 1;" or "Volumes = 2;" line before "Points ="');
            volumes = Number(volumesMatch[1]);
            if (volumes !== 1 && volumes !== 2) throw new Error(`The tag file says Volumes = ${volumes}; only 1 or 2 are possible`);
            inPoints = true;
            lineTokens = header.slice(pointsAt + 2);
          }
          const end = lineTokens.findIndex((t) => t.kind === ";");
          if (end >= 0) {
            closed = true;
            lineTokens = lineTokens.slice(0, end);
          }
          if (lineTokens.length) points.push(lmTagPoint(lineTokens, volumes, n + 1));
        }
        if (!inPoints) throw new Error('The tag file has no "Points =" list');
        if (!closed) throw new Error("The tag file ends before the ';' that closes the point list (it may be cut short)");
        return { volumes, points, comment: comments.join("\n") };
      }

      // Landmark pairs → a two-volume tag structure for lmWriteTag, the columns the way tagtoxfm
      // expects them (LM_TAG_TARGET_VOLUME). labels: one per pair, or omitted.
      function lmTagFromPairs(movingPts, targetPts, labels) {
        if (movingPts.length !== targetPts.length) throw new Error("The moving and target lists must have the same number of landmarks");
        const points = movingPts.map((moving, i) => {
          const target = targetPts[i];
          return {
            a: (LM_TAG_TARGET_VOLUME === 1 ? target : moving).slice(),
            b: (LM_TAG_TARGET_VOLUME === 1 ? moving : target).slice(),
            weight: null,
            structureId: null,
            patientId: null,
            label: labels && labels[i] != null ? String(labels[i]) : null,
          };
        });
        const comment =
          LM_TAG_TARGET_VOLUME === 1
            ? "Volume 1: target landmarks, volume 2: moving landmarks (world mm).\ntagtoxfm on this file gives the moving -> target transform."
            : "Volume 1: moving landmarks, volume 2: target landmarks (world mm).";
        return { volumes: 2, points, comment };
      }

      // A parsed two-volume tag file → { moving, target, labels } for lmFit(moving, target, kind)
      function lmPairsFromTag(parsed) {
        if (parsed.volumes !== 2)
          throw new Error("This tag file has one position per point; a landmark fit needs two (Volumes = 2: target and moving)");
        const targetColumn = LM_TAG_TARGET_VOLUME === 1 ? "a" : "b";
        const movingColumn = LM_TAG_TARGET_VOLUME === 1 ? "b" : "a";
        return {
          moving: parsed.points.map((pt) => pt[movingColumn].slice()),
          target: parsed.points.map((pt) => pt[targetColumn].slice()),
          labels: parsed.points.map((pt) => pt.label),
        };
      }
