      /*************************************************************************
       * 28. CROP BOX (v5.0 stage B): a box that hides what lies outside it,
       *     in the views only. No voxel changes and nothing saved contains it (v4.6 set every voxel
       *     outside a fixed box to 0, with no undo). The box can be moved and resized in any view,
       *     follows every space (Display grid, each Register column, Merged), and Undo takes back
       *     each change (Crop on / off, a drag, Reset).
       *************************************************************************/
      // The box is kept in world millimetres as the matrix M of a unit cube: world = M · (a, b, c, 1)
      // with 0 ≤ a, b, c ≤ 1. Its axes are those of the Display grid when it is made (so it is a
      // rectangle in the Display views); in a space with other axes (an oblique Register column)
      // a view shows the exact cut of the box by its slice plane, a polygon.
      const cropUI = { on: false, M: null, undo: [], drag: null };
      const CROP_EDGE_PX = 7; // pointer distance to an edge that grabs it
      const CROP_HANDLE_PX = 9; // half size of the centre handle that moves the box

      function cropIsOn() {
        return cropUI.on && !!cropUI.M;
      }
      function cropState() {
        return { on: cropUI.on, M: cropUI.M ? m4Copy(cropUI.M) : null };
      }
      function cropPushUndo() {
        cropUI.undo.push(cropState());
        if (cropUI.undo.length > 100) cropUI.undo.shift();
      }
      function cropChanged() {
        markOverlayDirty();
        if (typeof regActive === "function" && regActive()) for (const v of regViews()) v.overlayDirty = true;
        renderCropControls();
        scheduleRender();
      }
      // the default box: 10 % to 90 % of the Display grid along each axis
      function cropDefaultBox() {
        const D = viewDims(),
          P = anchorToWorld();
        const lo = D.map((n) => Math.floor(n * 0.1) - 0.5),
          hi = D.map((n) => Math.ceil(n * 0.9) - 0.5);
        const S = m4Identity();
        for (let a = 0; a < 3; a++) {
          S[a][a] = hi[a] - lo[a];
          S[a][3] = lo[a];
        }
        return m4Mul(P, S);
      }
      // Crop on / off: the same button. Off shows everything again; the box is kept for the next on.
      function cropToggle(on = !cropUI.on) {
        if (!layers.length && !volumeT1) return showToast("Open a file first");
        cropPushUndo();
        cropUI.on = !!on;
        if (cropUI.on && !cropUI.M) cropUI.M = cropDefaultBox();
        cropChanged();
        showToast(cropUI.on ? "Crop on: outside the green box is hidden in the views (no voxel changes). Drag its edges or its centre square to change it." : "Crop off: everything is shown again");
      }
      function toggleCropBox() {
        cropToggle();
      }
      function cropResetBox() {
        cropPushUndo();
        cropUI.M = cropDefaultBox();
        cropUI.on = true;
        cropChanged();
      }
      function cropUndo() {
        const s = cropUI.undo.pop();
        if (!s) return showToast("Nothing to undo in the crop box");
        cropUI.on = s.on;
        cropUI.M = s.M;
        cropUI.drag = null;
        cropChanged();
      }
      // a new workspace (files replaced): crop off, box and undo forgotten
      function cropWorkspaceReset() {
        cropUI.on = false;
        cropUI.M = null;
        cropUI.undo = [];
        cropUI.drag = null;
        renderCropControls();
      }
      function renderCropControls() {
        const b = document.getElementById("btnCropToggle");
        if (b) {
          const t = cropUI.on ? "Crop: ON" : "Crop: OFF";
          if (b.textContent !== t) b.textContent = t;
          b.classList.toggle("dp-crop-on", cropUI.on);
          b.setAttribute("aria-pressed", cropUI.on ? "true" : "false");
        }
        const u = document.getElementById("btnCropUndo");
        if (u) u.disabled = !cropUI.undo.length;
        const r = document.getElementById("btnCropReset");
        if (r) r.disabled = !cropUI.on;
      }

      // ---------- the box in a view ----------
      // world point of view v at screen (x, y) on its slice (continuous voxel of the view's space)
      function cropVoxelOfScreen(v, m, x, y) {
        const sp = v.space || mainSpace;
        const fu = (x - m.offsetX) / m.scaleX,
          fr = (y - m.offsetY) / m.scaleY;
        const d = sp.dims,
          s = sp.cursor[v.axis];
        if (v.axis === 0) return [s, fu - 0.5, d[2] - 0.5 - fr];
        if (v.axis === 1) return [fu - 0.5, s, d[2] - 0.5 - fr];
        return [fu - 0.5, d[1] - 0.5 - fr, s];
      }
      function cropScreenOfVoxel(v, m, q) {
        const [u, r] = spaceVoxelToUV(v.space || mainSpace, v.axis, q[0], q[1], q[2]);
        return [m.offsetX + (u + 0.5) * m.scaleX, m.offsetY + (r + 0.5) * m.scaleY];
      }
      // The cut of the box by the slice plane of view v: a convex polygon in screen coordinates,
      // each edge with the box face it lies on ({ b: box axis, hi: side }); null when the slice
      // misses the box
      const CROP_EDGES = (() => {
        const c = [];
        for (let n = 0; n < 8; n++) c.push([n & 1, (n >> 1) & 1, (n >> 2) & 1]);
        const e = [];
        for (let i = 0; i < 8; i++)
          for (let j = i + 1; j < 8; j++) if (c[i].reduce((s, x, a) => s + Math.abs(x - c[j][a]), 0) === 1) e.push([c[i], c[j]]);
        return e;
      })();
      function cropPolygon(v, m) {
        const sp = v.space || mainSpace;
        const B = m4Mul(m4Inv(sp.P), cropUI.M); // unit cube → this space's voxels
        const a = v.axis,
          s = sp.cursor[a];
        const pts = [];
        for (const [p, q] of CROP_EDGES) {
          const P = m4Apply(B, p),
            Q = m4Apply(B, q);
          const dp = P[a] - s,
            dq = Q[a] - s;
          if (Math.abs(dp) < 1e-9 && Math.abs(dq) < 1e-9) {
            pts.push({ q: P, c: p }, { q: Q, c: q });
            continue;
          }
          if ((dp < 0 && dq < 0) || (dp > 0 && dq > 0)) continue;
          const t = Math.abs(dp - dq) < 1e-12 ? 0 : dp / (dp - dq);
          pts.push({ q: P.map((x, k) => x + t * (Q[k] - x)), c: p.map((x, k) => x + t * (q[k] - x)) });
        }
        if (pts.length < 3) return null;
        const scr = pts.map((p) => ({ ...p, xy: cropScreenOfVoxel(v, m, p.q) }));
        const cx = scr.reduce((t, p) => t + p.xy[0], 0) / scr.length,
          cy = scr.reduce((t, p) => t + p.xy[1], 0) / scr.length;
        scr.sort((p, q) => Math.atan2(p.xy[1] - cy, p.xy[0] - cx) - Math.atan2(q.xy[1] - cy, q.xy[0] - cx));
        const poly = [];
        for (const p of scr) if (!poly.length || Math.hypot(p.xy[0] - poly[poly.length - 1].xy[0], p.xy[1] - poly[poly.length - 1].xy[1]) > 1e-6) poly.push(p);
        if (poly.length > 1 && Math.hypot(poly[0].xy[0] - poly[poly.length - 1].xy[0], poly[0].xy[1] - poly[poly.length - 1].xy[1]) <= 1e-6) poly.pop();
        if (poly.length < 3) return null;
        // the face of each edge: the box coordinate that is 0 or 1 at both ends
        const edges = poly.map((p, n) => {
          const q = poly[(n + 1) % poly.length];
          let face = null;
          for (let b = 0; b < 3; b++) {
            for (const hi of [0, 1]) if (Math.abs(p.c[b] - hi) < 1e-6 && Math.abs(q.c[b] - hi) < 1e-6) face = { b, hi };
          }
          return { p: p.xy, q: q.xy, face };
        });
        return { pts: poly.map((p) => p.xy), edges, centre: [cx, cy] };
      }
      // drawn first among the overlays: everything else (crosshair, points, letters) stays on top
      function cropDrawOverlay(v, ctx, m) {
        if (!cropIsOn()) return;
        const poly = cropPolygon(v, m);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, v.cssW, v.cssH);
        if (poly) {
          ctx.moveTo(poly.pts[0][0], poly.pts[0][1]);
          for (const p of poly.pts.slice(1)) ctx.lineTo(p[0], p[1]);
          ctx.closePath();
        }
        ctx.fillStyle = SLICE_FILL;
        ctx.fill("evenodd");
        if (poly) {
          ctx.beginPath();
          ctx.moveTo(poly.pts[0][0], poly.pts[0][1]);
          for (const p of poly.pts.slice(1)) ctx.lineTo(p[0], p[1]);
          ctx.closePath();
          ctx.strokeStyle = "#22c55e";
          ctx.lineWidth = 1.5;
          ctx.stroke();
          const d = cropUI.drag;
          if (d && d.v === v && d.face) {
            const e = poly.edges.find((x) => x.face && x.face.b === d.face.b && x.face.hi === d.face.hi);
            if (e) {
              ctx.beginPath();
              ctx.moveTo(e.p[0], e.p[1]);
              ctx.lineTo(e.q[0], e.q[1]);
              ctx.lineWidth = 3;
              ctx.stroke();
            }
          }
          const [cx, cy] = poly.centre;
          const h = CROP_HANDLE_PX - 3;
          ctx.fillStyle = "rgba(34, 197, 94, 0.25)";
          ctx.fillRect(cx - h, cy - h, 2 * h, 2 * h);
          ctx.strokeRect(cx - h, cy - h, 2 * h, 2 * h);
          ctx.beginPath();
          ctx.moveTo(cx - h + 3, cy);
          ctx.lineTo(cx + h - 3, cy);
          ctx.moveTo(cx, cy - h + 3);
          ctx.lineTo(cx, cy + h - 3);
          ctx.lineWidth = 1;
          ctx.stroke();
        } else {
          ctx.fillStyle = "rgba(134, 239, 172, 0.8)";
          ctx.font = "600 11px Inter, system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("This slice is outside the crop box", v.cssW / 2, v.cssH / 2);
        }
        ctx.restore();
      }

      // ---------- dragging (Crosshair tool; Register columns also) ----------
      function cropHit(v, x, y) {
        if (!cropIsOn()) return null;
        const m = computeViewMetrics(v);
        const poly = cropPolygon(v, m);
        if (!poly) return null;
        const [cx, cy] = poly.centre;
        if (Math.abs(x - cx) <= CROP_HANDLE_PX && Math.abs(y - cy) <= CROP_HANDLE_PX) return { move: true, m };
        let best = null;
        for (const e of poly.edges) {
          if (!e.face) continue;
          const dx = e.q[0] - e.p[0],
            dy = e.q[1] - e.p[1];
          const L2 = dx * dx + dy * dy || 1;
          const t = Math.max(0, Math.min(1, ((x - e.p[0]) * dx + (y - e.p[1]) * dy) / L2));
          const d = Math.hypot(e.p[0] + t * dx - x, e.p[1] + t * dy - y);
          if (d <= CROP_EDGE_PX && (!best || d < best.d)) best = { d, face: e.face, horiz: Math.abs(dx) > Math.abs(dy) };
        }
        return best ? { face: best.face, horiz: best.horiz, m } : null;
      }
      function cropHoverCursor(v, x, y) {
        const h = cropHit(v, x, y);
        if (!h) return "";
        return h.move ? "move" : h.horiz ? "ns-resize" : "ew-resize";
      }
      function cropPointerDown(v, x, y) {
        const h = cropHit(v, x, y);
        if (!h) return false;
        cropUI.drag = { v, face: h.face || null, move: !!h.move, M0: m4Copy(cropUI.M), w0: m4Apply((v.space || mainSpace).P, cropVoxelOfScreen(v, h.m, x, y)), before: cropState(), changed: false };
        return true;
      }
      function cropPointerMove(v, x, y) {
        const d = cropUI.drag;
        if (!d || d.v !== v) return;
        const m = computeViewMetrics(v);
        const w = m4Apply((v.space || mainSpace).P, cropVoxelOfScreen(v, m, x, y));
        const dw = [0, 1, 2].map((a) => w[a] - d.w0[a]);
        const M = m4Copy(d.M0);
        if (d.move) for (let r = 0; r < 3; r++) M[r][3] += dw[r];
        else {
          const b = d.face.b;
          const e = [0, 1, 2].map((r) => d.M0[r][b]);
          const len = Math.hypot(...e) || 1;
          const n = e.map((x) => x / len);
          const t = dw[0] * n[0] + dw[1] * n[1] + dw[2] * n[2];
          const minLen = 1; // mm
          if (d.face.hi) {
            const nl = Math.max(minLen, len + t);
            for (let r = 0; r < 3; r++) M[r][b] = n[r] * nl;
          } else {
            const nl = Math.max(minLen, len - t);
            const shift = len - nl;
            for (let r = 0; r < 3; r++) {
              M[r][b] = n[r] * nl;
              M[r][3] = d.M0[r][3] + n[r] * shift;
            }
          }
        }
        cropUI.M = M;
        d.changed = true;
        cropChanged();
      }
      function cropPointerUp(cancelled) {
        const d = cropUI.drag;
        cropUI.drag = null;
        if (!d) return;
        if (cancelled) {
          cropUI.M = d.before.M;
          cropUI.on = d.before.on;
        } else if (d.changed) {
          cropUI.undo.push(d.before);
          if (cropUI.undo.length > 100) cropUI.undo.shift();
        }
        cropChanged();
      }
      // the box's size along its three axes, mm (for the tests and the info line)
      function cropBoxSize() {
        if (!cropUI.M) return null;
        return [0, 1, 2].map((b) => Math.hypot(cropUI.M[0][b], cropUI.M[1][b], cropUI.M[2][b]));
      }
