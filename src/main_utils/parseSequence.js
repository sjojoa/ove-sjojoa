// SnapGene's .dna extension gets put on plain GenBank text often enough that
// the extension cannot be trusted: exported by a sequencing vendor, saved out
// of another tool, renamed by hand. bio-parsers dispatches on the extension
// alone, so those files fail with "Wrong format for a SnapGene file" and the
// window opens empty. Sniffing the first bytes costs nothing, and only
// overrides the name when the file plainly is not what it claims to be.
const bioParsers = require("bio-parsers");

const GENBANK_EXT = /\.(gb|gbk|genbank|gp)$/i;

function head(data, n = 10) {
  return Buffer.isBuffer(data) ? data.slice(0, n).toString("latin1") : String(data).slice(0, n);
}

// The name to hand bio-parsers: the real one, unless the content says the
// extension is lying.
function correctFileName(data, fileName) {
  if (!/^LOCUS\s/.test(head(data))) return fileName;
  if (GENBANK_EXT.test(fileName || "")) return fileName;
  return `${fileName || "sequence"}.gb`;
}

// A feature that crosses the origin is written in GenBank as join(561..600,1..53),
// because the format has no way to say "561 to 53 the long way round". The
// parser keeps those two spans, and the editor then draws the feature as two
// pieces that happen to touch, and offers two Start/End rows to edit. On a
// circular sequence the pair is one span, so the join is dropped and the
// annotation keeps the wrapped start/end the parser already worked out.
function collapseOriginJoin(seq) {
  const n = seq && seq.sequence ? seq.sequence.length : 0;
  if (!seq || !seq.circular || !n) return seq;
  ["features", "parts", "primers"].forEach((key) => {
    const anns = seq[key];
    if (!anns) return;
    Object.keys(anns).forEach((id) => {
      const a = anns[id];
      const locs = a && a.locations;
      if (!locs || locs.length !== 2) return;
      const [first, second] = locs;
      // the two halves must meet exactly at the origin, and together be the
      // span the annotation already claims — anything else is a real join
      if (first.end !== n - 1 || second.start !== 0) return;
      if (a.start !== first.start || a.end !== second.end) return;
      delete a.locations;
    });
  });
  return seq;
}

function anyToJson(data, fileName) {
  return bioParsers.anyToJson(data, { fileName: correctFileName(data, fileName) }).then((results) => {
    (results || []).forEach((r) => r && r.parsedSequence && collapseOriginJoin(r.parsedSequence));
    return results;
  });
}

// The lab's inline-tagged format, read the same way whether it arrives as a
// file or as pasted text. bio-parsers would read it as one long run of bases
// with the tags treated as garbage, so it is caught before that; a .txt with
// no tag pairs in it is not tagged text and still goes to bio-parsers.
// `fallbackName` is used only when the text carries no name of its own.
function readTagged(taggedText, text, fallbackName) {
  if (!taggedText.looksTagged(text)) return null;
  const { sequenceData, warnings } = taggedText.taggedToSequenceData(text);
  if (!sequenceData.name || sequenceData.name === "Untitled Sequence") {
    sequenceData.name = fallbackName;
  }
  return { sequenceData, warnings };
}

// The reverse, for writing. GenBank has no way to spell "561 to 53 the long
// way round" — bio-parsers would emit a bare 561..53, which this app reads
// back but other tools do not. So the join goes back on the way out, and the
// annotation in memory is left alone.
function toGenbank(seq) {
  const n = seq && seq.sequence ? seq.sequence.length : 0;
  if (!seq || !seq.circular || !n) return bioParsers.jsonToGenbank(seq);
  const out = Object.assign({}, seq);
  ["features", "parts", "primers"].forEach((key) => {
    const anns = out[key];
    if (!anns) return;
    const fix = (a) =>
      a && !a.locations && a.start > a.end
        ? Object.assign({}, a, {
            locations: [
              { start: a.start, end: n - 1 },
              { start: 0, end: a.end },
            ],
          })
        : a;
    out[key] = Array.isArray(anns)
      ? anns.map(fix)
      : Object.keys(anns).reduce((acc, id) => ((acc[id] = fix(anns[id])), acc), {});
  });
  return bioParsers.jsonToGenbank(out);
}

module.exports = { anyToJson, correctFileName, readTagged, collapseOriginJoin, toGenbank };
