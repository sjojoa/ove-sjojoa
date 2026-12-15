const assert = require("assert");
const C = require("../src/features/copyShortcuts");

//            0  3  6  9  12 15
const SEQ = "ATGGATTACAAGTAACCC";
const circular = { sequence: "ATGAAACCCGGGTTT", circular: true };

describe("copy shortcuts (#50)", () => {
  describe("what gets acted on", () => {
    it("uses the selected bases when there is a selection", () => {
      const t = C.target({ sequenceData: { sequence: SEQ }, selectionLayer: { start: 0, end: 11 } });
      assert.deepStrictEqual(t, { start: 0, end: 11, forward: true });
    });

    it("falls back to the annotation when a feature is selected but no bases are", () => {
      const feature = { id: "f", start: 3, end: 11, forward: true };
      const t = C.target({
        sequenceData: { sequence: SEQ },
        selectionLayer: {},
        selectedAnnotations: { idMap: { f: { annotation: feature } }, idStack: ["f"] },
      });
      assert.deepStrictEqual(t, { start: 3, end: 11, forward: true });
    });

    it("takes the strand from the selected feature, not from the selection", () => {
      const feature = { id: "f", start: 0, end: 11, forward: false };
      const t = C.target({
        sequenceData: { sequence: SEQ },
        selectionLayer: { start: 0, end: 11 },
        selectedAnnotations: { idMap: { f: { annotation: feature } }, idStack: ["f"] },
      });
      assert.strictEqual(t.forward, false);
    });

    it("reads an annotation stored bare in the id map", () => {
      const t = C.target({
        sequenceData: { sequence: SEQ },
        selectionLayer: {},
        selectedAnnotations: { idMap: { f: { id: "f", start: 3, end: 5, strand: -1 } }, idStack: ["f"] },
      });
      assert.deepStrictEqual(t, { start: 3, end: 5, forward: false });
    });

    it("is null when nothing at all is selected", () => {
      assert.strictEqual(C.target({ sequenceData: { sequence: SEQ }, selectionLayer: {} }), null);
    });
  });

  describe("the bases and their translation", () => {
    it("translates a forward selection in its own frame", () => {
      const t = { start: 0, end: 14, forward: true };
      assert.strictEqual(C.basesOf({ sequence: SEQ }, t), "ATGGATTACAAGTAA");
      assert.strictEqual(C.proteinOf({ sequence: SEQ }, t), "MDYK*");
    });

    it("reverse-complements a reverse-strand selection before translating", () => {
      // TTACTTGTAATCCAT revcomp -> ATGGATTACAAGTAA
      const seq = { sequence: "TTACTTGTAATCCAT" };
      const t = { start: 0, end: 14, forward: false };
      assert.strictEqual(C.proteinOf(seq, t), "MDYK*");
    });

    it("ignores a trailing partial codon rather than inventing a residue", () => {
      assert.strictEqual(C.proteinOf({ sequence: SEQ }, { start: 0, end: 12, forward: true }), "MDYK");
    });

    it("follows a selection that wraps the origin of a circular sequence", () => {
      // 12..14 is TTT, then 0..2 is ATG
      const t = { start: 12, end: 2, forward: true };
      assert.strictEqual(C.basesOf(circular, t), "TTTATG");
      assert.strictEqual(C.proteinOf(circular, t), "FM");
    });

    it("gives an empty protein for a selection shorter than a codon", () => {
      assert.strictEqual(C.proteinOf({ sequence: SEQ }, { start: 0, end: 1, forward: true }), "");
    });

    it("marks an unreadable codon rather than dropping it", () => {
      assert.strictEqual(C.translate("ATGNNN"), "MX");
    });
  });
});
