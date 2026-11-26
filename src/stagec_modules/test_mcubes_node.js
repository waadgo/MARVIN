// Quick node test of 30_mcubes.js (a developer aid; the official check is check_mcubes.py in Chrome).
//
// Purpose: catch mistakes in the marching-cubes module within a second, without Chrome or Python.
// What it checks (one PASS / FAIL line each, exit code 1 when any fails):
//   1. the case table: built without error, every case's triangles use only its crossed edges,
//      and the loop-length summary;
//   2. closed, consistently oriented meshes with the expected Euler number on small shapes
//      (one voxel, two voxels touching at an edge or a corner, a cube, a sphere) and on random 0/1
//      noise (seeded, several densities), also with smoothing and coarsening;
//   3. the sphere's enclosed volume against its voxel count;
//   4. the worker source: evaluated in a fresh node `vm` context with a fake `self`, it gives the
//      identical mesh as the direct call, transfers its buffers, and answers a bad request with ok: false.
// Inputs: none (synthetic volumes made here from a seeded random generator). Outputs: printed lines only.
// Dependencies: node ≥ 16 (tested with node 24).
// Example:
//   node src/stagec_modules/test_mcubes_node.js
"use strict";

const path = require("path");
const vm = require("vm");
// the module lives in js/ (the app's sources) since 5.0c; a copy next to this test is used when present
const fs = require("fs");
const modulePath = fs.existsSync(path.join(__dirname, "30_mcubes.js")) ? path.join(__dirname, "30_mcubes.js") : path.join(__dirname, "..", "js", "30_mcubes.js");
const mc = require(modulePath);

const results = [];
function report(passed, text) {
  results.push(Boolean(passed));
  console.log((passed ? "PASS " : "FAIL ") + text);
}

// Seeded random numbers in [0, 1) (mulberry32: a 32-bit state advanced by a fixed odd constant and
// mixed by multiplications and shifts; good enough for test data, the same in every JS engine).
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

// A label volume of NX·NY·NZ voxels where inside(i, j, k) is true gets label 1
function makeLabels(dims, inside) {
  const labels = new Uint8Array(dims[0] * dims[1] * dims[2]);
  let n = 0;
  for (let k = 0; k < dims[2]; k++)
    for (let j = 0; j < dims[1]; j++)
      for (let i = 0; i < dims[0]; i++, n++) if (inside(i, j, k)) labels[n] = 1;
  return labels;
}

// ---------- 1. the table ----------
const table = mc.MC_TABLE;
let tableOk = true;
for (let cubeCase = 0; cubeCase < 256; cubeCase++) {
  const used = new Set();
  for (let e = 0; e < 3 * table.counts[cubeCase]; e++) used.add(table.triangles[cubeCase * 16 + e]);
  for (let edge = 0; edge < 12; edge++) {
    const lowerInside = (cubeCase >> table.edgeLower[edge]) & 1;
    const upperInside = (cubeCase >> table.edgeUpper[edge]) & 1;
    if ((lowerInside !== upperInside) !== used.has(edge)) tableOk = false;
  }
}
const histogram = [];
for (let length = 3; length < 13; length++) if (table.loopHistogram[length]) histogram.push(`${table.loopHistogram[length]} of ${length}`);
report(tableOk, `table: each case's triangles use exactly its crossed edges; loops over the 256 cases: ${histogram.join(", ")}; most triangles in one case ${Math.max(...table.counts)}`);

// ---------- 2. and 3. meshes ----------
function checkMesh(name, dims, labels, opts, expectedEuler) {
  const result = mc.mcLabelMesh(labels, dims, 1, opts);
  const s = result.stats;
  const eulerOk = expectedEuler === null || s.eulerCharacteristic === expectedEuler;
  report(
    s.closed && s.oriented && eulerOk && s.volumeVoxels > 0,
    `${name}: ${s.triangleCount} triangles, closed ${s.closed}, oriented ${s.oriented}, Euler ${s.eulerCharacteristic}` +
      `${expectedEuler === null ? "" : ` (expected ${expectedEuler})`}, volume ${s.volumeVoxels.toFixed(2)} for ${s.labelVoxels} voxels, step ${s.step}, ${s.ms.toFixed(1)} ms`,
  );
  return result;
}
checkMesh("one voxel", [5, 5, 5], makeLabels([5, 5, 5], (i, j, k) => i === 2 && j === 2 && k === 2), {}, 2);
checkMesh("two voxels sharing an edge", [6, 6, 6], makeLabels([6, 6, 6], (i, j, k) => (i === 2 && j === 2 && k === 2) || (i === 3 && j === 3 && k === 2)), {}, 4);
checkMesh("two voxels sharing a corner", [6, 6, 6], makeLabels([6, 6, 6], (i, j, k) => (i === 2 && j === 2 && k === 2) || (i === 3 && j === 3 && k === 3)), {}, 4);
checkMesh("cube 4³ at the volume corner", [8, 8, 8], makeLabels([8, 8, 8], (i, j, k) => i < 4 && j < 4 && k < 4), {}, 2);
const sphereDims = [48, 48, 48];
const sphere = makeLabels(sphereDims, (i, j, k) => (i - 23.6) ** 2 + (j - 24.2) ** 2 + (k - 23.9) ** 2 <= 400);
const sphereMesh = checkMesh("sphere r = 20", sphereDims, sphere, {}, 2);
const volumeError = Math.abs(sphereMesh.stats.volumeVoxels - sphereMesh.stats.labelVoxels) / sphereMesh.stats.labelVoxels;
report(volumeError < 0.02, `sphere r = 20: volume error ${(100 * volumeError).toFixed(3)} % (limit 2 %)`);
checkMesh("sphere r = 20, sigma 1", sphereDims, sphere, { smooth: 1 }, 2);
checkMesh("sphere r = 20, maxTriangles forces step 2", sphereDims, sphere, { maxTriangles: 4000 }, 2);

for (const seed of [1, 2, 3]) {
  for (const density of [0.3, 0.5, 0.7]) {
    const random = mulberry32(seed);
    const dims = [17, 15, 13];
    const noise = makeLabels(dims, () => random() < density);
    checkMesh(`noise seed ${seed} density ${density}`, dims, noise, {}, null);
  }
}
const random = mulberry32(9);
const noiseDims = [20, 18, 16];
const noise = makeLabels(noiseDims, () => random() < 0.5);
checkMesh("noise, sigma 0.7", noiseDims, noise, { smooth: 0.7 }, null);
checkMesh("noise, step 2 'any'", noiseDims, noise, { step: 2, coarsen: "any" }, null);
const checkerDims = [10, 9, 8];
const checker = makeLabels(checkerDims, (i, j, k) => (i + j + k) % 2 === 0);
const checkerMesh = checkMesh("checkerboard (every voxel alone: 8 triangles, Euler 2 each)", checkerDims, checker, {}, null);
let checkerCount = 0;
for (const v of checker) checkerCount += v;
report(
  checkerMesh.stats.triangleCount === 8 * checkerCount && checkerMesh.stats.eulerCharacteristic === 2 * checkerCount,
  `checkerboard: ${checkerMesh.stats.triangleCount} triangles for ${checkerCount} voxels, Euler ${checkerMesh.stats.eulerCharacteristic}`,
);

// ---------- 4. the worker source ----------
const extracted = mc.mcExtractMask(sphere, sphereDims, 1, { smooth: 1 });
const direct = mc.mcMeshFromMask(extracted.mask, extracted.dims, extracted.origin, extracted.step, { smooth: 1 });
const replies = [];
const fakeSelf = {
  onmessage: null,
  postMessage(message, transfer) {
    replies.push({ message, transfer });
  },
};
const context = vm.createContext({ self: fakeSelf, performance, console });
vm.runInContext(mc.mcWorkerSource(), context);
const maskCopy = extracted.mask.slice();
fakeSelf.onmessage({ data: { id: 7, mask: maskCopy, dims: extracted.dims, origin: extracted.origin, step: extracted.step, smooth: 1, level: 0.5 } });
fakeSelf.onmessage({ data: { id: 8, mask: "not a mask" } });
const good = replies[0].message;
function sameArray(a, b) {
  if (a.length !== b.length) return false;
  for (let q = 0; q < a.length; q++) if (a[q] !== b[q]) return false;
  return true;
}
const identical = good.ok && sameArray(good.positions, direct.positions) && sameArray(good.normals, direct.normals) && sameArray(good.indices, direct.indices);
report(
  identical && good.id === 7 && replies[0].transfer.length === 3 && good.stats.closed,
  `worker source (${mc.mcWorkerSource().length} characters) in a vm context: identical mesh ${identical}, id ${good.id}, 3 buffers transferred, closed ${good.stats.closed}`,
);
const bad = replies[1].message;
report(bad.ok === false && bad.id === 8 && /Uint8Array/.test(bad.error), `worker, bad request: ok ${bad.ok}, error "${bad.error}"`);

const failed = results.filter((passed) => !passed).length;
console.log(`node_mcubes: ${results.length} checks, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
