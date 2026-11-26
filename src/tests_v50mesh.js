// v5.0c tests of stage C, the 3D view (plan 6.1 to 6.7)
//   #v50mesh  the scene in world mm (a volume with 1.5 × 1.5 × 2 mm voxels, LPS), the camera (Fit,
//             zoom towards the pointer down to within a voxel of a mesh without cutting it, pan, pinch,
//             right drag, limits), marching cubes in the worker (closed, volume within 2 %, position),
//             smoothing, the automatic update after each saved version, export as MNI .obj,
//             FreeSurfer surface and STL (MESHFILE / SEGFILE lines: check_v50.py --mesh compares the
//             files with scikit-image's marching cubes of the saved segmentation)
//   #v50surf  surface files (plan 6.5): Open dialog roles; a sphere of radius 12 mm written as FreeSurfer
//             (footer / no footer), GIFTI (scanner transform / FreeSurfer VolGeom metadata) and MNI .obj
//             lands at the same world mm in 3D (and under the pointer); outlines on the slices lie on the
//             sphere and are drawn in the surface's colour; curv / thickness / .annot colours, wrong
//             vertex count refused; the Objects rows and ⋯ menu (placement, remove); rB.mgz (FreeSurfer
//             MGZ written by nibabel) gives rB.nii.gz's grid and voxels; the label shadow on the 1D
//             profile (plan 6.6: runs of the current label, follows the label choice and the painting)
// Synthetic data only (testdata/ from mkdata50.py: rB, rB.mgz).
(function () {
  const T = window.V4TESTS;
  const H = () => window.__T;
  const out = (s) => H().out(s);
  const expect = (c, w) => H().expect(c, w);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const settle = async () => {
    await frame();
    await sleep(250);
    await frame();
  };
  const f3 = (v) => v.map((x) => x.toFixed(3)).join(", ");
  async function td(name) {
    const r = await fetch(`/td/${encodeURIComponent(name)}`);
    if (!r.ok) throw new Error(`fetch ${name}: ${r.status}`);
    return new File([await r.blob()], name);
  }
  async function openVols(names, replace = true) {
    const items = [];
    for (const n of names) items.push({ file: await td(n), role: "volume", mode: "full" });
    await openFiles(items, { replace });
    await settle();
    return names.map((n) => layers.find((L) => L.fileName === n || L.name === n || L.name.startsWith(n.replace(/\.nii(\.gz)?$/, ""))));
  }
  async function newSeg(name) {
    openNewSegmentationDialog({});
    Object.assign(newSegUI, { name, nameTouched: true, format: "nii.gz", autosave: 10, where: "browser" });
    await createSegmentationFromDialog();
    await sleep(300);
  }
  // world box (min, max corners, mm) of the voxels i0..i1, j0..j1, k0..k1 out to their outer faces,
  // through a 4 × 4 voxel → world matrix
  function worldBox(M, lo, hi) {
    const mn = [Infinity, Infinity, Infinity],
      mx = [-Infinity, -Infinity, -Infinity];
    for (const i of [lo[0] - 0.5, hi[0] + 0.5])
      for (const j of [lo[1] - 0.5, hi[1] + 0.5])
        for (const k of [lo[2] - 0.5, hi[2] + 0.5]) {
          const w = m4Apply(M, [i, j, k]);
          for (let a = 0; a < 3; a++) {
            mn[a] = Math.min(mn[a], w[a]);
            mx[a] = Math.max(mx[a], w[a]);
          }
        }
    return [mn, mx];
  }
  function meshWorldBox(mesh) {
    mesh.updateMatrixWorld(true);
    mesh.geometry.computeBoundingBox();
    const b = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
    return [b.min.toArray(), b.max.toArray()];
  }
  const boxDiff = (a, b) => Math.max(...[0, 1].flatMap((n) => [0, 1, 2].map((c) => Math.abs(a[n][c] - b[n][c]))));
  // screen position (client pixels) of a world point
  function toScreen(p) {
    const el = threeRenderer.domElement;
    const r = el.getBoundingClientRect();
    const v = new THREE.Vector3(...p).project(threeCamera);
    return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height, v.z];
  }
  // colour of the 3D view at a client position, read right after a render (the drawing buffer is
  // only kept until the browser shows it)
  function pixel3D(x, y) {
    const el = threeRenderer.domElement;
    const r = el.getBoundingClientRect();
    threeCamera.updateMatrixWorld();
    threeRenderer.render(threeScene, threeCamera);
    const gl = threeRenderer.getContext();
    const px = new Uint8Array(4);
    const sx = Math.round(((x - r.left) / r.width) * el.width),
      sy = Math.round(((r.bottom - y) / r.height) * el.height);
    gl.readPixels(sx, sy, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return [...px];
  }
  function touch(el, type, x, y, id) {
    el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: id, pointerType: "touch", button: type === "pointermove" ? -1 : 0, buttons: type === "pointerup" ? 0 : 1, isPrimary: id === 1 }));
  }
  function mouse(el, type, x, y, o = {}) {
    el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 3, pointerType: "mouse", button: type === "pointermove" ? -1 : o.button || 0, buttons: type === "pointerup" ? 0 : o.button === 2 ? 2 : 1, ctrlKey: !!o.ctrl, isPrimary: true }));
  }

  const waitFor = async (cond, ms = 15000) => {
    const t0 = performance.now();
    while (!cond()) {
      if (performance.now() - t0 > ms) return false;
      await sleep(40);
    }
    return true;
  };
  async function upload(rel, blob) {
    const r = await fetch(`/upload?name=${encodeURIComponent(rel)}`, { method: "POST", body: blob });
    if (!r.ok) throw new Error(`upload ${rel}: ${r.status}`);
    return `testout/${rel}`;
  }
  // volume (mm³) enclosed by a triangle mesh (divergence theorem; positive when triangles face outward)
  function meshVolume(vertices, faces) {
    let v = 0;
    for (let t = 0; t < faces.length; t += 3) {
      const a = 3 * faces[t],
        b = 3 * faces[t + 1],
        c = 3 * faces[t + 2];
      const ax = vertices[a], ay = vertices[a + 1], az = vertices[a + 2];
      const bx = vertices[b], by = vertices[b + 1], bz = vertices[b + 2];
      const cx = vertices[c], cy = vertices[c + 1], cz = vertices[c + 2];
      v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
    }
    return v / 6;
  }
  function paintSphere(id, c, r) {
    let n = 0;
    for (let k = 0; k < NZ; k++)
      for (let j = 0; j < NY; j++)
        for (let i = 0; i < NX; i++)
          if ((i - c[0]) ** 2 + (j - c[1]) ** 2 + (k - c[2]) ** 2 <= r * r) {
            labelVolume[idx3D(i, j, k)] = id;
            n++;
          }
    labelCountsStale = true;
    return n;
  }

  T.v50mesh = async function () {
    if (typeof THREE === "undefined" || !threeRenderer) {
      expect(false, "the 3D view started (three.js and WebGL)");
      return;
    }
    window.downloadBlob = (blob, name) => (T.lastDownload = { blob, name });
    switchFourthMode("3d");
    // ---------------------------------------------------------------------------------------------
    // 1. Scene in world mm (plan 6.1): rB has 1.5 × 1.5 × 2 mm voxels and LPS axes
    // ---------------------------------------------------------------------------------------------
    const [B] = await openVols(["rB.nii.gz"]);
    await newSeg("mesh_seg");
    await settle();
    expect(NX === 64 && NY === 70 && NZ === 44, `the segmentation is on rB's grid (${NX} × ${NY} × ${NZ})`);
    const lo = [20, 25, 10],
      hi = [29, 34, 19]; // 10 × 10 × 10 voxels
    labelVolume.fill(0);
    for (let k = lo[2]; k <= hi[2]; k++) for (let j = lo[1]; j <= hi[1]; j++) for (let i = lo[0]; i <= hi[0]; i++) labelVolume[idx3D(i, j, k)] = 1;
    labelCountsStale = true;
    const r1 = buildLabelBinIsosurface(1);
    await settle();
    const item = extractedLabelMeshes.get(1);
    expect(r1 && item && r1.step === 1, `a surface of the 10 × 10 × 10 voxel box (${r1 && r1.faces} faces, step ${r1 && r1.step})`);
    const got = meshWorldBox(item.mesh);
    const want = worldBox(B.A, lo, hi); // from the file's own voxel → world matrix
    out(`box in 3D: ${f3(got[0])} … ${f3(got[1])}; from rB's header: ${f3(want[0])} … ${f3(want[1])}`);
    expect(boxDiff(got, want) < 1e-3, `the surface lies where rB's header puts those voxels, in mm (largest difference ${boxDiff(got, want).toExponential(1)} mm)`);
    const size = [0, 1, 2].map((a) => got[1][a] - got[0][a]);
    expect(Math.abs(size[0] - 15) < 1e-3 && Math.abs(size[1] - 15) < 1e-3 && Math.abs(size[2] - 20) < 1e-3, `true size: 10 voxels are 15 × 15 × 20 mm (${f3(size)})`);
    // tag point: a sphere centred at the tag's world position
    state.tagMarkers = [{ ijk: [24, 30, 14], name: "t", color: "#ff00ff" }];
    rebuild3DTagMarkers();
    const sp = tagSpheresGroup.children[0];
    const tw = m4Apply(B.A, [24, 30, 14]);
    expect(sp && sp.position.distanceTo(new THREE.Vector3(...tw)) < 1e-6, `the tag sphere is at the tag's world position (${f3(tw)} mm)`);
    state.tagMarkers = [];
    rebuild3DTagMarkers();
    // slice planes: the axial plane is at the crosshair's slice, over the whole grid
    state.cursor = [24, 30, 14];
    cursorChanged([0, 1, 2]);
    await settle();
    const ax = slicePlanesGroup.children[2];
    ax.updateMatrixWorld(true);
    const pos = ax.geometry.attributes.position;
    const c0 = new THREE.Vector3(pos.getX(0), pos.getY(0), pos.getZ(0)).applyMatrix4(ax.matrixWorld).toArray();
    const c2 = new THREE.Vector3(pos.getX(2), pos.getY(2), pos.getZ(2)).applyMatrix4(ax.matrixWorld).toArray();
    const w0 = m4Apply(B.A, [-0.5, -0.5, 14]),
      w2 = m4Apply(B.A, [NX - 0.5, NY - 0.5, 14]);
    const dPl = Math.max(...[0, 1, 2].map((a) => Math.abs(c0[a] - w0[a])), ...[0, 1, 2].map((a) => Math.abs(c2[a] - w2[a])));
    expect(dPl < 1e-3, `the axial slice plane is at the crosshair's slice and covers the grid (corners within ${dPl.toExponential(1)} mm)`);

    // ---------------------------------------------------------------------------------------------
    // 2. Camera (plan 6.2, item 13)
    // ---------------------------------------------------------------------------------------------
    const canvas = threeRenderer.domElement;
    cam3DFit();
    await settle();
    let st = cam3DState();
    const box = scene3DBox();
    const centre = box.getCenter(new THREE.Vector3()).toArray();
    expect(Math.hypot(...st.target.map((v, a) => v - centre[a])) < 1e-6, `Fit: the camera looks at the centre of the scene (${f3(st.target)} mm)`);
    let inside = true;
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) {
          const v = new THREE.Vector3(x, y, z).project(threeCamera);
          if (Math.abs(v.x) > 1 || Math.abs(v.y) > 1 || v.z < -1 || v.z > 1) inside = false;
        }
    expect(inside, `Fit: all 8 corners of the scene box are in view (R = ${st.R.toFixed(1)} mm, distance ${st.dist.toFixed(1)} mm)`);
    const vstep = Math.min(1.5, 2);
    expect(Math.abs(st.minDist - Math.min(0.02 * st.R, vstep)) < 1e-9, `closest distance = min(0.02 R, one voxel side) = ${st.minDist.toFixed(3)} mm`);
    expect(Math.abs(st.near - 0.02 * st.dist) < 1e-9, `near plane = 2 % of the distance (${st.near.toFixed(3)} mm)`);
    // zoom towards the pointer over the box's surface, with the mouse wheel, until the closest distance
    const boxCentre = [0, 1, 2].map((a) => (got[0][a] + got[1][a]) / 2);
    // whole pixels, as mouse events carry them: a point 1 px beside the zoom point would spread far
    // from it once the camera is a voxel away
    const [sx, sy] = toScreen(boxCentre).map(Math.round);
    const P0 = cam3DPointUnder(sx, sy);
    const P0s = toScreen(P0.toArray());
    const along = new THREE.Vector3(...boxCentre).sub(threeCamera.position).normalize();
    const hitDepth = P0.clone().sub(threeCamera.position).dot(along);
    const centreDepth = new THREE.Vector3(...boxCentre).sub(threeCamera.position).dot(along);
    expect(hitDepth < centreDepth, `the point under the pointer is on the near side of the box (${hitDepth.toFixed(1)} < ${centreDepth.toFixed(1)} mm from the camera)`);
    for (let n = 0; n < 80; n++) canvas.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, clientX: sx, clientY: sy, deltaY: -120, deltaMode: 0 }));
    await settle();
    st = cam3DState();
    const P1s = toScreen(P0.toArray());
    const toP = threeCamera.position.distanceTo(P0);
    expect(Math.abs(st.dist - st.minDist) < 1e-9, `the wheel zooms in down to the closest distance (${st.dist.toFixed(3)} mm)`);
    expect(Math.hypot(P1s[0] - P0s[0], P1s[1] - P0s[1]) < 0.5, `the point under the pointer stays under it (${Math.hypot(P1s[0] - P0s[0], P1s[1] - P0s[1]).toFixed(3)} px)`);
    expect(toP <= 2 * vstep && toP > st.near, `the camera comes within 2 voxels of the mesh (${toP.toFixed(3)} mm, 2 voxels = ${2 * vstep} mm) and the near plane (${st.near.toFixed(4)} mm) is in front of it`);
    const meshColour = new THREE.Color(item.color);
    const px = pixel3D(sx, sy);
    const isBackground = px[0] < 20 && px[1] < 20 && px[2] < 25;
    out(`pixel under the pointer at the closest distance: rgba(${px.join(", ")}); label colour ${item.color}`);
    expect(!isBackground, "the mesh is drawn under the pointer at the closest distance (not cut by the near plane)");
    // zoom out: farthest distance
    for (let n = 0; n < 120; n++) cam3DZoomAt(sx, sy, 1.5);
    st = cam3DState();
    expect(Math.abs(st.dist - st.maxDist) < 1e-9 && st.maxDist <= Math.max(5 * st.R, 1.5 * cam3DFitDistance()) + 1e-9, `zooming out stops at the farthest distance (${st.dist.toFixed(1)} mm; 5 R = ${(5 * st.R).toFixed(1)})`);
    cam3DFit();
    // pan: the target's screen point follows the pointer
    const tg0 = cam3D.target.clone();
    const s0 = toScreen(tg0.toArray());
    cam3DPan(100, -40);
    const s1 = toScreen(tg0.toArray());
    expect(Math.abs(s1[0] - s0[0] - 100) < 0.5 && Math.abs(s1[1] - s0[1] + 40) < 0.5, `pan: the scene follows the pointer (moved ${(s1[0] - s0[0]).toFixed(2)}, ${(s1[1] - s0[1]).toFixed(2)} px for 100, −40)`);
    // right drag pans, left drag turns
    cam3DFit();
    const rc = canvas.getBoundingClientRect();
    const mx = rc.left + rc.width / 2,
      my = rc.top + rc.height / 2;
    let th = cam3D.theta,
      tgt = cam3D.target.clone();
    mouse(canvas, "pointerdown", mx, my, { button: 2 });
    mouse(canvas, "pointermove", mx + 30, my, { button: 2 });
    mouse(canvas, "pointerup", mx + 30, my, { button: 2 });
    expect(cam3D.theta === th && cam3D.target.distanceTo(tgt) > 1e-3, "right drag pans (the target moves, the angle stays)");
    th = cam3D.theta;
    tgt = cam3D.target.clone();
    mouse(canvas, "pointerdown", mx, my, { ctrl: true });
    mouse(canvas, "pointermove", mx + 30, my, { ctrl: true });
    mouse(canvas, "pointerup", mx + 30, my, { ctrl: true });
    expect(cam3D.theta === th && cam3D.target.distanceTo(tgt) > 1e-3, "Ctrl + drag pans");
    tgt = cam3D.target.clone();
    mouse(canvas, "pointerdown", mx, my);
    mouse(canvas, "pointermove", mx + 30, my);
    mouse(canvas, "pointerup", mx + 30, my);
    expect(Math.abs(cam3D.theta - (th - 0.3)) < 1e-9 && cam3D.target.distanceTo(tgt) < 1e-9, "left drag turns around the target");
    // touch: two fingers moving apart zoom in by the ratio of their distances
    cam3DFit();
    const d0 = cam3D.dist;
    touch(canvas, "pointerdown", mx - 20, my, 1);
    touch(canvas, "pointerdown", mx + 20, my, 2);
    touch(canvas, "pointermove", mx - 40, my, 1);
    touch(canvas, "pointermove", mx + 40, my, 2);
    touch(canvas, "pointerup", mx - 40, my, 1);
    touch(canvas, "pointerup", mx + 40, my, 2);
    expect(Math.abs(cam3D.dist / d0 - 0.5) < 0.02, `pinch: fingers from 40 to 80 px apart halve the distance (ratio ${(cam3D.dist / d0).toFixed(3)}; the first finger's move is a pinch of 40 → 60 px)`);
    // the Fit button
    document.getElementById("btnFit3D").click();
    st = cam3DState();
    expect(!cam3D.moved && Math.hypot(...st.target.map((v, a) => v - centre[a])) < 1e-6, "the Fit button shows the whole scene again");
    // turning by itself (Rotate) keeps the target
    tgt = cam3D.target.clone();
    th = cam3D.theta;
    toggleAutoRotate3D();
    await sleep(400);
    toggleAutoRotate3D();
    expect(cam3D.target.distanceTo(tgt) < 1e-9 && cam3D.theta > th, `Rotate turns the camera around the target (${(cam3D.theta - th).toFixed(3)} rad in 0.4 s)`);
    // a transform of the view-grid volume moves the scene with it
    const M = m4Identity();
    M[0][3] = 7;
    M[2][3] = -3;
    alignSetMatrix(B, M, "test");
    await settle();
    sync3DSceneFrame();
    const moved = meshWorldBox(item.mesh);
    const wantMoved = worldBox(m4Mul(B.T, B.A), lo, hi);
    out(`after a 7, 0, −3 mm shift of rB: ${f3(moved[0])} … ${f3(moved[1])}`);
    expect(boxDiff(moved, wantMoved) < 1e-3, `after a transform of rB the surface follows (${boxDiff(moved, wantMoved).toExponential(1)} mm)`);
    alignSetMatrix(B, m4Identity(), "test");
    await settle();

    // ---------------------------------------------------------------------------------------------
    // 3. Marching cubes in the worker (plan 6.3, item 12): closed, true volume, where the voxels are
    // ---------------------------------------------------------------------------------------------
    const cS = [46, 45, 24]; // 21 voxels from the 10³ box of label 1, so even radius 13 never touches it
    const nS = paintSphere(2, cS, 10); // radius 10 voxels = 15 × 15 × 20 mm semi-axes in rB
    const building = buildLabelSurface(2);
    const viaWorker = meshUI.pending.size === 1 && !!meshUI.worker;
    const rS = await building;
    expect(viaWorker && rS && rS.triangles > 1000, `the surface is made in the background worker (${rS && rS.triangles} triangles, worker ${viaWorker})`);
    const eS = extractedLabelMeshes.get(2);
    expect(eS && eS.kind === "smooth" && eS.stats.closed && eS.stats.oriented, `the surface is closed and consistently oriented (boundary edges ${eS && eS.stats.boundaryEdges}, non-manifold ${eS && eS.stats.nonManifoldEdges})`);
    const wS = labelMeshWorld(2);
    const volS = meshVolume(wS.vertices, wS.faces);
    const wantS = nS * 1.5 * 1.5 * 2;
    expect(Math.abs(volS / wantS - 1) < 0.02, `enclosed volume in world mm³ (outward triangles): ${volS.toFixed(0)} for ${nS} voxels × 4.5 mm³ = ${wantS} (${(100 * (volS / wantS - 1)).toFixed(2)} %, limit 2 %)`);
    const bS = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
    for (let v = 0; v < wS.vertices.length; v += 3)
      for (let a = 0; a < 3; a++) {
        bS[0][a] = Math.min(bS[0][a], wS.vertices[v + a]);
        bS[1][a] = Math.max(bS[1][a], wS.vertices[v + a]);
      }
    const cW = m4Apply(B.A, cS);
    const half = [0, 1, 2].map((a) => (bS[1][a] - bS[0][a]) / 2);
    const mid = [0, 1, 2].map((a) => (bS[0][a] + bS[1][a]) / 2);
    expect(Math.hypot(...mid.map((v, a) => v - cW[a])) < 0.05, `the surface is centred on the sphere's centre voxel in mm (${f3(mid)} vs ${f3(cW)})`);
    expect(Math.abs(half[0] - 15.75) < 0.3 && Math.abs(half[1] - 15.75) < 0.3 && Math.abs(half[2] - 21) < 0.4, `half sizes ${f3(half)} mm ≈ 10.5 voxels × 1.5, 1.5, 2 mm (the half level lies half a voxel out)`);
    const row = document.querySelector('#objectMeshList [data-mesh-label="2"] [data-mesh-info]');
    expect(row && /triangles/.test(row.textContent) && /cm³|mm³/.test(row.textContent), `Objects says what the surface is: "${row && row.textContent}"`);
    // light smoothing: still closed; the volume shrinks a little (about 3σ²/R² for a sphere)
    const rS1 = await buildLabelSurface(2, { smooth: 1 });
    const eS1 = extractedLabelMeshes.get(2);
    const volS1 = meshVolume(labelMeshWorld(2).vertices, labelMeshWorld(2).faces);
    expect(rS1 && eS1.smooth === 1 && eS1.stats.closed && volS1 < volS && volS1 / wantS > 0.95, `smoothing σ 1: closed, ${(100 * (volS1 / wantS - 1)).toFixed(2)} % volume`);
    await buildLabelSurface(2, { smooth: 0 });
    // the old voxel-face surface is still there for the tests and as "blocks"
    expect(extractedLabelMeshes.get(1).kind === "blocks", "the 10 × 10 × 10 box made with buildLabelBinIsosurface is a voxel-face surface");

    // ---------------------------------------------------------------------------------------------
    // 4. Automatic update after each saved version (plan 6.4, item 11)
    // ---------------------------------------------------------------------------------------------
    setSetting("meshUpdate", "version");
    await buildLabelSurface(1); // the box as a smooth surface too
    const tri0 = extractedLabelMeshes.get(2).stats.triangleCount,
      box0 = extractedLabelMeshes.get(1).stats.triangleCount;
    paintSphere(2, cS, 12);
    await History.snapshot("manual", "mesh test 1");
    await waitFor(() => !meshUI.latest.size);
    await settle();
    const tri1 = extractedLabelMeshes.get(2).stats.triangleCount;
    expect(tri1 > tri0 && extractedLabelMeshes.get(1).stats.triangleCount === box0, `a saved version rebuilds the surface whose label changed (${tri0} → ${tri1} triangles) and leaves the other (${box0})`);
    extractedLabelMeshes.get(2).auto = false;
    paintSphere(2, cS, 13);
    await History.snapshot("manual", "mesh test 2");
    await settle();
    expect(extractedLabelMeshes.get(2).stats.triangleCount === tri1, "with Auto-update off the surface stays as it was");
    extractedLabelMeshes.get(2).auto = true;
    setSetting("meshUpdate", "request");
    await History.snapshot("manual", "mesh test 3");
    await settle();
    expect(extractedLabelMeshes.get(2).stats.triangleCount === tri1, "Settings “Only on request”: no rebuild after a version");
    setSetting("meshUpdate", "version");
    await History.snapshot("manual", "mesh test 4");
    await waitFor(() => !meshUI.latest.size);
    await settle();
    const tri2 = extractedLabelMeshes.get(2).stats.triangleCount;
    expect(tri2 > tri1, `back to “With each version”: the next version rebuilds it (${tri1} → ${tri2} triangles)`);
    const menuBtn = document.querySelector('#objectMeshList [data-mesh-label="2"] [data-mesh-menu]');
    menuBtn.click();
    const menuText = document.getElementById("ctxMenu").textContent;
    closeCtxMenu();
    expect(/Smoothing/.test(menuText) && /Auto-update/.test(menuText) && /MNI \.obj/.test(menuText) && /FreeSurfer/.test(menuText) && /STL/.test(menuText) && /Remove surface/.test(menuText), "the ⋯ menu of a surface offers smoothing, auto-update, rebuild, the three file types and remove");

    // ---------------------------------------------------------------------------------------------
    // 5. Export as MNI .obj, FreeSurfer surface and STL (world mm); MESHFILE lines for check_v50.py
    // ---------------------------------------------------------------------------------------------
    const seg = await buildExportBlob("nii", true, "labels");
    out(`SEGFILE ${await upload("v50mesh/mesh_seg.nii.gz", seg.blob)}`);
    for (const [fmt, ext] of [["obj", "obj"], ["fs", "surf"], ["stl", "stl"]]) {
      T.lastDownload = null;
      const name = exportLabelMesh(2, fmt);
      const dl = T.lastDownload;
      expect(dl && name && dl.name.endsWith(`.${ext}`) && dl.blob.size > 1000, `Save as ${fmt}: ${dl && dl.name} (${dl && dl.blob.size} bytes)`);
      if (dl) out(`MESHFILE ${fmt} 2 ${await upload(`v50mesh/sphere.${ext}`, dl.blob)}`);
    }
    out(`MESHVOX 2 ${paintSphereCount(2)}`);
    removeLabelMesh(2);
    expect(!extractedLabelMeshes.has(2), "Remove surface takes the surface away (the label stays)");
  };
  // ---------------------------------------------------------------------------------------------------
  // #v50surf helpers
  // ---------------------------------------------------------------------------------------------------
  // A closed UV sphere (world mm): north pole, nLat − 1 rings of nLon vertices, south pole; triangles
  // counter-clockwise seen from outside
  function uvSphere(c, R, nLat, nLon) {
    const v = [c[0], c[1], c[2] + R];
    for (let a = 1; a < nLat; a++) {
      const th = (Math.PI * a) / nLat;
      for (let b = 0; b < nLon; b++) {
        const ph = (2 * Math.PI * b) / nLon;
        v.push(c[0] + R * Math.sin(th) * Math.cos(ph), c[1] + R * Math.sin(th) * Math.sin(ph), c[2] + R * Math.cos(th));
      }
    }
    v.push(c[0], c[1], c[2] - R);
    const south = v.length / 3 - 1;
    const ring = (a, b) => 1 + (a - 1) * nLon + ((b + nLon) % nLon);
    const f = [];
    for (let b = 0; b < nLon; b++) f.push(0, ring(1, b), ring(1, b + 1));
    for (let a = 1; a < nLat - 1; a++)
      for (let b = 0; b < nLon; b++) {
        f.push(ring(a, b), ring(a + 1, b), ring(a + 1, b + 1));
        f.push(ring(a, b), ring(a + 1, b + 1), ring(a, b + 1));
      }
    for (let b = 0; b < nLon; b++) f.push(south, ring(nLat - 1, b + 1), ring(nLat - 1, b));
    return { vertices: Float32Array.from(v), faces: Uint32Array.from(f) };
  }
  const maxDiff = (a, b) => {
    let d = a.length === b.length ? 0 : Infinity;
    for (let n = 0; n < a.length && d < Infinity; n++) d = Math.max(d, Math.abs(a[n] - b[n]));
    return d;
  };
  // A FreeSurfer .annot (colour table version 2, big-endian): labels[v] = index into names / rgbs
  function writeAnnot(labels, names, rgbs) {
    const enc = new TextEncoder();
    const parts = [];
    const int = (x) => {
      const b = new Uint8Array(4);
      new DataView(b.buffer).setInt32(0, x, false);
      parts.push(b);
    };
    const text = (t) => {
      const b = enc.encode(`${t}\0`);
      int(b.length);
      parts.push(b);
    };
    const value = (k) => rgbs[k][0] + 256 * rgbs[k][1] + 65536 * rgbs[k][2];
    int(labels.length);
    for (let v = 0; v < labels.length; v++) {
      int(v);
      int(labels[v] >= 0 ? value(labels[v]) : 0);
    }
    int(1);
    int(-2);
    int(names.length);
    text("synthetic_ctab");
    int(names.length);
    for (let k = 0; k < names.length; k++) {
      int(k);
      text(names[k]);
      for (const c of rgbs[k]) int(c);
      int(0);
    }
    const total = parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(total);
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }
  async function openAs(name, bytes, role) {
    await openFiles([{ file: new File([bytes], name), role }], {});
    await settle();
  }
  // a pixel neighbourhood (2 px around client point x, y) of a slice view, in canvas pixels
  function viewPixels(v, x, y) {
    const r = v.ctx.canvas.getBoundingClientRect();
    const dpr = v.dpr || 1;
    const img = v.ctx.getImageData(Math.round((x - r.left) * dpr) - 2, Math.round((y - r.top) * dpr) - 2, 5, 5).data;
    const px = [];
    for (let q = 0; q < img.length; q += 4) px.push([img[q], img[q + 1], img[q + 2]]);
    return px;
  }
  const hexRGB = (h) => [1, 3, 5].map((o) => parseInt(h.slice(o, o + 2), 16));
  const near = (px, rgb, tol) => px.some((p) => Math.hypot(p[0] - rgb[0], p[1] - rgb[1], p[2] - rgb[2]) < tol);

  T.v50surf = async function () {
    if (typeof THREE === "undefined" || !threeRenderer) {
      expect(false, "the 3D view started (three.js and WebGL)");
      return;
    }
    switchFourthMode("3d");
    // ---------------------------------------------------------------------------------------------
    // 1. Roles in the Open dialog from the file name
    // ---------------------------------------------------------------------------------------------
    const roles = {
      "lh.white": "surface",
      "rh.pial.surf.gii": "surface",
      "lh.sphere.reg": "surface",
      "brain.obj": "surface",
      "lh.curv": "overlay",
      "lh.aparc.annot": "overlay",
      "lh.thickness.shape.gii": "overlay",
      "T1.mgz": "volume",
      "aseg.mgz": "labels",
      "lh.cortex.label": "skip",
    };
    const got = Object.keys(roles).map((n) => [n, guessRole(n)]);
    expect(got.every(([n, g]) => g === roles[n]), `Open dialog roles: ${got.map(([n, g]) => `${n} → ${g}`).join(", ")}`);

    // ---------------------------------------------------------------------------------------------
    // 2. One sphere in world mm, five files, the same place (plan 6.5: surfaces in mm, c_ras)
    // ---------------------------------------------------------------------------------------------
    const [B] = await openVols(["rB.nii.gz"]);
    while (surfUI.list.length) removeSurface(surfUI.list[0].id);
    const cW = m4Apply(B.A, [32, 35, 22]);
    const R = 12;
    const S = uvSphere(cW, R, 24, 48);
    const fileDims = B.meta.fileDims.slice(0, 3),
      fileA = B.meta.fileAffine;
    const info = surfVolumeInfoFromVolume(fileDims, fileA, "rB.nii.gz");
    const tkr = surfApplyMatrix(S.vertices, surfScannerToTkr(info));
    const shift = [10, -20, 5];
    const T4 = [
      [1, 0, 0, shift[0]],
      [0, 1, 0, shift[1]],
      [0, 0, 1, shift[2]],
      [0, 0, 0, 1],
    ];
    const stored = surfApplyMatrix(S.vertices, m4Inv(T4));
    const md = { VolGeomWidth: info.volume[0], VolGeomHeight: info.volume[1], VolGeomDepth: info.volume[2] };
    ["X", "Y", "Z"].forEach((a, n) => (md[`VolGeom${a}size`] = info.voxelsize[n]));
    ["x", "y", "z"].forEach((a, n) => ["R", "A", "S"].forEach((c, m) => (md[`VolGeom${a.toUpperCase()}_${c}`] = info[`${a}ras`][m])));
    ["R", "A", "S"].forEach((c, m) => (md[`VolGeomC_${c}`] = info.cras[m]));
    const files = [
      ["lh.test.white", surfWriteFreeSurfer(tkr, S.faces, { volumeInfo: info, createdBy: "v50surf" }), "footer"],
      ["lh.nofooter.pial", surfWriteFreeSurfer(surfApplyMatrix(S.vertices, m4Inv(surfTkrToScannerForVolume(fileDims, fileA))), S.faces, {}), "volume"],
      ["lh.test.surf.gii", giiWriteSurface(stored, S.faces, { transform: { matrix: T4, dataSpace: "NIFTI_XFORM_UNKNOWN", transformedSpace: "NIFTI_XFORM_SCANNER_ANAT" } }), "transform"],
      ["rh.fs.surf.gii", giiWriteSurface(tkr, S.faces, { pointsetMetadata: md }), "volgeom"],
      ["sphere.obj", surfWriteMniObj(S.vertices, S.faces), "stored"],
    ];
    for (const [name, bytes, kind] of files) {
      expect(guessRole(name) === "surface", `${name} is opened as a surface`);
      await openAs(name, bytes, "surface");
      const e = surfUI.list[surfUI.list.length - 1];
      const d = e ? maxDiff(e.vertices, S.vertices) : Infinity;
      const inScene = e && e.mesh && e.mesh.parent === surfaceMeshesGroup && maxDiff(e.mesh.geometry.attributes.position.array, e.vertices) === 0;
      expect(e && e.name === name && e.placement.kind === kind && d < 1e-3 && inScene, `${name}: placed by ${e && e.placement.text}; world mm within ${d.toExponential(1)} of the sphere (limit 1e-3), the same vertices in 3D`);
    }
    const eA = surfUI.list[0];
    expect(eA.colour === "#facc15" && surfUI.list[1].colour === "#ef4444", "white surfaces are yellow and pial surfaces red, as in freeview");

    // ---------------------------------------------------------------------------------------------
    // 3. Outlines on the slices: the cut lies on the sphere, in the slice, in the surface's colour
    // ---------------------------------------------------------------------------------------------
    const D = viewDims();
    const G = anchorToWorld();
    for (const s of [22, 24]) {
      const seg = surfOutlineSegments(eA, 2, s);
      let worst = 0,
        offPlane = 0;
      for (let q = 0; q < seg.length; q += 2) {
        const ijk = [seg[q], D[1] - 1 - seg[q + 1], s];
        const w = m4Apply(G, ijk);
        worst = Math.max(worst, Math.abs(Math.hypot(w[0] - cW[0], w[1] - cW[1], w[2] - cW[2]) - R));
        offPlane = Math.max(offPlane, Math.abs(m4Apply(m4Inv(G), w)[2] - s));
      }
      expect(seg.length >= 4 * 40 && worst < 0.08 && offPlane < 1e-4, `axial slice ${s}: ${seg.length / 4} outline segments, all ${worst.toFixed(3)} mm or less from the sphere (limit 0.08: chords) and in the slice`);
    }
    expect(surfOutlineSegments(eA, 2, 22 + 7).length === 0, "a slice 14 mm from the centre does not cut the sphere of radius 12 mm: no outline");
    surfUI.list.forEach((e) => setSurfaceOutline(e.id, e === eA));
    state.cursor = [32, 35, 24];
    cursorChanged();
    refreshAllViews();
    await settle();
    const vAx = views.find((v) => v.axis === 2);
    const m = computeViewMetrics(vAx);
    const seg24 = surfOutlineSegments(eA, 2, 24);
    const r = vAx.ctx.canvas.getBoundingClientRect();
    const mx = r.left + m.offsetX + ((seg24[0] + seg24[2]) / 2 + 0.5) * m.scaleX,
      my = r.top + m.offsetY + ((seg24[1] + seg24[3]) / 2 + 0.5) * m.scaleY;
    const yellow = hexRGB(eA.colour);
    const before = viewPixels(vAx, mx, my);
    setSurfaceOutline(eA.id, false);
    await settle();
    const after = viewPixels(vAx, mx, my);
    expect(near(before, yellow, 70) && !near(after, yellow, 70), `the axial view draws the outline in the surface's colour (${JSON.stringify(before[12])}) and not when Outline is off (${JSON.stringify(after[12])})`);
    setSurfaceOutline(eA.id, true);

    // ---------------------------------------------------------------------------------------------
    // 4. 3D: Fit shows the sphere; the point under the pointer is on it
    // ---------------------------------------------------------------------------------------------
    cam3DFit();
    await settle();
    const camPos = threeCamera.position.toArray();
    const toCam = [0, 1, 2].map((a) => camPos[a] - cW[a]);
    const L0 = Math.hypot(...toCam);
    const P = [0, 1, 2].map((a) => cW[a] + (R * toCam[a]) / L0);
    const [sx, sy] = toScreen(P);
    const hit = cam3DPointUnder(Math.round(sx), Math.round(sy)).toArray();
    const rHit = Math.hypot(hit[0] - cW[0], hit[1] - cW[1], hit[2] - cW[2]);
    expect(Math.abs(rHit - R) < 0.1 && Math.hypot(...hit.map((v, a) => v - P[a])) < 1.5, `3D: the point under the pointer is on the sphere (${rHit.toFixed(3)} mm from its centre)`);
    const box = scene3DBox();
    expect(box.min.x <= cW[0] - R + 1e-3 && box.max.z >= cW[2] + R - 1e-3, "Fit counts the surfaces in the scene box");

    // ---------------------------------------------------------------------------------------------
    // 5. Surface colours: curv (binary), thickness (hot), .annot (its colour table), wrong count refused
    // ---------------------------------------------------------------------------------------------
    const nV = S.vertices.length / 3;
    const zRel = new Float32Array(nV),
      xRel = new Float32Array(nV),
      top = new Int32Array(nV);
    for (let v = 0; v < nV; v++) {
      zRel[v] = S.vertices[3 * v + 2] - cW[2];
      xRel[v] = S.vertices[3 * v] - cW[0];
      top[v] = zRel[v] > 0 ? 0 : zRel[v] < -6 ? 1 : -1;
    }
    surfUI.selected = null;
    await openAs("lh.test.curv", surfWriteCurv(zRel, { nFaces: S.faces.length / 3 }), guessRole("lh.test.curv"));
    const eGii = surfUI.list[2];
    const col = (e, v) => Array.from(e.mesh.geometry.attributes.color.array.slice(3 * v, 3 * v + 3)).map((x) => +x.toFixed(2));
    expect(eGii.overlay && eGii.overlay.kind === "binary" && col(eGii, 0).join() === "0.35,0.35,0.35" && col(eGii, nV - 1).join() === "0.65,0.65,0.65",
      `lh.test.curv goes to the last lh. surface with ${nV} vertices (${eGii.name}): curvature > 0 dark (${col(eGii, 0)}), < 0 light (${col(eGii, nV - 1)})`);
    surfUI.selected = eA.id;
    await openAs("lh.test.thickness", surfWriteCurv(xRel, {}), "overlay");
    expect(eA.overlay && eA.overlay.kind === "scalar" && /hot/.test(eA.overlay.rangeText), `lh.test.thickness on the selected surface ${eA.name}: ${eA.overlay && eA.overlay.rangeText}`);
    await openSurfaceOverlayFile(new File([writeAnnot(top, ["top", "bottom"], [[255, 0, 0], [0, 0, 255]])], "lh.test.annot"), surfUI.list[4].id);
    const eObj = surfUI.list[4];
    const middle = 1 + 12 * 48; // a vertex of ring 13 (z = 12 cos 97.5° = −1.6 mm: below the equator, above −6 mm): no label
    expect(eObj.overlay && eObj.overlay.kind === "annot" && col(eObj, 0).join() === "1,0,0" && col(eObj, nV - 1).join() === "0,0,1" && col(eObj, middle).join() === "0.5,0.5,0.5",
      `.annot colours: top ${col(eObj, 0)}, bottom ${col(eObj, nV - 1)}, unlabelled gray (${eObj.overlay && eObj.overlay.rangeText})`);
    let refused = "";
    try {
      await openSurfaceOverlayFile(new File([surfWriteCurv(zRel.subarray(1), {})], "lh.short.curv"));
    } catch (err) {
      refused = err.message;
    }
    expect(/no open surface has that many vertices/.test(refused), `a curv file with one value too few is refused: "${refused.slice(0, 90)}…"`);

    // ---------------------------------------------------------------------------------------------
    // 6. Objects rows and ⋯ menu: placement (no footer), as stored, remove
    // ---------------------------------------------------------------------------------------------
    renderObjectDrawerList();
    const rows = document.querySelectorAll("#objectMeshList [data-surf-id]");
    const info1 = document.querySelector(`#objectMeshList [data-surf-id="${surfUI.list[1].id}"] [data-surf-info]`);
    expect(rows.length === 5 && info1 && /no footer: placed with the surface RAS of/.test(info1.textContent), `Objects lists the 5 surfaces; ${surfUI.list[1].name}: "${info1 && info1.textContent}"`);
    document.querySelector(`#objectMeshList [data-surf-id="${surfUI.list[3].id}"] [data-surf-menu]`).click();
    const menu = document.getElementById("ctxMenu");
    const menuText = menu.textContent;
    const asStored = [...menu.querySelectorAll("button")].find((b) => /as stored/.test(b.textContent));
    expect(/Outline on the slices/.test(menuText) && /Opacity/.test(menuText) && /Place: surface RAS \+ c_ras of the GIFTI's VolGeom/.test(menuText) && /Remove surface/.test(menuText) && !!asStored, "the ⋯ menu offers outline, opacity, colours, the placements and remove");
    asStored.click();
    await settle();
    const eFs = surfUI.list[3];
    expect(maxDiff(eFs.vertices, tkr) === 0 && maxDiff(eFs.vertices, S.vertices) > 1, `"as stored" shows the GIFTI's surface RAS coordinates unchanged (${maxDiff(eFs.vertices, S.vertices).toFixed(1)} mm from the world sphere)`);
    surfPlaceEntry(eFs, eFs.choices.find((c) => c.kind === "volgeom").M, { kind: "volgeom", text: "back" });
    expect(maxDiff(eFs.vertices, S.vertices) < 1e-3, "back to VolGeom: on the sphere again");
    const nBefore = surfaceMeshesGroup.children.length;
    removeSurface(surfUI.list[1].id);
    await settle();
    expect(surfaceMeshesGroup.children.length === nBefore - 1 && surfUI.list.length === 4 && document.querySelectorAll("#objectMeshList [data-surf-id]").length === 4, "Remove surface takes it out of 3D, the slices and Objects");
    while (surfUI.list.length) removeSurface(surfUI.list[0].id);

    // ---------------------------------------------------------------------------------------------
    // 7. FreeSurfer MGZ volumes (rB.mgz written by nibabel from rB.nii.gz)
    // ---------------------------------------------------------------------------------------------
    const mgzFile = await td("rB.mgz");
    const probe = await probeFile(mgzFile);
    expect(probe.kind === "mgh" && probe.dims && probe.dims.join() === B.dims.join() && probe.datatype === "MRI_SHORT", `the Open dialog reads the .mgz header: ${probe.dims && probe.dims.join(" × ")} ${probe.datatype}`);
    await openFiles([{ file: mgzFile, role: "volume", mode: "full" }], {});
    await settle();
    const M = layers[layers.length - 1];
    const dA = Math.max(...[0, 1, 2].flatMap((r) => [0, 1, 2, 3].map((c) => Math.abs(M.A[r][c] - B.A[r][c]))));
    let dV = M.data.length === B.data.length ? 0 : Infinity;
    for (let q = 0; q < M.data.length && dV < Infinity; q++) dV = Math.max(dV, Math.abs(M.data[q] - B.data[q]));
    expect(M !== B && M.dims.join() === B.dims.join() && dA < 1e-4 && dV === 0, `rB.mgz opens as rB.nii.gz: same grid (${M.dims.join(" × ")}, matrix within ${dA.toExponential(1)} mm) and the same voxel values (largest difference ${dV})`);
    expect(/MGZ/.test(M.meta.format), `the layer says it is a FreeSurfer MGZ ("${M.meta.format}")`);

    // ---------------------------------------------------------------------------------------------
    // 8. Label shadow on the 1D profile (plan 6.6): the stretches of the line inside the current
    //    label are shaded in its colour (bar along the top), they follow the label choice and the
    //    painting, and the "Label" button turns them off
    // ---------------------------------------------------------------------------------------------
    await openVols(["rB.nii.gz"]);
    await newSeg("prof_shadow");
    switchFourthMode("profile");
    setProfileAxis("X");
    const cj = 30,
      ck = 22;
    setCursor([40, cj, ck]);
    for (let i = 10; i <= 19; i++) labelVolume[idx3D(i, cj, ck)] = 2;
    for (let i = 25; i <= 27; i++) labelVolume[idx3D(i, cj, ck)] = 3;
    labelVolume[idx3D(15, cj + 1, ck)] = 3; // next line: must not count
    markLabelsDirty();
    chooseLabel(2, true);
    await settle();
    const pc = document.getElementById("canvasProfilePlot");
    expect(pc.dataset.labelShade === "10-19", `label 2 is shaded on samples ${pc.dataset.labelShade} of the left–right line (painted 10-19)`);
    const g = profileUI.geom;
    const dprP = pc.width / pc.clientWidth;
    const pxAt = (s, y) => {
      const x = g.left + (s / Math.max(1, g.DIM - 1)) * (g.right - g.left);
      const d = pc.getContext("2d").getImageData(Math.round(x * dprP), Math.round(y * dprP), 1, 1).data;
      return [d[0], d[1], d[2]];
    };
    const c2 = hexRGB(labelDef(2).color);
    const barIn = pxAt(15, g.top + 2),
      barOut = pxAt(40 + 8, g.top + 2);
    expect(near([barIn], c2, 40) && !near([barOut], c2, 40), `the bar along the top has label 2's colour inside the run (${barIn}) and not outside (${barOut}; label colour ${c2})`);
    chooseLabel(3, true);
    await settle();
    expect(pc.dataset.labelShade === "25-27", `after choosing label 3 the shade moves to ${pc.dataset.labelShade} (painted 25-27)`);
    labelVolume[idx3D(28, cj, ck)] = 3;
    markLabelsDirty([28, cj, ck, 28, cj, ck]);
    await settle();
    expect(pc.dataset.labelShade === "25-28", `painting voxel 28 extends the shade to ${pc.dataset.labelShade} without other action`);
    toggleProfileShadow();
    await settle();
    const offState = pc.dataset.labelShade;
    toggleProfileShadow();
    await settle();
    expect(offState === "off" && pc.dataset.labelShade === "25-28" && document.getElementById("btnProfShadow").getAttribute("aria-pressed") === "true", `the Label button turns the shade off ("${offState}") and on again ("${pc.dataset.labelShade}")`);
    expect(profileLabelRuns([0, 2, 2, 0, 2], 2).join(" ") === "1,2 4,4" && profileLabelRuns(null, 2).length === 0, "profileLabelRuns finds the runs [[1, 2], [4, 4]] in [0, 2, 2, 0, 2]");
    switchFourthMode("3d");
  };

  // #ui50c=<view>: states for the 5.0c screenshots (shots50c.sh), all on the synthetic rB volume
  //   mesh    Display, a segmentation with three labels and their smooth surfaces in 3D
  //   surf    Display, a bumpy "white" and a larger "pial" sphere (FreeSurfer files with footer):
  //           outlines on the slices, curvature colours on the white surface in 3D, the pial at 40 %
  //   profile Display, the intensity profile with the shadow of the current label
  //   steps   Register, the Steps list (T.ui50c_steps in tests_v50c.js)
  T.ui50c = async (view) => {
    window.downloadBlob = () => {};
    window.confirm = () => true;
    dpSettings.viewGrid = "auto";
    if (view === "steps") return T.ui50c_steps();
    const [B] = await openVols(["rB.nii.gz"]);
    if (view === "mesh" || view === "profile") {
      await newSeg("demo_labels");
      labelVolume.fill(0);
      paintSphere(1, [24, 34, 22], 9);
      for (let k = 14; k <= 30; k++) for (let j = 26; j <= 44; j++) for (let i = 38; i <= 50; i++) labelVolume[idx3D(i, j, k)] = 2;
      paintSphere(3, [44, 35, 22], 4);
      labelCountsStale = true;
      markViewsDirty();
      state.cursor = [30, 35, 22];
      cursorChanged([0, 1, 2]);
      if (view === "mesh") {
        switchFourthMode("3d");
        for (const id of [1, 2, 3]) await buildLabelSurface(id, { smooth: 1 });
        cam3DFit();
        return settle();
      }
      chooseLabel(2, true);
      switchFourthMode("profile");
      setProfileAxis("X");
      return settle();
    }
    if (view === "surf") {
      while (surfUI.list.length) removeSurface(surfUI.list[0].id);
      const cW = m4Apply(B.A, [32, 35, 22]);
      const info = surfVolumeInfoFromVolume(B.meta.fileDims.slice(0, 3), B.meta.fileAffine, "rB.nii.gz");
      const toTkr = surfScannerToTkr(info);
      const bumpy = (R, amp) => {
        const S = uvSphere(cW, R, 48, 96);
        const bump = new Float32Array(S.vertices.length / 3);
        for (let n = 0; n < bump.length; n++) {
          const d = [0, 1, 2].map((a) => S.vertices[3 * n + a] - cW[a]);
          const r = Math.hypot(...d) || 1;
          const th = Math.acos(d[2] / r),
            ph = Math.atan2(d[1], d[0]);
          bump[n] = Math.sin(5 * th) * Math.cos(6 * ph);
          for (let a = 0; a < 3; a++) S.vertices[3 * n + a] = cW[a] + (d[a] / r) * R * (1 + amp * bump[n]);
        }
        return { S, bump };
      };
      const white = bumpy(13, 0.08),
        pial = bumpy(17, 0.05);
      await openAs("lh.white", surfWriteFreeSurfer(surfApplyMatrix(white.S.vertices, toTkr), white.S.faces, { volumeInfo: info, createdBy: "ui50c" }), "surface");
      await openAs("lh.pial", surfWriteFreeSurfer(surfApplyMatrix(pial.S.vertices, toTkr), pial.S.faces, { volumeInfo: info, createdBy: "ui50c" }), "surface");
      const curv = Float32Array.from(white.bump, (b) => -b);
      await openSurfaceOverlayFile(new File([surfWriteCurv(curv, {})], "lh.curv"), surfUI.list[0].id);
      setSurfaceOpacity(surfUI.list[1].id, 0.4);
      state.cursor = [32, 35, 22];
      cursorChanged([0, 1, 2]);
      switchFourthMode("3d");
      cam3DFit();
      return settle();
    }
  };

  function paintSphereCount(id) {
    let n = 0;
    for (let q = 0; q < labelVolume.length; q++) if (labelVolume[q] === id) n++;
    return n;
  }
})();
