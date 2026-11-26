// Quick node test of 31_surf_io.js (a developer aid; the official check is check_surf_io.py in Chrome,
// which also compares with nibabel, numpy and the MINC / FreeSurfer tools).
//
// Purpose: catch mistakes in the surface / MGH module within a second, without Chrome or Python.
// What it checks (one PASS / FAIL line each, exit code 1 when any fails), all on data made here:
//   1. surfFloat32Text gives text that reads back as the same float32 (random and special numbers);
//   2. base64 encode → decode is the identity for every length 0 … 40 and a random megabyte;
//   3. FreeSurfer surface write → read (with and without footer, useRealRAS), curv write → read;
//   4. surfTkrToScanner: a conformed footer gives a pure shift by cras; surfScannerToTkr is its inverse;
//      surfTkrToScannerForVolume(dims, vox2ras of the footer) gives the same matrix;
//   5. GIFTI write → read with Base64Binary and GZipBase64Binary, with a transform and metadata;
//   6. MNI .obj (ASCII) write → read; surfReadObj picks MNI or Wavefront by content;
//   7. binary STL: size and the first normal;
//   8. MGH and MGZ (bytes built here) of each voxel type, odd sizes, 2 frames;
//   9. refusals: wrong magic, cut-short files, unsupported GIFTI type, external GIFTI data.
// Inputs: none (synthetic numbers from a seeded random generator). Outputs: printed lines only.
// Dependencies: node ≥ 16 (tested with node 24) and the app's pako
//   (src/vendor/pako_2.1.0.min.js), which the module finds as the global `pako`.
// Example:
//   node src/stagec_modules/test_surf_io_node.js
"use strict";

const path = require("path");
// The module looks for the global `pako`, as on the app page where the vendor script defines it
globalThis.pako = require(path.join(__dirname, "..", "vendor", "pako_2.1.0.min.js"));
// the module lives in js/ (the app's sources) since 5.0c; a copy next to this test is used when present
const fs = require("fs");
const modulePath = fs.existsSync(path.join(__dirname, "31_surf_io.js")) ? path.join(__dirname, "31_surf_io.js") : path.join(__dirname, "..", "js", "31_surf_io.js");
const sio = require(modulePath);

const results = [];
function report(passed, text) {
  results.push(Boolean(passed));
  console.log((passed ? "PASS " : "FAIL ") + text);
}
// Runs fn and reports PASS when it throws an Error whose message holds every word of `words`
function expectError(fn, words, text) {
  try {
    fn();
    report(false, `${text}: no error was thrown`);
  } catch (e) {
    const message = e && e.message ? e.message : String(e);
    const ok = e instanceof Error && words.every((w) => message.toLowerCase().includes(w.toLowerCase()));
    report(ok, `${text}: "${message}"`);
  }
}
// Seeded random numbers in [0, 1) (mulberry32, as in test_mcubes_node.js)
function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = mulberry32(31);
// Two typed arrays hold the same bits (float32 compared as their 32-bit patterns, so −0 ≠ 0 and NaN = NaN)
function sameBits(a, b) {
  if (a.length !== b.length) return false;
  const ua = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  const ub = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  if (ua.length !== ub.length) return false;
  for (let k = 0; k < ua.length; k++) if (ua[k] !== ub[k]) return false;
  return true;
}
function maxMatrixDifference(A, B) {
  let worst = 0;
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) worst = Math.max(worst, Math.abs(A[r][c] - B[r][c]));
  return worst;
}
// A small closed surface: an octahedron (6 vertices, 8 faces, normals pointing out) scaled and shifted
function octahedron(scale, shift) {
  const v = [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1].map((x, k) => x * scale + shift[k % 3]);
  const f = [0, 2, 4, 2, 1, 4, 1, 3, 4, 3, 0, 4, 2, 0, 5, 1, 2, 5, 3, 1, 5, 0, 3, 5];
  return { vertices: Float32Array.from(v), faces: Uint32Array.from(f) };
}
// A random mesh: n vertices with random float32 coordinates (±150 mm) and m random faces
function randomMesh(n, m) {
  const vertices = new Float32Array(3 * n);
  for (let k = 0; k < vertices.length; k++) vertices[k] = (random() - 0.5) * 300;
  const faces = new Uint32Array(3 * m);
  for (let k = 0; k < faces.length; k++) faces[k] = Math.floor(random() * n);
  return { vertices, faces };
}

// ---------- 1. float32 text ----------
{
  let bad = 0;
  const specials = [0, -0, 1, -1, 0.1, 1e-38, 3.4e38, 1.17549435e-38, 1e-45, 123456.789, -98.7654321];
  for (let k = 0; k < 20000; k++) specials.push((random() - 0.5) * Math.pow(10, Math.floor(random() * 20) - 10));
  for (const value of specials) {
    const f = Math.fround(value);
    if (Math.fround(Number(sio.surfFloat32Text(f))) !== f) bad++;
  }
  report(bad === 0, `surfFloat32Text reads back as the same float32 for ${specials.length} numbers (${bad} wrong)`);
}

// ---------- 2. base64 ----------
{
  let bad = 0;
  for (let n = 0; n <= 40; n++) {
    const bytes = new Uint8Array(n).map(() => Math.floor(random() * 256));
    const text = sio.surfBase64Encode(bytes);
    if (text !== Buffer.from(bytes).toString("base64") || !sameBits(sio.surfBase64Decode(text, "test"), bytes)) bad++;
  }
  const big = new Uint8Array(1 << 20).map(() => Math.floor(random() * 256));
  const bigText = sio.surfBase64Encode(big);
  const bigOk = bigText === Buffer.from(big).toString("base64") && sameBits(sio.surfBase64Decode(bigText, "test"), big);
  report(bad === 0 && bigOk, `base64 round trip and agreement with node's Buffer for lengths 0-40 and 1 MiB (${bad} wrong)`);
}

// ---------- 3. FreeSurfer surface and curv ----------
const volumeInfo = sio.surfVolumeInfoFromVolume(
  [256, 256, 256],
  [
    [-1, 0, 0, 128 + 3.5],
    [0, 0, 1, -128 - 12.25],
    [0, -1, 0, 128 + 20.125],
    [0, 0, 0, 1],
  ],
  "/synthetic/orig.mgz",
);
{
  const mesh = randomMesh(1000, 2000);
  const bytes = sio.surfWriteFreeSurfer(mesh.vertices, mesh.faces, { createdBy: "created by test on today", volumeInfo });
  const back = sio.surfReadFreeSurfer(bytes);
  report(
    back.format === "freesurfer-triangles" && sameBits(back.vertices, mesh.vertices) && sameBits(back.faces, mesh.faces) && back.createdBy === "created by test on today",
    "FreeSurfer surface with footer: vertices and faces read back bit for bit, stamp kept",
  );
  report(
    back.volumeInfo && back.volumeInfo.valid && back.volumeInfo.cras.join() === volumeInfo.cras.join() && back.useRealRAS === false && back.footerProblem === null,
    `footer read back: cras ${back.volumeInfo && back.volumeInfo.cras.join(" ")}, head ${back.volumeInfo && back.volumeInfo.head.join(" ")}`,
  );
  const plain = sio.surfReadFreeSurfer(sio.surfWriteFreeSurfer(mesh.vertices, mesh.faces));
  report(plain.volumeInfo === null && plain.footerProblem === null && sameBits(plain.vertices, mesh.vertices), "FreeSurfer surface without footer: volumeInfo null, no problem");
  const real = sio.surfReadFreeSurfer(sio.surfWriteFreeSurfer(mesh.vertices, mesh.faces, { volumeInfo, useRealRAS: true }));
  report(real.useRealRAS === true && real.coordinateSpace === "scanner RAS", "useRealRAS 1 is read back as scanner RAS");
  const values = new Float32Array(1000).map(() => (random() - 0.5) * 8);
  const curv = sio.surfReadCurv(sio.surfWriteCurv(values, { nFaces: 2000 }));
  report(curv.format === "curv" && sameBits(curv.values, values) && curv.nFaces === 2000, "curv write → read: values bit for bit, face count kept");
}

// ---------- 4. surface RAS ↔ scanner RAS ----------
{
  const M = sio.surfTkrToScanner(volumeInfo);
  const shift = [
    [1, 0, 0, volumeInfo.cras[0]],
    [0, 1, 0, volumeInfo.cras[1]],
    [0, 0, 1, volumeInfo.cras[2]],
    [0, 0, 0, 1],
  ];
  report(maxMatrixDifference(M, shift) < 1e-9, `conformed footer: surface → scanner is a shift by cras (largest difference ${maxMatrixDifference(M, shift).toExponential(2)})`);
  const oblique = {
    head: [20],
    valid: true,
    validText: "1",
    filename: "",
    volume: [101, 77, 64],
    voxelsize: [0.9, 1.1, 2.5],
    xras: [0.8, 0.6, 0],
    yras: [-0.6, 0.8, 0],
    zras: [0, 0, 1],
    cras: [10, -20, 30],
  };
  const T = sio.surfTkrToScanner(oblique);
  const inverse = sio.surfScannerToTkr(oblique);
  const product = [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => T[r][0] * inverse[0][c] + T[r][1] * inverse[1][c] + T[r][2] * inverse[2][c] + T[r][3] * inverse[3][c]));
  const identity = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
  report(maxMatrixDifference(product, identity) < 1e-9, "oblique footer: surfScannerToTkr · surfTkrToScanner = identity");
  const viaVolume = sio.surfTkrToScannerForVolume(oblique.volume, sio.surfVolumeInfoVox2ras(oblique));
  report(maxMatrixDifference(viaVolume, T) < 1e-9, "surfTkrToScannerForVolume(dims, vox2ras) equals surfTkrToScanner(footer)");
}

// ---------- 5. GIFTI ----------
{
  const mesh = randomMesh(500, 900);
  const transform = { matrix: [[1, 0, 0, 0.5], [0, 1, 0, -0.25], [0, 0, 1, 1e-7], [0, 0, 0, 1]] };
  for (const encoding of ["Base64Binary", "GZipBase64Binary"]) {
    const xml = sio.giiWriteSurface(mesh.vertices, mesh.faces, { encoding, transform, metadata: { Name: "a <test> & more" }, pointsetMetadata: { AnatomicalStructurePrimary: "CortexLeft" } });
    const gii = sio.giiRead(xml);
    const surface = sio.giiSurface(gii);
    report(
      sameBits(surface.vertices, mesh.vertices) && sameBits(surface.faces, mesh.faces) && gii.metadata.Name === "a <test> & more" && surface.pointsetMetadata.AnatomicalStructurePrimary === "CortexLeft",
      `GIFTI ${encoding}: vertices, faces and metadata read back exactly`,
    );
    report(maxMatrixDifference(surface.transforms[0].matrix, transform.matrix) === 0, `GIFTI ${encoding}: transform read back exactly`);
  }
  // an ASCII, column-major file written by hand
  const ascii =
    '<?xml version="1.0"?><GIFTI Version="1.0" NumberOfDataArrays="1"><DataArray Intent="NIFTI_INTENT_SHAPE" DataType="NIFTI_TYPE_FLOAT32" ' +
    'ArrayIndexingOrder="ColumnMajorOrder" Dimensionality="2" Dim0="2" Dim1="3" Encoding="ASCII" Endian="LittleEndian"><Data>1 2 3 4 5 6</Data></DataArray></GIFTI>';
  const asciiRead = sio.giiRead(ascii).dataArrays[0];
  report(Array.from(asciiRead.data).join() === "1,3,5,2,4,6", `GIFTI ASCII column-major 2 × 3 becomes row-major 1,3,5,2,4,6 (got ${Array.from(asciiRead.data).join()})`);
  expectError(() => sio.giiRead(ascii.replace("NIFTI_TYPE_FLOAT32", "NIFTI_TYPE_FLOAT64")), ["NIFTI_TYPE_FLOAT64", "not supported"], "GIFTI FLOAT64 refused");
  expectError(() => sio.giiRead(ascii.replace('Encoding="ASCII"', 'Encoding="ExternalFileBinary" ExternalFileName="data.bin"')), ["external", "not supported"], "GIFTI ExternalFileBinary refused");
  expectError(() => sio.giiRead(ascii.slice(0, ascii.length - 20)), ["cut short"], "GIFTI cut short refused");
}

// ---------- 6. MNI and Wavefront .obj ----------
{
  const mesh = octahedron(10, [1, 2, 3]);
  const text = sio.surfWriteMniObj(mesh.vertices, mesh.faces, { colour: [1, 0.5, 0, 1] });
  const back = sio.surfReadObj(text);
  report(back.format === "mni-obj-ascii" && sameBits(back.vertices, mesh.vertices) && sameBits(back.faces, mesh.faces), "MNI .obj write → read: vertices and faces exact");
  report(Math.abs(back.normals[0] - 1) < 1e-6 && Math.abs(back.colours[1] - 0.5) < 1e-7, `MNI .obj normal of vertex 0 = ${Array.from(back.normals.slice(0, 3)).join(" ")} (expected 1 0 0)`);
  const wavefront = "# test\nv 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nvn 0 0 1\nf 1//1 2//1 3//1 4//1\n";
  const w = sio.surfReadObj(wavefront);
  report(w.format === "wavefront-obj" && Array.from(w.faces).join() === "0,1,2,0,2,3", `Wavefront quad fan-split into 0,1,2,0,2,3 (got ${Array.from(w.faces).join()})`);
  expectError(() => sio.surfReadObj("hello world\n"), ["not an .obj"], ".obj with unknown content refused");
}

// ---------- 7. STL ----------
{
  const mesh = octahedron(10, [0, 0, 0]);
  const stl = sio.surfWriteStl(mesh.vertices, mesh.faces);
  const dv = new DataView(stl.buffer);
  const n = [dv.getFloat32(84, true), dv.getFloat32(88, true), dv.getFloat32(92, true)];
  const expected = 1 / Math.sqrt(3);
  report(
    stl.length === 84 + 50 * 8 && dv.getUint32(80, true) === 8 && n.every((x) => Math.abs(x - expected) < 1e-6) && String.fromCharCode(...stl.slice(0, 5)) !== "solid",
    `STL: ${stl.length} bytes, 8 triangles, first normal ${n.map((x) => x.toFixed(4)).join(" ")}`,
  );
}

// ---------- 8. MGH / MGZ ----------
// Builds the bytes of an MGH file: header (BE), voxels (BE), optional scan parameters
function makeMgh(dims, nframes, typeCode, values, geometry, scanParameters) {
  const bytesPer = { 0: 1, 1: 4, 3: 4, 4: 2 }[typeCode];
  const count = dims[0] * dims[1] * dims[2] * nframes;
  const out = new Uint8Array(284 + count * bytesPer + (scanParameters ? 4 * scanParameters.length : 0));
  const dv = new DataView(out.buffer);
  dv.setInt32(0, 1, false);
  dims.forEach((d, k) => dv.setInt32(4 + 4 * k, d, false));
  dv.setInt32(16, nframes, false);
  dv.setInt32(20, typeCode, false);
  dv.setInt16(28, geometry ? 1 : 0, false);
  if (geometry) {
    geometry.voxelSize.forEach((x, k) => dv.setFloat32(30 + 4 * k, x, false));
    geometry.mdc.forEach((x, k) => dv.setFloat32(42 + 4 * k, x, false));
    geometry.cras.forEach((x, k) => dv.setFloat32(78 + 4 * k, x, false));
  }
  for (let n = 0; n < count; n++) {
    const at = 284 + n * bytesPer;
    if (typeCode === 0) dv.setUint8(at, values[n]);
    else if (typeCode === 1) dv.setInt32(at, values[n], false);
    else if (typeCode === 3) dv.setFloat32(at, values[n], false);
    else dv.setInt16(at, values[n], false);
  }
  if (scanParameters) scanParameters.forEach((x, k) => dv.setFloat32(284 + count * bytesPer + 4 * k, x, false));
  return out;
}
{
  const dims = [5, 4, 3];
  const geometry = { voxelSize: [1.5, 2, 2.5], mdc: [-1, 0, 0, 0, 0, -1, 0, 1, 0], cras: [3, -4, 5] };
  const kinds = { 0: [0, 255, Uint8Array], 1: [-2e9, 2e9, Int32Array], 3: [-1e3, 1e3, Float32Array], 4: [-32768, 32767, Int16Array] };
  for (const typeCode of [0, 1, 3, 4]) {
    const [low, high, ArrayType] = kinds[typeCode];
    const values = new ArrayType(dims[0] * dims[1] * dims[2] * 2);
    for (let n = 0; n < values.length; n++) values[n] = low + random() * (high - low);
    const bytes = makeMgh(dims, 2, typeCode, values, geometry, [2000, 0.15, 3.5, 900, 256]);
    for (const compressed of [false, true]) {
      const input = compressed ? pako.gzip(bytes) : bytes;
      const mgh = sio.mghRead(input);
      report(
        mgh.format === (compressed ? "mgz" : "mgh") && mgh.data instanceof ArrayType && sameBits(mgh.data, values) && mgh.nframes === 2 && mgh.scanParameters.fov === 256,
        `MGH ${compressed ? "gzip" : "plain"} type ${typeCode} (${mgh.typeName}): ${mgh.dims.join("×")}×${mgh.nframes} voxels exact, scan parameters read`,
      );
    }
  }
  const mgh = sio.mghRead(makeMgh(dims, 1, 3, new Float32Array(60), geometry, null));
  // voxel (w/2, h/2, d/2) must land on cras
  const centre = [2.5, 2, 1.5];
  const ras = [0, 1, 2].map((r) => mgh.vox2ras[r][0] * centre[0] + mgh.vox2ras[r][1] * centre[1] + mgh.vox2ras[r][2] * centre[2] + mgh.vox2ras[r][3]);
  report(ras.every((x, k) => Math.abs(x - geometry.cras[k]) < 1e-6) && mgh.scanParameters === null, `MGH vox2ras puts voxel (w/2, h/2, d/2) at cras: ${ras.join(" ")}`);
  const layout = sio.mghLayoutInfo(mgh, "test.mgh");
  report(layout.spatialDims.map((d) => d.length).join() === "3,4,5" && layout.affineOverride[0][0] === -1.5, `mghLayoutInfo: spatialDims ${layout.spatialDims.map((d) => d.name + "=" + d.length).join(" ")}`);
  const noGeometry = sio.mghRead(makeMgh([4, 6, 8], 1, 0, new Uint8Array(192), null, null));
  report(noGeometry.geometry === "freesurfer-default" && noGeometry.vox2ras[1][2] === 1 && noGeometry.vox2ras[2][1] === -1, "goodRASflag 0: FreeSurfer's LIA default");
  expectError(() => sio.mghRead(makeMgh(dims, 1, 3, new Float32Array(60), geometry, null).slice(0, 300)), ["cut short"], "MGH cut short refused");
  expectError(() => sio.mghRead(pako.gzip(makeMgh(dims, 1, 3, new Float32Array(60), geometry, null)).slice(0, 40)), ["compressed", "end"], "MGZ with cut-short compression refused");
  const wrong = makeMgh(dims, 1, 3, new Float32Array(60), geometry, null);
  new DataView(wrong.buffer).setInt32(0, 7, false);
  expectError(() => sio.mghRead(wrong), ["not an mgh", "version"], "MGH wrong version refused");
  const wrongType = makeMgh(dims, 1, 3, new Float32Array(60), geometry, null);
  new DataView(wrongType.buffer).setInt32(20, 10, false);
  expectError(() => sio.mghRead(wrongType), ["MRI_USHORT", "not supported"], "MGH type 10 refused");
}

// ---------- 9. refusals of FreeSurfer files ----------
{
  const mesh = randomMesh(50, 80);
  const bytes = sio.surfWriteFreeSurfer(mesh.vertices, mesh.faces);
  expectError(() => sio.surfReadFreeSurfer(bytes.slice(0, bytes.length - 5)), ["cut short"], "FreeSurfer surface cut short refused");
  const wrong = bytes.slice();
  wrong[2] = 0x00;
  expectError(() => sio.surfReadFreeSurfer(wrong), ["not a freesurfer surface", "FF FF FE"], "FreeSurfer surface wrong magic refused");
  const curv = sio.surfWriteCurv(new Float32Array(50));
  expectError(() => sio.surfReadCurv(curv.slice(0, 40)), ["cut short"], "curv cut short refused");
  expectError(() => sio.surfReadCurv(bytes), ["surface", "not per-vertex"], "surface given to the curv reader refused");
  const badFace = sio.surfWriteFreeSurfer(mesh.vertices, mesh.faces);
  new DataView(badFace.buffer).setInt32(badFace.length - 4, 50, false);
  expectError(() => sio.surfReadFreeSurfer(badFace), ["vertex 50"], "face with a vertex number past the end refused");
}

const failed = results.filter((ok) => !ok).length;
console.log(`node_surf_io: ${results.length} checks, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
