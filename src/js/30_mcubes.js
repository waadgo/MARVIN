      /*************************************************************************
       * 30. MARCHING CUBES: smooth, closed label surfaces, built in a background worker
       *************************************************************************/
      // Pure functions, no DOM, no THREE.js. They turn one label of a label volume into an indexed
      // triangle mesh of the surface at the half level of the label's 0/1 mask (optionally after a
      // light Gaussian smoothing of that mask), and measure the mesh. They replace the blocky voxel
      // faces of buildLabelBinIsosurface (10_boot.js).
      //
      // Pipeline (mcLabelMesh does all of it; the app does step 1 on the main thread and steps 2-5
      // in the worker of mcWorkerSource):
      //   1. mcExtractMask    labels → 0/1 mask of the label's bounding box (optionally s× coarser),
      //                       with a border of zeros so that the surface always closes
      //   2. mcSmoothMask     optional separable Gaussian of the mask (sigma in mask voxels)
      //   3. mcMarchingCubes  surface where the field crosses the level 0.5 (inside: field > 0.5)
      //   4. positions moved from mask voxels to full-volume voxels: p = origin + step · u
      //   5. mcNormals, mcMeshStats  unit vertex normals; closed?, volume, area, Euler number
      // When the mesh has more than maxTriangles triangles, steps 2-5 are redone on a 2×, 3×, ...
      // coarser mask (mcCoarsenMask), up to a step of MC_MAX_STEP full voxels (as the old builder did).
      //
      // Conventions
      // - Volumes are typed arrays of NX·NY·NZ values, dims = [NX, NY, NZ], index
      //   n = (k·NY + j)·NX + i (i fastest). The centre of voxel (i, j, k) is the point (i, j, k).
      // - Mesh positions are continuous voxel-index coordinates (x = i, y = j, z = k) of the FULL
      //   volume, not millimetres: the app maps them with its voxel-to-world matrix M. A volume in
      //   voxels times |det M| (the 3×3 part) is the volume in mm³. Normals are in the same voxel
      //   space; under a non-uniform or sheared M they map with the inverse transpose of M's 3×3 part
      //   (THREE.js does this itself when M is the mesh's matrix), or are recomputed with mcNormals
      //   from the world positions.
      // - Triangles are counter-clockwise seen from outside the label (THREE.js front faces), so the
      //   normals point out of the label and the signed volume is positive.
      // - Ambiguous cube faces (two inside corners on one diagonal, two outside on the other): the
      //   inside corners are kept apart. So label voxels that touch only along an edge or at a corner
      //   get separate surfaces: the label is treated as 6-connected (face neighbours only), its
      //   outside as 18-connected. skimage.measure.marching_cubes(method="lorensen") does the same.
      //
      // Why every mesh is closed. The case table (256 cases = which of a cube's 8 corners are inside)
      // is not typed in: mcBuildCaseTable builds it once at start-up from three rules:
      //   a. on each cube face the surface's segments depend only on that face's 4 corners (the face
      //      rule above), so the two cubes that share a face draw the same segments on it: no cracks;
      //   b. each segment is directed (the inside corners on its right, seen from outside the cube),
      //      so a cube's segments join into closed loops, and two cubes that share a segment run it in
      //      opposite directions: one consistent orientation;
      //   c. each loop is cut into triangles by diagonals that never join two vertices on the same
      //      cube face (the neighbour across that face could make the same diagonal, and that edge
      //      would then belong to 4 triangles); of the allowed triangulations whose every triangle
      //      faces outward (vertices at the edge midpoints; see mcTriangulateLoop) the one with the
      //      smallest area is taken.
      // So every mesh edge is either a face segment (in one triangle of each of the 2 cubes sharing
      // the face) or a diagonal inside one cube (in 2 of its triangles): exactly 2 triangles.
      // Vertices: one per crossed grid edge (an edge whose two ends lie on different sides of the
      // level), at the linearly interpolated crossing, shared by the 4 cubes around that edge.
      //
      // Worker (the app is one file, so the worker is made from text):
      //   const url = URL.createObjectURL(new Blob([mcWorkerSource()], { type: "text/javascript" }));
      //   const worker = new Worker(url);
      //   const m = mcExtractMask(labels, dims, labelId, { smooth });
      //   worker.postMessage({ id, mask: m.mask, dims: m.dims, origin: m.origin, step: m.step, smooth,
      //                        level: 0.5, maxTriangles, coarsen: m.coarsen }, [m.mask.buffer]);
      //   request { id: any value, returned unchanged; mask: Uint8Array of 0/1 (its buffer is
      //             transferred, so it is empty afterwards on the main thread); dims, origin, step: as
      //             returned by mcExtractMask; smooth (sigma, mask voxels, default 0); level (default
      //             0.5); maxTriangles (optional, default no limit); coarsen ("majority" | "any") }
      //   reply   { id, ok: true, positions: Float32Array (x, y, z per vertex, full-volume voxels),
      //             normals: Float32Array (unit, per vertex), indices: Uint32Array (3 per triangle),
      //             stats (see mcMeshFromMask), error: null }  — the three buffers are transferred
      //        or { id, ok: false, positions: null, normals: null, indices: null, stats: null,
      //             error: "message in plain words" }
      //
      // Limits: positions are Float32 (about 3e-5 voxel at 500 voxels from the origin); labels are
      // compared with === (integer label values); sigma is in mask voxels (coarse voxels when
      // coarsened); NaN field values count as outside (the pipeline never makes them). Memory: 1 byte
      // per mask voxel, plus 8 bytes per voxel while smoothing, plus the mesh (24 bytes per vertex for
      // positions and normals, 12 bytes per triangle) and its temporary growth buffers.

      // Cube corners: offset [dx, dy, dz] of corner c from the cube's first voxel (x, y, z).
      // Bit c of a cube's case number is 1 when corner c is inside (numbering of Bourke 1994).
      const MC_CORNERS = [
        [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0],
        [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1],
      ];
      // Cube edges: [first corner, second corner]. The second corner is one voxel further along the
      // edge's axis, so a crossing is always interpolated from the edge's lower end. Edges 0-3 lie in
      // the cube's layer z, 4-7 in the layer z + 1, 8-11 run from z to z + 1 (Bourke's numbering).
      const MC_EDGES = [
        [0, 1], [1, 2], [3, 2], [0, 3],
        [4, 5], [5, 6], [7, 6], [4, 7],
        [0, 4], [1, 5], [2, 6], [3, 7],
      ];
      // Cube faces: their 4 corners, counter-clockwise seen from OUTSIDE the cube (mcBuildCaseTable
      // checks this: the turn of the first three corners points away from the cube's centre).
      const MC_FACES = [
        [0, 3, 2, 1], // z = 0
        [4, 5, 6, 7], // z = 1
        [0, 1, 5, 4], // y = 0
        [3, 7, 6, 2], // y = 1
        [0, 4, 7, 3], // x = 0
        [1, 2, 6, 5], // x = 1
      ];
      // Table entries per case: at most 5 triangles × 3 edge numbers, then -1 (checked when built)
      const MC_TRIANGLE_SLOTS = 16;
      // Coarsest step (full voxels per mask voxel) when maxTriangles forces coarsening (old builder: 16)
      const MC_MAX_STEP = 16;
      // Gaussian smoothing: the kernel reaches ceil(MC_SMOOTH_TRUNCATE · sigma) voxels each way
      const MC_SMOOTH_TRUNCATE = 3;
      // Largest smoothing sigma accepted (mask voxels); more would not be "light" and costs a lot
      const MC_MAX_SMOOTH = 4;

      // ---------- the case table ----------
      // The edge (0-11) that joins two corners of the cube; throws when they are not joined by one.
      function mcEdgeBetween(cornerA, cornerB) {
        for (let e = 0; e < 12; e++) {
          const ends = MC_EDGES[e];
          if ((ends[0] === cornerA && ends[1] === cornerB) || (ends[0] === cornerB && ends[1] === cornerA)) return e;
        }
        throw new Error(`mcEdgeBetween: corners ${cornerA} and ${cornerB} share no cube edge`);
      }

      // Triangles that fill one loop of edge numbers (a closed polygon on the cube's surface, in the
      // direction that makes its triangles counter-clockwise seen from outside the label).
      //   loop        array of n ≥ 3 edge numbers, in loop order
      //   edgeFaces   edgeFaces[e] = the 2 face numbers that contain edge e
      //   midpoints   midpoints[e] = [x, y, z] of edge e's midpoint (cube units)
      //   outward     [x, y, z]: the loop's outward direction, the sum over its edges of the vector from
      //               the edge's inside corner to its outside corner
      // Returns an array of [edgeA, edgeB, edgeC] triangles (n − 2 of them), each in loop order, so
      // each keeps the loop's orientation. Rule c of the header: a diagonal may join loop vertices i
      // and j only when their edges share no cube face, and every triangle must face outward: its
      // normal (b − a) × (c − a) has a positive dot product with `outward`. The second condition only
      // matters for the 24 cases with a 7-vertex loop (5 inside corners around a bent outside part):
      // there the least-area filling has 2 triangles standing edge-on (normal ⟂ outward), which tilt
      // the vertex normals; with it, every table triangle is within about 75° of its loop's outward
      // direction (cosine ≥ 0.258, the same as skimage's Lorensen table). Midpoint coordinates are
      // multiples of 1/2, so the dot product is exact and the test "> 0" has no rounding issue.
      // Among the allowed triangulations the one with the smallest total area is chosen by dynamic
      // programming over the polygon (the classic optimal polygon triangulation): best[i][j] =
      // smallest area of the sub-polygon i, i+1, ..., j. Throws when no allowed triangulation exists
      // (does not happen for the face rule used here; the throw makes a wrong table impossible to miss).
      function mcTriangulateLoop(loop, edgeFaces, midpoints, outward) {
        const n = loop.length;
        if (n < 3) throw new Error(`mcTriangulateLoop: a loop of ${n} edges cannot be filled`);
        // allowed(i, j): the chord between loop vertices i < j may be a triangle side
        function allowed(i, j) {
          // neighbours on the loop (also the closing pair 0, n − 1) are joined by a face segment
          if (j === i + 1 || (i === 0 && j === n - 1)) return true;
          const facesI = edgeFaces[loop[i]];
          const facesJ = edgeFaces[loop[j]];
          for (const f of facesI) if (facesJ.includes(f)) return false;
          return true;
        }
        // area of the triangle (i, k, j), or Infinity when it does not face outward (never chosen)
        function triangleArea(i, k, j) {
          const a = midpoints[loop[i]],
            b = midpoints[loop[k]],
            c = midpoints[loop[j]];
          const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
          const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
          const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
          const facing = cross[0] * outward[0] + cross[1] * outward[1] + cross[2] * outward[2];
          if (!(facing > 0)) return Infinity;
          return 0.5 * Math.hypot(cross[0], cross[1], cross[2]);
        }
        // best[i·n + j] = smallest area of the polygon i..j closed by the chord (i, j);
        // split[i·n + j] = the apex k of the triangle (i, k, j) that sits on that chord
        const best = new Float64Array(n * n).fill(Infinity);
        const split = new Int32Array(n * n).fill(-1);
        for (let i = 0; i + 1 < n; i++) best[i * n + i + 1] = 0;
        for (let gap = 2; gap < n; gap++) {
          for (let i = 0; i + gap < n; i++) {
            const j = i + gap;
            if (!allowed(i, j)) continue;
            for (let k = i + 1; k < j; k++) {
              if (!allowed(i, k) || !allowed(k, j)) continue;
              const area = best[i * n + k] + best[k * n + j] + triangleArea(i, k, j);
              // strictly smaller by more than rounding: ties keep the smallest k (deterministic)
              if (area < best[i * n + j] - 1e-12) {
                best[i * n + j] = area;
                split[i * n + j] = k;
              }
            }
          }
        }
        if (!(best[n - 1] < Infinity)) throw new Error(`mcTriangulateLoop: loop [${loop}] has no outward-facing triangulation without same-face diagonals`);
        // Read the triangles back with an explicit stack of chords (i, j) still to be filled
        const triangles = [];
        const pending = [[0, n - 1]];
        while (pending.length > 0) {
          const chord = pending.pop();
          const i = chord[0],
            j = chord[1];
          if (j - i < 2) continue;
          const k = split[i * n + j];
          triangles.push([loop[i], loop[k], loop[j]]);
          pending.push([i, k]);
          pending.push([k, j]);
        }
        return triangles;
      }

      // Build the marching-cubes table from MC_CORNERS, MC_EDGES and MC_FACES (rules a-c of the
      // header). Returns the object kept as MC_TABLE (typed arrays only, so that mcWorkerSource can
      // write it into the worker's text):
      //   triangles  Int8Array(256 · 16): for case c, entries c·16 ... c·16 + 3·counts[c] − 1 are the
      //              edge numbers of its triangles, 3 per triangle; the rest is -1
      //   counts     Uint8Array(256): number of triangles of each case (0 for cases 0 and 255)
      //   edgeLower, edgeUpper  Uint8Array(12): the corners at the two ends of each edge
      //   edgeAxis   Uint8Array(12): 0 (x), 1 (y) or 2 (z), the direction of each edge
      //   edgeDx, edgeDy, edgeDz  Uint8Array(12): offset of each edge's lower end from the cube's first voxel
      //   edgeSlot   Uint8Array(12): which vertex cache of mcMarchingCubes holds the edge's vertex:
      //              0 x-edges of layer z, 1 x-edges of layer z + 1, 2 y-edges of layer z,
      //              3 y-edges of layer z + 1, 4 z-edges between the two layers
      //   cornerDx, cornerDy, cornerDz  Uint8Array(8): MC_CORNERS split by axis
      //   loopHistogram  Uint8Array(13): how many loops of each length the 256 cases hold (a summary)
      // Throws when a rule cannot be met (a face listed clockwise, an edge without its two faces,
      // a loop without an allowed triangulation, more triangles than MC_TRIANGLE_SLOTS allows).
      function mcBuildCaseTable() {
        // ---------- 1. edges: ends, axis, offsets, cache slot, midpoint ----------
        const edgeLower = new Uint8Array(12),
          edgeUpper = new Uint8Array(12),
          edgeAxis = new Uint8Array(12),
          edgeDx = new Uint8Array(12),
          edgeDy = new Uint8Array(12),
          edgeDz = new Uint8Array(12),
          edgeSlot = new Uint8Array(12);
        const midpoints = [];
        for (let e = 0; e < 12; e++) {
          const lower = MC_CORNERS[MC_EDGES[e][0]];
          const upper = MC_CORNERS[MC_EDGES[e][1]];
          // the two ends differ in exactly one coordinate, by +1 (lower end first)
          let axis = -1;
          for (let a = 0; a < 3; a++) {
            const difference = upper[a] - lower[a];
            if (difference === 1 && axis === -1) axis = a;
            else if (difference !== 0) throw new Error(`mcBuildCaseTable: edge ${e} is not one voxel long in +x, +y or +z`);
          }
          if (axis === -1) throw new Error(`mcBuildCaseTable: edge ${e} has two equal ends`);
          edgeLower[e] = MC_EDGES[e][0];
          edgeUpper[e] = MC_EDGES[e][1];
          edgeAxis[e] = axis;
          edgeDx[e] = lower[0];
          edgeDy[e] = lower[1];
          edgeDz[e] = lower[2];
          // x-edges: slot 0 (layer z) or 1 (layer z + 1); y-edges: 2 or 3; z-edges: 4
          edgeSlot[e] = axis === 2 ? 4 : 2 * axis + lower[2];
          const midpoint = lower.slice();
          midpoint[axis] += 0.5;
          midpoints.push(midpoint);
        }

        // ---------- 2. faces: counter-clockwise from outside, and the two faces of each edge ----------
        const edgeFaces = [];
        for (let e = 0; e < 12; e++) edgeFaces.push([]);
        for (let f = 0; f < 6; f++) {
          const face = MC_FACES[f];
          const p0 = MC_CORNERS[face[0]],
            p1 = MC_CORNERS[face[1]],
            p2 = MC_CORNERS[face[2]];
          // turn (p1 − p0) × (p2 − p1) must point from the cube's centre to the face's centre
          const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
          const v = [p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]];
          const turn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
          const outward = [0, 0, 0];
          for (const corner of face) for (let a = 0; a < 3; a++) outward[a] += MC_CORNERS[corner][a] / 4 - 0.125;
          if (!(turn[0] * outward[0] + turn[1] * outward[1] + turn[2] * outward[2] > 0))
            throw new Error(`mcBuildCaseTable: face ${f} is not counter-clockwise seen from outside`);
          for (let r = 0; r < 4; r++) edgeFaces[mcEdgeBetween(face[r], face[(r + 1) % 4])].push(f);
        }
        for (let e = 0; e < 12; e++) if (edgeFaces[e].length !== 2) throw new Error(`mcBuildCaseTable: edge ${e} is not on exactly 2 faces`);

        // ---------- 3. the 256 cases ----------
        const triangles = new Int8Array(256 * MC_TRIANGLE_SLOTS).fill(-1);
        const counts = new Uint8Array(256);
        const loopHistogram = new Uint8Array(13);
        for (let cubeCase = 0; cubeCase < 256; cubeCase++) {
          const inside = [];
          for (let c = 0; c < 8; c++) inside.push((cubeCase >> c) & 1);

          // 3a. face segments (rules a and b). Walk each face's corners counter-clockwise from
          // outside; a run of consecutive inside corners is entered across one edge and left across
          // another, and its segment goes from the entry edge to the exit edge (the inside corners
          // are then on the segment's right, seen from outside). An ambiguous face (in, out, in, out)
          // has two runs of one corner each: two segments, the inside corners kept apart.
          // next[e] = the edge that follows edge e on its loop (-1: edge e is not crossed).
          const next = new Int8Array(12).fill(-1);
          for (let f = 0; f < 6; f++) {
            const face = MC_FACES[f];
            for (let r = 0; r < 4; r++) {
              const corner = face[r];
              const previous = face[(r + 3) % 4];
              if (!inside[corner] || inside[previous]) continue; // a run starts only at an inside corner after an outside one
              const entryEdge = mcEdgeBetween(previous, corner);
              // last inside corner of the run (stops at the latest at r + 2, as `previous` is outside)
              let last = r;
              while (inside[face[(last + 1) % 4]]) last = (last + 1) % 4;
              const exitEdge = mcEdgeBetween(face[last], face[(last + 1) % 4]);
              if (next[entryEdge] !== -1) throw new Error(`mcBuildCaseTable: case ${cubeCase}, edge ${entryEdge} entered twice`);
              next[entryEdge] = exitEdge;
            }
          }

          // 3b. every crossed edge (one end inside, one outside) is on exactly one loop, and no other edge
          const reached = new Uint8Array(12);
          for (let e = 0; e < 12; e++) {
            if (next[e] !== -1) reached[next[e]]++;
          }
          for (let e = 0; e < 12; e++) {
            const crossed = inside[edgeLower[e]] !== inside[edgeUpper[e]];
            const linked = next[e] !== -1 && reached[e] === 1;
            const unused = next[e] === -1 && reached[e] === 0;
            if (crossed ? !linked : !unused) throw new Error(`mcBuildCaseTable: case ${cubeCase}, edge ${e} is not on exactly one loop`);
          }

          // 3c. follow next[] to list the loops, each starting at its smallest edge number
          const visited = new Uint8Array(12);
          const caseTriangles = [];
          for (let start = 0; start < 12; start++) {
            if (next[start] === -1 || visited[start]) continue;
            const loop = [];
            let edge = start;
            while (!visited[edge]) {
              visited[edge] = 1;
              loop.push(edge);
              edge = next[edge];
            }
            if (edge !== start) throw new Error(`mcBuildCaseTable: case ${cubeCase}, a loop does not close`);
            loopHistogram[loop.length]++;
            // 3d. triangles of the loop (rule c). The loop's outward direction: for each of its edges
            // the vector from the inside corner to the outside corner (+ edge direction when the lower
            // end is inside, − otherwise), summed.
            const outward = [0, 0, 0];
            for (const e of loop) {
              const sign = inside[edgeLower[e]] ? 1 : -1;
              for (let axis = 0; axis < 3; axis++) outward[axis] += sign * (MC_CORNERS[edgeUpper[e]][axis] - MC_CORNERS[edgeLower[e]][axis]);
            }
            for (const triangle of mcTriangulateLoop(loop, edgeFaces, midpoints, outward)) caseTriangles.push(triangle);
          }
          if (3 * caseTriangles.length >= MC_TRIANGLE_SLOTS) throw new Error(`mcBuildCaseTable: case ${cubeCase} has ${caseTriangles.length} triangles`);
          counts[cubeCase] = caseTriangles.length;
          for (let t = 0; t < caseTriangles.length; t++)
            for (let c = 0; c < 3; c++) triangles[cubeCase * MC_TRIANGLE_SLOTS + 3 * t + c] = caseTriangles[t][c];
        }

        const cornerDx = new Uint8Array(8),
          cornerDy = new Uint8Array(8),
          cornerDz = new Uint8Array(8);
        for (let c = 0; c < 8; c++) {
          cornerDx[c] = MC_CORNERS[c][0];
          cornerDy[c] = MC_CORNERS[c][1];
          cornerDz[c] = MC_CORNERS[c][2];
        }
        return { triangles, counts, edgeLower, edgeUpper, edgeAxis, edgeDx, edgeDy, edgeDz, edgeSlot, cornerDx, cornerDy, cornerDz, loopHistogram };
      }
      // Built once when the page starts (well under 10 ms)
      const MC_TABLE = mcBuildCaseTable();

      // ---------- small helpers ----------
      // Throws unless dims = [w, h, d] (non-negative integers) and values.length = w·h·d.
      // `what` names the array in the message.
      function mcCheckGrid(values, dims, what) {
        if (!Array.isArray(dims) || dims.length !== 3) throw new Error(`${what}: dims must be [NX, NY, NZ]`);
        for (const size of dims) if (!Number.isInteger(size) || size < 0) throw new Error(`${what}: dims must be whole numbers ≥ 0, got [${dims}]`);
        if (!values || typeof values.length !== "number") throw new Error(`${what}: no array given`);
        const expected = dims[0] * dims[1] * dims[2];
        if (values.length !== expected) throw new Error(`${what}: ${values.length} values for dims [${dims}] (${expected} expected)`);
      }

      // A Float32Array (or Uint32Array) with at least `minimumLength` elements: the same array when
      // it is long enough, else a copy in one twice (or more) as long. Used to grow the mesh arrays.
      function mcGrowFloat32(array, minimumLength) {
        if (array.length >= minimumLength) return array;
        let length = Math.max(array.length * 2, 1024);
        while (length < minimumLength) length *= 2;
        const bigger = new Float32Array(length);
        bigger.set(array);
        return bigger;
      }
      function mcGrowUint32(array, minimumLength) {
        if (array.length >= minimumLength) return array;
        let length = Math.max(array.length * 2, 1024);
        while (length < minimumLength) length *= 2;
        const bigger = new Uint32Array(length);
        bigger.set(array);
        return bigger;
      }

      // Zero voxels around the mask for a smoothing sigma: 1, plus the Gaussian kernel's reach.
      // With this border the outermost mask layer stays exactly 0 after smoothing, so the surface
      // closes even where the label touches the edge of the volume.
      function mcPadFor(smooth) {
        if (smooth > 0) return 1 + Math.ceil(MC_SMOOTH_TRUNCATE * smooth);
        return 1;
      }

      // ---------- 1. the label's mask ----------
      // Bounding box [i0, j0, k0, i1, j1, k1] (inclusive voxel indices) of the voxels equal to
      // matchValue, or null when there are none. One pass over the volume.
      function mcBoundingBoxOf(values, dims, matchValue) {
        const w = dims[0],
          h = dims[1],
          d = dims[2];
        let i0 = w,
          j0 = h,
          k0 = d,
          i1 = -1,
          j1 = -1,
          k1 = -1;
        let n = 0;
        for (let k = 0; k < d; k++) {
          for (let j = 0; j < h; j++) {
            for (let i = 0; i < w; i++, n++) {
              if (values[n] !== matchValue) continue;
              if (i < i0) i0 = i;
              if (i > i1) i1 = i;
              if (j < j0) j0 = j;
              if (j > j1) j1 = j;
              if (k < k0) k0 = k;
              if (k > k1) k1 = k;
            }
          }
        }
        if (i1 < 0) return null;
        return [i0, j0, k0, i1, j1, k1];
      }

      // The 0/1 mask of the voxels equal to matchValue inside `box`, in blocks of step³ voxels, with
      // `pad` zero voxels on every side. Block (a, b, c) holds the voxels
      //   i0 + a·step ... i0 + a·step + step − 1 (and the same for j, k); blocks at the high end of the
      // box may stick out of it. A block is inside when
      //   rule "majority": at least half of its step³ voxels are matching (2·count ≥ step³; voxels of
      //                    a block that lie outside the box count as not matching), or
      //   rule "any":      at least one voxel is matching.
      // Returns { mask: Uint8Array, dims: [w, h, d] of the mask, count: matching voxels in the box,
      // insideCount: mask voxels set to 1 }.
      function mcBlockMask(values, dims, box, matchValue, step, rule, pad) {
        const nx = dims[0],
          ny = dims[1];
        const i0 = box[0],
          j0 = box[1],
          k0 = box[2],
          i1 = box[3],
          j1 = box[4],
          k1 = box[5];
        // blocks per axis (the last one may be partial), then the padded mask size
        const blocksX = Math.ceil((i1 - i0 + 1) / step),
          blocksY = Math.ceil((j1 - j0 + 1) / step),
          blocksZ = Math.ceil((k1 - k0 + 1) / step);
        const w = blocksX + 2 * pad,
          h = blocksY + 2 * pad,
          d = blocksZ + 2 * pad;
        const mask = new Uint8Array(w * h * d);
        let count = 0,
          insideCount = 0;
        if (step === 1) {
          // one voxel per block: copy the matching voxels straight into the mask
          for (let k = k0; k <= k1; k++) {
            for (let j = j0; j <= j1; j++) {
              const sourceRow = (k * ny + j) * nx;
              const maskRow = ((k - k0 + pad) * h + (j - j0 + pad)) * w + pad - i0;
              for (let i = i0; i <= i1; i++) {
                if (values[sourceRow + i] !== matchValue) continue;
                mask[maskRow + i] = 1;
                count++;
              }
            }
          }
          insideCount = count;
        } else {
          // count the matching voxels of each block (at most 16³ = 4096, fits a Uint16Array)
          const blockCounts = new Uint16Array(blocksX * blocksY * blocksZ);
          // blockOfI[i − i0] = block column of voxel column i (saves a division per voxel)
          const blockOfI = new Int32Array(i1 - i0 + 1);
          for (let i = i0; i <= i1; i++) blockOfI[i - i0] = Math.floor((i - i0) / step);
          for (let k = k0; k <= k1; k++) {
            const blockZ = Math.floor((k - k0) / step);
            for (let j = j0; j <= j1; j++) {
              const blockRow = (blockZ * blocksY + Math.floor((j - j0) / step)) * blocksX;
              const sourceRow = (k * ny + j) * nx;
              for (let i = i0; i <= i1; i++) {
                if (values[sourceRow + i] !== matchValue) continue;
                blockCounts[blockRow + blockOfI[i - i0]]++;
                count++;
              }
            }
          }
          const blockVolume = step * step * step;
          let b = 0;
          for (let c = 0; c < blocksZ; c++) {
            for (let r = 0; r < blocksY; r++) {
              const maskRow = ((c + pad) * h + (r + pad)) * w + pad;
              for (let a = 0; a < blocksX; a++, b++) {
                const inside = rule === "any" ? blockCounts[b] >= 1 : 2 * blockCounts[b] >= blockVolume;
                if (!inside) continue;
                mask[maskRow + a] = 1;
                insideCount++;
              }
            }
          }
        }
        return { mask, dims: [w, h, d], count, insideCount };
      }

      // Checked copy of the options shared by mcExtractMask and mcMeshFromMask (throws on bad values).
      function mcCheckSmooth(smooth) {
        const sigma = smooth == null ? 0 : smooth;
        if (typeof sigma !== "number" || !(sigma >= 0 && sigma <= MC_MAX_SMOOTH))
          throw new Error(`smoothing sigma must be a number from 0 to ${MC_MAX_SMOOTH} voxels, got ${smooth}`);
        return sigma;
      }
      function mcCheckRule(coarsen) {
        const rule = coarsen == null ? "majority" : coarsen;
        if (rule !== "majority" && rule !== "any") throw new Error(`coarsen must be "majority" or "any", got ${coarsen}`);
        return rule;
      }

      // The mask of one label, ready for the surface (main thread, fast).
      //   labels   typed array of NX·NY·NZ label values (any numeric type), index (k·NY + j)·NX + i
      //   dims     [NX, NY, NZ]
      //   labelId  the label value (compared with ===)
      //   opts     { bbox: [i0, j0, k0, i1, j1, k1] inclusive (default: the label's own box; label
      //              voxels outside a given box are ignored),
      //              step: whole number 1..MC_MAX_STEP of full voxels per mask voxel (default 1),
      //              coarsen: "majority" (default) or "any", the block rule of mcBlockMask (when
      //              "majority" leaves nothing of a label that has voxels, "any" is used instead),
      //              smooth: the sigma that will be used (sets the zero border, default 0),
      //              pad: zero border in mask voxels (default mcPadFor(smooth)) }
      // Returns { mask: Uint8Array of 0/1, dims: [w, h, d], origin: [i, j, k] full-volume voxel
      //   coordinates of mask voxel 0 (mask voxel u is at origin + step·u; with step > 1 that is the
      //   centre of its block, so origin can be fractional), step, count: label voxels in the box,
      //   insideCount: mask voxels set, bbox (null when the label is absent), pad, coarsen: the rule
      //   used }. An absent label gives count 0, an empty mask and dims [0, 0, 0].
      function mcExtractMask(labels, dims, labelId, opts) {
        const options = opts || {};
        mcCheckGrid(labels, dims, "mcExtractMask: labels");
        if (typeof labelId !== "number" || Number.isNaN(labelId)) throw new Error("mcExtractMask: labelId must be a number");
        const step = options.step == null ? 1 : options.step;
        if (!Number.isInteger(step) || step < 1 || step > MC_MAX_STEP) throw new Error(`mcExtractMask: step must be a whole number from 1 to ${MC_MAX_STEP}`);
        const smooth = mcCheckSmooth(options.smooth);
        let rule = mcCheckRule(options.coarsen);
        const pad = options.pad == null ? mcPadFor(smooth) : options.pad;
        if (!Number.isInteger(pad) || pad < 1) throw new Error("mcExtractMask: pad must be a whole number ≥ 1");

        // 1. the box: given (checked against the volume) or found
        let box = null;
        if (options.bbox) {
          const b = options.bbox;
          if (!Array.isArray(b) || b.length !== 6 || !b.every(Number.isInteger)) throw new Error("mcExtractMask: bbox must be 6 whole numbers [i0, j0, k0, i1, j1, k1]");
          for (let a = 0; a < 3; a++)
            if (b[a] < 0 || b[a] > b[a + 3] || b[a + 3] >= dims[a]) throw new Error(`mcExtractMask: bbox [${b}] is not inside the volume [${dims}]`);
          box = b.slice();
        } else box = mcBoundingBoxOf(labels, dims, labelId);
        const empty = { mask: new Uint8Array(0), dims: [0, 0, 0], origin: [0, 0, 0], step, count: 0, insideCount: 0, bbox: box, pad, coarsen: rule };
        if (!box) return empty;

        // 2. the mask (with the "any" rule when "majority" leaves nothing of a present label)
        let blocks = mcBlockMask(labels, dims, box, labelId, step, rule, pad);
        if (blocks.count > 0 && blocks.insideCount === 0 && rule === "majority") {
          rule = "any";
          blocks = mcBlockMask(labels, dims, box, labelId, step, rule, pad);
        }
        if (blocks.count === 0) return empty;

        // 3. where mask voxel 0 is: block 0 is centred at i0 + (step − 1)/2, and pad blocks lie before it
        const origin = [0, 1, 2].map((a) => box[a] + (step - 1) / 2 - pad * step);
        return { mask: blocks.mask, dims: blocks.dims, origin, step, count: blocks.count, insideCount: blocks.insideCount, bbox: box, pad, coarsen: rule };
      }

      // The same mask `factor` times coarser (used by mcMeshFromMask when there are too many triangles).
      //   mask, dims, origin, step  a mask as returned by mcExtractMask (values 0/1)
      //   factor   whole number ≥ 2: mask voxels per new voxel along each axis
      //   opts     { coarsen: "majority" | "any" (default "majority", falls back to "any" like
      //              mcExtractMask), pad: zero border of the new mask (default 1) }
      // The blocks start at the first voxel of the mask's non-zero box, so coarsening a step-1 mask by
      // f gives the same mask and origin as mcExtractMask with step f on the label's own box.
      // Returns { mask, dims, origin, step: step·factor, insideCount, pad, coarsen } (an empty mask
      // with dims [0, 0, 0] when the input has no 1).
      function mcCoarsenMask(mask, dims, origin, step, factor, opts) {
        const options = opts || {};
        mcCheckGrid(mask, dims, "mcCoarsenMask: mask");
        if (!Number.isInteger(factor) || factor < 1) throw new Error("mcCoarsenMask: factor must be a whole number ≥ 1");
        let rule = mcCheckRule(options.coarsen);
        const pad = options.pad == null ? 1 : options.pad;
        const box = mcBoundingBoxOf(mask, dims, 1);
        if (!box) return { mask: new Uint8Array(0), dims: [0, 0, 0], origin: [0, 0, 0], step: step * factor, insideCount: 0, pad, coarsen: rule };
        let blocks = mcBlockMask(mask, dims, box, 1, factor, rule, pad);
        if (blocks.insideCount === 0 && rule === "majority") {
          rule = "any";
          blocks = mcBlockMask(mask, dims, box, 1, factor, rule, pad);
        }
        // new voxel 0 of the blocks is centred on mask voxel box[a] + (factor − 1)/2
        const newOrigin = [0, 1, 2].map((a) => origin[a] + (box[a] + (factor - 1) / 2 - pad * factor) * step);
        return { mask: blocks.mask, dims: blocks.dims, origin: newOrigin, step: step * factor, insideCount: blocks.insideCount, pad, coarsen: rule };
      }

      // ---------- 2. light smoothing ----------
      // Normalised 1-D Gaussian weights exp(−x² / (2σ²)) for x = −R ... R, R = ceil(3σ), summing to 1.
      // (The same kernel as scipy.ndimage.gaussian_filter with radius=R.)
      function mcGaussianKernel(sigma) {
        const radius = Math.ceil(MC_SMOOTH_TRUNCATE * sigma);
        const kernel = new Float64Array(2 * radius + 1);
        let sum = 0;
        for (let x = -radius; x <= radius; x++) {
          const weight = Math.exp((-x * x) / (2 * sigma * sigma));
          kernel[x + radius] = weight;
          sum += weight;
        }
        for (let x = 0; x < kernel.length; x++) kernel[x] /= sum;
        return kernel;
      }

      // One pass of the separable Gaussian: target = source convolved with `kernel` along `axis`
      // (0 = x/i, 1 = y/j, 2 = z/k). Values beyond the grid count as 0 (scipy mode="constant").
      function mcBlurAxis(source, target, dims, axis, kernel) {
        const w = dims[0],
          h = dims[1],
          d = dims[2];
        const radius = (kernel.length - 1) / 2;
        // distance in the flat array between two neighbours along the axis
        const stride = axis === 0 ? 1 : axis === 1 ? w : w * h;
        const length = dims[axis];
        let n = 0;
        for (let z = 0; z < d; z++) {
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++, n++) {
              const position = axis === 0 ? x : axis === 1 ? y : z;
              // kernel taps that stay inside the grid
              const first = Math.max(-radius, -position);
              const last = Math.min(radius, length - 1 - position);
              let sum = 0;
              for (let t = first; t <= last; t++) sum += kernel[t + radius] * source[n + t * stride];
              target[n] = sum;
            }
          }
        }
      }

      // Separable Gaussian of a 0/1 mask (sigma in mask voxels, 0 = no smoothing: a plain copy).
      //   mask   Uint8Array (or any numeric array) of w·h·d values, dims [w, h, d]
      // Returns a Float32Array of the same size, values in 0 ... 1. Light smoothing (sigma 0.5-1)
      // rounds the voxel steps and moves the 0.5 surface inwards by about sigma² / radius on a
      // sphere (curvature), so the volume stays within about 1 % for labels of radius ≥ 20 voxels.
      function mcSmoothMask(mask, dims, sigma) {
        mcCheckGrid(mask, dims, "mcSmoothMask: mask");
        const s = mcCheckSmooth(sigma);
        const first = Float32Array.from(mask);
        if (s === 0) return first;
        const kernel = mcGaussianKernel(s);
        const second = new Float32Array(first.length);
        mcBlurAxis(first, second, dims, 0, kernel);
        mcBlurAxis(second, first, dims, 1, kernel);
        mcBlurAxis(first, second, dims, 2, kernel);
        return second;
      }

      // ---------- 3. marching cubes ----------
      // Iso-surface of a scalar field where it crosses `level`: an indexed, closed triangle mesh.
      //   field  typed array of w·h·d numbers, index (z·h + y)·w + x, dims [w, h, d]; a voxel is
      //          inside when field > level (strictly)
      //   level  finite number
      // Each cube of 8 neighbouring voxels (x..x+1, y..y+1, z..z+1) gets its case number (bit c = corner
      // c inside) and the triangles of MC_TABLE for that case. A triangle corner is a crossed edge: its
      // vertex lies at x + t along the edge, t = (level − f(lower end)) / (f(upper end) − f(lower end)),
      // and is made only once: the 4 cubes around a grid edge find it in a cache (index per edge, -1 =
      // not made yet). The caches hold one z-layer of x-edges and of y-edges for the cube layer's
      // bottom (z) and top (z + 1), and the z-edges between them; after each layer of cubes the top
      // caches become the bottom ones.
      // Returns { positions: Float32Array (x, y, z per vertex, in field voxel coordinates),
      //   indices: Uint32Array (3 per triangle, counter-clockwise seen from outside), vertexCount,
      //   triangleCount }. Inside voxels on the outermost layer of the field leave the surface open
      //   there (like skimage); mcMeshFromMask pads its masks so this never happens.
      function mcMarchingCubes(field, dims, level) {
        mcCheckGrid(field, dims, "mcMarchingCubes: field");
        if (typeof level !== "number" || !Number.isFinite(level)) throw new Error("mcMarchingCubes: the level must be a finite number");
        const table = MC_TABLE;
        const w = dims[0],
          h = dims[1],
          d = dims[2];
        let positions = new Float32Array(3 * 4096);
        let indices = new Uint32Array(3 * 8192);
        let vertexCount = 0,
          indexCount = 0;
        if (w >= 2 && h >= 2 && d >= 2) {
          const layer = w * h;
          // where corner c's value sits in the flat field, from the cube's first voxel
          const cornerOffset = new Int32Array(8);
          for (let c = 0; c < 8; c++) cornerOffset[c] = table.cornerDx[c] + table.cornerDy[c] * w + table.cornerDz[c] * layer;
          // vertex caches by slot (see MC_TABLE.edgeSlot): x-edges z, x-edges z+1, y-edges z, y-edges z+1, z-edges
          const caches = [];
          for (let slot = 0; slot < 5; slot++) caches.push(new Int32Array(layer).fill(-1));
          const values = new Float64Array(8);
          for (let z = 0; z + 1 < d; z++) {
            for (let y = 0; y + 1 < h; y++) {
              for (let x = 0; x + 1 < w; x++) {
                const firstVoxel = (z * h + y) * w + x;
                // case number: bit c set when corner c is inside
                let cubeCase = 0;
                for (let c = 0; c < 8; c++) {
                  const value = field[firstVoxel + cornerOffset[c]];
                  values[c] = value;
                  if (value > level) cubeCase |= 1 << c;
                }
                if (cubeCase === 0 || cubeCase === 255) continue; // all outside or all inside: no surface here
                // room for this cube's triangles (≤ 5) and new vertices (≤ 12)
                if (indexCount + 15 > indices.length) indices = mcGrowUint32(indices, indexCount + 15);
                if (3 * (vertexCount + 12) > positions.length) positions = mcGrowFloat32(positions, 3 * (vertexCount + 12));
                const tableStart = cubeCase * MC_TRIANGLE_SLOTS;
                const entries = 3 * table.counts[cubeCase];
                for (let entry = 0; entry < entries; entry++) {
                  const edge = table.triangles[tableStart + entry];
                  const cache = caches[table.edgeSlot[edge]];
                  const cacheIndex = (y + table.edgeDy[edge]) * w + x + table.edgeDx[edge];
                  let vertex = cache[cacheIndex];
                  if (vertex < 0) {
                    // first cube to use this grid edge: interpolate the crossing from the lower end
                    const lowerValue = values[table.edgeLower[edge]];
                    const upperValue = values[table.edgeUpper[edge]];
                    const t = (level - lowerValue) / (upperValue - lowerValue);
                    let px = x + table.edgeDx[edge],
                      py = y + table.edgeDy[edge],
                      pz = z + table.edgeDz[edge];
                    const axis = table.edgeAxis[edge];
                    if (axis === 0) px += t;
                    else if (axis === 1) py += t;
                    else pz += t;
                    positions[3 * vertexCount] = px;
                    positions[3 * vertexCount + 1] = py;
                    positions[3 * vertexCount + 2] = pz;
                    vertex = vertexCount;
                    cache[cacheIndex] = vertex;
                    vertexCount++;
                  }
                  indices[indexCount] = vertex;
                  indexCount++;
                }
              }
            }
            // next layer of cubes: this layer's top edges are its bottom edges; the rest starts empty
            const oldBottomX = caches[0];
            caches[0] = caches[1];
            caches[1] = oldBottomX.fill(-1);
            const oldBottomY = caches[2];
            caches[2] = caches[3];
            caches[3] = oldBottomY.fill(-1);
            caches[4].fill(-1);
          }
        }
        // exact-length copies (their buffers can be transferred without the unused growth room)
        return {
          positions: positions.slice(0, 3 * vertexCount),
          indices: indices.slice(0, indexCount),
          vertexCount,
          triangleCount: indexCount / 3,
        };
      }

      // ---------- 4. normals and measurements ----------
      // Unit vertex normals: the sum of the face normals of the triangles around each vertex, each
      // weighted by its triangle's area ((b − a) × (c − a) has length 2·area and points outwards for a
      // counter-clockwise triangle), then normalised. Area weighting needs no field and is the usual
      // choice for display; on the binary masks of labels a field gradient would be blocky.
      //   positions  Float32Array (3 per vertex), indices  Uint32Array (3 per triangle)
      // Returns a Float32Array like positions. A vertex used only by zero-area triangles gets (0, 0, 0)
      // (possible only when field values equal the level exactly).
      function mcNormals(positions, indices) {
        const sums = new Float64Array(positions.length);
        for (let t = 0; t < indices.length; t += 3) {
          const a = 3 * indices[t],
            b = 3 * indices[t + 1],
            c = 3 * indices[t + 2];
          const ux = positions[b] - positions[a],
            uy = positions[b + 1] - positions[a + 1],
            uz = positions[b + 2] - positions[a + 2];
          const vx = positions[c] - positions[a],
            vy = positions[c + 1] - positions[a + 1],
            vz = positions[c + 2] - positions[a + 2];
          const nx = uy * vz - uz * vy,
            ny = uz * vx - ux * vz,
            nz = ux * vy - uy * vx;
          for (const corner of [a, b, c]) {
            sums[corner] += nx;
            sums[corner + 1] += ny;
            sums[corner + 2] += nz;
          }
        }
        const normals = new Float32Array(positions.length);
        for (let p = 0; p < positions.length; p += 3) {
          const length = Math.hypot(sums[p], sums[p + 1], sums[p + 2]);
          if (!(length > 0)) continue;
          normals[p] = sums[p] / length;
          normals[p + 1] = sums[p + 1] / length;
          normals[p + 2] = sums[p + 2] / length;
        }
        return normals;
      }

      // Measurements of an indexed triangle mesh.
      //   positions  Float32Array (3 per vertex, any units L), indices  Uint32Array (3 per triangle)
      // Returns { vertexCount, usedVertices, triangleCount, edgeCount, boundaryEdges (in 1 triangle),
      //   nonManifoldEdges (in 3 or more), misorientedEdges (in 2 triangles that run it the same way),
      //   degenerateTriangles (a vertex index repeated), closed (has triangles, every edge in exactly
      //   2 triangles, none degenerate), oriented (closed and the 2 triangles of every edge run it in
      //   opposite directions), eulerCharacteristic V − E + F (2 per sphere-like closed piece, 0 for a
      //   torus), volume (L³, signed, divergence theorem: Σ a·(b × c) / 6, positive when the
      //   triangles are counter-clockwise seen from outside; meaningful when closed), area (L²),
      //   bbox: [xmin, ymin, zmin, xmax, ymax, zmax] of the used vertices (null when none) }.
      // Edges are counted with lists of directed edges per vertex (compressed rows): for each directed
      // edge u → v, how often u → v and v → u occur. Throws on indices outside the vertex list.
      function mcMeshStats(positions, indices) {
        if (positions.length % 3 !== 0 || indices.length % 3 !== 0) throw new Error("mcMeshStats: positions and indices must hold 3 numbers per vertex / triangle");
        const vertexCount = positions.length / 3;
        const triangleCount = indices.length / 3;
        for (let q = 0; q < indices.length; q++) if (indices[q] >= vertexCount) throw new Error(`mcMeshStats: index ${indices[q]} but only ${vertexCount} vertices`);

        // 1. area, signed volume and box. Volume relative to the vertices' centroid: the same value for a
        // closed mesh, without losing digits to large coordinates.
        let cx = 0,
          cy = 0,
          cz = 0;
        for (let p = 0; p < positions.length; p += 3) {
          cx += positions[p];
          cy += positions[p + 1];
          cz += positions[p + 2];
        }
        if (vertexCount > 0) {
          cx /= vertexCount;
          cy /= vertexCount;
          cz /= vertexCount;
        }
        let area = 0,
          volume = 0,
          degenerateTriangles = 0;
        const bbox = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
        for (let t = 0; t < indices.length; t += 3) {
          const ia = indices[t],
            ib = indices[t + 1],
            ic = indices[t + 2];
          if (ia === ib || ib === ic || ic === ia) degenerateTriangles++;
          const ax = positions[3 * ia] - cx,
            ay = positions[3 * ia + 1] - cy,
            az = positions[3 * ia + 2] - cz;
          const bx = positions[3 * ib] - cx,
            by = positions[3 * ib + 1] - cy,
            bz = positions[3 * ib + 2] - cz;
          const qx = positions[3 * ic] - cx,
            qy = positions[3 * ic + 1] - cy,
            qz = positions[3 * ic + 2] - cz;
          // (b − a) × (c − a): twice the triangle's area, as a vector
          const ux = bx - ax,
            uy = by - ay,
            uz = bz - az;
          const vx = qx - ax,
            vy = qy - ay,
            vz = qz - az;
          area += 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
          // a · (b × c) / 6: signed volume of the tetrahedron (centroid, a, b, c)
          volume += (ax * (by * qz - bz * qy) + ay * (bz * qx - bx * qz) + az * (bx * qy - by * qx)) / 6;
          for (const v of [ia, ib, ic]) {
            for (let a = 0; a < 3; a++) {
              const value = positions[3 * v + a];
              if (value < bbox[a]) bbox[a] = value;
              if (value > bbox[a + 3]) bbox[a + 3] = value;
            }
          }
        }

        // 2. directed edges a → b, b → c, c → a of every triangle, listed per start vertex
        const degree = new Uint32Array(vertexCount);
        for (let q = 0; q < indices.length; q++) degree[indices[q]]++;
        const rowStart = new Uint32Array(vertexCount + 1);
        for (let v = 0; v < vertexCount; v++) rowStart[v + 1] = rowStart[v] + degree[v];
        const fill = rowStart.slice(0, vertexCount);
        const targets = new Uint32Array(indices.length);
        for (let t = 0; t < indices.length; t += 3) {
          for (let c = 0; c < 3; c++) {
            const from = indices[t + c];
            const to = indices[t + ((c + 1) % 3)];
            targets[fill[from]] = to;
            fill[from]++;
          }
        }
        let usedVertices = 0;
        for (let v = 0; v < vertexCount; v++) if (degree[v] > 0) usedVertices++;

        // 3. each undirected edge once: from its first entry in the smaller vertex's list, or from the
        // only side that lists it
        let edgeCount = 0,
          boundaryEdges = 0,
          nonManifoldEdges = 0,
          misorientedEdges = 0;
        for (let u = 0; u < vertexCount; u++) {
          for (let s = rowStart[u]; s < rowStart[u + 1]; s++) {
            const v = targets[s];
            if (v === u) continue; // from a degenerate triangle, already counted
            let seenBefore = false;
            for (let q = rowStart[u]; q < s; q++) {
              if (targets[q] === v) {
                seenBefore = true;
                break;
              }
            }
            if (seenBefore) continue;
            let forward = 0;
            for (let q = s; q < rowStart[u + 1]; q++) if (targets[q] === v) forward++;
            let backward = 0;
            for (let q = rowStart[v]; q < rowStart[v + 1]; q++) if (targets[q] === u) backward++;
            if (backward > 0 && v < u) continue; // counted from v's list
            edgeCount++;
            const total = forward + backward;
            if (total === 1) boundaryEdges++;
            else if (total > 2) nonManifoldEdges++;
            else if (forward !== 1) misorientedEdges++;
          }
        }
        const closed = triangleCount > 0 && boundaryEdges === 0 && nonManifoldEdges === 0 && degenerateTriangles === 0;
        return {
          vertexCount,
          usedVertices,
          triangleCount,
          edgeCount,
          boundaryEdges,
          nonManifoldEdges,
          misorientedEdges,
          degenerateTriangles,
          closed,
          oriented: closed && misorientedEdges === 0,
          eulerCharacteristic: usedVertices - edgeCount + triangleCount,
          volume,
          area,
          bbox: triangleCount > 0 ? bbox : null,
        };
      }

      // ---------- 5. the whole pipeline after the mask (shared by mcLabelMesh and the worker) ----------
      // Surface of a mask from mcExtractMask, in full-volume voxel coordinates.
      //   mask, dims, origin, step  as returned by mcExtractMask
      //   opts  { smooth: sigma in mask voxels (default 0), level (default 0.5),
      //           maxTriangles: when the mesh has more, the mask is coarsened 2×, 3×, ... (default no
      //           limit; stops at a step of MC_MAX_STEP full voxels), coarsen: "majority" | "any" }
      // Returns { positions, normals, indices, vertexCount, triangleCount, stats } with stats =
      //   mcMeshStats of the final mesh (volume and area in full voxels) plus
      //   { volumeVoxels (= volume), step (full voxels per mask voxel used), smooth, level, coarsen,
      //     maskDims, maskVoxels (inside voxels of the mask used), attempts: [{ step, triangles }],
      //     overLimit (still more than maxTriangles at the coarsest step), empty (no surface),
      //     msSmooth, msMarch, msNormals, msStats, ms (total) }.
      // Throws when the outermost layer of the (smoothed) mask is not below the level: the surface
      // would be open there, so the mask needs a wider zero border (mcPadFor).
      function mcMeshFromMask(mask, dims, origin, step, opts) {
        const options = opts || {};
        const startTime = performance.now();
        const smooth = mcCheckSmooth(options.smooth);
        const level = options.level == null ? 0.5 : options.level;
        if (typeof level !== "number" || !Number.isFinite(level)) throw new Error("mcMeshFromMask: level must be a finite number");
        const maxTriangles = options.maxTriangles == null ? Infinity : options.maxTriangles;
        if (typeof maxTriangles !== "number" || !(maxTriangles > 0)) throw new Error("mcMeshFromMask: maxTriangles must be a positive number");
        const rule = mcCheckRule(options.coarsen);
        if (!Number.isInteger(step) || step < 1) throw new Error("mcMeshFromMask: step must be a whole number ≥ 1");
        if (!Array.isArray(origin) || origin.length !== 3 || !origin.every(Number.isFinite)) throw new Error("mcMeshFromMask: origin must be 3 finite numbers");
        mcCheckGrid(mask, dims, "mcMeshFromMask: mask");

        const attempts = [];
        let current = { mask, dims, origin, step, coarsen: rule };
        let mesh = null;
        let msSmooth = 0,
          msMarch = 0;
        let factor = 1;
        let overLimit = false;
        let maskVoxels = 0;
        while (current.mask.length > 0) {
          // a. smooth (or use the 0/1 mask as it is)
          let time = performance.now();
          const field = smooth > 0 ? mcSmoothMask(current.mask, current.dims, smooth) : current.mask;
          msSmooth += performance.now() - time;
          // b. the outermost layer must be outside, or the surface would be open at the box's edge
          const w = current.dims[0],
            h = current.dims[1],
            d = current.dims[2];
          for (let z = 0; z < d; z++) {
            for (let y = 0; y < h; y++) {
              const onSide = z === 0 || z === d - 1 || y === 0 || y === h - 1;
              const xStep = onSide || w < 2 ? 1 : w - 1; // inner rows: only their first and last voxel
              for (let x = 0; x < w; x += xStep) {
                if (field[(z * h + y) * w + x] > level)
                  throw new Error(`mcMeshFromMask: the mask touches its border; it needs at least ${mcPadFor(smooth)} voxels of zeros around the label`);
              }
            }
          }
          // c. the surface
          time = performance.now();
          mesh = mcMarchingCubes(field, current.dims, level);
          msMarch += performance.now() - time;
          attempts.push({ step: current.step, triangles: mesh.triangleCount });
          let insideVoxels = 0;
          for (let n = 0; n < current.mask.length; n++) if (current.mask[n] !== 0) insideVoxels++;
          maskVoxels = insideVoxels;
          // d. too many triangles: try the next coarser step, if allowed
          if (!(mesh.triangleCount > maxTriangles)) break;
          if (step * (factor + 1) > MC_MAX_STEP) {
            overLimit = true;
            break;
          }
          factor++;
          current = mcCoarsenMask(mask, dims, origin, step, factor, { coarsen: rule, pad: mcPadFor(smooth) });
        }
        if (!mesh || mesh.triangleCount === 0) {
          const emptyStats = mcMeshStats(new Float32Array(0), new Uint32Array(0));
          emptyStats.volumeVoxels = 0;
          Object.assign(emptyStats, { step: current.step, smooth, level, coarsen: current.coarsen, maskDims: current.dims, maskVoxels, attempts, overLimit, empty: true });
          Object.assign(emptyStats, { msSmooth, msMarch, msNormals: 0, msStats: 0, ms: performance.now() - startTime });
          return { positions: new Float32Array(0), normals: new Float32Array(0), indices: new Uint32Array(0), vertexCount: 0, triangleCount: 0, stats: emptyStats };
        }

        // e. mask voxel u → full-volume voxel coordinates origin + step·u (in place)
        const positions = mesh.positions;
        for (let p = 0; p < positions.length; p += 3) {
          positions[p] = current.origin[0] + current.step * positions[p];
          positions[p + 1] = current.origin[1] + current.step * positions[p + 1];
          positions[p + 2] = current.origin[2] + current.step * positions[p + 2];
        }
        // f. normals and measurements
        let time = performance.now();
        const normals = mcNormals(positions, mesh.indices);
        const msNormals = performance.now() - time;
        time = performance.now();
        const stats = mcMeshStats(positions, mesh.indices);
        const msStats = performance.now() - time;
        stats.volumeVoxels = stats.volume;
        Object.assign(stats, { step: current.step, smooth, level, coarsen: current.coarsen, maskDims: current.dims, maskVoxels, attempts, overLimit, empty: false });
        Object.assign(stats, { msSmooth, msMarch, msNormals, msStats, ms: performance.now() - startTime });
        return { positions, normals, indices: mesh.indices, vertexCount: mesh.vertexCount, triangleCount: mesh.triangleCount, stats };
      }

      // The surface of one label of a label volume, all on the calling thread.
      //   labels, dims, labelId  as for mcExtractMask
      //   opts  { smooth (sigma in mask voxels, default 0), step (default 1), maxTriangles (default no
      //           limit; the old builder used 3 000 000 on desktops and 1 200 000 on the iPad), level
      //           (default 0.5), coarsen, bbox }
      // Returns mcMeshFromMask's result; stats also has labelVoxels (label voxels in the box, so
      // stats.volumeVoxels / stats.labelVoxels ≈ 1), msExtract, and ms including the extraction.
      // An absent label gives an empty mesh with stats.empty = true.
      function mcLabelMesh(labels, dims, labelId, opts) {
        const options = opts || {};
        const startTime = performance.now();
        const smooth = mcCheckSmooth(options.smooth);
        const extracted = mcExtractMask(labels, dims, labelId, { bbox: options.bbox, step: options.step, coarsen: options.coarsen, smooth });
        const msExtract = performance.now() - startTime;
        const result = mcMeshFromMask(extracted.mask, extracted.dims, extracted.origin, extracted.step, {
          smooth,
          level: options.level,
          maxTriangles: options.maxTriangles,
          coarsen: extracted.coarsen,
        });
        result.stats.labelVoxels = extracted.count;
        result.stats.msExtract = msExtract;
        result.stats.ms = performance.now() - startTime;
        return result;
      }

      // ---------- the background worker ----------
      // One request of the worker protocol (header) → one reply posted on `port` (the worker's `self`,
      // or any object with postMessage(message, transfer) in tests). Never throws: errors become
      // { ok: false, error }.
      function mcWorkerHandleMessage(request, port) {
        const id = request && request.id !== undefined ? request.id : null;
        let reply;
        let transfer = [];
        try {
          if (!request || typeof request !== "object") throw new Error("the request must be an object");
          // The mask may arrive as a Uint8Array or as its bare ArrayBuffer. The type is read from the
          // object's tag ("[object Uint8Array]"), not with instanceof, which fails for arrays made in
          // another realm (another window, or a node vm context in the tests).
          const tag = Object.prototype.toString.call(request.mask);
          const mask = tag === "[object ArrayBuffer]" ? new Uint8Array(request.mask) : request.mask;
          if (Object.prototype.toString.call(mask) !== "[object Uint8Array]") throw new Error("request.mask must be a Uint8Array");
          const result = mcMeshFromMask(mask, request.dims, request.origin, request.step, {
            smooth: request.smooth,
            level: request.level,
            maxTriangles: request.maxTriangles,
            coarsen: request.coarsen,
          });
          reply = { id, ok: true, positions: result.positions, normals: result.normals, indices: result.indices, stats: result.stats, error: null };
          transfer = [result.positions.buffer, result.normals.buffer, result.indices.buffer];
        } catch (err) {
          reply = { id, ok: false, positions: null, normals: null, indices: null, stats: null, error: String((err && err.message) || err) };
          transfer = [];
        }
        port.postMessage(reply, transfer);
      }

      // JavaScript source of a typed array: "new Int8Array([1,2,3])"
      function mcTypedArraySource(array) {
        return `new ${array.constructor.name}([${Array.from(array).join(",")}])`;
      }

      // Source text of the worker: the constants and the table written out as literals, the
      // functions of steps 2-5 copied with Function.prototype.toString (each of them uses only these
      // names, the standard library and `performance`), and an onmessage handler.
      // Use: new Worker(URL.createObjectURL(new Blob([mcWorkerSource()], { type: "text/javascript" })))
      function mcWorkerSource() {
        const parts = [];
        parts.push("// MARVIN marching-cubes worker, written by mcWorkerSource (30_mcubes.js)");
        parts.push('"use strict";');
        parts.push(`const MC_TRIANGLE_SLOTS = ${MC_TRIANGLE_SLOTS};`);
        parts.push(`const MC_MAX_STEP = ${MC_MAX_STEP};`);
        parts.push(`const MC_SMOOTH_TRUNCATE = ${MC_SMOOTH_TRUNCATE};`);
        parts.push(`const MC_MAX_SMOOTH = ${MC_MAX_SMOOTH};`);
        const tableParts = [];
        for (const key of Object.keys(MC_TABLE)) tableParts.push(`  ${key}: ${mcTypedArraySource(MC_TABLE[key])}`);
        parts.push(`const MC_TABLE = {\n${tableParts.join(",\n")}\n};`);
        const functions = [
          mcCheckGrid,
          mcGrowFloat32,
          mcGrowUint32,
          mcPadFor,
          mcBoundingBoxOf,
          mcBlockMask,
          mcCheckSmooth,
          mcCheckRule,
          mcCoarsenMask,
          mcGaussianKernel,
          mcBlurAxis,
          mcSmoothMask,
          mcMarchingCubes,
          mcNormals,
          mcMeshStats,
          mcMeshFromMask,
          mcWorkerHandleMessage,
        ];
        for (const fn of functions) parts.push(fn.toString());
        parts.push("self.onmessage = function (event) {\n  mcWorkerHandleMessage(event.data, self);\n};");
        return parts.join("\n\n") + "\n";
      }

      // For tests in node (the app is a plain page, where `module` does not exist)
      if (typeof module !== "undefined" && module.exports) {
        module.exports = {
          MC_CORNERS,
          MC_EDGES,
          MC_FACES,
          MC_TABLE,
          MC_MAX_STEP,
          mcBuildCaseTable,
          mcExtractMask,
          mcCoarsenMask,
          mcSmoothMask,
          mcMarchingCubes,
          mcNormals,
          mcMeshStats,
          mcMeshFromMask,
          mcLabelMesh,
          mcWorkerHandleMessage,
          mcWorkerSource,
        };
      }
