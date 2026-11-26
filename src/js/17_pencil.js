      /*************************************************************************
       * 22. APPLE PENCIL AND OTHER PENS: hold-to-erase button, pressure
       *************************************************************************/
      // What a web page gets from an Apple Pencil (iPadOS Safari, and Chrome on iPad which
      // uses the same engine): pointer events with pointerType "pen", pressure (0..1),
      // tilt, and hover moves on iPads with M2 or newer (Pencil Pro, Pencil 2nd gen). The
      // Pencil's double-tap and squeeze gestures are NOT given to web pages, so MARVIN
      // uses on-screen controls instead:
      //   * "Hold to erase": while a finger of the other hand holds this button, the Pencil
      //     draws the erase variant of the active tool (erase to the "Erase to" label).
      //   * "Pressure": optional; the brush radius follows the pressure (40 % to 100 %).
      //   * Palm rejection: once a pen has touched the screen, single fingers navigate
      //     instead of painting; two fingers always pinch-zoom and pan.
      const PEN_PREF_KEY = "marvin-pen"; // MARVIN 1.0: was "mni-displaypad-pen" (copied once, 00a_storage_names.js)
      const penPrefs = { pressure: false };
      try {
        Object.assign(penPrefs, JSON.parse(localStorage.getItem(PEN_PREF_KEY) || "{}"));
      } catch (e) {}
      function savePenPrefs() {
        try {
          localStorage.setItem(PEN_PREF_KEY, JSON.stringify(penPrefs));
        } catch (e) {}
      }
      // Brush radius factor for a pointer event (1 = the set radius)
      function pressureFactor(e) {
        if (!penPrefs.pressure || !e || e.pointerType !== "pen") return 1;
        const p = e.pressure;
        if (!(p > 0)) return 1;
        return 0.4 + 0.6 * Math.min(1, p);
      }
      function togglePressure(force) {
        penPrefs.pressure = typeof force === "boolean" ? force : !penPrefs.pressure;
        savePenPrefs();
        syncPenControls();
        showToast(penPrefs.pressure ? "Pen pressure on: light strokes paint with a smaller brush (40 % to 100 % of the radius)" : "Pen pressure off: the brush always has the set radius");
      }
      function syncPenControls() {
        const b = document.getElementById("btnPressure");
        if (b) {
          b.classList.toggle("dp-on", penPrefs.pressure);
          b.setAttribute("aria-pressed", penPrefs.pressure ? "true" : "false");
        }
        const h = document.getElementById("btnHoldErase");
        if (h) h.classList.toggle("dp-on", eraseHold);
      }
      function setEraseHold(on) {
        if (eraseHold === on) return;
        eraseHold = on;
        syncPenControls();
      }
      function bindPencilControls() {
        const h = document.getElementById("btnHoldErase");
        if (h) {
          h.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            try {
              h.setPointerCapture(e.pointerId);
            } catch (err) {}
            setEraseHold(true);
          });
          for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) h.addEventListener(type, () => setEraseHold(false));
          h.addEventListener("contextmenu", (e) => e.preventDefault());
          // a click without holding (mouse, keyboard) does nothing harmful
          h.addEventListener("click", (e) => e.preventDefault());
        }
        // safety: the button never stays "held" when the page loses focus
        window.addEventListener("blur", () => setEraseHold(false));
        document.addEventListener("visibilitychange", () => document.hidden && setEraseHold(false));
        syncPenControls();
      }

      // ---------- floating panels (Layers, Transform): drag them by their title bar ----------
      function bindFloatPanels() {
        for (const el of document.querySelectorAll(".dp-float-panel")) {
          const head = el.querySelector(".dp-float-head");
          if (!head) continue;
          let drag = null;
          head.addEventListener("pointerdown", (e) => {
            if (e.target.closest("button, input, select")) return;
            const r = el.getBoundingClientRect();
            drag = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top };
            try {
              head.setPointerCapture(e.pointerId);
            } catch (err) {}
            e.preventDefault();
          });
          head.addEventListener("pointermove", (e) => {
            if (!drag || e.pointerId !== drag.id) return;
            const w = el.offsetWidth,
              h = head.offsetHeight;
            const x = Math.max(4 - w + 80, Math.min(window.innerWidth - 80, e.clientX - drag.dx));
            const y = Math.max(4, Math.min(window.innerHeight - h - 4, e.clientY - drag.dy));
            el.style.left = `${x}px`;
            el.style.top = `${y}px`;
            el.style.right = "auto";
          });
          for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) head.addEventListener(type, () => (drag = null));
        }
      }

      // ---------- Workstation / Instructions / About tabs ----------
      function switchMainTab(name) {
        const tab = ["instructions", "examples", "about"].includes(name) ? name : "workspace";
        const ws = tab === "workspace";
        document.getElementById("workspacePanel").style.display = ws ? "flex" : "none";
        document.getElementById("editingFooter").style.display = ws ? "flex" : "none";
        document.getElementById("instructionsPanel").style.display = tab === "instructions" ? "block" : "none";
        document.getElementById("aboutPanel").style.display = tab === "about" ? "block" : "none";
        const ex = document.getElementById("examplesPanel");
        if (ex) ex.style.display = tab === "examples" ? "block" : "none";
        for (const [id, t] of [["workspaceTab", "workspace"], ["instructionsTab", "instructions"], ["examplesTab", "examples"], ["aboutTab", "about"]])
          document.getElementById(id).setAttribute("aria-selected", String(tab === t));
        // the floating Layers / Transform panels belong to the views: hidden while a text tab is open;
        // shortcuts and drawing pause too (dp-guide-open)
        document.body.classList.toggle("dp-guide-open", !ws);
        if (ws) requestAnimationFrame(refreshAllViews);
      }
