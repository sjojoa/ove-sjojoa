// A feature made from a selected ORF should come up as a CDS.
//
// OVE opens the Add Feature dialog on "misc_feature" whatever you selected, so
// annotating an ORF -- the commonest reason to draw a feature on a plasmid --
// meant changing the type by hand every time, and forgetting to meant a
// coding sequence written to the file as misc_feature.
//
// The selection is judged on its own bases rather than on OVE's ORF list:
// that list is computed by a selector only while ORFs are on screen, and the
// copy hanging off sequenceData is empty. Bases are always there, and "starts
// with a start codon, ends with a stop, nothing in between, a whole number of
// codons" is what makes a selection an ORF in the first place.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof root !== "undefined" && root.document) root.oveOrfFeatureType = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const STOPS = ["TAA", "TAG", "TGA"];
  // ATG plus the two OVE offers under "use GTG and CTG as start codons": a
  // selection that starts at one of those and reads cleanly to a stop is a
  // CDS whether or not that option happens to be on.
  const STARTS = ["ATG", "GTG", "CTG", "TTG"];
  const COMP = { A: "T", T: "A", G: "C", C: "G" };

  const revcomp = (s) =>
    s.split("").reverse().map((c) => COMP[c] || c).join("");

  // A range on a circular sequence can start before the origin and end after
  // it. Unwrap it into plain ascending coordinates, where the end may sit past
  // the sequence length: the repeated sequence below is what those index into.
  function unwrap(start, end, n, circular) {
    if (!(start >= 0) || !(end >= 0)) return null;
    if (end >= start) return { start: start, end: end };
    if (!circular || !(n > 0)) return null;
    return { start: start, end: end + n };
  }

  // The bases a selection covers, reading the way the feature will.
  function basesOf({ sequence, start, end, forward = true, circular = false }) {
    const seq = String(sequence || "").toUpperCase();
    const n = seq.length;
    if (!n || !(start >= 0) || !(end >= 0)) return "";
    let out;
    if (end >= start) out = seq.slice(start, end + 1);
    else if (circular) out = seq.slice(start) + seq.slice(0, end + 1); // across the origin
    else return "";
    return forward === false ? revcomp(out) : out;
  }

  function looksLikeOrf(basesIn) {
    const bases = String(basesIn || "").toUpperCase();
    if (bases.length < 6 || bases.length % 3) return false;
    if (!STARTS.includes(bases.slice(0, 3))) return false;
    if (!STOPS.includes(bases.slice(-3))) return false;
    for (let i = 3; i < bases.length - 3; i += 3) {
      if (STOPS.includes(bases.slice(i, i + 3))) return false; // a stop inside is not one ORF
    }
    return true;
  }

  // Which reading frame a range sits in, 1..3 on the top strand and -1..-3 on
  // the bottom, counted the way OVE numbers its translation rows.
  function frameOf({ start, end, forward = true, sequenceLength }) {
    if (!(start >= 0)) return null;
    if (forward !== false) return (start % 3) + 1;
    if (!(sequenceLength > 0) || !(end >= 0)) return null;
    return -(((sequenceLength - 1 - end) % 3) + 1);
  }

  // Codon-aligned, long enough to mean something, and coding all the way to
  // the end: a stop is allowed as the last codon and nowhere else.
  function readsAsProtein(bases) {
    if (bases.length < 6 || bases.length % 3) return false;
    for (let i = 0; i < bases.length - 3; i += 3) {
      if (STOPS.includes(bases.slice(i, i + 3))) return false;
    }
    return true;
  }

  // A translation row also comes from a CDS feature's own translation, which
  // OVE draws without any frame row being on. A selection inside such a
  // feature, on its strand and codon-aligned to its reading frame, is amino
  // acids off that row.
  //
  function inFrameWithCds({
    start,
    end,
    forward = true,
    features,
    sequence,
    sequenceLength,
    circular = false,
  }) {
    const n = sequenceLength > 0 ? sequenceLength : String(sequence || "").length;
    const sel = unwrap(start, end, n, circular);
    if (!sel) return false;
    const length = sel.end - sel.start + 1;
    if (!(length >= 6) || length % 3) return false;
    const list = Array.isArray(features) ? features : Object.values(features || {});
    const offsets = circular && n > 0 ? [0, n] : [0];
    return list.some((f) => {
      if (!f || String(f.type || "").toLowerCase() !== "cds") return false;
      if ((f.forward !== false) !== (forward !== false)) return false;
      const span = unwrap(f.start, f.end, n, circular);
      if (!span) return false;
      // a selection sitting before the origin is inside a feature that wrapped
      // past it only once shifted a whole turn along
      return offsets.some((off) => {
        const from = sel.start + off;
        const to = sel.end + off;
        if (from < span.start || to > span.end) return false;
        return forward === false
          ? (span.end - to) % 3 === 0
          : (from - span.start) % 3 === 0;
      });
    });
  }

  // ORFs shown on screen are the third way to see amino acids, and the one
  // meant by "annotate that ORF". OVE computes them in a selector, so there
  // is no list hanging off the editor state -- but the sequence is enough:
  // walk back in frame to the start codon the ORF row is drawn from, then
  // forward to its stop, and see whether the selection fits inside.
  //
  function inDisplayedOrf({
    sequence,
    start,
    end,
    forward = true,
    circular = false,
    orfsShown,
    minimumOrfSize = 0,
  }) {
    if (!orfsShown) return false;
    const seq = String(sequence || "").toUpperCase();
    const n = seq.length;
    const sel = unwrap(start, end, n, circular);
    if (!n || !sel) return false;
    const length = sel.end - sel.start + 1;
    if (length < 6 || length % 3) return false;

    // On a plasmid the ORF can run through the origin in either direction, so
    // walk three copies of the sequence with the selection in the middle one.
    // revcomp of a repeat is the repeat of the revcomp, so this holds on the
    // bottom strand too.
    const work = circular ? seq + seq + seq : seq;
    const total = work.length;
    const shift = circular ? n : 0;
    let s = work;
    let from = sel.start + shift;
    let to = sel.end + shift;
    if (forward === false) {
      s = revcomp(work);
      const flipped = total - 1 - to;
      to = total - 1 - from;
      from = flipped;
    }
    if (from < 0 || to >= total) return false;

    // The ORF row starts at the first start codon after the previous stop,
    // which is the furthest one back we can reach without crossing a stop --
    // and never further than one turn of the plasmid.
    const floor = circular ? Math.max(0, from - n) : 0;
    let orfStart = -1;
    for (let i = from; i >= floor; i -= 3) {
      const codon = s.slice(i, i + 3);
      if (i !== from && STOPS.includes(codon)) break;
      if (STARTS.includes(codon)) orfStart = i;
    }
    if (orfStart < 0) return false;

    // an ORF that never stops within one turn is not an ORF
    const ceiling = circular ? Math.min(total, orfStart + n) : total;
    for (let i = orfStart; i + 3 <= ceiling; i += 3) {
      if (!STOPS.includes(s.slice(i, i + 3))) continue;
      const orfEnd = i + 2;
      if (orfEnd < to) return false; // the ORF stops before the selection does
      return orfEnd - orfStart + 1 >= minimumOrfSize; // shorter than OVE draws
    }
    return false;
  }

  // The type a new feature over this range should open on, or null to leave
  // OVE's own default alone.
  //
  // Two ways to be a CDS. A clean ORF is one, whether or not anything is on
  // screen. The other is a selection made by picking amino acids off a
  // translation row: those are codon-aligned to a frame the user has
  // displayed, which is what `frames` carries. Without that, a range whose
  // length merely divides by three would be called coding one time in three,
  // which is worse than leaving it alone.
  function typeFor(range) {
    const bases = basesOf(range);
    if (looksLikeOrf(bases)) return "CDS";
    if (inFrameWithCds(range)) return "CDS";
    if (inDisplayedOrf(range)) return "CDS";
    const frames = range.frames || [];
    if (!frames.length) return null;
    // the +1/+2/+3 rows are drawn on the linear sequence, so they say nothing
    // about a selection that runs through the origin
    if (range.end < range.start) return null;
    const frame = frameOf({
      start: range.start,
      end: range.end,
      forward: range.forward,
      sequenceLength: (range.sequence || "").length,
    });
    if (frame === null || !frames.includes(frame)) return null;
    return readsAsProtein(bases) ? "CDS" : null;
  }

  return { typeFor, inFrameWithCds, inDisplayedOrf, looksLikeOrf, readsAsProtein, frameOf, basesOf, unwrap, STARTS, STOPS };
});
