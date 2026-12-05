// Auto-annotate from the parts you have already annotated yourself (#48).
//
// Opening a plasmid from a collaborator or a fresh assembly means finding the
// promoter, the marker and the tags by hand -- all of them sequences this lab
// has already named somewhere else. So the library is not a bundled database:
// it is built from your own files. Every sequence you open contributes its
// features, and "Add Files to Parts Library..." takes a folder in one go.
//
// That choice is also the licence answer. The openly-published part sets are
// either GPL (pLannotate, whose data is in part SnapGene-derived) or carry no
// redistribution terms at all (ApE's feature file), and neither can ship
// inside an MIT repo. Your own annotations have no such problem, and they
// cover the lab's own tags, which no bundled library would.
//
// Matching is mismatch-tolerant (src/features/mismatchSearch.js), on both
// strands, and wraps the origin on a circular sequence: a 98% CMV promoter is
// still the CMV promoter.
//
// Everything above `annotateActive` is DOM-free, for test/partsLibrary.test.js.
(function (root) {
  const MIN = 12; // shorter than this matches by chance all over a plasmid
  const MAX = 5000; // a whole gene is a sequence, not a part
  const MAX_PARTS = 2000;
  const IDENTITY = 0.98;
  const SLOP = 5; // two annotations this close at both ends are the same one
  const KEY = "ove-parts-library";

  const tools = () =>
    (typeof window !== "undefined" && window.dnaTools) ||
    (typeof require !== "undefined" ? require("../cloning/dnaTools.js") : null);
  const search = () =>
    (typeof window !== "undefined" && window.oveMismatchSearch) ||
    (typeof require !== "undefined" ? require("./mismatchSearch.js") : null);

  // OVE keeps annotations as an id map in state but as an array in parsed
  // files, and both shapes reach this code.
  const asArray = (x) => (Array.isArray(x) ? x : x ? Object.values(x) : []);

  const forwardOf = (f) => !(f.forward === false || f.strand === -1);

  // A feature's own bases, 5'->3' along the strand it is on.
  function basesOf(seqData, feature) {
    const seq = seqData.sequence || "";
    const n = seq.length;
    if (!n || typeof feature.start !== "number" || typeof feature.end !== "number") return "";
    const endEx = feature.end >= feature.start ? feature.end + 1 : feature.end + 1 + n;
    const bases = tools().circSlice(seq, feature.start, endEx, !!seqData.circular);
    return (forwardOf(feature) ? bases : tools().revcomp(bases)).toLowerCase();
  }

  // Every usable part in one sequence. Joined features are skipped: their
  // bases are not one run, so searching for them would be wrong.
  function partsFrom(seqData) {
    if (!seqData || !seqData.sequence) return [];
    const out = [];
    for (const feature of asArray(seqData.features)) {
      if (!feature || !feature.name) continue;
      if (feature.locations && feature.locations.length > 1) continue;
      const sequence = basesOf(seqData, feature);
      if (sequence.length < MIN || sequence.length > MAX) continue;
      if (/[^acgt]/.test(sequence)) continue; // ambiguity codes would match too much
      out.push({ name: feature.name, type: feature.type || "misc_feature", sequence });
    }
    return out;
  }

  // Keyed on the bases, so the same part found in ten plasmids is stored once
  // and the first name it was given wins. The key ignores orientation: a
  // marker annotated forward in one plasmid and reverse in another is one
  // part, and keeping both would find the same span twice, once per strand.
  const canonical = (sequence) => {
    const rc = tools().revcomp(sequence);
    return sequence < rc ? sequence : rc;
  };

  function merge(library, parts) {
    const out = [];
    const seen = new Set();
    for (const part of (library || []).concat(parts || [])) {
      if (!part || !part.sequence) continue;
      const key = canonical(part.sequence);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ name: part.name, type: part.type || "misc_feature", sequence: part.sequence });
    }
    // oldest first, so the cap drops what has been there longest
    return out.length > MAX_PARTS ? out.slice(out.length - MAX_PARTS) : out;
  }

  const sameSpan = (a, b) =>
    Math.abs(a.start - b.start) <= SLOP && Math.abs(a.end - b.end) <= SLOP;

  // What the library finds in a sequence that is not already annotated there.
  function matches(seqData, library) {
    const finder = search();
    const seq = (seqData && seqData.sequence) || "";
    if (!seq || !finder) return [];
    const existing = asArray(seqData.features);
    const found = [];
    for (const part of library || []) {
      const allowed = Math.floor(part.sequence.length * (1 - IDENTITY));
      const hits = finder.findMatches(seq, part.sequence, {
        mismatches: allowed,
        isCircular: !!seqData.circular,
        searchReverseStrand: true,
      });
      for (const hit of hits) {
        const candidate = {
          name: part.name,
          type: part.type,
          start: hit.start,
          end: hit.end,
          forward: !hit.bottomStrand,
          mismatchCount: hit.mismatchCount,
        };
        // already drawn here, whatever it is called there
        if (existing.some((f) => sameSpan(f, candidate))) continue;
        if (found.some((f) => sameSpan(f, candidate) && f.forward === candidate.forward)) continue;
        found.push(candidate);
      }
    }
    return found.sort((a, b) => a.start - b.start || a.end - b.end);
  }

  // ------------------------------------------------------------- storage
  function load() {
    try {
      const raw = root.localStorage.getItem(KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function save(library) {
    try {
      root.localStorage.setItem(KEY, JSON.stringify(library));
      return true;
    } catch (e) {
      return false; // quota: the library is a convenience, not data to lose sleep over
    }
  }

  // Called for every sequence that is opened, so the library grows as you work.
  function harvest(seqData) {
    const parts = partsFrom(seqData);
    if (!parts.length) return 0;
    const before = load();
    const after = merge(before, parts);
    if (after.length === before.length) return 0;
    save(after);
    return after.length - before.length;
  }

  // ----------------------------------------------------------------- menu
  const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

  function toast(message, intent) {
    if (root.oveCloningUI) root.oveCloningUI.toast(message, intent);
    else if (root.toastr) root.toastr.success(message);
  }

  function annotateActive() {
    const doc = root.oveTabs && root.oveTabs.getActive();
    const editor = doc && doc.editor;
    if (!editor) return;
    const library = load();
    if (!library.length) {
      toast("No parts yet -- open some annotated sequences, or use Add Files to Parts Library", "warning");
      return;
    }
    const sd = editor.getState().sequenceData;
    const found = matches(sd, library);
    if (!found.length) {
      toast(`Nothing new found (${plural(library.length, "part")} in the library)`);
      return;
    }
    const add = {};
    for (const f of found) {
      const id = `ovepl${Math.random().toString(36).slice(2, 10)}`;
      add[id] = {
        id,
        name: f.name,
        type: f.type,
        start: f.start,
        end: f.end,
        forward: f.forward,
        strand: f.forward ? 1 : -1,
      };
    }
    // one entry on the undo stack for the whole lot (patched updateEditor)
    editor.updateEditor(
      { sequenceData: { ...sd, features: { ...(sd.features || {}), ...add } } },
      { disregardUndo: false }
    );
    toast(`${plural(found.length, "feature")} added`);
  }

  async function addFiles() {
    if (!root.api) return;
    const result = await root.api.send("ove_readSequencesForLibrary");
    if (!result || !result.sequences || !result.sequences.length) {
      if (result && result.canceled) return;
      toast("No sequences could be read from that", "warning");
      return;
    }
    let added = 0;
    for (const seqData of result.sequences) added += harvest(seqData);
    toast(
      `${plural(added, "new part")} from ${plural(result.sequences.length, "file")} ` +
        `(${plural(load().length, "part")} in the library)`
    );
  }

  function forget() {
    const n = load().length;
    save([]);
    toast(`Parts library emptied (${plural(n, "part")} forgotten)`);
  }

  function menuFilter(menu) {
    return menu.map((top) => {
      if (!top || top.text !== "Tools" || !Array.isArray(top.submenu)) return top;
      return {
        ...top,
        submenu: [
          ...top.submenu,
          "--",
          { text: "Auto Annotate from My Parts", onClick: annotateActive },
          { text: "Add Files to Parts Library…", onClick: addFiles },
          { text: "Forget Parts Library", onClick: forget },
        ],
      };
    });
  }

  const api = {
    partsFrom, merge, matches, basesOf, load, save, harvest,
    annotateActive, addFiles, forget, menuFilter,
    MIN, MAX, IDENTITY,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof root !== "undefined" && root.document) root.ovePartsLibrary = api;
})(typeof window !== "undefined" ? window : undefined);
