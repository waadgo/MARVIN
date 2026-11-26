      /*************************************************************************
       * 33. SURFACE FILES IN 3D AND AS OUTLINES ON THE SLICES (v5.0c, plan 6.5)
       *************************************************************************/
      // Opens cortical and other surfaces and shows them
      //   - in 3D, in world millimetres (surfaceMeshesGroup of section 9 is already in world mm), and
      //   - on the three slice views as outlines: the cut of the triangles with the slice plane.
      // Surface files (readers in js/31_surf_io.js, checked against nibabel, FreeSurfer and minc-toolkit
      // by check_surf_io.py):
      //   FreeSurfer   lh.white, lh.pial, … (triangle or old quad files). The vertices are in "surface RAS"
      //                (tkregister space). The footer at the end of the file names the volume the surface
      //                was made on (dims, voxel sizes, directions, c_ras) and gives scanner RAS = world mm.
      //                Without a footer the world position is unknown: the surface is placed with the
      //                surface RAS of an open volume (the selected one; the ⋯ menu offers the others).
      //   GIFTI        .surf.gii / .gii. A transform to scanner (or Talairach / MNI) space on the point set
      //                is applied; else FreeSurfer's VolGeom* metadata (c_ras and the volume) turn surface
      //                RAS into scanner RAS; else the coordinates are used as stored (world mm).
      //   MNI .obj     (minc-toolkit, Display, brain-view) and Wavefront .obj: world mm as stored.
      // Surface colours (one value per vertex; the vertex count must match the surface):
      //   curv / sulc  binary gray, as freeview: curvature > 0 (sulci) dark, < 0 (gyri) light;
      //   thickness, area, .shape.gii, .func.gii: the colour map "hot" between the 2nd and 98th
      //                percentile (the range is written in the Objects row);
      //   .annot, .label.gii: the colour table of the file (vertices without a label: gray).
      // Placement note: surfaces stay in the world of their files. Moving a volume with a transform does
      // not move a surface (the label surfaces of section 32 do follow the segmentation grid).
      const surfUI = {
        list: [], // entries, see openSurfaceFile
        nextId: 1,
        selected: null, // id of the surface the next colour file goes to (the last one opened or clicked)
        outlineWidth: 1.5, // px on the slice views
      };
      // Freeview's colours: white surface yellow, pial red; other surfaces sky blue, then a few more
      const SURF_COLOURS = { white: "#facc15", pial: "#ef4444", smoothwm: "#f59e0b", orig: "#a3e635", inflated: "#38bdf8", sphere: "#c084fc" };
      const SURF_EXTRA_COLOURS = ["#38bdf8", "#34d399", "#f472b6", "#fb923c", "#a78bfa"];

      // ---------- role of a file name in the Open dialog (guessRole of section 20 asks here) ----------
      // "overlay" for per-vertex files, "surface" for surface files, "skip" otherwise.
      // Examples: lh.white → surface, rh.pial.surf.gii → surface, lh.curv → overlay,
      //   lh.aparc.annot → overlay, lh.thickness.shape.gii → overlay, brain.obj → surface.
      function surfRoleFromName(lowerName) {
        const n = String(lowerName || "").toLowerCase();
        if (/\.(shape|func|label)\.gii$/.test(n)) return "overlay";
        if (/\.(gii|obj)$/.test(n)) return "surface";
        if (/\.(curv|sulc|thickness|area|volume|jacobian_white|avg_curv|annot)$/.test(n)) return "overlay";
        if (/\.(white|pial|inflated|sphere|orig|smoothwm|midthickness|graymid|surf)$/.test(n)) return "surface";
        // other FreeSurfer surface names start with the hemisphere (lh.sphere.reg, rh.white.preaparc)
        if (/^(lh|rh)\.[\w.-]+$/.test(n) && !/\.(label|ctab|txt|log|dat|mgh|mgz|nii|gz|stats)$/.test(n)) return "surface";
        return "skip";
      }

      // ---------- small helpers ----------
      function surfEntry(id) {
        return surfUI.list.find((e) => e.id === id) || null;
      }
      function surfDefaultColour(name) {
        const m = String(name).toLowerCase().match(/(white|pial|smoothwm|orig|inflated|sphere)/);
        if (m) return SURF_COLOURS[m[1]];
        return SURF_EXTRA_COLOURS[(surfUI.nextId - 1) % SURF_EXTRA_COLOURS.length];
      }
      function surfIsIdentity(M) {
        for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (Math.abs(M[r][c] - (r === c ? 1 : 0)) > 1e-9) return false;
        return true;
      }
      // Volume layers that can place a surface without footer (label maps too: aseg.mgz is a FreeSurfer grid)
      function surfPlacementLayers() {
        return layers.filter((L) => L.meta && L.meta.fileAffine && L.meta.fileDims);
      }
      // Surface RAS → scanner RAS for the file grid of an open layer (FreeSurfer's tkregister matrix of
      // that grid: it needs the file's own voxel order, kept in L.meta.fileDims / fileAffine by buildLayout)
      function surfTkrToScannerForLayer(L) {
        return surfTkrToScannerForVolume(L.meta.fileDims.slice(0, 3), L.meta.fileAffine);
      }
      // FreeSurfer's GIFTI metadata (mris_convert writes VolGeom* on the point set) as a footer
      function surfVolumeInfoFromGiftiMeta(md) {
        if (!md || md.VolGeomC_R === undefined || md.VolGeomWidth === undefined) return null;
        const num = (k) => Number(md[k]);
        const info = {
          head: [2, 0, 20],
          valid: true,
          validText: "1  # volume info valid",
          filename: md.VolGeomFname || "",
          volume: [num("VolGeomWidth"), num("VolGeomHeight"), num("VolGeomDepth")],
          voxelsize: [num("VolGeomXsize"), num("VolGeomYsize"), num("VolGeomZsize")],
          xras: [num("VolGeomX_R"), num("VolGeomX_A"), num("VolGeomX_S")],
          yras: [num("VolGeomY_R"), num("VolGeomY_A"), num("VolGeomY_S")],
          zras: [num("VolGeomZ_R"), num("VolGeomZ_A"), num("VolGeomZ_S")],
          cras: [num("VolGeomC_R"), num("VolGeomC_A"), num("VolGeomC_S")],
        };
        const all = [...info.volume, ...info.voxelsize, ...info.xras, ...info.yras, ...info.zras, ...info.cras];
        return all.every(Number.isFinite) && info.volume.every((d) => d >= 1) ? info : null;
      }

      // ---------- reading a surface file: vertices as stored, faces, and how to reach world mm ----------
      // Returns { format, raw (Float32Array 3n as stored), faces (Uint32Array 3m), toWorld (4×4),
      //   placement { kind, text }, choices: [{ kind, text, M }] } (choices: other placements the ⋯ menu offers)
      function surfReadForScene(bytes, name) {
        const fmt = surfDetectFormat(bytes, name);
        if (fmt === "mgh" || fmt === "mgz") throw new Error("this is a volume (MGH / MGZ): open it as Volume or Label map");
        if (fmt === "freesurfer-curv" || fmt === "freesurfer-annot") throw new Error("this file holds colours for a surface: open it as Surface colours");
        if (fmt === "freesurfer-surface") {
          const s = surfReadFreeSurfer(bytes);
          for (const w of s.warnings || []) showToast(`${name}: ${w}`);
          const choices = surfPlacementLayers().map((L) => ({ kind: "volume", layer: L, text: `surface RAS of ${L.name}`, M: surfTkrToScannerForLayer(L) }));
          let pick = null;
          if (s.useRealRAS) {
            pick = { kind: "scanner", text: "scanner RAS (footer: useRealRAS)", M: surfIdentity4() };
            choices.unshift(pick);
          } else if (s.volumeInfo && s.volumeInfo.valid) {
            const c = s.volumeInfo.cras.map((v) => v.toFixed(1)).join(", ");
            pick = { kind: "footer", text: `surface RAS + footer (c_ras ${c})`, M: surfTkrToScanner(s.volumeInfo) };
            choices.unshift(pick);
          } else {
            if (!choices.length) throw new Error(`the file has no volume footer${s.footerProblem ? ` (${s.footerProblem})` : ""}: open the volume it was made on (for example T1.mgz or orig.mgz) first`);
            // the selected layer if it can place surfaces, else the reference volume
            pick = choices.find((c) => c.layer === selectedLayer) || choices.find((c) => c.layer === anchorLayer) || choices[0];
          }
          const text = pick.kind === "volume" ? `no footer: placed with the ${pick.text}` : pick.text;
          return { format: s.format, raw: s.vertices, faces: s.faces, toWorld: pick.M, placement: { kind: pick.kind, text, layer: pick.layer || null }, choices };
        }
        if (fmt === "gifti") {
          const gii = giiRead(bytes);
          for (const w of gii.warnings || []) showToast(`${name}: ${w}`);
          const s = giiSurface(gii);
          const asStored = { kind: "stored", text: "GIFTI coordinates as stored (world mm)", M: surfIdentity4() };
          const choices = [asStored];
          const toWorldSpaces = ["NIFTI_XFORM_SCANNER_ANAT", "NIFTI_XFORM_ALIGNED_ANAT", "NIFTI_XFORM_TALAIRACH", "NIFTI_XFORM_MNI_152"];
          const tr = (s.transforms || []).find((t) => toWorldSpaces.includes(t.transformedSpace) && t.dataSpace !== t.transformedSpace && !surfIsIdentity(t.matrix));
          const info = surfVolumeInfoFromGiftiMeta(s.pointsetMetadata);
          if (info) choices.push({ kind: "volgeom", text: "surface RAS + c_ras of the GIFTI's VolGeom (FreeSurfer)", M: surfTkrToScanner(info) });
          if (tr) choices.push({ kind: "transform", text: `GIFTI transform → ${tr.transformedSpace.replace("NIFTI_XFORM_", "")}`, M: tr.matrix });
          for (const L of surfPlacementLayers()) choices.push({ kind: "volume", layer: L, text: `surface RAS of ${L.name}`, M: surfTkrToScannerForLayer(L) });
          // a transform on the point set first, then FreeSurfer's metadata, then the coordinates as stored
          const pick = tr ? choices.find((c) => c.kind === "transform") : info ? choices.find((c) => c.kind === "volgeom") : asStored;
          return { format: "gifti", raw: s.vertices, faces: s.faces, toWorld: pick.M, placement: { kind: pick.kind, text: pick.text, layer: null }, choices };
        }
        if (fmt === "mni-obj" || fmt === "wavefront-obj") {
          const s = surfReadObj(bytes);
          for (const w of s.warnings || []) showToast(`${name}: ${w}`);
          return { format: s.format, raw: s.vertices, faces: s.faces, toWorld: surfIdentity4(), placement: { kind: "stored", text: `${fmt === "mni-obj" ? "MNI .obj" : "Wavefront .obj"}: world mm as stored` }, choices: [] };
        }
        throw new Error("not a surface file MARVIN knows (FreeSurfer surface, GIFTI .surf.gii, MNI or Wavefront .obj)");
      }
      function surfIdentity4() {
        return [
          [1, 0, 0, 0],
          [0, 1, 0, 0],
          [0, 0, 1, 0],
          [0, 0, 0, 1],
        ];
      }

      // ---------- open a surface file (role "surface" in the Open dialog) ----------
      // Returns the line for the "Opened …" toast. The entry:
      //   { id, name, format, raw, faces, vertices (Float32Array world mm), nVertices, nFaces, toWorld,
      //     placement, choices, colour, outline (on the slices), opacity, mesh (THREE.Mesh), overlay,
      //     version (counts changes of the vertices), cut: per view axis the cached outline }
      async function openSurfaceFile(file) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const read = surfReadForScene(bytes, file.name);
        const e = {
          id: surfUI.nextId++,
          name: file.name,
          format: read.format,
          raw: read.raw,
          faces: read.faces,
          nVertices: read.raw.length / 3,
          nFaces: read.faces.length / 3,
          toWorld: read.toWorld,
          placement: read.placement,
          choices: read.choices,
          colour: surfDefaultColour(file.name),
          outline: true,
          opacity: 1,
          overlay: null,
          version: 0,
          cut: [null, null, null],
          mesh: null,
          vertices: null,
        };
        surfPlaceEntry(e, read.toWorld, read.placement);
        surfUI.list.push(e);
        surfUI.selected = e.id;
        History.logEvent({ type: "surface-added", file: file.name, format: e.format, vertices: e.nVertices, triangles: e.nFaces, placement: e.placement.text });
        surfAfterChange(true);
        // (v5.0d, WP1c: the placement text is stored with plain file names, as the event log keeps it;
        // on screen the open files get their numbers, fileTagText in 12_layers.js)
        return `${file.name}: ${e.nVertices.toLocaleString()} vertices, ${fileTagText(e.placement.text, e.placement.layer)}`;
      }
      // World vertices from the stored ones, and the 3D mesh made (again)
      function surfPlaceEntry(e, M, placement) {
        e.toWorld = M;
        e.placement = placement;
        e.vertices = surfApplyMatrix(e.raw, M);
        e.version++;
        e.cut = [null, null, null];
        surfBuildMesh(e);
      }
      function surfBuildMesh(e) {
        if (typeof THREE === "undefined" || !surfaceMeshesGroup) return;
        const visible = e.mesh ? e.mesh.visible : true;
        if (e.mesh) {
          surfaceMeshesGroup.remove(e.mesh);
          e.mesh.geometry.dispose();
          e.mesh.material.dispose();
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(e.vertices, 3));
        g.setIndex(new THREE.BufferAttribute(e.faces, 1));
        g.computeVertexNormals();
        if (e.overlay) g.setAttribute("color", new THREE.BufferAttribute(e.overlay.colours, 3));
        // two-sided: surface files do not all agree on which way the triangles face
        const material = new THREE.MeshPhongMaterial({
          color: e.overlay ? 0xffffff : new THREE.Color(e.colour),
          vertexColors: !!e.overlay,
          side: THREE.DoubleSide,
          shininess: 25,
          transparent: e.opacity < 1,
          opacity: e.opacity,
          depthWrite: e.opacity >= 1,
        });
        e.mesh = new THREE.Mesh(g, material);
        e.mesh.name = `surface ${e.id}`;
        e.mesh.userData.surfaceId = e.id;
        e.mesh.visible = visible;
        surfaceMeshesGroup.add(e.mesh);
      }
      // After a surface is added, moved or removed: camera limits (and Fit while the user has not moved
      // the camera), the slice outlines and the Objects list
      function surfAfterChange(added = false) {
        if (typeof cam3DLimits === "function" && threeCamera) {
          if (added && !cam3D.moved) cam3DFit();
          else cam3DLimits();
        }
        refreshAllViews();
        renderObjectDrawerList();
      }
      function removeSurface(id) {
        const e = surfEntry(id);
        if (!e) return;
        if (e.mesh && surfaceMeshesGroup) {
          surfaceMeshesGroup.remove(e.mesh);
          e.mesh.geometry.dispose();
          e.mesh.material.dispose();
        }
        surfUI.list = surfUI.list.filter((x) => x !== e);
        if (surfUI.selected === id) surfUI.selected = surfUI.list.length ? surfUI.list[surfUI.list.length - 1].id : null;
        History.logEvent({ type: "surface-removed", file: e.name });
        surfAfterChange();
      }
      function setSurfaceVisible(id, on) {
        const e = surfEntry(id);
        if (!e || !e.mesh) return;
        e.mesh.visible = !!on;
        surfUI.selected = id;
        refreshAllViews();
      }
      function setSurfaceOutline(id, on) {
        const e = surfEntry(id);
        if (!e) return;
        e.outline = !!on;
        refreshAllViews();
        renderObjectDrawerList();
      }
      function setSurfaceOpacity(id, opacity) {
        const e = surfEntry(id);
        if (!e) return;
        e.opacity = opacity;
        surfBuildMesh(e);
        renderObjectDrawerList();
      }

      // ---------- surface colours (role "overlay"): curv, sulc, thickness, .annot, GIFTI data ----------
      // Goes to the selected surface when its vertex count matches, else to the last surface of the same
      // hemisphere (lh. / rh.) with that count, else to any surface with that count. Returns the toast line.
      async function openSurfaceOverlayFile(file, targetId = null) {
        if (!surfUI.list.length) throw new Error("open the surface first (for example lh.white), then its colours");
        const bytes = new Uint8Array(await file.arrayBuffer());
        const name = file.name;
        const fmt = surfDetectFormat(bytes, name);
        let values = null,
          labels = null,
          table = null,
          kind;
        if (fmt === "freesurfer-annot" || /\.annot$/i.test(name)) {
          const a = surfReadAnnot(bytes);
          for (const w of a.warnings || []) showToast(`${name}: ${w}`);
          labels = a.labels;
          table = (a.colorTable || []).map((c) => (c ? { name: c.name, rgb: [c.r / 255, c.g / 255, c.b / 255] } : null));
          kind = "annot";
        } else if (fmt === "freesurfer-curv" || fmt === "freesurfer-surface") {
          // old curv files have the 3-byte magic of quad surfaces; surfReadCurv knows both
          const c = surfReadCurv(bytes);
          values = c.values;
          kind = /\.(curv|sulc|avg_curv)$/i.test(name) || /(curv|sulc)/i.test(name) ? "binary" : "scalar";
        } else if (fmt === "gifti") {
          const gii = giiRead(bytes);
          const arr = gii.dataArrays.find((d) => d.intent !== "NIFTI_INTENT_POINTSET" && d.intent !== "NIFTI_INTENT_TRIANGLE");
          if (!arr) throw new Error("the GIFTI file holds no per-vertex data array");
          if (gii.labelTable && /LABEL/.test(arr.intent || "")) {
            const byKey = new Map(gii.labelTable.map((t) => [t.key, t]));
            labels = new Int32Array(arr.data.length);
            table = [];
            let n = 0;
            for (const [key, t] of byKey) {
              table[n] = { name: t.name, rgb: [t.red, t.green, t.blue], key };
              n++;
            }
            const indexOfKey = new Map(table.map((t, k) => [t.key, k]));
            for (let v = 0; v < labels.length; v++) labels[v] = indexOfKey.has(arr.data[v]) && arr.data[v] !== 0 ? indexOfKey.get(arr.data[v]) : -1;
            kind = "annot";
          } else {
            values = arr.data;
            kind = /(curv|sulc)/i.test(name) ? "binary" : "scalar";
          }
        } else throw new Error("not a surface colour file MARVIN knows (curv, sulc, thickness, area, .annot, .shape.gii, .func.gii, .label.gii)");
        const count = values ? values.length : labels.length;
        const hemi = (String(name).match(/^(lh|rh)\./i) || [])[1];
        const fits = (e) => e.nVertices === count;
        const sameHemi = (e) => hemi && new RegExp(`^${hemi}\\.`, "i").test(e.name);
        const wanted = targetId != null ? surfEntry(targetId) : null;
        const sel = surfEntry(surfUI.selected);
        const target =
          (wanted && fits(wanted) ? wanted : null) ||
          (sel && fits(sel) ? sel : null) ||
          [...surfUI.list].reverse().find((e) => fits(e) && sameHemi(e)) ||
          [...surfUI.list].reverse().find(fits);
        if (!target) throw new Error(`${count.toLocaleString()} values, but no open surface has that many vertices (${surfUI.list.map((e) => `${e.name}: ${e.nVertices.toLocaleString()}`).join(", ")})`);
        const colours = new Float32Array(3 * count);
        let rangeText = "";
        if (kind === "annot") {
          let unlabelled = 0;
          for (let v = 0; v < count; v++) {
            const t = labels[v] >= 0 ? table[labels[v]] : null;
            const rgb = t ? t.rgb : [0.5, 0.5, 0.5];
            if (!t) unlabelled++;
            colours[3 * v] = rgb[0];
            colours[3 * v + 1] = rgb[1];
            colours[3 * v + 2] = rgb[2];
          }
          rangeText = `${table.filter(Boolean).length} labels${unlabelled ? `, ${unlabelled.toLocaleString()} vertices without label` : ""}`;
        } else if (kind === "binary") {
          // freeview's binary curvature: > 0 (sulci) dark gray, ≤ 0 (gyri) light gray
          for (let v = 0; v < count; v++) {
            const g = values[v] > 0 ? 0.35 : 0.65;
            colours[3 * v] = colours[3 * v + 1] = colours[3 * v + 2] = g;
          }
          rangeText = "> 0 dark, ≤ 0 light";
        } else {
          const sorted = Float32Array.from(values).filter(Number.isFinite).sort();
          const lo = sorted.length ? sorted[Math.floor(0.02 * (sorted.length - 1))] : 0;
          const hi = sorted.length ? sorted[Math.floor(0.98 * (sorted.length - 1))] : 1;
          for (let v = 0; v < count; v++) {
            const t = hi > lo ? (values[v] - lo) / (hi - lo) : 0.5;
            const rgb = evaluateLUT(t, "hot");
            colours[3 * v] = rgb[0] / 255;
            colours[3 * v + 1] = rgb[1] / 255;
            colours[3 * v + 2] = rgb[2] / 255;
          }
          rangeText = `hot ${formatReal(lo)} … ${formatReal(hi)} (2nd–98th percentile)`;
        }
        target.overlay = { name, kind, colours, values, labels, table, rangeText };
        surfBuildMesh(target);
        History.logEvent({ type: "surface-colours", file: name, surface: target.name, kind });
        renderObjectDrawerList();
        return `${name}: colours of ${target.name} (${rangeText})`;
      }
      function clearSurfaceOverlay(id) {
        const e = surfEntry(id);
        if (!e || !e.overlay) return;
        e.overlay = null;
        surfBuildMesh(e);
        renderObjectDrawerList();
      }

      // ---------- outlines on the slice views ----------
      // The cut of the triangles with the plane of slice s along view axis `axis` (display-grid voxels).
      // Vertices are taken to display-grid voxel coordinates with inv(anchorToWorld()) (the grid of the
      // crosshair), so the outline sits where the slice is in the world. For each triangle whose corners
      // lie on both sides of the plane, the two edge crossings are joined. A corner exactly on the plane
      // counts as above it, so neighbouring triangles agree and the outline has no gaps.
      // Returns a Float32Array of segments (u1, v1, u2, v2 in slice coordinates of voxelToSliceUV),
      // cached per entry and axis until the slice, the grid or the vertices change.
      function surfOutlineSegments(e, axis, s) {
        const G = m4Inv(anchorToWorld());
        const key = `${s}|${e.version}|${G.map((r) => r.join(",")).join(";")}|${NX},${NY},${NZ}`;
        const cached = e.cut[axis];
        if (cached && cached.key === key) return cached.segments;
        // vertices in display-grid voxels: only the coordinate along the axis for all of them, the
        // others for the corners of the crossing triangles
        const P = e.vertices,
          n = e.nVertices;
        const along = new Float32Array(n);
        const ga = G[axis];
        for (let v = 0; v < n; v++) along[v] = ga[0] * P[3 * v] + ga[1] * P[3 * v + 1] + ga[2] * P[3 * v + 2] + ga[3] - s;
        const out = [];
        const F = e.faces;
        const voxelOf = (v) => m4Apply(G, [P[3 * v], P[3 * v + 1], P[3 * v + 2]]);
        const crossing = (a, b) => {
          // point on edge a–b where `along` is 0 (linear in voxel coordinates, since G is affine)
          const t = along[a] / (along[a] - along[b]);
          const pa = voxelOf(a),
            pb = voxelOf(b);
          const q = [pa[0] + t * (pb[0] - pa[0]), pa[1] + t * (pb[1] - pa[1]), pa[2] + t * (pb[2] - pa[2])];
          return voxelToSliceUV(axis, q[0], q[1], q[2]);
        };
        for (let f = 0; f < F.length; f += 3) {
          const a = F[f],
            b = F[f + 1],
            c = F[f + 2];
          const sa = along[a] >= 0,
            sb = along[b] >= 0,
            sc = along[c] >= 0;
          if (sa === sb && sb === sc) continue;
          // the lone corner is the one on its own side; the segment joins its two edges
          let lone, o1, o2;
          if (sa !== sb && sa !== sc) [lone, o1, o2] = [a, b, c];
          else if (sb !== sa && sb !== sc) [lone, o1, o2] = [b, c, a];
          else [lone, o1, o2] = [c, a, b];
          const p1 = crossing(lone, o1),
            p2 = crossing(lone, o2);
          out.push(p1[0], p1[1], p2[0], p2[1]);
        }
        const segments = Float32Array.from(out);
        e.cut[axis] = { key, segments };
        return segments;
      }
      // Draws the outlines of the visible surfaces whose "Outline" is on (called by drawViewOverlays of
      // section 9, main-grid views only). Line width in screen px; slice coordinates (u, v) are voxel
      // positions, drawn at px(u + 0.5) as the voxels are.
      function surfDrawOutlines(v, ctx, m) {
        if (!surfUI.list.length) return;
        const axis = v.axis,
          s = state.cursor[axis];
        const px = (u) => m.offsetX + (u + 0.5) * m.scaleX,
          py = (r) => m.offsetY + (r + 0.5) * m.scaleY;
        for (const e of surfUI.list) {
          if (!e.outline || (e.mesh && !e.mesh.visible)) continue;
          const seg = surfOutlineSegments(e, axis, s);
          if (!seg.length) continue;
          ctx.save();
          ctx.strokeStyle = e.colour;
          ctx.lineWidth = surfUI.outlineWidth;
          ctx.lineCap = "round";
          ctx.beginPath();
          for (let q = 0; q < seg.length; q += 4) {
            ctx.moveTo(px(seg[q]), py(seg[q + 1]));
            ctx.lineTo(px(seg[q + 2]), py(seg[q + 3]));
          }
          ctx.stroke();
          ctx.restore();
        }
      }

      // ---------- the Objects rows and the ⋯ menu of a surface ----------
      function surfInfoText(e) {
        // (v5.0d, WP1c: file names in the placement text get their numbers on screen)
        const parts = [`${e.nVertices.toLocaleString()} vertices`, `${e.nFaces.toLocaleString()} triangles`, fileTagText(e.placement.text, e.placement.layer)];
        if (e.overlay) parts.push(`colours: ${e.overlay.name} (${e.overlay.rangeText})`);
        if (!e.outline) parts.push("no outline");
        return parts.join(" · ");
      }
      function renderSurfaceRows(container) {
        for (const e of surfUI.list) {
          const row = document.createElement("div");
          row.className = `bg-slate-900 border ${surfUI.selected === e.id ? "border-sky-700" : "border-slate-800"} rounded-lg p-2 flex items-center justify-between gap-1`;
          row.dataset.surfId = String(e.id);
          row.innerHTML = `
          <div class="flex items-center gap-2 min-w-0">
            <input type="checkbox" ${!e.mesh || e.mesh.visible ? "checked" : ""} data-surf-show aria-label="Show ${escapeHtml(e.name)}" />
            <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${e.colour}"></span>
            <div class="min-w-0">
              <div class="text-slate-200 font-medium truncate" title="${escapeHtml(e.name)}">${escapeHtml(e.name)}</div>
              <div class="text-fs10 text-slate-400 truncate" data-surf-info title="${escapeHtml(surfInfoText(e))}">${escapeHtml(surfInfoText(e))}</div>
            </div>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" data-surf-outline class="text-fs10 px-1.5 py-0.5 rounded bg-slate-800 ${e.outline ? "text-amber-300" : "text-slate-500"}" title="Outline on the slice views on or off">Outline</button>
            <button type="button" data-surf-menu class="text-fs10 px-1.5 py-0.5 rounded bg-slate-800 text-sky-300" title="Colours, opacity, placement, remove" aria-label="More for ${escapeHtml(e.name)}">⋯</button>
          </div>`;
          row.querySelector("[data-surf-show]").addEventListener("change", (ev) => setSurfaceVisible(e.id, ev.target.checked));
          row.querySelector("[data-surf-outline]").addEventListener("click", () => setSurfaceOutline(e.id, !e.outline));
          const menuBtn = row.querySelector("[data-surf-menu]");
          menuBtn.addEventListener("click", () => {
            const r = menuBtn.getBoundingClientRect();
            openSurfaceMenu(e.id, r.left, r.bottom + 2);
          });
          row.addEventListener("click", (ev) => {
            if (ev.target.closest("button, input")) return;
            surfUI.selected = e.id;
            renderObjectDrawerList();
          });
          container.appendChild(row);
        }
      }
      function openSurfaceMenu(id, x, y) {
        const e = surfEntry(id);
        if (!e) return;
        surfUI.selected = id;
        const items = [
          { label: `${e.outline ? "● " : "○ "}Outline on the slices`, run: () => setSurfaceOutline(id, !e.outline) },
          ...[1, 0.6, 0.3].map((o) => ({ label: `${e.opacity === o ? "● " : "○ "}Opacity ${Math.round(o * 100)} %`, run: () => setSurfaceOpacity(id, o) })),
          { sep: true },
          { label: "Colours from a file… (curv, sulc, thickness, .annot, GIFTI)", run: () => surfPickOverlay(id) },
          e.overlay ? { label: `Plain colour (drop ${e.overlay.name})`, run: () => clearSurfaceOverlay(id) } : null,
        ];
        if (e.choices && e.choices.length) {
          items.push({ sep: true });
          for (const c of e.choices)
            items.push({
              label: `${c.kind === e.placement.kind && (c.kind !== "volume" || c.layer === e.placement.layer) ? "● " : "○ "}Place: ${fileTagText(c.text, c.layer)}`,
              tip: "Where the stored coordinates are in the world (mm)",
              run: () => {
                surfPlaceEntry(e, c.M, { kind: c.kind, text: c.kind === "volume" ? `placed with the ${c.text}` : c.text, layer: c.layer || null });
                History.logEvent({ type: "surface-placed", file: e.name, placement: c.text });
                surfAfterChange();
              },
            });
        }
        items.push({ sep: true }, { label: "Remove surface", run: () => removeSurface(id) });
        openCtxMenu(items, x, y, e.name);
      }
      // A file picker for the colours of one surface (the Open dialog does the same with role "Surface colours")
      function surfPickOverlay(id) {
        const input = document.createElement("input");
        input.type = "file";
        input.onchange = async () => {
          const f = input.files && input.files[0];
          if (!f) return;
          try {
            showToast(`Opened ${await openSurfaceOverlayFile(f, id)}`);
          } catch (err) {
            showToast(`Surface colours ${f.name}: ${err.message}`);
          }
        };
        input.click();
      }
