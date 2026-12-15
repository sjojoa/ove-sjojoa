// What each tab of the assembly designer contributes: one piece of DNA, taken
// from a sequence you already have.
//
// However you get there -- using a sequence whole, cutting it, or amplifying
// it -- the answer is the same shape: a range on a source sequence, optionally
// flipped. So the designer keeps a "spec" per tab and this module turns a spec
// into the candidate pieces to choose from and, once chosen, into real
// sequence data. The UI does no sequence arithmetic of its own.
//
// Primers are deliberately NOT designed here. A Gibson primer carries a tail
// from its neighbour, so it cannot be designed until every piece is known;
// `region` records which bases you want and the Product step designs the
// primers for the whole assembly at once.
//
// Pure, so test/assemblyPieces.test.js can drive it without a window.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof root !== "undefined" && root.document) root.oveAssemblyPieces = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const tools = () =>
    (typeof window !== "undefined" && window.dnaTools) ||
    (typeof require !== "undefined" ? require("./dnaTools.js") : null);

  const asArray = (x) => (Array.isArray(x) ? x : x ? Object.values(x) : []);

  // inclusive length of a range that may run past the origin
  function spanLength(range, n) {
    if (!range) return 0;
    return range.end >= range.start ? range.end - range.start + 1 : n - range.start + range.end + 1;
  }

  const oneBased = (i, n) => (((i % n) + n) % n) + 1;

  // ---------------------------------------------------------- the primers
  // in the source file, for the name box's dropdown
  function primersOf(seqData) {
    const D = tools();
    const n = (seqData && seqData.sequence ? seqData.sequence : "").length;
    return asArray(seqData && seqData.primers)
      .filter((p) => p && p.name)
      .map((p) => {
        let sequence = (p.bases || "").toUpperCase();
        if (!sequence && n && typeof p.start === "number" && typeof p.end === "number") {
          const endEx = p.end >= p.start ? p.end + 1 : p.end + 1 + n;
          const bases = D.circSlice(seqData.sequence, p.start, endEx, !!seqData.circular);
          sequence = (p.forward === false || p.strand === -1 ? D.revcomp(bases) : bases).toUpperCase();
        }
        return { name: p.name, sequence };
      });
  }

  // The nth unused "PrimerN" in the file, so two empty name boxes never
  // propose the same name.
  function nextPrimerName(seqData, nth = 0) {
    const taken = new Set(primersOf(seqData).map((p) => p.name));
    let i = 1;
    let seen = 0;
    for (;;) {
      if (!taken.has("Primer" + i)) {
        if (seen === nth) return "Primer" + i;
        seen += 1;
      }
      i += 1;
      if (i > 10000) return "Primer" + i; // a file this pathological is not worth looping over
    }
  }

  // ------------------------------------------------------ the candidates
  // One row per piece the current method could give. `range` is 0-based and
  // inclusive, and may wrap the origin.
  function candidates(spec, deps = {}) {
    const D = deps.D || tools();
    const sd = spec && spec.source;
    if (!sd || !sd.sequence) return [];
    const n = sd.sequence.length;

    if (spec.method === "whole") {
      return [{ label: sd.name || "whole sequence", length: n, range: { start: 0, end: n - 1 } }];
    }

    if (spec.method === "enzymes") {
      const names = [...new Set((spec.enzymes || []).filter(Boolean))];
      if (!names.length) return [];
      let frags = [];
      try {
        frags = D.digest(sd, names);
      } catch (e) {
        return [];
      }
      return frags
        .filter((f) => !f.uncut)
        .map((f) => ({
          label:
            `${(f.left && f.left.enzyme) || "end"} (${oneBased(f.start, n)})` +
            `  —  ${(f.right && f.right.enzyme) || "end"} (${oneBased(f.end - 1, n)})`,
          length: f.size,
          range: { start: ((f.start % n) + n) % n, end: (((f.end - 1) % n) + n) % n },
        }));
    }

    if (spec.method === "region") {
      const r = spec.region;
      if (!r || !(r.start >= 0) || !(r.end >= 0) || r.start >= n || r.end >= n) return [];
      return [{ label: `${r.start + 1}  —  ${r.end + 1}`, length: spanLength(r, n), range: { ...r } }];
    }

    if (spec.method === "primers") {
      const f = ((spec.forward && spec.forward.sequence) || "").replace(/[^A-Za-z]/g, "");
      const r = ((spec.reverse && spec.reverse.sequence) || "").replace(/[^A-Za-z]/g, "");
      if (!f || !r || !deps.findSites || !deps.PV) return [];
      const sites = (oligo, strand) =>
        deps.findSites(sd.sequence, !!sd.circular, oligo).filter((x) => x.strand === strand);
      const products = deps.PV.pcrProducts({
        forwardSites: sites(f, 1),
        reverseSites: sites(r, -1),
        templateLength: n,
        circular: !!sd.circular,
      });
      const fName = (spec.forward && spec.forward.name) || nextPrimerName(sd, 0);
      const rName = (spec.reverse && spec.reverse.name) || nextPrimerName(sd, 1);
      return products.map((p) => ({
        label: `${fName} (${oneBased(p.start, n)})  —  ${rName} (${oneBased(p.end, n)})`,
        length: p.size,
        mismatches: p.mismatches,
        range: { start: p.start, end: p.end },
      }));
    }

    return [];
  }

  // The candidate the tab is currently on, clamped so a changed method or
  // enzyme never leaves the spec pointing past the end of the list.
  function chosen(spec, deps) {
    const list = candidates(spec, deps);
    if (!list.length) return null;
    const i = Math.min(Math.max(spec.choice || 0, 0), list.length - 1);
    return { ...list[i], index: i };
  }

  // The piece itself, as sequence data ready to hand to the assembler.
  function pieceSeqData(spec, deps) {
    const D = (deps && deps.D) || tools();
    const pick = chosen(spec, deps);
    const sd = spec && spec.source;
    if (!pick || !sd) return null;
    const n = sd.sequence.length;
    const start = pick.range.start;
    const endEx = start + spanLength(pick.range, n);
    const piece = D.sliceSeqData(sd, start, endEx);
    const named = { ...piece, name: spec.name || piece.name || sd.name };
    return spec.flip ? { ...D.reverseSeqData(named), name: named.name } : named;
  }

  // A short line describing what the tab will contribute, for the tab strip.
  function describe(spec, deps) {
    const pick = chosen(spec, deps);
    if (!pick) return "nothing chosen yet";
    return `${pick.label} · ${pick.length} bp${spec.flip ? " · reversed" : ""}`;
  }

  return { candidates, chosen, pieceSeqData, describe, primersOf, nextPrimerName, spanLength };
});
