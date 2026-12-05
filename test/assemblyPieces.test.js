const assert = require("assert");
const A = require("../src/cloning/assemblyPieces");
const D = require("../src/cloning/dnaTools");
const PV = require("../src/cloning/productPreview");

// a small circular plasmid with one EcoRI and one BamHI site
const ECORI = "GAATTC";
const BAMHI = "GGATCC";
// three distinct 40-mers, so no primer or overlap matches twice by accident
const PAD1 = "ACGTTGCAACCGGTTAACGTCATGCTAGGACTTCAGGTCA";
const PAD2 = "TTGCCAGGACTATCGGAAGTCCATTGACGGCATAGTCCAT";
const PAD3 = "GGCATTACGTCCAATGGTCAAGCTTTGCAGACCTTAGGCA";
const PLASMID = {
  name: "pTest",
  circular: true,
  sequence: (PAD1 + ECORI + PAD2 + BAMHI + PAD3).toUpperCase(),
  features: [],
};
const N = PLASMID.sequence.length;

describe("assembly pieces (#the designer's per-tab model)", () => {
  describe("using a sequence whole", () => {
    it("offers the whole thing, once", () => {
      const list = A.candidates({ source: PLASMID, method: "whole" }, { D });
      assert.strictEqual(list.length, 1);
      assert.deepStrictEqual(list[0].range, { start: 0, end: N - 1 });
      assert.strictEqual(list[0].length, N);
    });
  });

  describe("cutting with enzymes", () => {
    it("names each fragment by the enzyme at each of its ends", () => {
      const list = A.candidates({ source: PLASMID, method: "enzymes", enzymes: ["EcoRI", "BamHI"] }, { D });
      assert.strictEqual(list.length, 2, "two cuts on a circle give two fragments");
      list.forEach((c) => assert.ok(/^(EcoRI|BamHI) \(\d+\) {2}\u2014 {2}(EcoRI|BamHI) \(\d+\)$/.test(c.label), c.label));
    });

    it("gives fragments that add up to the plasmid", () => {
      const list = A.candidates({ source: PLASMID, method: "enzymes", enzymes: ["EcoRI", "BamHI"] }, { D });
      assert.strictEqual(list.reduce((s, c) => s + c.length, 0), N);
    });

    it("offers nothing when the enzymes do not cut", () => {
      assert.deepStrictEqual(A.candidates({ source: PLASMID, method: "enzymes", enzymes: ["NotI"] }, { D }), []);
    });

    it("offers nothing when no enzyme has been picked", () => {
      assert.deepStrictEqual(A.candidates({ source: PLASMID, method: "enzymes", enzymes: [] }, { D }), []);
    });
  });

  describe("giving a region", () => {
    it("offers exactly the region asked for, and no primers", () => {
      const list = A.candidates({ source: PLASMID, method: "region", region: { start: 10, end: 49 } }, { D });
      assert.deepStrictEqual(list, [{ label: "11  —  50", length: 40, range: { start: 10, end: 49 } }]);
    });

    it("measures a region that wraps the origin the long way round", () => {
      const list = A.candidates({ source: PLASMID, method: "region", region: { start: N - 10, end: 9 } }, { D });
      assert.strictEqual(list[0].length, 20);
    });

    it("rejects a region outside the sequence", () => {
      assert.deepStrictEqual(A.candidates({ source: PLASMID, method: "region", region: { start: 0, end: N } }, { D }), []);
    });
  });

  describe("amplifying with pasted primers", () => {
    const findSites = (template, circular, oligo) => {
      // a stand-in for the real binding-site search: exact matches only
      const up = template.toUpperCase();
      const q = oligo.toUpperCase();
      const out = [];
      let i = up.indexOf(q);
      while (i !== -1) { out.push({ start: i, end: i + q.length - 1, strand: 1, mismatches: 0 }); i = up.indexOf(q, i + 1); }
      const rc = D.revcomp(q).toUpperCase();
      let j = up.indexOf(rc);
      while (j !== -1) { out.push({ start: j, end: j + rc.length - 1, strand: -1, mismatches: 0 }); j = up.indexOf(rc, j + 1); }
      return out;
    };
    const fwd = { name: "F", sequence: PLASMID.sequence.slice(5, 25) };
    const rev = { name: "R", sequence: D.revcomp(PLASMID.sequence.slice(60, 80)) };

    it("lists what the pair amplifies, named after the primers", () => {
      const list = A.candidates(
        { source: PLASMID, method: "primers", forward: fwd, reverse: rev },
        { D, PV, findSites }
      );
      assert.strictEqual(list.length, 1);
      assert.strictEqual(list[0].label, "F (6)  —  R (80)");
      assert.strictEqual(list[0].length, 75);
    });

    it("offers nothing until both primers are given", () => {
      assert.deepStrictEqual(
        A.candidates({ source: PLASMID, method: "primers", forward: fwd }, { D, PV, findSites }),
        []
      );
    });
  });

  describe("turning the choice into DNA", () => {
    it("cuts out the chosen fragment", () => {
      const spec = { source: PLASMID, method: "region", region: { start: 10, end: 49 }, name: "bit" };
      const piece = A.pieceSeqData(spec, { D });
      assert.strictEqual(piece.sequence.toUpperCase(), PLASMID.sequence.slice(10, 50));
      assert.strictEqual(piece.name, "bit");
      assert.strictEqual(piece.circular, false, "a piece of a plasmid is linear");
    });

    it("reverse-complements the piece when the tab is flipped", () => {
      const spec = { source: PLASMID, method: "region", region: { start: 10, end: 49 }, flip: true, name: "bit" };
      const piece = A.pieceSeqData(spec, { D });
      assert.strictEqual(piece.sequence.toUpperCase(), D.revcomp(PLASMID.sequence.slice(10, 50)).toUpperCase());
      assert.strictEqual(piece.name, "bit", "flipping does not rename the piece");
    });

    it("carries a piece across the origin", () => {
      const spec = { source: PLASMID, method: "region", region: { start: N - 10, end: 9 }, name: "seam" };
      const piece = A.pieceSeqData(spec, { D });
      assert.strictEqual(piece.sequence.length, 20);
      assert.strictEqual(
        piece.sequence.toUpperCase(),
        (PLASMID.sequence.slice(N - 10) + PLASMID.sequence.slice(0, 10)).toUpperCase()
      );
    });

    it("is null while nothing has been chosen", () => {
      assert.strictEqual(A.pieceSeqData({ source: PLASMID, method: "enzymes", enzymes: [] }, { D }), null);
    });
  });

  describe("the choice survives the options changing", () => {
    it("clamps a stale choice rather than pointing past the list", () => {
      const spec = { source: PLASMID, method: "enzymes", enzymes: ["EcoRI", "BamHI"], choice: 5 };
      assert.strictEqual(A.chosen(spec, { D }).index, 1);
    });
  });

  describe("primer names offered for a new primer", () => {
    const withPrimers = {
      ...PLASMID,
      primers: [
        { name: "Primer1", start: 0, end: 19, forward: true },
        { name: "Primer2", start: 20, end: 39, forward: true },
        { name: "myOligo", start: 40, end: 59, forward: false },
      ],
    };

    it("skips the numbers already used in the file", () => {
      assert.strictEqual(A.nextPrimerName(withPrimers, 0), "Primer3");
      assert.strictEqual(A.nextPrimerName(withPrimers, 1), "Primer4");
    });

    it("starts at Primer1 in a file that has none", () => {
      assert.strictEqual(A.nextPrimerName(PLASMID, 0), "Primer1");
      assert.strictEqual(A.nextPrimerName(PLASMID, 1), "Primer2");
    });

    it("reads a primer's bases off its range, reverse-complementing the bottom strand", () => {
      const list = A.primersOf(withPrimers);
      assert.strictEqual(list.length, 3);
      assert.strictEqual(list[0].sequence, PLASMID.sequence.slice(0, 20).toUpperCase());
      assert.strictEqual(list[2].sequence, D.revcomp(PLASMID.sequence.slice(40, 60)).toUpperCase());
    });
  });
});
