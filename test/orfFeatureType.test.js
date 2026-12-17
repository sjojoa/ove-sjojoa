const assert = require("assert");
const O = require("../src/features/orfFeatureType.js");

const rc = (s) => s.split("").reverse().map((c) => ({ A: "T", T: "A", G: "C", C: "G" }[c])).join("");
const orf = "ATG" + "AAACCCGGGTTT" + "TAA"; // 18 nt, clean

describe("a feature drawn over an ORF opens as a CDS", () => {
  describe("what counts as an ORF", () => {
    it("start codon, whole codons, stop at the end", () => {
      assert.strictEqual(O.looksLikeOrf(orf), true);
      assert.strictEqual(O.looksLikeOrf("GTGAAATAG"), true, "GTG is a start codon too");
    });

    it("rejects a stop inside it", () => {
      assert.strictEqual(O.looksLikeOrf("ATGTGAAAATAA"), false);
    });

    it("rejects a range that is not whole codons", () => {
      assert.strictEqual(O.looksLikeOrf(orf + "A"), false);
    });

    it("rejects one that does not start or does not stop", () => {
      assert.strictEqual(O.looksLikeOrf("AAACCCGGGTAA"), false);
      assert.strictEqual(O.looksLikeOrf("ATGAAACCCGGG"), false);
    });

    it("rejects something too short to be either", () => {
      assert.strictEqual(O.looksLikeOrf("ATG"), false);
      assert.strictEqual(O.looksLikeOrf(""), false);
    });
  });

  describe("reading the selection", () => {
    const sequence = "CCCC" + orf + "GGGG";

    it("calls a forward ORF a CDS", () => {
      assert.strictEqual(O.typeFor({ sequence, start: 4, end: 4 + orf.length - 1 }), "CDS");
    });

    it("calls a bottom-strand ORF a CDS, read the other way", () => {
      const seq = "CCCC" + rc(orf) + "GGGG";
      assert.strictEqual(O.typeFor({ sequence: seq, start: 4, end: 4 + orf.length - 1, forward: false }), "CDS");
      // and not when read the wrong way round
      assert.strictEqual(O.typeFor({ sequence: seq, start: 4, end: 4 + orf.length - 1 }), null);
    });

    it("reads an ORF that crosses the origin of a plasmid", () => {
      // last 9 bases of the ORF at the front, first 9 at the back
      const seq = orf.slice(9) + "TTTTT" + orf.slice(0, 9);
      assert.strictEqual(O.typeFor({ sequence: seq, start: 14, end: 8, circular: true }), "CDS");
      assert.strictEqual(O.typeFor({ sequence: seq, start: 14, end: 8, circular: false }), null);
    });

    it("leaves a codon-aligned range alone when no frame is displayed", () => {
      // one range in three divides by three; without a displayed frame to
      // line it up with, calling that coding would be guessing
      assert.strictEqual(O.typeFor({ sequence, start: 4, end: 4 + 11 }), null);
    });

    it("leaves anything else to OVE's own default", () => {
      assert.strictEqual(O.typeFor({ sequence, start: 0, end: 3 }), null);
      assert.strictEqual(O.typeFor({ sequence: "", start: 0, end: 5 }), null);
      assert.strictEqual(O.typeFor({ sequence, start: -1, end: -1 }), null);
    });
  });
});

describe("a feature drawn over amino acids opens as a CDS", () => {
  // 30 nt of coding sequence with no stop in it, placed so it starts in
  // frame 1 (0-based index 0, 3, 6 ... are frame 1)
  const coding = "ATGAAACCCGGGTTTAAACCCGGGTTTAAA";
  const sequence = coding + "TTTTTTTTT";

  it("says CDS for a codon-aligned selection in a frame that is shown", () => {
    assert.strictEqual(
      O.typeFor({ sequence, start: 0, end: coding.length - 1, frames: [1] }),
      "CDS"
    );
  });

  it("says nothing when that frame is not displayed", () => {
    assert.strictEqual(
      O.typeFor({ sequence, start: 0, end: coding.length - 1, frames: [2, 3] }),
      null
    );
  });

  it("says nothing for a selection that is not codon-aligned to a shown frame", () => {
    // starts at 1, which is frame 2, while only frame 1 is displayed
    assert.strictEqual(O.typeFor({ sequence, start: 1, end: 12, frames: [1] }), null);
  });

  it("says nothing when a stop sits inside the selection", () => {
    const withStop = "ATGAAATGACCCGGGTTTAAACCCGGGTTT";
    assert.strictEqual(
      O.typeFor({ sequence: withStop + "AAA", start: 0, end: withStop.length - 1, frames: [1] }),
      null
    );
  });

  it("allows a stop as the last codon, which is where one belongs", () => {
    const toStop = "ATGAAACCCGGGTTTAAACCCGGGTTTTAA";
    assert.strictEqual(
      O.typeFor({ sequence: toStop, start: 0, end: toStop.length - 1, frames: [1] }),
      "CDS"
    );
  });

  describe("which frame a range sits in", () => {
    it("counts the top strand from the start", () => {
      assert.strictEqual(O.frameOf({ start: 0, end: 8 }), 1);
      assert.strictEqual(O.frameOf({ start: 1, end: 9 }), 2);
      assert.strictEqual(O.frameOf({ start: 2, end: 10 }), 3);
      assert.strictEqual(O.frameOf({ start: 3, end: 11 }), 1);
    });

    it("counts the bottom strand back from the end of the sequence", () => {
      assert.strictEqual(O.frameOf({ start: 0, end: 29, forward: false, sequenceLength: 30 }), -1);
      assert.strictEqual(O.frameOf({ start: 0, end: 28, forward: false, sequenceLength: 30 }), -2);
    });

    it("has no answer without the length it needs", () => {
      assert.strictEqual(O.frameOf({ start: 0, end: 29, forward: false }), null);
      assert.strictEqual(O.frameOf({ start: -1, end: -1 }), null);
    });
  });
});

describe("a selection inside a CDS feature", function () {
  // ATG + 14 codons, no internal stop, at position 10.
  const seq = "N".repeat(10) + "ATG" + "AAA".repeat(14) + "TAA" + "N".repeat(10);
  const cds = [{ type: "CDS", start: 10, end: 10 + 48 - 1, forward: true }];

  it("opens as a CDS when it is codon-aligned to the feature", function () {
    assert.strictEqual(
      O.typeFor({ sequence: seq, start: 13, end: 24, features: cds }),
      "CDS"
    );
  });

  it("is left alone when it is out of frame with the feature", function () {
    assert.strictEqual(
      O.typeFor({ sequence: seq, start: 14, end: 25, features: cds }),
      null
    );
  });

  it("is left alone when it runs past the end of the feature", function () {
    assert.strictEqual(
      O.typeFor({ sequence: seq, start: 49, end: 60, features: cds }),
      null
    );
  });

  it("is left alone when the feature is not a CDS", function () {
    const misc = [{ type: "misc_feature", start: 10, end: 57, forward: true }];
    assert.strictEqual(
      O.typeFor({ sequence: seq, start: 13, end: 24, features: misc }),
      null
    );
  });

  it("ignores a CDS on the other strand", function () {
    assert.strictEqual(
      O.typeFor({ sequence: seq, start: 13, end: 24, forward: false, features: cds }),
      null
    );
  });

  it("accepts features keyed by id as well as an array", function () {
    assert.strictEqual(
      O.typeFor({ sequence: seq, start: 13, end: 24, features: { a1: cds[0] } }),
      "CDS"
    );
  });
});

describe("a selection inside an ORF that is on screen", function () {
  // ATG + 29 codons + TAA at position 12, inside filler with no start codons.
  const body = "AAACCCGGGTTT".repeat(2) + "AAACCCGGG" + "TTTAAACCCGGG".repeat(5); // 87 nt, no stop
  const orfSeq = "ATG" + body + "TAA";
  const seq = "NNNNNNNNNNNN" + orfSeq + "NNNNNNNNNNNN";
  const on = { sequence: seq, orfsShown: true };

  it("opens as a CDS for a codon-aligned stretch inside the ORF", function () {
    assert.strictEqual(O.typeFor(Object.assign({ start: 21, end: 38 }, on)), "CDS");
  });

  it("is left alone when ORFs are not displayed", function () {
    assert.strictEqual(O.typeFor({ sequence: seq, start: 21, end: 38 }), null);
  });

  it("is left alone when the selection is out of the ORF's frame", function () {
    assert.strictEqual(O.typeFor(Object.assign({ start: 22, end: 39 }, on)), null);
  });

  it("is left alone when the selection runs past the ORF's stop", function () {
    assert.strictEqual(O.typeFor(Object.assign({ start: 21, end: 116 }, on)), null);
  });

  it("is left alone when the ORF is shorter than OVE draws", function () {
    assert.strictEqual(
      O.typeFor(Object.assign({ start: 21, end: 38, minimumOrfSize: 300 }, on)),
      null
    );
  });
  describe("a gene that crosses the origin (#53)", () => {
    // 78 nt, and the gene runs 70..9 through the origin: ATG + 4 codons + TAA
    const wrapOrf = "ATG" + "AAA".repeat(4) + "TAA";
    const circSeq = wrapOrf.slice(8) + "N".repeat(60) + wrapOrf.slice(0, 8);
    const cds = [{ type: "CDS", start: 70, end: 9, forward: true }];
    const base = { sequence: circSeq, circular: true, features: cds };

    it("reads a selection that wraps the origin as being in frame with it", () => {
      assert.strictEqual(
        O.inFrameWithCds({ ...base, start: 73, end: 0 }),
        true
      );
    });

    it("reads a selection past the origin as being in frame with it", () => {
      assert.strictEqual(O.inFrameWithCds({ ...base, start: 1, end: 6 }), true);
      assert.strictEqual(
        O.inFrameWithCds({ ...base, start: 2, end: 7 }),
        false,
        "one base over is a different frame"
      );
    });

    it("skips the wrapping CDS when the sequence is not circular", () => {
      assert.strictEqual(
        O.inFrameWithCds({ ...base, circular: false, start: 1, end: 6 }),
        false
      );
    });

    it("handles a wrapping CDS on the bottom strand", () => {
      const rcSeq = rc(wrapOrf);
      const seq = rcSeq.slice(8) + "N".repeat(60) + rcSeq.slice(0, 8);
      const rev = {
        sequence: seq,
        circular: true,
        forward: false,
        features: [{ type: "CDS", start: 70, end: 9, forward: false }],
      };
      assert.strictEqual(O.inFrameWithCds({ ...rev, start: 4, end: 9 }), true);
      assert.strictEqual(O.inFrameWithCds({ ...rev, start: 3, end: 8 }), false);
    });

    it("follows a displayed ORF through the origin", () => {
      const shown = { sequence: circSeq, circular: true, orfsShown: true };
      assert.strictEqual(O.inDisplayedOrf({ ...shown, start: 73, end: 0 }), true);
      assert.strictEqual(
        O.inDisplayedOrf({ ...shown, circular: false, start: 73, end: 0 }),
        false,
        "a linear sequence has no origin to read through"
      );
    });

    it("does not call a wrapping selection coding on a frame row alone", () => {
      assert.strictEqual(
        O.typeFor({ sequence: circSeq, circular: true, start: 73, end: 0, frames: [1, 2, 3] }),
        null
      );
    });

    it("opens a wrapping selection inside the gene as a CDS", () => {
      assert.strictEqual(O.typeFor({ ...base, start: 73, end: 0 }), "CDS");
    });

    it("unwraps a range against the sequence length", () => {
      assert.deepStrictEqual(O.unwrap(70, 9, 78, true), { start: 70, end: 87 });
      assert.deepStrictEqual(O.unwrap(10, 20, 78, true), { start: 10, end: 20 });
      assert.strictEqual(O.unwrap(70, 9, 78, false), null);
    });
  });
});
