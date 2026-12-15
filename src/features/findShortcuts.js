// cmd+F finds DNA, cmd+shift+F finds protein, and the match you are on is the
// editor's selection.
//
// Upstream binds cmd+F to "open the find bar in whatever mode it was last left
// in", and a match is only highlighted -- to act on one you had to re-select
// the same bases by hand. Here the shortcut picks the mode, and landing on a
// match (or stepping to the next one) selects it, so copy, Tm, GC, "make a
// feature from this" and everything else that works on a selection works on a
// search hit with no extra step. Closing the find bar leaves the last match
// selected: you searched for it because you wanted it.
//
// A protein-mode match selects the DNA bases coding for those residues, which
// is what the search layer already carries -- the sequence is DNA and that is
// what the rest of the editor acts on.
(function (root) {
  const DNA = "DNA";
  const AA = "AA";

  // The key of the match we last acted on, so re-renders don't fight the user's
  // own selection. Cleared when the find bar closes, so reopening re-selects.
  let last = null;

  function sameRange(a, b) {
    return !!a && !!b && a.start === b.start && a.end === b.end;
  }

  // Called from the patched search-layer selector with the match the find bar
  // is currently on. Deferred, because a selector runs during render.
  function onMatch(match, findTool, editor, defer) {
    if (!findTool || !findTool.isOpen || !match || !(match.start >= 0)) {
      last = null;
      return;
    }
    const key = match.start + ":" + match.end;
    if (key === last) return;
    last = key;
    const range = { start: match.start, end: match.end, forward: match.forward !== false };
    defer(() => {
      if (!editor()) return;
      const state = editor().getState();
      if (sameRange(state.selectionLayer, range)) return;
      editor().updateEditor({ selectionLayer: range });
    });
  }

  function findInput(doc) {
    return (
      doc.querySelector("textarea.tg-find-tool-input") ||
      doc.querySelector(".tg-find-tool-input input") ||
      doc.querySelector(".tg-find-tool-input")
    );
  }

  function openFind(mode, doc, editor) {
    const state = editor.getState();
    const findTool = state.findTool || {};
    last = null;
    editor.updateEditor({
      findTool: Object.assign({}, findTool, { isOpen: true, dnaOrAA: mode, matchNumber: 0 }),
    });
    // the bar may not be in the DOM yet on the frame we opened it
    setTimeout(() => {
      const el = findInput(doc);
      if (!el) return;
      el.focus && el.focus();
      el.select && el.select();
    }, 60);
  }

  // cmd+F / cmd+shift+F, in the capture phase so upstream's own cmd+F binding
  // does not also fire and toggle the bar back shut
  function install(doc, editor) {
    doc.addEventListener(
      "keydown",
      (e) => {
        if ((e.key || "").toLowerCase() !== "f") return;
        if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        openFind(e.shiftKey ? AA : DNA, doc, editor());
      },
      true
    );
  }

  const api = { onMatch, openFind, install, DNA, AA };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof root !== "undefined" && root.document) {
    root.oveFindSelection = {
      onMatch: (match, findTool) =>
        onMatch(match, findTool, () => root.editor, (fn) => setTimeout(fn, 0)),
    };
    install(root.document, () => root.editor);
  }
})(typeof window !== "undefined" ? window : undefined);
