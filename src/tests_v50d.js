// v5.0d tests (stage D)
//   #v50d          WP1 part 1: the Register columns follow the Files list (order, grip ⠿ on each column head,
//                  "Move left" / "Move right", one moving volume everywhere, Display <-> Register round trips);
//                  WP1 part 2: the "connection matrix" (every display control changed while Register is shown:
//                  the column picture, the column's colour bar and Merged follow in the next frame, and a
//                  round trip to Display changes nothing);
//                  WP1c part 6: file numbers by place (#1 = the bottom row of the Files list), the number before
//                  every file name (a scan of the page, the dialogs and the toasts), live values in Register
//                  (value list, column lines, status line), the order kept in a project;
//                  WP1b part 5 (run before part 6): label files in Register (each sits on a volume, its
//                  host: drawn on the host's column and in Merged with the host's transform, the warning
//                  and "Give … the transform of …", the readout, the host kept in project.json)
//   #v50d=labels   part 5 alone
//   #v50d=labshot  a state for a screenshot (no checks): Register with ref the target and mov moved by
//                  fs_mov_to_ref.xfm, mov_labels on mov, the crosshair on a voxel of label 1 (plan WP1b,
//                  "one screenshot of Register with mov_labels on mov (synthetic data) looked at")
//   #v50d=numbers  part 6 alone
//                  WP2 part 3 (run after part 6): opening files from pasted paths: any folder above the
//                  files can be allowed (its full path worked out from the names, no typed path), the
//                  folder chain and one sentence in the dialog, the Details fold and "Copy details", the
//                  parsing cases (quotes, file:///, UNC, WSL /mnt/k, mixed separators, csv header, #
//                  comments), "Allow <folder> again", L.givenPath in the Files list and the Header dialog
//   #v50d=paths    part 3 alone
//                  WP4 part 7 (run after part 3): the transform types of MNI register in the Landmarks
//                  section: the "Transform type" menu (six entries in register's order, their second line),
//                  greyed types with the reason (3 pairs, one line, one plane; before WP5 also the
//                  thin-plate spline), the 10-number fit of a known case, the Parameters fold, Save .xfm,
//                  Apply / Undo / Redo / Fine-tune with 10, the four 5.0c kind keys
//   #v50d=kinds    part 7 alone
//   #v50d=launcher WP3 part 4: files sent by the launcher marvin_open.py (run on the address
//                  test.html?launcher=<key>: serve.py answers the launcher's /api routes)
//   #v50d=tps      WP5 part 8: thin-plate splines in the page: the type in the menu, the fit through every
//                  landmark, leave-one-out, Apply as a warp of the moving volume (Display and Merged drawn
//                  through it, live while landmarks move), Undo / Redo, the WARPED mark, "Remove the warp",
//                  Save / load .xfm, Resample & save (files for check_tps.py), a TIME line (not in the
//                  full #v50d: its own line v50d_tps)
//   #v50d=kindshot, #v50d=kindshot3   states for a screenshot of the Landmarks section (no checks): the
//                  known 10-number case with 8 pairs (type 10, Parameters open) or with 3 pairs (type 6)
//   #v50d=narrow   WP1: five volumes in a 1180 px window (run with SIZE=1180,963): the columns scroll and the
//                  target's column stays on screen; the grip also works with a finger
//   #v50d=text     WP0 / WP6: words and controls really on screen in three states (run with SIZE=1600,1199,
//                  which gives the 1600 x 1056 page area of plan section 4); lines TEXTLOAD, no pass / fail
//   #v50d=diag     a measurement, not part of the full run: which pixels of the Register pictures differ
//                  after a redraw, a round trip, a sampling change (lines DIAG, no pass / fail)
//
// How to read the result lines. A check whose text starts with "[new in 5.0d]" describes behaviour that
// 5.0c does not have: on the unchanged 5.0c code exactly these checks FAIL (this is how WP0 proves that
// the suite sees the faults), and every other check passes. After WP1 all of them pass. The mark stays in
// the text as a record of what stage D changed.
//
// The parts of the page that WP1 adds, as these tests expect them (written before the code):
//   - each volume column head holds a grip:   <span class="dp-grip dp-reg-grip" data-reg-grip="<layer id>">⠿</span>
//   - while a column is dragged a line shows where it will land:   #regDropLine (hidden otherwise)
//   - a right-click (long press on a touch screen) on a volume column head opens the page's menu (#ctxMenu)
//     with "Move left" and "Move right"
//   - the target keeps the class dp-reg-target and its badge (.dp-reg-badge) wherever its column stands
//
// Synthetic data only (testdata/ from mkdata50.py and mkdata.py: rA, rB, rC, g1mm, ref, mov, mov_labels with its
// colour table, mov_labels_LAS, fs_mov_to_ref.xfm, r_landmarks.json; from mkdata50d.py: launcher/a b#c&d+e%f.txt,
// tps_target.mnc, tps_moving.mnc, tps_landmarks.json).
(function () {
  const T = window.V4TESTS;
  const H = () => window.__T;
  const out = (s) => H().out(s);
  const expect = (c, w) => H().expect(!!c, w);
  // a check that fails on 5.0c by design (see the header)
  const NEW = "[new in 5.0d] ";
  const expectNew = (c, w) => H().expect(!!c, NEW + w);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // two animation frames: everything the page drew "in the next frame" is on screen
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  // frames plus 250 ms: also the parts that are refreshed by a short timer (the Files list: 30 ms)
  const settle = async () => {
    await frame();
    await sleep(250);
    await frame();
  };
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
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
  // one pointer event as the page sees it; o.type = "mouse" (default), "touch" or "pen"
  function ptr(el, type, x, y, o = {}) {
    el.dispatchEvent(
      new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: o.id ?? 7, pointerType: o.type || "mouse", button: type === "pointermove" ? -1 : 0, buttons: type === "pointerup" ? 0 : 1, isPrimary: true }),
    );
  }
  // a key press as the page sees it (Escape, Ctrl+Z, the radial menu's letters)
  const key = (k, o = {}) => {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...o }));
    window.dispatchEvent(new KeyboardEvent("keyup", { key: k, bubbles: true }));
  };
  function shown(el) {
    if (!el || !el.isConnected) return false;
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.visibility === "hidden" || cs.display === "none") return false;
    }
    return true;
  }
  function stubDialogs() {
    window.downloadBlob = (blob, name) => (T.lastDownload = { blob, name });
    window.confirm = () => true;
    window.prompt = () => "";
  }
  const centreOf = (el) => {
    const r = el.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  };
  const pStr = (L) => JSON.stringify(L.xfm.p);
  // landmarks of mkdata50.py's r_landmarks.json into the landmark list (as tests_v50c.js does, without noise)
  function lmLoadDoc(doc, layersByKey) {
    lmUI.list = [];
    lmUI.seq = 0;
    lmUI.active = null;
    recUI.steps = [];
    recUI.pos = 0;
    for (const d of doc.landmarks) {
      const lm = lmNew(d.name);
      for (const [k, L] of Object.entries(layersByKey)) lmSetPoint(lm, L, d[k].slice());
    }
    lmChanged();
  }

  // ======================================================================================
  // Words and controls that are really on screen (clipped by the window and by scrolling parents).
  // From plan section "WP0", step 4; used again in WP6 to measure the makeover.
  function shownRect(el) {
    const r = el.getBoundingClientRect();
    let b = { l: Math.max(0, r.left), t: Math.max(0, r.top), r: Math.min(innerWidth, r.right), b: Math.min(innerHeight, r.bottom) };
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.display === "none" || cs.visibility === "hidden" || +cs.opacity === 0) return null;
      if (cs.overflowX !== "visible" || cs.overflowY !== "visible") {
        const q = p.getBoundingClientRect();
        b = { l: Math.max(b.l, q.left), t: Math.max(b.t, q.top), r: Math.min(b.r, q.right), b: Math.min(b.b, q.bottom) };
      }
    }
    return b.r - b.l > 1 && b.b - b.t > 1 ? b : null;
  }
  function elShown(el) {
    const cs = getComputedStyle(el);
    return cs.display !== "none" && cs.visibility !== "hidden" && +cs.opacity !== 0 && el.getClientRects().length > 0 && !!shownRect(el);
  }
  function textLoad() {
    let words = 0;
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const t = n.nodeValue.trim(),
        el = n.parentElement;
      if (!t || !el || ["SCRIPT", "STYLE", "OPTION", "TEMPLATE"].includes(el.tagName) || !elShown(el)) continue;
      words += t.split(/\s+/).length;
    }
    const controls = [...document.querySelectorAll("button, input, select, textarea, [role=button], [role=tab], [role=radio], summary, a[href]")].filter(elShown).length;
    return { words, controls };
  }
  T.textLoad = textLoad; // WP6 calls it from its own part

  // ======================================================================================
  // What Register shows, read from the page (never from the code's own lists)
  const colEls = () => $$("#regCols .dp-reg-col");
  // the layer whose column this is (data-reg-col holds the id of the column's space: "vol<layer id>")
  const layerOfCol = (el) => layers.find((L) => `vol${L.id}` === el.dataset.regCol) || null;
  // A file's name as the checks write it: without its ending ("rA.nii.gz" -> "rA"). The page shows the
  // whole name; the short form only keeps the expected lists below readable.
  const short = (name) => String(name).replace(/\.(nii|mnc|mgh|mgz)(\.gz)?$/, "");
  const nm = (L) => (L ? short(L.name) : "none");
  // names of the columns, left to right as they stand in the page ("Merged" for the Merged column)
  const cols = () => colEls().map((el) => (el.classList.contains("dp-reg-merged") ? "Merged" : layerOfCol(el) ? nm(layerOfCol(el)) : "?"));
  const colOf = (L) => colEls().find((el) => layerOfCol(el) === L) || null;
  // the columns that carry the target mark (class and badge)
  const targetCols = () => colEls().filter((el) => el.classList.contains("dp-reg-target") && el.querySelector(".dp-reg-badge")).map((el) => (layerOfCol(el) ? nm(layerOfCol(el)) : "?"));
  const moving = () => nm(regMoving());
  const order = () => layers.map(nm).join(",");
  // rows of the Files list, top to bottom (the list shows `layers` reversed)
  const fileRows = () =>
    $$("#layersPanelBody .dp-layer-row[data-layer]")
      .filter((r) => r.dataset.layer !== "seg")
      .map((r) => (findLayer(Number(r.dataset.layer)) ? nm(findLayer(Number(r.dataset.layer))) : "?"));
  const rowOf = (L) => $(`#layersPanelBody .dp-layer-row[data-layer="${L.id}"]`);
  const gripOf = (L) => {
    const c = colOf(L);
    return c ? c.querySelector("[data-reg-grip]") : null;
  };
  // rule 2 of WP1, worked out here from the page's state: the selected file when it is a visible
  // volume other than the target, otherwise the top-most visible volume that is not the target
  function ruleMoving() {
    const t = regTarget();
    const vols = layers.filter((L) => L.kind === "volume" && L.visible);
    if (selectedLayer && selectedLayer !== t && vols.includes(selectedLayer)) return selectedLayer;
    return [...vols].reverse().find((L) => L !== t) || null;
  }
  // what the Transform panel, Merged's select and the landmark table name as the moving volume
  const panelLayerId = () => {
    const b = $("#alignPanelBody");
    const s = b && b.querySelector('select[data-a="layer"]');
    return b && s && b.dataset.layer === s.value ? s.value : `panel ${b && b.dataset.layer} / select ${s && s.value}`;
  };
  const mergedSelectId = () => {
    const s = $("#regCols select[data-reg-moving]");
    return s ? s.value : "no select";
  };
  const lmMovingText = () => {
    const b = $("#lmPanelBody b.text-emerald-300");
    return b ? b.textContent.trim() : "none";
  };
  // every place that names the moving volume agrees with L
  const allNameMoving = (L) => !!L && regMoving() === L &&alignUI.layer === L && panelLayerId() === String(L.id) && mergedSelectId() === String(L.id) && lmMovingText().endsWith(L.name);
  // (the Transform panel and Merged's select are reported by the name of the file whose id they hold)
  const byId = (id) => (findLayer(Number(id)) ? nm(findLayer(Number(id))) : String(id));
  const movingReport = () => `Merged shows ${moving()}, Transform panel ${byId(panelLayerId())}, Merged's select ${byId(mergedSelectId())}, landmark table "${lmMovingText()}", selected file ${nm(selectedLayer)}`;
  async function roundTrip() {
    setWorkspaceMode("display");
    await settle();
    setWorkspaceMode("register");
    await settle();
    await settle();
  }
  // Drag the grip of L's column head sideways to the screen position toX (pointer events, as a person
  // does it). drop = false leaves the drag open (for the Esc check). Returns false when there is no grip.
  async function dragGrip(L, toX, { drop = true, id = 51, type = "mouse" } = {}) {
    const g = gripOf(L);
    if (!g) return false;
    const [gx, gy] = centreOf(g);
    ptr(g, "pointerdown", gx, gy, { id, type });
    ptr(g, "pointermove", gx + 10, gy, { id, type });
    ptr(g, "pointermove", toX, gy, { id, type });
    await frame();
    if (drop) ptr(g, "pointerup", toX, gy, { id, type });
    return true;
  }
  // The menu of a volume column head (right-click): its buttons, or [] when no menu opened
  function openHeadMenu(L) {
    closeCtxMenu();
    const c = colOf(L);
    const head = c && c.querySelector(".dp-reg-title");
    if (!head) return [];
    const r = head.getBoundingClientRect();
    head.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 6, button: 2 }));
    const m = $("#ctxMenu");
    return m && !m.classList.contains("hidden") ? [...m.querySelectorAll("button[data-n]")] : [];
  }
  const menuItem = (items, text) => items.find((b) => b.textContent.trim().startsWith(text)) || null;
  // Choose the moving volume in Merged's select, as a person does (this path works in 5.0c too)
  async function chooseInMerged(L) {
    const s = $("#regCols select[data-reg-moving]");
    if (!s) return false;
    s.value = String(L.id);
    s.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
    return true;
  }

  // ======================================================================================
  // Pictures. A snapshot keeps the pixels of a canvas, and two snapshots are compared pixel by pixel.
  // Measured on 5.0c (Nov 13 2026, part #v50d=diag below): a plain redraw of a view can change about 400
  // pixels on the outline of the brain by ONE grey level of 255 (for example 5,7,10 -> 4,6,9), back and
  // forth between two states. Nobody can see that, and it is not a stage D matter. So two pictures count
  // as "the same" when no pixel differs by more than PIC_TOL levels in any channel, and as "changed" when
  // at least PIC_MIN pixels do. Anything between fails both kinds of check.
  const PIC_TOL = 2;
  const PIC_MIN = 20;
  function grab(c) {
    if (!c || !c.isConnected || !c.width || !c.height) return null;
    return { w: c.width, h: c.height, d: c.getContext("2d").getImageData(0, 0, c.width, c.height).data };
  }
  // number of pixels that differ by more than PIC_TOL levels (Infinity: a picture is missing or resized)
  function picDiff(a, b) {
    if (!a || !b || a.w !== b.w || a.h !== b.h) return Infinity;
    let n = 0;
    for (let i = 0; i < a.d.length; i += 4) {
      if (Math.abs(a.d[i] - b.d[i]) > PIC_TOL || Math.abs(a.d[i + 1] - b.d[i + 1]) > PIC_TOL || Math.abs(a.d[i + 2] - b.d[i + 2]) > PIC_TOL || Math.abs(a.d[i + 3] - b.d[i + 3]) > PIC_TOL) n++;
    }
    return n;
  }
  const picSame = (a, b) => picDiff(a, b) === 0;
  // the axial view of a column (axis 2), as shown on screen
  const axialOf = (sp) => {
    const v = sp && sp.views.find((x) => x.axis === 2);
    return v ? v.canvas : null;
  };
  // The colour bar of L's column: one pixel at 75 % of its width, the colour the column's own settings
  // give at that place, and the two numbers under the bar with the numbers they must show
  function barState(L) {
    const c = $(`[data-reg-cbar-canvas="${L.id}"]`);
    if (!c || !c.width || !c.height) return null;
    const x = Math.floor(c.width * 0.75),
      y = Math.floor(c.height / 2);
    const px = new Uint32Array(c.getContext("2d").getImageData(x, y, 1, 1).data.buffer)[0];
    const d = layerDisp(L); // (a shared object for the volume the Colour panel edits: read it at once)
    const want = getLUT32(LUT_NAMES[d.lutName] ? d.lutName : "gray", d.lutInvert)[Math.min(255, Math.floor((x / (c.width - 1)) * 255))];
    const lo = $(`[data-reg-lo="${L.id}"]`),
      hi = $(`[data-reg-hi="${L.id}"]`);
    return { px, want, lo: lo ? lo.textContent : "", hi: hi ? hi.textContent : "", wantLo: layerRealText(L, d.lutMin), wantHi: layerRealText(L, d.lutMax) };
  }
  const barOK = (b) => !!b && b.px === b.want && b.lo === b.wantLo && b.hi === b.wantHi;
  const barText = (b) => (b ? `pixel ${(b.px >>> 0).toString(16)} (settings give ${(b.want >>> 0).toString(16)}), numbers ${b.lo} … ${b.hi} (settings give ${b.wantLo} … ${b.wantHi})` : "no colour bar");
  // everything one line of the connection matrix compares
  function snap(L, other) {
    return {
      col: grab(axialOf(regUI.spaces.get(L.id))),
      other: other ? grab(axialOf(regUI.spaces.get(other.id))) : null,
      merged: grab(axialOf(regUI.merged_sp)),
      bar: barState(L),
      cols: cols().join(","),
      moving: moving(),
    };
  }
  const said = (want) => (want === true ? "changes" : want === false ? "stays the same" : "(not judged)");
  const barSame = (a, b) => !!a && !!b && a.px === b.px && a.lo === b.lo && a.hi === b.hi;
  // One line of the connection matrix. `act` changes one control while Register is shown.
  //   want.col / want.merged: true = the picture must change, false = it must stay the same,
  //     undefined = only reported (the effect is not part of the rule)
  //   want.otherLayer: a volume whose column must not change (the Colour panel edits one volume only)
  //   want.newIn: the parts that fail on 5.0c ("col", "bar", "merged", "trip"): their checks carry the mark
  //   want.trip === false: no round trip for this line (used inside a series, to save time)
  // The pictures are read two animation frames after the control changed ("in the next frame"), before
  // any timer of the page had time to run. Returns the snapshots, for checks that need them afterwards.
  async function matrixLine(name, L, act, want = {}) {
    const isNew = (part) => (want.newIn || []).includes(part);
    const check = (part, cond, text) => (isNew(part) ? expectNew : expect)(cond, `${name}: ${text}`);
    const s0 = snap(L, want.otherLayer);
    try {
      await act();
    } catch (err) {
      // a control that is not there is a failed check, not the end of the suite
      expect(false, `${name}: the control could not be used (${err.message})`);
      return { s0, s1: s0, s2: s0 };
    }
    await frame();
    const s1 = snap(L, want.otherLayer);
    const dCol = picDiff(s0.col, s1.col),
      dMerged = picDiff(s0.merged, s1.merged);
    if (want.col !== undefined) check("col", want.col ? dCol >= PIC_MIN : dCol === 0, `the picture of ${nm(L)}'s column ${said(want.col)} in the next frame (${dCol} pixels differ)`);
    else out(`${name}: the picture of ${nm(L)}'s column: ${dCol} pixels differ (not judged)`);
    check("bar", barOK(s1.bar), `the colour bar of ${nm(L)}'s column shows its colour map and window in the next frame (${barText(s1.bar)})`);
    if (want.merged !== undefined) check("merged", want.merged ? dMerged >= PIC_MIN : dMerged === 0, `Merged ${said(want.merged)} in the next frame (${dMerged} pixels differ)`);
    else out(`${name}: Merged: ${dMerged} pixels differ (not judged)`);
    if (want.otherLayer) check("other", picSame(s0.other, s1.other), `the picture of ${nm(want.otherLayer)}'s column stays the same (${picDiff(s0.other, s1.other)} pixels differ)`);
    await settle();
    let s2 = s1;
    if (want.trip !== false) {
      const s1b = snap(L, want.otherLayer); // after the page's timers: what the round trip must keep
      await roundTrip();
      s2 = snap(L, want.otherLayer);
      const parts = [];
      if (!picSame(s1b.col, s2.col)) parts.push(`the column picture (${picDiff(s1b.col, s2.col)} pixels differ)`);
      if (!picSame(s1b.merged, s2.merged)) parts.push(`Merged (${picDiff(s1b.merged, s2.merged)} pixels differ)`);
      if (s2.cols !== s1b.cols) parts.push(`the columns (${s1b.cols} → ${s2.cols})`);
      if (s2.moving !== s1b.moving) parts.push(`the moving volume (${s1b.moving} → ${s2.moving})`);
      if (!barSame(s1b.bar, s2.bar)) parts.push(`the colour bar (${barText(s1b.bar)} → ${barText(s2.bar)})`);
      check("trip", parts.length === 0, `going to Display and back changes nothing (column picture, colour bar, Merged, columns, moving volume)${parts.length ? `; changed: ${parts.join("; ")}` : ""}`);
    }
    return { s0, s1, s2 };
  }

  // ======================================================================================
  // #v50d=text : words and controls on screen (plan section 4), no pass / fail except "it could be counted"
  async function textPart() {
    const line = (state, t) => out(`TEXTLOAD state="${state}" words=${t.words} controls=${t.controls} page=${innerWidth}x${innerHeight}`);
    await settle();
    const t0 = textLoad();
    line("start screen", t0);
    await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    setWorkspaceMode("display");
    await settle();
    await settle();
    const t1 = textLoad();
    line("Display, 3 volumes", t1);
    setWorkspaceMode("register");
    await settle();
    await settle();
    const t2 = textLoad();
    line("Register, 3 volumes", t2);
    out(`TEXTLOAD plan section 4 (5.0c, 1600x1056): start screen 416 words / 99 controls; Display, 3 volumes 301 / 78; Register, 3 volumes 327 / 105`);
    expect([t0, t1, t2].every((t) => t.words > 20 && t.controls > 5), `the text counter counted the three states (${[t0, t1, t2].map((t) => `${t.words} words, ${t.controls} controls`).join("; ")})`);
    setWorkspaceMode("display");
    await settle();
  }

  // ======================================================================================
  // #v50d=narrow : five volumes in a 1180 px window (the iPad's width in landscape)
  async function narrowPart() {
    const [A, B, C, G, R] = await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz", "g1mm.nii.gz", "ref.nii.gz"]);
    expect(A && B && C && G && R, `opened five volumes: ${order()} (page ${innerWidth}x${innerHeight})`);
    setWorkspaceMode("register");
    await settle();
    await settle();
    const box = $("#regCols");
    const inBox = (el) => {
      const r = el.getBoundingClientRect(),
        b = box.getBoundingClientRect();
      return r.left >= b.left - 1 && r.right <= b.right + 1;
    };
    expect(innerWidth <= 1200 && box.scrollWidth > box.clientWidth + 10, `five volumes and Merged do not fit side by side: the columns scroll sideways (${box.scrollWidth} > ${box.clientWidth} px)`);
    // the target is file #1 (as opened): scrolled to the right end, its column stays at the left edge
    box.scrollLeft = box.scrollWidth;
    await settle();
    {
      const t = colOf(A).getBoundingClientRect(),
        b = box.getBoundingClientRect(),
        m = colEls()[colEls().length - 1].getBoundingClientRect();
      expect(regTarget() === A && Math.abs(t.left - b.left) < 1.5, `target rA (#1), scrolled to the right end: the target's column stays at the left edge (left ${t.left.toFixed(0)} px, the row of columns starts at ${b.left.toFixed(0)} px)`);
      expect(m.right <= b.right + 1, `scrolled to the right end: Merged is on screen`);
    }
    // the target in the middle (#3): the columns keep the order of the files, the target stays on screen
    regSetTarget(C);
    await settle();
    await settle();
    expectNew(cols().join(",") === "rA,rB,rC,g1mm,ref,Merged" && targetCols().join(",") === "rC", `target rC (#3): the columns stay in the order of the files (${cols().join(", ")}; target mark on ${targetCols().join(", ") || "none"})`);
    box.scrollLeft = 0;
    await settle();
    expect(colOf(C) && inBox(colOf(C)), `target rC (#3), not scrolled: the target's column is on screen`);
    box.scrollLeft = box.scrollWidth;
    await settle();
    expect(colOf(C) && inBox(colOf(C)), `target rC (#3), scrolled to the right end: the target's column is on screen`);
    // the target as the last volume (#5): still on screen without scrolling (it sticks to the right edge)
    regSetTarget(R);
    await settle();
    await settle();
    box.scrollLeft = 0;
    await settle();
    expectNew(cols().join(",") === "rA,rB,rC,g1mm,ref,Merged", `target ref (#5): the columns stay in the order of the files (${cols().join(", ")})`);
    expect(colOf(R) && inBox(colOf(R)), `target ref (#5), not scrolled: the target's column is on screen`);
    box.scrollLeft = box.scrollWidth;
    await settle();
    expect(colOf(R) && inBox(colOf(R)), `target ref (#5), scrolled to the right end: the target's column is on screen`);
    // a finger on the grip: rB one place to the right
    box.scrollLeft = 0;
    await settle();
    {
      const next = colOf(C);
      const did = next && (await dragGrip(B, centreOf(next)[0] + 10, { id: 61, type: "touch" }));
      await frame();
      expectNew(did && order() === "rA,rC,rB,g1mm,ref" && cols().join(",") === "rA,rC,rB,g1mm,ref,Merged", `a finger drags rB's grip one place to the right: files ${order()}; columns ${cols().join(", ")}`);
    }
    setWorkspaceMode("display");
    await settle();
  }

  // ======================================================================================
  // #v50d=diag : a measurement, no pass / fail. For each step it reports how many pixels of the axial
  // pictures of rA's column, rC's column and Merged differ at all (no tolerance), where, and by how much.
  // It is the evidence for PIC_TOL above (a plain redraw moves about 400 outline pixels by one grey
  // level) and for two expectations of the matrix: the sampling setting changes Merged only, and the
  // rigid landmark fit of rC leaves 0.81 mm (rC was made with a scale, rB with a rigid transform).
  async function diagPart() {
    const [A, B, C] = await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    setLeftSection("files", true);
    setLeftSection("xfm", true);
    setLeftSection("lm", true);
    setWorkspaceMode("register");
    await settle();
    await settle();
    await chooseInMerged(C);
    await settle();
    const grab = (L) => {
      const c = axialOf(L ? regUI.spaces.get(L.id) : regUI.merged_sp);
      return { w: c.width, h: c.height, d: c.getContext("2d").getImageData(0, 0, c.width, c.height).data };
    };
    const viewState = (L) => {
      const sp = L ? regUI.spaces.get(L.id) : regUI.merged_sp;
      const v = sp.views.find((x) => x.axis === 2);
      return JSON.stringify({ zoom: v.zoom, panX: v.panX, panY: v.panY, cursor: sp.cursor || sp.cur || null });
    };
    const diff = (a, b) => {
      if (a.w !== b.w || a.h !== b.h) return `size ${a.w}x${a.h} vs ${b.w}x${b.h}`;
      let n = 0, x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1, maxd = 0, ex = "";
      for (let i = 0; i < a.d.length; i += 4) {
        const dd = Math.max(Math.abs(a.d[i] - b.d[i]), Math.abs(a.d[i + 1] - b.d[i + 1]), Math.abs(a.d[i + 2] - b.d[i + 2]), Math.abs(a.d[i + 3] - b.d[i + 3]));
        if (dd) {
          n++;
          const p = i / 4, x = p % a.w, y = Math.floor(p / a.w);
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
          if (dd > maxd) { maxd = dd; ex = `(${x},${y}) ${[...a.d.slice(i, i + 4)]} -> ${[...b.d.slice(i, i + 4)]}`; }
        }
      }
      return n ? `${n} px differ, box x ${x0}..${x1} y ${y0}..${y1}, largest step ${maxd} at ${ex}` : "identical";
    };
    const step = async (name, act, Ls = [A, C, null]) => {
      const before = Ls.map(grab), vs0 = Ls.map(viewState);
      await act();
      await settle();
      const after = Ls.map(grab), vs1 = Ls.map(viewState);
      Ls.forEach((L, i) => out(`DIAG ${name}: ${L ? L.name : "Merged"}: ${diff(before[i], after[i])}${vs0[i] !== vs1[i] ? ` | view ${vs0[i]} -> ${vs1[i]}` : ""}`));
    };
    out(`DIAG view of rA: ${viewState(A)}`);
    out(`DIAG Move tool ${alignUI.mode}, active view ${regUI.activeView ? "set" : "none"}, device pixel ratio ${devicePixelRatio}`);
    await step("nothing (settle only)", async () => {});
    await step("markViewsDirty()", async () => markViewsDirty());
    await step("markViewsDirty() again", async () => markViewsDirty());
    await step("changeLUT hot then gray", async () => { changeLUT("hot"); await settle(); changeLUT("gray"); });
    await step("round trip", async () => roundTrip());
    await step("nothing after round trip", async () => {});
    await step("markViewsDirty() after round trip", async () => markViewsDirty());
    await step("round trip 2", async () => roundTrip());
    await step("3 more settles", async () => { await settle(); await settle(); await settle(); });
    await step("regAlignRows(null)", async () => regAlignRows(null));
    await step("changeLUT gray (same)", async () => changeLUT("gray"));
    // sampling of rC (the selected file): only Merged resamples it
    await step("sampling nearest", async () => { const s = $('#layersPanelBody select[data-act="interp"]'); s.value = "nearest"; s.dispatchEvent(new Event("change", { bubbles: true })); });
    await step("sampling linear", async () => { const s = $('#layersPanelBody select[data-act="interp"]'); s.value = "linear"; s.dispatchEvent(new Event("change", { bubbles: true })); });
    // the landmark fit of each moving volume onto rA with the fit kind the page starts with
    lmLoadDoc(await (await fetch("/td/r_landmarks.json")).json(), { rA: A, rB: B, rC: C });
    await settle();
    for (const L of [B, C]) {
      await chooseInMerged(L);
      const f = lmComputeFit();
      out(`DIAG landmark fit of ${nm(L)}: ${f.ok ? `kind ${f.kind}, RMS ${f.rms} mm, moving ${nm(f.m)}, target ${nm(f.t)}` : "no fit"}`);
    }
    setWorkspaceMode("display");
    await settle();
  }

  // ======================================================================================
  // Part 5 (WP1b, decision D11): label files in Register. Written before the code (plan WP1b, step 1).
  // What the page is expected to have:
  //   - L.hostId on every label file: the layer id of the volume it sits on (its host). Chosen when the
  //     file is opened: the volume with the same grid as the file stores it, else the volume selected at
  //     that moment, else none; chosen again by the same rule when the host is closed
  //   - the label file's detail in the Files list: "Sits on" <select data-act="host"> (option values =
  //     layer ids, "" = none). While its transform differs from its host's: a warning with the button
  //     [data-act="hostgive"] ("Give <label> the transform of <host>"), and a mark [data-host-warn] on
  //     its row of the list
  //   - in Register the label file is drawn over its host's column (its own colours, opacity, outline)
  //     and in Merged when the host is the target or the moving volume, always with the host's
  //     transform. The host's column head has one line per label file [data-reg-lab="<id>"]: the label at
  //     the column's crosshair [data-reg-lab-val="<id>"] and a button [data-reg-give="<id>"], shown only
  //     while the two transforms differ
  //   - after a transform is loaded onto a volume that has label files, the toast offers the same give
  //     (a button [data-toast-act] in #toastBanner)
  //   - project.json: the label file's record has "host" = the file number of its host (WP1c numbers);
  //     5.0c reads such a file without error (the key is optional and ignored there)
  // Synthetic files: ref.nii.gz (the target), mov.nii.gz, mov_labels.nii.gz (+ mov_labels.lut.txt) on
  // mov's grid, mov_labels_LAS.nii.gz (the same labels with x stored the other way: another file grid,
  // the same voxels once shown as RAS), fs_mov_to_ref.xfm (about 6 degrees and a few mm).
  // How a picture is read: the axial view of a Register space keeps its slice at voxel resolution in
  // v.img32 (03_render.js renderViewBase: width = dims[0], height = dims[1], row 0 = the highest j), one
  // 32-bit pixel per voxel (bytes R, G, B, A, so `& 255` is red). The label blend is the one of
  // blendLabelIds in 12_layers.js, worked out here again (blendPx).
  const hex = (v) => (v === null || v === undefined ? "none" : (v >>> 0).toString(16));
  function blendPx(c, lc, opacity) {
    if (c === null || c === undefined) return null;
    const a = Math.max(0, Math.min(256, Math.round(opacity * 256))),
      ia = 256 - a;
    if (a >= 256) return lc >>> 0;
    const rr = ((c & 255) * ia + (lc & 255) * a) >> 8;
    const gg = (((c >>> 8) & 255) * ia + ((lc >>> 8) & 255) * a) >> 8;
    const bb = (((c >>> 16) & 255) * ia + ((lc >>> 16) & 255) * a) >> 8;
    return (0xff000000 | (bb << 16) | (gg << 8) | rr) >>> 0;
  }
  // the pixel of voxel ijk in the axial view of space sp; null when that view shows another slice
  function pxAt(sp, ijk) {
    const v = sp && sp.views.find((x) => x.axis === 2);
    if (!v || !v.img32 || sp.cursor[2] !== ijk[2]) return null;
    const d = sp.dims;
    return v.img32[(d[1] - 1 - ijk[1]) * d[0] + ijk[0]] >>> 0;
  }
  // a copy of the axial picture of space sp, and the number of pixels in which two copies differ
  const axialBuf = (sp) => {
    const v = sp && sp.views.find((x) => x.axis === 2);
    return v && v.img32 ? v.img32.slice() : null;
  };
  const bufDiff = (a, b) => {
    if (!a || !b || a.length !== b.length) return Infinity;
    let n = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
    return n;
  };
  // a voxel of label file L inside label `id` whose neighbours up to r voxels away carry the same label,
  // so that the rounding of a point onto another grid (up to about one voxel) cannot change the answer
  function interiorVoxel(L, id, r = 2) {
    const [nx, ny, nz] = L.dims;
    const at = (i, j, k) => L.data[i + j * nx + k * nx * ny];
    const inside = (i, j, k) => {
      for (let c = -r; c <= r; c++) for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) if (at(i + a, j + b, k + c) !== id) return false;
      return true;
    };
    for (let k = Math.floor(nz / 2); k < nz - r; k++) for (let j = r; j < ny - r; j++) for (let i = r; i < nx - r; i++) if (at(i, j, k) === id && inside(i, j, k)) return [i, j, k];
    for (let k = r; k < Math.floor(nz / 2); k++) for (let j = r; j < ny - r; j++) for (let i = r; i < nx - r; i++) if (at(i, j, k) === id && inside(i, j, k)) return [i, j, k];
    return null;
  }
  async function labelsPart() {
    stubDialogs();
    setWorkspaceMode("display");
    await settle();
    // show or hide a file as its eye does (setLayerVisible is 5.0d; 5.0c set the flag directly)
    const show = async (L, on) => {
      if (typeof setLayerVisible === "function") setLayerVisible(L, on);
      else {
        L.visible = on;
        markViewsDirty();
        renderLayersPanelSoon();
      }
      await frame();
    };
    const byName = (n) => layers.find((L) => L.name === n) || null;
    const lutItem = async () => ({ file: await td("mov_labels.lut.txt"), role: "lut" });
    // ---------------- the host, chosen by the rule ----------------
    const [R, M] = await openVols(["ref.nii.gz", "mov.nii.gz"]);
    setLeftSection("files", true);
    selectLayer(R);
    await openFiles([await lutItem(), { file: await td("mov_labels.nii.gz"), role: "labels" }], { replace: false });
    selectLayer(R);
    await openFiles([await lutItem(), { file: await td("mov_labels_LAS.nii.gz"), role: "labels" }], { replace: false });
    await settle();
    const LB = byName("mov_labels.nii.gz"),
      LAS = byName("mov_labels_LAS.nii.gz");
    expect(R && M && LB && LAS && LB.kind === "labels" && LAS.kind === "labels", `opened ref, mov, mov_labels and mov_labels_LAS (files bottom to top: ${order()})`);
    if (!(R && M && LB && LAS)) return;
    expectNew(LB.hostId === M.id, `mov_labels (the same grid as mov) sits on mov (host id ${LB.hostId}; mov is ${M.id})`);
    expectNew(LAS.hostId === R.id, `mov_labels_LAS (x stored the other way, so no volume has its file grid) sits on the volume selected when it was opened, ref (host id ${LAS.hostId}; ref is ${R.id})`);
    selectLayer(LAS);
    await settle();
    {
      const s = $('#layersPanelBody select[data-act="host"]');
      const before = s ? s.value : "no select";
      if (s) {
        s.value = String(M.id);
        s.dispatchEvent(new Event("change", { bubbles: true }));
      }
      await settle();
      const s2 = $('#layersPanelBody select[data-act="host"]');
      expectNew(before === String(R.id) && LAS.hostId === M.id && s2 && s2.value === String(M.id), `"Sits on" in mov_labels_LAS's detail of the Files list showed ref; set to mov by hand, the file sits on mov (select ${before} → ${s2 ? s2.value : "none"}, host id ${LAS.hostId})`);
    }

    // ---------------- Register: on mov's column and in Merged ----------------
    setLeftSection("xfm", true);
    setWorkspaceMode("register");
    await settle();
    await settle();
    expect(regActive() && regTarget() === R && regMoving() === M, `Register: ref is the target and mov the moving volume (target ${nm(regTarget())}, moving ${moving()})`);
    await show(LAS, false);
    LB.outline = false;
    // MARVIN 1.3: by default each visible label map gets its own dedicated column immediately
    // right of its host volume (with overlay-on-host OFF). Verify that default first, then turn on the optional
    // Overlay-on-host toggle so all WP1b host-overlay checks below continue testing pixel accuracy!
    expectNew(!!colOf(LB) && cols().indexOf(nm(LB)) === cols().indexOf(nm(M)) + 1 && !regLabelOverlayHostOn(LB), `MARVIN 1.3 default: mov_labels opens in its own column immediately right of mov (${cols().join(", ")})`);
    regSetLabelOverlayHost(LB, true);
    regSetLabelOverlayHost(LAS, true);
    // MARVIN 1.5: the moving column now defaults to Moved view; switch M's column to Native here
    // so this legacy 5.0d test verifies native-voxel indexing (`tests_v15.js` tests Moved view + toggle).
    M.regColView = "native";
    await settle();
    const spM = regSpaceOf(M),
      spR = regSpaceOf(R),
      spX = regMergedSpace();
    const q = interiorVoxel(LB, 1, 2);
    const lc1 = () => lutColor(LB.lut, 1) >>> 0;
    // the target's voxel at the world point of mov's voxel q, through mov's transform at that moment
    const tvOf = () => m4Apply(m4Inv(spR.P), m4Apply(spM.P, q)).map(Math.round);
    // the three pictures at the point: mov's column at q, ref's column and Merged at the target voxel
    let tv = tvOf();
    const read = () => ({ col: pxAt(spM, q), ref: pxAt(spR, tv), mer: pxAt(spX, tv) });
    const aim = async () => {
      regSetCursor(spM, q, { link: false });
      regSetCursor(spR, tv, { link: false });
      await settle();
    };
    await aim();
    const tv0 = tv.slice();
    const w1 = read();
    await show(LB, false);
    const n1 = read();
    await show(LB, true);
    expectNew(q && w1.col !== null && w1.col === blendPx(n1.col, lc1(), LB.opacity), `mov's column at a voxel of label 1 [${q}]: label 1's colour blended at the label file's opacity ${LB.opacity} over mov (pixel ${hex(w1.col)}; mov alone ${hex(n1.col)}; expected ${hex(blendPx(n1.col, lc1(), LB.opacity))})`);
    expect(w1.ref !== null && w1.ref === n1.ref, `ref's column at the same world point [${tv}] is not changed by mov's label file (${hex(w1.ref)} with it, ${hex(n1.ref)} without)`);
    expectNew(w1.mer !== null && w1.mer === blendPx(n1.mer, lc1(), LB.opacity), `Merged shows label 1 at the same world point [${tv}] (pixel ${hex(w1.mer)}; without the label file ${hex(n1.mer)}; expected ${hex(blendPx(n1.mer, lc1(), LB.opacity))})`);
    {
      regSetMergedMode("two");
      await frame();
      const a = pxAt(spX, tv);
      await show(LB, false);
      const b = pxAt(spX, tv);
      await show(LB, true);
      regSetMergedMode("blend");
      await frame();
      expectNew(a !== null && a === blendPx(b, lc1(), LB.opacity), `Merged in "Two colours" draws the label file over the two colours (pixel ${hex(a)}; without it ${hex(b)})`);
    }
    // the general geometry: mov_labels_LAS (another file grid) on mov gives the same column picture
    {
      const withLB = axialBuf(spM);
      await show(LB, false);
      const none = axialBuf(spM);
      await show(LAS, true);
      const withLAS = axialBuf(spM);
      await show(LAS, false);
      await show(LB, true);
      expectNew(bufDiff(withLAS, withLB) === 0 && bufDiff(withLAS, none) > 0, `mov_labels_LAS on mov gives mov's column the same picture as mov_labels, and not the picture without labels (pixels that differ: ${bufDiff(withLAS, withLB)} from mov_labels, ${bufDiff(withLAS, none)} from no labels)`);
    }

    // ---------------- a transform loaded onto mov: its labels move with it ----------------
    await loadTransformFile(await td("fs_mov_to_ref.xfm"), M, R);
    await frame();
    {
      const tb = $("#toastBanner [data-toast-act]");
      expectNew(tb && shown(tb) && /Give/.test(tb.textContent), `the toast after "Load transform" offers to give mov's label files mov's transform ("${tb ? tb.textContent.trim() : "no button"}")`);
    }
    expect(!m4IsIdentity(M.T, 1e-6) && m4IsIdentity(LB.T, 1e-9), `mov has the loaded transform; mov_labels keeps its own (none): nothing is copied without a click`);
    tv = tvOf();
    await aim();
    const w2 = read();
    await show(LB, false);
    const n2 = read();
    await show(LB, true);
    expectNew(w2.col !== null && w2.col === blendPx(n2.col, lc1(), LB.opacity), `after the transform mov's column still shows label 1 at [${q}] (pixel ${hex(w2.col)}, expected ${hex(blendPx(n2.col, lc1(), LB.opacity))})`);
    expectNew(tv.join() !== tv0.join() && w2.mer !== null && w2.mer === blendPx(n2.mer, lc1(), LB.opacity), `Merged shows label 1 at the new world point of mov's voxel: the labels moved with mov (target voxel [${tv0}] → [${tv}]; pixel ${hex(w2.mer)}, expected ${hex(blendPx(n2.mer, lc1(), LB.opacity))})`);
    const giveHead = () => $(`#regCols [data-reg-give="${LB.id}"]`);
    const warnRow = () => (rowOf(LB) ? rowOf(LB).querySelector("[data-host-warn]") : null);
    const giveDetail = () => $('#layersPanelBody [data-act="hostgive"]');
    selectLayer(LB);
    await settle();
    expectNew(giveHead() && shown(giveHead()) && warnRow() && shown(warnRow()) && giveDetail() && shown(giveDetail()), `the warning appears: the give button on mov's column head, the mark on mov_labels's row and the button in its detail ("${giveDetail() ? giveDetail().textContent.trim() : "no button"}")`);
    const gave = !!giveDetail();
    if (gave) giveDetail().click();
    await settle();
    expectNew(gave && m4Close(LB.T, M.T, 1e-9) && !(giveHead() && shown(giveHead())) && !(warnRow() && shown(warnRow())), `"Give" gives mov_labels the transform of mov, and the warning goes away (transforms equal: ${m4Close(LB.T, M.T, 1e-9)})`);
    setWorkspaceMode("display");
    await settle();
    {
      const vv = m4Apply(m4Inv(anchorToWorld()), m4Apply(m4Mul(M.T, M.A), q)).map(Math.round);
      setCursor(vv);
      await settle();
      const row = valueList().rows.find((r) => r.tag.endsWith(LB.name));
      const v = layerValueAt(LB, ...state.cursor);
      expectNew(gave && v === 1 && row && row.val.startsWith("1 "), `Display then shows the labels on mov again: at mov's voxel [${q}] (view voxel [${state.cursor}]) the value list reads label 1 of mov_labels ("${row ? row.val : "no row"}")`);
    }
    setWorkspaceMode("register");
    await settle();
    key("z", { ctrlKey: true });
    await settle();
    expectNew(gave && m4IsIdentity(LB.T, 1e-9) && giveHead() && shown(giveHead()) && warnRow() && shown(warnRow()), `Ctrl+Z takes the give back: mov_labels has no transform again and the warning is back`);
    {
      const b = giveHead();
      if (b) b.click();
      await settle();
      expectNew(b && m4Close(LB.T, M.T, 1e-9) && !(giveHead() && shown(giveHead())), `the give button on mov's column head does the same as the one in the Files list (transforms equal: ${m4Close(LB.T, M.T, 1e-9)})`);
    }

    // ---------------- eye, opacity, B, colours ----------------
    // nE: the pictures at the point without mov_labels, in the present state (mov's transform as it is
    // now: on 5.0c the Ctrl+Z above took back the loaded transform, as there was no give to take back)
    tv = tvOf();
    await aim();
    await show(LB, false);
    const nE = read();
    await show(LB, true);
    {
      const on = read();
      await show(LB, false);
      const off = read();
      expect(off.col !== null && off.col === nE.col && off.mer === nE.mer, `eye off: the label file goes from mov's column and from Merged (${hex(off.col)} = mov alone ${hex(nE.col)}; Merged ${hex(off.mer)} = ${hex(nE.mer)})`);
      await show(LB, true);
      const again = read();
      expectNew(on.col === blendPx(nE.col, lc1(), LB.opacity) && on.mer === blendPx(nE.mer, lc1(), LB.opacity) && again.col === on.col && again.mer === on.mer, `eye on again: the label is back on the column and in Merged in the next frame (${hex(again.col)}, ${hex(again.mer)})`);
    }
    {
      const op = rowOf(LB) && rowOf(LB).querySelector('input[data-act="opacity"]');
      const op0 = LB.opacity;
      if (op) {
        op.value = "0";
        op.dispatchEvent(new Event("input", { bubbles: true }));
      }
      await frame();
      const z = read();
      expect(op && LB.opacity === 0 && z.col === nE.col && z.mer === nE.mer, `opacity 0 (the slider on mov_labels's row): the label goes from the column and from Merged (${hex(z.col)}, ${hex(z.mer)})`);
      // The slider is looked up again: the Files list may have been drawn anew in between (the eye of
      // the block above asks for it with renderLayersPanelSoon, a 30 ms timer that can fire after the
      // two frames of show()), and an input event on the old, detached slider reaches no handler.
      // (v5.0d: this race made the check fail in 2 of 3 full runs.)
      const opAgain = rowOf(LB) && rowOf(LB).querySelector('input[data-act="opacity"]');
      if (opAgain) {
        opAgain.value = String(Math.round(op0 * 100));
        opAgain.dispatchEvent(new Event("input", { bubbles: true }));
      }
      await frame();
      const back = read();
      expectNew(LB.opacity === op0 && back.col === blendPx(nE.col, lc1(), LB.opacity) && back.mer === blendPx(nE.mer, lc1(), LB.opacity), `opacity back to ${Math.round(op0 * 100)} %: the label is drawn again in the next frame (${hex(back.col)}, ${hex(back.mer)})`);
    }
    {
      // B shows / hides the painted segmentation, in Display and in Register alike; a label file has
      // its own eye (plan WP1b rule 5: "The B key does in Register what it does in Display")
      const s0 = state.showLabels;
      key("b");
      await frame();
      const b = read();
      key("b");
      await frame();
      expectNew(state.showLabels === s0 && b.col === blendPx(nE.col, lc1(), LB.opacity), `B does in Register what it does in Display: it shows / hides only the painted segmentation, so mov_labels stays drawn on mov's column (${hex(b.col)})`);
    }
    {
      selectLayer(LB);
      await settle();
      const keep = LB.lut;
      const before = read();
      const ls = $('#layersPanelBody select[data-act="lut"]');
      if (ls) {
        ls.value = "seg";
        ls.dispatchEvent(new Event("change", { bubbles: true }));
      }
      await frame();
      const now = read();
      const want1 = blendPx(nE.col, lutColor(LB.lut, 1) >>> 0, LB.opacity);
      expectNew(ls && LB.lut !== keep && now.col === want1 && now.col !== before.col, `another colour table for mov_labels (Colours: the segmentation's label table) shows on mov's column in the next frame (${hex(before.col)} → ${hex(now.col)}, expected ${hex(want1)})`);
      LB.lut = keep;
      markViewsDirty();
      renderLayersPanelSoon();
      await settle();
    }

    // ---------------- the readout: the label under the crosshair ----------------
    regUI.linkCross = true;
    {
      let good = 0;
      const said = [];
      for (const p of [interiorVoxel(LB, 1, 2), interiorVoxel(LB, 2, 2), interiorVoxel(LB, 3, 2)]) {
        if (!p) continue;
        regSetCursor(spM, p, { link: true });
        await settle();
        const hv = $(`#regCols [data-reg-lab-val="${LB.id}"]`);
        const headV = hv ? hv.textContent.trim() : "no head line";
        const rowR = valueList().rows.find((r) => r.tag.endsWith(LB.name));
        setWorkspaceMode("display");
        await settle();
        const rowD = valueList().rows.find((r) => r.tag.endsWith(LB.name));
        setWorkspaceMode("register");
        await settle();
        const wantV = valueWanted(LB, p);
        if (headV === wantV && rowR && rowR.val === wantV && rowD && rowD.val === wantV) good++;
        said.push(`[${p}] head "${headV}", Register "${rowR ? rowR.val : "no row"}", Display "${rowD ? rowD.val : "no row"}", label there ${wantV}`);
      }
      expectNew(good === 3, `the readout names the label under mov's crosshair at three points: the line in mov's column head and the Register value list equal the Display value list (${good}/3; ${said.join("; ")})`);
    }
    regUI.linkCross = null;

    // ---------------- closing ----------------
    selectLayer(R);
    removeLayer(M);
    await settle();
    expectNew(LB.hostId === R.id && LAS.hostId === R.id, `mov closed: the host rule runs again; no other volume has mov's grid, so both label files sit on the selected volume, ref (hosts ${LB.hostId}, ${LAS.hostId}; ref is ${R.id})`);
    expectNew(colOf(R) && colOf(R).querySelector(`[data-reg-lab="${LB.id}"]`), `… and ref's column head has mov_labels's line`);
    {
      await show(LB, false);
      const none = axialBuf(regSpaceOf(R));
      await show(LB, true);
      removeLayer(LB);
      removeLayer(LAS);
      await settle();
      const after = axialBuf(regSpaceOf(R));
      expect(bufDiff(after, none) === 0 && $$("#regCols [data-reg-lab]").length === 0, `both label files closed: nothing of them is left drawn (ref's column as with the labels hidden: ${bufDiff(after, none)} pixels differ; label lines in the heads: ${$$("#regCols [data-reg-lab]").length})`);
    }
    setWorkspaceMode("display");
    await settle();
    await projectHosts();
  }
  // The screenshot state of part 5 (#v50d=labshot, no checks): the files of part 5, the transform loaded
  // onto mov (so the give button and the Files mark show), the crosshairs linked on a voxel of label 1
  async function labelsShot() {
    setWorkspaceMode("display");
    const [R, M] = await openVols(["ref.nii.gz", "mov.nii.gz"]);
    setLeftSection("files", true);
    selectLayer(R);
    await openFiles([{ file: await td("mov_labels.lut.txt"), role: "lut" }, { file: await td("mov_labels.nii.gz"), role: "labels" }], { replace: false });
    await settle();
    const LB = layers.find((L) => L.name === "mov_labels.nii.gz");
    setLeftSection("xfm", true);
    setWorkspaceMode("register");
    await settle();
    await loadTransformFile(await td("fs_mov_to_ref.xfm"), M, R);
    regUI.linkCross = true;
    const q = LB && interiorVoxel(LB, 1, 2);
    if (q) regSetCursor(regSpaceOf(M), q, { link: true });
    if (LB) selectLayer(LB);
    await settle();
    out(`LABSHOT host ${LB && LB.hostId === M.id ? "mov" : "other"}; crosshair [${q}]`);
  }
  // The host kept in a project (plan WP1b step 1, last item): a segmentation made in a project folder
  // (the browser's private file system), the host of mov_labels_LAS set by hand to mov, closed, opened
  // again where the rule gives ref: "Continue" brings mov back. Then a copy of the project folder (new
  // id and name; "host" keys written into its project.json when the page did not write them, so that a
  // 5.0c page reads such a file) is imported with "Open project folder…" and continued: no error, and
  // the host it names.
  async function projectHosts() {
    if (History.setFolderPermissionForTest) History.setFolderPermissionForTest(true);
    const root = await navigator.storage.getDirectory();
    for (const n of ["v50d_hosts", "v50d_hosts_copy"]) await root.removeEntry(n, { recursive: true }).catch(() => {});
    const home = await root.getDirectoryHandle("v50d_hosts", { create: true });
    const put = async (name, role) => {
      const fh = await home.getFileHandle(name, { create: true });
      const w = await fh.createWritable();
      await w.write(await td(name));
      await w.close();
      return { file: await fh.getFile(), role, mode: "full", handle: fh, dir: home };
    };
    const lutItem = async () => ({ file: await td("mov_labels.lut.txt"), role: "lut" });
    const byName = (n) => layers.find((L) => L.name === n) || null;
    // "Sits on" in the label file's detail of the Files list, as a person does it
    const sitOn = async (lab, host) => {
      selectLayer(lab);
      await settle();
      const s = $('#layersPanelBody select[data-act="host"]');
      if (s) {
        s.value = String(host.id);
        s.dispatchEvent(new Event("change", { bubbles: true }));
      }
      await settle();
      return !!s;
    };
    const readPj = async (dir) => {
      try {
        const d = await dir.getDirectoryHandle(History.slug("v50d hosts"));
        return JSON.parse(await (await (await d.getFileHandle("project.json")).getFile()).text());
      } catch (err) {
        out(`project.json not read: ${err.message}`);
        return null;
      }
    };
    await History.askLocation(home);
    await openFiles([await put("ref.nii.gz", "volume"), await put("mov.nii.gz", "volume")], { replace: true });
    await settle();
    selectLayer(byName("ref.nii.gz"));
    await openFiles([await lutItem(), await put("mov_labels_LAS.nii.gz", "labels")], { replace: false });
    await settle();
    openNewSegmentationDialog({});
    Object.assign(newSegUI, { name: "v50d hosts", nameTouched: true, format: "nii.gz", autosave: 10, where: "folder", folder: home });
    await refreshNewSegFolderPath();
    await createSegmentationFromDialog();
    await sleep(400);
    {
      const [M, X] = [byName("mov.nii.gz"), byName("mov_labels_LAS.nii.gz")];
      const did = await sitOn(X, M);
      await History.writeProjectJsonSoon();
      await sleep(300);
      const pj = await readPj(home);
      const rec = pj && Array.isArray(pj.layers) ? pj.layers.find((r) => r.name === X.name) : null;
      expectNew(did && rec && rec.host === layers.indexOf(M) + 1, `project: mov_labels_LAS set to sit on mov; its record in project.json has "host": ${rec && "host" in rec ? rec.host : "none"} (mov is #${layers.indexOf(M) + 1})`);
    }
    await History.closeSegmentation({ quiet: true });
    await settle();
    // opened again: the scans first (the segmentation is offered), then the label file with ref selected
    await openFiles([await put("ref.nii.gz", "volume"), await put("mov.nii.gz", "volume")], { replace: true });
    const asked = await H().waitFor(() => document.querySelector('[data-act="b-continue"]'), 15000);
    selectLayer(byName("ref.nii.gz"));
    await openFiles([await lutItem(), await put("mov_labels_LAS.nii.gz", "labels")], { replace: false });
    await settle();
    const [R2, M2, X2] = [byName("ref.nii.gz"), byName("mov.nii.gz"), byName("mov_labels_LAS.nii.gz")];
    expectNew(R2 && X2 && X2.hostId === R2.id, `opened again with ref selected: by the rule mov_labels_LAS sits on ref (host id ${X2 && X2.hostId}; ref is ${R2 && R2.id})`);
    const cont = asked && document.querySelector('[data-act="b-continue"]');
    if (cont) cont.click();
    const back = await H().waitFor(() => History.project && History.project.name === "v50d hosts", 20000);
    await settle();
    expect(asked && back, `the scans opened again and the segmentation "v50d hosts" continued (open: ${History.project ? History.project.name : "none"})`);
    expectNew(back && X2 && M2 && X2.hostId === M2.id, `… and mov_labels_LAS sits on mov again, as the project says (host id ${X2 && X2.hostId}; mov is ${M2 && M2.id})`);
    // a copy of the project folder, imported (this path reads project.json itself)
    const src = await home.getDirectoryHandle(History.slug("v50d hosts"));
    const copy = await root.getDirectoryHandle("v50d_hosts_copy", { create: true });
    const copyDir = async (from, to) => {
      for await (const [name, h] of from.entries()) {
        if (h.kind === "directory") {
          if (/^(versions|journal)$/.test(name)) await copyDir(h, await to.getDirectoryHandle(name, { create: true }));
          continue;
        }
        if (name === "project.json") continue;
        const fh = await to.getFileHandle(name, { create: true });
        const w = await fh.createWritable();
        await w.write(await h.getFile());
        await w.close();
      }
    };
    await copyDir(src, copy);
    let hostKeys = 0;
    {
      const meta = JSON.parse(await (await (await src.getFileHandle("project.json")).getFile()).text());
      meta.id = `${meta.id}_copy`;
      meta.name = "v50d hosts copy";
      const movNum = meta.layers.findIndex((r) => r.name === "mov.nii.gz") + 1;
      for (const r of meta.layers) if (r.kind === "labels" && !("host" in r)) r.host = movNum;
      hostKeys = meta.layers.filter((r) => "host" in r).length;
      const fh = await copy.getFileHandle("project.json", { create: true });
      const w = await fh.createWritable();
      await w.write(JSON.stringify(meta, null, 1));
      await w.close();
    }
    if (X2 && R2) await sitOn(X2, R2); // back to ref by hand: the import must bring mov
    await History.closeSegmentation({ quiet: true });
    await settle();
    await History.importProjectFolder(copy);
    const asked2 = await H().waitFor(() => document.querySelector('[data-act="b-continue"]'), 15000);
    const cont2 = asked2 && document.querySelector('[data-act="b-continue"]');
    if (cont2) cont2.click();
    const back2 = await H().waitFor(() => History.project && History.project.name === "v50d hosts copy", 20000);
    await settle();
    expect(hostKeys > 0 && asked2 && back2, `the copy, whose project.json has ${hostKeys} "host" key(s), imported with "Open project folder…" and continued without an error (open: ${History.project ? History.project.name : "none"})`);
    expectNew(back2 && X2 && M2 && X2.hostId === M2.id, `… and mov_labels_LAS sits on mov, as the copy's project.json says (host id ${X2 && X2.hostId})`);
    closeModal("historyModal");
    await History.closeSegmentation({ quiet: true });
    await settle();
  }

  // ======================================================================================
  // Part 6 (WP1c, decision D12): file numbers by place, the number before every file name, live values
  // in Register. Written before the code (plan WP1c, step 1). What the page is expected to show:
  //   - the number of a file is its place in the Files list: #1 = the bottom row (layers[0]), the top
  //     row has the highest number; a new order or a closed file renumbers in the next frame
  //   - every visible text with a file's name has "#<number> " just before it (helpers fileTag /
  //     fileTagHtml); the painted segmentation is "Seg"
  //   - the value list of the Files section (#layerValues): a header line that says the point, then one
  //     row per shown file (<div class="flex …">: first child "#n name", then "[i,j,k]", last child the
  //     value); in Register it follows each column's crosshair, or the pointer over a column
  //   - the status line: #hudValueTag holds the number of the file whose value #hudIntensityT1 shows
  //   - Register's column line: "<span class="dp-file-num">#n</span> <value> [i, j, k] (world) mm"
  // Synthetic files: ref.nii.gz, mov.nii.gz opened twice, mov_labels.nii.gz (+ its colour table),
  // g1mm.nii.gz, rA / rB for the project round trip.
  // The page scan. For each open file, every place where its name is shown must have "#<its number> "
  // just before it. Read from the page: text of every shown element (also <option>s of shown selects),
  // the title and data-tip of shown elements, and each toast (showToast is wrapped while this part
  // runs). Allowed exceptions, as the plan lists them: the path line of a file ([data-layer-path]: the
  // file's place on disk), the names inside a path ("/data/mov.nii.gz"), file-name fields of the save
  // dialogs (input values, not read here), the event log of a project (Versions dialog, plain names by
  // plan rule 2: "Not changed: … the event log stored in the project"), and command lines for other
  // programs ([data-names-plain]: "mincresample … mov.nii.gz" must stay a command that runs).
  const SCAN_SKIP = "script, style, template, [data-layer-path], [data-names-plain], #historyModal .dp-hist-log, #historyLines";
  function numbersByName() {
    const m = new Map();
    layers.forEach((L, n) => {
      if (!m.has(L.name)) m.set(L.name, []);
      m.get(L.name).push(n + 1);
    });
    return m;
  }
  // the places in one text where an open file's name stands without "#<one of its numbers> " before it
  function untagged(text, where, byName) {
    const bad = [];
    const flat = String(text).replace(/\s+/g, " ");
    for (const [name, nums] of byName) {
      for (let at = flat.indexOf(name); at >= 0; at = flat.indexOf(name, at + name.length)) {
        const before = flat.slice(Math.max(0, at - 10), at);
        // "/…/mov.nii.gz" (a path) and "xmov.nii.gz" (part of a longer name) are not this file's name
        if (/[\\/A-Za-z0-9_.-]$/.test(before)) continue;
        const m = before.match(/#(\d+) $/);
        if (!(m && nums.includes(Number(m[1])))) bad.push(`${where}: "…${flat.slice(Math.max(0, at - 24), at + name.length)}"`);
      }
    }
    return bad;
  }
  function pageScan() {
    const byName = numbersByName();
    const bad = [];
    const texts = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const el = n.parentElement;
      if (!el || !n.nodeValue.trim() || el.closest(SCAN_SKIP)) continue;
      // an <option> is "shown" when its select is
      const host = el.closest("option") ? el.closest("select") : el;
      if (!shown(host)) continue;
      texts.push(n.nodeValue);
    }
    bad.push(...untagged(texts.join(" "), "page text", byName));
    for (const el of $$("[title], [data-tip]")) {
      if (el.closest(SCAN_SKIP) || !shown(el)) continue;
      for (const a of ["title", "data-tip"]) if (el.getAttribute(a)) bad.push(...untagged(el.getAttribute(a), `${a} of ${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}`, byName));
    }
    return bad;
  }
  const scanText = (bad) => (bad.length ? `${bad.length} without: ${bad.slice(0, 4).join(" | ")}` : "all have it");
  // the value list of the Files section (MARVIN 1.3: #layerValues stays updated in DOM and is visually
  // deduplicated in Mouse layout whenever the Readout card #sec_cross is already visible above it)
  function valueList() {
    const box = $("#layerValues");
    if (!box || !shown($("#secBody_files"))) return { head: "", rows: [] };
    const head = box.firstElementChild ? box.firstElementChild.textContent.trim() : "";
    const rows = $$("#layerValues .flex").map((r) => ({
      tag: r.firstElementChild ? r.firstElementChild.textContent.replace(/\s+/g, " ").trim() : "",
      ijk: r.children[1] ? r.children[1].textContent.replace(/\s/g, "") : "",
      val: r.lastElementChild ? r.lastElementChild.textContent.trim() : "",
    }));
    return { head, rows };
  }
  // the number and name a check expects for L (worked out here, not with the page's helpers)
  const want = (L) => `#${layers.indexOf(L) + 1} ${L.name}`;
  const slotsShown = () => $$("#layersPanelBody .dp-layer-row[data-layer]").filter((r) => r.dataset.layer !== "seg").map((r) => (r.querySelector(".dp-layer-slot") || {}).textContent);
  const slotsWanted = () => layers.slice().reverse().map((L) => `#${layers.indexOf(L) + 1}`);
  // the Register column line of L: number, value, [i,j,k]
  function colLine(L) {
    const el = $(`[data-reg-read="${L.id}"]`);
    if (!el) return null;
    const num = el.querySelector(".dp-file-num");
    const val = el.querySelector(`[data-reg-val="${L.id}"]`);
    const pos = el.querySelector(".dp-reg-pos");
    return { num: num ? num.textContent.trim() : "", val: val ? val.textContent.trim() : "", ijk: pos ? (pos.textContent.match(/\[[^\]]*\]/) || [""])[0].replace(/\s/g, "") : "" };
  }
  // the value text of L at its own voxel ijk, as the checks expect it (file units; labels "n · name")
  function valueWanted(L, ijk) {
    if (L.kind === "labels") {
      const c = ijk.map(Math.round);
      if (c.some((x, a) => x < 0 || x >= L.dims[a])) return "outside";
      const v = L.data[c[0] + c[1] * L.dims[0] + c[2] * L.dims[0] * L.dims[1]];
      return v === 0 ? "0" : `${v} · ${lutName(L.lut, v)}`;
    }
    return layerRealText(L, regValueAt(L, ijk));
  }
  async function numbersPart() {
    stubDialogs();
    setWorkspaceMode("display");
    await settle();
    const toastBad = [];
    const keepToast = window.showToast;
    window.showToast = function (msg, ...rest) {
      toastBad.push(...untagged(msg, "toast", numbersByName()));
      return keepToast.call(this, msg, ...rest);
    };
    try {
      // ---------------- numbers by place ----------------
      const vol = async (n) => ({ file: await td(n), role: "volume", mode: "full" });
      await openFiles([await vol("ref.nii.gz"), await vol("mov.nii.gz"), await vol("mov.nii.gz")], { replace: true });
      await openFiles([{ file: await td("mov_labels.lut.txt"), role: "lut" }, { file: await td("mov_labels.nii.gz"), role: "labels" }], { replace: false });
      setLeftSection("files", true);
      await settle();
      const [R, M1, M2, LB] = layers;
      expect(layers.length === 4 && R.name === "ref.nii.gz" && M1.name === "mov.nii.gz" && M2.name === "mov.nii.gz" && LB.kind === "labels", `opened ref, mov twice, mov_labels (files bottom to top: ${layers.map((L) => L.name).join(", ")})`);
      expect(slotsShown().join(",") === slotsWanted().join(","), `the Files list shows the numbers by place, top to bottom ${slotsShown().join(", ")} (#1 = the bottom row)`);
      {
        const vl = valueList();
        const tags = vl.rows.map((r) => r.tag);
        const wantTags = layers.slice().reverse().map(want);
        expectNew(tags.join("|") === wantTags.join("|") && tags[2] !== tags[3], `every row of the value list starts with its number, the two mov.nii.gz rows differ (${tags.join(" | ") || "no rows"})`);
      }
      // Display: the rows follow the crosshair (as in 5.0c) at three crosshair positions
      {
        let ok = 0;
        const tried = [];
        for (const c of [[30, 34, 30], [36, 28, 33], [26, 40, 27]]) {
          setCursor(c);
          await settle();
          const vl = valueList();
          const good = layers
            .slice()
            .reverse()
            .every((L, n) => {
              const r = vl.rows[n];
              const q = layerVoxelOf(L, ...state.cursor).map((v) => Math.round(v));
              const v = layerValueAt(L, ...state.cursor);
              const txt = L.kind === "labels" ? (v === null ? "outside" : v === 0 ? "0" : `${v}`) : layerRealText(L, v);
              return r && r.ijk === `[${q.join(",")}]` && (L.kind === "labels" ? r.val.split(/\s/)[0] === txt : r.val === txt);
            });
          if (good) ok++;
          tried.push(`(${state.cursor.join(",")}) ${vl.head.slice(0, 50)}`);
        }
        expect(ok === 3, `Display: the value list follows the crosshair at three positions, each row = the file's value there (${ok}/3; ${tried.join("; ")})`);
      }
      // one more file: it is #5, no other number changes
      {
        const before = layers.map((L) => `#${layers.indexOf(L) + 1}`).join(",");
        const [G] = await openVols(["g1mm.nii.gz"], false);
        await settle();
        expect(G && layers.indexOf(G) === 4 && slotsShown()[0] === "#5" && slotsShown().slice(1).reverse().join(",") === before, `g1mm opened: it is #5 (top row) and the others keep #1 … #4 (${slotsShown().join(", ")})`);
        const bad = pageScan();
        expectNew(bad.length === 0, `page scan, Display with 5 files: every shown file name has its number before it (${scanText(bad)})`);
      }
      // drag the #4 row (mov_labels) by its grip below #2 in the Files list
      {
        const G = layers[4];
        const grip = rowOf(LB) && rowOf(LB).querySelector("[data-grip]");
        const below = rowOf(R); // the drop line above #1's row = below #2
        if (grip && below) {
          const [gx, gy] = centreOf(grip);
          const y = below.getBoundingClientRect().top + 3;
          ptr(grip, "pointerdown", gx, gy, { id: 71 });
          ptr(grip, "pointermove", gx, gy + 10, { id: 71 });
          ptr(grip, "pointermove", gx, y, { id: 71 });
          ptr(grip, "pointerup", gx, y, { id: 71 });
        }
        await frame();
        const vl = valueList();
        expect(grip && layers.map((L) => L.name).join(",") === "ref.nii.gz,mov_labels.nii.gz,mov.nii.gz,mov.nii.gz,g1mm.nii.gz" && layers[1] === LB, `mov_labels (#4) dragged below #2 in the Files list: files bottom to top ${layers.map((L) => L.name).join(", ")}`);
        expectNew(slotsShown().join(",") === slotsWanted().join(",") && rowOf(LB) && rowOf(LB).querySelector(".dp-layer-slot").textContent === "#2" && rowOf(M2).querySelector(".dp-layer-slot").textContent === "#4", `… in the next frame the Files list shows the new numbers: mov_labels #2, the second mov.nii.gz #4 (${slotsShown().join(", ")})`);
        expectNew(vl.rows.map((r) => r.tag).join("|") === layers.slice().reverse().map(want).join("|"), `… and so does the value list (${vl.rows.map((r) => r.tag).join(" | ")})`);
        await settle();
        const bad = pageScan();
        expectNew(bad.length === 0, `page scan after the drag: no old number left (${scanText(bad)})`);
        void G;
      }
      // ---------------- Register ----------------
      setLeftSection("xfm", true);
      setLeftSection("lm", true);
      setLeftSection("rec", true);
      setWorkspaceMode("register");
      await settle();
      await settle();
      regUI.linkCross = true; // the crosshairs of the columns show the same world point
      {
        const heads = colEls().filter((el) => !el.classList.contains("dp-reg-merged")).map((el) => (el.querySelector(".dp-reg-name") || {}).textContent);
        const wantHeads = regColumnLayers().map(want);
        expectNew(heads.join("|") === wantHeads.join("|"), `Register: the column heads carry the numbers by place (${heads.join(" | ")})`);
        const bad = pageScan();
        expectNew(bad.length === 0, `page scan, Register: every shown file name has its number before it (${scanText(bad)})`);
      }
      // the target column's crosshair moved: the value list, the column lines and the status line follow
      {
        const t = regTarget();
        const sp = regSpaceOf(t);
        const before = valueList();
        const c1 = sp.cursor.map((x, a) => x + [3, -2, 1][a]);
        regSetCursor(sp, c1);
        await frame();
        const vl = valueList();
        const wpt = regCursorWorld(sp).map((v) => v.toFixed(1)).join(", ");
        const cols = regColumnLayers();
        const rowsOK = cols.every((L) => {
          const r = vl.rows.find((x) => x.tag === want(L));
          const cl = colLine(L);
          return r && cl && r.val === cl.val && r.ijk === cl.ijk && r.ijk === `[${regSpaceOf(L).cursor.join(",")}]` && r.val === valueWanted(L, regSpaceOf(L).cursor);
        });
        expectNew(vl.head !== before.head && vl.head.includes(`(${wpt})`) && rowsOK, `the target's crosshair moved to (${wpt}) mm: in the next frame the value list says that point and each column volume's row = its column line (header "${vl.head}"; rows ${vl.rows.map((r) => `${r.tag} ${r.ijk} ${r.val}`).join(" | ")})`);
        const numOK = cols.every((L) => (colLine(L) || {}).num === `#${layers.indexOf(L) + 1}`);
        expectNew(numOK, `each column line starts with its file's number (${cols.map((L) => (colLine(L) || {}).num || "none").join(", ")})`);
        const hudW = $("#hudWorldXYZ").textContent,
          hudV = $("#hudIntensityT1").textContent,
          hudT = ($("#hudValueTag") || {}).textContent || "";
        const fmt = (n) => (n >= 0 ? `+${n.toFixed(1)}` : n.toFixed(1));
        const wantW = `(${regCursorWorld(sp).map(fmt).join(", ")})mm`;
        expectNew(hudW === wantW && hudV === layerRealText(t, regValueAt(t, sp.cursor)) && hudT.trim() === `#${layers.indexOf(t) + 1}`, `the status line shows the target's point and value with its number (${hudT} ${hudV} at ${hudW}; expected #${layers.indexOf(t) + 1} ${layerRealText(t, regValueAt(t, sp.cursor))} at ${wantW})`);
      }
      // the pointer over a column (the first mov.nii.gz): "At pointer" rows for that column
      {
        const L = M1;
        const cv = axialOf(regSpaceOf(L));
        const r = cv.getBoundingClientRect();
        ptr(cv, "pointermove", r.left + r.width * 0.45, r.top + r.height * 0.55, { id: 72 });
        await frame();
        const h = regUI.hover;
        const vl = valueList();
        const row = vl.rows.find((x) => x.tag === want(L));
        expectNew(h && h.sp === regSpaceOf(L) && vl.head.startsWith("At pointer") && vl.head.includes(want(L)) && row && row.ijk === `[${h.ijk.join(",")}]` && row.val === valueWanted(L, h.ijk), `pointer over ${want(L)}'s column: the value list says "At pointer · ${want(L)}" and that row shows the pointer's voxel and value (header "${vl.head}"; row ${row ? `${row.ijk} ${row.val}` : "none"})`);
        const hudT = ($("#hudValueTag") || {}).textContent || "";
        expectNew(h && hudT.trim() === `#${layers.indexOf(L) + 1}` && $("#hudIntensityT1").textContent === valueWanted(L, h.ijk), `… and the status line shows that column's number and the pointer value (${hudT} ${$("#hudIntensityT1").textContent})`);
        cv.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false, pointerId: 72 }));
        await frame();
        expect(!valueList().head.startsWith("At pointer"), `the pointer leaves: the value list says the crosshair again ("${valueList().head}")`);
      }
      // the label file's row: label number and name at its point
      {
        // a voxel of mov_labels inside a label (its 3×3×3 neighbours carry the same label, so the
        // rounding of the point onto another grid cannot change the answer); mov_labels lies on the
        // grid of mov.nii.gz
        let q = null;
        const [nx, ny, nz] = LB.dims;
        const at = (i, j, k) => LB.data[i + j * nx + k * nx * ny];
        const inside = (i, j, k) => {
          const v = at(i, j, k);
          if (!(v > 0)) return false;
          for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (at(i + a, j + b, k + c) !== v) return false;
          return true;
        };
        for (let k = Math.floor(nz / 2); k < nz - 1 && !q; k++)
          for (let j = 1; j < ny - 1 && !q; j++)
            for (let i = 1; i < nx - 1 && !q; i++) if (inside(i, j, k)) q = [i, j, k];
        regSetCursor(regSpaceOf(M1), q);
        await frame();
        const row = valueList().rows.find((x) => x.tag === want(LB));
        const v = at(q[0], q[1], q[2]);
        const rq = row ? row.ijk.replace(/[\[\]]/g, "").split(",").map(Number) : null;
        const near = rq && rq.length === 3 && rq.every((x, a) => Math.abs(x - q[a]) <= 1);
        expectNew(row && near && row.val === `${v} · ${lutName(LB.lut, v)}`, `the label file's row shows label number and name at the point (${row ? `${row.tag} ${row.ijk} ${row.val}` : "no row"}; expected ${v} · ${lutName(LB.lut, v)} at [${q}] ± 1)`);
      }
      // the moving volume nudged: its column line's world point changes, the rows still equal the lines
      {
        const m = regMoving();
        const w0 = (($(`[data-reg-read="${m.id}"] .dp-reg-pos`) || {}).textContent || "").trim();
        alignNudge(m, 2, 2.5, 0);
        await settle();
        const w1 = (($(`[data-reg-read="${m.id}"] .dp-reg-pos`) || {}).textContent || "").trim();
        const vl = valueList();
        const same = regColumnLayers().every((L) => {
          const r = vl.rows.find((x) => x.tag === want(L));
          const cl = colLine(L);
          return r && cl && r.val === cl.val && r.ijk === cl.ijk;
        });
        expectNew(w1 !== w0 && same, `${want(m)} (the moving volume) nudged by 2.5 mm: its column line's world point changes (${w0} → ${w1}) and the value list still equals the column lines`);
        key("z", { ctrlKey: true });
        await settle();
      }
      // a column head's grip, "Move left" / "Move right": the numbers follow everywhere
      {
        const did = colOf(M1) && colOf(R) && (await dragGrip(M2, centreOf(colOf(M1))[0] - 10, { id: 73 }));
        await frame();
        const heads = () => colEls().filter((el) => !el.classList.contains("dp-reg-merged")).map((el) => (el.querySelector(".dp-reg-name") || {}).textContent);
        expectNew(did && layers.indexOf(M2) < layers.indexOf(M1), `the second mov.nii.gz's grip dragged left of the first: files ${layers.map((L) => `#${layers.indexOf(L) + 1} ${short(L.name)}${L === M2 ? "(2nd)" : ""}`).join(", ")}`);
        expectNew(heads().join("|") === regColumnLayers().map(want).join("|") && valueList().rows.map((r) => r.tag).join("|") === layers.slice().reverse().filter((L) => L.kind !== "volume" || regColumnLayers().includes(L)).map(want).join("|"), `… in the next frame the column heads and the value list carry the new numbers (${heads().join(" | ")})`);
        await settle();
        let bad = pageScan();
        expectNew(bad.length === 0, `page scan after the column drag: no old number left (${scanText(bad)})`);
        const items = openHeadMenu(M2);
        const right = menuItem(items, "Move right");
        if (right) right.click();
        await frame();
        expectNew(right && layers.indexOf(M2) > layers.indexOf(M1), `"Move right" puts it back (files ${layers.map((L) => short(L.name)).join(", ")})`);
        expectNew(heads().join("|") === regColumnLayers().map(want).join("|"), `… in the next frame the column heads carry the numbers again (${heads().join(" | ")})`);
        await settle();
        bad = pageScan();
        expectNew(bad.length === 0, `page scan after "Move right": no old number left (${scanText(bad)})`);
      }
      // close mov_labels: the files above it close up (#3 → #2, …) everywhere in the next frame
      // (adapted in 5.0d, WP1b: the label file is closed by name. It was #2 here until WP1b; since WP1b a
      // volume's label files move with its column, so the two moves of the second mov.nii.gz above took
      // mov_labels, which sits on it, along and it now stands right above it. The check is the same:
      // every file above the closed one moves down one number)
      {
        const at = layers.indexOf(LB);
        const above = layers.slice(at + 1);
        removeLayer(LB);
        await frame();
        const okNum = at >= 0 && above.every((L, n) => layers.indexOf(L) === at + n);
        // the heads of the file columns (the Merged column's head names no file)
        const fileHeads = colEls().filter((el) => !el.classList.contains("dp-reg-merged")).map((el) => (el.querySelector(".dp-reg-name") || {}).textContent);
        expectNew(okNum && slotsShown().join(",") === slotsWanted().join(",") && fileHeads.join("|") === regColumnLayers().map(want).join("|"), `mov_labels (#${at + 1}) closed: the files above it close up (Files list ${slotsShown().join(", ")}; column heads ${fileHeads.join(" | ")}) in the next frame`);
        await settle();
        const bad = pageScan();
        expectNew(bad.length === 0, `page scan after the close: no old number left (${scanText(bad)})`);
      }
      // the panels and dialogs that name files, each opened in turn, scanned
      {
        const t = regTarget();
        const panes = [
          ["Transform panel", () => openAlignPanel(regMoving()), () => {}],
          ["Save moved", () => openSaveMovedDialog(regMoving()), () => closeModal("saveMovedModal")],
          ["Resample", () => openResampleDialog(regMoving()), () => closeModal("resampleModal")],
          ["Header", () => openHeaderFor(regMoving()), () => closeModal("headerModal")],
          ["File menu", () => { const r = $("#layersPanelBody .dp-layer-row").getBoundingClientRect(); openFileMenu(layers[layers.length - 1], r.left + 60, r.bottom - 4); }, () => closeCtxMenu()],
          ["Column head menu", () => openHeadMenu(regMoving()), () => closeCtxMenu()],
          ["New segmentation", () => openNewSegmentationDialog({}), () => closeModal("newSegModal")],
        ];
        const fails = [];
        for (const [name, open, close] of panes) {
          try {
            await open();
          } catch (err) {
            fails.push(`${name}: could not be opened (${err.message})`);
            continue;
          }
          await settle();
          for (const b of pageScan()) fails.push(`${name}: ${b}`);
          await close();
          await settle();
        }
        expectNew(fails.length === 0, `page scan of the Transform panel, the landmark table, the Steps list and ${panes.length - 1} dialogs and menus opened in turn (${fails.length ? fails.slice(0, 5).join(" | ") : "all have the numbers"})`);
      }
      regUI.linkCross = null; // back to automatic
      expectNew(toastBad.length === 0, `every toast of this part that names an open file has its number before the name (${toastBad.length ? toastBad.slice(0, 4).join(" | ") : "all do"})`);
      setWorkspaceMode("display");
      await settle();
      // "replace" starts at #1
      {
        const [A] = await openVols(["rA.nii.gz"]);
        await settle();
        expect(A && layers.length === 1 && slotsShown().join(",") === "#1", `opening with "replace" starts at #1 (${slotsShown().join(", ")})`);
      }
    } finally {
      window.showToast = keepToast;
    }
    await projectNumbers();
  }
  // The project keeps the order, so the numbers (plan WP1c step 1): a segmentation made in a project
  // folder (the browser's private file system), the order changed, closed, the scans opened again in
  // their first order: "Continue" puts the files back in the saved order, with the same numbers.
  async function projectNumbers() {
    if (History.setFolderPermissionForTest) History.setFolderPermissionForTest(true);
    const root = await navigator.storage.getDirectory();
    await root.removeEntry("v50d_numbers", { recursive: true }).catch(() => {});
    const home = await root.getDirectoryHandle("v50d_numbers", { create: true });
    const put = async (name) => {
      const fh = await home.getFileHandle(name, { create: true });
      const w = await fh.createWritable();
      await w.write(await td(name));
      await w.close();
      return { file: await fh.getFile(), role: "volume", mode: "full", handle: fh, dir: home };
    };
    const items = [await put("rA.nii.gz"), await put("rB.nii.gz")];
    await History.askLocation(home);
    await openFiles(items, { replace: true });
    await settle();
    openNewSegmentationDialog({});
    Object.assign(newSegUI, { name: "v50d numbers", nameTouched: true, format: "nii.gz", autosave: 10, where: "folder", folder: home });
    await refreshNewSegFolderPath();
    await createSegmentationFromDialog();
    await sleep(400);
    const [A, B] = [layers.find((L) => L.name === "rA.nii.gz"), layers.find((L) => L.name === "rB.nii.gz")];
    setLayerOrder([B, A]);
    await History.writeProjectJsonSoon();
    await sleep(300);
    let pj = null;
    try {
      const d = await home.getDirectoryHandle(History.slug("v50d numbers"));
      pj = JSON.parse(await (await (await d.getFileHandle("project.json")).getFile()).text());
    } catch (err) {
      out(`project.json not read: ${err.message}`);
    }
    const saved = pj && Array.isArray(pj.layers) ? pj.layers.map((r) => r.name).join(",") : "none";
    expectNew(saved === "rB.nii.gz,rA.nii.gz" && slotsShown().join(",") === "#2,#1" && rowOf(A).querySelector(".dp-layer-slot").textContent === "#2", `project: rA dragged on top is #2, rB #1; project.json lists the files bottom to top as ${saved}`);
    await History.closeSegmentation({ quiet: true });
    await settle();
    await openFiles([await put("rA.nii.gz"), await put("rB.nii.gz")], { replace: true });
    const asked = await H().waitFor(() => document.querySelector('[data-act="b-continue"]'), 15000);
    if (asked) document.querySelector('[data-act="b-continue"]').click();
    const back = await H().waitFor(() => History.project && layers.length === 2 && layers[0].name === "rB.nii.gz", 20000);
    await settle();
    const A2 = layers.find((L) => L.name === "rA.nii.gz");
    expectNew(asked && back && A2 && rowOf(A2).querySelector(".dp-layer-slot").textContent === "#2", `the scans opened again (rA first) and the segmentation continued: the saved order is back, rA #2 and rB #1 (files bottom to top: ${layers.map((L) => L.name).join(", ")})`);
    await History.closeSegmentation({ quiet: true });
    await settle();
  }

  // ======================================================================================
  // Part 3 (WP2, plan "Opening files from pasted paths"): the folder picked for pasted paths may be ANY
  // folder above the files (pathPlacePickedFolder works out its full path from the names, no typing), a
  // folder that is not part of the paths is said in the dialog, the "Details" fold and "Copy details",
  // the parsing cases of plan point 5, and L.givenPath (the path a file was given by, shown in the
  // Files list and the Header dialog). No path flow may call window.prompt (counted over the part).
  // Stand-in folders are folders of the page's own storage (OPFS, navigator.storage.getDirectory()), as
  // in v50c item 6; the OPFS root has an empty name, which is how a drive root such as K:\ can look.
  // Synthetic data only (rB.nii.gz and mov.nii.gz copied into the stand-in folders under other names).
  async function opfsTree(top, files) {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(top, { recursive: true }).catch(() => {});
    const home = await root.getDirectoryHandle(top, { create: true });
    for (const [rel, src] of Object.entries(files)) {
      const parts = rel.split("/");
      let d = home;
      for (const sub of parts.slice(0, -1)) d = await d.getDirectoryHandle(sub, { create: true });
      if (!src) continue; // a folder only (its last part is a placeholder name)
      const fh = await d.getFileHandle(parts[parts.length - 1], { create: true });
      const w = await fh.createWritable();
      await w.write(await td(src));
      await w.close();
    }
    return home;
  }
  // the folder handle at "a/b/c" below `base` (each name walked with getDirectoryHandle)
  async function opfsDir(base, rel) {
    let d = base;
    for (const n of rel.split("/").filter(Boolean)) d = await d.getDirectoryHandle(n);
    return d;
  }
  // forget a stand-in folder again (an entry with an empty path is not used by the path list, see
  // pathKnownFolders in 28_pathlist.js)
  const forget = async (h) => History.setLocation(h, "").catch(() => {});
  // the full path stored for a folder handle, null when none is stored
  const storedPathOf = async (h) => {
    for (const l of (await History.locations()) || []) {
      let same = false;
      try {
        same = await l.handle.isSameEntry(h);
      } catch (e) {}
      if (same) return l.path || null;
    }
    return null;
  };
  async function pathsPart() {
    stubDialogs();
    // every window.prompt call of this part is counted: the path flows must never ask to type a path
    let promptCalls = 0;
    window.prompt = () => {
      promptCalls++;
      return "";
    };
    const hasPlace = typeof pathPlacePickedFolder === "function";
    // one real volume first, so that the files opened below are added as layers (not the first volume)
    await openVols(["rA.nii.gz"]);

    // ---------------- parsing (plan WP2 point 5) ----------------
    {
      const q = parsePathList(`"K:\\bme x\\sub 1\\a.nii.gz"\n'K:\\b\\c.nii'`);
      expect(q.paths.join("|") === "K:\\bme x\\sub 1\\a.nii.gz|K:\\b\\c.nii", `paths in double or single quotes (Windows "Copy as path") keep their spaces (${q.paths.join(" | ")})`);
      const u = parsePathList("file:///K:/bme/sub%201/a.nii.gz\nfile:///data/my%20scans/b.nii");
      expect(u.paths.join("|") === "K:\\bme\\sub 1\\a.nii.gz|/data/my scans/b.nii", `file:/// addresses are read as paths, %20 as a space (${u.paths.join(" | ")})`);
      const h = parsePathList("file://server/share/scans/x.nii");
      expectNew(h.paths.join("|") === "\\\\server\\share\\scans\\x.nii", `a file://server/… address is the network path \\\\server\\share\\… (${h.paths.join(" | ") || "none"}; left out ${h.skipped.length})`);
      const unc = parsePathList("\\\\server\\share\\scans\\a.nii\n\\\\server/share/b.nii");
      expectNew(unc.paths.join("|") === "\\\\server\\share\\scans\\a.nii|\\\\server\\share\\b.nii", `network (UNC) paths \\\\server\\share\\…, also when written with /, come out in one form (${unc.paths.join(" | ")})`);
      const mix = parsePathList("K:/a\\b/c.nii");
      expect(mix.paths[0] === "K:\\a\\b\\c.nii", `mixed / and \\ in a Windows path (${mix.paths[0]})`);
      const tr = parsePathList("/data/folder/\nK:\\a\\b\\");
      expect(tr.paths.join("|") === "/data/folder|K:\\a\\b", `a trailing separator is dropped (${tr.paths.join(" | ")})`);
      const wslParent = commonParentOf(["K:\\a\\x.nii", "/mnt/k/a/y.nii"]);
      const wslBelow = pathBelow("/mnt/k/a/sub/y.nii", "K:\\a");
      expectNew(wslParent === "K:\\a" && wslBelow && wslBelow.join("/") === "sub/y.nii", `a WSL path /mnt/k/… and K:\\… are the same folder (common folder "${wslParent}"; /mnt/k/a/sub/y.nii below K:\\a: ${wslBelow ? wslBelow.join("/") : "no"})`);
      const sp = parsePathList("/data/my scans/a.nii.gz /data/b.nii");
      expect(sp.paths.join("|") === "/data/my scans/a.nii.gz|/data/b.nii", `a space inside a name is kept when the next piece starts a new path (${sp.paths.join(" | ")})`);
      const bad = parsePathList("my scan.nii /data/c.nii");
      expectNew(bad.paths.join("|") === "/data/c.nii" && Array.isArray(bad.notes) && bad.notes.some((n) => /quote/i.test(n)), `a line that splits into pieces that are not paths: the list says that names with spaces need quotes (${JSON.stringify(bad.notes || null)})`);
      const csv = parsePathList(`subject,path,age\ns1,/data/a.nii,34\ns2,"/data/with, comma/b.nii",40\n`);
      expectNew(csv.paths.join("|") === "/data/a.nii|/data/with, comma/b.nii" && csv.skipped.length === 0, `a .csv with a header line: only its "path" column is read, a quoted comma kept (${csv.paths.join(" | ")}; left out ${csv.skipped.length})`);
      const cm = parsePathList("# list made by find\n\n/data/a.nii\n   # another comment\n\n/data/b.nii\n");
      expectNew(cm.paths.join("|") === "/data/a.nii|/data/b.nii" && cm.skipped.length === 0, `empty lines and comment lines (#) are left out without being counted (${cm.paths.join(" | ")}; left out ${cm.skipped.length})`);
    }

    // ---------------- any folder above the files (plan WP2 change 1) ----------------
    const top = await opfsTree("v50d_pp", {
      "bme/outputs/sub-X/ses-V01/anat/rA.nii.gz": "rB.nii.gz",
      "bme/outputs/sub-X/ses-V01/anat/rB.nii.gz": "mov.nii.gz",
      "study/anat/sub/anat/rA.nii.gz": "rB.nii.gz",
      "elsewhere/x": null,
    });
    const anat = await opfsDir(top, "bme/outputs/sub-X/ses-V01/anat");
    const subX = await opfsDir(top, "bme/outputs/sub-X");
    const outputs = await opfsDir(top, "bme/outputs");
    const bme = await opfsDir(top, "bme");
    const upperAnat = await opfsDir(top, "study/anat");
    const lowerAnat = await opfsDir(top, "study/anat/sub/anat");
    const elsewhere = await opfsDir(top, "elsewhere");
    const K = "K:\\bme\\outputs\\sub-X\\ses-V01\\anat";
    const P1 = `${K}\\rA.nii.gz`;
    const P2 = `${K}\\rB.nii.gz`;
    const place = async (dir, paths, opts) => {
      if (!hasPlace) return { ok: false, text: "pathPlacePickedFolder is missing" };
      const r = await pathPlacePickedFolder(dir, paths, opts);
      return r || { ok: false, text: "no answer" };
    };
    for (const [dir, want, what] of [
      [anat, K, "the deepest folder (anat)"],
      [subX, "K:\\bme\\outputs\\sub-X", "a middle folder (sub-X)"],
      [bme, "K:\\bme", "the top folder (bme)"],
    ]) {
      const r = await place(dir, [P1, P2]);
      const stored = await storedPathOf(dir);
      expectNew(r.ok && r.path === want && stored === want, `picked ${what}: its full path is worked out from the names, no typing (${r.ok ? r.path : r.text}; stored ${stored})`);
      await forget(dir);
    }
    {
      const two = ["/study/anat/sub/anat/rA.nii.gz"];
      const r1 = await place(upperAnat, two);
      const r2 = await place(lowerAnat, two);
      expectNew(r1.ok && r1.path === "/study/anat" && r2.ok && r2.path === "/study/anat/sub/anat", `a folder name at two depths of the path: the position where the file is really found (upper anat ${r1.ok ? r1.path : r1.text}, lower anat ${r2.ok ? r2.path : r2.text})`);
      await forget(upperAnat);
      await forget(lowerAnat);
      const r3 = await place(elsewhere, [P1, P2]);
      expectNew(!r3.ok && /The folder elsewhere is not part of these paths/.test(r3.text || "") && (await storedPathOf(elsewhere)) === null, `a folder that is not part of the paths is refused with a sentence, nothing stored (${r3.text})`);
      // a drive root: the OPFS root has an empty name (Chrome may also report "K:"); not stored here,
      // so that the root does not cover the folders of the later checks
      const root = await navigator.storage.getDirectory();
      const rootPath = "K:\\v50d_pp\\bme\\outputs\\sub-X\\ses-V01\\anat\\rA.nii.gz";
      const r4 = await place(root, [rootPath], { store: false });
      expectNew(r4.ok && r4.path === "K:\\", `a root with an empty name is the drive root of the path (${r4.ok ? r4.path : r4.text})`);
      const fakeRoot = { kind: "directory", name: "K:", getDirectoryHandle: (n, o) => root.getDirectoryHandle(n, o), getFileHandle: (n, o) => root.getFileHandle(n, o) };
      const r5 = await place(fakeRoot, [rootPath], { store: false });
      expectNew(r5.ok && r5.path === "K:\\", `a root named "K:" is the drive root too (${r5.ok ? r5.path : r5.text})`);
    }

    // ---------------- the dialog: chain, one sentence, one button, no prompt, Details ----------------
    openFilesDialog();
    openUI.replace = false;
    pathUI.pending = null;
    pathUI.info = "";
    await settle();
    if (!pathUI.open) $('#openFilesBody [data-f="pathlist"]').click();
    await settle();
    const setText = (t) => {
      const ta = $("#pathListText");
      ta.value = t;
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const blockText = () => ($("[data-pathlist-pending]") ? $("[data-pathlist-pending]").textContent.replace(/\s+/g, " ").trim() : "");
    setText(`${P1}\n${P2}`);
    $('#openFilesBody [data-f="pathgo"]').click();
    await H().waitFor(() => /of 2 added/.test(pathUI.info), 15000);
    await settle();
    {
      const txt = blockText();
      expect(txt && /0 of 2 added/.test(pathUI.info), `two pasted paths in no known folder: none added, the dialog asks for a folder ("${pathUI.info}")`);
      expectNew(/K: › bme › outputs › sub-X › ses-V01 › anat/.test(txt), `the dialog shows the folder chain "K: › bme › outputs › sub-X › ses-V01 › anat" ("${txt.slice(0, 160)}")`);
      expectNew(/Browsers do not let a page open a file from its path\. Allow one of these folders once; a higher one covers more files later\./.test(txt), "…with the one sentence of the plan");
      const btn = $('[data-pathlist-pending] [data-f="pathfolder"]');
      expectNew(btn && btn.textContent.trim() === "Allow a folder…", `…and one button "Allow a folder…" (${btn ? btn.textContent.trim() : "none"})`);
    }
    // the browser refuses a folder (Chrome: "contains system files", typical for a drive root)
    {
      const keepPicker = window.showDirectoryPicker;
      window.showDirectoryPicker = async () => {
        throw new DOMException("Can't open this folder because it contains system files.", "SecurityError");
      };
      const btn = $('[data-pathlist-pending] [data-f="pathfolder"]');
      if (btn) btn.click();
      await settle();
      window.showDirectoryPicker = keepPicker;
      expectNew(/next folder down/.test(blockText()), `a folder the browser refuses: the dialog says to pick the next folder down ("${blockText().slice(0, 200)}")`);
    }
    // a person picks the middle folder "outputs", whose name is not the parent's (5.0c asked to type a path)
    await pathFolderPicked(outputs, pathUI.pending && pathUI.pending.parent);
    await H().waitFor(() => openUI.rows.filter((r) => r.path === P1 || r.path === P2).length === 2, 8000);
    await settle();
    expectNew(openUI.rows.filter((r) => r.path === P1 || r.path === P2).length === 2 && !pathUI.pending, `after allowing the middle folder "outputs" once, both files are added with no typed path (${openUI.rows.map((r) => r.path).join(", ") || "none"})`);
    expectNew((await storedPathOf(outputs)) === "K:\\bme\\outputs", `"outputs" is remembered as K:\\bme\\outputs (${await storedPathOf(outputs)})`);
    // the Details fold: one row per path, names only
    {
      const det = $("[data-pathlist-details]");
      const rows = det ? det.querySelectorAll("[data-pathlist-detail-row]") : [];
      const t = det ? det.textContent : "";
      expectNew(det && det.tagName === "DETAILS" && rows.length === 2 && /K:/.test(t) && /bme › outputs › sub-X/.test(t) && /K:\\bme\\outputs/.test(t) && /picked[^\n]*outputs/i.test(t), `the Details fold: one row per path with the drive, the folder chain, the remembered folder that matched and the picked folder (${rows.length} rows: "${t.replace(/\s+/g, " ").slice(0, 220)}")`);
    }
    // a missing file: the browser's error name is in the details ("outputs" is stored again here, so
    // that this check reads a known folder also where the step above failed)
    await History.setLocation(outputs, "K:\\bme\\outputs");
    setText(`${K}\\none.nii.gz`);
    $('#openFilesBody [data-f="pathgo"]').click();
    await H().waitFor(() => /of 1 added/.test(pathUI.info), 8000);
    await settle();
    {
      const t = $("[data-pathlist-details]") ? $("[data-pathlist-details]").textContent : "";
      expect(/1 not opened/.test(pathUI.info) && /none\.nii\.gz: not found/.test(pathUI.info), `a missing file is reported ("${pathUI.info}")`);
      expectNew(/NotFoundError/.test(t), "…and its Details row names the browser's error (NotFoundError)");
      // Copy details: the text on the clipboard (stubbed here), names only
      let copied = null;
      const clip = navigator.clipboard;
      const keepWrite = clip ? clip.writeText : null;
      if (clip) clip.writeText = async (s) => (copied = String(s));
      const cb = $('#openFilesBody [data-f="pathcopy"]');
      if (cb) cb.click();
      await settle();
      if (clip) clip.writeText = keepWrite;
      expectNew(cb && copied && /none\.nii\.gz/.test(copied) && /NotFoundError/.test(copied) && copied.length < 6000 && !/[\u0000-\u0008]/.test(copied), `"Copy details" puts the details on the clipboard: paths, folder names and error names, no file content (${copied ? copied.length : 0} characters)`);
    }
    // a folder that is not part of the paths: said in the dialog, nothing typed
    setText("K:\\other\\x.nii");
    $('#openFilesBody [data-f="pathgo"]').click();
    await H().waitFor(() => /of 1 added/.test(pathUI.info), 8000);
    await pathFolderPicked(elsewhere, pathUI.pending && pathUI.pending.parent);
    await settle();
    expectNew(/The folder elsewhere is not part of these paths\./.test(blockText()), `picking a folder that is not part of the paths: "The folder elsewhere is not part of these paths." in the dialog ("${blockText().slice(0, 160)}")`);
    // without a folder chooser (Safari, Firefox, iPad): choose the files, or drag them
    {
      const keepPend = pathUI.pending;
      pathUI.pending = { paths: [P1], parent: K };
      const html = pathListBlockHtml(false);
      expect(/data-f="pathbyname"/.test(html), "without a folder chooser the files are chosen (the list picks them by name)");
      expectNew(/drag/i.test(html), "…and the dialog says that dragging the files onto the window does the same");
      pathUI.pending = keepPend;
    }

    // ---------------- a remembered folder whose permission must be asked again ----------------
    {
      let state = "prompt",
        answer = "granted",
        asked = 0;
      // a folder handle as a browser gives it back after a reload: readable only after requestPermission
      const standIn = {
        kind: "directory",
        name: "anat",
        queryPermission: async () => state,
        requestPermission: async () => {
          asked++;
          state = answer;
          return answer;
        },
        getDirectoryHandle: (n, o) => anat.getDirectoryHandle(n, o),
        getFileHandle: (n, o) => anat.getFileHandle(n, o),
        isSameEntry: async (x) => x === standIn,
        resolve: async (x) => (x === standIn ? [] : anat.resolve(x)),
      };
      const r = await resolveListedPath(P1, [{ path: K, handle: standIn }]);
      expect(r.file && asked === 1, `a remembered folder with permission "prompt": asked once, then the file is read (${r.file ? r.file.name : r.error}, asked ${asked})`);
      // the remembered folders are only this stand-in (History.locations is put back below; the
      // stand-in is never written into the browser's storage)
      const keepLocations = History.locations;
      History.locations = async () => [{ handle: standIn, path: K }];
      state = "prompt";
      answer = "denied";
      asked = 0;
      openUI.rows = [];
      setText(P1);
      $('#openFilesBody [data-f="pathgo"]').click();
      await H().waitFor(() => /of 1 added/.test(pathUI.info), 8000);
      await settle();
      const again = $('#openFilesBody [data-f="pathagain"]');
      expectNew(again && /Allow anat again/.test(again.textContent), `the permission was refused: one button "Allow anat again" (${again ? again.textContent.trim() : "none"}; "${pathUI.info}")`);
      answer = "granted";
      if (again) again.click();
      await H().waitFor(() => openUI.rows.some((x) => x.path === P1), again ? 8000 : 10);
      expectNew(openUI.rows.some((x) => x.path === P1), `…pressing it asks again and the file is added (asked ${asked} times)`);
      History.locations = keepLocations;
    }

    // ---------------- L.givenPath: the path shown for every file whose path was given ----------------
    {
      // by name (no folder access): the file has the pasted path, no handle, so no fullPath
      const given = "/x/v50d_given/rB.nii.gz";
      openUI.rows = [];
      pathUI.pending = { paths: [given], parent: "/x/v50d_given" };
      pathListFilesChosen([await td("rB.nii.gz")]);
      await H().waitFor(() => openUI.rows.length === 1 && openUI.rows.every((r) => r.probe), 8000);
      const n0 = layers.length;
      $('#openFilesBody [data-f="open"]').click();
      await H().waitFor(() => layers.length === n0 + 1, 20000);
      await settle();
      const G = layers[layers.length - 1];
      selectLayer(G);
      await settle();
      const nameBtn = rowOf(G) && rowOf(G).querySelector('[data-act="select"]');
      const pathEl = $("#layersPanelBody [data-layer-path]");
      expectNew(G.givenPath === given && !G.fullPath && nameBtn && nameBtn.title.includes(given) && pathEl && pathEl.textContent.trim() === given, `a file opened from a pasted path shows that path in its Files row and its details (givenPath ${G.givenPath}; details "${pathEl ? pathEl.textContent.trim() : ""}")`);
      const valueRow = $(`#layerValues [data-val-row="${G.id}"] span`);
      expectNew(valueRow && valueRow.title === `#${layers.indexOf(G) + 1} ${given}`, `…and as the tip of its line in the values "At crosshair", after its number (${valueRow ? valueRow.title : "no line"})`);
      openHeaderFor(G);
      await settle();
      const hp = $("#hdrPath");
      expectNew(hp && hp.textContent.includes(given), `…and in the Header dialog (${hp ? hp.textContent.trim() : "no #hdrPath"})`);
      closeModal("headerModal");
      // through a known folder: the full path of the folder (fullPath, as in 5.0c)
      await History.setLocation(anat, K);
      openFilesDialog();
      openUI.replace = false;
      await settle();
      if (!pathUI.open) $('#openFilesBody [data-f="pathlist"]').click();
      await settle();
      setText(P2);
      $('#openFilesBody [data-f="pathgo"]').click();
      await H().waitFor(() => /1 of 1 added/.test(pathUI.info) && openUI.rows.length === 1 && openUI.rows.every((r) => r.probe), 8000);
      const n1 = layers.length;
      $('#openFilesBody [data-f="open"]').click();
      await H().waitFor(() => layers.length === n1 + 1 && layers[layers.length - 1].fullPath, 20000);
      await settle();
      const F = layers[layers.length - 1];
      selectLayer(F);
      await settle();
      const pf = $("#layersPanelBody [data-layer-path]");
      expect(F.fullPath === P2 && pf && pf.textContent.trim() === P2, `a file in a known folder shows its full path (fullPath ${F.fullPath})`);
      await forget(anat);
      await forget(outputs);
      // dragged in (a File, no path): only the name, with the sentence how to get the full path
      const n2 = layers.length;
      await openFiles([{ file: await td("rB.nii.gz"), role: "volume", mode: "full" }], { replace: false });
      await settle();
      const D = layers[layers.length - 1];
      selectLayer(D);
      await settle();
      const pd = $("#layersPanelBody [data-layer-path]");
      expect(layers.length === n2 + 1 && pd && pd.textContent.trim() === "rB.nii.gz", `a dragged file shows only its name (${pd ? pd.textContent.trim() : "none"})`);
      expectNew(pd && /The browser gives only the file name\. To see the full path, open its folder once with Open files ▸ Open folder…, paste its path, or open it with the launcher\./.test(pd.title), `…and its tip says how to get the full path ("${pd ? pd.title : ""}")`);
    }
    closeModal("openFilesModal");
    expectNew(promptCalls === 0, `no path flow of this part asked to type a path (window.prompt called ${promptCalls} times)`);
    stubDialogs();
  }

  // ======================================================================================
  // WP4 part 7: the transform types of MNI register in the Landmarks section (plan WP4 steps 4 to 8).
  // The menu select[data-lm="kind"] (label "Transform type") lists register's six types in register's
  // order, each with the first line of the plan as its text and the second line as its title; the
  // second line of the chosen type stands under the menu ([data-lm-kind-detail], with the note of
  // lmKindNote in [data-lm-kind-note]). A type that the present landmarks cannot determine is greyed
  // (disabled) and [data-lm-kind-grey] says why and what to do. (Until WP5 the thin-plate spline was
  // greyed with "comes with WP5"; since WP5 it is a type like the others, greyed only when the landmarks
  // cannot determine it: adapted older checks.) Under the table the fold <details data-lm-params> shows the fitted
  // numbers (<span data-lm-param="rx">…</span>; rotations in degrees with R = Rz·Ry·Rx, shifts in mm,
  // scales, the X shear in degrees), the 4 × 4 matrix ([data-lm-matrix]) and the direction
  // ([data-lm-direction], "#n moving → #m target"); for 12 it shows m4Describe's summary.
  // Landmarks are written straight into the list (file worlds of rA = target #1 and rB = moving #2):
  // the positions need not lie inside the volumes for the fit.
  // The landmark kind is not stored in projects or in the step record (27_record.js stores the list,
  // seq and active only), so "a project saved with a kind key from 5.0c opens" reduces to: the four
  // 5.0c keys are still accepted by the menu and fitted.
  function lmSetPairs(t, m, P, Q) {
    lmUI.list = [];
    lmUI.seq = 0;
    lmUI.active = null;
    recUI.steps = [];
    recUI.pos = 0;
    P.forEach((p, i) => {
      const lm = lmNew(`P${i + 1}`);
      lmSetPoint(lm, m, p.slice());
      lmSetPoint(lm, t, Q[i].slice());
    });
    lmChanged();
  }
  // the largest difference between two 4 × 4 matrices
  function maxDiff4(A, B) {
    let d = 0;
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(A[r][c] - B[r][c]));
    return d;
  }
  // a call that may throw on 5.0c (unknown kind keys): its error as a value
  function tryRun(fn) {
    try {
      return fn();
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  }
  // A state for a screenshot (no checks): Register with rA the target and rB the moving volume, the
  // known 10-number case of kindsPart with nPairs of its 8 pairs, the type 10 chosen (or 6 when it is
  // greyed), the Parameters fold open, only the Landmarks section unfolded
  async function kindsShot(nPairs) {
    stubDialogs();
    const [A, B] = await openVols(["rA.nii.gz", "rB.nii.gz"]);
    setLeftSection("files", false);
    setLeftSection("xfm", false);
    setLeftSection("lm", true);
    setWorkspaceMode("register");
    await settle();
    regSetTarget(A);
    regSetMoving(B);
    const P = [
      [10, 20, 30],
      [-15, 25, 10],
      [30, -10, 5],
      [-20, -25, 20],
      [5, 15, -30],
      [25, 30, -15],
      [-10, -5, -20],
      [0, 40, 25],
    ];
    const Ttrue = m4Mul(m4Translate([3, -2, 5]), m4Rotation(12, 0, 0), m4Diag([1.1, 0.9, 1.05]), m4Rotation(10, -5, 20));
    const n = Math.max(1, Math.min(8, nPairs));
    lmUI.kind = n >= 4 ? "lsq10" : "rigid";
    lmUI.paramsOpen = true;
    lmSetPairs(A, B, P.slice(0, n), P.slice(0, n).map((p) => m4Apply(Ttrue, p)));
    await settle();
    // the Parameters fold (8 pairs) or the menu (3 pairs) scrolled into the left bar's view
    const spot = n >= 4 ? $("#lmPanelBody details[data-lm-params]") : $('#lmPanelBody select[data-lm="kind"]');
    if (spot) spot.scrollIntoView({ block: n >= 4 ? "end" : "start" });
    await settle();
    out(`KINDSHOT ${n} pairs, type ${lmUI.kind}, fit ${lmComputeFit().ok}`);
  }
  async function kindsPart() {
    stubDialogs();
    const [A, B] = await openVols(["rA.nii.gz", "rB.nii.gz"]);
    expect(A && B && layers.indexOf(A) === 0 && layers.indexOf(B) === 1, `opened rA (#1) and rB (#2) (${order()})`);
    setLeftSection("lm", true);
    setWorkspaceMode("register");
    await settle();
    regSetTarget(A);
    regSetMoving(B);
    lmUI.kind = "rigid";
    await settle();
    const sel = () => $('#lmPanelBody select[data-lm="kind"]');
    const opt = (k) => (sel() ? [...sel().options].find((o) => o.value === k) : null);
    const enabledKinds = () => (sel() ? [...sel().options].filter((o) => !o.disabled).map((o) => o.value) : []);
    const greyText = () => ($("#lmPanelBody [data-lm-kind-grey]") || { textContent: "" }).textContent.replace(/\s+/g, " ").trim();
    const choose = async (k) => {
      const s = sel();
      if (s) {
        s.value = k;
        s.dispatchEvent(new Event("change", { bubbles: true }));
      }
      await settle();
    };
    // The known case: 8 spread points of rB (moving) and their places in rA (target) under
    // T_true = shift(3, −2, 5) · Rx(12°) · diag(1.1, 0.9, 1.05) · Rz(20°) · Ry(−5°) · Rx(10°),
    // i.e. register's 10-number type with rotations 10, −5, 20, scales 1.1, 0.9, 1.05 and X shear 12°.
    // m4Rotation(rx, ry, rz) of 11_xfm_math.js is Rz · Ry · Rx in degrees (also in 5.0c).
    const P = [
      [10, 20, 30],
      [-15, 25, 10],
      [30, -10, 5],
      [-20, -25, 20],
      [5, 15, -30],
      [25, 30, -15],
      [-10, -5, -20],
      [0, 40, 25],
    ];
    const Ttrue = m4Mul(m4Translate([3, -2, 5]), m4Rotation(12, 0, 0), m4Diag([1.1, 0.9, 1.05]), m4Rotation(10, -5, 20));
    const Q = P.map((p) => m4Apply(Ttrue, p));
    lmSetPairs(A, B, P, Q);
    await settle();

    // ---- the menu: six entries in register's order, their two lines, default 6
    {
      const s = sel();
      const label = s ? s.closest("label") : null;
      const wantText = [
        "6 · 3 rotations, 3 translations",
        "7 · 3 rotations, 3 translations, 1 scale",
        "9 · 3 rotations, 3 translations, 3 scales",
        "10 · 3 rotations, 3 translations, 3 scales, X shear",
        "12 · full affine",
        "Thin-plate spline (non-linear)",
      ];
      const wantTitle = ["rigid · tagtoxfm -lsq6 · register's default", "tagtoxfm -lsq7", "tagtoxfm -lsq9", "tagtoxfm -lsq10", "tagtoxfm -lsq12", "tagtoxfm -tps"];
      const opts = s ? [...s.options] : [];
      const texts = opts.map((o) => o.textContent.trim());
      expectNew(
        opts.map((o) => o.value).join(",") === "rigid,sim7,scale9,lsq10,affine,tps" && texts.join("|") === wantText.join("|"),
        `the menu lists register's six types in register's order (${texts.join(" | ")})`,
      );
      expectNew(opts.length === 6 && opts.every((o, n) => o.title.startsWith(wantTitle[n])), `each entry's second line is its title (${opts.map((o) => o.title).join(" | ")})`);
      expectNew(label && /^Transform type/.test(label.textContent.trim()), `the menu is labelled "Transform type" ("${label ? label.textContent.trim().slice(0, 20) : "no label"}")`);
      expect(lmUI.kind === "rigid" && s && s.value === "rigid", `the default type is rigid, 6 numbers (lmUI.kind ${lmUI.kind}, menu ${s && s.value})`);
      const det = $("#lmPanelBody [data-lm-kind-detail]");
      expectNew(det && det.textContent.includes("rigid · tagtoxfm -lsq6 · register's default"), `the second line of the chosen type stands under the menu ("${det ? det.textContent.trim() : "none"}")`);
      // (adapted in WP5: before WP5 the thin-plate spline was greyed here with "comes with WP5")
      expectNew(enabledKinds().join(",") === "rigid,sim7,scale9,lsq10,affine,tps" && greyText() === "", `8 spread pairs: all six types can be chosen, nothing is greyed ("${greyText()}")`);
    }

    // ---- greyed types say why: 3 pairs
    lmSetPairs(A, B, P.slice(0, 3), Q.slice(0, 3));
    await settle();
    {
      const note = $("#lmPanelBody [data-lm-kind-note]");
      expectNew(
        enabledKinds().join(",") === "rigid,sim7" && /needs 4 pairs, you have 3/.test(greyText()) && opt("affine") && /needs 4 pairs, you have 3/.test(opt("affine").title),
        `3 pairs: 9, 10 and 12 are greyed with the reason: "${greyText()}"`,
      );
      expectNew(note && /register and tagtoxfm need 4/.test(note.textContent), `…and rigid with 3 pairs carries lmKindNote's note ("${note ? note.textContent.trim() : "none"}")`);
      expect(lmComputeFit().ok, `rigid still fits 3 pairs (decision D5)`);
      // the 5.0c check of tests_v50b.js stays true: the chosen type keeps its sentence when it cannot be fitted
      lmUI.kind = "affine";
      lmChanged();
      await settle();
      const reason = $("#lmPanelBody [data-lm-reason]");
      expect(reason && /needs at least 4/.test(reason.textContent) && $("#lmPanelBody [data-lm=apply]").disabled, `12 chosen with 3 pairs: "${reason ? reason.textContent : "no reason"}" (Apply disabled)`);
      expectNew(sel() && sel().value === "affine" && opt("affine").disabled, `…and the menu still shows the chosen, greyed type (${sel() && sel().value})`);
      lmUI.kind = "rigid";
    }

    // ---- greyed types say why: the moving landmarks on one line
    {
      const Pl = [
        [0, 0, 0],
        [10, 10, 10],
        [20, 20, 20],
        [-10, -10, -10],
      ];
      lmSetPairs(
        A,
        B,
        Pl,
        Pl.map((p) => [p[0] + 2, p[1] - 1, p[2] + 3]),
      );
      await settle();
      const g = greyText();
      expectNew(enabledKinds().length === 0 && /the landmarks of #2 rB\.nii\.gz lie on one line/.test(g), `moving landmarks on one line: every type is greyed: "${g}"`);
    }

    // ---- greyed types say why: the moving landmarks in one plane (a single slice z = 0), the target
    //      the same plane turned about z and shifted (so the plane lies along the target's axes too)
    {
      const Pp = P.map((p) => [p[0], p[1], 0]);
      const Tz = m4Mul(m4Translate([2, 1, -3]), m4Rotation(0, 0, 15));
      lmSetPairs(
        A,
        B,
        Pp,
        Pp.map((p) => m4Apply(Tz, p)),
      );
      await settle();
      const g = greyText();
      expectNew(
        enabledKinds().join(",") === "rigid,sim7" && /the landmarks of #2 rB\.nii\.gz lie in one plane \(for example a single slice\): only 6 and 7 can be determined/.test(g),
        `moving landmarks in one slice: only 6 and 7 can be chosen: "${g}"`,
      );
      expect(lmComputeFit().ok, `rigid fits landmarks of one slice`);
    }

    // ---- 10: the known case is found, with its numbers in the Parameters fold
    lmSetPairs(A, B, P, Q);
    await settle();
    await choose("lsq10");
    const f10 = tryRun(() => lmComputeFit());
    expectNew(
      lmUI.kind === "lsq10" && f10.ok && f10.rms < 1e-6 && maxDiff4(f10.T, Ttrue) < 1e-6,
      `10 · … X shear fits the known case: RMS ${f10.ok ? f10.rms.toExponential(1) : f10.reason || f10.error} mm, largest matrix difference ${f10.ok ? maxDiff4(f10.T, Ttrue).toExponential(1) : "—"} (limit 1e-6)`,
    );
    {
      const fold = $("#lmPanelBody details[data-lm-params]");
      const par = (k) => {
        const el = $(`#lmPanelBody [data-lm-param="${k}"]`);
        return el ? Number(el.textContent.replace("−", "-")) : NaN;
      };
      const want = { rx: 10, ry: -5, rz: 20, tx: 3, ty: -2, tz: 5, sx: 1.1, sy: 0.9, sz: 1.05, shearX: 12 };
      const bad = Object.entries(want).filter(([k, v]) => !(Math.abs(par(k) - v) < 2e-3));
      expectNew(fold && bad.length === 0, `the Parameters fold shows the fitted numbers (${Object.keys(want).map((k) => `${k} ${par(k)}`).join(", ")}${bad.length ? `; wrong: ${bad.map((b) => b[0]).join(", ")}` : ""})`);
      const mat = $("#lmPanelBody [data-lm-matrix]");
      const nums = mat ? (mat.textContent.replace(/−/g, "-").match(/-?\d+\.\d+/g) || []).map(Number) : [];
      const matOk = nums.length === 16 && nums.every((v, n) => Math.abs(v - f10.T[Math.floor(n / 4)][n % 4]) < 1e-3);
      const dir = $("#lmPanelBody [data-lm-direction]");
      expectNew(matOk && dir && dir.textContent.includes("#2 rB.nii.gz → #1 rA.nii.gz"), `…the 4 × 4 matrix (${nums.length} numbers) and the direction ("${dir ? dir.textContent.trim() : "none"}")`);
      // the fold stays open when the panel is drawn again
      if (fold) {
        fold.open = true;
        fold.dispatchEvent(new Event("toggle"));
      }
      lmChanged();
      await settle();
      const fold2 = $("#lmPanelBody details[data-lm-params]");
      expectNew(fold2 && fold2.open, `the Parameters fold stays open after a change of the landmarks`);
    }

    // ---- 12: the fold shows m4Describe's summary
    await choose("affine");
    {
      const fa = lmComputeFit();
      const fold = $("#lmPanelBody details[data-lm-params]");
      expectNew(fa.ok && fold && fold.textContent.includes(m4Describe(fa.T).text) && !$("#lmPanelBody [data-lm-param]"), `12 · full affine: the fold shows the summary "${fa.ok ? m4Describe(fa.T).text : fa.reason}"`);
    }

    // ---- the thin-plate spline (adapted in WP5: before WP5 the menu kept the type and a spline set by
    //      code gave the reason "comes with WP5"; part 8, #v50d=tps, checks the spline itself)
    await choose("lsq10");
    await choose("tps");
    expectNew(lmUI.kind === "tps", `choosing the thin-plate spline makes it the type (lmUI.kind ${lmUI.kind})`);
    // (set by code, as a project could; 5.0c throws for the unknown key "tps", hence tryRun, and the
    // type goes back through the menu, which 5.0c also survives)
    lmUI.kind = "tps";
    tryRun(() => lmChanged());
    await settle();
    {
      const ft = tryRun(() => lmComputeFit());
      expectNew(ft.ok && ft.kind === "tps" && ft.tps && !$("#lmPanelBody [data-lm=apply]").disabled, `a thin-plate spline set by code fits the 8 pairs (${ft.ok ? `${ft.n} pairs` : ft.reason || ft.error}), Apply can be pressed`);
    }
    lmUI.kind = "rigid";
    tryRun(() => lmChanged());
    await choose("lsq10");

    // ---- Save .xfm with 10: register's name and tagtoxfm's flag in the comment, the same matrix
    T.lastDownload = null;
    tryRun(() => lmSaveXfm());
    {
      const dl = T.lastDownload;
      const text = dl ? await dl.blob.text() : "";
      const back = text ? tryRun(() => parseXfmText(text)) : null;
      expectNew(
        dl && /_lsq10\.xfm$/.test(dl.name) && text.includes("3 Rot'ns & 3 Transl'ns & 3 Scales & X shear") && text.includes("-lsq10") && back && back.M && maxDiff4(back.M, f10.T) < 1e-9,
        `Save .xfm: ${dl ? dl.name : "nothing saved"}, its comment names register's type and tagtoxfm -lsq10, and it reads back as the fit (${(text.split("\n")[1] || "").slice(0, 90)})`,
      );
    }

    // ---- Apply, the step record, Undo, Redo, Fine-tune by hand with 10
    {
      const T0 = B.T.map((r) => r.slice());
      const apply = $("#lmPanelBody [data-lm=apply]");
      if (apply) apply.click();
      await settle();
      const last = recUI.steps[recUI.pos - 1];
      expectNew(
        f10.ok && maxDiff4(B.T, m4Mul(A.T, f10.T)) < 1e-9 && B.xfm.source.startsWith("landmarks") && last && last.area === "xfm" && last.L === B && /landmark fit/.test(last.what) && /X shear/.test(last.what),
        `Apply with 10: rB = target · fit, its Transform base "${B.xfm.source}", one step "${last ? recStepText(last) : "none"}"`,
      );
      $("#lmPanelBody [data-lm=undo]").click();
      await settle();
      expectNew(f10.ok && f10.kind === "lsq10" && maxDiff4(B.T, T0) < 1e-12, `Undo takes the 10-number fit back`);
      $("#lmPanelBody [data-lm=redo]").click();
      await settle();
      expectNew(f10.ok && f10.kind === "lsq10" && maxDiff4(B.T, m4Mul(A.T, f10.T)) < 1e-9 && lmFitApplied(lmComputeFit()), `Redo puts it on again (the table says "Applied")`);
      alignSetMode("off");
      pickTool("cross");
      await settle();
      $("#lmPanelBody [data-lm=fine]").click();
      await settle();
      expectNew(lmUI.kind === "lsq10" && alignUI.open && alignUI.layer === B && currentTool() === "move", `Fine-tune by hand after a 10-number fit: Move on rB (tool ${currentTool()})`);
      alignSetMode("off");
      pickTool("cross");
      await settle();
    }

    // ---- the four kind keys of 5.0c are still accepted by the menu and fitted
    for (const k of ["rigid", "sim7", "scale9", "affine"]) {
      await choose(k);
      const f = lmComputeFit();
      expect(lmUI.kind === k && f.ok && sel() && sel().value === k, `the 5.0c key "${k}" is still a type of the menu and fits (RMS ${f.ok ? f.rms.toFixed(3) : f.reason} mm)`);
    }
    lmUI.kind = "rigid";
    lmUI.list = [];
    lmChanged();
    setWorkspaceMode("display");
    await settle();
  }

  // ======================================================================================
  // WP3 part 4: files sent by the launcher (plan WP3 "Page" and "Tests"). Run alone as #v50d=launcher on
  // the address test.html?launcher=<key> (run_all_offline.sh line v50d_launcher): serve.py answers the
  // launcher's /api routes with marvin_open.py's own respond() (src/launcher/), for the listed files
  // rA.nii.gz and rB.nii.gz and the test data folder as its --root (TEST_LAUNCHER_KEY in serve.py).
  // What the page must do (29_launcher.js): at start ask /api/ping (app and version), then /api/list, fetch
  // each file from /api/file?i=<n> and open them in the launcher's order, each with the path the launcher
  // gives as L.givenPath; pasted paths are asked from the launcher (/api/stat, /api/path, `p` written with
  // encodeURIComponent) before any folder question; `key=` on every request; a clear sentence when the
  // launcher does not answer, refuses the key or is another program.
  async function launcherPart() {
    stubDialogs();
    // the path flows must never ask to type a path, and the launcher's paths never ask for a folder
    let promptCalls = 0;
    window.prompt = () => {
      promptCalls++;
      return "";
    };
    let pickerCalls = 0;
    window.showDirectoryPicker = async () => {
      pickerCalls++;
      throw new DOMException("no folder chooser in this test", "AbortError");
    };
    const key = new URLSearchParams(location.search).get("launcher") || "";
    expect(key.length > 0, `the page address carries launcher=<key> (${location.search || "no query"})`);
    // the launcher as the test sees it, straight from serve.py (not through the page's code)
    let ping = {};
    try {
      ping = await (await fetch(`/api/ping?key=${encodeURIComponent(key)}`)).json();
    } catch (err) {
      ping = { error: String(err) };
    }
    const root = Array.isArray(ping.roots) ? ping.roots[0] : "";
    expect(ping.app === "marvin_open" && ping.version === 1 && ping.files === 2 && /^\/.*\/testdata$/.test(root || ""), `serve.py answers /api/ping as the launcher does (${JSON.stringify(ping)})`);
    const refused = await fetch(`/api/list?key=not-the-key`);
    expect(refused.status === 403, `serve.py refuses a wrong key with 403, as the launcher does (${refused.status})`);
    const hasUI = typeof launcherUI === "object" && launcherUI !== null;
    expectNew(hasUI && launcherUI.ready && typeof launcherUI.ready.then === "function", `the page started asking the launcher at start-up (launcherUI.ready: ${hasUI ? typeof launcherUI.ready : "no launcherUI"})`);
    if (hasUI && launcherUI.ready) await Promise.race([launcherUI.ready, sleep(30000)]);
    await H().waitFor(() => layers.filter((L) => L.kind === "volume" && !isDemo).length >= 2, hasUI ? 20000 : 3000);
    await settle();

    // ---------------- 1. the files of /api/list, opened at start ----------------
    expectNew(hasUI && launcherUI.state === "on" && launcherUI.files.length === 2, `the launcher answered: state "${hasUI ? launcherUI.state : "none"}", ${hasUI ? launcherUI.files.length : 0} listed files (${hasUI ? launcherUI.error || "no error" : ""})`);
    expectNew(order() === "rA,rB", `rA and rB opened in the launcher's order: rA #1, rB #2 (files bottom to top: ${order() || "none"})`);
    for (const name of ["rA.nii.gz", "rB.nii.gz"]) {
      const L = layers.find((x) => x.fileName === name || x.name === name);
      const want = `${root}/${name}`;
      const btn = L && rowOf(L) && rowOf(L).querySelector('[data-act="select"]');
      expectNew(L && L.givenPath === want && !L.fileHandle && btn && btn.title.includes(want), `${name} from the launcher: its Files row shows the absolute path ${want}, no folder handle (givenPath ${L ? L.givenPath || "none" : "not open"}; tip "${btn ? btn.title : ""}")`);
    }
    {
      // the bytes are the file's own: the voxel count of rA (90 x 100 x 80, mkdata50.py)
      const L = layers.find((x) => x.name === "rA.nii.gz" || x.fileName === "rA.nii.gz");
      const dims = L && L.dims ? L.dims.join("x") : "";
      expectNew(dims === "90x100x80", `rA's voxels came through the launcher whole (${dims || "not open"})`);
    }
    // every request the page made: key= on each, nothing outside /api/
    const reqs = hasUI && Array.isArray(launcherUI.requests) ? launcherUI.requests.slice() : [];
    const keyed = reqs.filter((u) => new URL(u, location.href).searchParams.get("key") === key);
    expectNew(reqs.length >= 4 && keyed.length === reqs.length && reqs.some((u) => u.startsWith("/api/ping?")) && reqs.some((u) => u.startsWith("/api/list?")) && reqs.filter((u) => u.startsWith("/api/file?i=")).length === 2, `at start: ping, list and file 0 and 1, each with key=<key> (${reqs.map((u) => u.split("?")[0]).join(", ") || "none"}; ${keyed.length} of ${reqs.length} with the key)`);

    // ---------------- 2. pasted paths: asked from the launcher, no folder question ----------------
    {
      openUI.rows = [];
      pathUI.pending = null;
      pathUI.open = true;
      openFilesDialog();
      await settle();
      const p1 = `${root}/rC.nii.gz`;
      const p2 = `${root}/../testdata/ref.nii.gz`; // ".." in the path: the launcher answers the real path
      const r = typeof openPathList === "function" ? await openPathList(`${p1}\n${p2}`) : null;
      await H().waitFor(() => openUI.rows.length === 2 && openUI.rows.every((x) => x.probe), 8000);
      const rowPaths = openUI.rows.map((x) => x.path).join(" | ");
      expectNew(r && r.found === 2 && r.outside === 0 && !pathUI.pending && pickerCalls === 0 && promptCalls === 0, `two pasted paths below the launcher's --root open with no folder question (found ${r ? r.found : "-"}, in no known folder ${r ? r.outside : "-"}; folder chooser ${pickerCalls}×, typed-path prompt ${promptCalls}×)`);
      expectNew(rowPaths === `${p1} | ${root}/ref.nii.gz`, `…the Open dialog lists them with the launcher's real paths (${rowPaths || "none"})`);
      const detail = $$("#openFilesBody [data-pathlist-detail-row]").map((e) => e.textContent.replace(/\s+/g, " ")).join(" / ");
      expectNew(/remembered folder the launcher/.test(detail), `…and its Details name the launcher as the place they came from (${detail.slice(0, 220) || "no Details"})`);
      const line = $("#openFilesBody [data-pathlist-launcher]");
      expectNew(line && /launcher/i.test(line.textContent) && line.textContent.includes(root), `the paste block says that the launcher answers, with its --root folder (${line ? line.textContent.trim() : "no line"})`);
      const n0 = layers.length;
      const openBtn = $('#openFilesBody [data-f="open"]');
      if (openBtn) openBtn.click();
      await H().waitFor(() => layers.length === n0 + 2, 20000);
      await settle();
      const C = layers.find((x) => x.name === "rC.nii.gz");
      expectNew(C && C.givenPath === p1 && !C.fileHandle, `rC opened from its pasted path through the launcher: givenPath ${C ? C.givenPath : "not open"}`);
      const pReqs = (hasUI ? launcherUI.requests : []).filter((u) => /^\/api\/(stat|path)\?/.test(u));
      const okEnc = pReqs.length >= 4 && pReqs.every((u) => u.includes(`p=${encodeURIComponent(p1)}&`) || u.includes(`p=${encodeURIComponent(p2)}&`)) && pReqs.every((u) => new URL(u, location.href).searchParams.get("key") === key);
      expectNew(okEnc, `…asked with /api/stat then /api/path, p written with encodeURIComponent and key=<key> (${pReqs.length} requests: ${pReqs.slice(0, 2).join(" ; ")})`);
    }
    {
      // a name with a space, #, &, + and %: written with encodeURIComponent it arrives whole
      // (testdata/launcher/, written by mkdata50d.py)
      const odd = `${root}/launcher/a b#c&d+e%f.txt`;
      const got = typeof launcherFindPath === "function" ? await launcherFindPath(odd) : null;
      const text = got && got.file ? await got.file.text() : "";
      expectNew(got && got.file && got.file.name === "a b#c&d+e%f.txt" && text === "DisplayPad launcher test: a b#c&d+e%f\n", `a path with a space, #, &, + and % comes back whole (${got ? (got.file ? `${got.file.name}, ${JSON.stringify(text)}` : got.text) : "no launcherFindPath"})`);
    }
    {
      // outside the --root folders: the launcher refuses (403), the page falls back to the folder question
      openUI.rows = [];
      pathUI.pending = null;
      const outside = "/etc/hostname_v50d_launcher_test";
      const r = typeof openPathList === "function" ? await openPathList(outside) : null;
      await settle();
      const detail = $$("#openFilesBody [data-pathlist-detail-row]").map((e) => e.textContent.replace(/\s+/g, " ")).join(" / ");
      expectNew(r && r.found === 0 && r.outside === 1 && pathUI.pending && /launcher: .*not below/i.test(detail), `a path outside the launcher's folders: not opened, the usual folder question, the Details say why (${detail.slice(0, 200) || "no Details"})`);
      // below the root but not there: "not found", no folder question
      openUI.rows = [];
      pathUI.pending = null;
      const missing = `${root}/no_such_file_v50d.nii.gz`;
      const m = typeof openPathList === "function" ? await openPathList(missing) : null;
      await settle();
      const info = ($("#openFilesBody [data-pathlist-info]") || {}).textContent || "";
      expectNew(m && m.found === 0 && m.missing === 1 && m.outside === 0 && !pathUI.pending && /launcher/i.test(info), `a path below the launcher's --root that does not exist: "not found" from the launcher, no folder question (${info})`);
    }

    // ---------------- 3. the launcher gone, the key refused, another program ----------------
    {
      const realFetch = window.fetch;
      // the launcher stopped (Ctrl+C): every /api request fails as fetch fails with no server
      window.fetch = (u, o) => (String(u).startsWith("/api/") ? Promise.reject(new TypeError("Failed to fetch")) : realFetch(u, o));
      openUI.rows = [];
      pathUI.pending = null;
      const toast0 = $("#toastBanner").textContent;
      const r = typeof openPathList === "function" ? await openPathList(`${root}/rC.nii.gz`) : null;
      await settle();
      const info = ($("#openFilesBody [data-pathlist-info]") || {}).textContent || "";
      const toast = $("#toastBanner").textContent;
      expectNew(hasUI && launcherUI.state === "gone" && /does not answer/.test(info) && /marvin_open/.test(toast) && toast !== toast0, `the launcher stopped: the paste block and a message say that it does not answer (state ${hasUI ? launcherUI.state : "-"}; "${info}"; toast "${toast}")`);
      // (not marked: without a launcher the path goes to the folder question as in 5.0c)
      expect(r && r.found === 0 && r.outside === 1 && pathUI.pending, `…the path falls back to the folder question (found ${r ? r.found : "-"}, outside ${r ? r.outside : "-"})`);
      window.fetch = realFetch;
      openUI.rows = [];
      pathUI.pending = null;
      const again = typeof openPathList === "function" ? await openPathList(`${root}/rC.nii.gz`) : null;
      expectNew(hasUI && launcherUI.state === "on" && again && again.found === 1 && !pathUI.pending, `the launcher back: the next "Add these files" asks it again and finds the file (state ${hasUI ? launcherUI.state : "-"}; found ${again ? again.found : "-"})`);
    }
    if (hasUI && typeof launcherPing === "function") {
      // the wrong key (an address copied without its key, or an old one)
      launcherUI.key = "not-the-key";
      await launcherPing();
      const refusedText = launcherUI.error;
      expectNew(launcherUI.state === "refused" && /refused/.test(refusedText) && /key/.test(refusedText), `a wrong key: state "${launcherUI.state}", "${refusedText}"`);
      launcherUI.key = key;
      // another program on that port (or another version of the launcher)
      const realFetch = window.fetch;
      window.fetch = (u, o) =>
        String(u).startsWith("/api/ping?") ? Promise.resolve(new Response(JSON.stringify({ app: "something_else", version: 7 }), { status: 200, headers: { "Content-Type": "application/json" } })) : realFetch(u, o);
      await launcherPing();
      const wrongText = launcherUI.error;
      window.fetch = realFetch;
      expectNew(launcherUI.state === "wrong" && /something_else/.test(wrongText) && /marvin_open/.test(wrongText), `another program answers /api/ping: state "${launcherUI.state}", "${wrongText}"`);
      await launcherPing();
      expectNew(launcherUI.state === "on" && !launcherUI.error, `the right key again: state "${launcherUI.state}"`);
    } else expectNew(false, "launcherPing() exists");
    {
      // a page opened with no launcher= in its address asks nothing (the page without the launcher)
      const k = typeof launcherKeyFromAddress === "function" ? launcherKeyFromAddress("?x=1") : null;
      const k2 = typeof launcherKeyFromAddress === "function" ? launcherKeyFromAddress(`?launcher=${key}`) : null;
      expectNew(k === "" && k2 === key, `the key comes only from launcher=<key> in the address ("${k}", "${k2 === key ? "the key" : k2}")`);
    }
    closeModal("openFilesModal");
    await settle();
  }

  // ======================================================================================
  // WP5 part 8: thin-plate splines in the page (plan WP5 steps 3 to 7, decision D4 "full"). Run alone as
  // #v50d=tps (run_all_offline.sh line v50d_tps). Data (mkdata50d.py): tps_target.mnc (#1, the target) and
  // tps_moving.mnc (#2), which shows the same smooth object bent by a known map, with 33 landmarks and 40
  // check points whose true positions in the moving volume are known (tps_landmarks.json). The .mnc files
  // are used so that the page and mincresample (check_tps.py) read the same world coordinates.
  // What the page must do (written before the code, 23_warp.js and 25_landmarks.js):
  //   - the type "Thin-plate spline" of the Landmarks section can be chosen (5 or more pairs spread in
  //     3D); its fit f maps the target's file world to the moving file world (lmFitTps(Q, P) of
  //     22_lm_math.js) and passes through every landmark; the LOO column holds lmTpsLeaveOneOut's
  //     distances (moving mm); the Error column's tip says that the plain error is zero by construction
  //   - Apply sets L.warp = { kind: "tps", tps, targetId, follow, source, seq } on the moving volume (one
  //     step of the step record; Undo removes it, Redo puts it back); the 4 x 4 matrix is kept, not used
  //   - a warped layer is drawn through the warp in Display and in Merged (a view voxel -> view world ->
  //     inverse(T_target) -> f -> inverse(A_moving) -> a voxel of the moving file), and follows the
  //     landmarks while they move (live)
  //   - the Files row shows a "WARPED" mark ([data-layer-warped]); the file's menu has "Remove the warp";
  //     "Fine-tune by hand" and "Save moved volume…" are disabled with the reason WARP_NO_HEADER_TEXT
  //   - Save .xfm writes lmWriteTpsXfm's text (Thin_Plate_Spline_Transform; no grid file is needed);
  //     loading it again (loadTransformFile) gives the same f, as a warp that does not follow the landmarks
  //   - Resample & save (resampleSpec, 13_volwrite.js) samples the moving volume at f(target point) for
  //     every voxel of the target grid, the dialog's default target being the warp's target; the output
  //     and the .xfm go to testout/tps/ for check_tps.py (mincresample with the same .xfm)
  //   - a TIME line: one 256 x 256 slice of a 256³ float volume drawn through a warp of 10 and 30 landmarks
  // Every check here is new in 5.0d except the opening of the two files.
  // the real value (file units) of a display value of layer L (as layerRealText of 12_layers.js)
  const realOf = (L, v) => L.realRange[0] + (v * (L.realRange[1] - L.realRange[0])) / 1000;
  // mean |moving − target| in file units at every 3rd voxel of three axial slices of the target grid,
  // the moving volume read where space sp draws it (spaceValueAt, 01c_views.js: through sp.geom)
  function valueGap(sp, t, m) {
    let sum = 0,
      n = 0;
    const slices = [0.4, 0.5, 0.6].map((x) => Math.round(t.dims[2] * x));
    for (const k of slices)
      for (let j = 0; j < t.dims[1]; j += 3)
        for (let i = 0; i < t.dims[0]; i += 3) {
          const a = spaceValueAt(sp, t, [i, j, k]),
            b = spaceValueAt(sp, m, [i, j, k]);
          if (a === null || b === null) continue;
          sum += Math.abs(realOf(t, a) - realOf(m, b));
          n++;
        }
    return n ? sum / n : NaN;
  }
  // Merged in its "two colours" mode: the target's grey in red and blue, the moving volume's grey in
  // green (regMergedRenderSlice, 24_register.js). The mean |red − green| over the axial picture
  // (v.img32: one pixel per voxel, bytes R, G, B, A) says how far the two drawn pictures are apart.
  function twoColourGap(sp) {
    const v = sp.views.find((x) => x.axis === 2);
    if (!v || !v.img32) return NaN;
    let sum = 0;
    for (let i = 0; i < v.img32.length; i++) {
      const p = v.img32[i];
      sum += Math.abs((p & 255) - ((p >>> 8) & 255));
    }
    return sum / v.img32.length;
  }
  // the largest distance between f of two thin-plate splines (or of a spline and a list) at points pts
  function tpsGap(a, b, pts) {
    let d = 0;
    for (const p of pts) {
      const x = lmTpsApply(a, p),
        y = Array.isArray(b) ? b[pts.indexOf(p)] : lmTpsApply(b, p);
      d = Math.max(d, Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]));
    }
    return d;
  }
  // a file written by the page, saved by serve.py under testout/ (as in tests_v50c.js)
  async function upload(rel, blob) {
    const r = await fetch(`/upload?name=${encodeURIComponent(rel)}`, { method: "POST", body: blob });
    if (!r.ok) throw new Error(`upload ${rel}: ${r.status}`);
    return `testout/${rel}`;
  }
  async function tpsPart() {
    stubDialogs();
    // Standalone TPS pixel-diff checks require stable viewport height without async no-disk-folder banners.
    const prevSuppressDisk = typeof recUI === "object" ? recUI.suppressDisk : false;
    if (typeof recUI === "object") recUI.suppressDisk = true;
    if (typeof historyWarnClear === "function") historyWarnClear();
    try {
    const doc = await (await fetch("/td/tps_landmarks.json")).json();
    const [Tg, Mv] = await openVols([doc.target, doc.moving]);
    expect(Tg && Mv && layers.indexOf(Tg) === 0 && layers.indexOf(Mv) === 1, `opened ${doc.target} (#1) and ${doc.moving} (#2) (${order()})`);
    const has = (name) => typeof window[name] === "function";
    const Q = doc.landmarks.map((x) => x.target),
      P = doc.landmarks.map((x) => x.moving);
    const checkT = doc.checks.map((x) => x.target),
      checkM = doc.checks.map((x) => x.moving);
    // the Display picture before anything is applied (axial view of the main space)
    setWorkspaceMode("display");
    await settle();
    const dispBefore = grab(views[2].canvas);
    setLeftSection("files", true);
    setLeftSection("lm", true);
    setWorkspaceMode("register");
    await settle();
    regSetTarget(Tg);
    regSetMoving(Mv);
    regSetMergedMode("blend");
    lmUI.kind = "rigid";
    lmSetPairs(Tg, Mv, P, Q);
    await settle();
    const sel = () => $('#lmPanelBody select[data-lm="kind"]');
    const choose = async (k) => {
      const s = sel();
      if (s) {
        s.value = k;
        s.dispatchEvent(new Event("change", { bubbles: true }));
      }
      await settle();
    };
    const tpsOpt = sel() ? [...sel().options].find((o) => o.value === "tps") : null;
    expectNew(tpsOpt && !tpsOpt.disabled, `33 pairs spread in 3D: the thin-plate spline can be chosen (${tpsOpt ? (tpsOpt.disabled ? `greyed: ${tpsOpt.title}` : "enabled") : "no entry"})`);
    await choose("tps");
    expectNew(lmUI.kind === "tps" && sel() && sel().value === "tps", `choosing it makes it the type (lmUI.kind ${lmUI.kind})`);

    // ---- the fit: f passes through every landmark; the LOO column; the Error column's tip
    const f = tryRun(() => lmComputeFit());
    // (on code without the spline the menu keeps another type, whose fit has no f.tps)
    const fitOk = !!(f.ok && f.kind === "tps" && f.tps);
    const through = fitOk && f.tps ? tpsGap(f.tps, P, Q) : Infinity;
    expectNew(fitOk && f.kind === "tps" && f.tps && f.tps.n === 33 && through < 1e-9, `the fit passes through every landmark: largest |f(target point) − moving point| ${fitOk ? through.toExponential(1) : f.reason || f.error} mm over ${f.tps ? f.tps.n : 0} pairs (limit 1e-9)`);
    {
      const loo = has("lmTpsLeaveOneOut") ? lmTpsLeaveOneOut(Q, P) : [];
      const rows = lmUI.list;
      let worst = 0,
        cellsOk = true;
      rows.forEach((lm, n) => {
        const got = fitOk && f.looErr ? f.looErr.get(lm.id) : NaN;
        worst = Math.max(worst, Math.abs(got - loo[n]));
        const cell = $(`#lmPanelBody [data-lm-loo="${lm.id}"]`);
        if (!cell || cell.textContent.trim() !== lmFmt(loo[n])) cellsOk = false;
      });
      expectNew(fitOk && loo.length === 33 && worst < 1e-9 && cellsOk, `the LOO column holds lmTpsLeaveOneOut's distances (moving mm; largest difference ${worst.toExponential(1)}, cells ${cellsOk ? "as lmFmt" : "differ"}; LOO RMS ${fitOk ? lmFmt(f.looRms) : "—"} mm)`);
      const th = $$("#lmPanelBody .dp-lm-table th").find((x) => x.textContent.trim() === "Error");
      expectNew(th && /zero by construction/.test(th.title), `the Error column's tip says the plain error is zero by construction ("${th ? th.title : "no column"}")`);
    }
    // ---- the known bend is recovered: f at the 40 check points against their true moving positions,
    //      and the same for the best 12-number fit (moving -> target, so its inverse gives the moving point)
    {
      let eT = 0,
        eA = 0;
      const aff = lmFit(P, Q, "affine");
      const Ai = aff.ok ? m4Inv(aff.T) : m4Identity();
      checkT.forEach((t, n) => {
        const m = checkM[n];
        const ft = fitOk ? lmTpsApply(f.tps, t) : [Infinity, 0, 0];
        const fa = m4Apply(Ai, t);
        eT += Math.hypot(ft[0] - m[0], ft[1] - m[1], ft[2] - m[2]) / checkT.length;
        eA += Math.hypot(fa[0] - m[0], fa[1] - m[1], fa[2] - m[2]) / checkT.length;
      });
      expectNew(fitOk && eT < 1 && eT < 0.4 * eA, `the known bend is recovered: mean distance to the true position at 40 check points ${eT.toFixed(3)} mm with the spline, ${eA.toFixed(3)} mm with the 12-number fit (limits 1 mm and 0.4 × the 12-number fit)`);
    }

    // ---- Apply: the warp, one step, the marks; Merged and Display drawn through it
    const merged = regMergedSpace();
    const mergedBefore = grab(axialOf(merged));
    const T0 = Mv.T.map((r) => r.slice());
    const stepsBefore = recUI.pos;
    const apply = $("#lmPanelBody [data-lm=apply]");
    expectNew(fitOk && apply && !apply.disabled, `Apply can be pressed for the spline`);
    if (apply) apply.click();
    await settle();
    // MARVIN 1.4/1.5: dismiss the standalone no-disk-folder warning bar so pixel-exact
    // before/after canvas comparisons compare at identical viewport height.
    if (typeof historyWarnClear === "function") historyWarnClear();
    await settle();
    const w = Mv.warp;
    const last = recUI.steps[recUI.pos - 1];
    expectNew(
      w && w.kind === "tps" && w.targetId === Tg.id && w.follow === true && w.tps && tpsGap(w.tps, f.tps, checkT) < 1e-12 && maxDiff4(Mv.T, T0) < 1e-12,
      `Apply sets the warp on #2 (kind ${w ? w.kind : "none"}, target ${w ? w.targetId : "—"}, follows the landmarks ${w ? w.follow : "—"}); its 4 × 4 matrix stays as it was`,
    );
    expectNew(recUI.pos === stepsBefore + 1 && last && last.area === "xfm" && last.L === Mv && /thin-plate spline/i.test(last.what), `one step in the record: "${last ? recStepText(last) : "none"}"`);
    const appliedEl = $("#lmPanelBody [data-lm-applied]");
    expectNew(w && w.kind === "tps" && appliedEl && appliedEl.dataset.lmApplied === "true", `the table says the spline is applied ("${appliedEl ? appliedEl.textContent.trim().slice(0, 80) : "no line"}")`);
    {
      selectLayer(Mv);
      await settle();
      const row = rowOf(Mv);
      const mark = row ? row.querySelector("[data-layer-warped]") : null;
      expectNew(mark && /WARPED/i.test(mark.textContent), `the Files row of #2 shows the mark "${mark ? mark.textContent.trim() : "none"}"`);
      const items = (has("fileMenuItems") ? fileMenuItems(Mv) : []).filter(Boolean);
      const removeItem = items.find((x) => x.label === "Remove the warp");
      const savedItem = items.find((x) => x.label === "Save moved volume…");
      const reason = typeof WARP_NO_HEADER_TEXT === "string" ? WARP_NO_HEADER_TEXT : "(no reason text)";
      expectNew(removeItem && savedItem && savedItem.disabled && savedItem.tip && savedItem.tip.includes(reason), `its menu has "Remove the warp", and "Save moved volume…" is disabled with the reason ("${savedItem ? savedItem.tip : "no item"}")`);
      const sm = $('#layersPanelBody [data-act="savemoved"]');
      const fine = $("#lmPanelBody [data-lm=fine]");
      expectNew(sm && sm.disabled && sm.title.includes(reason) && fine && fine.disabled && fine.title.includes(reason), `"Save moved volume…" (Files) and "Fine-tune by hand" (Landmarks) are disabled: "${reason}"`);
      expectNew(/a non-linear warp cannot be written into a file header; use Resample & save/.test(reason), `the reason is the plan's sentence ("${reason}")`);
    }
    const mergedAfter = grab(axialOf(merged));
    expectNew(w && picDiff(mergedBefore, mergedAfter) >= PIC_MIN, `Merged changes when the warp is applied (${picDiff(mergedBefore, mergedAfter)} pixels)`);
    // the drawn pictures and the values against the 12-number fit
    regSetMergedMode("two");
    await settle();
    const gapTpsPx = twoColourGap(merged),
      gapTpsVal = valueGap(merged, Tg, Mv);
    regSetMergedMode("blend");
    await choose("affine");
    const fa = lmComputeFit();
    const applyA = $("#lmPanelBody [data-lm=apply]");
    const hadWarp = !!Mv.warp;
    if (applyA) applyA.click();
    await settle();
    expectNew(hadWarp && !Mv.warp && fa.ok && maxDiff4(Mv.T, m4Mul(Tg.T, fa.T)) < 1e-9, `Apply of the 12-number fit replaces the warp (warp ${Mv.warp ? "still there" : "gone"})`);
    regSetMergedMode("two");
    await settle();
    const gapAffPx = twoColourGap(merged),
      gapAffVal = valueGap(merged, Tg, Mv);
    regSetMergedMode("blend");
    expectNew(w && gapTpsPx < 0.6 * gapAffPx, `the drawn Merged picture fits the target better with the spline: mean |red − green| ${gapTpsPx.toFixed(2)} against ${gapAffPx.toFixed(2)} grey levels with the 12-number fit (limit 0.6 ×)`);
    expectNew(w && gapTpsVal < 0.5 * gapAffVal, `…and so do the values where Merged reads them: mean |moving − target| ${gapTpsVal.toFixed(2)} against ${gapAffVal.toFixed(2)} (file units, limit 0.5 ×)`);
    lmUndo();
    await settle();
    expectNew(Mv.warp && Mv.warp.kind === "tps" && maxDiff4(Mv.T, T0) < 1e-12, `Undo of the 12-number Apply brings the warp back (warp ${Mv.warp ? "back" : "missing"})`);
    await choose("tps");
    // Display: the moving volume is warped there too (the same mapping through the view grid)
    setWorkspaceMode("display");
    await settle();
    {
      const P0 = anchorToWorld();
      let worst = 0;
      for (const ijk of [
        [10, 12, 14],
        [36, 40, 32],
        [60, 70, 50],
        [20, 65, 30],
      ]) {
        const want = Mv.warp ? m4Apply(m4Inv(Mv.A), lmTpsApply(Mv.warp.tps, m4Apply(m4Inv(Tg.T), m4Apply(P0, ijk)))) : [NaN, NaN, NaN];
        const got = layerVoxelOf(Mv, ijk[0], ijk[1], ijk[2]);
        worst = Math.max(worst, Math.hypot(got[0] - want[0], got[1] - want[1], got[2] - want[2]));
      }
      const dispAfter = grab(views[2].canvas);
      expectNew(worst < 1e-6 && picDiff(dispBefore, dispAfter) >= PIC_MIN, `Display reads and draws #2 through the warp: voxel of the view grid -> its moving voxel (largest difference ${worst.toExponential(1)} voxels), the axial picture changed (${picDiff(dispBefore, dispAfter)} pixels)`);
    }
    // Undo removes the warp: both pictures as before; Redo puts it back
    setWorkspaceMode("register");
    await settle();
    lmUndo();
    if (typeof historyWarnClear === "function") historyWarnClear();
    await settle();
    // (the pictures are compared pixel for pixel, as mergedBefore was drawn: the landmark rings drawn over
    // pictures that are already there. In the first frame after Undo, Chrome draws all the new column
    // pictures and the rings in one go, and its anti-aliasing of the ring edges then differs by up to 13
    // grey levels at about 40 pixels, with the same canvas state and the same numbers (checked while
    // building WP5: same matrix, landmarks, metrics and context settings). One more drawing of the Merged
    // views' overlays reads the picture of the state itself; a wrong picture would still differ.)
    for (const v of merged.views) v.overlayDirty = true;
    scheduleRender();
    await settle();
    const mergedUndo = grab(axialOf(merged));
    expectNew(w && !Mv.warp && picDiff(mergedBefore, mergedUndo) === 0, `Undo removes the warp: Merged as before Apply (${picDiff(mergedBefore, mergedUndo)} pixels differ)`);
    recRedo();
    if (typeof historyWarnClear === "function") historyWarnClear();
    await settle();
    expectNew(Mv.warp && Mv.warp.kind === "tps" && picDiff(mergedAfter, grab(axialOf(merged))) === 0, `Redo puts it back: Merged as after Apply (${picDiff(mergedAfter, grab(axialOf(merged)))} pixels differ)`);

    // ---- live: a landmark moves, the warp follows it; Undo of that step brings the old warp back
    {
      const lm = lmUI.list[0];
      const before = grab(axialOf(merged));
      const q = lm.pts[Tg.id].slice();
      const step = lmPushUndo(`moved ${lm.name} in ${Tg.name}`);
      lmSetPoint(lm, Tg, [q[0] + 3, q[1] - 2, q[2]]);
      lmChanged();
      await settle();
      const moved = Mv.warp ? tpsGap(Mv.warp.tps, [lm.pts[Mv.id]], [lm.pts[Tg.id]]) : Infinity;
      expectNew(step && Mv.warp && moved < 1e-9 && picDiff(before, grab(axialOf(merged))) >= PIC_MIN, `the warp follows a landmark that moves: f(new target point) = its moving point (${moved.toExponential(1)} mm), Merged changed (${picDiff(before, grab(axialOf(merged)))} pixels)`);
      lmUndo();
      await settle();
      const back = Mv.warp ? tpsGap(Mv.warp.tps, f.tps, checkT) : Infinity;
      expectNew(back < 1e-9 && picDiff(before, grab(axialOf(merged))) === 0, `Undo of that move: the warp of the old landmarks again (${back.toExponential(1)} mm at the check points), Merged as before`);
    }

    // ---- Save .xfm: lmWriteTpsXfm's text, and the round trip through loadTransformFile
    T.lastDownload = null;
    tryRun(() => lmSaveXfm());
    const dl = T.lastDownload;
    const xfmText = dl ? await dl.blob.text() : "";
    const parsed = xfmText && has("lmParseTpsXfm") ? lmParseTpsXfm(xfmText) : { ok: false };
    expectNew(
      dl && /_tps\.xfm$/.test(dl.name) && /Transform_Type = Thin_Plate_Spline_Transform;/.test(xfmText) && /Invert_Flag = True;/.test(xfmText) && parsed.ok && tpsGap(parsed, f.tps, checkT) < 1e-9,
      `Save .xfm: ${dl ? dl.name : "nothing saved"} is a Thin_Plate_Spline_Transform (Invert_Flag = True) and reads back as the fit (${parsed.ok ? tpsGap(parsed, f.tps, checkT).toExponential(1) : parsed.reason || "not read"} mm at the check points)`,
    );
    expectNew(dl && /Thin_Plate_Spline_Transform/.test(xfmText) && !/grid/i.test(xfmText.split("\n").filter((l) => !l.startsWith("%")).join("\n")), `…and needs no grid file (no Displacement_Volume line)`);
    if (dl) await upload("tps/app_tps.xfm", dl.blob);
    {
      // Remove the warp (the file's menu), then load the saved file: the same f, not following the landmarks
      const items = (has("fileMenuItems") ? fileMenuItems(Mv) : []).filter(Boolean);
      const removeItem = items.find((x) => x.label === "Remove the warp");
      const n0 = recUI.pos;
      if (removeItem) removeItem.run();
      await settle();
      expectNew(removeItem && !Mv.warp && recUI.pos === n0 + 1 && !rowOf(Mv).querySelector("[data-layer-warped]"), `"Remove the warp": gone, one step, no mark (step "${recUI.steps[recUI.pos - 1] ? recStepText(recUI.steps[recUI.pos - 1]) : "none"}")`);
      await loadTransformFile(new File([xfmText], "app_tps.xfm"), Mv, Tg);
      await settle();
      const lw = Mv.warp;
      expectNew(lw && fitOk && lw.kind === "tps" && lw.follow === false && lw.targetId === Tg.id && /app_tps\.xfm/.test(lw.source) && tpsGap(lw.tps, f.tps, checkT) < 1e-9 && rowOf(Mv).querySelector("[data-layer-warped]"), `Load app_tps.xfm onto #2 relative to #1: the same f (${lw ? tpsGap(lw.tps, f.tps, checkT).toExponential(1) : "no warp"} mm), not following the landmarks, marked again`);
      // a loaded warp stays when the landmarks change
      lmSetPoint(lmUI.list[1], Tg, [0, 0, 0.5]);
      lmChanged();
      await settle();
      expectNew(lw && Mv.warp === lw && fitOk && tpsGap(Mv.warp.tps, f.tps, checkT) < 1e-9, `…a loaded warp does not follow the landmarks`);
      // the landmarks of the file again (lmSetPairs also empties the step record)
      lmSetPairs(Tg, Mv, P, Q);
      lmUI.kind = "tps";
      lmChanged();
      await settle();
    }

    // ---- Resample & save onto the target: the dialog's default target, the same mapping as Merged, files
    //      for check_tps.py
    {
      const lw = Mv.warp;
      openResampleDialog(Mv);
      await settle();
      expectNew(lw && resampleUI.src === Mv && resampleUI.target === Tg, `Resample & save of the warped #2 offers the warp's target #1 as the grid (${resampleUI.target ? fileTag(resampleUI.target) : "none"})`);
      closeModal("resampleModal");
      const spec = lw ? resampleSpec(Mv, Tg, "linear", { memory: true }) : null;
      let worst = 0,
        compared = 0;
      if (spec) {
        const [nx, ny, nz] = Tg.dims;
        const outBuf = new Float32Array(nx * ny * nz);
        spec.fill(0, outBuf.length, outBuf);
        for (let k = 4; k < nz; k += 9)
          for (let j = 3; j < ny; j += 11)
            for (let i = 2; i < nx; i += 7) {
              const v = spaceValueAt(merged, Mv, [i, j, k]);
              if (v === null) continue;
              worst = Math.max(worst, Math.abs(outBuf[i + j * nx + k * nx * ny] - realOf(Mv, v)));
              compared++;
            }
      }
      const range = Mv.realRange[1] - Mv.realRange[0];
      expectNew(spec && compared > 100 && worst < 1e-4 * range, `resampleSpec samples #2 where Merged draws it: ${compared} voxels, largest difference ${worst.toExponential(1)} (limit 1e-4 × the range ${range.toFixed(0)})`);
      // the file the dialog writes (NIfTI on the target's grid) for check_tps.py
      resampleUI.src = Mv;
      resampleUI.target = Tg;
      resampleUI.interp = "linear";
      resampleUI.format = "nii.gz";
      resampleUI.sidecar = false;
      T.lastDownload = null;
      await runResample();
      await settle();
      const out1 = T.lastDownload;
      // MARVIN 1.4/1.5 (N1 A): extension-preserving pair filename with _resampled suffix (tps_target.mnc or .nii.gz)
      expectNew(lw && out1 && /_to_tps_target_(mnc|nii_gz)_resampled\.nii\.gz$/.test(out1.name), `Resample & save wrote ${out1 ? out1.name : "nothing"}`);
      if (out1) await upload("tps/app_resampled.nii.gz", out1.blob);
      // the 12-number fit of the same landmarks, resampled the same way, for check_tps.py's comparison
      const aff = lmFit(P, Q, "affine");
      if (aff.ok) {
        await upload("tps/app_affine.xfm", new Blob([writeXfmText(aff.T, "12-number fit of the same 33 landmarks (tests_v50d.js part 8)")], { type: "text/plain" }));
        out(`TPS files for check_tps.py: testout/tps/app_tps.xfm, testout/tps/app_resampled.nii.gz, testout/tps/app_affine.xfm`);
      }
    }

    // ---- 3D view and projects (plan WP5 step 6): what is the case, as lines (no pass / fail)
    out(`TPS note: the 3D view's slice planes are wire rectangles (build3DSlicePlanes, 01d_scene3d.js), not textured slices, so a warp does not show there; projects do not store warps in 5.0d (the .tag and .xfm files are the record)`);

    // ---- the redraw time: one 256 x 256 slice of a 256³ float volume through a warp
    {
      const N = 256;
      const data = new Float32Array(N * N * N);
      for (let n = 0; n < data.length; n++) data[n] = (n % 997) * 1.0;
      const fake = { kind: "volume", data, dims: [N, N, N], scale: 1, interp: "linear", opacity: 1, checker: false };
      const disp = { ...layerDisp(Mv), lutMin: 0, lutMax: 996, opacity: 1, checker: false };
      const buf = new Uint32Array(N * N);
      // a small seeded generator (the same numbers at every run): x -> (a·x + c) mod 2^32
      let seed = 12345;
      const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
      const timeOf = (g, slices = 10) => {
        const t0 = performance.now();
        for (let s = 0; s < slices; s++) drawVolumeLayer(fake, buf, N, N, 0, 1, N, 2, 100 + s, true, g, disp);
        return (performance.now() - t0) / slices;
      };
      const plain = { M: [[1, 0, 0, 0.3], [0, 1, 0, -0.2], [0, 0, 1, 0.1], [0, 0, 0, 1]], fast: false };
      const tPlain = timeOf(plain);
      const times = {};
      for (const n of [10, 30]) {
        const tq = [],
          mq = [];
        for (let i = 0; i < n; i++) {
          const p = [20 + 216 * rnd(), 20 + 216 * rnd(), 20 + 216 * rnd()];
          tq.push(p);
          mq.push([p[0] + 6 * (rnd() - 0.5), p[1] + 6 * (rnd() - 0.5), p[2] + 6 * (rnd() - 0.5)]);
        }
        const tps = lmFitTps(tq, mq);
        const warp = { kind: "tps", tps, targetId: null, follow: false, source: "timing", seq: 900000 + n };
        times[n] = has("warpMap") ? timeOf({ M: m4Identity(), fast: false, warpMap: warpMap(warp, m4Identity(), m4Identity()) }) : NaN;
      }
      out(`TIME v50d tps: one 256 x 256 slice of a 256³ float volume (trilinear) through a thin-plate spline of 10 landmarks ${times[10].toFixed(1)} ms, of 30 landmarks ${times[30].toFixed(1)} ms; through a plain matrix ${tPlain.toFixed(1)} ms (a redraw of the three views is about 3 slices)`);
      expectNew(times[10] < 300 && times[30] < 600, `a warped 256 x 256 slice of a 256³ volume is drawn in ${times[10].toFixed(0)} ms (10 landmarks) and ${times[30].toFixed(0)} ms (30 landmarks) (limits 300 and 600 ms)`);
    }
    setWorkspaceMode("display");
    await settle();
    } finally {
      if (typeof recUI === "object") recUI.suppressDisk = prevSuppressDisk;
    }
  }

  // ======================================================================================
  T.v50d = async (arg) => {
    stubDialogs();
    dpSettings.viewGrid = "auto"; // the 5.0 default (the runner sets the 4.6 values for the older suites)
    regUI.layout = "columns";
    if (arg === "text") return textPart();
    if (arg === "narrow") return narrowPart();
    if (arg === "diag") return diagPart();
    // part 6 alone (WP1c), for work on it; the full #v50d runs it after part 5
    if (arg === "numbers") return numbersPart();
    // part 5 alone (WP1b), for work on it; the full #v50d runs it after part 2
    if (arg === "labels") return labelsPart();
    if (arg === "labshot") return labelsShot();
    // part 3 alone (WP2), for work on it; the full #v50d runs it after part 6
    if (arg === "paths") return pathsPart();
    // part 7 alone (WP4), for work on it; the full #v50d runs it after part 3
    if (arg === "kinds") return kindsPart();
    // screenshot states of part 7: #v50d=kindshot (8 pairs, type 10) and #v50d=kindshot3 (3 pairs)
    if (arg === "kindshot") return kindsShot(8);
    if (arg === "kindshot3") return kindsShot(3);
    // part 4 (WP3): the launcher; only on the address test.html?launcher=<key> (its own line in run_all_offline.sh)
    if (arg === "launcher") return launcherPart();
    // part 8 (WP5): thin-plate splines in the page (its own line v50d_tps in run_all_offline.sh)
    if (arg === "tps") return tpsPart();

    // ================= part 1: the columns follow the Files list =================
    const [A, B, C] = await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    expect(A && B && C, `opened rA, rB, rC (files bottom to top: ${order()})`);
    setLeftSection("files", true);
    setLeftSection("xfm", true);
    setLeftSection("lm", true);
    setWorkspaceMode("register");
    await settle();
    await settle();
    lmLoadDoc(await (await fetch("/td/r_landmarks.json")).json(), { rA: A, rB: B, rC: C });
    await settle();

    // ---- at entry
    expect(regActive() && cols().join(",") === "rA,rB,rC,Merged" && targetCols().join(",") === "rA", `Register: one column per visible volume in the order of the files, then Merged (${cols().join(", ")}); the target mark is on ${targetCols().join(", ")}`);
    expect(regMoving() === ruleMoving() && regMoving() === C, `the moving volume of Merged is the selected file, rC (${movingReport()})`);
    {
      const c0 = cols().join(","),
        m0 = moving();
      await roundTrip();
      await roundTrip();
      expect(cols().join(",") === c0 && moving() === m0, `Display → Register → Display → Register: the same columns and moving volume (${cols().join(", ")}; ${moving()})`);
    }

    // ---- the target is not #1: its column stays where its number puts it
    regSetTarget(B);
    await settle();
    expect(regTarget() === B, `rB made the target (${movingReport()})`);
    expectNew(cols().join(",") === "rA,rB,rC,Merged" && targetCols().join(",") === "rB", `target rB (#2): the columns stay in the order of the files, the target mark moves to rB's column (${cols().join(", ")}; target mark on ${targetCols().join(", ") || "none"})`);
    {
      // (5.0c: entering Register again puts the target back on the first file)
      const m0 = moving();
      await roundTrip();
      expectNew(regTarget() === B && targetCols().join(",") === "rB" && moving() === m0, `Display → Register with the target rB: rB is still the target and ${m0} the moving volume (target mark on ${targetCols().join(", ") || "none"}; ${movingReport()})`);
    }
    {
      // The linked zoom copies the target's view (5.0c: the target's column was always the first one, and
      // the code took the first column; after WP1 the target can stand anywhere, so it is found by its
      // volume, 24_register.js regAlignRows). With the target rB (#2): rB's axial view zoomed to 2, then
      // the rows lined up as after a column change: rB keeps its zoom and the other axial views take its
      // scale (screen pixels per mm, computeViewMetrics(v).scale), Merged included. Not marked: 5.0c passes
      // it too (its target column was the first one).
      const vB = regUI.spaces.get(B.id).views.find((x) => x.axis === 2);
      vB.zoom = 2;
      vB.panX = vB.panY = 0;
      regAlignRows(null);
      const sB = computeViewMetrics(vB).scale;
      const others = regViews().filter((v) => v.axis === 2 && v !== vB && v.cssW > 0);
      const bad = others.filter((v) => Math.abs(computeViewMetrics(v).scale - sB) > 1e-6 * sB);
      const badText = bad.map((v) => `${v.space.kind === "merged" ? "Merged" : nm(v.space.layer)} ${computeViewMetrics(v).scale.toFixed(3)}`).join(", ");
      expect(vB.zoom === 2 && others.length === 3 && bad.length === 0, `linked zoom with the target rB (#2): rB's axial view keeps its zoom (${vB.zoom}) and the ${others.length} other axial views take its scale, ${sB.toFixed(3)} px per mm (${bad.length ? `not: ${badText}` : "all do"})`);
      vB.zoom = 1;
      regAlignRows(null);
      await settle();
    }
    regSetTarget(A);
    await settle();
    expect(regTarget() === A && cols().join(",") === "rA,rB,rC,Merged" && targetCols().join(",") === "rA", `target rA again (${cols().join(", ")})`);
    {
      // the "relative to" select of the Transform panel is the same choice as the target of Register
      // (5.0c: the columns keep the old target mark until they are rebuilt for another reason)
      const s = $('#alignPanelBody select[data-a="ref"]');
      if (s) {
        s.value = String(B.id);
        s.dispatchEvent(new Event("change", { bubbles: true }));
      }
      await frame();
      expectNew(s && regTarget() === B && targetCols().join(",") === "rB" && cols().join(",") === "rA,rB,rC,Merged", `rB chosen in "relative to" of the Transform panel: in the next frame the target mark is on rB's column (${cols().join(", ")}; target mark on ${targetCols().join(", ") || "none"})`);
      regSetTarget(A);
      await settle();
      expect(regTarget() === A && targetCols().join(",") === "rA" && regMoving() === C, `target rA again, rC still the moving volume (${movingReport()})`);
    }

    // ---- the grip ⠿ of the column heads
    expectNew($$("#regCols .dp-reg-col:not(.dp-reg-merged) .dp-reg-head [data-reg-grip]").length === 3 && !$("#regCols .dp-reg-merged [data-reg-grip]"), `each volume column head has a grip ⠿, Merged has none (${$$("#regCols [data-reg-grip]").length} grips)`);
    {
      // Esc during a drag leaves everything as it was
      const o0 = order(),
        c0 = cols().join(",");
      const started = colOf(B) && (await dragGrip(A, centreOf(colOf(B))[0] + 10, { drop: false, id: 51 }));
      const line = $("#regDropLine");
      expectNew(started && shown(line), `while a column head is dragged by its grip, a line shows where it will land`);
      if (started) key("Escape"); // (without an open drag, Esc would leave the Move tool instead)
      await settle();
      if (started) ptr(gripOf(A) || document.body, "pointerup", 0, 0, { id: 51 });
      await settle();
      expectNew(started && order() === o0 && cols().join(",") === c0 && !shown($("#regDropLine")), `Esc during the drag: nothing moves (files ${order()}; columns ${cols().join(", ")}), the line is gone`);
      // the drag itself: rA (the target) one place to the right
      const did = colOf(B) && (await dragGrip(A, centreOf(colOf(B))[0] + 10, { id: 52 }));
      await frame();
      expectNew(did && order() === "rB,rA,rC" && cols().join(",") === "rB,rA,rC,Merged", `rA's grip dragged one place to the right: in the next frame the files are ${order()} and the columns ${cols().join(", ")}`);
      expectNew(did && regTarget() === A && targetCols().join(",") === "rA", `rA is still the target after the drag and its column keeps the target mark (target mark on ${targetCols().join(", ") || "none"})`);
      await settle();
      expectNew(did && fileRows().join(",") === "rC,rA,rB", `the Files list shows the new order, top to bottom: ${fileRows().join(", ")}`);
      // (the file numbers follow the order from WP1c on: part 6 of this suite checks them)
      // "Move left" in the column head's menu undoes it
      let items = openHeadMenu(A);
      const left = menuItem(items, "Move left"),
        right = menuItem(items, "Move right");
      expectNew(left && right && !left.disabled && !right.disabled, `a right-click on rA's column head opens a menu with "Move left" and "Move right" (${items.map((b) => b.textContent.trim()).join(" | ") || "no menu"})`);
      if (left) left.click();
      await frame();
      expectNew(left && order() === "rA,rB,rC" && cols().join(",") === "rA,rB,rC,Merged", `"Move left" puts rA back: files ${order()}; columns ${cols().join(", ")}`);
      items = openHeadMenu(A);
      const leftA = menuItem(items, "Move left");
      items = openHeadMenu(C);
      const rightC = menuItem(items, "Move right");
      expectNew(leftA && leftA.disabled && rightC && rightC.disabled, `"Move left" is greyed out for the first column and "Move right" for the last volume column`);
      closeCtxMenu();
      await settle();
    }

    // ---- a new order of the Files list
    setLayerOrder([A, C, B]);
    await frame();
    expectNew(cols().join(",") === "rA,rC,rB,Merged", `the two volumes that are not the target swapped in the Files list (setLayerOrder): in the next frame the columns are ${cols().join(", ")}`);
    setLayerOrder([A, B, C]);
    await frame();
    expect(cols().join(",") === "rA,rB,rC,Merged", `and swapped back: ${cols().join(", ")}`);
    await settle();
    {
      const up = rowOf(B) && rowOf(B).querySelector('[data-act="up"]');
      if (up) up.click();
      await frame();
      expectNew(up && order() === "rA,rC,rB" && cols().join(",") === "rA,rC,rB,Merged", `▲ on rB's row of the Files list: files ${order()}; in the next frame the columns are ${cols().join(", ")}`);
      await settle();
      const down = rowOf(B) && rowOf(B).querySelector('[data-act="down"]');
      if (down) down.click();
      await settle();
      expect(order() === "rA,rB,rC" && cols().join(",") === "rA,rB,rC,Merged", `▼ on rB's row: back to ${cols().join(", ")}`);
    }

    // ---- one moving volume everywhere
    // the target selected: the moving volume is the top-most file that is not the target
    rowOf(A).querySelector('[data-act="select"]').click();
    await settle();
    expect(selectedLayer === A && regMoving() === C, `rA (the target) selected in the Files list: the moving volume is the top-most other volume, rC (${movingReport()})`);
    setLayerOrder([A, C, B]);
    expectNew(regMoving() === B && regMoving() === ruleMoving(), `the order changed to rA, rC, rB with the target selected: the moving volume is the new top-most volume, rB, at once (${movingReport()})`);
    await settle();
    expectNew(allNameMoving(B), `… and the Transform panel, Merged's select and the landmark table name rB (${movingReport()})`);
    {
      const c0 = cols().join(","),
        m0 = moving();
      await roundTrip();
      await roundTrip();
      expectNew(cols().join(",") === c0 && moving() === m0, `Display → Register → Display → Register after the new order: nothing changes (columns ${c0} → ${cols().join(",")}; moving ${m0} → ${moving()})`);
    }
    setLayerOrder([A, B, C]);
    await settle();
    // a click on a row of the Files list chooses the moving volume
    // (first rC is made the moving volume in Merged's select, a path that works in 5.0c too: after its
    // round trips above 5.0c had already switched to rB, and the click would then prove nothing)
    await chooseInMerged(C);
    expect(regMoving() === C && selectedLayer === C, `before the click: rC is the moving volume and the selected file (${movingReport()})`);
    rowOf(B).querySelector('[data-act="select"]').click();
    expectNew(regMoving() === B && alignUI.layer === B, `a click on rB's row of the Files list makes rB the moving volume at once (${movingReport()})`);
    await settle();
    expectNew(allNameMoving(B), `… the Transform panel, Merged's select and the landmark table name rB (${movingReport()})`);
    {
      const f = lmComputeFit();
      // (rB differs from rA by a rigid transform, so the rigid fit of its landmarks is exact)
      expectNew(f.ok && f.m === B && f.t === A && f.rms < 1e-6, `the landmark fit uses rB as the moving volume (fit of ${nm(f.m)} onto ${nm(f.t)}, RMS ${f.ok ? f.rms.toExponential(1) : "no fit"} mm)`);
    }
    // Merged's select chooses it too, and the Files list follows
    {
      const s = await chooseInMerged(C);
      expect(s && regMoving() === C && selectedLayer === C && rowOf(C).classList.contains("dp-active"), `rC chosen in Merged's select: rC is the moving volume and the selected row of the Files list (${movingReport()})`);
      expect(allNameMoving(C), `… the Transform panel, Merged's select and the landmark table name rC (${movingReport()})`);
      const f = lmComputeFit();
      // (no bound on the RMS here: rC was made with a scale, so the rigid fit leaves 0.81 mm)
      expect(f.ok && f.m === C && f.t === A, `the landmark fit uses rC as the moving volume (fit of ${nm(f.m)} onto ${nm(f.t)}, RMS ${f.ok ? f.rms.toFixed(2) : "no fit"} mm)`);
    }
    // the Transform panel's file select chooses it too
    {
      const s = $('#alignPanelBody select[data-a="layer"]');
      if (s) {
        s.value = String(B.id);
        s.dispatchEvent(new Event("change", { bubbles: true }));
      }
      await settle();
      expect(s && regMoving() === B && selectedLayer === B, `rB chosen in the Transform panel's file select: rB is the moving volume and the selected file (${movingReport()})`);
      // (5.0c: Merged's select and the landmark table keep naming the volume chosen before)
      expectNew(allNameMoving(B), `… Merged's select and the landmark table name rB (${movingReport()})`);
    }

    // ---- Undo / Redo act on the right file after the moving volume changed
    {
      const pB = pStr(B),
        pC = pStr(C);
      const m1 = regMoving();
      alignNudge(m1, 2, 1.5, 0);
      await settle();
      await chooseInMerged(C);
      const m2 = regMoving();
      alignNudge(m2, 2, 2.5, 0);
      await settle();
      expect(m1 === B && m2 === C && pStr(B) !== pB && pStr(C) !== pC, `rB nudged as the moving volume, then rC chosen and nudged: both moved`);
      key("z", { ctrlKey: true });
      await settle();
      expect(pStr(C) === pC && pStr(B) !== pB, `Ctrl+Z takes back the nudge of rC only`);
      key("z", { ctrlKey: true });
      await settle();
      expect(pStr(C) === pC && pStr(B) === pB, `Ctrl+Z again takes back the nudge of rB`);
      key("z", { ctrlKey: true, shiftKey: true });
      await settle();
      expect(pStr(C) === pC && pStr(B) !== pB, `Ctrl+Shift+Z moves rB again (rC stays)`);
      key("z", { ctrlKey: true });
      await settle();
      expect(pStr(C) === pC && pStr(B) === pB && regMoving() === C, `and Ctrl+Z puts it back; the moving volume is still rC`);
    }

    // ---- eye, a file added, a file removed
    await chooseInMerged(B);
    expect(regMoving() === B && selectedLayer === B, `rB is the moving volume and the selected file (${movingReport()})`);
    rowOf(B).querySelector('[data-act="vis"]').click();
    await frame();
    expect(cols().join(",") === "rA,rC,Merged" && regMoving() === C, `rB hidden with its eye: its column goes in the next frame (${cols().join(", ")}), Merged shows rC`);
    await settle();
    expectNew(alignUI.layer === C && panelLayerId() === String(C.id), `… and the Transform panel moves rC, the volume Merged shows (${movingReport()})`);
    rowOf(B).querySelector('[data-act="vis"]').click();
    await settle();
    expect(cols().join(",") === "rA,rB,rC,Merged" && regMoving() === B, `rB shown again: its column is back at its place and it is the moving volume again, as the selected file (${cols().join(", ")}; ${movingReport()})`);
    expect(allNameMoving(B), `… and every part names rB (${movingReport()})`);
    {
      const [G] = await openVols(["g1mm.nii.gz"], false);
      await settle();
      expect(G && cols().join(",") === "rA,rB,rC,g1mm,Merged", `a fourth volume opened: it gets the last volume column (${cols().join(", ")})`);
      expectNew(regMoving() === ruleMoving() && allNameMoving(ruleMoving()), `after opening it the moving volume follows the rule (the selected file, ${nm(selectedLayer)}) in every part (${movingReport()})`);
      removeLayer(G);
      await settle();
      expect(cols().join(",") === "rA,rB,rC,Merged", `the fourth volume removed: its column is gone (${cols().join(", ")})`);
      expectNew(regMoving() === ruleMoving() && allNameMoving(ruleMoving()), `after removing it the moving volume follows the rule in every part (${movingReport()})`);
    }

    // ================= part 2: the connection matrix =================
    // The Colour panel edits the selected volume. rC is selected, so it is the moving volume of Merged:
    // a change must show in rC's column, in rC's colour bar and in Merged, and never in rA's column.
    await chooseInMerged(C);
    await settle();
    expect(dispLayer === C && regMoving() === C && regTarget() === A, `the matrix runs with rC selected: the Colour panel edits rC, Merged shows rC on rA (${movingReport()})`);
    const first = snap(C, A);
    const M = { otherLayer: A };
    // What 5.0c gets wrong in this matrix is one thing: the colour bar of a column head (its colours and
    // its two numbers) is drawn only when the columns are rebuilt, so it is stale after every control of
    // the Colour panel until the next round trip. Those bar checks carry the mark (BAR), and so do the
    // round-trip checks of the same lines (in 5.0c the round trip is what brings the bar up to date, so
    // "going to Display and back changes nothing" fails there for the bar alone). Every picture (column,
    // Merged) already follows in the next frame in 5.0c.
    const BAR = { newIn: ["bar", "trip"] };
    await matrixLine("no control changed", C, async () => {}, { ...M, col: false, merged: false });
    // ---- colour map: the function, the select of the Colour panel, the radial menu's Colour page
    await matrixLine("colour map Hot metal (changeLUT)", C, async () => changeLUT("hot"), { ...M, ...BAR, col: true, merged: true });
    // (Viridis: a colour map that the radial menu does not offer, so that the bar left by this line's
    // round trip differs from every colour map chosen in the series below)
    await matrixLine("colour map Viridis (the select of the Colour panel)", C, async () => {
      const s = $("#selectLUT");
      s.value = "viridis";
      s.dispatchEvent(new Event("change", { bubbles: true }));
    }, { ...M, ...BAR, col: true, merged: true });
    expect(state.lutName === "viridis", `the select of the Colour panel set the colour map of rC to Viridis (${state.lutName})`);
    for (const [k, name] of [["f", "hot"], ["s", "spectral"], ["e", "red"], ["r", "green"], ["t", "blue"], ["d", "gray"]]) {
      await matrixLine(`radial menu, Colour page, key ${k.toUpperCase()} (${LUT_NAMES[name]})`, C, async () => {
        toggleRadialMenu();
        key("d"); // root page: D opens the Colour page
        key(k);
      }, { ...M, ...BAR, col: true, merged: true, trip: k === "d" ? undefined : false });
      expect(state.lutName === name, `radial menu, Colour page, key ${k.toUpperCase()}: the colour map of rC is ${LUT_NAMES[name]} (${state.lutName})`);
    }
    // ---- invert
    await matrixLine("Invert on (toggleLUTInvert)", C, async () => toggleLUTInvert(), { ...M, ...BAR, col: true, merged: true });
    await matrixLine("Invert off (its button)", C, async () => $("#btnLutInvert").click(), { ...M, ...BAR, col: true, merged: true, trip: false });
    // ---- window: minimum and maximum (in the file's units, as typed into Mmin / Mmax), then Auto 2–98 %
    await matrixLine("window minimum raised (Mmin)", C, async () => setLutBound("min", displayToReal(windowSlot(), 300)), { ...M, ...BAR, col: true, merged: true });
    await matrixLine("window maximum lowered (Mmax)", C, async () => setLutBound("max", displayToReal(windowSlot(), 600)), { ...M, ...BAR, col: true, merged: true });
    // ---- under / over transparent (with the narrow window, so that voxels lie under and over it)
    await matrixLine("Over: transparent", C, async () => toggleOverTransparent(), { ...M, col: true, merged: true });
    await matrixLine("Over: solid again", C, async () => toggleOverTransparent(), { ...M, col: true, merged: true, trip: false });
    // inverted grey: the voxels under the window are white, so "transparent" shows. The invert is one
    // line of its own, so that the two "Under" lines start from a colour bar that is up to date.
    await matrixLine("Invert on again (for the Under lines)", C, async () => toggleLUTInvert(true), { ...M, ...BAR, col: true, merged: true });
    await matrixLine("Under: transparent", C, async () => toggleUnderTransparent(), { ...M, col: true, merged: true });
    await matrixLine("Under: solid again", C, async () => toggleUnderTransparent(), { ...M, col: true, merged: true, trip: false });
    await matrixLine("Invert off again", C, async () => toggleLUTInvert(false), { ...M, ...BAR, col: true, merged: true });
    await matrixLine("Auto 2–98 %", C, async () => autoRangeLUT(), { ...M, ...BAR, col: true, merged: true });
    // ---- the colour bar pop-over of another column (rB is not the volume the Colour panel edits)
    await matrixLine("colour map of rB from its own colour bar (regSetDisp)", B, async () => regSetDisp(B, { lutName: "hot" }), { otherLayer: A, col: true, merged: false });
    await matrixLine("… and back to grey", B, async () => regSetDisp(B, { lutName: "gray" }), { otherLayer: A, col: true, merged: false, trip: false });
    // ---- sampling: a column shows its volume on its own voxels (nothing is resampled), Merged resamples rC
    await matrixLine("sampling of rC: nearest (the Files list)", C, async () => {
      const s = $('#layersPanelBody select[data-act="interp"]');
      s.value = "nearest";
      s.dispatchEvent(new Event("change", { bubbles: true }));
    }, { ...M, col: false, merged: true });
    await matrixLine("sampling of rC: trilinear again", C, async () => {
      const s = $('#layersPanelBody select[data-act="interp"]');
      s.value = "linear";
      s.dispatchEvent(new Event("change", { bubbles: true }));
    }, { ...M, col: false, merged: true, trip: false });
    // ---- opacity and checkerboard of the file: Display settings; a Register column always shows its volume
    //      in full (the code says so: ignoreOpacity, checker off), Merged has its own Blend and Checkerboard
    await matrixLine("opacity of rC 40 % (the Files list)", C, async () => {
      const s = rowOf(C).querySelector('[data-act="opacity"]');
      s.value = "40";
      s.dispatchEvent(new Event("input", { bubbles: true }));
    }, { ...M, col: false });
    await matrixLine("opacity of rC 100 % again", C, async () => {
      const s = rowOf(C).querySelector('[data-act="opacity"]');
      s.value = "100";
      s.dispatchEvent(new Event("input", { bubbles: true }));
    }, { ...M, col: false, trip: false });
    await matrixLine("checkerboard of rC on (the Files list)", C, async () => toggleChecker(C), { ...M, col: false });
    await matrixLine("checkerboard of rC off", C, async () => toggleChecker(C), { ...M, col: false, trip: false });
    // ---- crop box: hides the outside in every column and in Merged
    const beforeCrop = snap(C, A);
    await matrixLine("Crop on", C, async () => cropToggle(true), { col: true, merged: true });
    await matrixLine("Crop off", C, async () => cropToggle(false), { col: true, merged: true, trip: false });
    {
      const s = snap(C, A);
      expect(picSame(s.col, beforeCrop.col) && picSame(s.merged, beforeCrop.merged) && picSame(s.other, beforeCrop.other), `Crop off: the pictures are as before the crop (pixels that differ: rC's column ${picDiff(s.col, beforeCrop.col)}, Merged ${picDiff(s.merged, beforeCrop.merged)}, rA's column ${picDiff(s.other, beforeCrop.other)})`);
    }
    // ---- at the end everything is as at the start of the matrix
    {
      const last = snap(C, A);
      expect(last.cols === first.cols && last.moving === first.moving && picSame(last.other, first.other), `after the matrix: the same columns, the same moving volume, rA's column untouched (${picDiff(last.other, first.other)} pixels differ)`);
      expect(picSame(last.col, first.col) && picSame(last.merged, first.merged) && barSame(last.bar, first.bar), `after the matrix every setting of rC is back: its column, its colour bar and Merged look as at the start (pixels that differ: column ${picDiff(last.col, first.col)}, Merged ${picDiff(last.merged, first.merged)}; window ${state.lutMin} … ${state.lutMax})`);
    }
    setWorkspaceMode("display");
    await settle();

    // ================= part 5 (WP1b): label files in Register =================
    await labelsPart();

    // ================= part 6 (WP1c): file numbers by place, live values in Register =================
    await numbersPart();

    // ================= part 3 (WP2): opening files from pasted paths =================
    await pathsPart();

    // ================= part 7 (WP4): the transform types of MNI register =================
    await kindsPart();
  };
})();
