// Document tabs: one window holds many sequences, like browser tabs.
// A tab can be dragged out to become its own window, and dragged back onto
// another window's tab strip. The main process does the cross-window part,
// because drag events never leave the window they started in.
(function () {
  const DRAG_START_PX = 5; // pointer slop before a click counts as a drag
  const TEAR_OFF_PX = 45; // how far below/above the strip means "pull out"

  let counter = 0;
  const docs = [];
  let activeId = null;
  let strip, docsHolder, dragHint;

  const docById = (id) => docs.find((d) => d.id === id);
  const getActive = () => docById(activeId);

  function buildChrome() {
    document.body.classList.add("ove-has-tabs");
    strip = document.createElement("div");
    strip.id = "ove-tabstrip";
    docsHolder = document.createElement("div");
    docsHolder.id = "ove-docs";
    document.body.insertBefore(strip, document.body.firstChild);
    document.body.insertBefore(docsHolder, strip.nextSibling);

    const newBtn = document.createElement("button");
    newBtn.id = "ove-newtab";
    newBtn.title = "New sequence";
    newBtn.textContent = "+";
    // the same empty scratch sequence a window opened with no file starts on
    newBtn.addEventListener("click", () => addDoc({ seqJson: { circular: true } }));
    strip.appendChild(newBtn);

    // the dark-mode button lived in the top-right of the page; park it in the strip
    const darkBtn = document.querySelector(".darkModeBtn");
    if (darkBtn) {
      darkBtn.classList.add("ove-in-strip");
      strip.appendChild(darkBtn);
    }

    dragHint = document.createElement("div");
    dragHint.id = "ove-drag-hint";
    dragHint.textContent = "Release to open in a new window";
    document.body.appendChild(dragHint);

    // The left navigation sits beside the editor and reads its panel layout,
    // so it is built with the rest of the chrome and refreshed whenever the
    // tab in front changes (#61).
    if (window.oveSidebar) window.oveSidebar.build();
    // the panel header buttons anchor themselves to each panel's tab row and
    // keep up with React on their own, so they need no refresh from here
    if (window.ovePanelIcons) window.ovePanelIcons.build();
  }

  // ---------------------------------------------------------------- render
  function renderStrip() {
    [...strip.querySelectorAll(".ove-tab")].forEach((el) => el.remove());
    const darkBtn = strip.querySelector(".darkModeBtn");
    const newBtn = strip.querySelector("#ove-newtab");
    docs.forEach((doc) => {
      const tab = document.createElement("div");
      tab.className = "ove-tab" + (doc.id === activeId ? " ove-tab-active" : "");
      tab.title = doc.filePath || doc.name;
      tab.dataset.id = doc.id;

      const icon = document.createElement("span");
      icon.className = "bp3-icon-standard bp3-icon-document ove-tab-icon";
      tab.appendChild(icon);

      const label = document.createElement("span");
      label.className = "ove-tab-name";
      label.textContent = doc.name;
      tab.appendChild(label);

      // A tab with unsaved changes shows a filled dot where its close button
      // is; hovering turns the dot back into a ×, so closing still takes one
      // click. The point is to see which of six tabs still needs saving
      // before clicking anything (#8).
      const dirty = window.oveUnsaved && window.oveUnsaved.isDirty(doc);
      if (dirty) tab.classList.add("ove-tab-dirty");

      const close = document.createElement("button");
      close.className = "ove-tab-close";
      close.title = dirty ? "Close tab (unsaved changes)" : "Close tab";
      close.textContent = "×";
      close.addEventListener("pointerdown", (e) => e.stopPropagation());
      close.addEventListener("click", (e) => {
        e.stopPropagation();
        closeDoc(doc.id);
      });
      tab.appendChild(close);

      tab.addEventListener("pointerdown", (e) => onTabPointerDown(e, doc, tab));
      tab.addEventListener("auxclick", (e) => {
        if (e.button === 1) closeDoc(doc.id); // middle-click closes
      });
      tab.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        window.api.send("ove_tabContextMenu", { docId: doc.id, payload: serialize(doc) });
      });
      strip.insertBefore(tab, newBtn || darkBtn || null);
    });
  }

  function activate(id) {
    const doc = docById(id);
    if (!doc) return;
    // Before anything is hidden: a display:none element reports a scroll
    // position of 0 and has lost the real one, so the tab being left has to
    // be read now, not when it is torn down a tick later (#23).
    const leaving = getActive();
    if (leaving && leaving !== doc) rememberScroll(leaving);
    activeId = id;
    docs.forEach((d) => d.container.classList.toggle("ove-doc-active", d.id === id));
    window.oveSetWindowTitle(doc.name);
    renderStrip();
    if (window.oveSidebar) window.oveSidebar.refresh();
    scheduleMount();
  }

  // An editor is built the first time its tab is shown, and always in its own
  // tick: mounting two of them inside one React update re-enters the shared
  // store and throws "maximum update depth exceeded". Opening several files at
  // once therefore only builds the one that ends up in front.
  // Only the visible tab has a live editor. Two OVE editors mounted at once
  // fight over the single shared redux store and one of them tears the other
  // down, so a hidden tab is unmounted instead. Its state (panels, selection,
  // undo history) stays in the store under its own editorName, and its
  // sequence is kept here, so showing it again restores what you had.
  let mountTimer = null;

  function unmount(doc) {
    if (!doc.editor) return;
    try {
      doc.seqJson = JSON.parse(JSON.stringify(doc.editor.getState().sequenceData));
    } catch (e) {
      /* keep the previous snapshot */
    }
    try {
      doc.editor.close(); // also detaches the container, so make a fresh one
    } catch (e) {
      /* already gone */
    }
    doc.editor = null;
    const fresh = document.createElement("div");
    fresh.className = doc.container.className;
    docsHolder.appendChild(fresh);
    doc.container = fresh;
    doc.hasMounted = true;
  }

  function scheduleMount() {
    if (mountTimer) return;
    mountTimer = setTimeout(() => {
      mountTimer = null;
      const doc = getActive();
      if (!doc) return;
      docs.forEach((d) => {
        if (d !== doc) unmount(d);
      });
      doc.container.classList.add("ove-doc-active");
      if (!doc.editor) {
        try {
          window.oveMakeEditor(doc.container, doc, doc.hasMounted);
        } catch (e) {
          console.error("could not open this sequence:", e);
          window.toastr && window.toastr.error(`Could not open "${doc.name}"`);
          return;
        }
      }
      window.editor = doc.editor; // the alignment + cloning code reads this
      window.oveActiveEditorName = doc.editorName;
      if (window.oveCloning) window.oveCloning.setEditor(doc.editor);
      restoreScroll(doc);
      applySavedEnzymes(doc);
      // the nav reads the editor's panel layout, which only exists once the
      // editor is mounted
      if (window.oveSidebar) window.oveSidebar.refresh();
    }, 0);
  }

  // An enzyme set saved with the file (a COMMENT line) is what the map
  // should show when the file is opened -- including enzymes that do not cut,
  // which is the whole reason for choosing them.
  function applySavedEnzymes(doc) {
    if (!doc.editor || !window.oveEnzymeSet) return;
    try {
      const state = doc.editor.getState();
      const names = window.oveEnzymeSet.read(state.sequenceData);
      if (!names.length) return;
      const already = window.oveEnzymeSet.fromFilter((state.restrictionEnzymes || {}).filteredRestrictionEnzymes);
      if (already.length === names.length && already.every((n) => names.includes(n))) return;
      doc.editor.updateEditor({ restrictionEnzymes: { filteredRestrictionEnzymes: window.oveEnzymeSet.toFilter(names) } });
    } catch (e) {
      console.warn("could not restore the saved enzyme set", e);
    }
  }

  // ------------------------------------------------- where each tab was
  // Switching tabs tears the editor down and builds it again, so the row
  // view's scroll position goes with it. Keep it on the doc and put it back,
  // or every switch drops you at base 1 (#23).
  const SCROLL_TRIES = 40; // ~40 frames, about two thirds of a second

  function rowViewOf(doc) {
    const S = window.oveScrollMemory;
    return S ? S.rowViewIn(doc && doc.container) : null;
  }

  function rememberScroll(doc) {
    const S = window.oveScrollMemory;
    if (!S) return;
    const where = S.capture(rowViewOf(doc));
    // Only overwrite when there was something to read: an editor torn down
    // before its row view ever rendered must not wipe what we already know.
    if (where !== null) doc.scrollFraction = where;
  }

  // The row view renders a frame or two after the editor is created, and is
  // not scrollable until it has its rows, so this retries until it takes.
  function restoreScroll(doc) {
    const S = window.oveScrollMemory;
    if (!S || !doc || !(doc.scrollFraction > 0)) return;
    const want = doc.scrollFraction;
    let tries = 0;
    const tick = () => {
      // the user moved on; whatever that tab shows now is not ours to set
      if (doc !== getActive()) return;
      if (S.restore(rowViewOf(doc), want)) return;
      if (++tries < SCROLL_TRIES) window.requestAnimationFrame(tick);
    };
    window.requestAnimationFrame(tick);
  }

  // Nothing tells us when a sequence changes -- the edit happens inside the
  // editor's own store -- so the strip checks. Only the answer to "which tabs
  // are dirty" is compared, and a rebuild only happens when it changes, so
  // this costs a string comparison a second.
  let dirtySig = "";
  function watchDirty() {
    setInterval(() => {
      if (!window.oveUnsaved || !strip) return;
      const sig = window.oveUnsaved.dirtySignature(docs);
      if (sig === dirtySig) return;
      dirtySig = sig;
      renderStrip();
    }, 1000);
  }

  // ------------------------------------------------------------- doc list
  function nameFor(seqJson, filePath) {
    if (filePath) return filePath.slice(filePath.lastIndexOf("/") + 1);
    return (seqJson && seqJson.name) || "Untitled Sequence";
  }

  // Parsers that had to guess (the tagged-text reader, mostly) attach what
  // they were unsure about here. Say it out loud rather than silently dropping
  // a feature: these files are hand-maintained and they drift.
  function warn(title, messages) {
    if (!messages || !messages.length) return;
    if (!window.toastr) return;
    // OVE's toastr is a thin wrapper over Blueprint's toaster: (message,
    // options), not jQuery toastr's (message, title, options). One toast per
    // warning, so a long one does not push the others off screen.
    messages.forEach((message) => {
      window.toastr.warning(`${title}: ${message}`, { timeout: 15000 });
    });
  }

  function addDoc({ seqJson, filePath, activate: makeActive = true }) {
    const id = `doc${++counter}`;
    if (seqJson && seqJson.__taggedWarnings) {
      warn("Read as tagged text", seqJson.__taggedWarnings);
      delete seqJson.__taggedWarnings;
    }
    const container = document.createElement("div");
    container.className = "ove-doc";
    docsHolder.appendChild(container);
    const doc = {
      id,
      editorName: `OveEditor_${id}`,
      name: nameFor(seqJson, filePath),
      filePath: filePath || undefined,
      seqJson: seqJson || { circular: true },
      container,
      editor: null,
    };
    docs.push(doc);
    // every sequence you open feeds the auto-annotate parts library (#48)
    if (window.ovePartsLibrary) window.ovePartsLibrary.harvest(doc.seqJson);
    if (makeActive || docs.length === 1) activate(id);
    else renderStrip();
    return doc;
  }

  // Close with the unsaved-changes guard in front of it (#8). Everything the
  // user can click goes through here: the ×, middle-click, the tab context
  // menu, and the main process when a window or the app is closing.
  async function closeDoc(id) {
    const doc = docById(id);
    if (!doc) return false;
    const guard = window.oveUnsaved;
    if (guard && !(await guard.confirmClose(doc, window.oveSaveDoc))) return false;
    forceCloseDoc(id);
    return true;
  }

  function forceCloseDoc(id) {
    const i = docs.findIndex((d) => d.id === id);
    if (i === -1) return;
    const [doc] = docs.splice(i, 1);
    try {
      if (doc.editor && doc.editor.close) doc.editor.close();
    } catch (e) {
      /* already gone */
    }
    doc.container.remove();
    if (!docs.length) {
      window.api.send("ove_closeThisWindow"); // last tab closed: close the window
      return;
    }
    activate(docs[Math.min(i, docs.length - 1)].id);
  }

  function renameDoc(id, name) {
    const doc = docById(id);
    if (!doc || !name) return;
    doc.name = name;
    if (id === activeId) window.oveSetWindowTitle(name);
    renderStrip();
  }

  // What this window should reopen as next time (#7): its file-backed tabs, in
  // strip order, and which one was in front. Tabs with no file are left out —
  // there is nothing to reopen them from.
  function sessionSnapshot() {
    const active = getActive();
    return {
      paths: docs.filter((d) => d.filePath).map((d) => d.filePath),
      activePath: active && active.filePath,
    };
  }

  // everything another window needs to re-create this tab
  function serialize(doc) {
    const sd = doc.editor ? doc.editor.getState().sequenceData : doc.seqJson;
    return {
      seqJson: JSON.parse(JSON.stringify(sd)),
      filePath: doc.filePath,
      name: doc.name,
    };
  }

  // --------------------------------------------------------------- drag
  let drag = null;

  function onTabPointerDown(e, doc, tab) {
    if (e.button !== 0) return;
    activate(doc.id);
    // pointer capture keeps the move/up events coming even outside the window
    try {
      tab.setPointerCapture(e.pointerId);
    } catch (err) {
      /* some pointer ids cannot be captured; the window listeners still fire */
    }
    drag = {
      doc,
      tab,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      torn: false,
    };
  }

  function onPointerMove(e) {
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_START_PX) return;
    drag.moved = true;
    drag.tab.classList.add("ove-tab-dragging");

    const stripBox = strip.getBoundingClientRect();
    const outside =
      e.clientY > stripBox.bottom + TEAR_OFF_PX ||
      e.clientY < stripBox.top - TEAR_OFF_PX ||
      e.clientX < -TEAR_OFF_PX ||
      e.clientX > window.innerWidth + TEAR_OFF_PX;

    if (outside) {
      drag.torn = true;
      dragHint.classList.add("ove-visible");
      dragHint.textContent =
        docs.length > 1
          ? "Release to open in a new window (or drop on another window)"
          : "Release over another window to move this tab there";
    } else {
      drag.torn = false;
      dragHint.classList.remove("ove-visible");
      reorderTo(e.clientX);
    }
  }

  // live reorder inside the strip
  function reorderTo(clientX) {
    const others = docs.filter((d) => d.id !== drag.doc.id);
    const tabs = [...strip.querySelectorAll(".ove-tab")].filter(
      (t) => t.dataset.id !== drag.doc.id
    );
    let insertAt = others.length;
    for (let i = 0; i < tabs.length; i++) {
      const box = tabs[i].getBoundingClientRect();
      if (clientX < box.left + box.width / 2) {
        insertAt = i;
        break;
      }
    }
    const from = docs.indexOf(drag.doc);
    const target = insertAt >= from ? insertAt : insertAt;
    if (docs.indexOf(drag.doc) === target) return;
    docs.splice(from, 1);
    docs.splice(target, 0, drag.doc);
    renderStrip();
    // renderStrip replaced the element, so keep dragging the new one
    const fresh = strip.querySelector(`.ove-tab[data-id="${drag.doc.id}"]`);
    if (fresh) {
      fresh.classList.add("ove-tab-dragging");
      drag.tab = fresh;
    }
  }

  async function onPointerUp(e) {
    if (!drag) return;
    const current = drag;
    drag = null;
    dragHint.classList.remove("ove-visible");
    current.tab.classList.remove("ove-tab-dragging");
    try {
      current.tab.releasePointerCapture(current.pointerId);
    } catch (err) {
      /* capture already lost */
    }
    if (!current.moved || !current.torn) return;

    // main decides: another window under the cursor, or a brand new one
    const res = await window.api.send("ove_tabDropped", {
      screenX: e.screenX,
      screenY: e.screenY,
      payload: serialize(current.doc),
      isOnlyTab: docs.length === 1,
    });
    // torn off into another window: the tab moved, nothing was thrown away
    if (res && res.accepted) forceCloseDoc(current.doc.id);
  }

  // --------------------------------------------------- select all (Cmd+A)
  // Routed here from the Edit menu. A focused text field gets its own text
  // selected (what every other app does); otherwise the whole sequence of the
  // active tab is selected, which is what the editor's own Select All does.
  function selectAll() {
    const el = document.activeElement;
    // OVE keeps offscreen <input class="clipboard"> elements around for copy
    // and paste, so a field only counts if it is one the user can actually see
    // and type into.
    const TEXTY = ["text", "search", "url", "tel", "email", "password", "number", ""];
    const visible = el && el.offsetParent !== null;
    const isField =
      visible &&
      !el.classList.contains("clipboard") &&
      ((el.tagName === "INPUT" && TEXTY.includes((el.type || "").toLowerCase())) ||
        el.tagName === "TEXTAREA" ||
        el.isContentEditable);
    if (isField) {
      if (typeof el.select === "function") el.select();
      else document.getSelection().selectAllChildren(el);
      return;
    }
    const doc = getActive();
    if (!doc || !doc.editor) return;
    const state = doc.editor.getState();
    const length = ((state.sequenceData || {}).sequence || "").length;
    if (length) doc.editor.updateEditor({ selectionLayer: { start: 0, end: length - 1 } });
  }

  // ------------------------------------------------------------ find (Cmd+F)
  // Routed here from the Edit menu, because neither the editor's own mod+f
  // hotkey nor the find input's keydown handler does anything useful once the
  // caret is inside the find box. Open it if it is closed; if it is already
  // open, focus it and select its text so the next thing typed or pasted
  // replaces the old query.
  function focusFind() {
    const doc = getActive();
    if (!doc || !doc.editor) return;
    const box = doc.container || document;
    const find = () =>
      box.querySelector("textarea.tg-find-tool-input") ||
      box.querySelector(".tg-find-tool-input input");
    const select = (el) => {
      if (!el) return false;
      el.focus();
      if (typeof el.select === "function") el.select();
      return true;
    };
    if (select(find())) return;
    doc.editor.updateEditor({ findTool: { isOpen: true } });
    // the bar mounts on the next render; it autofocuses itself, but select the
    // text anyway in case it opened with a previous query still in it
    setTimeout(() => select(find()), 0);
  }

  // --------------------------------------------------------------- setup
  function init(first) {
    buildChrome();
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", onPointerUp, true);
    window.addEventListener("pointercancel", onPointerUp, true);

    window.api.on("ove_addTab", (payload) => {
      addDoc({ seqJson: payload.seqJson, filePath: payload.filePath });
      window.api.send("ove_focusThisWindow");
    });
    // Only sent when a tab has been *moved* to another window, so the sequence
    // is not being discarded and the unsaved-changes guard would be wrong here.
    window.api.on("ove_closeTab", ({ docId }) => forceCloseDoc(docId));
    // Restoring a window puts its tabs back one at a time; this brings the one
    // that was in front back to the front once they have all arrived (#7).
    window.api.on("ove_activateTab", ({ filePath }) => {
      const doc = docs.find((d) => d.filePath === filePath);
      if (doc) activate(doc.id);
    });
    // The window (or the whole app) is closing. Main vetoes its own close
    // event and waits for this answer, so the dialog is up before anything is
    // thrown away. Tabs are asked about one at a time, in strip order, and
    // the first Cancel stops the whole thing.
    window.api.on("ove_requestClose", async ({ token }) => {
      // Taken first, before anything is asked or shown: walking the tabs
      // changes which one is in front, and what should come back next time is
      // what was in front when the user reached for the close button (#7).
      const snapshot = sessionSnapshot();
      const wasActive = activeId;
      let ok = true;
      for (const doc of [...docs]) {
        if (!window.oveUnsaved) break;
        // only bring a tab forward if it is about to be asked about -- there
        // is no reason to flick through the clean ones
        if (window.oveUnsaved.isDirty(doc)) activate(doc.id);
        // eslint-disable-next-line no-await-in-loop
        if (!(await window.oveUnsaved.confirmClose(doc, window.oveSaveDoc))) {
          ok = false;
          break;
        }
      }
      // nothing is closing after all, so put the user back where they were
      if (!ok && wasActive && docById(wasActive)) activate(wasActive);
      window.api.send("ove_closeDecision", {
        token,
        ok,
        session: ok ? snapshot : undefined,
      });
    });
    window.api.on("ove_selectAll", selectAll);
    window.api.on("ove_find", focusFind);
    window.api.on("ove_warn", ({ title, messages }) => warn(title, messages));

    // null when the first tab is already on its way from the main process
    if (first) addDoc(first);
    watchDirty();
    // tell the main process it is safe to push tabs to this window now
    window.api.send("ove_rendererReady");
  }

  window.oveTabs = {
    init,
    selectAll,
    focusFind,
    warn,
    addDoc,
    closeDoc,
    forceCloseDoc,
    renameDoc,
    sessionSnapshot,
    activate,
    getActive,
    serialize,
    docs,
  };
})();
