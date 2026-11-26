// MARVIN release tests (MARVIN 1.0)
//   #marvin     LP3b: the FreeSurfer data is gone (no built-in FreeSurfer label table, no Freeview colour
//               maps); Jet is Matplotlib's table and Turbo Google's; colour-map keys saved by 5.0d
//               (fs_jet, fs_turbo, fs_heat, fs_ge, fs_nih, fs_pet) become the maps used now, with a note;
//               the last colour table the user loaded is remembered and is the
//               default of label files opened without their own table.
//               LP4 (plan 11.1): the rename to MARVIN keeps what a 5.0d user had: the browser-storage
//               entries "mni-displaypad-*" are copied once to "marvin-*"; a settings file and a project ZIP
//               written by 5.0d (app "MNI DisplayPad") still open.
//   Synthetic test data only: testdata/mov_labels.nii.gz and testdata/mov_labels.lut.txt (made by the
//   test-data scripts, no participant images).
(function () {
  // V4TESTS is the table of suites that the test harness (tests.js) runs by the page's #hash.
  const T = window.V4TESTS;
  const H = () => window.__T;
  const out = (s) => H().out(s);
  const expect = (c, w) => H().expect(c, w);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const toastText = () => document.getElementById("toastBanner").textContent;
  // a test-data file served by serve.py at /td/<name>, as a File object (what a file picker gives)
  async function td(name) {
    const r = await fetch(`/td/${encodeURIComponent(name)}`);
    if (!r.ok) throw new Error(`fetch ${name}: ${r.status}`);
    return new File([await r.blob()], name);
  }
  // RGB triplet n (0 … 255) of a colour map, as "rrggbb"
  const entryHex = (id, n) => {
    const t = lutRGB(id);
    return [t[3 * n], t[3 * n + 1], t[3 * n + 2]].map((v) => v.toString(16).padStart(2, "0")).join("");
  };

  // ---- a minimal ZIP reader and writer for stored (uncompressed) entries, as the app's project ZIPs are ----
  // CRC-32 (the checksum ZIP files carry per entry), the usual table-driven form.
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  const crc32 = (u8) => {
    let c = 0xffffffff;
    for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  // Map name -> bytes, from the central directory of a ZIP whose entries are stored (method 0).
  async function readStoredZip(blob) {
    const u8 = new Uint8Array(await blob.arrayBuffer());
    const dv = new DataView(u8.buffer);
    let e = u8.length - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    const out = new Map();
    let p = dv.getUint32(e + 16, true);
    for (let n = 0; n < dv.getUint16(e + 10, true); n++) {
      const size = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
      const local = dv.getUint32(p + 42, true);
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      if (dv.getUint16(p + 10, true) !== 0) throw new Error(`${name}: not a stored entry`);
      out.set(name, u8.slice(start, start + size));
      p += 46 + nlen + xlen + clen;
    }
    return out;
  }
  // A ZIP Blob with every entry stored (method 0), UTF-8 names.
  function writeStoredZip(files) {
    const parts = [], central = [];
    let offset = 0;
    for (const [nameText, bytes] of files) {
      const name = new TextEncoder().encode(nameText);
      const crc = crc32(bytes);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
      h.setUint32(14, crc, true); h.setUint32(18, bytes.length, true); h.setUint32(22, bytes.length, true); h.setUint16(26, name.length, true);
      parts.push(h.buffer, name, bytes);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint32(16, crc, true); c.setUint32(20, bytes.length, true); c.setUint32(24, bytes.length, true); c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
      central.push(c.buffer, name);
      offset += 30 + name.length + bytes.length;
    }
    const centralSize = central.reduce((a, b) => a + b.byteLength, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end.buffer], { type: "application/zip" });
  }

  T.marvin = async () => {
    window.confirm = () => true;
    window.downloadBlob = () => {};

    // ---------------- LP3b: no FreeSurfer data in the page ----------------
    const keys = LUT_GROUPS.flatMap((g) => g.items.map((it) => it[0]));
    expect(!keys.some((k) => k.startsWith("fs_")), `no Freeview colour map in the menu (${keys.join(", ")})`);
    expect(!LUT_GROUPS.some((g) => /Freeview/.test(g.name)) && LUT_GROUPS.some((g) => g.name === "Other"), `menu groups: ${LUT_GROUPS.map((g) => g.name).join(" | ")}`);
    expect(LUT_NAMES.jet === "Jet" && LUT_NAMES.turbo === "Turbo" && !LUT_NAMES.fs_heat && !LUT_NAMES.fs_ge, "Jet and Turbo are in the menu; Heat, GE color, NIH and PET are not");
    expect(typeof FS_LUT_SUBSET === "undefined" && typeof builtinLabelLut === "undefined", "no built-in FreeSurfer label table");
    expect(!Object.keys(LUT_TABLES_HEX).some((k) => k.startsWith("fs_")), `tables: ${Object.keys(LUT_TABLES_HEX).join(", ")}`);
    // Turbo = Google's turbo_srgb_bytes: first entry {48,18,59}, last {122,4,3}
    expect(entryHex("turbo", 0) === "30123b" && entryHex("turbo", 255) === "7a0403", `Turbo ends: ${entryHex("turbo", 0)} … ${entryHex("turbo", 255)} (Google: 30123b … 7a0403)`);
    // Matplotlib jet sampled at 256 levels: starts at dark blue (0, 0, 128) and ends at dark red (128, 0, 0)
    expect(entryHex("jet", 0) === "000080" && entryHex("jet", 255) === "800000", `Jet ends: ${entryHex("jet", 0)} … ${entryHex("jet", 255)} (Matplotlib: 000080 … 800000)`);

    // ---------------- LP3b: colour-map keys saved by 5.0d ----------------
    changeLUT("fs_jet");
    expect(state.lutName === "jet", `changeLUT("fs_jet") shows Jet (${state.lutName})`);
    changeLUT("fs_ge");
    expect(state.lutName === "gray", `changeLUT("fs_ge") shows Gray scale (${state.lutName})`);
    changeLUT("gray");
    const cases = [
      ["fs_jet", "jet", true],
      ["fs_turbo", "turbo", false],
      ["fs_heat", "hot", true],
      ["fs_ge", "gray", true],
      ["fs_nih", "gray", true],
      ["fs_pet", "gray", true],
      ["viridis", "viridis", false],
    ];
    for (const [saved, now, note] of cases) {
      settingsLutNotes = [];
      const cleaned = cleanSettings({ defaultLut: saved });
      const gotNote = settingsLutNotes.length === 1;
      expect(cleaned.defaultLut === now && gotNote === note, `saved defaultLut ${saved} → ${cleaned.defaultLut}${gotNote ? ` (note: ${settingsLutNotes[0]})` : " (no note)"}`);
    }
    settingsLutNotes = [];
    // a settings file written by 5.0d with "Heat" as the colour map of new volumes
    const before = { ...dpSettings };
    const oldFile = new File([JSON.stringify({ app: "MNI DisplayPad", kind: "settings", appVersion: "5.0 stage D (2026-11-15)", settings: { ...dpSettings, defaultLut: "fs_heat" } })], "mni_displaypad_settings.json");
    await importSettingsFile(oldFile);
    expect(dpSettings.defaultLut === "hot", `5.0d settings file with Heat: colour map of new volumes is now ${dpSettings.defaultLut}`);
    expect(/Heat colour map was removed: Hot metal/.test(toastText()) && !/not valid/.test(toastText()), `the message says so: "${toastText()}"`);
    dpSettings = cleanSettings(before);
    saveSettings();

    // ---------------- N2: the last colour table loaded is the default ----------------
    localStorage.removeItem(LAST_LUT_KEY);
    expect(defaultLabelLut().name === "Automatic colours" && defaultLabelLut().map.size === 0, `fresh browser: default table "${defaultLabelLut().name}"`);
    // a real scan first (replaces the demo), then a label file alone: automatic colours, numbered names
    await openFiles([{ file: await td("ref.nii.gz"), role: "volume", mode: "full" }], { replace: true });
    await openFiles([{ file: await td("mov_labels.nii.gz"), role: "labels" }]);
    let Lab = layers.filter((x) => x.kind === "labels").pop();
    expect(!!Lab && Lab.lut.name === "Automatic colours" && Lab.lut.map.size === 0, `label file without a table: "${Lab && Lab.lut.name}"`);
    // the user loads a colour table (Open dialog, with the label layer selected)
    selectedLayer = Lab;
    await openFiles([{ file: await td("mov_labels.lut.txt"), role: "lut" }]);
    const kept = rememberedLabelTable();
    out(`remembered: ${kept ? `${kept.name}, ${kept.rows.length} rows` : "nothing"}`);
    expect(!!kept && kept.name === "mov_labels.lut.txt" && kept.rows.some((r) => r.id === 1035 && r.name === "ctx-lh-insula"), "the loaded table is remembered (mov_labels.lut.txt, label 1035 ctx-lh-insula)");
    expect(Lab.lut.map.get(1035) && Lab.lut.map.get(1035).name === "ctx-lh-insula", "and applied to the selected label layer");
    // the same label file opened again, without a table: it gets the remembered one
    await openFiles([{ file: await td("mov_labels.nii.gz"), role: "labels" }]);
    Lab = layers.filter((x) => x.kind === "labels").pop();
    const d = Lab && Lab.lut.map.get(1035);
    expect(Lab.lut.name === "mov_labels.lut.txt (last loaded)" && d && d.name === "ctx-lh-insula", `label file opened later: "${Lab.lut.name}", 1035 = ${d && d.name}`);
    // the Layers panel's colour menu shows the table's name and has no "FreeSurfer (built-in)" entry
    const lutMenuText = [...document.querySelectorAll('[data-act="lut"] option')].map((o) => o.textContent).join(" | ");
    out(`label colour menu: ${lutMenuText}`);
    expect(!/FreeSurfer \(built-in\)/.test(lutMenuText), "no FreeSurfer (built-in) entry in a label layer's colour menu");
    // the New segmentation dialog has no FreeSurfer starting table
    openNewSegmentationDialog({});
    await sleep(50);
    const nsOpts = [...document.querySelectorAll('#newSegModal [data-ns="lut"] option')].map((o) => o.value);
    expect(!nsOpts.includes("fs"), `New segmentation colour tables: ${nsOpts.join(", ")}`);
    closeModal("newSegModal");
    // storage blocked (private window): the defaults stay automatic, nothing fails
    localStorage.removeItem(LAST_LUT_KEY);
    expect(defaultLabelLut().name === "Automatic colours", "after the stored table is removed: automatic colours again");

    // ---------------- LP4: the rename keeps what a 5.0d user had ----------------
    // names on the page
    expect(/^MARVIN v/.test(document.title) && !/DisplayPad/.test(document.title), `page title: ${document.title}`);
    const aboutText = document.getElementById("aboutPanel").textContent.replace(/\s+/g, " ");
    expect(/About MARVIN/.test(aboutText) && /Walter's MAgnetic Resonance images Visualization INterface/.test(aboutText), "About tab: About MARVIN, with the long form of the name");
    expect(!/DisplayPad/.test(aboutText) && !/refers to the MNI Display/.test(aboutText), "About tab: no DisplayPad, no sentence on what MNI refers to");
    expect(SETTINGS_KEY === "marvin-settings" && KEYS_STORAGE_KEY === "marvin-keys" && LEFTBAR_KEY === "marvin-leftbar", `storage keys: ${SETTINGS_KEY}, ${KEYS_STORAGE_KEY}, ${LEFTBAR_KEY}`);
    // the one-time copy of the 5.0d entries: save everything first, so the test leaves the browser as it was
    const names = MARVIN_STORAGE_RENAMES.flat().concat([MARVIN_STORAGE_COPIED_KEY]);
    const saved = names.map((n) => [n, localStorage.getItem(n)]);
    try {
      for (const n of names) localStorage.removeItem(n);
      localStorage.setItem("mni-displaypad-settings", JSON.stringify({ ...dpSettings, theme: "dim" }));
      localStorage.setItem("mni-displaypad-keys", JSON.stringify({ version: 1, keys: { "tool.pan": ["j"] } }));
      localStorage.setItem("mni-displaypad-layout", "{\"keys\":true}");
      localStorage.setItem("marvin-layout", "{\"keys\":false}"); // a MARVIN entry already there is not replaced
      const copied = marvinCopyOldStorage();
      expect(copied === 2 && localStorage.getItem("marvin-settings") === localStorage.getItem("mni-displaypad-settings") && JSON.parse(localStorage.getItem("marvin-keys")).keys["tool.pan"][0] === "j", `5.0d settings and keys copied to the new names (${copied} entries)`);
      expect(localStorage.getItem("marvin-layout") === "{\"keys\":false}" && localStorage.getItem("mni-displaypad-settings") !== null, "an existing MARVIN entry is kept; the old entries stay in place");
      localStorage.removeItem("marvin-keys");
      expect(marvinCopyOldStorage() === 0 && localStorage.getItem("marvin-keys") === null, "the copy runs only once (a removed MARVIN entry does not come back)");
    } finally {
      for (const [n, v] of saved) v === null ? localStorage.removeItem(n) : localStorage.setItem(n, v);
    }
    // a project ZIP written by 5.0d: app "MNI DisplayPad" in project.json
    const downloads = [];
    window.downloadBlob = (blob, filename) => downloads.push({ blob, filename });
    await openFiles([{ file: await td("ref.nii.gz"), role: "volume", mode: "full" }], { replace: true });
    await History.createSegmentationProject({ name: "old project", format: "nii.gz", autosaveMin: 10 });
    await sleep(200);
    // one painted voxel, so the project has work (the project list leaves out projects without any edit)
    beginEdit("marvin test voxel");
    setVoxel(Math.floor(TOTAL_VOXELS / 2), 1);
    commitEdit();
    await sleep(300);
    await History.exportZip();
    const z = downloads.find((x) => /\.zip$/.test(x.filename));
    expect(!!z, `project ZIP written (${z && z.filename})`);
    if (z) {
      const entries = await readStoredZip(z.blob);
      const pj = JSON.parse(new TextDecoder().decode(entries.get("project.json")));
      expect(pj.app === "MARVIN", `new projects say app "${pj.app}"`);
      // turn it into what 5.0d wrote: its app name and version, and another id (a project not in this browser)
      pj.app = "MNI DisplayPad";
      pj.appVersion = "5.0 stage D (2026-11-15)";
      pj.id = `old5d-${Date.now()}`;
      pj.name = "project from 5.0d";
      entries.set("project.json", new TextEncoder().encode(JSON.stringify(pj, null, 1)));
      await History.closeSegmentation({ quiet: true });
      await sleep(100);
      const toasts = [];
      const realToast = window.showToast;
      window.showToast = (m, ...rest) => (toasts.push(String(m)), realToast(m, ...rest));
      try {
        await History.importZip(new File([writeStoredZip([...entries])], "old_project_5.0d.zip"));
        await sleep(800);
      } finally {
        window.showToast = realToast;
      }
      const failed = toasts.find((m) => /failed|not a MARVIN project/.test(m));
      const imported = toasts.find((m) => /^Imported "project from 5\.0d"/.test(m));
      out(`5.0d project import: ${toasts.join(" | ").slice(0, 200)}`);
      // the imported project is now one of this browser's projects (the list behind "Recent" and History)
      const listed = (await History.recentProjects(50)).some((x) => x.name === "project from 5.0d");
      expect(!failed && !!imported && listed, `a project saved by 5.0d opens and is listed (${failed || imported || "no message"})`);
      closeModal("historyModal");
    }

    // ---------------- only the new names: the 5.0d launcher is refused ----------------
    // launcherPing asks /api/ping through window.fetch; here window.fetch answers as a launcher would, once
    // with the 5.0d name and once with the new one. launcherUI is put back as it was afterwards.
    {
      const savedUI = { ...launcherUI, roots: [...launcherUI.roots], requests: [...launcherUI.requests] };
      const realFetch = window.fetch;
      const realToast = window.showToast;
      const toasts = [];
      window.showToast = (m) => toasts.push(String(m));
      const pingAs = async (appName) => {
        // only the launcher's /api/ routes are answered here; every other request (the test log's POST /log)
        // goes to the real fetch, so no PASS / FAIL line is lost
        window.fetch = async (address, options) => String(address).startsWith("/api/")
          ? new Response(JSON.stringify({ app: appName, version: 1, files: 0, roots: [] }), { status: 200, headers: { "Content-Type": "application/json" } })
          : realFetch(address, options);
        launcherUI.key = "marvin-test-key";
        launcherUI.state = "off";
        const on = await launcherPing();
        return { on, state: launcherUI.state };
      };
      try {
        const old = await pingAs("displaypad_open");
        expect(!old.on && old.state === "wrong" && toasts.some((m) => /"displaypad_open 1", not marvin_open/.test(m)), `the 5.0d launcher displaypad_open is refused (state ${old.state})`);
        const now = await pingAs("marvin_open");
        expect(now.on && now.state === "on", `the launcher marvin_open is accepted (state ${now.state})`);
      } finally {
        window.fetch = realFetch;
        window.showToast = realToast;
        Object.assign(launcherUI, savedUI);
      }
    }
    window.downloadBlob = () => {};
  };
})();
