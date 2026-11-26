// v5.0 tests (stage A: interface)
//   #sim=demo    the demo phantom without the start screen (the made-up v3.0 demo features were removed
//                in v5.0: atlas outline, cortical hull + colours, sulcal tracing, fusion, 4D frames, V1/V2)
(function () {
  const T = window.V4TESTS;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const settle = async () => {
    await frame();
    await sleep(250);
    await frame();
  };

  async function td(name) {
    const r = await fetch(`/td/${encodeURIComponent(name)}`);
    if (!r.ok) throw new Error(`fetch ${name}: ${r.status}`);
    return new File([await r.blob()], name);
  }
  async function newSeg(name) {
    openNewSegmentationDialog({});
    Object.assign(newSegUI, { name, nameTouched: true, format: "nii.gz", autosave: 10, where: "browser" });
    await createSegmentationFromDialog();
    await sleep(300);
  }
  function labelBlock(c, val, r = 6) {
    beginEdit("test block");
    for (let k = c[2] - r; k <= c[2] + r; k++)
      for (let j = c[1] - r; j <= c[1] + r; j++) for (let i = c[0] - r; i <= c[0] + r; i++) setVoxel(idx3D(i, j, k), val);
    commitEdit();
    markViewsDirty();
  }
  // settings for a screenshot: the defaults, then the options of the hash (theme, ts, layout)
  function useSettings(opt) {
    dpSettings = { ...SETTINGS_DEFAULTS };
    if (opt.theme) dpSettings.theme = opt.theme;
    if (opt.ts) dpSettings.textSize = opt.ts;
    if (opt.layout) dpSettings.layout = opt.layout;
    saveSettings();
    applySettings();
  }
  T.openTwo = async () => {
    await openFiles(
      [
        { file: await td("ref.nii.gz"), role: "volume", mode: "full" },
        { file: await td("mov.nii.gz"), role: "volume", mode: "full" },
      ],
      { replace: true }
    );
    await settle();
  };

  // #ui50=<view>[;theme=<t>][;ts=<S|M|L|XL>][;layout=<touch|mouse>]  states for the v5.0 screenshots
  //   start, viewer (2 scans, no segmentation), display (scan + segmentation), register, settings,
  //   shortcuts, help, viewmenu, filemenu, maxed, left (Touch: left bar slid open)
  T.ui50 = async (arg) => {
    window.confirm = () => true;
    window.prompt = () => "";
    window.downloadBlob = () => {};
    const [view, ...rest] = arg.split(";");
    const opt = Object.fromEntries(rest.map((s) => s.split("=")));
    useSettings(opt);
    await settle();
    if (view === "start") return settle();
    if (view === "settings0") {
      openSettings();
      return settle();
    }
    await T.openTwo();
    if (view === "profile") {
      switchFourthMode("profile");
      return settle();
    }
    if (view === "viewer" || view === "viewmenu" || view === "filemenu" || view === "left") {
      // the page closes a menu when the window is resized, and headless Chrome resizes the window when it
      // takes the screenshot, so the screenshot state opens the menu again after each resize
      const reopen = (fn) => {
        fn();
        window.addEventListener("resize", () => setTimeout(fn, 50));
      };
      if (view === "viewmenu")
        reopen(() => {
          const r = document.getElementById("canvasAxial").getBoundingClientRect();
          openViewMenu(2, r.left + r.width * 0.45, r.top + r.height * 0.4, null);
        });
      if (view === "filemenu")
        reopen(() => {
          const row = document.querySelector("#layersPanelBody .dp-layer-row");
          const r = row.getBoundingClientRect();
          openFileMenu(layers[layers.length - 1], r.left + 60, r.bottom - 4);
        });
      if (view === "left") setLeftBarOverlay(true);
      return settle();
    }
    if (view === "register") {
      setWorkspaceMode("register");
      await settle();
      const M = layers.find((x) => x.name === "mov.nii.gz");
      if (M) openAlignPanel(M);
      return settle();
    }
    await newSeg("ref_seg");
    const C = state.cursor.slice();
    labelBlock([C[0] - 8, C[1], C[2]], 2, 5);
    labelBlock([C[0] + 8, C[1] + 4, C[2]], 3, 4);
    await settle();
    if (view === "settings") openSettings();
    if (view === "shortcuts") openShortcutSheet();
    if (view === "help") {
      // like the other menus, the Help menu closes when the window is resized (screenshot time)
      toggleHelpMenu(true);
      window.addEventListener("resize", () => setTimeout(() => toggleHelpMenu(true), 50));
    }
    if (view === "maxed") toggleViewMax("panelAxial");
    await settle();
  };

  T.sim = async (view) => {
    dismissStartScreen();
    await settle();
  };
})();
