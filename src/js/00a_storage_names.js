      /*************************************************************************
       * 1A. BROWSER-STORAGE NAMES OF MARVIN, AND THE ONE-TIME COPY FROM DISPLAYPAD
       *************************************************************************/
      // MARVIN 1.0 (LP4, plan 11.1): the app was called MNI DisplayPad up to version 5.0d; it is now MARVIN.
      // Its own localStorage entries get new names ("marvin-…"). So that the settings, keys, pen choice
      // and layout a user made with 5.0d keep working, each old entry is copied once to its new name,
      // the first time a MARVIN page runs in that browser (same address). The old entries are left in
      // place, so a 5.0d page opened from the same address still finds them.
      //
      // Not renamed on purpose (internal names the user never sees; renaming them would lose data):
      //   the IndexedDB database "mni-displaypad-history" (segmentations, versions, projects),
      //   the Web Lock names "mni-displaypad:<id>", and the folder-picker ids "mni-displaypad-…" with
      //   which the browser remembers the last folder of each picker.
      //
      // MARVIN_STORAGE_RENAMES: [new name, old name] for each localStorage entry.
      const MARVIN_STORAGE_RENAMES = [
        ["marvin-settings", "mni-displaypad-settings"], // Settings (21_settings.js)
        ["marvin-keys", "mni-displaypad-keys"], // the user's own keys (35_keys.js)
        ["marvin-pen", "mni-displaypad-pen"], // pen pressure (17_pencil.js)
        ["marvin-leftbar", "mni-displaypad-leftbar"], // dock width and folded sections (18_leftbar.js)
        ["marvin-layout", "mni-displaypad-layout"], // pins, presets, drawer (34_canvasplus.js)
      ];
      // Set to "1" once the copy has run, so it never runs again: without it, a key the user removed
      // in MARVIN (for example "Reset all keys" removes "marvin-keys") would come back from the old entry.
      const MARVIN_STORAGE_COPIED_KEY = "marvin-storage-copied";

      // Copy every old entry that has no new entry yet, once per browser. Returns the number of entries
      // copied (0 when it already ran, when there is nothing old, or when storage is blocked).
      // DEBUG CHECK: in a browser that used 5.0d, localStorage.getItem("marvin-settings") equals
      // localStorage.getItem("mni-displaypad-settings") after the first start of MARVIN.
      function marvinCopyOldStorage() {
        let copied = 0;
        try {
          if (localStorage.getItem(MARVIN_STORAGE_COPIED_KEY) === "1") return 0;
          for (const [newName, oldName] of MARVIN_STORAGE_RENAMES) {
            const oldValue = localStorage.getItem(oldName);
            if (oldValue !== null && localStorage.getItem(newName) === null) {
              localStorage.setItem(newName, oldValue);
              copied++;
            }
          }
          localStorage.setItem(MARVIN_STORAGE_COPIED_KEY, "1");
        } catch (e) {
          // private window, blocked or full storage: nothing is copied; every reader falls back to its
          // defaults, as it already did when storage was blocked
        }
        return copied;
      }
      // Runs while the page's script is read, before 17_pencil.js, 18_leftbar.js, 21_settings.js,
      // 34_canvasplus.js and 35_keys.js read their entries.
      const MARVIN_STORAGE_COPIED_AT_START = marvinCopyOldStorage();
