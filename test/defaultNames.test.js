const assert = require("assert");
const D = require("../src/features/defaultNames.js");

const seq = (names) => ({ primers: names.map((name, i) => ({ id: `p${i}`, name })) });

describe("the name a new annotation arrives with (#62)", () => {
  it("gives the first free Primer number", () => {
    assert.strictEqual(D.nameFor("primer", seq([])), "Primer1");
    assert.strictEqual(D.nameFor("primer", seq(["Primer1", "Primer2"])), "Primer3");
  });

  it("fills a gap rather than counting past it", () => {
    assert.strictEqual(D.nameFor("primer", seq(["Primer1", "Primer3"])), "Primer2");
  });

  it("ignores primers that are not named Primer#", () => {
    assert.strictEqual(D.nameFor("primer", seq(["M13 fwd", "T7"])), "Primer1");
  });

  it("names nothing else: a counter cannot guess what a feature is", () => {
    assert.strictEqual(D.nameFor("feature", seq([])), null);
    assert.strictEqual(D.nameFor("part", seq([])), null);
  });

  it("survives a sequence with no primers at all", () => {
    assert.strictEqual(D.nameFor("primer", {}), "Primer1");
    assert.strictEqual(D.nameFor("primer", undefined), "Primer1");
  });
});
