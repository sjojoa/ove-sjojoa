const assert = require("assert");
const P = require("../src/features/proteinSearch.js");

// 10 N, then a CDS at 10..57 (ATG + 14 codons + TAA), then filler.
const seq = "N".repeat(10) + "ATG" + "AAA".repeat(14) + "TAA" + "N".repeat(20);
const cds = [{ type: "CDS", start: 10, end: 57, forward: true }];
const inCds = { start: 13, end: 24 };          // codon-aligned inside the CDS
const offFrame = { start: 14, end: 25 };       // same length, wrong frame
const outside = { start: 60, end: 71 };        // past the CDS

describe("an amino-acid search is kept to the frames on screen", () => {
  it("keeps a hit in a frame row that is turned on", () => {
    const kept = P.inScope([offFrame], { sequence: seq, frames: [3], features: [] });
    assert.deepStrictEqual(kept, [offFrame]);
  });

  it("drops a hit whose frame is not displayed", () => {
    assert.deepStrictEqual(
      P.inScope([offFrame], { sequence: seq, frames: [1], features: cds }),
      []
    );
  });

  it("keeps a hit that is in frame with a CDS feature", () => {
    assert.deepStrictEqual(
      P.inScope([inCds], { sequence: seq, features: cds }),
      [inCds]
    );
  });

  it("drops a hit outside every CDS when no frame row is on", () => {
    assert.deepStrictEqual(P.inScope([outside], { sequence: seq, features: cds }), []);
  });

  it("keeps both when one of several hits is in scope", () => {
    const kept = P.inScope([inCds, outside, offFrame], { sequence: seq, features: cds });
    assert.deepStrictEqual(kept, [inCds]);
  });

  it("reads a bottom-strand hit on its own strand", () => {
    const rev = [{ type: "CDS", start: 10, end: 57, forward: false }];
    const hit = { start: 13, end: 24, bottomStrand: true };
    assert.deepStrictEqual(P.inScope([hit], { sequence: seq, features: rev }), [hit]);
    assert.deepStrictEqual(P.inScope([hit], { sequence: seq, features: cds }), []);
  });

  describe("when there is nothing on screen to scope against", () => {
    it("leaves every hit alone rather than hiding them all", () => {
      const hits = [inCds, outside, offFrame];
      assert.deepStrictEqual(P.inScope(hits, { sequence: seq, features: [] }), hits);
      assert.strictEqual(P.hasScope({ sequence: seq, features: [] }), false);
    });

    it("counts a displayed ORF as scope", () => {
      assert.strictEqual(P.hasScope({ orfsShown: true, features: [] }), true);
    });
  });

  it("ignores frame keys that are switched off", () => {
    assert.deepStrictEqual(
      P.framesShown({ 1: true, 2: false, "-1": true, "-2": false }),
      [1, -1]
    );
  });

  describe("a gene that crosses the origin", () => {
    // 78 nt, and the CDS runs 70..9 through the origin: ATG + 4 codons + TAA
    const circSeq = "AAAAAAATAA" + "N".repeat(60) + "ATGAAAAA";
    const wrapCds = [{ type: "CDS", start: 70, end: 9, forward: true }];
    const opts = { sequence: circSeq, circular: true, features: wrapCds };

    it("keeps a hit that wraps the origin in frame with the wrapping CDS", () => {
      const hit = { start: 73, end: 0 };
      assert.deepStrictEqual(P.inScope([hit], opts), [hit]);
    });

    it("keeps a hit past the origin that is in frame with the CDS", () => {
      const hit = { start: 1, end: 6 };
      assert.deepStrictEqual(P.inScope([hit], opts), [hit]);
    });

    it("drops a hit past the origin that is out of frame with the CDS", () => {
      assert.deepStrictEqual(P.inScope([{ start: 2, end: 7 }], opts), []);
    });

    it("no longer waves a wrapping hit through unchecked", () => {
      assert.deepStrictEqual(P.inScope([{ start: 71, end: 2 }], opts), []);
    });

    it("leaves a wrapping CDS alone when the sequence is not circular", () => {
      assert.deepStrictEqual(
        P.inScope([{ start: 73, end: 0 }], { ...opts, circular: false }),
        []
      );
    });

    it("still keeps a hit whose own frame row is displayed", () => {
      const hit = { start: 12, end: 17 };
      assert.deepStrictEqual(
        P.inScope([hit], { ...opts, frames: [1] }),
        [hit]
      );
    });
  });
});
