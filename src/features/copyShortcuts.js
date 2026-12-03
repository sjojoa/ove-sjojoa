// cmd+C copies the selected DNA, cmd+shift+C copies its translation.
//
// The DNA half is the editor's own copy, which was being hijacked: the
// alignment view installs a document-wide cmd+C handler that copies every
// alignment track as FASTA, and (a) never checks that the alignment is the
// thing you are looking at, (b) never removes the listener, because it stores
// the return value of addEventListener -- undefined -- as the flag it later
// tests before removing. So once an alignment had been opened, every cmd+C in
// the session returned the alignment instead of the selection. Both are fixed
// in scripts/patch-ove.js; this file adds the protein half, which upstream only
// offers buried in a right-click submenu.
//
// What gets translated: whatever is selected, in its own frame, starting at the
// first selected base. If an annotation is selected its strand decides the
// direction, so a reverse-strand feature translates the way it reads. The
// feature does not have to be a CDS -- a labelled region or an open ORF you
// have selected is enough.
//
// No DOM code below the handler, so the pieces are unit testable in Node
// (test/copyShortcuts.test.js).
(function (root) {
  const tools = () =>
    (typeof window !== "undefined" && window.dnaTools) ||
    (typeof require !== "undefined" ? require("../cloning/dnaTools.js") : null);

  function translate(dna) {
    const table = tools().CODON_TABLE;
    let out = "";
    const s = (dna || "").toUpperCase();
    for (let i = 0; i + 3 <= s.length; i += 3) out += table[s.slice(i, i + 3)] || "X";
    return out;
  }

  // The annotation the editor considers selected, if any. OVE keeps them in an
  // id map alongside a stack recording the order they were picked.
  function selectedAnnotation(state) {
    const sel = state && state.selectedAnnotations;
    if (!sel || !sel.idMap) return null;
    const ids = (sel.idStack && sel.idStack.length ? sel.idStack : Object.keys(sel.idMap));
    for (let i = ids.length - 1; i >= 0; i--) {
      const entry = sel.idMap[ids[i]];
      if (!entry) continue;
      const ann = entry.annotation || entry;
      if (ann && typeof ann.start === "number") return ann;
    }
    return null;
  }

  // What cmd+C / cmd+shift+C should act on: the selected bases, or -- when an
  // annotation is selected without its bases -- the annotation's own range.
  function target(state) {
    if (!state || !state.sequenceData) return null;
    const sel = state.selectionLayer || {};
    const has =
      typeof sel.start === "number" && sel.start >= 0 &&
      typeof sel.end === "number" && sel.end >= 0;
    const ann = selectedAnnotation(state);
    if (!has && !ann) return null;
    const range = has ? { start: sel.start, end: sel.end } : { start: ann.start, end: ann.end };
    const forward = ann
      ? !(ann.forward === false || ann.strand === -1)
      : sel.forward !== false;
    return { start: range.start, end: range.end, forward };
  }

  // The selected bases, 5'->3' along the strand being read.
  function basesOf(sequenceData, t) {
    if (!t) return "";
    const seq = sequenceData.sequence || "";
    const n = seq.length;
    if (!n) return "";
    const endEx = t.end >= t.start ? t.end + 1 : t.end + 1 + n;
    const dna = tools().circSlice(seq, t.start, endEx, !!sequenceData.circular);
    return t.forward ? dna : tools().revcomp(dna);
  }

  function proteinOf(sequenceData, t) {
    return translate(basesOf(sequenceData, t));
  }

  // ------------------------------------------------------------------ wiring
  function typingInAField(el) {
    if (!el) return false;
    const tag = (el.tagName || "").toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select" || el.isContentEditable;
  }

  function install(doc, getState, copyText, warn) {
    doc.addEventListener("keydown", (e) => {
      if (!e.shiftKey || !(e.metaKey || e.ctrlKey)) return;
      if ((e.key || "").toLowerCase() !== "c") return;
      if (typingInAField(e.target)) return;
      const state = getState();
      const t = target(state);
      if (!t) {
        warn("Nothing selected to copy as protein");
        return;
      }
      const protein = proteinOf(state.sequenceData, t);
      e.preventDefault();
      if (!protein) {
        warn("Selection is shorter than one codon");
        return;
      }
      copyText(protein, `${protein.length} aa copied`);
    });
  }

  const api = { translate, target, basesOf, proteinOf, selectedAnnotation, install };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof root !== "undefined" && root.document) {
    root.oveCopyShortcuts = api;
    install(
      root.document,
      () => (root.editor ? root.editor.getState() : {}),
      (text, message) => {
        if (root.oveCloningUI) root.oveCloningUI.copyText(text, message);
        else root.navigator.clipboard.writeText(text);
      },
      (message) => root.toastr && root.toastr.warning(message)
    );
  }
})(typeof window !== "undefined" ? window : undefined);
