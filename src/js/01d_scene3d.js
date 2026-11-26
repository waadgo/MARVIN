      /*************************************************************************
       * 9. THREE.JS 3D VIEWPORT (LABEL SURFACES, SURFACE FILES, SLICE PLANES, TAGS)
       *************************************************************************/
      // Since 5.0c the scene is in world millimetres (plan 6.1): a point the status bar shows at
      // (x, y, z) mm is at (x, y, z) in 3D, so surface files (FreeSurfer, GIFTI, MNI .obj) can be placed
      // and a volume with unequal or oblique voxels is drawn true to size. Two kinds of groups:
      //   - labelMeshesGroup and slicePlanesGroup hold geometry in voxel numbers of the segmentation grid
      //     (the view-grid volume, NX × NY × NZ). Their group matrix is that grid's voxel → world matrix,
      //     scene3DVoxelToWorld(), kept up to date by sync3DSceneFrame() before each 3D frame;
      //   - tagSpheresGroup and surfaceMeshesGroup hold geometry already in world millimetres.
      // The camera (cam3D below) turns around a target point; its distance limits and near plane follow
      // the size of the scene, so it can come close to a mesh without cutting it (plan 6.2, item 13).
      let threeScene, threeCamera, threeRenderer;
      let slicePlanesGroup,
        labelMeshesGroup,
        tagSpheresGroup,
        surfaceMeshesGroup;
      let autoRotate3D = false;
      const extractedLabelMeshes = new Map(); // labelID -> { mesh, visible, wireframe }
      const CAM3D_FOV = 42; // vertical field of view of the 3D camera (degrees)

      function initThree3DViewport() {
        const host = document.getElementById("threeCanvasHost");
        if (!host) return;

        threeScene = new THREE.Scene();
        threeScene.background = new THREE.Color(0x05070a);

        // near / far are set by cam3DApply from the scene size and the camera distance
        threeCamera = new THREE.PerspectiveCamera(CAM3D_FOV, 1, 1, 1000);
        threeCamera.up.set(0, 0, 1);

        threeRenderer = new THREE.WebGLRenderer({ antialias: true });
        threeRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        host.appendChild(threeRenderer.domElement);

        // Lighting: an ambient term, a light that moves with the camera (so the side looked at is lit
        // whatever the orbit), and a weak blue fill from a fixed direction
        const ambLight = new THREE.AmbientLight(0xffffff, 0.5);
        threeScene.add(ambLight);
        const headLight = new THREE.DirectionalLight(0xffffff, 0.75);
        headLight.position.set(0.3, 0.6, 1); // in camera coordinates: above, right of and behind the eye
        threeCamera.add(headLight);
        threeScene.add(threeCamera); // the camera is in the scene so its light is used
        const fillLight = new THREE.DirectionalLight(0x38bdf8, 0.3);
        fillLight.position.set(-70, 80, -50);
        threeScene.add(fillLight);

        // Groups (see the header of this section for their coordinates)
        slicePlanesGroup = new THREE.Group();
        labelMeshesGroup = new THREE.Group();
        tagSpheresGroup = new THREE.Group();
        surfaceMeshesGroup = new THREE.Group();
        for (const g of [slicePlanesGroup, labelMeshesGroup]) g.matrixAutoUpdate = false;
        threeScene.add(slicePlanesGroup, labelMeshesGroup, tagSpheresGroup, surfaceMeshesGroup);

        // 1. The three slice planes as wire rectangles (geometry made by build3DSlicePlanes)
        const planeColours = [0xf43f5e, 0x10b981, 0x38bdf8];
        for (const colour of planeColours) {
          const mat = new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity: 0.45 });
          slicePlanesGroup.add(new THREE.LineLoop(new THREE.BufferGeometry(), mat));
        }
        build3DSlicePlanes();

        // 2. Surfaces of the demo labels 1 and 2 (smooth, made in the worker)
        buildLabelSurface(1, { quiet: true });
        buildLabelSurface(2, { quiet: true });
        rebuild3DTagMarkers();
        renderObjectDrawerList();

        // 3. Orbit, pan and zoom with the mouse or the fingers
        bindThreeOrbitAndRaycast(threeRenderer.domElement);

        start3DLoop(host);
      }

      // Voxel (i, j, k) of the segmentation grid → world mm, as a 4 × 4 matrix (rows). It agrees with
      // the status bar: with the automatic Display grid, segmentation voxels are where the moved
      // view-grid volume puts them (T · A); otherwise they are the shown grid's voxels (anchorToWorld).
      function scene3DVoxelToWorld() {
        if (anchorLayer && viewGrid && viewGrid.auto) return m4Mul(anchorLayer.T, anchorLayer.A);
        if (anchorLayer || (state.volumeMeta && state.volumeMeta.affine4x4)) return anchorToWorld();
        // no file and no phantom header: centred voxels of VOXEL_STEP_MM, as voxelToWorldMM does
        return [
          [VOXEL_STEP_MM, 0, 0, (-NX / 2) * VOXEL_STEP_MM],
          [0, VOXEL_STEP_MM, 0, (-NY / 2) * VOXEL_STEP_MM],
          [0, 0, VOXEL_STEP_MM, (-NZ / 2) * VOXEL_STEP_MM],
          [0, 0, 0, 1],
        ];
      }
      function m4ToThree(m) {
        return new THREE.Matrix4().set(...m[0], ...m[1], ...m[2], ...m[3]);
      }
      // Smallest voxel side of the segmentation grid (mm): the camera may come this close to a point
      function scene3DVoxelStep() {
        return Math.min(...axisLengths(scene3DVoxelToWorld()));
      }

      // Wire rectangles of the three slice planes, in voxel numbers of the segmentation grid: plane a
      // lies at voxel 0 of axis a (moved along it by update3DSlicePlanes) and covers the whole grid
      // on the other two axes, out to the outer voxel faces (−0.5 … N − 0.5).
      function build3DSlicePlanes() {
        if (!slicePlanesGroup || slicePlanesGroup.children.length !== 3) return;
        const lo = -0.5,
          hi = [NX - 0.5, NY - 0.5, NZ - 0.5];
        const corners = [
          [[0, lo, lo], [0, hi[1], lo], [0, hi[1], hi[2]], [0, lo, hi[2]]],
          [[lo, 0, lo], [hi[0], 0, lo], [hi[0], 0, hi[2]], [lo, 0, hi[2]]],
          [[lo, lo, 0], [hi[0], lo, 0], [hi[0], hi[1], 0], [lo, hi[1], 0]],
        ];
        slicePlanesGroup.children.forEach((line, a) => {
          line.geometry.dispose();
          line.geometry = new THREE.BufferGeometry().setFromPoints(corners[a].map((c) => new THREE.Vector3(...c)));
        });
      }

      // Called before every 3D frame: puts the voxel → world matrix on the voxel groups when it changed
      // (a new scan, a transform of the view-grid volume, the automatic Display grid switching).
      let scene3DMatrixKey = "";
      function sync3DSceneFrame() {
        if (!labelMeshesGroup) return;
        const m = scene3DVoxelToWorld();
        const key = `${NX},${NY},${NZ}:` + m.map((r) => r.map((v) => v.toFixed(6)).join(",")).join(";");
        if (key === scene3DMatrixKey) return;
        const firstTime = !scene3DMatrixKey;
        scene3DMatrixKey = key;
        const matrix = m4ToThree(m);
        for (const g of [labelMeshesGroup, slicePlanesGroup]) {
          g.matrix.copy(matrix);
          g.matrixWorldNeedsUpdate = true;
        }
        rebuild3DTagMarkers(); // their size follows the scene size
        cam3DLimits();
        if (firstTime || !cam3D.target) cam3DFit();
        else cam3DApply();
      }

      /*************************************************************************
       * 9B. 3D CAMERA: orbit, pan, zoom towards the pointer, Fit (plan 6.2, item 13)
       *************************************************************************/
      // Mouse: left drag turns the scene, right drag (or Ctrl / ⌘ + left drag, or the middle button)
      // pans, the wheel zooms towards the point under the pointer. Touch: one finger turns, two fingers
      // pan and pinch to zoom (towards the point between them). Fit (button) shows the whole scene.
      // Limits (scene radius R = half the diagonal of the scene box):
      //   closest distance  min(0.02 R, one voxel side), so the camera can come within a voxel of a mesh;
      //   farthest distance 5 R (or 1.5 × the Fit distance in a very narrow view);
      //   near plane        2 % of the camera distance, so nothing in front of the target is cut.
      const cam3D = {
        target: null, // THREE.Vector3: the point the camera looks at and turns around (world mm)
        dist: 300, // camera–target distance (mm)
        theta: -1.1, // angle around +z (radians)
        phi: 1.05, // angle from +z (radians), kept within 0.15 … π − 0.15
        R: 150, // scene radius (mm)
        centre: null, // THREE.Vector3: centre of the scene box (world mm)
        minDist: 1,
        maxDist: 750,
        moved: false, // panned or zoomed since the last Fit (a resized view is fitted again only if not)
      };

      // Box of everything there is to show, in world mm: the segmentation grid (out to its outer
      // voxel faces) and the shown surface files.
      function scene3DBox() {
        const box = new THREE.Box3();
        const m = scene3DVoxelToWorld();
        for (const i of [-0.5, NX - 0.5])
          for (const j of [-0.5, NY - 0.5])
            for (const k of [-0.5, NZ - 0.5]) box.expandByPoint(new THREE.Vector3(...m4Apply(m, [i, j, k])));
        if (surfaceMeshesGroup)
          for (const obj of surfaceMeshesGroup.children) {
            if (!obj.visible || !obj.geometry) continue;
            if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
            box.union(obj.geometry.boundingBox.clone().applyMatrix4(obj.matrixWorld));
          }
        return box;
      }
      function cam3DLimits() {
        const box = scene3DBox();
        cam3D.centre = box.getCenter(new THREE.Vector3());
        cam3D.R = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1e-3);
        cam3D.minDist = Math.min(0.02 * cam3D.R, scene3DVoxelStep());
        cam3D.maxDist = Math.max(5 * cam3D.R, 1.5 * cam3DFitDistance());
      }
      // Distance at which a sphere of radius R fills the narrower side of the view
      function cam3DFitDistance() {
        const aspect = threeCamera && threeCamera.aspect > 0 ? threeCamera.aspect : 1;
        const halfV = THREE.MathUtils.degToRad(CAM3D_FOV / 2);
        const halfH = Math.atan(Math.tan(halfV) * aspect);
        return (1.05 * cam3D.R) / Math.sin(Math.min(halfV, halfH));
      }
      // Places the camera from target, distance and the two angles; sets near and far planes
      function cam3DApply() {
        if (!threeCamera || !cam3D.target) return;
        cam3D.dist = Math.max(cam3D.minDist, Math.min(cam3D.maxDist, cam3D.dist));
        const s = Math.sin(cam3D.phi);
        threeCamera.position.set(
          cam3D.target.x + cam3D.dist * s * Math.cos(cam3D.theta),
          cam3D.target.y + cam3D.dist * s * Math.sin(cam3D.theta),
          cam3D.target.z + cam3D.dist * Math.cos(cam3D.phi),
        );
        threeCamera.up.set(0, 0, 1);
        threeCamera.lookAt(cam3D.target);
        // far: past the far side of the scene seen from where the camera is (it may have panned away)
        const toCentre = cam3D.centre ? threeCamera.position.distanceTo(cam3D.centre) : cam3D.dist;
        threeCamera.near = Math.max(0.02 * cam3D.dist, 1e-6 * cam3D.R);
        threeCamera.far = toCentre + 2.5 * cam3D.R;
        threeCamera.updateProjectionMatrix();
        threeCamera.updateMatrixWorld();
        request3D();
      }
      // Fit: the whole scene in view, seen from the same direction
      function cam3DFit() {
        if (!threeCamera) return;
        cam3DLimits();
        cam3D.target = cam3D.centre.clone();
        cam3D.dist = cam3DFitDistance();
        cam3D.moved = false;
        cam3DApply();
      }
      function cam3DRotate(dxPx, dyPx) {
        cam3D.theta -= dxPx * 0.01;
        cam3D.phi = Math.max(0.15, Math.min(Math.PI - 0.15, cam3D.phi - dyPx * 0.01));
        cam3DApply();
      }
      // Size in mm of one screen pixel at the target's depth
      function cam3DMMPerPixel() {
        const h = threeRenderer ? threeRenderer.domElement.clientHeight || 1 : 1;
        return (2 * cam3D.dist * Math.tan(THREE.MathUtils.degToRad(CAM3D_FOV / 2))) / h;
      }
      // Pan: the scene follows the pointer (dx, dy in screen pixels, y down)
      function cam3DPan(dxPx, dyPx) {
        if (!cam3D.target) return;
        const e = threeCamera.matrixWorld.elements; // columns: camera right, up, back
        const right = new THREE.Vector3(e[0], e[1], e[2]),
          up = new THREE.Vector3(e[4], e[5], e[6]);
        const s = cam3DMMPerPixel();
        cam3D.target.addScaledVector(right, -dxPx * s).addScaledVector(up, dyPx * s);
        cam3D.moved = true;
        cam3DApply();
      }

      // The world point under a screen position: the nearest shown label surface (found by walking the
      // ray through the segmentation voxels, which is fast even for meshes of millions of faces), the
      // nearest shown surface file (three.js ray casting), or else the point of the plane through the
      // target facing the camera. Returns a THREE.Vector3.
      function cam3DPointUnder(clientX, clientY) {
        const el = threeRenderer.domElement;
        const r = el.getBoundingClientRect();
        const ndc = new THREE.Vector2(((clientX - r.left) / Math.max(r.width, 1)) * 2 - 1, -((clientY - r.top) / Math.max(r.height, 1)) * 2 + 1);
        const ray = new THREE.Raycaster();
        ray.setFromCamera(ndc, threeCamera);
        let best = null;
        const lab = cam3DLabelHit(ray.ray);
        if (lab) best = lab;
        if (surfaceMeshesGroup) {
          const shown = surfaceMeshesGroup.children.filter((o) => o.visible);
          const hits = shown.length ? ray.intersectObjects(shown, false) : [];
          if (hits.length && (!best || hits[0].distance < best.distance)) best = { point: hits[0].point, distance: hits[0].distance };
        }
        if (best) return best.point.clone();
        const dir = new THREE.Vector3();
        threeCamera.getWorldDirection(dir);
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(dir, cam3D.target);
        const p = new THREE.Vector3();
        return ray.ray.intersectPlane(plane, p) ? p : cam3D.target.clone();
      }
      // Ray (world mm) against the voxels of the labels whose surface is shown (3D DDA, Amanatides & Woo):
      // { point, distance } of the first such voxel's entry face, or null.
      function cam3DLabelHit(ray) {
        const shownLabels = new Set();
        for (const [id, item] of extractedLabelMeshes) if (item.mesh && item.mesh.visible) shownLabels.add(id);
        if (!shownLabels.size || !labelVolume) return null;
        const inv = m4Inv(scene3DVoxelToWorld());
        const o = m4Apply(inv, [ray.origin.x, ray.origin.y, ray.origin.z]);
        // the direction is a vector: only the 3 × 3 part applies. A world distance t along the ray is
        // the same t along this voxel-space direction (the map is linear).
        const d = [0, 1, 2].map((r) => inv[r][0] * ray.direction.x + inv[r][1] * ray.direction.y + inv[r][2] * ray.direction.z);
        // cells: voxel n covers [n − 0.5, n + 0.5); shift by 0.5 so that the cell is floor(x)
        const p0 = o.map((v) => v + 0.5);
        const dims = [NX, NY, NZ];
        let t0 = 0,
          t1 = Infinity;
        for (let a = 0; a < 3; a++) {
          if (Math.abs(d[a]) < 1e-12) {
            if (p0[a] < 0 || p0[a] > dims[a]) return null;
            continue;
          }
          let ta = (0 - p0[a]) / d[a],
            tb = (dims[a] - p0[a]) / d[a];
          if (ta > tb) [ta, tb] = [tb, ta];
          t0 = Math.max(t0, ta);
          t1 = Math.min(t1, tb);
        }
        if (t0 > t1) return null;
        const t = t0 + 1e-9;
        const cell = [0, 1, 2].map((a) => Math.min(dims[a] - 1, Math.max(0, Math.floor(p0[a] + t * d[a]))));
        const stepA = d.map((v) => (v > 0 ? 1 : -1));
        const tDelta = d.map((v) => (Math.abs(v) < 1e-12 ? Infinity : 1 / Math.abs(v)));
        const tMax = [0, 1, 2].map((a) => {
          if (Math.abs(d[a]) < 1e-12) return Infinity;
          const edge = d[a] > 0 ? cell[a] + 1 : cell[a];
          return (edge - p0[a]) / d[a];
        });
        let tEnter = t0;
        for (let n = 0; n < NX + NY + NZ + 3; n++) {
          if (shownLabels.has(labelVolume[(cell[2] * NY + cell[1]) * NX + cell[0]])) {
            const point = new THREE.Vector3(...m4Apply(scene3DVoxelToWorld(), [0, 1, 2].map((a) => o[a] + tEnter * d[a])));
            return { point, distance: tEnter };
          }
          const a = tMax[0] < tMax[1] ? (tMax[0] < tMax[2] ? 0 : 2) : tMax[1] < tMax[2] ? 1 : 2;
          tEnter = tMax[a];
          if (tEnter > t1) return null;
          cell[a] += stepA[a];
          if (cell[a] < 0 || cell[a] >= dims[a]) return null;
          tMax[a] += tDelta[a];
        }
        return null;
      }
      // Zoom by `factor` (< 1 closer) towards the point under (clientX, clientY): that point stays under
      // the pointer. `point` may be given (a pinch reuses the point found when it started).
      function cam3DZoomAt(clientX, clientY, factor, point) {
        if (!cam3D.target) return;
        const P = point || cam3DPointUnder(clientX, clientY);
        const newDist = Math.max(cam3D.minDist, Math.min(cam3D.maxDist, cam3D.dist * factor));
        const f = newDist / cam3D.dist;
        if (Math.abs(f - 1) < 1e-12) return P;
        // camera and target both move towards P by the same ratio: the direction of view and the
        // line from the camera through P stay the same, so P stays at the same screen position
        cam3D.target.sub(P).multiplyScalar(f).add(P);
        cam3D.dist = newDist;
        cam3D.moved = true;
        cam3DApply();
        return P;
      }
      // For tests and the status: where the camera is and its limits
      function cam3DState() {
        if (!threeCamera || !cam3D.target) return null;
        return {
          target: cam3D.target.toArray(),
          position: threeCamera.position.toArray(),
          dist: cam3D.dist,
          R: cam3D.R,
          minDist: cam3D.minDist,
          maxDist: cam3D.maxDist,
          near: threeCamera.near,
          far: threeCamera.far,
        };
      }

      function bindThreeOrbitAndRaycast(domElem) {
        const pointers = new Map(); // pointerId -> { x, y } (screen pixels) of the pointers down
        let mode = null; // "rotate" | "pan" | "pinch"
        let pinch = null; // { d, mx, my, point }: finger distance, midpoint and the zoom point
        let wheelPoint = null; // { x, y, at, point }: the zoom point of a burst of wheel events
        domElem.style.touchAction = "none"; // the page must not scroll or zoom while the fingers act here

        const pinchState = () => {
          const [a, b] = [...pointers.values()];
          return { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
        };
        domElem.addEventListener("pointerdown", (e) => {
          try {
            domElem.setPointerCapture(e.pointerId); // moves outside the view still count
          } catch (err) {} // (a pointer the browser no longer knows cannot be captured)
          pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (pointers.size === 2) {
            mode = "pinch";
            pinch = pinchState();
            pinch.point = cam3DPointUnder(pinch.mx, pinch.my);
          } else if (pointers.size === 1) {
            mode = e.button === 2 || e.button === 1 || (e.button === 0 && (e.ctrlKey || e.metaKey)) ? "pan" : "rotate";
          }
        });
        domElem.addEventListener("pointermove", (e) => {
          const p = pointers.get(e.pointerId);
          if (!p) return;
          const dx = e.clientX - p.x,
            dy = e.clientY - p.y;
          p.x = e.clientX;
          p.y = e.clientY;
          if (mode === "pinch" && pointers.size >= 2) {
            const now = pinchState();
            cam3DPan(now.mx - pinch.mx, now.my - pinch.my);
            if (now.d > 1 && pinch.d > 1) cam3DZoomAt(now.mx, now.my, pinch.d / now.d, pinch.point);
            pinch.d = now.d;
            pinch.mx = now.mx;
            pinch.my = now.my;
          } else if (mode === "pan") cam3DPan(dx, dy);
          else if (mode === "rotate") cam3DRotate(dx, dy);
        });
        const up = (e) => {
          pointers.delete(e.pointerId);
          // lifting one of two fingers goes on turning with the other; lifting the last one ends
          mode = pointers.size === 1 && mode === "pinch" ? "rotate" : pointers.size ? mode : null;
        };
        for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) domElem.addEventListener(type, up);
        // the right button pans here, so the browser's menu does not open
        domElem.addEventListener("contextmenu", (e) => e.preventDefault());
        domElem.addEventListener(
          "wheel",
          (e) => {
            e.preventDefault();
            const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
            const factor = Math.max(0.5, Math.min(2, Math.exp(dy * 0.002)));
            // one ray per burst of wheel events: the point found first stays under the pointer while
            // zooming, so it can be reused as long as the pointer does not move
            const now = performance.now();
            const same = wheelPoint && Math.hypot(e.clientX - wheelPoint.x, e.clientY - wheelPoint.y) < 4 && now - wheelPoint.at < 500;
            const point = cam3DZoomAt(e.clientX, e.clientY, factor, same ? wheelPoint.point : null);
            wheelPoint = point ? { x: e.clientX, y: e.clientY, at: now, point } : null;
          },
          { passive: false },
        );
      }

      // Tag points as small spheres at their world position; the size follows the scene size
      function rebuild3DTagMarkers() {
        if (!tagSpheresGroup) return;
        while (tagSpheresGroup.children.length > 0) {
          const old = tagSpheresGroup.children[0];
          tagSpheresGroup.remove(old);
          old.geometry.dispose();
          old.material.dispose();
        }
        const radius = Math.max(0.6 * scene3DVoxelStep(), 0.012 * cam3D.R);
        state.tagMarkers.forEach((m) => {
          const sGeo = new THREE.SphereGeometry(radius, 12, 12);
          const sMat = new THREE.MeshBasicMaterial({
            color: new THREE.Color(m.color),
          });
          const sp = new THREE.Mesh(sGeo, sMat);
          sp.position.set(...voxelToWorldMM(m.ijk[0], m.ijk[1], m.ijk[2]));
          tagSpheresGroup.add(sp);
        });
        request3D();
      }
