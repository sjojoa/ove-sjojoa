const assert = require("assert");
const T = require("../src/alignment/openTabs");

const sequenceOf = (doc) => doc.seqJson || null;
const docs = [
  { id: 1, name: "pA11990.gb", filePath: "/seq/pA11990.gb", seqJson: { name: "pA11990", sequence: "ATGC" } },
  { id: 2, name: "Assembly 1", seqJson: { sequence: "GGGTTT" } },
  { id: 3, name: "Empty", seqJson: { name: "Empty", sequence: "" } },
  { id: 4, name: "Loading", seqJson: null },
];

describe("open tabs in the alignment dialog (#49)", () => {
  it("offers every open tab that has bases in it", () => {
    assert.deepStrictEqual(
      T.list(docs, sequenceOf).map((t) => [t.id, t.name, t.length, t.saved]),
      [
        [1, "pA11990", 4, true],
        [2, "Assembly 1", 6, false],
      ]
    );
  });

  it("names a sequence that has no name of its own after its tab", () => {
    assert.strictEqual(T.entryFor(docs[1], sequenceOf).name, "Assembly 1");
  });

  it("marks the entry so the dialog can show where it came from", () => {
    assert.strictEqual(T.entryFor(docs[0], sequenceOf).fromOpenTab, true);
  });

  it("hands over a copy, since the dialog trims the sequences it is given", () => {
    const doc = { id: 9, name: "read", seqJson: { name: "read", sequence: "ATGC", chromatogramData: { qualNums: [1, 2] } } };
    const entry = T.entryFor(doc, sequenceOf);
    entry.sequence = "AT";
    entry.chromatogramData.qualNums = [1];
    assert.strictEqual(doc.seqJson.sequence, "ATGC");
    assert.deepStrictEqual(doc.seqJson.chromatogramData.qualNums, [1, 2]);
  });

  it("keeps the features and topology, so the alignment is not just bases", () => {
    const doc = { id: 9, name: "p", seqJson: { name: "p", sequence: "ATGC", circular: true, features: [{ name: "f" }] } };
    const entry = T.entryFor(doc, sequenceOf);
    assert.strictEqual(entry.circular, true);
    assert.deepStrictEqual(entry.features, [{ name: "f" }]);
  });

  it("knows which tabs are already in the list", () => {
    const added = [{ name: "pA11990" }];
    assert.strictEqual(T.alreadyAdded(added, "pA11990"), true);
    assert.strictEqual(T.alreadyAdded(added, "Assembly 1"), false);
    assert.strictEqual(T.alreadyAdded(undefined, "pA11990"), false);
  });

  it("offers nothing when no tab is open", () => {
    assert.deepStrictEqual(T.list([], sequenceOf), []);
  });
});
