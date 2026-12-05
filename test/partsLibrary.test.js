const assert = require("assert");
const P = require("../src/features/partsLibrary");

const revcomp = (s) =>
  s.split("").reverse().map((c) => ({ a: "t", t: "a", g: "c", c: "g" }[c] || c)).join("");

const TAG = "gactacaaagacgatgacgacaag"; // 24 bp, a FLAG tag
const FILLER = "ggttacatcgaactggatctcaacagcggtaagatccttgagagttttcgccccgaagaa";
const PLASMID = FILLER + TAG + FILLER;

describe("parts library (#48)", () => {
  describe("harvesting parts from a sequence you already annotated", () => {
    it("takes a feature's own bases", () => {
      const parts = P.partsFrom({
        sequence: PLASMID,
        features: [{ name: "FLAG", type: "CDS", start: 60, end: 83 }],
      });
      assert.deepStrictEqual(parts, [{ name: "FLAG", type: "CDS", sequence: TAG }]);
    });

    it("stores a reverse-strand feature the way it reads", () => {
      const parts = P.partsFrom({
        sequence: PLASMID,
        features: [{ name: "FLAG", start: 60, end: 83, forward: false }],
      });
      assert.strictEqual(parts[0].sequence, revcomp(TAG));
    });

    it("follows a feature across the origin of a circular sequence", () => {
      const seq = "aaaacccc".repeat(3); // 24 bp, so a wrapping part clears the 12 bp floor
      const parts = P.partsFrom({
        sequence: seq,
        circular: true,
        features: [{ name: "wrap", start: 16, end: 11 }],
      });
      assert.strictEqual(parts[0].sequence, "aaaaccccaaaaccccaaaa"); // 16..23 then 0..11
    });

    it("skips what would match everywhere, or is not a part at all", () => {
      const parts = P.partsFrom({
        sequence: PLASMID + "n".repeat(30),
        features: [
          { name: "too short", start: 0, end: 5 },
          { name: "ambiguous", start: PLASMID.length, end: PLASMID.length + 29 },
          { name: "joined", start: 0, end: 30, locations: [{ start: 0, end: 10 }, { start: 20, end: 30 }] },
          { start: 60, end: 83 }, // no name
        ],
      });
      assert.deepStrictEqual(parts, []);
    });

    it("reads features whether they arrive as an array or an id map", () => {
      const asMap = P.partsFrom({
        sequence: PLASMID,
        features: { x1: { name: "FLAG", start: 60, end: 83 } },
      });
      assert.strictEqual(asMap.length, 1);
    });
  });

  describe("merging into the library", () => {
    it("stores the same part once, under the name it was first given", () => {
      const lib = P.merge(
        [{ name: "FLAG", sequence: TAG, type: "CDS" }],
        [{ name: "flag tag", sequence: TAG, type: "misc_feature" }]
      );
      assert.deepStrictEqual(lib, [{ name: "FLAG", type: "CDS", sequence: TAG }]);
    });

    it("keeps different parts apart", () => {
      const lib = P.merge([], [
        { name: "a", sequence: TAG },
        { name: "b", sequence: FILLER.slice(0, 24) },
      ]);
      assert.strictEqual(lib.length, 2);
    });

    it("stores a part once even if two plasmids annotate it on opposite strands", () => {
      // keeping both would find the same span twice, once per strand
      const lib = P.merge([{ name: "AmpR", sequence: TAG }], [{ name: "AmpR", sequence: revcomp(TAG) }]);
      assert.deepStrictEqual(lib.map((p) => p.sequence), [TAG]);
    });
  });

  describe("finding library parts in a new sequence", () => {
    const library = [{ name: "FLAG", type: "CDS", sequence: TAG }];

    it("finds an exact part", () => {
      const found = P.matches({ sequence: PLASMID, features: [] }, library);
      assert.deepStrictEqual(found.map((f) => [f.name, f.start, f.end, f.forward]), [
        ["FLAG", 60, 83, true],
      ]);
    });

    it("finds it on the other strand", () => {
      const seq = FILLER + revcomp(TAG) + FILLER;
      const found = P.matches({ sequence: seq, features: [] }, library);
      assert.strictEqual(found.length, 1);
      assert.strictEqual(found[0].forward, false);
    });

    it("still recognises a long part that has drifted a base or two", () => {
      // 2% of a 180 bp part is three bases; a promoter that close is that promoter
      const promoter = (FILLER + FILLER + FILLER).slice(0, 180);
      const drifted = promoter.slice(0, 40) + "t" + promoter.slice(41, 120) + "a" + promoter.slice(121);
      const found = P.matches(
        { sequence: "acgt".repeat(20) + drifted + "acgt".repeat(20), features: [] },
        [{ name: "CMV-ish", type: "promoter", sequence: promoter }]
      );
      assert.strictEqual(found.length, 1);
      assert.strictEqual(found[0].mismatchCount, 2);
    });

    it("wants a short tag exact, since 23 of 24 bases is a different tag", () => {
      const near = TAG.slice(0, 10) + "t" + TAG.slice(11);
      assert.deepStrictEqual(P.matches({ sequence: FILLER + near + FILLER, features: [] }, library), []);
    });

    it("does not add a second copy of something already annotated there", () => {
      const found = P.matches(
        { sequence: PLASMID, features: [{ name: "a FLAG tag, named differently", start: 60, end: 83 }] },
        library
      );
      assert.deepStrictEqual(found, []);
    });

    it("finds a part that wraps the origin", () => {
      const seq = TAG.slice(12) + FILLER + TAG.slice(0, 12);
      const found = P.matches({ sequence: seq, circular: true, features: [] }, library);
      assert.strictEqual(found.length, 1);
      assert.strictEqual(found[0].start, seq.length - 12);
      assert.strictEqual(found[0].end, 11);
    });

    it("finds nothing in a sequence that has none of it", () => {
      assert.deepStrictEqual(P.matches({ sequence: FILLER, features: [] }, library), []);
    });

    it("copes with an empty library or an empty sequence", () => {
      assert.deepStrictEqual(P.matches({ sequence: PLASMID, features: [] }, []), []);
      assert.deepStrictEqual(P.matches({ sequence: "", features: [] }, library), []);
    });
  });
});
