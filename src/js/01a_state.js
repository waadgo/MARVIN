      // Global Workstation State (mirrors MNI Display globals)
      const state = {
        cursor: [32, 32, 32], // Active [I, J, K] crosshair
        hoverVoxel: null, // { i, j, k, axis } for live Apple Pencil hover ring
        interactionMode: "paint", // 'paint' (Pencil strokes paint) vs 'nav' (drag crosshairs)
        activeTool: "brush", // 'brush', 'erase', 'poly', 'fill2d', 'fill3d', 'ruler', 'tag'
        paintLabelID: 1,
        eraseLabelID: 0,
        showLabels: true,
        labelOpacity: 0.65,

        // Dual-Brush State (Ctrl+B)
        useSecondaryBrush: false,
        primaryRadii: [2.5, 2.5, 2.0], // Coarse 3D brush
        secondaryRadii: [1.0, 1.0, 0.0], // 1-voxel single-slice 2D detail brush
        brushRollDeg: 0,

        // LUT & Colour Windowing
        lutName: "gray",
        lutMin: 40,
        lutMax: 920,
        underTransparent: false,
        overTransparent: false,
        // MARVIN 1.2: explicit out-of-range (< Mmin, > Mmax) and NaN display modes ("clamp" | "transparent" | "color")
        underMode: "clamp",
        underColor: "#000000",
        overMode: "clamp",
        overColor: "#ffffff",
        nanMode: "transparent",
        nanColor: "#ff00ff",
        filterMode: "nearest", // 'nearest' or 'linear'

        // Intensity Threshold Lock for Segmentation
        thresholdLock: false,
        thrMin: 180,
        thrMax: 850,

        // Morphology & Overlays
        use26Conn: true,
        showRulers: false,

        // 4th Panel State
        fourthMode: "3d", // '3d' or 'profile'
        profileAxis: "X",
        profileShadow: true, // v5.0c: shade the current label on the profile line

        // 20-Level Undo/Redo Ring Buffer
        undoStack: [],
        redoStack: [],
        maxUndo: 50,
        undoBytes: 0,
        quickBar: { ids: [1, 2, 3, 4, 5, 6], visible: 8 },
        activeAxis: 2,
        lutInvert: false,
        polyErase: false,

        // Polygon Lasso Vertices (on active slice)
        polyPoints: [],
        polyAxis: null,

        // Distance Callipers (up to 3 lines on slices)
        callipers: [],
        activeCalliperStart: null,

        // Stereotaxic .tag Markers
        tagMarkers: [
          {
            id: 1,
            name: "AC (Anterior Commissure)",
            ijk: [32, 36, 31],
            color: "#e879f9",
          },
          {
            id: 2,
            name: "PC (Posterior Commissure)",
            ijk: [32, 26, 30],
            color: "#38bdf8",
          },
          { id: 3, name: "L-Hipp Head", ijk: [23, 31, 25], color: "#10b981" },
        ],
        activeMarkerIdx: 0,

        // Active Neuroimaging Header & Spatial Transform Metadata (.mnc / .nii)
        volumeMeta: {
          filename: "mni_icbm152_t1_tal_nlin_sym_09c.mnc",
          format: "MINC 1.0 (Internal Phantom)",
          magicHex: "43 44 46 01 (CDF\\x01)",
          endian: "Big-Endian (XDR)",
          datatype: "NC_SHORT (16-bit int)",
          dims: [64, 64, 64],
          dimOrder: "zspace, yspace, xspace",
          step: [2.5, 2.5, 2.5],
          start: [-80.0, -80.0, -80.0],
          dirCosines: [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
          ],
          affine4x4: [
            [2.5, 0.0, 0.0, -80.0],
            [0.0, 2.5, 0.0, -80.0],
            [0.0, 0.0, 2.5, -80.0],
            [0.0, 0.0, 0.0, 1.0],
          ],
          scalingText: "real_range=[0.0, 1000.0] | valid_range=[0, 4095]",
          history:
            "2026-11-09 09:00:00 >>> mincreshape -dimrange xspace=0,64 mni_icbm152_t1.mnc marvin_phantom.mnc\n2026-11-09 09:01:12 >>> Display -label hippo_labels.mnc marvin_phantom.mnc",
        },
      };


      const demoMeta = JSON.parse(JSON.stringify(state.volumeMeta));

      function transformPoint(m, p) {
        return m
          .slice(0, 3)
          .map((row) => row[0] * p[0] + row[1] * p[1] + row[2] * p[2] + row[3]);
      }

      function inverseAffine(m) {
        const [a, b, c] = m[0],
          [d, e, f] = m[1],
          [g, h, i] = m[2];
        const det =
          a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
        if (!Number.isFinite(det) || Math.abs(det) < 1e-12)
          throw new Error("Invalid spatial transform");
        const inv = [
          [e * i - f * h, c * h - b * i, b * f - c * e, 0],
          [f * g - d * i, a * i - c * g, c * d - a * f, 0],
          [d * h - e * g, b * g - a * h, a * e - b * d, 0],
        ].map((row) => row.map((v) => v / det));
        for (let r = 0; r < 3; r++)
          inv[r][3] =
            -inv[r][0] * m[0][3] - inv[r][1] * m[1][3] - inv[r][2] * m[2][3];
        return [...inv, [0, 0, 0, 1]];
      }

      function axisLengths(m) {
        return [0, 1, 2].map((c) => Math.hypot(m[0][c], m[1][c], m[2][c]));
      }

      function distanceMM(a, b) {
        const wa = voxelToWorldMM(...a),
          wb = voxelToWorldMM(...b);
        return Math.hypot(...wa.map((v, n) => v - wb[n]));
      }

      function sliceAxes(axis) {
        return axis === 0 ? [1, 2] : axis === 1 ? [0, 2] : [0, 1];
      }
      function sliceSize(axis) {
        const d = viewDims(); // the Display grid (5.2), = [NX, NY, NZ] with a segmentation open
        return sliceAxes(axis).map((a) => d[a]);
      }




      function sameGrid(meta) {
        return (
          meta.dims.every((n, a) => n === [NX, NY, NZ][a]) &&
          meta.affine4x4.every((row, r) =>
            row.every(
              (v, c) => Math.abs(v - state.volumeMeta.affine4x4[r][c]) < 1e-4,
            ),
          )
        );
      }


      // A new scene (start-up, a new scan or segmentation grid): slice planes for the grid size, the
      // voxel → world matrix on the 3D groups, and the camera fitted to the scene (section 9)
      function updateSceneGeometry() {
        if (!labelMeshesGroup) return;
        build3DSlicePlanes();
        scene3DMatrixKey = ""; // sync3DSceneFrame then sees a first frame and fits the camera
        sync3DSceneFrame();
        update3DSlicePlanes();
      }

      // Helper: Convert 3D [i,j,k] <-> linear index
      function idx3D(i, j, k) {
        return (k * NY + j) * NX + i;
      }
      function inBounds(i, j, k) {
        return i >= 0 && i < NX && j >= 0 && j < NY && k >= 0 && k < NZ;
      }
      // Maps Voxel [i, j, k] -> MNI World [X, Y, Z] mm using the active 4x4 affine matrix
      // Maps MNI World [X, Y, Z] mm -> Voxel [i, j, k]
