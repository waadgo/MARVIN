// v4.2 tests
//   #v42about   the About tab: third tab with the shared outline, credit, licence, references,
//               every third-party component with its full licence text; shortcuts pause while
//               it is open; back to the Workstation the views draw again
(function () {
  const T = window.V4TESTS;
  const H = () => window.__T;
  const out = (s) => H().out(s);
  const expect = (c, w) => H().expect(c, w);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const shown = (id) => getComputedStyle(document.getElementById(id)).display !== "none";
  // the version being tested: change it with VERSION in build.py and APP_VERSION in js/01_core.js
  const VER = "1.7.1"; // MARVIN 1.7.1

  // #ui42=<view>: states for screenshots (about, aboutlic)
  T.ui42 = async (view) => {
    switchMainTab("about");
    if (view === "aboutlic") {
      const d = document.querySelectorAll("#aboutPanel details")[8];
      d.open = true;
      document.querySelector("#aboutPanel table").scrollIntoView();
    }
  };

  T.v42about = async () => {
    // version
    // the date of the build (MARVIN 1.6: 2026-12-01; MARVIN 1.5: 2026-11-27; MARVIN 1.4: 2026-11-26; MARVIN 1.3: 2026-11-22; MARVIN 1.2: 2026-11-21; MARVIN 1.0/1.1: 16 Nov 2026; MNI DisplayPad 5.0d: 15 Nov 2026)
    expect(APP_VERSION.startsWith(`${VER} `) && APP_VERSION.endsWith("(2026-12-02)"), `APP_VERSION is ${VER} (${APP_VERSION})`);
    expect(document.title.includes(`v${VER} `), `page title names v${VER} (${document.title})`);

    // the tabs, in this order (v4.4 added Examples between Instructions and About; v5.0: the
    // first tab is "← Back to the views", and the bar shows only while a guide tab is open)
    const tabs = [...document.querySelectorAll('.workspace-tabs button[role="tab"]')].map((b) => b.textContent.trim());
    expect(tabs.join("|") === "← Back to the views|Instructions|Examples|About", `tabs: ${tabs.join(" | ")}`);

    // open About as a user would (v5.0: Help ▸ About, then the tab bar is there)
    document.getElementById("btnHelp").click();
    await sleep(50);
    [...document.querySelectorAll("#helpMenu button")].find((b) => /About/.test(b.textContent)).click();
    await sleep(50);
    document.getElementById("aboutTab").click();
    await sleep(100);
    const panel = document.getElementById("aboutPanel");
    const sel = ["workspaceTab", "instructionsTab", "aboutTab"].map((id) => document.getElementById(id).getAttribute("aria-selected"));
    expect(sel.join() === "false,false,true", `only the About tab is selected (${sel.join()})`);
    expect(shown("aboutPanel") && !shown("workspacePanel") && !shown("instructionsPanel") && !shown("editingFooter"), "About panel shown; Workstation, footer and Instructions hidden");
    expect(panel.offsetHeight > 100 && /inset/.test(getComputedStyle(panel).boxShadow), "About panel outlined like the other tabs");
    const ts = getComputedStyle(document.getElementById("aboutTab"));
    expect(ts.borderTopWidth === "2px" && ts.borderTopColor !== "rgba(0, 0, 0, 0)", `About tab outlined (${ts.borderTopWidth} ${ts.borderTopColor})`);
    expect(document.body.classList.contains("dp-guide-open"), "floating panels hidden while About is open");

    // credit, licence, AI note, citation
    const txt = panel.textContent.replace(/\s+/g, " ");
    for (const s of [
      "Walter Adame Gonzalez",
      "VANDAlab and AGINGlab – Douglas Mental Health University Institute",
      "walter.adamegonzalez@mail.mcgill.ca", // MARVIN 1.0 (L7): the McGill address is the public contact
      "Copyright © 2026 Walter Adame Gonzalez",
      "with coding assistance from Claude (Anthropic)",
      `MARVIN: Walter's MAgnetic Resonance images Visualization INterface, version ${VER} [software]. 2026.`,
      "MIT License",
      "Copyright (c) 2026 Walter Adame Gonzalez",
      `Version ${VER} · 2 December 2026`, // MARVIN 1.7.1 (1.7.0/1.6: 1 Dec 2026; 1.5: 27 Nov 2026; 1.4: 26 Nov 2026; 1.3: 22 Nov 2026; 1.2: 21 Nov 2026; 1.0/1.1: 16 Nov 2026; 5.0d: 15 Nov 2026)
      "not a medical device",
    ])
      expect(txt.includes(s), `About says "${s}"`);
    // the tools and their references
    for (const s of [
      "minc-toolkit",
      "Display",
      "Register",
      "David MacDonald",
      "MINC 2.0: a flexible format for multi-modal images",
      "doi:10.3389/fninf.2016.00035",
      "FreeSurfer",
      "Freeview",
      "Fischl B. FreeSurfer. NeuroImage. 2012;62(2):774–781.",
      "doi:10.1016/j.neuroimage.2012.01.021",
      "FreeSurferColorLUT.txt",
      "is not endorsed",
    ])
      expect(txt.includes(s), `About references "${s}"`);
    const links = [...panel.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(links.length >= 6 && links.every((h) => /^(https:\/\/|mailto:)/.test(h)), `${links.length} links, all https or mailto`);
    expect(links.includes("https://doi.org/10.1016/j.neuroimage.2012.01.021") && links.includes("https://doi.org/10.3389/fninf.2016.00035"), "DOI links for FreeSurfer and MINC 2.0");

    // third-party components and their full licence texts
    const rows = [...panel.querySelectorAll("tbody tr")].map((r) => r.cells[0].textContent);
    for (const s of ["Tailwind CSS", "three.js", "pako", "Lucide", "jsfive", "Inter", "JetBrains Mono", "bicpl", "Matplotlib", "Turbo"])
      expect(rows.some((r) => r.includes(s)), `third-party table lists ${s}`);
    const det = [...panel.querySelectorAll("details")];
    const pre = det.map((d) => d.querySelector("pre").textContent);
    // MARVIN 1.0 (LP1): 16 texts = 13 of 5.0d + pyfive BSD-3 (inside jsfive), Feather MIT (inside Lucide), cmaputil (cividis);
    // LP3: + modern-normalize (inside Tailwind's Preflight); LP3b: − FreeSurfer Part B (FreeSurfer data removed)
    expect(det.length === 16 && pre.every((p) => p.length > 150), `16 full licence texts (${det.length}; shortest ${Math.min(...pre.map((p) => p.length))} characters)`);
    for (const [what, s] of [
      ["MIT (three.js)", "Copyright © 2010-2021 three.js authors"],
      ["zlib", "Jean-loup Gailly and Mark Adler"],
      ["ISC (Lucide)", "Permission to use, copy, modify, and/or distribute this software"],
      ["jsfive", "jsfive is in the public domain"],
      ["OFL", "SIL OPEN FONT LICENSE Version 1.1"],
      ["bicpl", "Copyright 1993,1994,1995 David MacDonald"],
      ["Matplotlib", "License agreement for matplotlib versions 1.3.0 and later"],
      ["Apache 2.0", "Apache License"],
      // MARVIN 1.0 (LP1): the notices that 5.0d missed
      ["pyfive BSD-3 (jsfive)", "Redistributions in binary form must reproduce the above"],
      ["Feather MIT (Lucide)", "Copyright (c) 2013-2023 Cole Bemis"],
      ["cmaputil (cividis)", "Copyright (c) 2017, Battelle Memorial Institute"],
      // MARVIN 1.0 (LP3): modern-normalize, on which Tailwind's Preflight is based
      ["modern-normalize (Tailwind)", "Copyright (c) Sindre Sorhus"],
    ])
      expect(pre.some((p) => p.includes(s)), `licence text present: ${what}`);
    expect(det[0].open && !det.slice(1).some((d) => d.open), "MARVIN's MIT text open, third-party texts folded");

    // shortcuts pause while About is open (Space would open the main menu)
    window.dispatchEvent(new KeyboardEvent("keydown", { key: " ", code: "Space", bubbles: true }));
    await sleep(50);
    expect(!radialMenu.open, "Space does not open the menu while About is open");

    // Instructions from About, then back to the Workstation
    switchMainTab("instructions");
    expect(shown("instructionsPanel") && !shown("aboutPanel") && document.getElementById("instructionsTab").getAttribute("aria-selected") === "true", "Instructions tab still works");
    document.getElementById("workspaceTab").click();
    await sleep(200);
    expect(shown("workspacePanel") && shown("editingFooter") && !shown("aboutPanel") && !shown("instructionsPanel") && !document.body.classList.contains("dp-guide-open"), "back to the Workstation: views and footer shown");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: " ", code: "Space", bubbles: true }));
    await sleep(50);
    expect(radialMenu.open, "Space opens the menu again on the Workstation");
    if (radialMenu.open) closeRadialMenu();
    const c = document.querySelector("canvas");
    expect(c && c.width > 0, "views drawn");
    out(`About panel: ${panel.textContent.length} characters, ${det.length} licence texts`);
  };
})();
