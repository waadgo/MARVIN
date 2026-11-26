// v4.5 tests
//   #v45        a new segmentation on a real scan starts with numbered labels (Label 1 … Label 6, the
//               example colours, no anatomical names) unless the label table was changed or a colour
//               table came with the file; the demo keeps its example names; X switches between the
//               brush and the eraser
(function () {
  const T = window.V4TESTS;
  const H = () => window.__T;
  const out = (s) => H().out(s);
  const expect = (c, w) => H().expect(c, w);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const toastText = () => document.getElementById("toastBanner").textContent;
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  async function td(name) {
    const r = await fetch(`/td/${encodeURIComponent(name)}`);
    if (!r.ok) throw new Error(`fetch ${name}: ${r.status}`);
    return new File([await r.blob()], name);
  }
  const names = () =>
    [...labelTable.values()]
      .filter((d) => d.id > 0)
      .sort((a, b) => a.id - b.id)
      .map((d) => d.name);
  const keyX = (target = window, o = {}) => {
    const e = new KeyboardEvent("keydown", { key: "x", code: "KeyX", bubbles: true, cancelable: true, ...o });
    target.dispatchEvent(e);
    return e;
  };
  async function create(o = {}) {
    Object.assign(newSegUI, { nameTouched: true, format: "nii.gz", autosave: 10, where: "browser", ...o });
    await createSegmentationFromDialog();
    await sleep(300);
    return History.project;
  }
  const lutSelect = () => document.querySelector('#newSegModal [data-ns="lut"]');

  T.v45 = async () => {
    window.confirm = () => true;
    window.prompt = () => "";
    window.downloadBlob = () => {};
    expect(/^\d+\.\d+( stage [A-Z])? \(\d{4}-\d\d-\d\d\)$/.test(APP_VERSION) && (parseFloat(APP_VERSION) >= 4.5 || /^MARVIN v/.test(document.title)), `APP_VERSION is 4.5 or later (${APP_VERSION})`); // MARVIN 1.0: every MARVIN version (1.0 on) comes after DisplayPad 5.0d
    const badge = document.querySelector(".dp-copy");
    const bt = badge && badge.parentElement.textContent.replace(/\s+/g, " ").trim();
    expect(bt === `v${APP_VERSION.split(" ")[0]} · © 2026 Walter Adame Gonzalez`, `version badge: "${bt}"`);

    // ---------------- the demo keeps its example names ----------------
    expect(isDemo && names()[0] === "L-Hippocampus" && isExampleLabelTable(), `demo volume: example names (${names().join(", ")})`);
    expect(
      NEUTRAL_LABELS.length === DEFAULT_LABELS.length && NEUTRAL_LABELS.every(([id, n, s, c], i) => id === DEFAULT_LABELS[i][0] && n === `Label ${id}` && s === `L${id}` && c === DEFAULT_LABELS[i][3]),
      `numbered labels: ${NEUTRAL_LABELS.map((r) => r[1]).join(", ")}, the same colours`,
    );

    // ---------------- a real scan, empty start: numbered labels by default ----------------
    const ref = await td("ref.nii.gz");
    await openFiles([{ file: ref, role: "volume", mode: "full" }], { replace: true });
    await frame();
    expect(!isDemo && names()[0] === "L-Hippocampus", "a real scan is open; the table is still the example set");
    openNewSegmentationDialog({});
    await frame();
    const sel = lutSelect();
    const opts = sel ? [...sel.options].map((o) => `${o.value}=${o.textContent.trim()}`) : [];
    out(`colour table choices: ${opts.join(" | ")}`);
    expect(newSegUI.lut === "neutral" && sel && sel.value === "neutral", `the dialog proposes numbered labels (${sel && sel.value})`);
    expect(opts.some((o) => /^neutral=numbered: Label 1 … Label 6 \(no names\)$/.test(o)) && opts.some((o) => /^current=the demo's example names/.test(o)), "the choices say what each table is");
    const p1 = await create({ name: "Neutral seg" });
    expect(!!p1 && labelVolume, "segmentation created");
    expect(names().join("|") === "Label 1|Label 2|Label 3|Label 4|Label 5|Label 6", `labels: ${names().join(", ")}`);
    const cols = [...labelTable.values()].filter((d) => d.id > 0).sort((a, b) => a.id - b.id).map((d) => d.color);
    expect(cols.join() === DEFAULT_LABELS.map((r) => r[3]).join(), "with the example colours");
    expect(labelTableToJSON().every((d) => d.name === `Label ${d.id}` && d.short === `L${d.id}`), "the stored table has the numbered names");
    const ev = (History.project.events || []).filter((e) => e.type === "colour-table").pop();
    expect(!ev || ev.from === "numbered labels", `history: colour table ${ev ? ev.from : "(event not kept in the record)"}`);
    renderQuickBar();
    const qb = document.getElementById("quickBarStrip");
    expect(qb && /Label 1|L1/.test(qb.textContent + qb.innerHTML) && !/Hippocampus|Cortex|Lesion|Ventr/.test(qb.textContent + qb.innerHTML), "the quick bar shows the numbered labels, no anatomical names");
    // painting uses label 1 = "Label 1"
    chooseLabel(1, true);
    expect(labelTable.get(state.paintLabelID).name === "Label 1", `painting with ${labelTable.get(state.paintLabelID).name}`);
    await History.closeSegmentation({ quiet: true });

    // ---------------- start from a labels file without a colour table ----------------
    resetLabelTable(DEFAULT_LABELS, true);
    const lab = new Uint8Array(NX * NY * NZ);
    for (let n = 0; n < 4000; n++) lab[n * 7] = n % 2 ? 2 : 9;
    openNewSegmentationDialog({ initial: lab, initialName: "olfactory_bulbs.nii.gz" });
    await frame();
    expect(newSegUI.start === "file" && newSegUI.lut === "neutral", `from a labels file: numbered labels proposed (${newSegUI.lut})`);
    await create({ name: "From file seg" });
    expect(labelTable.get(2).name === "Label 2" && labelTable.get(9).name === "Label 9" && !names().some((n) => /Hippocampus|Matter|Lesion/.test(n)), `labels in the file get numbered names (${names().join(", ")})`);
    await History.closeSegmentation({ quiet: true });

    // ---------------- a colour table that came with the file wins ----------------
    resetLabelTable(DEFAULT_LABELS, true);
    openNewSegmentationDialog({ initial: lab, initialName: "olfactory_bulbs.nii.gz", lutRows: [{ id: 2, name: "OB left", color: "#ff0000" }, { id: 9, name: "OB right", color: "#00ff00" }] });
    await frame();
    expect(newSegUI.lut === "file", `with its colour table: that table (${newSegUI.lut})`);
    closeModal("newSegModal");

    // ---------------- a table the user changed is kept ----------------
    resetLabelTable(DEFAULT_LABELS, true);
    putLabelDef({ id: 1, name: "OB left", color: "#10b981" });
    expect(!isExampleLabelTable(), "a renamed label: no longer the example set");
    openNewSegmentationDialog({});
    await frame();
    expect(newSegUI.lut === "current" && lutSelect().value === "current" && /current label table \(7 labels\)/.test(lutSelect().selectedOptions[0].textContent), `your own table is proposed (${lutSelect().selectedOptions[0].textContent.trim()})`);
    await create({ name: "Own table seg" });
    expect(labelTable.get(1).name === "OB left" && labelTable.get(2).name === "R-Hippocampus", `your names stay (${names().slice(0, 2).join(", ")})`);
    await History.closeSegmentation({ quiet: true });
    // choosing numbered labels by hand
    openNewSegmentationDialog({});
    await frame();
    lutSelect().value = "neutral";
    lutSelect().dispatchEvent(new Event("change", { bubbles: true }));
    await sleep(50);
    expect(newSegUI.lut === "neutral", "numbered labels can be chosen by hand");
    await create({ name: "Chosen neutral seg" });
    expect(names().slice(0, 6).join("|") === "Label 1|Label 2|Label 3|Label 4|Label 5|Label 6", `chosen by hand: ${names().slice(0, 6).join(", ")}`);
    await History.closeSegmentation({ quiet: true });

    // ---------------- X: brush ↔ eraser ----------------
    // v5.0: the painting tools exist while a segmentation is open (one tool strip)
    keyX();
    expect(/needs a segmentation/.test(toastText()), `v5.0, no segmentation: X says the eraser needs one (${toastText().slice(0, 60)})`);
    openNewSegmentationDialog({});
    await frame();
    await create({ name: "X seg" });
    pickTool("brush");
    let e = keyX();
    expect(state.activeTool === "erase" && e.defaultPrevented === false && /^Eraser \(X switches back\)/.test(toastText()), `X: brush → eraser (${toastText().slice(0, 40)})`);
    expect(document.getElementById("tool_erase").classList.contains("dp-on") && !document.getElementById("tool_brush").classList.contains("dp-on"), "the Erase button is highlighted");
    keyX();
    expect(state.activeTool === "brush" && /^Brush/.test(toastText()), "X again: eraser → brush");
    keyX(window, { key: "X", shiftKey: true });
    expect(state.activeTool === "erase", "Shift+X works too");
    selectTool("fill2d");
    keyX();
    expect(state.activeTool === "erase", "from another tool (Fill 2D): the eraser");
    selectTool("brush");
    pickTool("cross"); // v5.0: the Crosshair is a tool of the strip
    keyX();
    expect(state.activeTool === "erase" && currentTool() === "erase" && /^Eraser \(X switches back\)/.test(toastText()), "with the Crosshair tool: X picks the eraser (one active tool)");
    // not while typing, not with Ctrl / ⌘, not in the Instructions tab
    selectTool("brush");
    const inp = document.createElement("input");
    document.body.appendChild(inp);
    inp.focus();
    keyX(inp);
    expect(state.activeTool === "brush", "typing an x in a text box does not switch the tool");
    inp.remove();
    keyX(window, { ctrlKey: true });
    keyX(window, { metaKey: true });
    expect(state.activeTool === "brush", "Ctrl+X / ⌘+X do not switch the tool");
    switchMainTab("instructions");
    keyX();
    expect(state.activeTool === "brush", "X does nothing while the Instructions tab is open");
    const guide = document.getElementById("instructionsPanel").textContent.replace(/\s+/g, " ");
    expect(/X\s*Brush or eraser/.test(guide) && /X switches between the brush and the eraser/.test(guide), "the Instructions list X");
    expect(/numbered labels \(Label 1 … Label 6, no names; the default on a real scan\)/.test(guide), "the Instructions explain the numbered labels");
    switchMainTab("workspace");
    await sleep(100);
    // the menu's Space ▸ F ▸ X still picks the eraser
    toggleRadialMenu();
    await sleep(50);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "f", bubbles: true, cancelable: true }));
    await sleep(50);
    expect(radialMenu.open && radialMenu.path[radialMenu.path.length - 1] === "seg", `Space ▸ F opens Segmenting (${radialMenu.path.join(" ▸ ")})`);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true, cancelable: true }));
    await sleep(100);
    expect(state.activeTool === "erase" && !radialMenu.open, "Space ▸ F ▸ X picks the eraser as before");
    if (radialMenu.open) closeRadialMenu();
    selectTool("brush");
    await History.closeSegmentation({ quiet: true });
    const ex = document.getElementById("examplesPanel").textContent.replace(/\s+/g, " ");
    expect(/press X to switch between the brush and the eraser/.test(ex) && /Colour table: numbered labels \(Label 1 … Label 6\)/.test(ex), "the Examples mention X and the numbered labels");
  };
})();
