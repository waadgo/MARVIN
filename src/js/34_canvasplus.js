      /*************************************************************************
       * 34. CANVAS+ (v5.0d, stage D, WP6): style D in the Mouse layout
       *************************************************************************/
      // In the Mouse layout (body.dp-mouse) the pictures are the canvas and everything else floats over
      // them (css/ui50.css, block "v5.0d (stage D, WP6)"): the top bar with the file chips, the tool rail
      // (#toolStrip) with key badges, and the dock (#leftBar) of pinned cards. The Touch layout (the default
      // of the iPad and of phones) keeps the 5.0c look; the Mouse layout on a touch device (chosen in
      // Settings, for example an iPad with a keyboard) gets 40 px targets and no key badges until a key is
      // pressed (step 10 of 5.6.9: body.dpc-touchdev, body.dpc-kbd-seen). Below 1,000 px of window width the
      // dock is a drawer over the pictures (body.dpc-drawer, rule 12 of 5.6.0).
      // This module owns:
      //   - the cards: the sections of 5.0c's left bar (same nodes, ids and handlers) plus the new ones;
      //     a card is pinned (it stays in the dock) or not (it opens as a pop-over from its chip or button
      //     and closes again); each workspace keeps its own pins
      //   - the presets Minimal (nothing pinned) and Everything (every card pinned), the Show menu of the
      //     rail, the key "\" (action layout.dock of 35_keys.js: hide / show the whole dock)
      //   - the storage key mni-displaypad-layout = {display: {pins}, register: {pins, columnColour,
      //     cardSlots}, keys, dockHidden}; the 5.0c key mni-displaypad-leftbar is only read once, to choose
      //     the first state
      //   - "the pictures move aside" (rule 11): the dock is a flex item beside the views (css order 3), so a
      //     pinned card never covers a picture; the views refit through their ResizeObservers (10_boot.js,
      //     24_register.js), the same path the dock's resizer (18_leftbar.js) takes
      //   - the file chips of the top bar and the corner texts of the views (never under the top bar or the
      //     rail), the key badges of the rail (read from the keymap of 35_keys.js, no second list)
      // The dock is #leftBar itself (decided Nov 14 2026): moving the sections into a new
      // node would break the Touch layout's slide-in bar, which needs them in #leftBar.
      const DPC_LAYOUT_KEY = "marvin-layout"; // MARVIN 1.0: was "mni-displaypad-layout" (copied once, 00a_storage_names.js)
      // The cards in the dock's fixed order. sec = the section node (one card = one section), ws = the
      // workspaces that have it (the same as the section's dp-ws-*-only class), left = the name of the
      // section in 18_leftbar.js (fold state), when it is one of 5.0c's six.
      // MARVIN 1.7: right-bar order puts "At the crosshair", "Colour", and "Files" first (all 3 pinned and collapsed by default).
      const DPC_CARDS = [
        { id: "proc", title: "Processing Tools", sec: "sec_proc", ws: ["process"], left: "proc" },
        { id: "cross", title: "At the crosshair", sec: "sec_cross", ws: ["display", "register", "process"], left: "cross" },
        { id: "vis", title: "Colour", sec: "sec_vis", ws: ["display", "register", "process"], left: "vis" },
        { id: "files", title: "Files", sec: "sec_files", ws: ["display", "register", "process"], left: "files" },
        { id: "labels", title: "Labels", sec: "sec_labels", ws: ["display"], left: "labels" },
        { id: "seg", title: "Segmentation", sec: "sec_seg", ws: ["display"], left: "seg" },
        { id: "lm", title: "Landmarks", sec: "sec_lm", ws: ["register"], left: "lm" },
        { id: "xfm", title: "Numbers", sec: "sec_xfm", ws: ["register"], left: "xfm" },
        { id: "rec", title: "Steps", sec: "sec_rec", ws: ["display", "register"], left: "rec" },
      ];
      // MARVIN 1.7 default pins and 4 supported tool-bar dock positions.
      const DPC_DEFAULT_PINS = ["cross", "vis", "files"];
      const DPC_RAIL_POSITIONS = [
        { id: "left", label: "Top-Left (vertical)", short: "Left" },
        { id: "right", label: "Top-Right (vertical)", short: "Right" },
        { id: "top", label: "Top (horizontal)", short: "Top" },
        { id: "bottom", label: "Bottom (horizontal)", short: "Bottom" },
      ];
      // MARVIN 1.3 / 1.6: Inspector tab groups per workspace (Readout stays pinned on top)
      const DPC_INS_TABS = {
        display: [
          { id: "files", label: "Files", cards: ["files"] },
          { id: "vis", label: "Colour", cards: ["vis"] },
          { id: "seg", label: "Seg", cards: ["seg", "labels"] },
          { id: "rec", label: "Steps", cards: ["rec"] },
        ],
        register: [
          { id: "files", label: "Files", cards: ["files"] },
          { id: "xfm", label: "Align", cards: ["xfm"] },
          { id: "lm", label: "Landmarks", cards: ["lm"] },
          { id: "rec", label: "Steps", cards: ["rec"] },
        ],
        process: [
          { id: "proc", label: "Processing", cards: ["proc"] },
          { id: "files", label: "Files", cards: ["files"] },
          { id: "vis", label: "Colour", cards: ["vis"] },
        ],
      };
      const DPC_ICO_HIDE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="15" y1="3" x2="15" y2="21"/><polyline points="10 9 13 12 10 15"/></svg>`;
      // register.cardSlots (step 11 extra): the slots (#1 = 1) whose column colour card is pinned with its
      // own pin (24_register.js regStoreCardPins / regRestoreCardPins)
      const dpcLayout = {
        display: { pins: DPC_DEFAULT_PINS.slice(), insTab: "files" },
        register: { pins: DPC_DEFAULT_PINS.slice(), insTab: "files", columnColour: false, cardSlots: [] },
        process: { pins: ["proc", ...DPC_DEFAULT_PINS], insTab: "proc" },
        keys: true,
        dockHidden: false,
        insAll: true,
        // MARVIN 1.7: tool bar dock position: "left" (vertical) | "right" (vertical) | "top" (horizontal) | "bottom" (horizontal)
        railPos: "left",
      };
      // pop: the card open as a pop-over (its id) and the element it was opened from; slot: the comment node
      // that keeps the card's place in the dock while it is in the pop-over host
      const dpc = { pop: null, popFrom: null, slot: null, chipSig: "", showOpen: false, railPosOpen: false, bound: false, drawerOpen: false, drawerMode: false };
      // v5.0d (stage D, WP6, step 10): below this window width (CSS px) the dock is a drawer (rule 12 of 5.6.0)
      const DPC_DRAWER_BELOW = 1000;

      // ---------- the stored layout ----------
      function dpcLoad() {
        let s = null;
        try {
          s = JSON.parse(localStorage.getItem(DPC_LAYOUT_KEY) || "null");
        } catch (err) {
          s = null; // private window or blocked storage: the first state below
        }
        if (s && typeof s === "object") {
          for (const ws of ["display", "register", "process"]) {
            const defPins = ws === "process" ? ["proc", ...DPC_DEFAULT_PINS] : DPC_DEFAULT_PINS.slice();
            const p = s[ws] && Array.isArray(s[ws].pins) ? s[ws].pins : defPins;
            dpcLayout[ws].pins = p.filter((id) => DPC_CARDS.some((c) => c.id === id && c.ws.includes(ws)));
            const defTab = ws === "process" ? "proc" : "files";
            const t = s[ws] && typeof s[ws].insTab === "string" ? s[ws].insTab : defTab;
            dpcLayout[ws].insTab = DPC_INS_TABS[ws].some((x) => x.id === t) ? t : defTab;
          }
          dpcLayout.register.columnColour = !!(s.register && s.register.columnColour);
          const slots = s.register && Array.isArray(s.register.cardSlots) ? s.register.cardSlots : [];
          dpcLayout.register.cardSlots = slots.filter((n) => Number.isInteger(n) && n > 0);
          dpcLayout.keys = s.keys !== false;
          dpcLayout.dockHidden = !!s.dockHidden;
          dpcLayout.insAll = !!s.insAll;
          dpcLayout.railPos = DPC_RAIL_POSITIONS.some((x) => x.id === s.railPos) ? s.railPos : "left";
          return;
        }
        // MARVIN 1.7 default first-visit state: "At the crosshair", "Colour", and "Files" pinned in the right bar
        // (all 3 collapsed by default via leftBar.open in 18_leftbar.js).
        dpcLayout.railPos = "left";
        dpcApplyPreset("default", "both", false);
      }
      function dpcSave() {
        try {
          localStorage.setItem(DPC_LAYOUT_KEY, JSON.stringify(dpcLayout));
        } catch (err) {
          /* not kept: fine */
        }
      }

      // ---------- cards and pins ----------
      // the workspace the page shows now ("display" | "register" | "process")
      function dpcWs() {
        if (typeof ui50 === "object" && ui50.ws === "register") return "register";
        if (typeof ui50 === "object" && ui50.ws === "process") return "process";
        return "display";
      }
      function dpcCard(id) {
        return DPC_CARDS.find((c) => c.id === id) || null;
      }
      // the cards of a workspace whose section is in the page
      function dpcCardsOf(ws = dpcWs()) {
        return DPC_CARDS.filter((c) => c.ws.includes(ws) && document.getElementById(c.sec));
      }
      function dpcPinned(id, ws = dpcWs()) {
        return dpcLayout[ws].pins.includes(id);
      }
      // Pins (on = true) or unpins one card of a workspace. A card open as a pop-over goes into the dock
      // when it is pinned; an unpinned card leaves the dock.
      function dpcSetPin(id, on, ws = dpcWs()) {
        const c = dpcCard(id);
        if (!c || !c.ws.includes(ws)) return;
        const pins = dpcLayout[ws].pins.filter((p) => p !== id);
        if (on) pins.push(id);
        // the dock keeps the fixed order of DPC_CARDS, whatever the order of the clicks
        dpcLayout[ws].pins = DPC_CARDS.filter((k) => pins.includes(k.id)).map((k) => k.id);
        if (on && dpc.pop === id) dpcClosePop();
        if (on) {
          dpcLayout.dockHidden = false; // a card pinned now is meant to be seen
          // MARVIN 1.3 (B1): explicit card pins (Show menu / pin button) show all pinned cards;
          // clicking a tab in #dpcInsBar switches back into single-tab B1 mode.
          dpcLayout.insAll = true;
        }
        dpcSave();
        dpcRefresh();
      }
      // Default = At the crosshair, Colour, and Files pinned (collapsed); Minimal = nothing pinned; Everything = every card pinned.
      function dpcApplyPreset(name, which = dpcWs(), save = true) {
        const list = which === "both" ? ["display", "register"] : [which];
        for (const ws of list) {
          if (name === "everything") dpcLayout[ws].pins = DPC_CARDS.filter((c) => c.ws.includes(ws)).map((c) => c.id);
          else if (name === "default") dpcLayout[ws].pins = (ws === "process" ? ["proc", ...DPC_DEFAULT_PINS] : DPC_DEFAULT_PINS.slice());
          else dpcLayout[ws].pins = [];
          if (ws === "register") dpcLayout.register.columnColour = name === "everything";
        }
        if (name === "minimal" || name === "default") dpcLayout.keys = true;
        // Preset "Default" and "Everything" keep all pinned headers visible in the right dock.
        dpcLayout.insAll = name !== "minimal";
        dpcLayout.dockHidden = false;
        if (save) dpcSave();
        if (dpc.bound) dpcRefresh();
      }
      // MARVIN 1.7: Move the tool bar (#toolStrip) to one of the 4 dock positions: left | right | top | bottom.
      function dpcSetRailPos(pos, save = true) {
        const clean = DPC_RAIL_POSITIONS.some((x) => x.id === pos) ? pos : "left";
        dpcLayout.railPos = clean;
        document.body.dataset.railPos = clean;
        if (save) dpcSave();
        dpcToggleRailPosMenu(false);
        dpcCloseRegBar();
        if (dpc.bound) {
          dpcRefresh();
          if (typeof regLayoutChanged === "function" && dpcWs() === "register") regLayoutChanged();
        }
      }
      // MARVIN 1.5: Accordion Inspector bar inside #leftBar — all pinned section headers remain
      // visible at all times (never hidden behind single-tab mode), with always-visible
      // "Collapse all" and "Show all" buttons pinned at the top of the right menu.
      function dpcTabOfCard(cardId, ws = dpcWs()) {
        const tabs = DPC_INS_TABS[ws] || DPC_INS_TABS.display;
        const found = tabs.find((t) => t.cards.includes(cardId));
        return found ? found.id : null;
      }
      // Kept for backwards compatibility with callers/tests: ensures the requested tab's section is
      // pinned, expanded, and scrolled into view without hiding any other pinned sections.
      function dpcSelectInsTab(tabId) {
        const ws = dpcWs();
        const tabs = DPC_INS_TABS[ws] || DPC_INS_TABS.display;
        const tab = tabs.find((t) => t.id === tabId);
        if (!tab) return;
        dpcLayout[ws].insTab = tab.id;
        dpcLayout.insAll = true;
        dpcLayout.dockHidden = false;
        for (const cid of tab.cards) {
          const c = dpcCard(cid);
          if (c && c.ws.includes(ws) && !dpcPinned(cid, ws)) {
            dpcLayout[ws].pins = DPC_CARDS.filter((k) => dpcLayout[ws].pins.includes(k.id) || k.id === cid).map((k) => k.id);
          }
          if (c && c.left && typeof setLeftSection === "function" && !leftBar.open[c.left]) setLeftSection(c.left, true);
        }
        dpcSave();
        dpcRefresh();
        const primary = dpcCard(tab.cards[0]);
        if (primary && primary.left && typeof revealLeftSection === "function") {
          requestAnimationFrame(() => revealLeftSection(primary.left));
        }
      }
      function dpcToggleInsAll() {
        const ws = dpcWs();
        const pinnedCards = dpcCardsOf(ws).filter((c) => dpcPinned(c.id, ws) && c.left);
        const anyClosed = pinnedCards.some((c) => !leftBar.open[c.left]);
        if (typeof setAllLeftSections === "function") setAllLeftSections(anyClosed);
      }
      function dpcRenderInsBar() {
        const bar = document.getElementById("dpcInsBar");
        if (!bar) return;
        const ws = dpcWs();
        // MARVIN 1.5: never hide pinned sections behind B1 single-tab mode.
        document.body.classList.remove("dpc-ins-tabbed");
        for (const c of DPC_CARDS) {
          const sec = document.getElementById(c.sec);
          if (sec) sec.classList.add("dpc-tab-active");
        }
        const pinnedCards = dpcCardsOf(ws).filter((c) => dpcPinned(c.id, ws) && c.left);
        const allClosed = pinnedCards.length > 0 && pinnedCards.every((c) => !leftBar.open[c.left]);
        const allOpen = pinnedCards.length > 0 && pinnedCards.every((c) => !!leftBar.open[c.left]);
        const hideTitle = `Hide inspector (${typeof keyHint === "function" ? keyHint("layout.dock") || "\\" : "\\"})`;
        if (!bar.querySelector("[data-ins-collapse-all]")) {
          bar.innerHTML = `<div class="dpc-ins-top">
            <span class="dpc-ins-title">Inspector</span>
            <button type="button" class="dpc-ins-act" data-ins-collapse-all title="Collapse all dropdown sections in the right menu">Collapse all</button>
            <button type="button" class="dpc-ins-act" data-ins-expand-all title="Show (expand) all dropdown sections in the right menu">Show all</button>
            <button type="button" class="dpc-ins-hide" data-ins-hide aria-label="Hide inspector">${DPC_ICO_HIDE}</button>
          </div>`;
        }
        const colBtn = bar.querySelector("[data-ins-collapse-all]");
        const expBtn = bar.querySelector("[data-ins-expand-all]");
        const hideBtn = bar.querySelector("[data-ins-hide]");
        if (colBtn) {
          colBtn.classList.toggle("dp-on", allClosed);
          colBtn.setAttribute("aria-pressed", String(allClosed));
        }
        if (expBtn) {
          expBtn.classList.toggle("dp-on", allOpen);
          expBtn.setAttribute("aria-pressed", String(allOpen));
        }
        if (hideBtn && hideBtn.title !== hideTitle) hideBtn.title = hideTitle;
      }
      // the key "\" (action layout.dock): hides or shows the whole dock; the pins are kept
      function dpcToggleDock() {
        // v5.0d (step 10): below 1,000 px the key opens or closes the drawer; the stored dockHidden is kept
        if (dpcDrawerMode()) return dpcSetDrawer(!dpc.drawerOpen);
        dpcLayout.dockHidden = !dpcLayout.dockHidden;
        dpcSave();
        dpcRefresh();
        showToast(dpcLayout.dockHidden ? "Pinned cards hidden (press \\ again to show them)" : "Pinned cards shown");
      }
      // "Keys on the buttons" (Show menu)
      function dpcSetKeys(on) {
        dpcLayout.keys = !!on;
        dpcSave();
        dpcRefresh();
      }
      // Is the dock on screen? (Mouse layout, not hidden with "\", at least one pinned card of this workspace)
      function dpcDockShown() {
        if (!document.body.classList.contains("dp-mouse")) return false;
        // v5.0d (step 10): below 1,000 px the dock is shown only while the drawer is open (dockHidden, the
        // state of "\" on a wide window, does not apply there)
        if (dpcDrawerMode()) return dpc.drawerOpen && dpcHasPins();
        if (dpcLayout.dockHidden) return false;
        return dpcHasPins();
      }
      // at least one card of this workspace is pinned
      function dpcHasPins() {
        return dpcCardsOf().some((c) => dpcPinned(c.id));
      }
      // v5.0d (step 10): the drawer. Below 1,000 px of window width (Mouse layout) the pinned cards would leave
      // the pictures too little room, so the dock does not sit beside them: it is a drawer at the right that
      // covers the pictures while it is open (rule 12 of 5.6.0; rule 11 holds again when it closes). It opens
      // with the rail's button #dpDrawerBtn, with "\" (action layout.dock) or from a pinned card's chip, and
      // closes with a click or tap outside it, with Esc or with "\". It is never stored: it starts closed.
      function dpcDrawerMode() {
        return document.body.classList.contains("dp-mouse") && window.innerWidth < DPC_DRAWER_BELOW;
      }
      function dpcSetDrawer(open) {
        const want = !!open && dpcDrawerMode() && dpcHasPins();
        if (want === dpc.drawerOpen) return;
        dpc.drawerOpen = want;
        dpcRefresh();
      }
      // v5.0d (step 10): a touch device in the Mouse layout (detectTouchDevice of 20_ui50.js: an iPad, a phone,
      // a screen with only a coarse pointer). It gets 40 px targets (css) and the key badges only after a key
      // was pressed (body.dpc-kbd-seen, set by the keydown listener of bindCanvasPlus).
      function dpcTouchDevice() {
        return document.body.classList.contains("dp-mouse") && typeof detectTouchDevice === "function" && detectTouchDevice();
      }
      // Draws the pins: which sections stay in the dock, the pin buttons, the dock on or off, the badges,
      // the Show menu; then the views refit (their ResizeObservers) and the corner texts move.
      function dpcRefresh() {
        const ws = dpcWs();
        for (const c of DPC_CARDS) {
          const sec = document.getElementById(c.sec);
          if (!sec) continue;
          const pinned = c.ws.includes(ws) && dpcPinned(c.id, ws);
          sec.classList.toggle("dpc-unpinned", !pinned && dpc.pop !== c.id);
          sec.classList.toggle("dpc-sec-pinned", pinned);
          const pin = sec.querySelector(":scope > .dpc-pin");
          if (pin) {
            pin.classList.toggle("dpc-on", pinned);
            pin.setAttribute("aria-pressed", String(pinned));
            pin.dataset.tip = pinned ? `Unpin ${c.title}: it closes and opens again from its button` : `Pin ${c.title}: it stays open in the column at the right`;
          }
        }
        // v5.0d (step 10): the drawer (below 1,000 px) and the touch device
        const drawer = dpcDrawerMode();
        if (!drawer || !dpcHasPins()) dpc.drawerOpen = false;
        dpc.drawerMode = drawer;
        document.body.classList.toggle("dpc-drawer", drawer);
        document.body.classList.toggle("dpc-drawer-has", drawer && dpcHasPins());
        document.body.classList.toggle("dpc-drawer-open", drawer && dpc.drawerOpen);
        document.body.classList.toggle("dpc-touchdev", dpcTouchDevice());
        const dbtn = document.getElementById("dpDrawerBtn");
        if (dbtn) {
          dbtn.classList.toggle("dp-on", dpc.drawerOpen);
          dbtn.setAttribute("aria-expanded", String(dpc.drawerOpen));
        }
        document.body.classList.toggle("dpc-dock-off", !dpcDockShown());
        document.body.classList.toggle("dpc-nokeys", !dpcLayout.keys);
        document.body.dataset.railPos = DPC_RAIL_POSITIONS.some((x) => x.id === dpcLayout.railPos) ? dpcLayout.railPos : "left";
        dpcRenderInsBar();
        dpcPlaceNodes();
        dpcRenderCross();
        // v5.0d (step 9): the hint pill (the readout is drawn by dpcRenderCross)
        dpcRenderHint();
        if (dpc.showOpen) dpcRenderShowMenu();
        if (dpc.railPosOpen) dpcRenderRailPosMenu();
        // v5.0d (extra): the mirror in Settings > Layout, while Settings is open
        dpcRenderSetShow();
        if (typeof markViewsDirty === "function") markViewsDirty();
        requestAnimationFrame(dpcPlaceCornerTexts);
      }

      // ---------- pop-overs ----------
      // Opens a card as a pop-over beside the element `from` (a chip, a rail button). A pinned card is only
      // unfolded and scrolled into view (the dock is shown again when it was hidden with "\").
      function dpcOpenPop(id, from) {
        const c = dpcCard(id);
        const sec = c && document.getElementById(c.sec);
        if (!sec) return;
        if (c.left && typeof setLeftSection === "function" && !leftBar.open[c.left]) setLeftSection(c.left, true);
        if (!document.body.classList.contains("dp-mouse")) {
          // the Touch layout: the left bar slides in with every section (5.0c)
          if (typeof setLeftBarOverlay === "function") setLeftBarOverlay(true);
          return;
        }
        if (dpcPinned(id)) {
          // MARVIN 1.3 (B1 tabbed mode): switching to a pinned card activates its Inspector tab
          if (!dpcLayout.insAll && id !== "cross") {
            const tabId = dpcTabOfCard(id);
            if (tabId && dpcLayout[dpcWs()].insTab !== tabId) {
              dpcLayout[dpcWs()].insTab = tabId;
              dpcSave();
              dpcRefresh();
            }
          }
          // v5.0d (step 10): below 1,000 px a pinned card is in the drawer: open it
          if (dpcDrawerMode()) {
            dpcSetDrawer(true);
            requestAnimationFrame(() => sec.scrollIntoView && sec.scrollIntoView({ block: "nearest" }));
            return;
          }
          if (dpcLayout.dockHidden) {
            dpcLayout.dockHidden = false;
            dpcSave();
            dpcRefresh();
          }
          requestAnimationFrame(() => sec.scrollIntoView && sec.scrollIntoView({ block: "nearest" }));
          return;
        }
        if (dpc.pop === id) return dpcClosePop();
        dpcClosePop();
        const host = document.getElementById("dpPopHost");
        if (!host) return;
        // a comment node keeps the card's place in the dock (the card goes back there when it closes)
        dpc.slot = document.createComment(`dpc slot ${id}`);
        sec.before(dpc.slot);
        host.appendChild(sec);
        sec.classList.remove("dpc-unpinned");
        dpc.pop = id;
        dpc.popFrom = from || null;
        host.classList.remove("hidden");
        host.setAttribute("aria-label", c.title);
        dpcPlacePop();
      }
      function dpcClosePop() {
        const host = document.getElementById("dpPopHost");
        if (!dpc.pop) return;
        const c = dpcCard(dpc.pop);
        const sec = c && document.getElementById(c.sec);
        if (sec && dpc.slot && dpc.slot.parentNode) dpc.slot.replaceWith(sec);
        else if (sec) document.getElementById("leftBar").appendChild(sec);
        dpc.pop = null;
        dpc.popFrom = null;
        dpc.slot = null;
        if (host) host.classList.add("hidden");
        dpcRefresh();
      }
      // The pop-over sits under a top-bar chip, or right of a rail button, inside the window
      function dpcPlacePop() {
        const host = document.getElementById("dpPopHost");
        if (!host || !dpc.pop) return;
        const W = window.innerWidth;
        const H = window.innerHeight;
        const w = Math.min(320, W - 24);
        host.style.width = `${w}px`;
        const r = dpc.popFrom && dpc.popFrom.isConnected ? dpc.popFrom.getBoundingClientRect() : null;
        const fromRail = !!(dpc.popFrom && dpc.popFrom.closest && dpc.popFrom.closest("#toolStrip"));
        const pos = dpcLayout.railPos || "left";
        let left = 68;
        let top = 68;
        if (r && fromRail) {
          if (pos === "right") {
            left = r.left - w - 10;
            top = r.top;
          } else if (pos === "top") {
            left = r.left;
            top = r.bottom + 10;
          } else if (pos === "bottom") {
            const hh = Math.min(host.scrollHeight || 280, r.top - 20);
            left = Math.max(12, Math.min(r.left, W - w - 12));
            top = Math.max(12, r.top - 10 - hh);
            host.style.left = `${Math.round(left)}px`;
            host.style.top = `${Math.round(top)}px`;
            host.style.maxHeight = `${Math.max(140, r.top - 10 - top)}px`;
            return;
          } else {
            left = r.right + 10;
            top = r.top;
          }
        } else if (r && r.left < 60 && r.top > 60) {
          // a rail button: right of the rail, at the button's height
          left = r.right + 10;
          top = r.top;
        } else if (r && r.top > H / 2) {
          // v5.0d (step 9): a part at the window's bottom (the readout): above it, right-aligned with it
          const hh = Math.min(host.scrollHeight, r.top - 20);
          left = r.right - w;
          top = r.top - 8 - hh;
          left = Math.max(12, Math.min(left, W - w - 12));
          top = Math.max(12, top);
          host.style.left = `${Math.round(left)}px`;
          host.style.top = `${Math.round(top)}px`;
          host.style.maxHeight = `${Math.max(140, r.top - 8 - top)}px`;
          return;
        } else if (r) {
          // a chip or a top-bar button: under it
          left = r.left;
          top = r.bottom + 8;
        }
        left = Math.max(12, Math.min(left, W - w - 12));
        top = Math.max(12, Math.min(top, H - 160));
        host.style.left = `${Math.round(left)}px`;
        host.style.top = `${Math.round(top)}px`;
        host.style.maxHeight = `${Math.max(140, H - top - 14)}px`;
      }

      // Place a floating popover menu cleanly adjacent to button `btn` respecting the 4 rail positions.
      function dpcPositionNearRailButton(menuEl, btn) {
        if (!menuEl) return;
        const W = window.innerWidth;
        const H = window.innerHeight;
        const r = btn && btn.isConnected ? btn.getBoundingClientRect() : { left: 12, right: 56, top: 80, bottom: 112 };
        const mw = menuEl.offsetWidth || 220;
        const mh = menuEl.offsetHeight || 200;
        const pos = dpcLayout.railPos || "left";
        let left, top;
        if (pos === "right") {
          left = r.left - mw - 10;
          top = Math.min(r.top, H - mh - 14);
        } else if (pos === "top") {
          left = r.left;
          top = r.bottom + 8;
        } else if (pos === "bottom") {
          left = r.left;
          top = r.top - mh - 8;
        } else {
          left = r.right + 10;
          top = Math.min(r.bottom - mh, H - mh - 14);
          if (top < 50) top = r.top;
        }
        left = Math.max(8, Math.min(left, W - mw - 8));
        top = Math.max(48, Math.min(top, H - mh - 8));
        menuEl.style.left = `${Math.round(left)}px`;
        menuEl.style.top = `${Math.round(top)}px`;
      }

      // ---------- the Show menu (the rail's Show button) ----------
      function dpcToggleShowMenu(open = !dpc.showOpen) {
        const m = document.getElementById("dpShowMenu");
        const b = document.getElementById("dpShowBtn");
        if (!m) return;
        if (open) dpcToggleRailPosMenu(false);
        dpc.showOpen = !!open;
        m.classList.toggle("hidden", !dpc.showOpen);
        if (b) {
          b.setAttribute("aria-expanded", String(dpc.showOpen));
          b.classList.toggle("dp-on", dpc.showOpen);
        }
        if (!dpc.showOpen) return;
        dpcRenderShowMenu();
        dpcPositionNearRailButton(m, b);
      }
      function dpcRenderShowMenu() {
        const m = document.getElementById("dpShowMenu");
        if (!m) return;
        m.innerHTML = dpcShowMenuHtml();
      }
      // MARVIN 1.7: Dedicated 4-position dock popover on #toolStrip (#dpcRailPosBtn -> #dpcRailPosMenu)
      function dpcToggleRailPosMenu(open = !dpc.railPosOpen) {
        const m = document.getElementById("dpcRailPosMenu");
        const b = document.getElementById("dpcRailPosBtn");
        if (!m) return;
        if (open) dpcToggleShowMenu(false);
        dpc.railPosOpen = !!open;
        m.classList.toggle("hidden", !dpc.railPosOpen);
        if (b) {
          b.setAttribute("aria-expanded", String(dpc.railPosOpen));
          b.classList.toggle("dp-on", dpc.railPosOpen);
        }
        if (!dpc.railPosOpen) return;
        dpcRenderRailPosMenu();
        dpcPositionNearRailButton(m, b);
      }
      function dpcRenderRailPosMenu() {
        const m = document.getElementById("dpcRailPosMenu");
        if (!m) return;
        const cur = dpcLayout.railPos || "left";
        let html = `<div class="dpc-menu-title">Tool bar position</div>`;
        for (const p of DPC_RAIL_POSITIONS) {
          const on = cur === p.id;
          html += `<button type="button" class="dpc-chkrow" role="menuitemradio" aria-checked="${on}" data-dpc-railpos="${p.id}"><span class="dpc-chk"></span><span>${escapeHtml(p.label)}</span></button>`;
        }
        m.innerHTML = html;
      }
      function dpcRailPosClick(e) {
        const t = e.target.closest("[data-dpc-railpos]");
        if (!t) return;
        dpcSetRailPos(t.dataset.dpcRailpos);
      }
      // v5.0d (stage D, WP6, extra): Settings > Layout shows the same rows as the Show menu (#dpcSetShow, filled
      // by renderSettings of 21_settings.js and again after every change); its clicks go to dpcShowMenuClick
      function dpcRenderSetShow() {
        const box = document.getElementById("dpcSetShow");
        if (!box) return;
        const html = dpcShowMenuHtml();
        if (box.dataset.html !== html) {
          box.dataset.html = html;
          box.innerHTML = html;
        }
      }
      // The rows of the Show menu for the workspace on screen: one per card, "Colour per column" (Register),
      // "Keys on the buttons", tool bar dock position, the presets and the key of "Hide all pinned cards"
      function dpcShowMenuHtml() {
        const ws = dpcWs();
        const curPos = dpcLayout.railPos || "left";
        const row = (act, on, text, note = "") =>
          `<button type="button" class="dpc-chkrow" role="menuitemcheckbox" aria-checked="${on}" data-dpc-show="${act}"><span class="dpc-chk"></span><span>${text}</span>${note ? `<span class="dpc-faint">${note}</span>` : ""}</button>`;
        let html = `<div class="dpc-menu-title">Show <span class="dpc-faint">· ${ws === "register" ? "Register" : ws === "process" ? "Processing Tools" : "Display"}</span></div>`;
        for (const c of dpcCardsOf(ws)) html += row(`card:${c.id}`, dpcPinned(c.id, ws), c.title);
        if (ws === "register") html += row("columnColour", dpcLayout.register.columnColour, "Colour per column");
        html += `<div class="dpc-hsep" style="width:100%"></div>`;
        html += `<div class="dpc-menu-title" style="margin-top:2px">Tool bar position</div>`;
        html += `<div class="dpc-seg dpc-sm" style="margin-bottom:4px">` +
          DPC_RAIL_POSITIONS.map((p) => `<button type="button" class="${curPos === p.id ? "dp-on" : ""}" aria-pressed="${curPos === p.id}" data-dpc-show="railpos:${p.id}">${p.short}</button>`).join("") +
          `</div>`;
        html += row("keys", dpcLayout.keys, "Keys on the buttons");
        html += `<div class="dpc-seg dpc-sm" style="margin-top:6px"><button type="button" data-dpc-show="preset:default">Default</button><button type="button" data-dpc-show="preset:minimal">Minimal</button><button type="button" data-dpc-show="preset:everything">Everything</button></div>`;
        html += `<div class="dpc-faint" style="font-size:var(--dpc-fs2);margin-top:4px">Hide all pinned cards: <kbd data-action="layout.dock">${escapeHtml(keyHint("layout.dock") || "none")}</kbd></div>`;
        return html;
      }
      function dpcShowMenuClick(e) {
        const t = e.target.closest("[data-dpc-show]");
        if (!t) return;
        const [kind, arg] = t.dataset.dpcShow.split(":");
        if (kind === "card") dpcSetPin(arg, !dpcPinned(arg));
        else if (kind === "keys") dpcSetKeys(!dpcLayout.keys);
        else if (kind === "railpos") dpcSetRailPos(arg);
        else if (kind === "columnColour") {
          dpcLayout.register.columnColour = !dpcLayout.register.columnColour;
          dpcSave();
          dpcRefresh();
          if (typeof regColumnColourChanged === "function") regColumnColourChanged();
        } else if (kind === "preset") {
          dpcApplyPreset(arg);
          if (typeof regColumnColourChanged === "function") regColumnColourChanged();
        }
        dpcRenderShowMenu();
        dpcRenderSetShow();
      }

      // ---------- key badges of the rail (5.6.3) ----------
      // The short text of a key for a 13 px badge: "Shift+F" -> "⇧F", "Ctrl+B" -> "⌃B", "Space" -> "␣"
      function dpcBadgeText(label) {
        return String(label || "")
          .replace("Ctrl+", "⌃")
          .replace("Alt+", "⌥")
          .replace("Shift+", "⇧")
          .replace("Space", "␣");
      }
      // Every button of the rail with an action gets a badge with the action's first key, read from the
      // keymap (keyHint of 35_keys.js). Called by keysApplyToPage, so a key changed in Settings ▸ Keys
      // shows on its badge in the same turn (the next frame).
      function dpcPaintBadges() {
        for (const el of document.querySelectorAll("#toolStrip [data-key-action]")) {
          const k = typeof keyHint === "function" ? keyHint(el.dataset.keyAction) : "";
          let b = el.querySelector(":scope > .dpc-kbadge");
          if (!k) {
            if (b) b.remove();
            continue;
          }
          if (!b) {
            b = document.createElement("span");
            b.className = "dpc-kbadge";
            b.setAttribute("aria-hidden", "true");
            el.appendChild(b);
          }
          const text = dpcBadgeText(k);
          if (b.textContent !== text) b.textContent = text;
          b.dataset.key = k;
        }
      }

      // ---------- the file chips of the top bar (5.6.1) ----------
      const DPC_EYE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
      const DPC_EYE_OFF = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.9M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.6 9.6 0 0 0 5.4-1.6"/></svg>`;
      const DPC_CHEV = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`;
      const DPC_PIN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.8V5h6v5.8l2.5 3.2H6.5z"/><path d="M8 2h8"/></svg>`;
      // the colour dot of a label file: its first label's colour (the colour of the label map itself)
      function dpcLabelDot(L) {
        try {
          if (L === "seg") return autoLabelColor(Math.max(1, state.paintLabelID || 1));
          for (const [id, e] of L.lut.map) if (id > 0 && e && e.color) return e.color;
        } catch (err) {}
        return autoLabelColor(1);
      }
      // One chip per open file in number order (#1 first, like the Register columns), the painted
      // segmentation last ("Seg"), then "+". A signature skips the redraw when nothing changed.
      function dpcRenderChips() {
        const box = document.getElementById("dpChips");
        if (!box || typeof layers === "undefined") return;
        const segOn = typeof labelVolume !== "undefined" && !!labelVolume;
        const sig = JSON.stringify([
          layers.map((L) => [L.id, L.name, L.kind, !!L.visible, L === selectedLayer]),
          segOn ? [segTagName(), !!state.showLabels] : null,
          window.innerWidth <= 1250,
        ]);
        if (sig === dpc.chipSig && box.childElementCount) return dpcFitChips();
        dpc.chipSig = sig;
        let html = "";
        for (const L of layers) {
          const n = layerSlot(L);
          const sel = L === selectedLayer;
          const dot = L.kind === "labels" ? `<span class="dpc-dot" style="background:${escapeHtml(dpcLabelDot(L))}"></span>` : "";
          html += `<div class="dpc-chip${sel ? " dpc-on" : ""}${L.visible ? "" : " dpc-hidden-file"}" role="listitem" data-dpc-chip="${L.id}" data-tip="#${n} ${escapeHtml(L.name)}: click to select${sel ? "; the arrow opens its colours" : ""}">
            <button type="button" class="dpc-chip-eye" data-dpc-act="eye" aria-label="Show or hide #${n}">${L.visible ? DPC_EYE : DPC_EYE_OFF}</button>${dot}<span class="dpc-fn">#${n}</span><span class="dpc-chip-name">${escapeHtml(L.name)}</span>${sel ? `<button type="button" class="dpc-chip-chev" data-dpc-act="pop" aria-label="Open the card of #${n}">${DPC_CHEV}</button>` : ""}
          </div>`;
        }
        if (segOn)
          html += `<div class="dpc-chip" role="listitem" data-dpc-chip="seg" data-tip="The painted segmentation: click for its card; the eye shows or hides it (B)">
            <button type="button" class="dpc-chip-eye" onclick="event.stopPropagation(); toggleShowLabels()" aria-label="Show or hide the segmentation">${state.showLabels ? DPC_EYE : DPC_EYE_OFF}</button><span class="dpc-dot" style="background:${escapeHtml(dpcLabelDot("seg"))}"></span><span class="dpc-fn">Seg</span><span class="dpc-chip-name">${escapeHtml(segTagName())}</span>
          </div>`;
        html += `<button type="button" class="dpc-chip dpc-chip-more hidden" data-dpc-act="more" data-tip="More files: the Files card"></button>`;
        box.innerHTML = html;
        dpcFitChips();
      }
      // More chips than fit: the last ones are hidden and a "+N" chip opens the Files card
      function dpcFitChips() {
        const box = document.getElementById("dpChips");
        if (!box) return;
        const chips = [...box.querySelectorAll("[data-dpc-chip]")];
        const more = box.querySelector(".dpc-chip-more");
        for (const c of chips) c.classList.remove("hidden");
        if (more) more.classList.add("hidden");
        if (!chips.length || box.scrollWidth <= box.clientWidth + 1) return;
        let hidden = 0;
        if (more) more.classList.remove("hidden");
        for (let i = chips.length - 1; i >= 0 && box.scrollWidth > box.clientWidth + 1; i--) {
          if (chips[i].classList.contains("dpc-on") && i > 0) continue; // the selected chip stays
          chips[i].classList.add("hidden");
          hidden++;
          if (more) more.textContent = `+${hidden}`;
        }
      }
      function dpcChipClick(e) {
        const t = e.target.closest("[data-dpc-act], [data-dpc-chip]");
        if (!t) return;
        const chip = e.target.closest("[data-dpc-chip]");
        const act = t.dataset.dpcAct || "select";
        if (act === "more") return dpcOpenPop("files", t);
        if (!chip) return;
        const key = chip.dataset.dpcChip;
        // the label file's eye has its own onclick (toggleShowLabels, key B, plan 5.6.8: "Labels" of 5.0c),
        // which stops the click here; the rest of its chip opens the Segmentation card
        if (key === "seg") return dpcOpenPop("seg", chip);
        const L = findLayer(Number(key));
        if (!L) return;
        if (act === "eye") return setLayerVisible(L, !L.visible);
        if (act === "pop") return dpcOpenPop(L.kind === "volume" ? "vis" : "files", chip);
        if (L === selectedLayer) return dpcOpenPop(L.kind === "volume" ? "vis" : "files", chip);
        selectLayer(L);
      }

      // ---------- corner texts of the views (5.6.2, rule 11 + MARVIN 1.7 docked topBar & 4-position toolStrip) ----------
      // Moves each Display view's head cleanly out from behind #toolStrip regardless of whether the tool bar
      // is docked at left, right, top, or bottom, and keeps view footers above the bottom strip + bottom rail.
      function dpcPlaceCornerTexts() {
        const panels = document.querySelectorAll("#viewGrid > .viewport-panel");
        const mouse = document.body.classList.contains("dp-mouse");
        const top = document.getElementById("topBar");
        const rail = document.getElementById("toolStrip");
        const tb = mouse && top && top.getClientRects().length ? top.getBoundingClientRect() : null;
        const rr = mouse && rail && rail.getClientRects().length ? rail.getBoundingClientRect() : null;
        const railPos = dpcLayout.railPos || "left";
        let changed = false;
        for (const p of panels) {
          let dTop = 0;
          let dLeft = 0;
          let dRight = 0;
          const r = p.getBoundingClientRect();
          if (r.width && r.height && mouse) {
            if (tb && tb.height && r.left < tb.right && r.right > tb.left) {
              dTop = Math.max(0, Math.ceil(tb.bottom - r.top));
            }
            if (rr && rr.height && rr.width) {
              if (railPos === "top" && r.left < rr.right && r.right > rr.left && r.top < rr.bottom && r.bottom > rr.top) {
                dTop = Math.max(dTop, Math.ceil(rr.bottom + 6 - r.top));
              } else if (railPos === "left") {
                const headTop = r.top + dTop;
                const headBottom = headTop + 28;
                if (headBottom > rr.top && headTop < rr.bottom && r.left < rr.right + 8 && r.right > rr.left) {
                  dLeft = Math.max(0, Math.ceil(rr.right + 8 - r.left));
                }
              } else if (railPos === "right") {
                const headTop = r.top + dTop;
                const headBottom = headTop + 28;
                if (headBottom > rr.top && headTop < rr.bottom && r.right > rr.left - 8 && r.left < rr.right) {
                  dRight = Math.max(0, Math.ceil(r.right - (rr.left - 8)));
                }
              }
            }
          }
          const dFoot = mouse ? dpcFootCover(r) : 0;
          const vt = `${dTop}px`;
          const vl = `${dLeft}px`;
          const vr = `${dRight}px`;
          const vf = `${dFoot}px`;
          for (const [name, value] of [["--dpc-head-top", vt], ["--dpc-head-left", vl], ["--dpc-head-right", vr], ["--dpc-foot", vf]]) {
            if (p.style.getPropertyValue(name) === value) continue;
            p.style.setProperty(name, value);
            changed = true;
          }
        }
        for (const cell of document.querySelectorAll("#regCols .dp-reg-cell")) {
          const cellFoot = mouse ? dpcFootCover(cell.getBoundingClientRect()) : 0;
          const cellValue = `${cellFoot}px`;
          if (cell.style.getPropertyValue("--dpc-foot") === cellValue) continue;
          cell.style.setProperty("--dpc-foot", cellValue);
          changed = true;
        }
        if (changed && typeof markOverlayDirty === "function") markOverlayDirty();
      }
      // The floating parts at the bottom of the window (hint pill, palette, readout) that are drawn, as
      // [id, element]; the same list is an obstacle for the orientation letters
      const DPC_FOOT_PARTS = ["dpHint", "dpPalette", "dpReadout"];
      function dpcDrawnRect(el) {
        if (!el || !el.getClientRects().length) return null;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 ? r : null;
      }
      // How many px of the bottom of the rectangle `r` (a view, window pixels) lie under the bottom band
      // (including #toolStrip when docked at "bottom").
      function dpcFootCover(r) {
        let cover = 0;
        const ids = dpcLayout.railPos === "bottom" ? DPC_FOOT_PARTS.concat("toolStrip") : DPC_FOOT_PARTS;
        for (const id of ids) {
          const q = dpcDrawnRect(document.getElementById(id));
          if (!q || q.left >= r.right || q.right <= r.left || q.top >= r.bottom || q.bottom <= r.top) continue;
          cover = Math.max(cover, Math.ceil(r.bottom - q.top + 4));
        }
        return cover;
      }
      // v5.0d (stage D, WP6, step 8): the parts that lie over a view's picture, for its orientation letters
      // (drawOrientationLetters, 03_render.js). Returns null outside the Mouse layout (the letters keep their
      // 5.0c places), else {left, top} = the canvas's corner in window pixels and parts = the rectangles
      // {l, t, r, b} of the top bar, the rail, the bottom band and the view's own head, in the canvas's CSS
      // pixels. A part that is not drawn (display none, the palette while it is empty) is left out.
      function dpcLetterObstacles(v) {
        if (!document.body.classList.contains("dp-mouse") || !v.canvas) return null;
        const c = v.canvas.getBoundingClientRect();
        if (!c.width || !c.height) return null;
        const els = ["topBar", "toolStrip"].concat(DPC_FOOT_PARTS).map((id) => document.getElementById(id));
        const panel = v.canvas.closest(".viewport-panel");
        if (panel) els.push(panel.querySelector(":scope > .dp-view-head"));
        const parts = [];
        for (const el of els) {
          const q = dpcDrawnRect(el);
          if (!q) continue;
          // the head lies over the picture as a full-width band, but only its name and slice number are
          // drawn (the rest is transparent): the band counts as a whole, so no letter sits beside the name
          parts.push({ l: q.left - c.left, t: q.top - c.top, r: q.right - c.left, b: q.bottom - c.top });
        }
        return { left: c.left, top: c.top, parts };
      }

      // ---------- start ----------
      // Called once by bindUi50 (20_ui50.js) after the left bar is bound: pins, Show menu, chips, badges
      function bindCanvasPlus() {
        if (dpc.bound) return;
        dpcLoad();
        dpc.bound = true;
        // a pin button on every card (beside its head: a button inside the head button is not valid HTML)
        for (const c of DPC_CARDS) {
          const sec = document.getElementById(c.sec);
          if (!sec || sec.querySelector(":scope > .dpc-pin")) continue;
          const pin = document.createElement("button");
          pin.type = "button";
          pin.className = "dpc-pin dpc-only";
          pin.dataset.dpcPin = c.id;
          pin.setAttribute("aria-label", `Pin ${c.title}`);
          pin.innerHTML = DPC_PIN;
          pin.addEventListener("click", (e) => {
            e.stopPropagation();
            dpcSetPin(c.id, !dpcPinned(c.id));
          });
          const head = sec.querySelector(":scope > .dp-sec-head");
          if (head) head.after(pin);
          else sec.prepend(pin);
        }
        const chips = document.getElementById("dpChips");
        if (chips) chips.addEventListener("click", dpcChipClick);
        const insBar = document.getElementById("dpcInsBar");
        if (insBar)
          insBar.addEventListener("click", (e) => {
            if (e.target.closest("[data-ins-collapse-all]")) {
              if (typeof setAllLeftSections === "function") setAllLeftSections(false);
              return;
            }
            if (e.target.closest("[data-ins-expand-all]")) {
              if (typeof setAllLeftSections === "function") setAllLeftSections(true);
              return;
            }
            const tab = e.target.closest("[data-ins-tab]");
            if (tab) return dpcSelectInsTab(tab.dataset.insTab);
            if (e.target.closest("[data-ins-all]")) return dpcToggleInsAll();
            if (e.target.closest("[data-ins-hide]")) return dpcToggleDock();
          });
        const menu = document.getElementById("dpShowMenu");
        if (menu) menu.addEventListener("click", dpcShowMenuClick);
        const railMenu = document.getElementById("dpcRailPosMenu");
        if (railMenu) railMenu.addEventListener("click", dpcRailPosClick);
        // Escape or a click elsewhere closes a pop-over, the Show menu, and the tool-bar dock menu (a pinned card stays)
        document.addEventListener(
          "pointerdown",
          (e) => {
            const host = document.getElementById("dpPopHost");
            if (dpc.pop && host && !host.contains(e.target) && !(dpc.popFrom && dpc.popFrom.contains(e.target)) && !e.target.closest(".dp-modal, .dp-menu, #ctxMenu")) dpcClosePop();
            const b = document.getElementById("dpShowBtn");
            if (dpc.showOpen && menu && !menu.contains(e.target) && !(b && b.contains(e.target))) dpcToggleShowMenu(false);
            const rb = document.getElementById("dpcRailPosBtn");
            if (dpc.railPosOpen && railMenu && !railMenu.contains(e.target) && !(rb && rb.contains(e.target))) dpcToggleRailPosMenu(false);
            // v5.0d (step 7): the pop-over of the rail's Rows / Link closes too (not on its own buttons:
            // their click closes or switches it)
            const rp = document.getElementById("dpcRegPop");
            if (rp && !rp.classList.contains("hidden") && !rp.contains(e.target) && !e.target.closest("#dpcRegRail")) dpcCloseRegBar();
            // v5.0d (step 10): a click or tap outside the drawer closes it (not inside a pop-over, a menu or a
            // dialog opened from it, and not on its own button, whose click toggles it)
            if (dpc.drawerOpen && !e.target.closest("#leftBar, #dpDrawerBtn, #dpPopHost, .dp-modal, .dp-menu, #ctxMenu, [id$='Modal']")) dpcSetDrawer(false);
          },
          true
        );
        // v5.0d (step 10): the rail's drawer button (shown below 1,000 px when a card is pinned). It calls the
        // same function as the key "\", so it adds no command of its own.
        const dbtn = document.getElementById("dpDrawerBtn");
        if (dbtn) dbtn.addEventListener("click", () => dpcSetDrawer(!dpc.drawerOpen));
        // v5.0d (step 9): a click on the readout opens (or closes) the "At the crosshair" card above it; the help
        // layer closes with a click anywhere
        const ro = document.getElementById("dpReadout");
        if (ro) ro.addEventListener("click", () => dpcOpenPop("cross", ro));
        const help = document.getElementById("dpHelpLayer");
        if (help) help.addEventListener("click", () => dpcHelpLayer(false));
        document.addEventListener("keydown", (e) => {
          // v5.0d (step 10): a pressed key means a keyboard is there: the key badges show on a touch device from
          // now on (css: body.dpc-touchdev:not(.dpc-kbd-seen) hides them)
          if (!document.body.classList.contains("dpc-kbd-seen")) document.body.classList.add("dpc-kbd-seen");
          if (e.key !== "Escape") return;
          if (dpc.drawerOpen) dpcSetDrawer(false);
          if (dpcHelpLayerOpen()) dpcHelpLayer(false);
          if (dpc.pop) dpcClosePop();
          if (dpc.showOpen) dpcToggleShowMenu(false);
          if (dpc.railPosOpen) dpcToggleRailPosMenu(false);
          dpcCloseRegBar();
        });
        // the corner texts follow every change of the views' size (dock, window, 2 × 2 / one view large)
        const grid = document.getElementById("viewGrid");
        // v5.0d (step 8): a pen or a finger has no hover. A tap on a view's name or slice number shows that
        // view's hover bar (class dpc-hover) for 5 s; a tap on another view moves it there. The buttons of a
        // hidden bar take no tap (css: body.dpc-touchdev), so a tap never hits a button it cannot see.
        if (grid)
          grid.addEventListener(
            "pointerdown",
            (e) => {
              if (e.pointerType === "mouse") return;
              const head = e.target.closest(".dp-view-head");
              const panel = head && head.closest(".viewport-panel");
              if (!panel) return;
              for (const q of grid.querySelectorAll(".viewport-panel.dpc-hover")) if (q !== panel) q.classList.remove("dpc-hover");
              panel.classList.add("dpc-hover");
              clearTimeout(dpc.hoverTimer);
              dpc.hoverTimer = setTimeout(() => panel.classList.remove("dpc-hover"), 5000);
            },
            true,
          );
        if (window.ResizeObserver && grid) {
          const ro = new ResizeObserver(() => dpcPlaceCornerTexts());
          ro.observe(grid);
          for (const p of grid.querySelectorAll(".viewport-panel")) ro.observe(p);
        }
        window.addEventListener("resize", () => {
          // v5.0d (step 10): crossing 1,000 px switches between the dock and the drawer
          if (dpcDrawerMode() !== dpc.drawerMode) dpcRefresh();
          dpc.chipSig = "";
          dpcRenderChips();
          dpcPlacePop();
          dpcPlaceCornerTexts();
        });
        dpcPaintBadges();
        dpcRenderChips();
        dpcRefresh();
      }
      // The layout (Touch / Mouse) changed (applyLayoutPreset, 20_ui50.js): a pop-over goes back to the dock
      // and everything is drawn again
      function dpcLayoutChanged() {
        if (!dpc.bound) return;
        dpcClosePop();
        dpcCloseRegBar();
        dpcToggleShowMenu(false);
        dpcToggleRailPosMenu(false);
        dpcRefresh();
        // v5.0d (step 7): the Register heads have pinned colour cards in style D only
        if (typeof regColumnColourChanged === "function") regColumnColourChanged();
        // v5.0d (extra): the Numbers card has its own markup in style D (14_align.js renderAlignPanel)
        if (typeof alignUI === "object" && alignUI.open && typeof renderAlignPanel === "function") renderAlignPanel();
      }
      // The workspace changed (setWorkspaceMode): the other workspace's pins
      function dpcWorkspaceChanged() {
        if (!dpc.bound) return;
        dpcClosePop();
        dpcCloseRegBar();
        if (dpc.showOpen) dpcRenderShowMenu();
        dpcRefresh();
      }

      // ---------- v5.0d (stage D, WP6, step 7): the rail's Register group and "Save ▾" (plan 5.6.8) ----------
      // Rows and Link open the Register bar (#regBar, built by regRenderBar of 24_register.js) in the pop-over
      // #dpcRegPop beside the button; the class dpc-part-rows / dpc-part-link shows only that button's parts
      // (data-reg-part). The bar node itself moves (same ids, same handlers: bindRegister listens on
      // #dpcRegPop too) and goes back above the columns when the pop-over closes. A second click closes it.
      function dpcOpenRegBar(part, from) {
        const pop = document.getElementById("dpcRegPop");
        const bar = document.getElementById("regBar");
        if (!pop || !bar) return;
        const wasOpen = !pop.classList.contains("hidden") && pop.dataset.part === part;
        dpcCloseRegBar();
        if (wasOpen) return;
        pop.dataset.part = part;
        pop.appendChild(bar);
        bar.classList.add(`dpc-part-${part}`);
        pop.setAttribute("aria-label", part === "rows" ? "Rows of the Register columns" : "Link the Register columns");
        pop.classList.remove("hidden");
        if (from) from.setAttribute("aria-expanded", "true");
        dpcPositionNearRailButton(pop, from);
      }
      function dpcCloseRegBar() {
        const pop = document.getElementById("dpcRegPop");
        const bar = document.getElementById("regBar");
        const grid = document.getElementById("regGrid");
        if (!pop || pop.classList.contains("hidden")) return;
        if (bar && grid) {
          bar.classList.remove("dpc-part-rows", "dpc-part-link");
          grid.prepend(bar); // its place in 5.0c: the first child of #regGrid
        }
        pop.classList.add("hidden");
        delete pop.dataset.part;
        for (const id of ["dpcRegRows", "dpcRegLink"]) {
          const b = document.getElementById(id);
          if (b) b.setAttribute("aria-expanded", "false");
        }
      }
      // "Save ▾" (Register, style D): each item clicks the matching button of the Transform panel
      // (14_align.js renderAlignPanel, the panel of the moving volume), so that the same code runs as in
      // 5.0c. Without a moving volume the panel has no buttons and the menu says so.
      function dpcSaveMenu(from) {
        const body = document.getElementById("alignPanelBody");
        const btn = (sel) => (body ? body.querySelector(sel) : null);
        const r = from ? from.getBoundingClientRect() : { left: window.innerWidth - 300, bottom: 60 };
        const items = [];
        for (const [k, f] of Object.entries(XFM_FORMATS)) {
          const b = btn(`[data-a="save"][data-v="${k}"]`);
          items.push({ label: `Save transform as ${f.label}`, disabled: !b || b.disabled, run: () => b && b.click() });
        }
        items.push({ sep: true });
        const moved = btn('[data-a="savemoved"]');
        items.push({ label: "Save moved volume…", disabled: !moved, run: () => moved && moved.click() });
        const res = btn('[data-a="resample"]');
        items.push({ label: "Resample & save…", disabled: !res, run: () => res && res.click() });
        const copy = btn('select[data-a="copyto"]');
        const targets = copy ? [...copy.options].filter((o) => o.value) : [];
        items.push({ label: "Apply the same transform to…", disabled: !targets.length, run: () => dpcCopyToMenu(copy, r) });
        const L = typeof alignUI === "object" ? alignUI.layer : null;
        openCtxMenu(items, r.left, r.bottom + 6, L ? `Save · #${layerSlot(L)} ${L.name}` : "Save · no moving volume");
      }
      // the second menu of "Apply the same transform to…": the choices of the panel's select
      function dpcCopyToMenu(select, r) {
        const items = [...select.options]
          .filter((o) => o.value)
          .map((o) => ({
            label: o.textContent,
            run: () => {
              select.value = o.value;
              select.dispatchEvent(new Event("change", { bubbles: true }));
            },
          }));
        // the first menu has just closed; the second opens at the same place once that click is over
        setTimeout(() => openCtxMenu(items, r.left, r.bottom + 6, "Apply the same transform to"), 0);
      }

      // ---------- "Use these colours for all volumes" (5.6.6, decision D9) ----------
      // The fine histogram of a volume on its display scale (0 … 1000, as computeVolumeHistogram of
      // 03_render.js: bin b counts the voxels with b <= value < b + 1, only values above 1 = above
      // background), kept on the volume until its voxel array or scale changes (an intensity volume's
      // voxels are never edited in place). Returns a Float64Array(1000).
      function dpcFineHist(L) {
        const c = L.dpcHist;
        if (c && c.data === L.data && c.scale === L.scale) return c.fine;
        const fine = new Float64Array(1000);
        const T = L.data;
        const nm = L.nanMask;
        const sc = L.scale;
        const N = T.length;
        const rr = L.realRange || [0, 1000];
        const signed = rr[0] < 0 && rr[1] > 0;
        const zeroDisp = signed ? ((0 - rr[0]) * 1000) / (rr[1] - rr[0]) : 0;
        // the same sampling as computeVolumeHistogram: every voxel up to 16 million, then every n-th
        const step = N > 16e6 ? Math.ceil(N / 16e6) : 1;
        for (let n = 0; n < N; n += step) {
          if (nm && (nm[n >> 3] & (1 << (n & 7)))) continue;
          const v = T[n] * sc;
          if (!Number.isFinite(v)) continue;
          if (signed) {
            if (Math.abs(v - zeroDisp) < 0.5) continue;
            fine[v <= 0 ? 0 : v >= 999 ? 999 : v | 0]++;
          } else if (v > 1) {
            fine[v >= 999 ? 999 : v | 0]++;
          }
        }
        L.dpcHist = { data: T, scale: sc, fine, signed };
        return fine;
      }
      // The voxels above background (bins 2 … 999 for unsigned; 0 … 999 for signed) at or below display value x
      function dpcPercentileOf(fine, x, signed = false) {
        const bStart = signed ? 0 : 2;
        let total = 0;
        let below = 0;
        const last = Math.max(bStart, Math.min(999, Math.floor(x)));
        for (let b = bStart; b < 1000; b++) {
          total += fine[b];
          if (b <= last) below += fine[b];
        }
        return total > 0 ? below / total : 0;
      }
      // The display value at fraction p of the signal voxels
      function dpcValueAtPercentile(fine, p, upper, signed = false) {
        const bStart = signed ? 0 : 2;
        let total = 0;
        for (let b = bStart; b < 1000; b++) total += fine[b];
        if (total < 10) return upper ? 1000 : 0;
        let cum = 0;
        for (let b = bStart; b < 1000; b++) {
          cum += fine[b];
          if (cum >= total * p) return upper ? b + 1 : b;
        }
        return upper ? 1000 : 999;
      }
      // v5.0d (stage D, WP7 final check): a value v on the display scale of volume `from` (0 … 1000 = its
      // realRange, see displayToReal in 01_core.js) → the display value of volume `to` that stands for the
      // same number in the file's units.
      //   INPUT  from, to: intensity layers (their realRange = [lowest, highest] value in file units);
      //          v: a number on from's display scale (it may lie below 0 or above 1000: typed windows can)
      //   OUTPUT a number on to's display scale (also possibly outside 0 … 1000)
      //   Example: from.realRange = [0, 2000], to.realRange = [0, 500], v = 300 (600 file units) → 1200
      //   (600 file units on `to`, above its highest value, which the colour bar allows).
      // A volume with one value only (lowest = highest) has no scale: v is then kept as it is.
      // DEBUG CHECK: displayToReal of the result with to's range equals displayToReal of v with from's range.
      function dpcDisplayToOther(from, to, v) {
        // each range is [lowest, highest] in file units; [0, 1000] when a layer has none (as displayToReal)
        const fromRange = from.realRange || [0, 1000];
        const toRange = to.realRange || [0, 1000];
        const fromSpan = fromRange[1] - fromRange[0];
        const toSpan = toRange[1] - toRange[0];
        // a flat volume (span 0) or a broken range cannot convert: keep the display value as it is
        const spansUsable = fromSpan !== 0 && toSpan !== 0 && Number.isFinite(fromSpan) && Number.isFinite(toSpan);
        if (!spansUsable) return v;
        // the number in file units: lowest + v / 1000 × span (displayToReal's formula)
        const fileValue = fromRange[0] + (v * fromSpan) / 1000;
        // the same number on to's display scale (realToDisplay's formula, 19_window.js)
        const toDisplay = ((fileValue - toRange[0]) * 1000) / toSpan;
        return toDisplay;
      }
      // Copies the colours of volume `src` (default: the volume the Colour card edits) to every other
      // intensity volume. mode "numbers": colour map, invert, minimum, maximum (the same numbers in the
      // file's units, dpcDisplayToOther), under / over transparency;
      // mode "percentiles": the same, but the minimum and maximum become the values at src's percentiles in
      // each volume's own voxels (so T1 and T2, or two scanners, get the same window "in percent"). Label
      // volumes, opacity, interpolation and the Merged column's colours are not changed. One step of the
      // step record (area "colours", 27_record.js): Undo and the Steps list take it back.
      function dpcUseColoursForAll(mode, src = dispLayer) {
        if (!src || src.kind !== "volume") return showToast("Select a volume first: its colours are copied");
        const others = layers.filter((L) => L.kind === "volume" && L !== src);
        if (!others.length) return showToast("Only one volume is open: nothing to copy to");
        const d = { ...layerDisp(src) };
        // the step is pushed BEFORE the change (recPush takes the `before` snapshot; Undo takes `after` then)
        recPush("colours", `Colours of ${src.name} copied to ${others.length} volume${others.length === 1 ? "" : "s"} (${mode === "percentiles" ? "same percentiles" : "same numbers"})`);
        let pLo = 0;
        let pHi = 1;
        if (mode === "percentiles") {
          const fs = dpcFineHist(src);
          const srcSigned = !!(src.dpcHist && src.dpcHist.signed);
          pLo = dpcPercentileOf(fs, d.lutMin, srcSigned);
          pHi = dpcPercentileOf(fs, d.lutMax - 1, srcSigned);
        }
        for (const L of others) {
          const t = normalizeDisp(L.disp);
          t.lutName = d.lutName;
          t.lutInvert = d.lutInvert;
          t.under = d.under;
          t.over = d.over;
          t.underMode = d.underMode;
          t.underColor = d.underColor;
          t.overMode = d.overMode;
          t.overColor = d.overColor;
          t.nanMode = d.nanMode;
          t.nanColor = d.nanColor;
          if (mode === "percentiles") {
            const f = dpcFineHist(L);
            const tgtSigned = !!(L.dpcHist && L.dpcHist.signed);
            const lo = dpcValueAtPercentile(f, pLo, false, tgtSigned);
            const hi = dpcValueAtPercentile(f, pHi, true, tgtSigned);
            t.lutMin = Math.max(0, Math.min(lo, hi - 5));
            t.lutMax = Math.min(1000, Math.max(hi, t.lutMin + 5));
          } else {
            // "Same numbers": convert through file units so every volume gets the exact same Mmin/Mmax numbers.
            t.lutMin = dpcDisplayToOther(src, L, d.lutMin);
            t.lutMax = dpcDisplayToOther(src, L, d.lutMax);
          }
          L.disp = t;
        }
        // MARVIN 1.2: when src !== dispLayer (e.g. applying from volume #3 while volume #1
        // is dispLayer), dispLayer.disp was updated in `others`, so sync live `state.*` immediately!
        if (dispLayer && dispLayer !== src && others.includes(dispLayer)) {
          syncStateFromDispLayer();
        }
        dpcColoursChanged();
        showToast(`${others.length} volume${others.length === 1 ? "" : "s"} now use${others.length === 1 ? "s" : ""} the colours of ${fileTag(src)} (${mode === "percentiles" ? "same percentiles" : "same numbers"}); Undo takes it back`);
      }
      // After a change of several volumes' colours: the pictures, the Register columns' colour lines
      function dpcColoursChanged() {
        if (typeof renderFlags === "object") renderFlags.lut = true;
        markViewsDirty(true);
        if (typeof regFilesChanged === "function") regFilesChanged();
        if (typeof regColoursChanged === "function") regColoursChanged();
      }
      // The snapshot of area "colours" of the step record: every volume's colours by layer id (the displayed
      // volume's live values come from `state`, layerDisp)
      function dpcColourSnapshot() {
        const out = {};
        for (const L of layers) if (L.kind === "volume") out[L.id] = { ...layerDisp(L) };
        return JSON.stringify(out);
      }
      function dpcColourRestore(s) {
        const o = JSON.parse(s);
        for (const L of layers) {
          if (L.kind !== "volume" || !o[L.id]) continue;
          L.disp = normalizeDisp(o[L.id]);
        }
        // the displayed volume's values live in `state`: sync them back cleanly
        if (dispLayer && o[dispLayer.id]) syncStateFromDispLayer();
        dpcColoursChanged();
      }

      // ---------- the "At the crosshair" card (5.6.7) ----------
      // Position in mm, then one row per file: number, name, value at the crosshair (or the pointer), voxel
      // indices in a quieter grey. It draws valueRows() of 12_layers.js (WP1c: the same sampling as the
      // status line and the Files list's value list, layerValueAt / regValueAt); no second sampling code.
      function dpcRenderCross() {
        const box = document.getElementById("dpCrossBody");
        const sec = document.getElementById("sec_cross");
        // v5.0d (step 9): the readout pill shows the same values (plan 5.6.7)
        dpcRenderReadout();
        if (!box || !sec || typeof valueRows !== "function") return;
        // nothing to draw while the card is neither pinned nor open (the pointer moves call this often)
        if (sec.classList.contains("dpc-unpinned") && !document.body.classList.contains("dp-touch")) return;
        // v5.0d (step 9): the empty state (no file open)
        const empty = `<div class="dpc-empty" data-cross-empty>No file open. The value of every file at the crosshair shows here.</div>`;
        if (!layers.length) {
          if (box.dataset.html !== empty) {
            box.dataset.html = empty;
            box.innerHTML = empty;
          }
          return;
        }
        let vr;
        try {
          vr = valueRows();
        } catch (err) {
          return; // no file open yet
        }
        const mode = vr.mode || (typeof readoutModeNow === "function" ? readoutModeNow() : "both");
        const fmtW = (w) => (w ? `(${w.map((v) => v.toFixed(1)).join(", ")}) mm` : "unlinked columns");
        const modeSeg = `<div class="dpc-ro-seg" role="radiogroup" aria-label="Readout mode">` +
          [["crosshair", "Cross"], ["pointer", "Ptr"], ["both", "Both"]]
            .map(([k, lbl]) => `<button type="button" role="radio" aria-checked="${mode === k}" class="dpc-ro-mbtn${mode === k ? " dp-on" : ""}" onclick="setReadoutMode('${k}')">${lbl}</button>`)
            .join("") +
          `</div>`;
        let coordsHtml = "";
        if (mode === "both") {
          coordsHtml = `<div class="dpc-ro-coords">
            <span class="dpc-ro-ck">Cross</span><span class="dpc-ro-cv">${escapeHtml(fmtW(vr.crossWorld))}</span>
            <span class="dpc-ro-ck">Ptr</span><span class="dpc-ro-cv dpc-ro-cptr">${vr.hasPointer && vr.ptrWorld ? escapeHtml(fmtW(vr.ptrWorld)) : "—"}</span>
          </div>`;
        } else if (mode === "pointer") {
          coordsHtml = `<div class="dpc-ro-coords">
            <span class="dpc-ro-ck">${vr.hasPointer ? "Ptr" : "Cross"}</span><span class="dpc-ro-cv${vr.hasPointer ? " dpc-ro-cptr" : ""}">${escapeHtml(fmtW(vr.hasPointer && vr.ptrWorld ? vr.ptrWorld : vr.crossWorld))}</span>
          </div>`;
        } else {
          coordsHtml = `<div class="dpc-ro-coords">
            <span class="dpc-ro-ck">Cross</span><span class="dpc-ro-cv">${escapeHtml(fmtW(vr.crossWorld))}</span>
          </div>`;
        }
        let html = `<div class="dpc-cross-top">${modeSeg}</div>${coordsHtml}`;
        if (mode === "both") {
          html += `<div class="dpc-readout dpc-readout-both">`;
          html += `<span class="dpc-ro-th">Volume</span><span class="dpc-ro-th dpc-ro-r">Cross</span><span class="dpc-ro-th dpc-ro-r">Ptr</span>`;
          for (const r of vr.rows) {
            const cSw = r.crossColor ? `<span class="dpc-dot" style="background:${escapeHtml(r.crossColor)}"></span> ` : "";
            const pSw = r.ptrColor ? `<span class="dpc-dot" style="background:${escapeHtml(r.ptrColor)}"></span> ` : "";
            const cTip = r.crossIjk ? `[${r.crossIjk.join(", ")}]` : "";
            const pTip = r.ptrIjk ? `[${r.ptrIjk.join(", ")}]` : r.ptrUnlinked ? "Link crosshairs is OFF" : "Hover a view";
            const pVal = r.ptrText !== null && r.ptrText !== undefined ? r.ptrText : "—";
            // NOTE: `k.nextElementSibling` stays the Crosshair value cell (`r.text`) to preserve legacy DOM checks.
            html += `<span class="dpc-k" data-cross-row="${escapeHtml(r.key)}" title="${escapeHtml(r.tag)}">${r.tagHtml}</span>` +
              `<span class="dpc-v" title="${escapeHtml(cTip)}">${cSw}${escapeHtml(r.crossText !== undefined ? r.crossText : r.text)}</span>` +
              `<span class="dpc-p${r.ptrUnlinked || pVal === "—" ? " dpc-p-dim" : ""}" title="${escapeHtml(pTip)}">${pSw}${escapeHtml(pVal)}</span>`;
          }
          html += `</div>`;
        } else {
          html += `<div class="dpc-readout">`;
          for (const r of vr.rows) {
            const sw = r.color ? `<span class="dpc-dot" style="background:${escapeHtml(r.color)}"></span> ` : "";
            html += `<span class="dpc-k" data-cross-row="${escapeHtml(r.key)}" title="${escapeHtml(r.tag)}">${r.tagHtml}</span><span class="dpc-v">${sw}${escapeHtml(r.text)}</span><span class="dpc-x">${escapeHtml(r.ijk.join(" "))}</span>`;
          }
          html += `</div>`;
        }
        if (box.dataset.html === html) return;
        box.dataset.html = html;
        box.innerHTML = html;
      }

      // ---------- the palette (5.6.1): the tool options and, when the Labels card is not pinned, the labels ----------
      // In the Mouse layout the labels bar (#labelsBar: label chips, paint label, Erase to, Pressure,
      // Dilate / Erode, Change labels…) goes into the floating palette at the bottom centre, or into the
      // Labels card when that is pinned; the Brush shape button (#btnDualBrush, Disc / Sphere) goes from the
      // rail into the palette. The Touch layout gets both back in their 5.0c places. Same nodes, ids and
      // handlers (rule 2).
      function dpcPlaceNodes() {
        const mouse = document.body.classList.contains("dp-mouse");
        const bar = document.getElementById("labelsBar");
        const pal = document.getElementById("dpPaletteLabels");
        const card = document.getElementById("secBody_labels");
        const foot = document.getElementById("editingFooter");
        const status = document.getElementById("statusLine");
        if (bar && pal && card && foot) {
          const want = !mouse ? foot : dpcPinned("labels", "display") && dpcWs() === "display" ? card : pal;
          if (bar.parentElement !== want) {
            if (want === foot && status) foot.insertBefore(bar, status);
            else want.appendChild(bar);
          }
        }
        // v5.0d (step 9): the memory text (#memUse, 19_window.js updateMemoryText) goes into the readout in the
        // Mouse layout (shown there only near the memory limit, css/ui50.css) and back to the end of the
        // status line in the Touch layout
        const mem = document.getElementById("memUse");
        const ro = document.getElementById("dpReadout");
        if (mem && ro && status) {
          const wantMem = mouse ? ro : status;
          if (mem.parentElement !== wantMem) wantMem.appendChild(mem);
        }
        const dual = document.getElementById("btnDualBrush");
        const tool = document.getElementById("dpPaletteTool");
        const segGroup = document.getElementById("tool_fill3d") ? document.getElementById("tool_fill3d").parentElement : null;
        if (dual && tool && segGroup) {
          const want = mouse ? tool : segGroup;
          if (dual.parentElement !== want) want.appendChild(dual);
        }
        dpcPaletteShown();
      }
      // The palette is drawn when it holds something: the labels bar (a segmentation is open, Display) or a
      // tool option of the tool in use
      function dpcPaletteShown() {
        const p = document.getElementById("dpPalette");
        if (!p) return;
        const bar = document.getElementById("labelsBar");
        const hasLabels = !!bar && p.contains(bar) && !!labelVolume && dpcWs() === "display";
        const paintTool = typeof state === "object" && state.interactionMode === "paint" && /^(brush|erase)$/.test(state.activeTool);
        const hasTool = !!labelVolume && dpcWs() === "display" && paintTool;
        document.getElementById("dpPaletteTool").classList.toggle("hidden", !hasTool);
        p.classList.toggle("dpc-palette-off", !(hasLabels || hasTool));
      }

      // ---------- v5.0d (stage D, WP6, step 9): the hint pill and the readout (plan 5.6.7) ----------
      // In the Mouse layout the 5.0c status line (#statusLine) is not drawn (css/ui50.css); it keeps every id
      // and is still written (the tests and the Touch layout read it). Two floating parts replace it:
      //   #dpHint    bottom left, right of the rail: the first two parts of the hint (#hintLine's text, parts
      //              joined by " · ", written by updateHint in 20_ui50.js); the whole hint is its tip
      //   #dpReadout bottom right (left of the dock when the dock is shown): the position and the value of every
      //              file at the crosshair or under the pointer, "+0.5 +0.5 +0.5 mm  #1 589.5  #2 412.0  #4 → 17 ·
      //              Hippocampus" (the "·" between files is drawn by the CSS, so it is not a word); a click opens
      //              the "At the crosshair" card above it. Its tip has the head of the value list, the native
      //              size and the memory. #memUse sits in it (dpcPlaceNodes) and shows only near the limit.
      // Both are hidden while no file is open, on the start screen and while a text page (Instructions,
      // Examples, About) is open (css).
      // the first two parts of the hint ("Click or drag: move the crosshair · Space + drag: pan")
      function dpcHintShort(text) {
        const parts = String(text || "").split(" · ");
        return parts.slice(0, 2).join(" · ");
      }
      // Called by updateHint (20_ui50.js) after it wrote #hintLine, and by dpcRenderReadout
      function dpcRenderHint() {
        const pill = document.getElementById("dpHint");
        const line = document.getElementById("hintLine");
        if (!pill || !line) return;
        const full = line.textContent;
        const short = dpcHintShort(full);
        const show = document.body.classList.contains("dp-mouse") && layers.length > 0 && !!short;
        pill.classList.toggle("hidden", !show);
        if (pill.textContent !== short) pill.textContent = short;
        // the tip (bindTips, 20_ui50.js) shows the whole hint when it has more than these two parts
        const tip = full !== short ? full : "";
        if ((pill.dataset.tip || "") !== tip) {
          if (tip) pill.dataset.tip = tip;
          else delete pill.dataset.tip;
        }
        dpcFootSoon();
      }
      // one file's part of the readout: "#n value" for a volume, "#n → label" for a label file or the
      // segmentation (whose number is "Seg")
      function dpcReadoutRowHtml(r) {
        const num = r.L === "seg" ? "Seg" : r.L ? `#${layerSlot(r.L)}` : escapeHtml(r.tag);
        const isLabel = r.L === "seg" || (r.L && r.L.kind === "labels");
        const arrow = isLabel ? "→ " : "";
        const sw = r.color ? `<span class="dpc-dot" style="background:${escapeHtml(r.color)}"></span>` : "";
        return `<span class="dpc-ro-v" data-ro-row="${escapeHtml(r.key)}"><b>${num}</b> ${sw}${arrow}${escapeHtml(r.text)}</span>`;
      }
      // "(+0.5, -1.0, +2.0) mm" in the head of the value list -> "+0.5 -1.0 +2.0 mm"; "" when the head has no
      // single position (Register without linked crosshairs: each column has its own)
      function dpcReadoutPos(head) {
        const m = /\(([^,()]+), ([^,()]+), ([^,()]+)\) mm/.exec(String(head || ""));
        if (!m) return "";
        const signed = (x) => (x.trim().startsWith("-") ? x.trim() : `+${x.trim()}`);
        return `${signed(m[1])} ${signed(m[2])} ${signed(m[3])} mm`;
      }
      function dpcRenderReadout() {
        const ro = document.getElementById("dpReadout");
        if (!ro) return;
        const show = document.body.classList.contains("dp-mouse") && layers.length > 0 && typeof valueRows === "function";
        ro.classList.toggle("hidden", !show);
        if (!show) return dpcFootSoon();
        let vr;
        try {
          vr = valueRows();
        } catch (err) {
          return;
        }
        // the files in number order (#1 first), the segmentation last
        const rows = vr.rows.slice().sort((a, b) => (a.L === "seg" ? 1e9 : a.L ? layerSlot(a.L) : 1e8) - (b.L === "seg" ? 1e9 : b.L ? layerSlot(b.L) : 1e8));
        const pos = dpcReadoutPos(vr.head);
        const html = rows.map(dpcReadoutRowHtml).join("");
        const posEl = document.getElementById("dpReadoutPos");
        const valsEl = document.getElementById("dpReadoutVals");
        if (posEl && posEl.textContent !== pos) posEl.textContent = pos;
        if (valsEl && valsEl.dataset.html !== html) {
          valsEl.dataset.html = html;
          valsEl.innerHTML = html;
        }
        // MARVIN 1.3: synchronized pointer readout in the bottom strip when mode is "both"
        // and the pointer is hovering over a slice (hidden when not hovering so zero extra words in Minimal).
        let ptrEl = document.getElementById("dpReadoutPtr");
        if (!ptrEl && ro && valsEl) {
          ptrEl = document.createElement("span");
          ptrEl.id = "dpReadoutPtr";
          ptrEl.className = "dpc-ro-ptr hidden";
          valsEl.insertAdjacentElement("afterend", ptrEl);
        }
        if (ptrEl) {
          const showPtr = vr.mode === "both" && vr.hasPointer && Array.isArray(vr.ptrWorld);
          ptrEl.classList.toggle("hidden", !showPtr);
          if (showPtr) {
            const signed = (n) => (n >= 0 ? `+${n.toFixed(1)}` : n.toFixed(1));
            const pCoords = `${signed(vr.ptrWorld[0])} ${signed(vr.ptrWorld[1])} ${signed(vr.ptrWorld[2])} mm`;
            const activeRow = rows.find((r) => r.L === selectedLayer && !r.ptrUnlinked && r.ptrText !== null) || rows.find((r) => !r.ptrUnlinked && r.ptrText !== null);
            const pText = activeRow ? `Ptr ${pCoords} · ${activeRow.ptrText}` : `Ptr ${pCoords}`;
            if (ptrEl.textContent !== pText) ptrEl.textContent = pText;
          }
        }
        // the tip: the head of the value list, the native size and the memory (both of the status line)
        const size = document.getElementById("nativeSize");
        const mem = document.getElementById("memUse");
        const tip = [vr.head, size ? size.textContent : "", mem ? mem.textContent : "", "Click: the card At the crosshair"].filter(Boolean).join(" · ");
        if (ro.dataset.tip !== tip) ro.dataset.tip = tip;
        dpcFootSoon();
      }
      // The bottom band: hint pill (left), palette (centre), readout (right). When the palette would meet the
      // hint or the readout, it moves up one row (class dpc-palette-up). Then the views get their --dpc-foot
      // again (dpcPlaceCornerTexts), only when a part of the band changed its place. Throttled to one
      // animation frame: the readout changes with every pointer move.
      function dpcFootSoon() {
        if (dpc.footFrame) return;
        dpc.footFrame = requestAnimationFrame(() => {
          dpc.footFrame = 0;
          dpcPlaceFoot();
        });
      }
      function dpcPlaceFoot() {
        const pal = document.getElementById("dpPalette");
        if (!pal) return;
        const hintEl = document.getElementById("dpHint");
        const ro = dpcDrawnRect(document.getElementById("dpReadout"));
        // v5.0d (stage D, WP6, step 10): in a narrow window (1024 px with the dock, XL text) the readout reached
        // over the hint pill. The readout (the values at the crosshair) keeps its width; the hint pill ends 8 px
        // before it and is cut with "…" (its whole text is its tip); with less than 64 px left it is not drawn
        // (class dpc-hint-squeezed). Reset first, so a wider window gives the hint its CSS width back.
        if (hintEl) {
          hintEl.style.maxWidth = "";
          hintEl.classList.toggle("dpc-hint-squeezed", false);
        }
        // (step 10) the readout's value list: fades at its right edge when it is wider than the pill
        const vals = document.getElementById("dpReadoutVals");
        if (vals) vals.classList.toggle("dpc-ro-cut", !!ro && vals.scrollWidth > vals.clientWidth + 1);
        let hint = dpcDrawnRect(hintEl);
        if (hint && ro && hint.right > ro.left - 8) {
          const room = Math.floor(ro.left - 8 - hint.left);
          if (room < 64) hintEl.classList.toggle("dpc-hint-squeezed", true);
          else hintEl.style.maxWidth = `${room}px`;
          hint = dpcDrawnRect(hintEl);
        }
        // the palette's place in its bottom row (the class off), to see whether it fits beside the others
        const wasUp = pal.classList.contains("dpc-palette-up");
        if (wasUp) pal.classList.remove("dpc-palette-up");
        const pr = dpcDrawnRect(pal);
        const meetsX = (a, b) => !!a && !!b && a.left < b.right + 8 && b.left < a.right + 8;
        const up = !!pr && (meetsX(pr, hint) || meetsX(pr, ro));
        pal.classList.toggle("dpc-palette-up", up);
        // a signature of the band in 8 px steps: the views are placed again only when it changed
        const q = (r) => (r ? [r.left, r.top, r.right].map((x) => Math.round(x / 8)).join(",") : "-");
        const sig = [q(hint), q(ro), q(dpcDrawnRect(pal)), up].join("|");
        if (sig === dpc.footSig) return;
        dpc.footSig = sig;
        dpcPlaceCornerTexts();
      }

      // ---------- v5.0d (stage D, WP6, step 9): the help layer "What is what" (plan 5.6.0 rule 9) ----------
      // Help ▸ What is what (Mouse layout): the page dims and each group that is on screen gets a tag with its
      // name and one line. [selector, name, line]; the first element of the selector that is drawn gets the
      // tag. A click anywhere or Esc closes the layer. The key ? keeps opening the keyboard shortcuts.
      const DPC_HELP_TAGS = [
        ["#dpTopbar", "Files", "One chip per open file: click to select it, click again for its colours"],
        ["#wsSwitch", "Workspace", "Display: look and segment. Register: line volumes up"],
        [".dp-top-actions", "Actions", "Undo, redo, Save, history, Help (version, licences), Settings"],
        ["#toolStrip", "Tools", "One tool is in use; the small letter is its key"],
        ["#dpShowBtn", "Show", "Which cards stay pinned at the right: Minimal or Everything"],
        ["#dpcRegRail", "Register", "Rows, link and the steps of the registration"],
        ["#leftBar", "Pinned cards", "They stay open; the pictures make room for them"],
        ["#dpPalette", "Palette", "The options of the tool in use and the labels"],
        ["#panelSagittal .dp-view-head > div:first-child", "View", "Name and slice; its buttons show while the mouse is on it"],
        ["#panelFourth .dp-seg-tabs", "3D or profile", "The 3D scene, or the values along a line"],
        ["#regCols .dp-reg-head", "Column", "One volume: T = target, M = moving, its colours"],
        ["#dpHint", "Hint", "What the mouse does with the tool in use"],
        ["#dpReadout", "Readout", "Position and values at the crosshair; click for the card"],
      ];
      function dpcHelpLayer(open) {
        const layer = document.getElementById("dpHelpLayer");
        if (!layer) return;
        if (!open || !document.body.classList.contains("dp-mouse")) {
          layer.classList.add("hidden");
          layer.innerHTML = "";
          return;
        }
        const W = window.innerWidth;
        const H = window.innerHeight;
        let html = "";
        for (const [sel, name, line] of DPC_HELP_TAGS) {
          const el = [...document.querySelectorAll(sel)].find((e) => dpcDrawnRect(e) && !e.closest(".hidden, .dpc-unpinned"));
          if (!el) continue;
          const r = el.getBoundingClientRect();
          // below a part at the top, right of the rail, above a part at the bottom, inside a large part
          let x = r.left + 8;
          let y = r.bottom + 8;
          if (sel === "#toolStrip") {
            x = r.right + 10;
            y = r.top + 40;
          } else if (r.top > H - 120) y = r.top - 54;
          else if (r.height > 200) y = r.top + 40;
          html += `<div class="dpc-helptag dpc-float" data-help-tag="${escapeHtml(name)}" style="left:${Math.round(Math.max(8, Math.min(x, W - 260)))}px;top:${Math.round(Math.max(8, Math.min(y, H - 60)))}px"><b>${escapeHtml(name)}</b><small>${escapeHtml(line)}</small></div>`;
        }
        layer.innerHTML = html + `<div class="dpc-helpclose dpc-float">Click anywhere or press Esc to close</div>`;
        layer.classList.remove("hidden");
        // tags that meet an earlier one move down below it (sorted by their top)
        const tags = [...layer.querySelectorAll(".dpc-helptag")].sort((a, b) => a.offsetTop - b.offsetTop);
        const placed = [];
        for (const t of tags) {
          for (let pass = 0; pass < tags.length; pass++) {
            const r = t.getBoundingClientRect();
            const hit = placed.find((q) => r.left < q.right && q.left < r.right && r.top < q.bottom && q.top < r.bottom);
            if (!hit) break;
            t.style.top = `${Math.round(hit.bottom + 4)}px`;
          }
          placed.push(t.getBoundingClientRect());
        }
      }
      function dpcHelpLayerOpen() {
        const layer = document.getElementById("dpHelpLayer");
        return !!layer && !layer.classList.contains("hidden");
      }
