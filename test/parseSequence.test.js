const assert = require("assert");
const p = require("../src/main_utils/parseSequence.js");
const { correctFileName } = p;

const gb = "LOCUS       pTest        6705 bp ds-DNA circular\r\nFEATURES\r\n";
const snapgene = Buffer.from([0x09, 0x00, 0x00, 0x00, 0x0e, 0x53, 0x6e, 0x61, 0x70, 0x47]);

describe("a .dna file that is really GenBank text", () => {
  it("is renamed so bio-parsers reads it as GenBank", () => {
    assert.strictEqual(correctFileName(gb, "plasmid.dna"), "plasmid.dna.gb");
    assert.strictEqual(correctFileName(Buffer.from(gb), "plasmid.dna"), "plasmid.dna.gb");
  });

  it("leaves a real SnapGene file alone", () => {
    assert.strictEqual(correctFileName(snapgene, "plasmid.dna"), "plasmid.dna");
  });

  it("leaves a file that already says GenBank alone", () => {
    ["p.gb", "p.gbk", "p.GENBANK", "p.gp"].forEach((n) =>
      assert.strictEqual(correctFileName(gb, n), n)
    );
  });

  it("leaves other formats alone", () => {
    assert.strictEqual(correctFileName(">seq\nACGT", "p.fasta"), "p.fasta");
  });

  it("does not trip over a sequence that merely contains LOCUS", () => {
    assert.strictEqual(correctFileName("ACGTLOCUS ACGT", "p.dna"), "p.dna");
  });
});

const { readTagged } = require("../src/main_utils/parseSequence.js");

// A stand-in for src/features/taggedText.js: this is about the shared
// wrapper, not about the format itself (taggedText has its own tests).
const stub = (looks, out) => ({
  looksTagged: () => looks,
  taggedToSequenceData: () => out,
});

describe("reading the lab's tagged format, from a file or a paste", () => {
  it("passes untagged text through, so bio-parsers still gets it", () => {
    assert.strictEqual(readTagged(stub(false), "ACGT", "x"), null);
  });

  it("keeps the name the text carries", () => {
    const got = readTagged(stub(true, { sequenceData: { name: "pUC19" }, warnings: [] }), "t", "fallback");
    assert.strictEqual(got.sequenceData.name, "pUC19");
  });

  it("falls back to the given name when the text has none", () => {
    [undefined, "", "Untitled Sequence"].forEach((name) => {
      const got = readTagged(stub(true, { sequenceData: { name }, warnings: [] }), "t", "fallback");
      assert.strictEqual(got.sequenceData.name, "fallback");
    });
  });

  it("hands back the warnings rather than dropping them", () => {
    const got = readTagged(stub(true, { sequenceData: {}, warnings: ["unclosed tag"] }), "t", "x");
    assert.deepStrictEqual(got.warnings, ["unclosed tag"]);
  });
});

describe("origin-crossing joins", () => {
  const seq = "ACGT".repeat(150); // 600 bp
  const gb =
    "LOCUS       WRAPTEST                 600 bp    DNA     circular SYN 17-DEC-2026\n" +
    "FEATURES             Location/Qualifiers\n" +
    "     CDS             join(561..600,1..53)\n" +
    '                     /label="wrapGene"\n' +
    "ORIGIN\n" +
    seq.replace(/(.{60})/g, "$1\n").split("\n").filter(Boolean)
      .map((line, i) => `${String(i * 60 + 1).padStart(9)} ${line}`).join("\n") +
    "\n//\n";

  it("reads a join across the origin as one wrapped span", async () => {
    const [{ parsedSequence }] = await p.anyToJson(gb, "wrap.gb");
    const f = parsedSequence.features[0];
    assert.strictEqual(f.start, 560);
    assert.strictEqual(f.end, 52);
    assert.strictEqual(f.locations, undefined, "the two halves should be one span");
  });

  it("writes the join back, so other tools can still read the file", async () => {
    const [{ parsedSequence }] = await p.anyToJson(gb, "wrap.gb");
    const out = p.toGenbank(parsedSequence);
    assert.ok(/join\(561\.\.600,1\.\.53\)/.test(out), out.split("ORIGIN")[0]);
    assert.strictEqual(parsedSequence.features[0].locations, undefined, "writing must not mutate");
  });

  it("leaves a real join alone", () => {
    const seqData = {
      circular: true,
      sequence: seq,
      features: [{ name: "twoExons", start: 10, end: 99, locations: [{ start: 10, end: 40 }, { start: 60, end: 99 }] }],
    };
    p.collapseOriginJoin(seqData);
    assert.strictEqual(seqData.features[0].locations.length, 2);
  });

  it("leaves a linear sequence alone", () => {
    const seqData = {
      circular: false,
      sequence: seq,
      features: [{ name: "f", start: 560, end: 52, locations: [{ start: 560, end: 599 }, { start: 0, end: 52 }] }],
    };
    p.collapseOriginJoin(seqData);
    assert.strictEqual(seqData.features[0].locations.length, 2);
  });
});
