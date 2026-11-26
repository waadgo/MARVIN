// v5.0d tests, WP6 (stage D: the interface makeover in style D "Canvas+").
//   #v50dui         every part below, in this order (steps 1 to 7 of plan 5.6.9; steps 8 to 11 add theirs)
//   #v50dui=inv     part 1 (step 1): every id of the 5.0c control inventory
//                   (INVENTORY_IDS) and every id the test files reach with
//                   getElementById is still in the page; the words and controls on screen (textLoad of
//                   tests_v50d.js) are printed in lines TEXTLOAD (no limit yet: step 11 makes them limits)
//   #v50dui=theme   part 2 (step 2): the colours and sizes of style D are CSS variables of all four themes
//   #v50dui=canvas  part 3 (step 3): the canvas (the views under the floating top bar), the file chips in number
//                   order, the corner texts of the views never under the top bar (5.6.2)
//   #v50dui=rail    part 4 (step 4): the tool rail, the key badges read from the keymap of WP1d (35_keys.js),
//                   a key changed in Settings ▸ Keys shows on its badge in the next frame (5.6.3)
//   #v50dui=dock    part 5 (step 5): pins, the dock, the Show menu, presets, the storage key
//                   marvin-layout, the key "\", "the pictures move aside" (5.6.2, rule 11)
//   #v50dui=cards   part 6 (step 6): the Display cards (Files, Colour with "Use these colours for all volumes",
//                   Labels, At the crosshair) and the palette with the tool options and the label chips
//   #v50dui=reg     part 7 (step 7): Register: T / M on the column heads (5.6.4), the colour line and the column
//                   colour cards with their own histograms and the label lines (5.6.5), the Landmarks and
//                   Numbers cards, "Save ▾", the Merged head, the rail's Register group
//   (v5.0d, WP7: the parts that steps 8 to 11 and builder E added, as T.v50dui at the end of this file runs them)
//   #v50dui=heads   part 8 (step 8): the view heads: name and slice always, the rest of the head on hover or
//                   after a tap on the name (in the whole suite)
//   #v50dui=foot    part 9 (step 9): the bottom band (hint pill, palette, readout with #memUse), Help ▸ What
//                   is what, the empty states of the cards (in the whole suite)
//   #v50dui=regfoot the plane names and orientation letters of the Register columns never under the readout,
//                   also when the readout changes its width (in the whole suite and in rule11)
//   #v50dui=drawer  part 10 (step 10; run line v50dui_drawer, a 990 px page): the dock as a drawer
//   #v50dui=ipad    part 10 (run line v50dui_ipad, the iPad page at 1180 × 820): Touch layout first; the Mouse
//                   layout with 40 px targets and key badges hidden until a key is pressed
//   #v50dui=limits  part 11 (step 11; run line v50dui_limits): words and controls on screen below the limits
//                   (start 120 words; Display 130 words / 50 controls; Register 160 / 65), per region
//   #v50dui=extras  the Numbers card in style D, Settings ▸ Layout ▸ Pinned cards, the pins of the column
//                   colour cards kept by slot (run line v50dui_extras)
//   The whole suite (#v50dui) runs inv, theme, canvas, rail, dock, cards, reg, heads, foot and regfoot.
//   #v50dui=rule11  rule 11 alone in both workspaces with the preset Everything, at the window size of the run
//                   (run_all_offline.sh: 1180 × 820 and 1024 × 768 at XL text); in Register also: every column's
//                   colour card pinned and none wider than its column
//   #v50dui=histtime  the time of the per-volume histogram for big500.nii.gz and a 256³ float volume (TIME line;
//                   not in the default list: opening big500 takes long)
//   #v50dui=shot    a state for a screenshot (no checks): see shotState below for its arguments
//
// How to read the result lines: as in tests_v50d.js, a check whose text starts with "[new in 5.0d]" describes
// behaviour that 5.0c does not have and must FAIL on the unchanged 5.0c page; every other check passes on both
// pages.
//
// The test runner (tests.js) gives every suite except this one the layout "all cards pinned" of 5.0c's left bar
// (dpLayoutForOlderTests); this suite starts from the layout of a new browser (no stored layout: the preset
// Minimal) and sets the presets itself.
//
// Synthetic data only (testdata/ from mkdata50.py and mkdata.py: rA, rB, rC, ref, mov, mov_labels).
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
  // opens volumes (role "volume") and returns their layers in the order of `names`
  async function openVols(names, replace = true) {
    const items = [];
    for (const n of names) items.push({ file: await td(n), role: "volume", mode: "full" });
    await openFiles(items, { replace });
    await settle();
    return names.map((n) => layers.find((L) => L.fileName === n || L.name === n));
  }
  // a new, empty segmentation kept in browser storage (as tests_v50ui.js newSeg): the labels bar, the label file
  // chip and the Labels card appear
  async function newSeg(name) {
    openNewSegmentationDialog({});
    Object.assign(newSegUI, { name, nameTouched: true, format: "nii.gz", autosave: 10, where: "browser" });
    await createSegmentationFromDialog();
    await sleep(300);
  }
  function stubDialogs() {
    window.downloadBlob = (blob, name) => (T.lastDownload = { blob, name });
    window.confirm = () => true;
    window.prompt = () => "";
  }
  // shown = no ancestor hides it (display none or visibility hidden) and it is in the page
  function shown(el) {
    if (!el || !el.isConnected) return false;
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.visibility === "hidden" || cs.display === "none") return false;
    }
    return el.getClientRects().length > 0;
  }
  // the words and controls on screen, as counted by tests_v50d.js (plan section 4, WP0 step 4)
  const textLoad = () => T.textLoad();
  const loadLine = (state, t) => out(`TEXTLOAD state="${state}" words=${t.words} controls=${t.controls} page=${innerWidth}x${innerHeight}`);

  // ======================================================================================
  // Part 1 (step 1 of plan 5.6.9): the inventory. Rule 1 of 5.6.0 ("functions stay") and rule 2 ("ids and
  // handlers stay"): a control may move, it is never deleted.
  //   INVENTORY_IDS: every id of the inventory of the 5.0c controls (59 ids; the other 342 rows of
  //     the table have no id and are reached through their section, which keeps its id). The table with the new
  //     place of every row is in the same inventory (columns new_home and
  //     how_reached).
  //   TEST_IDS: every id the test files reach with getElementById, listed with
  //     cat src/tests*.js | grep -oE "getElementById\([\"'][A-Za-z0-9_-]+" | sort -u   (Nov 14 2026)
  const INVENTORY_IDS = (
    "btnAutoRotate3D btnConnMode btnCropReset btnCropToggle btnCropUndo btnDualBrush btnFilterLinear btnFilterNearest btnFit3D " +
    "btnHelp btnHistory btnHoldErase btnLutInvert btnMenu btnObjectsDrawer btnOpenFiles btnOverTrans btnPressure btnRedo " +
    "btnSettings btnThresholdLock btnToggleLabels btnToggleRulers btnUnderTrans btnUndo inputLabelColor inputPaintID lblLutMax " +
    "lblLutMin quickBarNext quickBarPrev scrubAxial scrubCoronal scrubSagittal selectEraseLabel selectLUT sliderBarrelRoll " +
    "sliderLabelAlpha sliderRx sliderRy sliderRz sliderThrMax sliderThrMin tab4th3D tab4thProfile tool_brush tool_cross tool_erase " +
    "tool_fill2d tool_fill3d tool_landmark tool_move tool_pan tool_poly tool_rotate tool_ruler tool_tag wsDisplay wsRegister"
  ).split(" ");
  const TEST_IDS = (
    "aboutPanel aboutTab alignPanelBody btnFit3D btnHelp btnHistory btnHoldErase btnProfShadow canvasAxial canvasProfilePlot " +
    "ctxMenu examplesPanel examplesTab historyModalBody historyText hudIntensityT1 hudLabelVal instructionsPanel instructionsTab " +
    "lblLutMax lblLutMin lblSelfTestStatus leftBar leftBarResizer lutHistogramCanvas memUse newSegModalBody quickBarStrip " +
    "secBody_files sec_lm sec_rec segSectionStatus selectLUT toastBanner tool_brush tool_erase workspacePanel workspaceTab"
  ).split(" ");
  // the sections of 5.0c's left bar keep their ids (they are the cards of style D)
  const SECTION_IDS = ["sec_files", "sec_vis", "sec_xfm", "sec_lm", "sec_rec", "sec_seg"];

  async function inventoryPart() {
    // ---- every id is there (the start screen, no file open)
    const missing = (ids) => ids.filter((id) => !document.getElementById(id));
    const m1 = missing(INVENTORY_IDS);
    expect(m1.length === 0, `every id of the 5.0c control inventory is in the page (${INVENTORY_IDS.length - m1.length} of ${INVENTORY_IDS.length}${m1.length ? "; missing: " + m1.join(", ") : ""})`);
    const m2 = missing(TEST_IDS);
    expect(m2.length === 0, `every id the tests reach with getElementById is in the page (${TEST_IDS.length - m2.length} of ${TEST_IDS.length}${m2.length ? "; missing: " + m2.join(", ") : ""})`);
    const m3 = missing(SECTION_IDS);
    expect(m3.length === 0, `the six sections of 5.0c keep their ids (${m3.length ? "missing: " + m3.join(", ") : "all there"})`);
    // ---- an id is never given twice (a moved node is moved, not copied)
    const seen = new Map();
    for (const el of $$("[id]")) seen.set(el.id, (seen.get(el.id) || 0) + 1);
    const twice = [...seen].filter(([, n]) => n > 1).map(([id]) => id);
    expect(twice.length === 0, `no id is in the page twice (${twice.length ? twice.slice(0, 8).join(", ") : "none"})`);
    // ---- the words and controls on screen in three states (printed only; step 11 makes them limits)
    await settle();
    loadLine("start screen", textLoad());
    await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    setWorkspaceMode("display");
    await settle();
    await settle();
    loadLine("Display, 3 volumes", textLoad());
    setWorkspaceMode("register");
    await settle();
    await settle();
    loadLine("Register, 3 volumes", textLoad());
    // the same ids with three volumes open in Register (no id is lost by a redraw)
    const m4 = missing(INVENTORY_IDS.concat(TEST_IDS));
    expect(m4.length === 0, `Register with three volumes: every inventory and test id is still in the page (${m4.length ? "missing: " + m4.join(", ") : "all there"})`);
    out(`TEXTLOAD plan section 4 (5.0c, 1600x1056): start screen 416 words / 99 controls; Display, 3 volumes 301 / 78; Register, 3 volumes 327 / 105; targets in the preset Minimal (plan 5.6.0): Display <= 130 / 50, Register <= 160 / 65, start screen <= 120 words`);
    setWorkspaceMode("display");
    await settle();
  }

  // ======================================================================================
  // Part 2 (step 2 of plan 5.6.9): the colours and sizes of style D. Every colour of the new parts is a CSS
  // variable --dpc-* that themes.py writes for all four themes as an "R G B" triple (rule: "every new colour is
  // a theme variable in all four themes"); the text colours reach 4.5:1 on both card backgrounds.
  const DPC_COLOURS = ["bg", "panel", "panel2", "line", "text", "muted", "faint", "accent", "accent-text", "on-accent", "target", "target-fill", "ok", "badge", "badge-text", "shadow"];
  const DPC_SIZES = ["gap", "top-h", "rail-w", "dock-w", "radius", "fs", "fs2"];
  // relative luminance and contrast ratio of WCAG 2 (the same formula as the contrast check of v50settings)
  function luminance([r, g, b]) {
    const lin = (c) => {
      const x = c / 255;
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  }
  function contrast(a, b) {
    const la = luminance(a);
    const lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }
  // the value of --dpc-<name> as three numbers, or null when it is not a triple
  function dpcTriple(name) {
    const raw = getComputedStyle(document.documentElement).getPropertyValue(`--dpc-${name}`).trim();
    const v = raw.split(/\s+/).map(Number);
    return v.length === 3 && v.every((x) => Number.isFinite(x) && x >= 0 && x <= 255) ? v : null;
  }
  // blends a tint (colour with alpha) over a background, as the browser draws it
  const over = (fg, a, bg) => fg.map((c, i) => Math.round(a * c + (1 - a) * bg[i]));

  async function themePart() {
    const before = dpSettings.theme;
    for (const th of ["dark", "light", "dim", "contrast"]) {
      setSetting("theme", th);
      await frame();
      const bad = DPC_COLOURS.filter((n) => !dpcTriple(n));
      expectNew(bad.length === 0, `theme ${th}: the ${DPC_COLOURS.length} colours of style D are "R G B" theme variables (${bad.length ? "not: " + bad.join(", ") : "all"})`);
      if (bad.length) continue;
      const c = Object.fromEntries(DPC_COLOURS.map((n) => [n, dpcTriple(n)]));
      // every text colour on both card backgrounds, the tool in use on its tint, T on its tint, the badge
      const pairs = [];
      for (const fg of ["text", "muted", "faint", "accent-text", "target"]) {
        pairs.push([fg, "panel", contrast(c[fg], c.panel)]);
        pairs.push([fg, "panel2", contrast(c[fg], c.panel2)]);
      }
      pairs.push(["accent-text", "accent tint 0.14", contrast(c["accent-text"], over(c.accent, 0.14, c.panel))]);
      pairs.push(["target", "target tint 0.10", contrast(c.target, over(c["target-fill"], 0.1, c.panel))]);
      pairs.push(["on-accent", "accent", contrast(c["on-accent"], c.accent)]);
      pairs.push(["badge-text", "badge", contrast(c["badge-text"], c.badge)]);
      const low = pairs.filter((p) => p[2] < 4.5);
      const worst = pairs.reduce((m, p) => (p[2] < m[2] ? p : m));
      expectNew(low.length === 0, `theme ${th}: the text colours of style D reach 4.5:1 on their backgrounds (${pairs.length} pairs; lowest ${worst[0]} on ${worst[1]} ${worst[2].toFixed(2)}${low.length ? "; below: " + low.map((p) => `${p[0]} on ${p[1]} ${p[2].toFixed(2)}`).join(", ") : ""})`);
    }
    setSetting("theme", before);
    await frame();
    // the sizes (the same in every theme; the dock is narrower in small windows, step 5)
    const cs = getComputedStyle(document.documentElement);
    const noSize = DPC_SIZES.filter((n) => !cs.getPropertyValue(`--dpc-${n}`).trim());
    expectNew(noSize.length === 0, `the sizes of style D are CSS variables (${DPC_SIZES.map((n) => `--dpc-${n}`).join(", ")}${noSize.length ? "; missing: " + noSize.join(", ") : ""})`);
    // the text sizes follow Settings ▸ Text size (--ts): XL makes the names 1.3 times larger
    const probe = document.createElement("span");
    probe.className = "dpc-chip";
    probe.textContent = "probe";
    document.body.appendChild(probe);
    const fsNormal = parseFloat(getComputedStyle(probe).fontSize);
    const tsBefore = dpSettings.textSize;
    setSetting("textSize", "XL");
    await frame();
    const fsXL = parseFloat(getComputedStyle(probe).fontSize);
    setSetting("textSize", tsBefore);
    await frame();
    probe.remove();
    expectNew(Math.abs(fsNormal - 13) < 0.01 && Math.abs(fsXL - 16.9) < 0.05, `the names in style D parts are 13 px and follow the text size (XL: ${fsXL.toFixed(1)} px, normal ${fsNormal.toFixed(1)} px)`);
  }

  // ======================================================================================
  // Parts 3 to 5 (steps 3 to 5 of plan 5.6.9): the canvas, the top bar with the file chips, the rail with
  // its key badges, the pins, the dock, the Show menu and "the pictures move aside" (rule 11).
  const rect = (el) => el.getBoundingClientRect();
  const meets = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  const near = (a, b, tol = 1.5) => Math.abs(a - b) <= tol;
  const fmtR = (r) => `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)}`;
  const keyDown = (key, opts = {}) => document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...opts }));
  // the corner texts of every view on screen: the name and the slice number of a 2 × 2 view, the head of a
  // Register column
  function cornerTexts() {
    const out = [];
    for (const p of $$("#viewGrid > .viewport-panel")) {
      if (!shown(p)) continue;
      const name = p.querySelector(".dp-view-head > div:first-child");
      const idx = p.querySelector(".dp-view-head b[id^='idx']");
      if (name && shown(name)) out.push([`${p.id} name`, name]);
      if (idx && shown(idx)) out.push([`${p.id} slice`, idx]);
    }
    for (const h of $$("#regCols .dp-reg-head, #regCols [data-reg-head]")) if (shown(h)) out.push(["column head", h]);
    // v5.0d (stage D, builder E, part C): the plane name in the bottom right corner of every Register view
    // (span .dp-reg-plane, "Sagittal" / "Coronal" / "Axial", made by 24_register.js) is a corner text too. In
    // shots50d/d_register_minimal_dark_1600x1000.png the readout pill covered the Merged column's "Coronal".
    // Only the part that can be seen counts (seenRect: Register's columns scroll sideways when they do not
    // fit, and a name scrolled out of sight lies under nothing); a name with no visible part is left out.
    // Each entry is [name, element, box]; the box is the visible part (window px).
    for (const s of $$("#regCols .dp-reg-plane")) {
      if (!shown(s)) continue;
      const box = seenRect(s);
      if (box.width < 1 || box.height < 1) continue;
      const cell = s.closest("[data-reg-cell]");
      const cellName = cell ? `cell ${cell.dataset.regCell}` : "cell";
      out.push([`${cellName} "${s.textContent}" plane name`, s, box]);
    }
    return out;
  }
  // The part of an element that can be seen, in window px: its box cut by every ancestor that clips or scrolls
  // (overflow other than visible). Returns {left, top, right, bottom, width, height}; width or height 0 when
  // nothing of it can be seen. (Moved here from rule11 in part C so cornerTexts can use it as well.)
  function seenRect(el) {
    const r = rect(el);
    let L = r.left, R = r.right, T = r.top, B = r.bottom;
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const ac = getComputedStyle(a);
      if (ac.overflowX === "visible" && ac.overflowY === "visible") continue;
      const ar = rect(a);
      L = Math.max(L, ar.left);
      R = Math.min(R, ar.right);
      T = Math.max(T, ar.top);
      B = Math.min(B, ar.bottom);
    }
    return { left: L, right: R, top: T, bottom: B, width: Math.max(0, R - L), height: Math.max(0, B - T) };
  }
  // the floating parts that must never lie on a corner text (rule 11)
  function floatingParts() {
    const out = [];
    for (const id of ["topBar", "toolStrip", "dpPalette", "dpHint", "dpReadout"]) {
      const el = document.getElementById(id);
      if (el && shown(el) && getComputedStyle(el).position === "fixed") out.push([id, el]);
    }
    return out;
  }
  // the picture rectangles: the canvases of the 2 × 2 views or of the Register columns
  function pictures() {
    const out = [];
    for (const c of $$("#viewGrid canvas, #regCols canvas")) if (shown(c) && rect(c).width > 4 && !c.hasAttribute("data-pop-hist") && !c.closest(".dpc-cpop")) out.push(c);
    return out;
  }
  // Rule 11 in the state on screen: no pinned card (the dock) on a picture, no corner text under a floating part
  function rule11(where) {
    const dock = $("#leftBar");
    const pics = pictures();
    const dockOn = shown(dock);
    // the part of a picture that can be seen: its box cut by every ancestor that clips or scrolls (Register's
    // columns scroll sideways when they do not fit: a column scrolled out of view lies under nothing)
    const seen = seenRect;
    const hit = dockOn ? pics.filter((c) => seen(c).width > 1 && seen(c).height > 1 && meets(seen(c), rect(dock))) : [];
    // (step 10) below 1,000 px the dock is a drawer: closed, it lies on nothing (it is not drawn)
    const drawerClosed = document.body.classList.contains("dpc-drawer") && !dpc.drawerOpen && !dockOn;
    expectNew((dockOn || drawerClosed) && hit.length === 0, `${where}: the dock of pinned cards (${dockOn ? fmtR(rect(dock)) : drawerClosed ? "a closed drawer" : "not shown"}) lies on none of the ${pics.length} pictures${hit.length ? "; on: " + hit.map((c) => c.id || c.className).join(", ") : ""}`);
    const texts = cornerTexts();
    const parts = floatingParts();
    const under = [];
    // (part C) the box of a corner text: its visible part when cornerTexts gave one (a Register plane name)
    for (const [tn, t, box] of texts) for (const [pn, p] of parts) if (meets(box || rect(t), rect(p))) under.push(`${tn} under ${pn}`);
    expectNew(texts.length > 0 && parts.length >= 2 && under.length === 0, `${where}: no view name, slice number or plane name is under the top bar, the rail, the palette, the hint pill or the readout (${texts.length} texts, ${parts.length} floating parts${under.length ? "; " + under.join(", ") : ""})`);

    letterCheck(where);
    bandCheck(where);
  }
  // (step 10) the bottom band at every size rule11 runs at: the hint pill, the palette and the readout meet neither
  // each other nor the rail (at 1024 x 768 with XL text the readout reached over the hint before the fix)
  function bandCheck(where) {
    const band = [];
    const railEls = [["toolStrip", $("#toolStrip")], ["dpcRegRail", $("#dpcRegRail")]].filter(([, el]) => el && shown(el));
    const foot = [["dpHint", $("#dpHint")], ["dpReadout", $("#dpReadout")], ["dpPalette", $("#dpPalette")]].filter(([, el]) => el && shown(el));
    for (let i = 0; i < foot.length; i++) {
      for (const [rn, rel] of railEls) if (meets(rect(foot[i][1]), rect(rel))) band.push(`${foot[i][0]} on ${rn}`);
      for (let j = i + 1; j < foot.length; j++) if (meets(rect(foot[i][1]), rect(foot[j][1]))) band.push(`${foot[i][0]} on ${foot[j][0]}`);
    }
    expectNew(shown($("#dpReadout")) && !band.length, `${where}: the hint pill, the palette and the readout meet neither each other nor the rail (${band.join(", ") || "none"}; ${foot.map(([n, el]) => `${n} ${fmtR(rect(el))}`).join("; ")})`);
    // v5.0d (step 10): the readout's value list (#dpReadoutVals) either fits its pill or fades out at its right
    // edge (class dpc-ro-cut, set by dpcPlaceFoot of 34_canvasplus.js), so no value ends in the middle of a letter
    const vals = $("#dpReadoutVals");
    const cut = !!vals && vals.scrollWidth > vals.clientWidth + 1;
    const faded = !!vals && vals.classList.contains("dpc-ro-cut");
    expectNew(!!vals && cut === faded, `${where}: the readout's values fit their pill or fade at its edge (needs ${vals ? vals.scrollWidth : "?"} px, has ${vals ? vals.clientWidth : "?"} px, fade ${faded})`);
  }

  // v5.0d (step 8): the orientation letters of every view on screen (Display's three 2D views or Register's
  // views) as drawn last (v.letterBoxes, window px, kept by drawOrientationLetters of 03_render.js): none lies
  // under the top bar, the rail, the palette, the hint pill, the readout or its view's own head, and each lies
  // inside its picture
  // isNew (part C): false for a call whose letter line already passed before the change it belongs to; that
  // line then has no "[new in 5.0d] " mark (plain expect). Every older call keeps the default true.
  function letterCheck(where, isNew = true) {
    const check = isNew ? expectNew : expect;
    const vs = (dpcWs() === "register" ? regViewsNow() : views).filter((v) => v.canvas && shown(v.canvas) && rect(v.canvas).width > 90);
    const parts = floatingParts();
    const bad = [];
    let n = 0;
    for (const v of vs) {
      const c = rect(v.canvas);
      const panel = v.canvas.closest(".viewport-panel");
      const head = panel && panel.querySelector(":scope > .dp-view-head");
      const own = head && shown(head) ? [["its head", head]] : [];
      for (const b of v.letterBoxes || []) {
        n++;
        const name = `${v.name || (panel && panel.id) || "view"} ${b.side} "${b.letter}"`;
        for (const [pn, el] of parts.concat(own)) if (meets(b, rect(el))) bad.push(`${name} under ${pn}`);
        if (b.left < c.left - 0.5 || b.right > c.right + 0.5 || b.top < c.top - 0.5 || b.bottom > c.bottom + 0.5) bad.push(`${name} outside its picture`);
      }
    }
    // when the count is wrong, the size of each view (CSS px) says why: the page draws no letters in a view
    // smaller than 90 × 70 (03_render.js drawOrientationLetters, as in 5.0c)
    const sizes = n === 4 * vs.length ? "" : "; views " + vs.map((v) => `${Math.round(v.cssW || 0)}×${Math.round(v.cssH || 0)}`).join(" ");
    check(vs.length > 0 && n === 4 * vs.length && !bad.length, `${where}: the orientation letters of the ${vs.length} views (${n} letters) lie inside their pictures and under no floating part and no view head${bad.length ? "; " + bad.slice(0, 6).join(", ") : ""}${sizes}`);
  }

  async function canvasPart() {
    await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    setWorkspaceMode("display");
    dpcApplyPreset("minimal", "both");
    await settle();
    const W = innerWidth;
    const top = rect($("#topBar"));
    expectNew(near(top.left, 12) && near(top.top, 12) && near(top.height, 44, 1) && near(top.right, W - 12), `the top bar floats 12 px from the window's edges, 44 px high (${fmtR(top)})`);
    const grid = rect($("#viewGrid"));
    expectNew(near(grid.left, 0) && near(grid.top, 0) && near(grid.right, W), `Display, preset Minimal: the views fill the window under the top bar and the rail (view grid ${fmtR(grid)})`);
    // the chips: one per file, in number order (#1 first), never reaching the Display / Register switch
    const chips = $$("#dpChips [data-dpc-chip]");
    const nums = chips.map((c) => (c.querySelector(".dpc-fn") || {}).textContent);
    expectNew(chips.length === 3 && nums.join(",") === "#1,#2,#3" && chips.every((c, i) => c.dataset.dpcChip === String(layers[i].id)), `the top bar has one chip per open file in number order (${nums.join(", ")})`);
    const sw = rect($("#wsSwitch"));
    const chipBox = rect($("#dpTopbar"));
    expectNew(chipBox.right <= sw.left, `the chips end before the Display / Register switch (chips end at ${Math.round(chipBox.right)} px, switch starts at ${Math.round(sw.left)} px)`);
    // a click on a chip selects the file (the same selectLayer as the Files list); its eye hides it
    chips[1].querySelector(".dpc-chip-name").click();
    await settle();
    const sel2 = selectedLayer === layers[1];
    const chev = !!$(`#dpChips [data-dpc-chip="${layers[1].id}"] .dpc-chip-chev`);
    $(`#dpChips [data-dpc-chip="${layers[1].id}"] .dpc-chip-eye`).click();
    await settle();
    const hid = layers[1].visible === false && $(`#dpChips [data-dpc-chip="${layers[1].id}"]`).classList.contains("dpc-hidden-file");
    $(`#dpChips [data-dpc-chip="${layers[1].id}"] .dpc-chip-eye`).click();
    await settle();
    expectNew(sel2 && chev && hid && layers[1].visible === true, `a chip selects its file (${sel2}) and gets the arrow of its card (${chev}); its eye hides and shows the file (${hid}, then ${layers[1].visible})`);
    // the corner texts of the top row lie under the top bar, the left column's right of the rail
    rule11Texts("Display, preset Minimal");
    // Register: the views start right of the rail and under the top bar
    setWorkspaceMode("register");
    await settle();
    await settle();
    const rg = rect($("#regGrid"));
    const rail = rect($("#toolStrip"));
    expectNew(rg.left >= rail.right + 8 && rg.top >= top.bottom + 8, `Register: the columns start right of the rail and under the top bar (${fmtR(rg)}; rail ends at ${Math.round(rail.right)} px, top bar at ${Math.round(top.bottom)} px)`);
    setWorkspaceMode("display");
    await settle();
  }
  // only the corner-text half of rule 11 (the dock may be off)
  // lettersNew (part C): passed on to letterCheck as its isNew (default true)
  function rule11Texts(where, lettersNew = true) {
    const texts = cornerTexts();
    const parts = floatingParts();
    const under = [];
    // (part C) the box of a corner text: its visible part when cornerTexts gave one (a Register plane name)
    for (const [tn, t, box] of texts) for (const [pn, p] of parts) if (meets(box || rect(t), rect(p))) under.push(`${tn} under ${pn}`);
    expectNew(texts.length > 0 && parts.length >= 2 && under.length === 0, `${where}: no view name, slice number or plane name is under the top bar, the rail, the palette, the hint pill or the readout (${texts.length} texts${under.length ? "; " + under.join(", ") : ""})`);

    letterCheck(where, lettersNew);
  }

  async function railPart() {
    if (!layers.length) await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    setWorkspaceMode("display");
    pickTool("cross");
    await settle();
    const r = rect($("#toolStrip"));
    expectNew(near(r.left, 12) && near(r.top, 68) && near(r.width, 44, 1), `the tool rail floats at the left, from 68 px down, 44 px wide (${fmtR(r)})`);
    // every button of the rail with an action has a badge with its key from the keymap
    const check = () => {
      const bad = [];
      let n = 0;
      for (const el of $$("#toolStrip [data-key-action]")) {
        if (!shown(el)) continue;
        n++;
        const b = el.querySelector(":scope > .dpc-kbadge");
        const want = dpcBadgeText(keyHint(el.dataset.keyAction));
        if (!b || b.textContent !== want || !shown(b)) bad.push(`${el.id}: ${b ? b.textContent : "no badge"} (key ${want})`);
      }
      return { n, bad };
    };
    const c1 = check();
    expectNew(c1.n >= 4 && c1.bad.length === 0, `every tool of the rail shows its key on a badge, read from the keymap (${c1.n} buttons${c1.bad.length ? "; wrong: " + c1.bad.join(", ") : ""})`);
    const badge = (id) => $(`#${id} > .dpc-kbadge`);
    const crossBadge = badge("tool_cross");
    const panBadge = badge("tool_pan");
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--dpc-accent").trim().split(/\s+/).join(", ");
    const tinted = crossBadge && getComputedStyle(crossBadge).backgroundColor === `rgb(${accent})` && panBadge && getComputedStyle(panBadge).backgroundColor !== `rgb(${accent})`;
    expectNew(tinted, `the badge of the tool in use is tinted with the accent, the others are grey (Crosshair ${crossBadge && getComputedStyle(crossBadge).backgroundColor}, Pan ${panBadge && getComputedStyle(panBadge).backgroundColor})`);
    // a key changed as in Settings ▸ Keys shows on its badge in the next frame
    keysAssign(ACTIONS_BY_ID.get("tool.pan"), "j", "change");
    keysSave();
    keysChanged();
    await frame();
    const now = panBadge && panBadge.isConnected ? panBadge.textContent : (badge("tool_pan") || {}).textContent;
    const c2 = check();
    keysResetAll(true);
    await frame();
    const back = (badge("tool_pan") || {}).textContent;
    expectNew(now === "J" && c2.bad.length === 0 && back === "H", `a key changed in Settings ▸ Keys shows on its badge in the next frame (Pan: ${now}; back to the default: ${back})`);
    // "Keys on the buttons" off: no badge
    dpcSetKeys(false);
    await frame();
    const off = $$("#toolStrip .dpc-kbadge").filter(shown).length;
    dpcSetKeys(true);
    await frame();
    const on = $$("#toolStrip .dpc-kbadge").filter(shown).length;
    expectNew(off === 0 && on >= 4, `"Keys on the buttons" off hides every badge (${off} shown), on shows them again (${on})`);
    // the tooltip still names the key (5.0c's tooltips, 20_ui50.js bindTips)
    const tip = $("#tool_pan").getAttribute("aria-description") || "";
    expect(/\(H\)/.test(tip), `the tooltip of a tool names its key too ("${tip}")`);
  }

  async function dockPart() {
    if (!layers.length) await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    setWorkspaceMode("display");
    await settle();
    // a new browser starts with the preset Minimal: nothing pinned, no dock, the pictures fill the window
    const firstPins = JSON.stringify(dpcLayout.display.pins) + JSON.stringify(dpcLayout.register.pins);
    dpcApplyPreset("minimal", "both");
    await settle();
    const W = innerWidth;
    const gMin = rect($("#viewGrid"));
    expectNew(!shown($("#leftBar")) && near(gMin.right, W), `preset Minimal: no card is pinned, the dock is not shown and the views reach the right edge (view grid ends at ${Math.round(gMin.right)} of ${W} px; first state of this browser ${firstPins})`);
    // Everything: every card pinned; the views end 316 px from the right edge (dock 292 + 2 × 12)
    dpcApplyPreset("everything", "both");
    await settle();
    await settle();
    const dockW = W <= 1250 ? 260 : 292;
    const gAll = rect($("#viewGrid"));
    const dk = rect($("#leftBar"));
    expectNew(near(gAll.right, W - dockW - 24, 2) && near(dk.width, dockW, 1) && near(dk.top, 68, 1), `preset Everything: the dock is ${Math.round(dk.width)} px wide from 68 px down (${fmtR(dk)}) and the views end at ${Math.round(gAll.right)} px (${W - dockW - 24} expected): the pictures move aside`);
    let stored = null;
    try {
      stored = JSON.parse(localStorage.getItem("marvin-layout"));
    } catch (err) {}
    // every card of Display (DPC_CARDS of 34_canvasplus.js), in the dock's order
    const cardsD = DPC_CARDS.filter((c) => c.ws.includes("display")).map((c) => c.id);
    expectNew(stored && JSON.stringify(stored.display.pins) === JSON.stringify(cardsD) && stored.register && Array.isArray(stored.register.pins) && stored.keys === true && stored.dockHidden === false, `the layout is kept in the browser under marvin-layout (${JSON.stringify(stored)})`);
    rule11("Display, preset Everything");
    // "\" hides the whole dock and keeps the pins; again shows it
    keyDown("\\");
    await settle();
    const gHid = rect($("#viewGrid"));
    const hidOk = !shown($("#leftBar")) && near(gHid.right, W) && dpcLayout.display.pins.length === cardsD.length;
    keyDown("\\");
    await settle();
    const backOk = shown($("#leftBar")) && near(rect($("#viewGrid")).right, W - dockW - 24, 2);
    expectNew(hidOk && backOk, `the key \\ hides the dock (the views reach the edge: ${hidOk}) and shows it again with the same cards (${backOk})`);
    // unpin Files with its pin: it leaves the dock; its "+N" / chip opens it as a pop-over; its pin there
    // pins it again
    $("#sec_files > .dpc-pin").click();
    await settle();
    const unp = !dpcPinned("files") && !shown($("#sec_files"));
    dpcOpenPop("files", $("#dpChipAdd"));
    await settle();
    const inPop = $("#dpPopHost").contains($("#sec_files")) && shown($("#sec_files")) && shown($("#secBody_files"));
    $("#sec_files > .dpc-pin").click();
    await settle();
    const pinnedBack = dpcPinned("files") && $("#leftBar").contains($("#sec_files")) && shown($("#sec_files")) && !shown($("#dpPopHost"));
    expectNew(unp && inPop && pinnedBack, `a card's pin: unpinned it leaves the dock (${unp}), it opens as a pop-over (${inPop}), its pin puts it back in the dock (${pinnedBack})`);
    // a pop-over closes with Escape and goes back to its place in the dock (hidden while unpinned)
    dpcSetPin("vis", false);
    dpcOpenPop("vis", $("#dpChips .dpc-chip"));
    await settle();
    const popVis = shown($("#sec_vis")) && $("#dpPopHost").contains($("#sec_vis"));
    keyDown("Escape");
    await settle();
    const order = $$("#leftBar > .dp-sec").map((s) => s.id);
    const closed = !shown($("#sec_vis")) && $("#leftBar").contains($("#sec_vis")) && order.indexOf("sec_vis") === order.indexOf("sec_files") + 1;
    expectNew(popVis && closed, `Escape closes a pop-over (${popVis}) and the card goes back to its place in the dock (${closed}; order ${order.join(" ")})`);
    // the Show menu: one row per card of this workspace, the presets
    $("#dpShowBtn").click();
    await settle();
    const rows = $$("#dpShowMenu [data-dpc-show^='card:']");
    const visRow = rows.find((r) => r.dataset.dpcShow === "card:vis");
    const menuOk = shown($("#dpShowMenu")) && rows.length === dpcCardsOf().length && visRow && visRow.getAttribute("aria-checked") === "false";
    visRow.click();
    await settle();
    const visPinned = dpcPinned("vis") && shown($("#sec_vis"));
    $("#dpShowMenu [data-dpc-show='preset:minimal']").click();
    await settle();
    const minOk = dpcLayout.display.pins.length === 0 && !shown($("#leftBar"));
    keyDown("Escape");
    await settle();
    expectNew(menuOk && visPinned && minOk && !shown($("#dpShowMenu")), `the rail's Show menu lists the ${rows.length} cards of Display (${menuOk}), pins a card (${visPinned}), applies Minimal (${minOk}) and closes with Escape`);
    // each workspace keeps its own pins
    dpcApplyPreset("everything", "register");
    setWorkspaceMode("register");
    await settle();
    await settle();
    const regOwn = shown($("#leftBar")) && dpcLayout.display.pins.length === 0 && dpcLayout.register.pins.length === DPC_CARDS.filter((c) => c.ws.includes("register")).length;
    rule11("Register, preset Everything");
    setWorkspaceMode("display");
    await settle();
    const dispOwn = !shown($("#leftBar"));
    expectNew(regOwn && dispOwn, `each workspace keeps its own pinned cards (Register: everything, dock shown ${regOwn}; Display: none, dock hidden ${dispOwn})`);
    dpcApplyPreset("everything", "both");
    await settle();
  }

  // ======================================================================================
  // part 6 (step 6): the Display cards and the palette
  // The display values of a volume (0 … 1000, as the colour window uses them) at or above 2 (above background, the
  // voxels autoRangeLUT counts), sorted. Written here on purpose without the page's histogram code
  // (34_canvasplus.js dpcFineHist), so that the percentiles of "Same percentiles" are checked independently.
  function sortedDisplayValues(L) {
    const vals = [];
    for (let n = 0; n < L.data.length; n++) {
      const v = Math.min(999.999, L.data[n] * L.scale);
      if (v >= 2) vals.push(v);
    }
    return Float64Array.from(vals).sort();
  }
  // the fraction of the sorted values below x (x not included)
  function fractionBelow(sorted, x) {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return sorted.length ? lo / sorted.length : 0;
  }
  // the smallest value whose share of the sorted values at or below it reaches p
  function valueAtFraction(sorted, p) {
    const n = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
    return sorted[n];
  }
  const COLOUR_KEYS = ["lutName", "lutInvert", "lutMin", "lutMax", "under", "over"];
  const coloursOf = (L) => {
    const d = layerDisp(L);
    return COLOUR_KEYS.map((k) => d[k]);
  };
  const allColours = () => JSON.stringify(layers.filter((L) => L.kind === "volume").map((L) => [L.id, coloursOf(L)]));
  async function cardsPart() {
    const [A, B, C] = await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    await openFiles([{ file: await td("mov_labels.lut.txt"), role: "lut" }, { file: await td("mov_labels.nii.gz"), role: "labels" }], { replace: false });
    await settle();
    setWorkspaceMode("display");
    dpcApplyPreset("everything", "both");
    await settle();
    const lab = layers.find((L) => L.kind === "labels");
    const labBefore = JSON.stringify([lab.disp || null, lab.opacity, lab.visible]);
    // the Colour card edits #1 (rA): a colour map, inverted, a window, under transparent
    selectLayer(A);
    await settle();
    state.lutName = "viridis";
    state.lutInvert = true;
    state.lutMin = 150;
    state.lutMax = 640;
    state.underTransparent = true;
    state.overTransparent = false;
    renderFlags.lut = true;
    markViewsDirty(true);
    await settle();
    const before = allColours();
    const steps0 = recUI.pos;
    // ---- Same numbers: the six values of #1 on every other intensity volume, the label volume unchanged
    // v5.0d (stage D, WP7 final check): the minimum and maximum are compared in the FILE's units (the numbers
    // the Colour card shows), because lutMin / lutMax are stored on each volume's own display scale
    // (0 … 1000 = its lowest … highest value). rA, rB and rC have nearly the same range (20 … 858.3, 857.0,
    // 859.3), so the first build, which copied the stored numbers, was 0.2 file units off here and fails
    // the 1e-6 tolerance below; the pure conversion is checked on a T1 / T2-like pair of ranges as well.
    const fileUnits = (L, v) => L.realRange[0] + (v * (L.realRange[1] - L.realRange[0])) / 1000;
    const coloursInFileUnits = (L) => {
      const c = coloursOf(L);
      return [c[0], c[1], fileUnits(L, c[2]), fileUnits(L, c[3]), c[4], c[5]];
    };
    const sameColours = (a, b) => a.every((x, k) => (typeof x === "number" ? Math.abs(x - b[k]) <= 1e-6 * Math.max(1, Math.abs(x)) : x === b[k]));
    $("#btnUseAllNumbers").click();
    await settle();
    const srcColFile = coloursInFileUnits(A);
    const srcCol = JSON.stringify(srcColFile);
    const sameNum = [B, C].every((L) => sameColours(coloursInFileUnits(L), srcColFile));
    const labSame = JSON.stringify([lab.disp || null, lab.opacity, lab.visible]) === labBefore;
    const step = recUI.steps[recUI.pos - 1];
    expectNew(sameNum && labSame && recUI.pos === steps0 + 1 && step.area === "colours", `Colour card ▸ Same numbers: #2 and #3 get the colour map, invert, minimum and maximum (the same numbers in file units), under and over of #1 (${sameNum}: ${srcCol}; #2 ${JSON.stringify(coloursInFileUnits(B))}), the label file keeps its colours (${labSame}), one step "${step ? step.what : "none"}" in the step record`);
    // the conversion itself: T1-like range 0 … 2000, T2-like 0 … 500; 300 on the T1 scale = 600 file units = 1200 on the T2 scale
    const conv = typeof dpcDisplayToOther === "function" ? dpcDisplayToOther({ realRange: [0, 2000] }, { realRange: [0, 500] }, 300) : NaN;
    const convFlat = typeof dpcDisplayToOther === "function" ? dpcDisplayToOther({ realRange: [0, 2000] }, { realRange: [7, 7] }, 300) : NaN;
    expectNew(Math.abs(conv - 1200) < 1e-9 && convFlat === 300, `Same numbers between different ranges: 300 on a 0 … 2000 scale → ${conv} on a 0 … 500 scale (expected 1200, the same 600 file units); a flat volume keeps the display value (${convFlat})`);
    // Undo (the top bar's, recGlobalUndo) takes every volume back exactly; Redo does it again
    recGlobalUndo();
    await settle();
    const undone = allColours();
    recGlobalRedo();
    await settle();
    const redone = [B, C].every((L) => sameColours(coloursInFileUnits(L), srcColFile));
    recGlobalUndo();
    await settle();
    expectNew(undone === before && redone && allColours() === before, `Undo restores every volume's colours exactly (${undone === before}), Redo copies them again (${redone})`);
    // ---- Same percentiles: each volume's minimum and maximum at the percentiles that #1's numbers have in #1
    const sA = sortedDisplayValues(A);
    const pLo = fractionBelow(sA, Math.floor(state.lutMin) + 1);
    const pHi = fractionBelow(sA, Math.floor(state.lutMax - 1) + 1);
    $("#btnUseAllPct").click();
    await settle();
    const lines = [];
    let pctOk = true;
    for (const L of [B, C]) {
      const s = sortedDisplayValues(L);
      const wantLo = valueAtFraction(s, pLo);
      const wantHi = valueAtFraction(s, pHi) + 1;
      const d = layerDisp(L);
      const ok = Math.abs(d.lutMin - wantLo) <= 1.5 && Math.abs(d.lutMax - wantHi) <= 1.5 && d.lutName === "viridis" && d.lutInvert === true;
      if (!ok) pctOk = false;
      lines.push(`#${layerSlot(L)} ${d.lutMin}–${d.lutMax} (expected ${wantLo.toFixed(1)}–${wantHi.toFixed(1)})`);
    }
    out(`  same percentiles: #1 ${state.lutMin}–${state.lutMax} = ${(100 * pLo).toFixed(1)} % – ${(100 * pHi).toFixed(1)} % of its voxels above background; ${lines.join("; ")}`);
    expectNew(pctOk, `Colour card ▸ Same percentiles: every other volume's window lies at the same percentiles of its own voxels, within one bin (${lines.join("; ")})`);
    recGlobalUndo();
    await settle();
    expectNew(allColours() === before, `Undo of "Same percentiles" restores every volume's colours exactly`);

    // ---- At the crosshair: the card's rows are the Files list's value rows, and the status line's value
    state.hoverVoxel = null;
    const VD = viewDims();
    const spots = [
      [Math.floor(VD[0] / 2), Math.floor(VD[1] / 2), Math.floor(VD[2] / 2)],
      [Math.floor(VD[0] / 3), Math.floor(VD[1] / 2), Math.floor((2 * VD[2]) / 3)],
      [Math.floor((3 * VD[0]) / 4), Math.floor(VD[1] / 3), Math.floor(VD[2] / 4)],
    ];
    const crossLines = [];
    let crossOk = true;
    for (const c of spots) {
      setCursor(c);
      await frame();
      const rowsCard = $$("#dpCrossBody [data-cross-row]");
      let same = rowsCard.length === layers.length;
      for (const k of rowsCard) {
        const v = k.nextElementSibling.textContent.trim();
        const listRow = $(`#layerValues [data-val-row="${k.dataset.crossRow}"]`);
        const listV = listRow ? listRow.lastElementChild.textContent.trim() : "(none)";
        if (v !== listV) same = false;
      }
      const anchorRow = $(`#dpCrossBody [data-cross-row="${anchorLayer.id}"]`);
      const hud = $("#hudIntensityT1").textContent.trim();
      const anchorV = anchorRow ? anchorRow.nextElementSibling.textContent.trim() : "(none)";
      if (!same || anchorV !== hud) crossOk = false;
      crossLines.push(`[${c.join(",")}]: ${anchorV} (status line ${hud})`);
    }
    expectNew(crossOk, `the "At the crosshair" card shows one row per file with the same values as the Files list and the status line, in the next frame, at 3 crosshair positions (${crossLines.join("; ")})`);

    // ---- the palette: with a segmentation and the Labels card not pinned, the labels bar floats at the bottom
    await newSeg("v50dui palette");
    dpcApplyPreset("minimal", "display");
    pickTool("cross");
    await settle();
    const pal = $("#dpPalette");
    const pr = rect(pal);
    const inPal = $("#dpPaletteLabels").contains($("#labelsBar")) && shown(pal) && shown($("#labelsBar"));
    const centred = near((pr.left + pr.right) / 2, innerWidth / 2, 2) && pr.bottom < innerHeight && pr.bottom > innerHeight - 90;
    const noTool = !shown($("#dpPaletteTool"));
    pickTool("brush");
    await settle();
    const withTool = shown($("#dpPaletteTool")) && $("#dpPaletteTool").contains($("#btnDualBrush")) && shown($("#btnDualBrush"));
    expectNew(inPal && centred && noTool && withTool, `the palette: the labels bar floats at the bottom centre while the Labels card is not pinned (${inPal}, ${fmtR(pr)}), Brush adds its option Disc / Sphere (#btnDualBrush: ${noTool} → ${withTool})`);
    // the Labels card pinned: the same labels bar (same node, ids, handlers) is in the card
    dpcSetPin("labels", true);
    await settle();
    const inCard = $("#secBody_labels").contains($("#labelsBar")) && shown($("#labelsBar")) && shown($("#sec_labels"));
    const quick = $("#quickBarStrip");
    const fits = rect($("#labelsBar")).right <= rect($("#leftBar")).right + 0.5;
    expectNew(inCard && fits && !!quick, `the Labels card pinned: the labels bar is in the card, as wide as the card at most (${inCard}, ${fmtR(rect($("#labelsBar")))})`);
    // Touch: both go back to their 5.0c places (the footer, the tool strip's Segmentation group)
    setSetting("layout", "touch");
    await settle();
    const bar = $("#labelsBar");
    const backFoot = bar.parentElement === $("#editingFooter") && bar.nextElementSibling === $("#statusLine");
    const backDual = $("#btnDualBrush").parentElement === $("#tool_fill3d").parentElement && $("#btnDualBrush").previousElementSibling === $("#tool_fill3d");
    setSetting("layout", "mouse");
    await settle();
    const again = $("#secBody_labels").contains($("#labelsBar")) && $("#dpPaletteTool").contains($("#btnDualBrush"));
    expectNew(backFoot && backDual && again, `Touch puts the labels bar back in the footer (${backFoot}) and Disc / Sphere back after Fill 3D (${backDual}); Mouse moves them again (${again})`);
    pickTool("cross");
    dpcApplyPreset("everything", "both");
    await settle();
  }

  // ======================================================================================
  // Part 8 (step 8 of plan 5.6.9, plan 5.6.8 "View heads"): the hover bars. #v50dui=heads
  // Each 2D view shows its name and its slice number; the voxel plane, the mm position and the word "Slice"
  // (.dpc-hx) and the buttons (.dpc-hov) show only while the pointer is on the view (or after a tap on the
  // name: class dpc-hover, the state this test sets, since a test cannot move the real pointer). The 3D view
  // keeps its 3D / Profile switch; its other buttons and Fit are its hover bar. "Fit" of the zoom badge shows
  // on hover, a zoom always.
  async function headsPart() {
    await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    setWorkspaceMode("display");
    dpcApplyPreset("minimal", "both");
    pickTool("cross");
    await settle();
    const ids = ["panelSagittal", "panelCoronal", "panelAxial"];
    const opacity = (el) => Number(getComputedStyle(el).opacity);
    const state = (p) => {
      const name = p.querySelector(".dp-view-head > div:first-child span.font-semibold");
      const num = p.querySelector(".dpc-slicenum");
      const hx = [...p.querySelectorAll(".dp-view-head .dpc-hx")];
      const hov = [...p.querySelectorAll(".dp-view-head .dpc-hov")].filter((b) => getComputedStyle(b).display !== "none");
      return { name: shown(name) && opacity(name) === 1, num: shown(num) && opacity(num) === 1, hx: hx.filter(shown).length, nhx: hx.length, hov: hov.filter((b) => opacity(b) > 0.5).length, nhov: hov.length };
    };
    for (const id of ids) {
      const p = $(`#${id}`);
      const a = state(p);
      p.classList.add("dpc-hover");
      await sleep(200);
      const b = state(p);
      p.classList.remove("dpc-hover");
      await sleep(200);
      expectNew(a.name && a.num && a.hx === 0 && a.hov === 0 && a.nhov >= 4, `${id}: the name and the slice number are shown; the ${a.nhx} hover texts and the ${a.nhov} buttons are not (texts ${a.hx}, buttons ${a.hov} shown)`);
      expectNew(b.name && b.num && b.hx === b.nhx && b.hov === b.nhov, `${id}: on hover the ${b.nhx} texts (plane, mm, "Slice") and the ${b.nhov} buttons show (${b.hx} and ${b.hov})`);
    }
    // the slice number sits at the head's right end, the name at its left
    const p0 = $("#panelCoronal");
    const hr = rect(p0.querySelector(".dp-view-head"));
    const nr = rect(p0.querySelector(".dp-view-head > div:first-child"));
    const sr = rect(p0.querySelector(".dpc-slicenum"));
    expectNew(sr.right > hr.right - 40 && nr.left < hr.left + 40 + parseFloat(p0.style.getPropertyValue("--dpc-head-left") || "0"), `the name sits at the view's top left (${fmtR(nr)}), the slice number at its top right (${fmtR(sr)}; head ${fmtR(hr)})`);
    // the text of the name and the slice number is unchanged (tests_v41 reads "Coronal · XZ")
    expectNew(p0.querySelector(".dp-view-head span.font-semibold").textContent === "Coronal · XZ" && /^\d+\/\d+$/.test(p0.querySelector(".dpc-slicenum").textContent.replace("Slice ", "")), `the name keeps its text ("${p0.querySelector(".dp-view-head span.font-semibold").textContent}") and the slice tag reads "${p0.querySelector(".dpc-slicenum").textContent}"`);
    // the hidden buttons still work: enlarge, the slice buttons
    p0.querySelector("[data-view-act=max]").click();
    await settle();
    const big = ui50.maxPanel === "panelCoronal";
    p0.querySelector("[data-view-act=max]").click();
    await settle();
    const state0 = () => Number($("#idxCoronal").textContent);
    const k0 = state0();
    p0.querySelector(".dp-view-head button[onclick*='stepSlice(1, 1)']").click();
    await settle();
    const k1 = state0();
    p0.querySelector(".dp-view-head button[onclick*='stepSlice(1, -1)']").click();
    await settle();
    expectNew(big && !ui50.maxPanel && k1 === k0 + 1 && state0() === k0, `the buttons of a hidden bar keep their functions: enlarge (${big}, back ${!ui50.maxPanel}), next slice (${k0} → ${k1}), previous (${state0()})`);
    // 3D: the 3D / Profile switch stays; + Label surface, Rotate, Objects, enlarge and Fit are its hover bar
    const p4 = $("#panelFourth");
    const tabs = shown($("#tab4th3D")) && opacity($("#tab4th3D").closest(".dp-seg-tabs")) === 1;
    const off = [$("#controls4th3D"), p4.querySelector("[data-view-act=max]"), $("#btnFit3D")].map(opacity);
    p4.classList.add("dpc-hover");
    await sleep(200);
    const on = [$("#controls4th3D"), p4.querySelector("[data-view-act=max]"), $("#btnFit3D")].map(opacity);
    p4.classList.remove("dpc-hover");
    expectNew(tabs && off.every((o) => o === 0) && on.every((o) => o === 1), `3D view: the 3D / Profile switch is shown (${tabs}); Rotate, Objects, enlarge and Fit only on hover (${off.join(", ")} → ${on.join(", ")})`);
    // the zoom badge: "Fit" on hover only, a zoom always
    const v = views[2];
    const badge = v.zoomBtn;
    const fitOff = badge && badge.textContent === "Fit" && opacity(badge) === 0;
    zoomView(v, 2, v.cssW / 2, v.cssH / 2);
    await settle();
    const zoomOn = badge && /%$/.test(badge.textContent) && opacity(badge) === 1;
    resetViewZoom(2);
    await settle();
    expectNew(fitOff && zoomOn && badge.textContent === "Fit", `the zoom badge: "Fit" is hidden (${fitOff}), a zoom shows (${zoomOn}), Fit again after 0 (${badge && badge.textContent})`);
    // the badge and the slice slider stay above the bottom band (the hint pill, the palette, the readout)
    const foot = [];
    for (const id of ["panelSagittal", "panelAxial"]) {
      const q = $(`#${id}`);
      const bar = rect(q.querySelector(".dp-vrange"));
      for (const [pn, el] of floatingParts()) if (pn !== "topBar" && meets(bar, rect(el))) foot.push(`${id} slider under ${pn}`);
    }
    expectNew(!foot.length, `the slice sliders lie under no floating part (${foot.join(", ") || "none"})`);
    // the letters in Display and Register, preset Minimal
    letterCheck("Display, preset Minimal");
    setWorkspaceMode("register");
    await settle();
    await settle();
    letterCheck("Register, preset Minimal");
    setWorkspaceMode("display");
    await settle();
    // the Touch layout keeps 5.0c's heads: everything shown, the letters at their 5.0c places
    setSetting("layout", "touch");
    await settle();
    const t = state($("#panelAxial"));
    const nb = (views[2].letterBoxes || []).length;
    setSetting("layout", "mouse");
    await settle();
    expectNew(t.hov === t.nhov && t.hx === t.nhx && nb === 0, `Touch layout: the head shows all its parts as in 5.0c (${t.hx} of ${t.nhx} texts, ${t.hov} of ${t.nhov} buttons) and the letters keep their 5.0c places (${nb} moved boxes kept)`);
  }

  // ======================================================================================
  // Part 9 (step 9 of plan 5.6.9): the bottom band of the Mouse layout and the help layer. #v50dui=foot
  // Plan 5.6.7: the status line goes; a hint pill at the bottom left (the first two parts of the hint, the whole
  // hint as its tip) and a readout at the bottom right (position and the value of every file at the crosshair;
  // a click opens the card "At the crosshair") take its place. Every id of the status line stays in the page
  // (other code and the older checks use #hintLine, #hudValueTag, #memUse ...). "What is what" in Help opens a
  // layer with a tag for every group on screen. With no file, the cards say so (empty states).
  async function footPart() {
    await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    setWorkspaceMode("display");
    dpcApplyPreset("minimal", "both");
    pickTool("cross");
    await settle();
    await settle();
    // --- the status line: hidden in Mouse, every id kept
    const ids = ["statusLine", "hintLine", "hudReadout", "hudWorldXYZ", "hudVoxelIJK", "hudValueTag", "hudIntensityT1", "hudLabelVal", "hudDcDist", "memUse", "nativeSize"];
    const missing = ids.filter((id) => !document.getElementById(id));
    expectNew(!shown($("#statusLine")) && !missing.length, `Mouse layout: the status line is not drawn and its ids stay in the page (missing: ${missing.join(", ") || "none"})`);
    // --- the hint pill: the first two parts of #hintLine, the whole hint as its tip
    const hint = $("#dpHint");
    const full = $("#hintLine").textContent;
    const parts = full.split(" · ");
    const want = parts.slice(0, 2).join(" · ");
    const tipOk = parts.length > 2 ? hint.dataset.tip === full : !hint.dataset.tip;
    expectNew(shown(hint) && hint.textContent === want && tipOk, `the hint pill shows "${hint.textContent}" (the first 2 of the ${parts.length} parts of the hint) and the whole hint as its tip (${tipOk})`);
    // the hint follows the tool (Pan needs no segmentation; Brush is refused without one)
    pickTool("pan");
    await settle();
    const panHint = hint.textContent;
    const panWant = $("#hintLine").textContent.split(" · ").slice(0, 2).join(" · ");
    pickTool("cross");
    await settle();
    expectNew(panHint !== hint.textContent && panHint === panWant, `the hint pill follows the tool (Pan: "${panHint}", Crosshair: "${hint.textContent}")`);
    // --- the readout: position + one value per file, in slot order
    const ro = $("#dpReadout");
    const pos = $("#dpReadoutPos").textContent;
    const rows = [...$$("#dpReadoutVals .dpc-ro-v")].map((r) => r.querySelector("b").textContent);
    const posOk = /^[+-]\S+ [+-]\S+ [+-]\S+ mm$/.test(pos);
    expectNew(shown(ro) && posOk && rows.length === 3 && rows.join(",") === "#1,#2,#3", `the readout shows the position (${pos}) and one value per file in slot order (${rows.join(", ")})`);
    expectNew(/Click: the card At the crosshair/.test(ro.dataset.tip || "") && /mm/.test(ro.dataset.tip || ""), `the readout's tip has the whole line and what a click does ("${(ro.dataset.tip || "").slice(0, 90)}")`);
    // it follows the crosshair: the next axial slice changes z
    stepSlice(2, 1);
    await settle();
    const pos2 = $("#dpReadoutPos").textContent;
    stepSlice(2, -1);
    await settle();
    expectNew(pos2 !== pos && $("#dpReadoutPos").textContent === pos, `the readout follows the crosshair (${pos} → ${pos2} → ${$("#dpReadoutPos").textContent})`);
    // a click opens the card At the crosshair (a pop-over, or the pinned card in the dock)
    ro.click();
    await settle();
    const opened = dpc.pop === "cross" || (dpcPinned("cross") && shown($("#sec_cross")));
    const crossShown = shown($("#sec_cross"));
    if (dpc.pop === "cross") dpcClosePop();
    await settle();
    expectNew(opened && crossShown, `a click on the readout opens the card At the crosshair (pop-over ${dpc.pop === null || dpc.pop === "cross" ? "closed again" : dpc.pop}, shown ${crossShown})`);
    // v5.0d (step 10): a readout pill narrower than its values (forced here: 150 px) fades its value list at the
    // right edge (class dpc-ro-cut and a CSS mask), and the fade goes again when the values fit
    const roVals = $("#dpReadoutVals");
    ro.style.maxWidth = "150px";
    dpcPlaceFoot();
    const cutClass = roVals.classList.contains("dpc-ro-cut");
    const roCss = getComputedStyle(roVals);
    const mask = roCss.maskImage || roCss.webkitMaskImage || "";
    ro.style.maxWidth = "";
    dpcPlaceFoot();
    const cutAfter = roVals.classList.contains("dpc-ro-cut");
    expectNew(cutClass && /linear-gradient/.test(mask) && !cutAfter, `a readout too narrow for its values fades them at its edge (class ${cutClass}, mask ${mask.slice(0, 40) || "none"}), and not once they fit (${!cutAfter})`);
    // --- the band: no part on the rail, the tool strip or another part
    const band = [];
    const railEls = [["toolStrip", $("#toolStrip")], ["dpcRegRail", $("#dpcRegRail")]].filter(([, el]) => el && shown(el));
    const foot = [["dpHint", hint], ["dpReadout", ro], ["dpPalette", $("#dpPalette")]].filter(([, el]) => el && shown(el));
    for (let i = 0; i < foot.length; i++) {
      for (const [rn, rel] of railEls) if (meets(rect(foot[i][1]), rect(rel))) band.push(`${foot[i][0]} on ${rn}`);
      for (let j = i + 1; j < foot.length; j++) if (meets(rect(foot[i][1]), rect(foot[j][1]))) band.push(`${foot[i][0]} on ${foot[j][0]}`);
    }
    expectNew(!band.length, `the hint pill, the palette and the readout meet neither each other nor the tool strip (${band.join(", ") || "none"}; ${foot.map(([n, el]) => `${n} ${fmtR(rect(el))}`).join("; ")})`);
    // the same in Register (the rail of the steps is on the left there)
    setWorkspaceMode("register");
    await settle();
    await settle();
    const band2 = [];
    const railEls2 = [["toolStrip", $("#toolStrip")], ["dpcRegRail", $("#dpcRegRail")]].filter(([, el]) => el && shown(el));
    const foot2 = [["dpHint", hint], ["dpReadout", ro], ["dpPalette", $("#dpPalette")]].filter(([, el]) => el && shown(el));
    for (let i = 0; i < foot2.length; i++) {
      for (const [rn, rel] of railEls2) if (meets(rect(foot2[i][1]), rect(rel))) band2.push(`${foot2[i][0]} on ${rn}`);
      for (let j = i + 1; j < foot2.length; j++) if (meets(rect(foot2[i][1]), rect(foot2[j][1]))) band2.push(`${foot2[i][0]} on ${foot2[j][0]}`);
    }
    expectNew(!band2.length && shown(ro), `Register: the readout is shown and the band meets no rail (${band2.join(", ") || "none"})`);
    setWorkspaceMode("display");
    await settle();
    // --- the help layer: a tag with a name and a line for every group on screen; Esc and a click close it
    openHelp("whatis");
    await settle();
    const layer = $("#dpHelpLayer");
    const tags = [...layer.querySelectorAll(".dpc-helptag")];
    const names = tags.map((t) => t.dataset.helpTag);
    // the palette is drawn only for a tool with options (not for the crosshair): it is wanted when it is drawn
    const wanted = ["Files", "Workspace", "Actions", "Tools", "Show", "View", "3D or profile", "Hint", "Readout"];
    if (shown($("#dpPalette"))) wanted.push("Palette");
    const lack = wanted.filter((n) => !names.includes(n));
    const empty = tags.filter((t) => !t.querySelector("b").textContent.trim() || !t.querySelector("small").textContent.trim()).length;
    const inside = tags.every((t) => {
      const r = rect(t);
      return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    });
    let overlaps = 0;
    for (let i = 0; i < tags.length; i++) for (let j = i + 1; j < tags.length; j++) if (meets(rect(tags[i]), rect(tags[j]))) overlaps++;
    expectNew(shown(layer) && !lack.length && !empty && inside && overlaps === 0, `"What is what" shows ${tags.length} tags (${names.join(", ")}); missing ${lack.join(", ") || "none"}; ${empty} without a name or a line; all inside the window ${inside}; ${overlaps} overlaps`);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();
    const escClosed = !dpcHelpLayerOpen();
    openHelp("whatis");
    await settle();
    layer.click();
    await settle();
    expectNew(escClosed && !dpcHelpLayerOpen(), `Esc closes the help layer (${escClosed}), and so does a click (${!dpcHelpLayerOpen()})`);
    // in Register it tags the column and the rail too
    setWorkspaceMode("register");
    await settle();
    await settle();
    openHelp("whatis");
    await settle();
    const names2 = [...layer.querySelectorAll(".dpc-helptag")].map((t) => t.dataset.helpTag);
    dpcHelpLayer(false);
    setWorkspaceMode("display");
    await settle();
    expectNew(names2.includes("Column") && names2.includes("Register"), `Register: the help layer tags the column and the rail of the steps (${names2.join(", ")})`);
    // --- empty states: with no file, the cards say what to do and the band is hidden
    const saved = layers.splice(0, layers.length);
    renderLayersPanel();
    dpcRefresh();
    await settle();
    const filesEmpty = !!document.querySelector("[data-files-guide]");
    const crossBox = $("#dpCrossBody");
    const crossEmpty = !!crossBox.querySelector("[data-cross-empty]") || /^No file open/.test(crossBox.textContent.trim()) || $("#sec_cross").classList.contains("dpc-unpinned");
    const bandHidden = !shown(hint) && !shown(ro);
    layers.push(...saved);
    renderLayersPanel();
    dpcRefresh();
    await settle();
    expectNew(filesEmpty && crossEmpty && bandHidden && shown(ro), `with no file: the Files card says how to open one (${filesEmpty}), the card At the crosshair says what it will show (${crossEmpty}), the hint and the readout are hidden (${bandHidden}); back with the files (${shown(ro)})`);
    // --- the Touch layout keeps the status line of 5.0c and has no pill or readout
    setSetting("layout", "touch");
    await settle();
    const touchOk = shown($("#statusLine")) && !shown(hint) && !shown(ro) && $("#memUse").closest("#statusLine") !== null;
    setSetting("layout", "mouse");
    await settle();
    expectNew(touchOk && $("#memUse").closest("#dpReadout") !== null, `Touch layout: the status line as in 5.0c, no hint pill or readout, the memory text in the status line (${touchOk}); Mouse puts it back into the readout`);
  }

  // ======================================================================================
  // Part 10 (step 10 of plan 5.6.9): narrow windows and touch devices (rule 12 of 5.6.0).
  // #v50dui=drawer (run line v50dui_drawer, a 990 px wide page): below 1,000 px the dock is a drawer at the
  // right. Closed, the pictures have the whole width; the rail's button, "\" or a pinned card's chip opens it
  // over the pictures; a click outside, Esc or "\" closes it. The pins are kept.
  async function drawerPart() {
    await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    setWorkspaceMode("display");
    dpcApplyPreset("everything", "both");
    pickTool("cross");
    await settle();
    await settle();
    const lb = $("#leftBar");
    const btn = $("#dpDrawerBtn");
    const gridW0 = rect($("#viewGrid")).width;
    const closed = document.body.classList.contains("dpc-drawer") && !shown(lb) && shown(btn);
    expectNew(innerWidth < 1000 && closed && rect($("#viewGrid")).right > innerWidth - 40, `${innerWidth} px wide, preset Everything: the dock is a closed drawer (${closed}), the pictures use the width (view grid ${fmtR(rect($("#viewGrid")))}), the rail shows the drawer button`);
    // rule 11 and the letters hold while it is closed
    rule11(`drawer closed, Display, preset Everything, ${innerWidth} × ${innerHeight}`);
    letterCheck(`drawer closed, ${innerWidth} px`);
    // the button opens it over the pictures (they do not move)
    btn.click();
    await settle();
    const open1 = shown(lb) && getComputedStyle(lb).position === "fixed" && Math.abs(rect($("#viewGrid")).width - gridW0) < 1;
    const inWin = rect(lb).right <= innerWidth && rect(lb).left > rect($("#toolStrip")).right;
    expectNew(open1 && inWin && btn.getAttribute("aria-expanded") === "true", `the drawer button opens the drawer over the pictures (${open1}; drawer ${fmtR(rect(lb))}, right of the rail ${inWin}; the view grid keeps ${Math.round(gridW0)} px)`);
    // the readout stays left of the drawer
    expectNew(!meets(rect($("#dpReadout")), rect(lb)), `the readout stays beside the open drawer (${fmtR(rect($("#dpReadout")))} | ${fmtR(rect(lb))})`);
    // a click in a picture closes it
    const cv = $("#viewGrid canvas");
    cv.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse", clientX: rect(cv).left + 10, clientY: rect(cv).top + 10 }));
    cv.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "mouse", clientX: rect(cv).left + 10, clientY: rect(cv).top + 10 }));
    await settle();
    const outsideClosed = !shown(lb) && !dpc.drawerOpen;
    // "\" opens and closes it (action layout.dock), Esc closes it
    dpcToggleDock();
    await settle();
    const keyOpen = shown(lb);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();
    const escClosed = !shown(lb);
    expectNew(outsideClosed && keyOpen && escClosed && dpcLayout.display.pins.length > 0 && !dpcLayout.dockHidden, `a click in a picture closes the drawer (${outsideClosed}); "\\" opens it (${keyOpen}); Esc closes it (${escClosed}); the pins stay (${dpcLayout.display.pins.join(", ")})`);
    // a pinned card's chip (here: its pop-over call) opens the drawer at that card
    dpcOpenPop("files", $("#dpTopbar") || null);
    await settle();
    const chipOpen = shown(lb) && shown($("#sec_files")) && dpc.pop === null;
    dpcSetDrawer(false);
    await settle();
    expectNew(chipOpen, `a pinned card's chip opens the drawer at the card (${chipOpen})`);
    // Register: the same
    setWorkspaceMode("register");
    await settle();
    await settle();
    const regClosed = !shown(lb) && shown(btn) && rect($("#regCols")).right > innerWidth - 40;
    rule11(`drawer closed, Register, preset Everything, ${innerWidth} × ${innerHeight}`);
    setWorkspaceMode("display");
    await settle();
    expectNew(regClosed, `Register: the drawer is closed and the columns use the width (${regClosed}; ${fmtR(rect($("#regCols")))})`);
    // Minimal: nothing pinned, no drawer button
    dpcApplyPreset("minimal", "both");
    await settle();
    const noBtn = !shown(btn) && !shown(lb);
    dpcToggleDock();
    await settle();
    expectNew(noBtn && !shown(lb) && !dpc.drawerOpen, `preset Minimal: no drawer button and "\\" opens no empty drawer (${noBtn})`);
  }

  // #v50dui=ipad (run line v50dui_ipad: the iPad test page at 1180 × 820). The iPad starts in the Touch layout
  // (5.0c, unchanged). In the Mouse layout chosen in Settings (an iPad with a keyboard) style D gets 40 px
  // targets and hides the key badges until a key is pressed; rule 11 and the letters hold in both workspaces.
  async function ipadPart() {
    expectNew(IS_IPAD && document.body.classList.contains("dp-touch") && !document.body.classList.contains("dpc-touchdev"), `the iPad page starts in the Touch layout as in 5.0c (dp-touch ${document.body.classList.contains("dp-touch")}, ${innerWidth} × ${innerHeight})`);
    setSetting("layout", "mouse");
    await settle();
    await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    setWorkspaceMode("display");
    dpcApplyPreset("everything", "both");
    pickTool("brush");
    await settle();
    await settle();
    expectNew(document.body.classList.contains("dpc-touchdev") && document.body.classList.contains("dp-mouse"), `Mouse layout on the iPad: style D with the touch-device class (dpc-touchdev ${document.body.classList.contains("dpc-touchdev")})`);
    // every target of the rail, the top bar, the pins, the palette and a view's hover bar is at least 40 px
    $("#panelAxial").classList.add("dpc-hover");
    await sleep(200);
    const groups = ["#toolStrip .dp-tool", "#topBar button", "#viewGrid #panelAxial .dp-view-head button", ".dpc-pin", "#dpPalette button"];
    const small = [];
    let counted = 0;
    for (const sel of groups) {
      for (const b of $$(sel)) {
        if (!shown(b) || Number(getComputedStyle(b).opacity) === 0) continue;
        const r = rect(b);
        if (r.width < 1 || r.height < 1) continue;
        counted++;
        if (r.width < 39.5 || r.height < 39.5) small.push(`${sel}: ${b.id || b.getAttribute("aria-label") || b.textContent.trim().slice(0, 16)} ${Math.round(r.width)}×${Math.round(r.height)}`);
      }
    }
    $("#panelAxial").classList.toggle("dpc-hover", false);
    expectNew(counted > 20 && !small.length, `iPad, Mouse layout: the ${counted} targets of the rail, the top bar, the hover bar, the pins and the palette are at least 40 × 40 px (smaller: ${small.slice(0, 6).join("; ") || "none"}${small.length > 6 ? ` … ${small.length} in all` : ""})`);
    // the key badges: hidden until a key is pressed
    const badges = () => $$(".dpc-kbadge").filter((b) => getComputedStyle(b).display !== "none").length;
    const before = badges();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", bubbles: true }));
    await settle();
    const after = badges();
    expectNew($$(".dpc-kbadge").length > 3 && before === 0 && after > 3, `iPad, Mouse layout: no key badge before a key was pressed (${before} of ${$$(".dpc-kbadge").length}), then they show (${after}; body: ${["dpc-touchdev", "dpc-kbd-seen", "dpc-nokeys"].filter((c) => document.body.classList.contains(c)).join(" ") || "none of dpc-touchdev, dpc-kbd-seen, dpc-nokeys"})`);
    // rule 11 and the letters in both workspaces at the iPad's size
    for (const ws of ["display", "register"]) {
      setWorkspaceMode(ws);
      await settle();
      await settle();
      rule11(`iPad, Mouse layout, ${ws === "display" ? "Display" : "Register"}, preset Everything, ${innerWidth} × ${innerHeight}`);
      letterCheck(`iPad, Mouse layout, ${ws}`);
    }
    setWorkspaceMode("display");
    // back to the iPad's own layout
    setSetting("layout", "auto");
    await settle();
    expectNew(document.body.classList.contains("dp-touch") && !document.body.classList.contains("dpc-touchdev"), `"From the device" brings the Touch layout back (dp-touch ${document.body.classList.contains("dp-touch")})`);
  }

  // ======================================================================================
  // Extras of stage D WP6 (builder C's open points). #v50dui=extras
  //  - the Numbers card of plan 5.6.8 in style D: number fields with − / + on hover or focus (the sliders stay
  //    in the page, not drawn), "⋯" with Flip x / y / z, Invert, "Write into the file's header" (Bake), Reset,
  //    the folds Nudge and Matrix; the Touch layout keeps the 5.0c panel
  //  - Settings ▸ Layout shows the rows of the Show menu and acts like it
  //  - the pins of the column colour cards are kept in marvin-layout (register.cardSlots, by slot)
  async function extrasPart() {
    await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    setWorkspaceMode("register");
    dpcApplyPreset("everything", "both");
    await settle();
    await settle();
    const body = $("#alignPanelBody");
    const L = alignUI.layer;
    const drawn = (el) => !!el && shown(el) && Number(getComputedStyle(el).opacity) > 0.5;
    // number fields, sliders not drawn, − / + hidden until hover or focus
    const nums = $$('#alignPanelBody .dp-align-row input[type="number"]');
    const ranges = $$('#alignPanelBody .dp-align-row input[type="range"]');
    const steps0 = $$("#alignPanelBody .dp-align-row .dp-step-btn").filter(drawn).length;
    nums[0].focus();
    await sleep(200);
    const row0 = nums[0].closest(".dp-align-row");
    const steps1 = [...row0.querySelectorAll(".dp-step-btn")].filter(drawn).length;
    nums[0].blur();
    expectNew(L && alignUI.open && nums.length === 9 && nums.every(shown) && ranges.length === 9 && ranges.every((r) => !shown(r)) && steps0 === 0 && steps1 === 2, `Numbers card (style D): 9 number fields shown (${nums.filter(shown).length}), the 9 sliders kept but not drawn (${ranges.filter(shown).length} drawn), − / + only on hover or focus (${steps0} drawn, ${steps1} with the focus)`);
    // the slider still works (its handler)
    const p0 = L.xfm.p.ty;
    ranges[1].value = "2.5";
    ranges[1].dispatchEvent(new Event("input", { bubbles: true }));
    const viaSlider = L.xfm.p.ty === 2.5;
    alignSetParam(L, "ty", p0);
    expectNew(viaSlider, `the hidden slider keeps its function (shift y → ${viaSlider ? 2.5 : L.xfm.p.ty})`);
    // "⋯": six buttons, the twins of the 5.0c buttons
    const more = body.querySelector(".dpc-nummore");
    const names = more ? [...more.querySelectorAll("button")].map((b) => b.textContent.trim()) : [];
    const twins5 = ["bake", "invert", "reset"].every((a) => [...body.querySelectorAll(`[data-a=${a}]`)].some((b) => b.classList.contains("dp-dup") && !shown(b)));
    // MARVIN 1.3: renamed misleading "Write into the file's header" to "Bake to base (in memory)"
    expectNew(!!more && shown(more.querySelector("summary")) && names.join("|") === "Flip x|Flip y|Flip z|Invert|Bake to base (in memory)|Reset" && twins5, `"⋯" of the Numbers card holds ${names.join(", ")}; the 5.0c Bake / Invert / Reset stay as hidden twins (${twins5})`);
    more.open = true;
    await settle();
    const sx0 = L.xfm.p.sx;
    more.querySelector('[data-a=flip][data-v=sx]').click();
    await settle();
    const flipped = L.xfm.p.sx === -sx0;
    alignSetParam(L, "sx", sx0);
    renderAlignPanel();
    await settle();
    expectNew(flipped, `Flip x in "⋯" mirrors the volume (scale x ${sx0} → ${-sx0})`);
    // the fold Nudge: step, the move and turn buttons, the centre; closed at first, its state kept
    const fold = body.querySelector("details[data-a=nudgefold]");
    const inFold = fold && fold.querySelector("[data-a=step]") && fold.querySelectorAll("[data-a=nudge], [data-a=spin]").length === 8 && fold.querySelector("[data-a=centre]");
    const modeHidden = [...body.querySelectorAll("[data-a=mode]")].every((b) => !shown(b));
    fold.open = true;
    fold.dispatchEvent(new Event("toggle"));
    await sleep(100);
    renderAlignPanel();
    await settle();
    const kept = body.querySelector("details[data-a=nudgefold]").open;
    body.querySelector("details[data-a=nudgefold]").open = false;
    alignUI.nudgeOpen = false;
    const matrixFold = [...body.querySelectorAll("details > summary")].some((s) => /^Matrix/.test(s.textContent.trim()));
    expectNew(inFold && modeHidden && kept && matrixFold && body.querySelectorAll("[data-a=centre]").length === 1, `the fold Nudge holds the step, the 8 move and turn buttons and the centre (${!!inFold}); Off / Move / Rotate are the rail's twins, not drawn (${modeHidden}); the fold stays open across a redraw (${kept}); the fold Matrix is there (${matrixFold})`);
    // the Touch layout keeps the 5.0c panel
    setSetting("layout", "touch");
    await settle();
    const touch5 = !body.querySelector(".dpc-nummore") && !body.querySelector("details[data-a=nudgefold]") && body.querySelectorAll("[data-a=bake]").length === 1 && getComputedStyle(body.querySelector("[data-a=bake]")).display !== "none";
    setSetting("layout", "mouse");
    await settle();
    expectNew(touch5 && !!body.querySelector(".dpc-nummore"), `Touch layout: the 5.0c Transform panel (no "⋯", no fold Nudge, Bake shown: ${touch5}); Mouse: style D again`);
    // Settings ▸ Layout mirrors the Show menu
    openSettings();
    await settle();
    const box = $("#dpcSetShow");
    const rows = box ? [...box.querySelectorAll("[data-dpc-show]")].map((b) => b.dataset.dpcShow) : [];
    const menuRows = [...new DOMParser().parseFromString(dpcShowMenuHtml(), "text/html").querySelectorAll("[data-dpc-show]")].map((b) => b.dataset.dpcShow);
    const pinned0 = dpcPinned("lm");
    box.querySelector('[data-dpc-show="card:lm"]').click();
    await settle();
    const toggled = dpcPinned("lm") === !pinned0 && box.querySelector('[data-dpc-show="card:lm"]').getAttribute("aria-checked") === String(!pinned0);
    box.querySelector('[data-dpc-show="card:lm"]').click();
    await settle();
    closeModal("settingsModal");
    await settle();
    expectNew(rows.length > 5 && rows.join(",") === menuRows.join(","), `Settings ▸ Layout lists the rows of the Show menu (${rows.join(", ")})`);
    expectNew(toggled && dpcPinned("lm") === pinned0, `a row in Settings pins and unpins like the Show menu (Landmarks ${pinned0} → ${!pinned0} → ${dpcPinned("lm")})`);
    // the column colour cards: pins kept by slot in marvin-layout
    dpcApplyPreset("minimal", "both");
    regUI.cardPins.clear();
    await settle();
    const cols = regColumnLayers();
    const B = cols[1];
    regToggleCardPin(B);
    await settle();
    const stored = JSON.parse(localStorage.getItem("marvin-layout") || "{}");
    const slotOk = JSON.stringify(stored.register && stored.register.cardSlots) === JSON.stringify([layerSlot(B)]);
    // as after a reload: the session's pins are gone, the stored slot pins the card of the volume in it again
    regUI.cardPins.clear();
    regUI.cardSlotsSeen.clear();
    regBuild(true);
    await settle();
    const restored = regUI.cardPins.has(B.id) && regCardPinned(B) && !!document.querySelector(`[data-reg-card="${B.id}"]`);
    regToggleCardPin(B);
    await settle();
    const stored2 = JSON.parse(localStorage.getItem("marvin-layout") || "{}");
    expectNew(slotOk && restored && stored2.register.cardSlots.length === 0 && !regCardPinned(B), `the pin of a column's colour card is kept by its slot (#${layerSlot(B)} stored ${slotOk}; pinned again after a reload ${restored}; unpinned and forgotten ${stored2.register.cardSlots.length === 0})`);
    setWorkspaceMode("display");
    await settle();
  }

  // ======================================================================================
  // Part 11 (step 11 of plan 5.6.9): the targets of plan 5.6.0 are limits. #v50dui=limits
  // Measured with textLoad() of tests_v50d.js (words and controls really on screen) at 1600 × 1056 with the
  // three volumes rA, rB, rC (as in WP0) in the preset Minimal: Display at most 130 words and 50 controls,
  // Register at most 160 words and 65 controls, the start screen at most 120 words. Each state also prints
  // where its words are (wordsByRegion), so a later change that adds words shows where it added them.
  const LIMITS = { start: 120, display: [130, 50], register: [160, 65] };
  // the regions of the page, in this order: a text node counts for the first region that holds it
  const REGIONS = ["#startScreen", "#topBar", "#toolStrip", "#leftBar", "#dpPopHost", "#dpPalette", "#dpHint", "#dpReadout", "#viewGrid", "#regGrid", "#editingFooter"];
  // the words of textLoad() per region: the same text nodes (the same visibility test, copied from
  // tests_v50d.js shownRect / elShown), so the sum equals textLoad().words (checked by the caller)
  function wordsByRegion() {
    const shownRect = (el) => {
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
    };
    const elShown = (el) => {
      const cs = getComputedStyle(el);
      return cs.display !== "none" && cs.visibility !== "hidden" && +cs.opacity !== 0 && el.getClientRects().length > 0 && !!shownRect(el);
    };
    const counts = {};
    const otherTexts = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const t = n.nodeValue.trim();
      const el = n.parentElement;
      if (!t || !el || ["SCRIPT", "STYLE", "OPTION", "TEMPLATE"].includes(el.tagName) || !elShown(el)) continue;
      const region = REGIONS.find((sel) => el.closest(sel)) || "other";
      counts[region] = (counts[region] || 0) + t.split(/\s+/).length;
      // the texts outside the named regions are listed too (the first 80 characters), so they can be found
      if (region === "other") otherTexts.push(t);
    }
    if (otherTexts.length) counts.otherTexts = otherTexts.join(" | ").slice(0, 80);
    return counts;
  }
  function limitLine(state, t) {
    loadLine(state, t);
    const by = wordsByRegion();
    const sum = Object.entries(by)
      .filter(([k]) => k !== "otherTexts")
      .reduce((a, [, v]) => a + v, 0);
    out(`TEXTLOAD ${state} by region: ${Object.entries(by).map(([k, v]) => `${k} ${v}`).join(", ")} (sum ${sum})`);
    expectNew(sum === t.words, `${state}: the words by region add up to the count of textLoad (${sum} = ${t.words})`);
    return sum;
  }
  async function limitsPart() {
    // the start screen: the page as it opens (the demo phantom behind it, start screen shown; see
    // startScreenWanted in js/20_ui50.js)
    if (shown($("#startScreen"))) {
      await settle();
      const t = textLoad();
      limitLine("start screen", t);
      expectNew(t.words <= LIMITS.start, `the start screen has at most ${LIMITS.start} words (${t.words}; 5.0c: 416, builder C: 256)`);
    } else out("TEXTLOAD start screen: not measured (it is closed; run #v50dui=limits on a fresh page)");
    await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    dpcApplyPreset("minimal", "both");
    pickTool("cross");
    for (const ws of ["display", "register"]) {
      setWorkspaceMode(ws);
      await settle();
      await settle();
      const t = textLoad();
      const sum = limitLine(`${ws === "display" ? "Display" : "Register"}, 3 volumes, preset Minimal`, t);
      const [maxW, maxC] = LIMITS[ws];
      expectNew(t.words <= maxW && t.controls <= maxC, `${ws === "display" ? "Display" : "Register"}, preset Minimal, 3 volumes: at most ${maxW} words and ${maxC} controls on screen (${t.words} words, ${t.controls} controls; region sum ${sum})`);
    }
    // rule 11 in the preset Everything (no word limit there, plan 5.6.0), both workspaces at 1600 × 1056
    dpcApplyPreset("everything", "both");
    for (const ws of ["display", "register"]) {
      setWorkspaceMode(ws);
      await settle();
      await settle();
      rule11(`${ws === "display" ? "Display" : "Register"}, preset Everything, ${innerWidth} × ${innerHeight}`);
      const t = textLoad();
      loadLine(`${ws === "display" ? "Display" : "Register"}, 3 volumes, preset Everything (no limit)`, t);
    }
    dpcApplyPreset("minimal", "both");
    setWorkspaceMode("display");
    await settle();
  }

  // v5.0d (stage D, builder E, part C): rule 11 in Register with the preset Minimal, the state of
  // shots50d/d_register_minimal_dark_1600x1000.png (three volumes and a label file; the tool the page picks for
  // Register). The readout pill at the window's bottom right lies over the Merged column there; it covered the
  // plane name "Coronal" of the Merged column and of the column before it (the Merged column's bottom letter
  // "I" stood just above the readout, 3 px away: the letters already moved past it). rule11Texts checks the
  // corner texts (now with the plane names, cornerTexts) and the orientation letters as drawn last
  // (letterCheck). The readout changes its width with what it lists, so the check runs again after the label file was hidden (its row leaves the readout, which
  // gets narrower) and shown again (wider): the plane names and the letters must follow the readout.
  // MARVIN 1.2: in the Mouse layout the views end above a bottom strip that holds
  // the readout, the hint and the status box (css/ui50.css, --dpc-foot-h), so the readout no longer lies over the
  // Merged column; it lies in the strip below it. The setup line below states that; the corner-text and letter
  // checks stay as they were.
  //   #v50dui=regfoot   this part alone (also part of the whole suite and of #v50dui=rule11)
  async function regFootPart() {
    await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    await openFiles([{ file: await td("mov_labels.lut.txt"), role: "lut" }, { file: await td("mov_labels.nii.gz"), role: "labels" }], { replace: false });
    dpcApplyPreset("minimal", "both");
    setWorkspaceMode("register");
    await settle();
    await settle();
    const size = `${innerWidth} × ${innerHeight}${innerWidth < 1100 ? ", XL text" : ""}`;
    // the state this part is about: the readout is drawn under the Merged column (a plain check: it describes
    // the state). Until 1.1 it lay over the Merged column; since 1.2 ("B strip") it lies in the bottom strip,
    // below the column and not on it.
    const merged = $("#regCols .dp-reg-merged");
    const ro1 = rect($("#dpReadout"));
    expect(shown($("#dpReadout")) && !!merged && !meets(ro1, rect(merged)) && ro1.top >= rect(merged).bottom - 0.5, `Register, preset Minimal, ${size}: the readout (${fmtR(ro1)}) lies in the bottom strip, below the Merged column (${merged ? fmtR(rect(merged)) : "none"}), not on it`);
    // The letter lines of this part passed on the page before part C (the letters already moved past the
    // readout, step 8 of WP6), so they carry no mark (lettersNew false); the corner-text lines are new.
    rule11Texts(`Register, preset Minimal, 3 volumes and a label file, ${size}`, false);
    // the label file's eye on its chip (the same click as in canvasPart): hidden, its row leaves the readout
    const lab = layers.find((L) => L.kind === "labels");
    const eye = lab ? $(`#dpChips [data-dpc-chip="${lab.id}"] .dpc-chip-eye`) : null;
    if (eye) eye.click();
    await settle();
    await settle();
    const ro2 = rect($("#dpReadout"));
    rule11Texts(`Register, preset Minimal, the label file hidden (readout ${Math.round(ro1.width)} → ${Math.round(ro2.width)} px wide), ${size}`, false);
    // shown again: the readout gets its label row back and is as wide as at the start (the chips are drawn
    // again after a change, so the eye is looked up again: the old element is no longer in the page)
    const eye2 = lab ? $(`#dpChips [data-dpc-chip="${lab.id}"] .dpc-chip-eye`) : null;
    if (eye2) eye2.click();
    await settle();
    await settle();
    const ro3 = rect($("#dpReadout"));
    rule11Texts(`Register, preset Minimal, the label file shown again (readout ${Math.round(ro2.width)} → ${Math.round(ro3.width)} px wide), ${size}`, false);
    // (a plain check, it describes the test, not the page) the readout did change its width both times
    expect(!!eye && !!eye2 && ro2.width < ro1.width - 8 && ro3.width > ro2.width + 8, `Register, preset Minimal, ${size}: hiding and showing the label file changed the readout's width (${Math.round(ro1.width)} → ${Math.round(ro2.width)} → ${Math.round(ro3.width)} px)`);
    setWorkspaceMode("display");
    await settle();
  }

  // rule 11 at this window size (the run lines with SIZE=1180,963 and SIZE=1024,911 at XL text)
  async function rule11Part() {
    if (innerWidth < 1100) setSetting("textSize", "XL");
    await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    dpcApplyPreset("everything", "both");
    await settle();
    // (step 10) the rail's key badges are drawn in a window narrower than 1280 px too (a 5.0c rule "icons only
    // below 1280 px" hid every span of a tool button, the badges with them)
    const drawnBadges = $$("#toolStrip .dpc-kbadge").filter((b) => shown(b)).length;
    expectNew(drawnBadges > 3, `${innerWidth} × ${innerHeight}: the rail's key badges are drawn (${drawnBadges} of ${$$("#toolStrip .dpc-kbadge").length})`);
    for (const ws of ["display", "register"]) {
      setWorkspaceMode(ws);
      await settle();
      await settle();
      rule11(`${ws === "display" ? "Display" : "Register"}, preset Everything, ${innerWidth} × ${innerHeight}${innerWidth < 1100 ? ", XL text" : ""}`);
      // (step 7, plan 5.6.5 "narrow columns") Everything pins every column's colour card: no card is wider
      // than its column, and nothing inside a card is cut (its rows wrap)
      if (ws === "register") {
        const cards = $$("[data-reg-card]");
        const bad = cards.filter((c) => c.scrollWidth > c.clientWidth + 1 || rect(c).right > rect(c.closest(".dp-reg-col")).right + 0.5).map((c) => `${c.dataset.regCard}: ${c.scrollWidth} > ${c.clientWidth}`);
        expectNew(cards.length === regColumnLayers().length && !bad.length, `Register, preset Everything, ${innerWidth} × ${innerHeight}: every column has its colour card pinned (${cards.length} of ${regColumnLayers().length}) and none is wider than its column (${bad.join("; ") || "none"})`);
      }
      // (step 7) nothing in a pinned card of the dock runs out of the card's right edge (the Numbers card's
      // slider rows did in the 260 px dock at 1180 × 820). Each card names its first element that does.
      const dockCards = $$("#leftBar .dp-sec").filter((s) => shown(s) && !s.classList.contains("dpc-unpinned"));
      const outside = [];
      for (const s of dockCards) {
        const right = rect(s).right;
        for (const el of s.querySelectorAll("*")) {
          const r = rect(el);
          if (r.width > 0 && r.right > right + 1 && shown(el)) {
            // the element's tag, its classes and the start of its text, so a fail says which row it is
            const cls = (el.getAttribute("class") || "").trim().replace(/\s+/g, ".");
            const words = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 30);
            outside.push(`${s.id}: ${el.tagName.toLowerCase()}${cls ? "." + cls : ""} "${words}" ends at ${r.right.toFixed(1)} > ${right.toFixed(1)}`);
            break;
          }
        }
      }
      expectNew(dockCards.length > 0 && !outside.length, `${ws === "display" ? "Display" : "Register"}, preset Everything, ${innerWidth} × ${innerHeight}: nothing in the ${dockCards.length} pinned cards of the dock runs out of its card (${outside.join("; ") || "none"})`);
    }
    setWorkspaceMode("display");
    await settle();
    // (part C) Register with the preset Minimal at this window size: the readout under the Merged column (over it
    // until 1.1; in the bottom strip since 1.2) and the corner texts beside it
    await regFootPart();
  }

  // ======================================================================================
  // Part 7 (step 7, plan 5.6.4, 5.6.5, 5.6.8): Register in style D. #v50dui=reg
  // T and M in the column heads, the colour line, the column colour cards (open, pinned, two at once, the
  // label line, Auto, the histogram drag), the Merged select, the rail's Rows / Link, "Save ▾", the
  // Landmarks and Numbers cards, and the time of the per-volume histogram.
  // the pictures of each Register column (a hash of its views' pixels), keyed by the column's space id
  async function colPics() {
    for (const v of regViews()) v.baseDirty = true;
    scheduleRender();
    await settle();
    const m = new Map();
    for (const v of regViews()) {
      let h = m.has(v.space.id) ? m.get(v.space.id) : 2166136261 >>> 0;
      const px = v.img32 || [];
      for (let n = 0; n < px.length; n++) h = Math.imul(h ^ px[n], 16777619) >>> 0;
      m.set(v.space.id, h);
    }
    return m;
  }
  const changedCols = (a, b) => [...b.keys()].filter((k) => a.get(k) !== b.get(k));
  const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));
  async function regPart() {
    const [A, B, C] = await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    await openFiles([{ file: await td("mov_labels.lut.txt"), role: "lut" }, { file: await td("mov_labels.nii.gz"), role: "labels" }], { replace: false });
    dpcApplyPreset("minimal", "both");
    setWorkspaceMode("register");
    regBuild(true);
    await settle();
    await settle();
    // MARVIN 1.3: label files now get their own dedicated column beside their host,
    // while T/M buttons and intensity colour cards belong strictly to the intensity volume columns (regVolumes()).
    const head = (L) => $(`[data-reg-col="${regSpaceOf(L).id}"] .dp-reg-head`);
    const cols = regVolumes();

    // ---- T and M (5.6.4)
    const tmShown = cols.every((L) => shown(head(L).querySelector(`[data-reg-t="${L.id}"]`)) && shown(head(L).querySelector(`[data-reg-m="${L.id}"]`)));
    const badge = $(".dp-reg-badge");
    expectNew(cols.length === 3 && tmShown && badge && !shown(badge), `Register heads: T and M after the name of every volume column (${tmShown}); the 5.0c TARGET badge is kept in the page but not shown (${!!badge})`);
    const order0 = regVolumes().map((L) => L.id).join(",");
    const tRes = [];
    for (const L of cols) {
      $(`[data-reg-t="${L.id}"]`).click();
      await settle();
      const lit = $$(".dpc-t.dpc-on");
      tRes.push(regTarget() === L && lit.length === 1 && lit[0].dataset.regT === String(L.id) && regVolumes().map((x) => x.id).join(",") === order0);
    }
    expectNew(tRes.every(Boolean), `T on each column makes it the target, only its T is lit, the columns keep their order (${tRes.join(",")})`);
    regSetTarget(A);
    await settle();
    const mRes = [];
    for (const L of [B, C]) {
      $(`[data-reg-m="${L.id}"]`).click();
      await settle();
      const sub = $(".dp-reg-merged .dp-reg-sub");
      const lit = $$(".dpc-m.dpc-on");
      mRes.push(regMoving() === L && lit.length === 1 && lit[0].dataset.regM === String(L.id) && !!sub && sub.textContent.includes(`#${layerSlot(L)}`) && alignUI.layer === L);
    }
    expectNew(mRes.every(Boolean), `M on each other column makes it the moving volume: its M is lit, Merged's head names it, the Transform panel is its own (${mRes.join(",")})`);
    // T on the moving column: the two swap
    $(`[data-reg-t="${C.id}"]`).click();
    await settle();
    const swapped = regTarget() === C && regMoving() === A;
    // M on the target: refused with a toast
    const toasts = [];
    const realToast = window.showToast;
    window.showToast = (msg, ...rest) => {
      toasts.push(String(msg));
      return realToast(msg, ...rest);
    };
    $(`[data-reg-m="${C.id}"]`).click();
    await settle();
    window.showToast = realToast;
    const refused = regTarget() === C && regMoving() === A && toasts.some((s) => /is the target/.test(s));
    expectNew(swapped && refused, `T on the moving column swaps target and moving (${swapped}); M on the target is refused with a toast (${refused}: ${toasts.join(" | ")})`);
    regSetTarget(A);
    regSetMoving(B);
    await settle();

    // ---- the colour line (5.6.5 closed)
    const cb = $(`[data-reg-cbar="${B.id}"]`);
    const parts = ["[data-reg-lut]", "[data-reg-lo]", "canvas", "[data-reg-hi]", ".dpc-chev"].map((s) => cb.querySelector(s));
    const xs = parts.map((p) => (p ? rect(p).left : NaN));
    const mid = (r) => r.top + r.height / 2;
    const inLine = parts.every((p) => p && shown(p) && Math.abs(mid(rect(p)) - mid(rect(cb))) < 6) && xs.every((x, n) => n === 0 || x > xs[n - 1]);
    const dB = layerDisp(B);
    const texts = parts[0].textContent === (LUT_NAMES[dB.lutName] || dB.lutName) && parts[1].textContent === layerRealText(B, dB.lutMin) && parts[3].textContent === layerRealText(B, dB.lutMax);
    expectNew(inLine && texts, `The colour line of #2: colour map name, minimum, bar, maximum, chevron, left to right on one line (${inLine}), with #2's numbers (${texts}: "${cb.textContent.trim()}")`);

    // ---- the floating colour card (5.6.5 open): under the head, at least 284 px wide, acts on #2 only
    cb.click();
    await settle();
    let pop = $("#regPop");
    const popOk = !!pop && pop.matches(".dpc-cpop") && rect(pop).width >= 283.5 && rect(pop).top >= rect(cb).bottom - 1 && !!pop.querySelector("[data-pop-hist]") && !!pop.querySelector("[data-card-all='percentiles']") && !!pop.querySelector("[data-pop-auto]");
    expectNew(popOk, `A click on the colour line opens #2's colour card under its head (${pop ? fmtR(rect(pop)) : "none"}, at least 284 px wide), with the histogram, Auto and "Use for all"`);
    const pics0 = await colPics();
    const others0 = JSON.stringify([A, C].map(coloursOf));
    const maxInp = pop.querySelector("[data-pop-max]");
    maxInp.value = String(B.realRange[0] + 0.6 * (B.realRange[1] - B.realRange[0]));
    fire(maxInp, "change");
    await settle();
    const pics1 = await colPics();
    const ch = changedCols(pics0, pics1);
    const spB = regSpaceOf(B).id;
    const spM = regMergedSpace().id;
    const onlyB = Math.abs(layerDisp(B).lutMax - 600) < 1e-6 && ch.includes(spB) && ch.includes(spM) && ch.every((k) => k === spB || k === spM) && JSON.stringify([A, C].map(coloursOf)) === others0 && cb.querySelector("[data-reg-hi]").textContent === layerRealText(B, layerDisp(B).lutMax);
    expectNew(onlyB, `The maximum typed in #2's card (file units) changes #2's column, Merged (#2 is the moving volume) and #2's colour line, nothing else (changed: ${ch.join(", ")})`);
    // Auto 2–98 %: the values at 2 % and 98 % of #2's voxels above background (computed here from the voxels)
    pop.querySelector("[data-pop-auto]").click();
    await settle();
    const sB = sortedDisplayValues(B);
    const wantLo = valueAtFraction(sB, 0.02);
    const wantHi = valueAtFraction(sB, 0.98);
    const autoOk = Math.abs(layerDisp(B).lutMin - wantLo) <= 1.01 && Math.abs(layerDisp(B).lutMax - wantHi) <= 1.01;
    expectNew(autoOk, `Auto 2–98 % in #2's card: minimum ${layerDisp(B).lutMin} (voxels: ${wantLo.toFixed(2)}), maximum ${layerDisp(B).lutMax} (voxels: ${wantHi.toFixed(2)}), within one bin`);
    // drag on the histogram: the nearer limit follows the pointer
    pop = $("#regPop");
    const hc = pop.querySelector("[data-pop-hist]");
    const hr = rect(hc);
    const px = hr.left + 0.95 * hr.width;
    hc.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: px, clientY: hr.top + 4, pointerId: 7 }));
    hc.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: px, clientY: hr.top + 4, pointerId: 7 }));
    await settle();
    const dragOk = Math.abs(layerDisp(B).lutMax - 950) < 2 && Math.abs(layerDisp(B).lutMin - wantLo) <= 1.01;
    // Escape closes the card
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();
    expectNew(dragOk && !$("#regPop"), `A press at 95 % of the histogram moves the maximum there (${layerDisp(B).lutMax.toFixed(1)} of 1000), the minimum stays; Escape closes the card (${!$("#regPop")})`);

    // ---- pinned cards (5.6.5 pinned): "Colour per column" in the Show menu
    const cellOf = (L) => $(`[data-reg-col="${regSpaceOf(L).id}"] .dp-reg-cell`);
    const cellH0 = rect(cellOf(B)).height;
    dpcToggleShowMenu(true);
    $('[data-dpc-show="columnColour"]').click();
    dpcToggleShowMenu(false);
    await settle();
    await settle();
    const cards = $$("[data-reg-card]");
    const inHeads = cards.length === 3 && cards.every((c) => c.classList.contains("dpc-in") && !!c.closest(".dp-reg-head"));
    const under = regVolumes().every((L) => rect(cellOf(L)).top >= rect(head(L)).bottom - 0.5 && rect(head(L)).bottom >= rect(head(L).querySelector("[data-reg-card]")).bottom - 0.5);
    const smaller = rect(cellOf(B)).height < cellH0 - 10;
    expectNew(inHeads && under && smaller, `Colour per column: a card in every head (${cards.length}); the pictures start under the cards (${under}) and get smaller (${cellH0.toFixed(0)} → ${rect(cellOf(B)).height.toFixed(0)} px)`);
    // two cards at once: each acts on its own volume
    const invB0 = !!layerDisp(B).lutInvert;
    const nameB0 = layerDisp(B).lutName;
    const invA0 = !!layerDisp(A).lutInvert;
    const colC0 = JSON.stringify(coloursOf(C));
    const selA = $(`[data-reg-card="${A.id}"] [data-pop-lut]`);
    selA.value = "hot";
    fire(selA, "change");
    $(`[data-reg-card="${B.id}"] [data-pop-inv]`).click();
    await settle();
    const twoOk = layerDisp(A).lutName === "hot" && !!layerDisp(A).lutInvert === invA0 && !!layerDisp(B).lutInvert === !invB0 && layerDisp(B).lutName === nameB0 && JSON.stringify(coloursOf(C)) === colC0 && $(`[data-reg-lut="${A.id}"]`).textContent === LUT_NAMES.hot;
    expectNew(twoOk, `Two pinned cards at once: #1's colour map (hot) and #2's invert each change their own volume only, #3 unchanged, #1's colour line says ${$(`[data-reg-lut="${A.id}"]`).textContent}`);
    // the label line of the card of the label file's volume (WP1b): eye and opacity
    const lab = layers.find((L) => L.kind === "labels");
    const host = labelHost(lab);
    let line = host ? $(`[data-reg-card="${host.id}"] [data-card-lab="${lab.id}"]`) : null;
    const lineOnlyThere = regVolumes().filter((L) => L !== host).every((L) => !$(`[data-reg-card="${L.id}"] [data-card-lab]`));
    const vis0 = lab.visible;
    if (line) line.querySelector("[data-card-labeye]").click();
    await settle();
    const eyeOk = lab.visible === !vis0;
    if (eyeOk) setLayerVisible(lab, vis0);
    await settle();
    line = host ? $(`[data-reg-card="${host.id}"] [data-card-lab="${lab.id}"]`) : null;
    const opa = line ? line.querySelector("[data-card-labopa]") : null;
    if (opa) {
      opa.value = "40";
      fire(opa, "input");
    }
    const opaOk = Math.abs(lab.opacity - 0.4) < 1e-9;
    expectNew(!!line && lineOnlyThere && eyeOk && opaOk, `The card of #${host ? layerSlot(host) : "?"} (the label file's volume) has the label line, the other cards none (${lineOnlyThere}); its eye (${eyeOk}) and opacity (${opaOk}) act on the label file`);
    // its own pin: unpinning one card turns "Colour per column" off and keeps the other cards
    $(`[data-reg-card="${A.id}"] [data-card-pin]`).click();
    await settle();
    expectNew(!dpcLayout.register.columnColour && !$(`[data-reg-card="${A.id}"]`) && !!$(`[data-reg-card="${B.id}"]`) && !!$(`[data-reg-card="${C.id}"]`), `The pin of #1's card unpins it alone; "Colour per column" goes off, #2 and #3 keep theirs`);
    dpcApplyPreset("minimal", "both");
    regUI.cardPins.clear();
    regColumnColourChanged();
    await settle();

    // ---- Merged head: one select for the mode (the 5.0c buttons are kept, not shown)
    const ms = $("[data-reg-modesel]");
    ms.value = "checker";
    fire(ms, "change");
    await settle();
    const modeOk = shown(ms) && regUI.merged === "checker" && $('[data-reg-mode="checker"]').classList.contains("dp-on") && !shown($(".dp-reg-mode"));
    regSetMergedMode("blend");
    await settle();
    expectNew(modeOk && $("[data-reg-modesel]").value === "blend", `Merged head: the mode select sets the mode (checker), follows a change made elsewhere (blend); the 5.0c mode buttons stay in the page, not shown`);

    // ---- the rail's Register group: Rows and Link open the Register bar as a pop-over
    const bar = $("#regBar");
    const barHidden = !shown(bar);
    $("#dpcRegRows").click();
    await settle();
    const rp = $("#dpcRegPop");
    const rowsOk = !rp.classList.contains("hidden") && rp.contains(bar) && shown($("[data-reg-rows]")) && shown($("[data-reg-prof]")) && !shown($("[data-reg-linkcross]"));
    const prof = $("[data-reg-prof]");
    prof.checked = true;
    fire(prof, "change");
    await settle();
    const profOk = regUI.profileRow === true && !!$("[data-reg-prof]") && rp.contains($("#regBar"));
    $("[data-reg-prof]").checked = false;
    fire($("[data-reg-prof]"), "change");
    await settle();
    $("#dpcRegLink").click();
    await settle();
    const linkOk = rp.dataset.part === "link" && shown($("[data-reg-linkzoom]")) && shown($("[data-reg-linkcross]")) && !shown($("[data-reg-rows]"));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();
    const backOk = rp.classList.contains("hidden") && $("#regGrid").firstElementChild === $("#regBar") && !shown($("#regBar"));
    expectNew(barHidden && rowsOk && profOk && linkOk && backOk && regUI.profileRow === false, `Rail ▸ Rows shows rows, order and the profile row (${rowsOk}; a change there works: ${profOk}), Link the crosshair and zoom links (${linkOk}); the bar is not shown above the columns (${barHidden}) and goes back there on Escape (${backOk})`);

    // ---- "Save ▾" in the top bar (Register): every item is a button of the Transform panel
    const sb = $("#dpcSaveBtn");
    const sbShown = shown(sb);
    const xfmBtn = $('#alignPanelBody [data-a="save"][data-v="xfm"]');
    let clicked = 0;
    if (xfmBtn)
      xfmBtn.addEventListener(
        "click",
        (e) => {
          clicked++;
          e.stopImmediatePropagation(); // the test does not download a file
        },
        { capture: true, once: true },
      );
    sb.click();
    await settle();
    const items = $$("#ctxMenu [role=menuitem]");
    const txt = items.map((b) => b.textContent);
    const allThere = Object.values(XFM_FORMATS).every((f) => txt.some((t) => t.includes(`Save transform as ${f.label}`))) && txt.some((t) => /Save moved volume/.test(t)) && txt.some((t) => /Resample & save/.test(t)) && txt.some((t) => /Apply the same transform to/.test(t));
    const xfmItem = items.find((b) => b.textContent.includes(`Save transform as ${XFM_FORMATS.xfm.label}`));
    if (xfmItem) xfmItem.click();
    await settle();
    const exportsHidden = !!xfmBtn && !shown(xfmBtn) && !shown($('#alignPanelBody [data-a="savemoved"]'));
    expectNew(sbShown && allThere && clicked === 1 && exportsHidden, `Save ▾ (shown: ${sbShown}) lists the four transform formats, Save moved volume, Resample & save, Apply the same transform to (${allThere}); its .xfm item clicks the Transform panel's button (${clicked}); the panel's own export buttons are not shown in style D (${exportsHidden})`);
    if (typeof closeCtxMenu === "function") closeCtxMenu();

    // ---- the Landmarks card (WP4 type menu) and the Numbers card
    dpcSetPin("lm", true);
    dpcSetPin("xfm", true);
    await settle();
    const kind = $('#sec_lm select[data-lm="kind"]');
    const xfmHead = $("#sec_xfm > .dp-sec-head");
    const numbersOk = !!xfmHead && [...xfmHead.querySelectorAll("span")].some((s) => s.textContent === "Numbers" && shown(s)) && [...xfmHead.querySelectorAll("span")].every((s) => s.textContent !== "Transform" || !shown(s));
    expectNew(!!kind && shown(kind) && numbersOk, `Pinned Landmarks card shows the transform type menu of WP4 (${!!kind && shown(kind)}); the Transform card is called Numbers in style D (${numbersOk})`);
    dpcApplyPreset("minimal", "both");
    await settle();
    // ---- in Display the Save button is not shown; in Touch the heads keep the 5.0c look
    setWorkspaceMode("display");
    await settle();
    const saveGone = !shown($("#dpcSaveBtn"));
    setWorkspaceMode("register");
    setSetting("layout", "touch");
    await settle();
    await settle();
    const touchOk = shown($(".dp-reg-badge")) && !$$("[data-reg-t]").some(shown) && shown($("#regBar"));
    setSetting("layout", "mouse");
    await settle();
    await settle();
    expectNew(saveGone && touchOk, `Save ▾ is not shown in Display (${saveGone}); the Touch layout keeps the TARGET badge and the Register bar, without T / M (${touchOk})`);

    // ---- the per-volume histogram: time for the largest test volume and for a 256³ float volume
    const vols = layers.filter((L) => L.kind === "volume").sort((a, b) => b.data.length - a.data.length);
    const big = vols[0];
    delete big.dpcHist;
    let t0 = performance.now();
    dpcFineHist(big);
    const tBig = performance.now() - t0;
    t0 = performance.now();
    dpcFineHist(big);
    const tCached = performance.now() - t0;
    const f = new Float32Array(256 * 256 * 256);
    for (let n = 0; n < f.length; n++) f[n] = (n % 997) * 1.0;
    const fake = { data: f, scale: 1 };
    t0 = performance.now();
    dpcFineHist(fake);
    const t256 = performance.now() - t0;
    out(`TIME v50dui reg: histogram of ${big.name} (${big.data.length} voxels, ${big.data.constructor.name}) ${tBig.toFixed(1)} ms; again (kept) ${tCached.toFixed(3)} ms; 256³ float (16,777,216 voxels) ${t256.toFixed(1)} ms`);
    expectNew(tCached < 1 && t256 < 3000, `Per-volume histogram: kept after the first time (${tCached.toFixed(3)} ms); a 256³ float volume takes ${t256.toFixed(0)} ms (limit 3 s)`);
    setWorkspaceMode("display");
    await settle();
  }

  // The time of the per-volume histogram (dpcFineHist) for the largest test volume, big500.nii.gz, and for a
  // 256³ float volume made here (plan 5.6.5). #v50dui=histtime, not part of
  // the default list (opening big500 takes long).
  async function histTimePart() {
    const [big] = await openVols(["big500.nii.gz"]);
    await settle();
    delete big.dpcHist;
    let t0 = performance.now();
    dpcFineHist(big);
    const tBig = performance.now() - t0;
    t0 = performance.now();
    dpcFineHist(big);
    const tKept = performance.now() - t0;
    const f = new Float32Array(256 * 256 * 256);
    for (let n = 0; n < f.length; n++) f[n] = (n % 997) * 1.0;
    t0 = performance.now();
    dpcFineHist({ data: f, scale: 1 });
    const t256 = performance.now() - t0;
    out(`TIME v50dui histtime: ${big.name} (${big.dims ? big.dims.join(" × ") : "?"}, ${big.data.length} voxels, ${big.data.constructor.name}) ${tBig.toFixed(1)} ms; kept ${tKept.toFixed(3)} ms; 256³ float ${t256.toFixed(1)} ms`);
    expectNew(tKept < 1 && tBig < 5000 && t256 < 3000, `Per-volume histogram: ${big.name} ${tBig.toFixed(0)} ms, 256³ float ${t256.toFixed(0)} ms, kept afterwards (${tKept.toFixed(3)} ms)`);
  }

  // ======================================================================================
  // Screenshot states (no checks). #v50dui=shot,<what>[,<theme>]
  //   parts,<theme>   a sheet of the shared parts of step 2 (chips, buttons with key badges, a card, T / M, the
  //                   colour line, the Show menu) over the start screen, in the theme dark | light | dim | contrast
  //   display,<preset>[,<theme>]    Display with rA, rB, rC and the label file mov_labels, preset minimal | everything
  //   register,<preset>[,<theme>]   the same in Register
  //   register,card / register,rows   Register, Minimal, with #2's colour card / the rail's Rows pop-over open
  async function partsSheet() {
    const sheet = document.createElement("div");
    sheet.id = "dpcPartsSheet";
    sheet.className = "dpc-float";
    sheet.style.cssText = "position:fixed;left:40px;top:40px;width:640px;padding:16px;display:flex;flex-direction:column;gap:14px;z-index:9999";
    sheet.innerHTML = `
      <div style="display:flex;gap:8px;align-items:center">
        <div class="dpc-seg"><button class="dpc-on">Display</button><button>Register</button></div>
        <span class="dpc-vsep"></span>
        <button class="dpc-chip dpc-on"><span class="dpc-chip-eye">👁</span><span class="dpc-fn">#1</span><span class="dpc-chip-name">rA.nii.gz</span></button>
        <button class="dpc-chip"><span class="dpc-chip-eye">👁</span><span class="dpc-dot" style="background:#e5484d"></span><span class="dpc-fn">#2</span><span class="dpc-chip-name">labels.mnc</span></button>
        <button class="dpc-tb dpc-primary">Save</button>
      </div>
      <div style="display:flex;gap:6px;align-items:center">
        <button class="dpc-ib dpc-on">✛<span class="dpc-kbadge">C</span></button>
        <button class="dpc-ib">✋<span class="dpc-kbadge">H</span></button>
        <button class="dpc-ib">📏<span class="dpc-kbadge">M</span></button>
        <button class="dpc-tb">Undo</button>
        <div class="dpc-tm"><button class="dpc-t dpc-on">T</button><button class="dpc-m">M</button></div>
        <div class="dpc-tm"><button class="dpc-t">T</button><button class="dpc-m dpc-on">M</button></div>
      </div>
      <div style="display:flex;gap:14px;align-items:flex-start">
        <div class="dpc-float dpc-card" style="width:280px">
          <div class="dpc-card-head">Colour <span class="dpc-card-sub">rA.nii.gz</span><span class="dpc-pin dpc-on">📌</span></div>
          <div class="dpc-cmini"><span class="dpc-lut">Gray</span><span>0</span><span class="dpc-cbar" style="background:linear-gradient(90deg,#000,#fff)"></span><span>255</span></div>
          <div class="dpc-hist"></div>
          <div class="dpc-useall">Use these colours for all volumes<div class="dpc-seg dpc-sm"><button>Same numbers</button><button>Same percentiles</button></div></div>
          <div class="dpc-readout"><span class="dpc-k">rA.nii.gz</span><span class="dpc-v">123.4</span><span class="dpc-x">12 40 33</span><span class="dpc-k">labels.mnc</span><span class="dpc-v">4 Hippocampus</span><span class="dpc-x">12 40 33</span></div>
        </div>
        <div class="dpc-float dpc-showmenu">
          <div class="dpc-menu-title">Show</div>
          <button class="dpc-chkrow" aria-checked="true"><span class="dpc-chk"></span>Files<span class="dpc-faint">pinned</span></button>
          <button class="dpc-chkrow" aria-checked="false"><span class="dpc-chk"></span>Colour</button>
          <button class="dpc-chkrow" aria-checked="true"><span class="dpc-chk"></span>At the crosshair</button>
          <div class="dpc-labline"><span class="dpc-dot" style="background:#30a46c"></span><span class="dpc-fn">#3</span><span class="dpc-nm">mov_labels.nii.gz</span></div>
          <select class="dpc-field"><option>Gray</option></select>
        </div>
      </div>`;
    document.body.appendChild(sheet);
    await settle();
  }
  // display | register, <preset> (minimal | everything), [theme]: rA, rB, rC and the label file mov_labels
  async function workspaceShot(ws, preset) {
    await openVols(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]);
    await openFiles([{ file: await td("mov_labels.lut.txt"), role: "lut" }, { file: await td("mov_labels.nii.gz"), role: "labels" }], { replace: false });
    await settle();
    setWorkspaceMode(ws);
    dpcApplyPreset(preset === "everything" ? "everything" : "minimal");
    await settle();
    await settle();
    // (step 7) register,card: Minimal with the colour card of #2 (rB) open; register,rows: with the rail's
    // Rows pop-over open
    if (ws === "register" && preset === "card") {
      const B = layers.find((L) => L.name === "rB.nii.gz");
      const cb = B ? $(`[data-reg-cbar="${B.id}"]`) : null;
      if (cb) cb.click();
      await settle();
    }
    if (ws === "register" && preset === "rows") {
      $("#dpcRegRows").click();
      await settle();
    }
    // (steps 9 and 10) display,help: Minimal with Help > What is what open; display,drawer: Everything with the
    // drawer open (a window below 1,000 px); register,numbers: Everything with the Numbers card's "⋯" and
    // fold Nudge open
    if (preset === "help") {
      openHelp("whatis");
      await settle();
    }
    if (preset === "drawer") {
      dpcApplyPreset("everything");
      await settle();
      dpcSetDrawer(true);
      await settle();
    }
    if (ws === "register" && preset === "numbers") {
      dpcApplyPreset("everything");
      await settle();
      const more = document.querySelector("#alignPanelBody .dpc-nummore");
      if (more) more.open = true;
      const fold = document.querySelector("#alignPanelBody details[data-a=nudgefold]");
      if (fold) fold.open = true;
      const sec = $("#sec_xfm");
      if (sec && sec.scrollIntoView) sec.scrollIntoView({ block: "start" });
      await settle();
    }
  }
  // #v50dui=shot,<what>,<preset or theme>,<theme>,<text size>: what = parts | display | register | start
  async function shotState(rest) {
    const [what, a, theme, size] = rest;
    if (what === "parts" && a) setSetting("theme", a);
    if (theme) setSetting("theme", theme);
    // (steps 10 and 11) a text size for the XL screenshots
    if (size) setSetting("textSize", size);
    await frame();
    if (what === "parts") return partsSheet();
    // (step 9) the start screen as the page opens (the demo phantom behind it)
    if (what === "start") return settle();
    if (what === "display" || what === "register") return workspaceShot(what, a);
  }

  // ======================================================================================
  T.v50dui = async (arg) => {
    stubDialogs();
    dpSettings.viewGrid = "auto"; // the 5.0 default (the runner sets the 4.6 values for the older suites)
    regUI.layout = "columns";
    const args = String(arg || "").split(",");
    if (args[0] === "shot") return shotState(args.slice(1));
    if (arg === "inv") return inventoryPart();
    if (arg === "theme") return themePart();
    if (arg === "canvas") return canvasPart();
    if (arg === "rail") return railPart();
    if (arg === "dock") return dockPart();
    if (arg === "cards") return cardsPart();
    if (arg === "heads") return headsPart();
    if (arg === "limits") return limitsPart();
    if (arg === "foot") return footPart();
    if (arg === "drawer") return drawerPart();
    if (arg === "ipad") return ipadPart();
    if (arg === "extras") return extrasPart();
    if (arg === "rule11") return rule11Part();
    if (arg === "regfoot") return regFootPart();
    if (arg === "reg") return regPart();
    if (arg === "histtime") return histTimePart();
    await inventoryPart();
    await themePart();
    await canvasPart();
    await railPart();
    await dockPart();
    await cardsPart();
    await regPart();
    await headsPart();
    await footPart();
    await regFootPart();
  };
})();
