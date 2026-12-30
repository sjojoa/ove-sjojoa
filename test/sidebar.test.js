const assert = require("assert");
const { columnsFor, currentKey, VIEWS, PROPERTIES_TABS } = require("../src/tabs/sidebar");

const ids = (cols) => cols.map((c) => c.map((p) => p.id + (p.active ? "*" : "")));
const fakeEditor = (panelsShown, tabId) => ({
  getState: () => ({ panelsShown, propertiesTool: tabId ? { tabId } : undefined }),
});

// the layout the editor opens a file on
const DEFAULT = [
  [
    { id: "circular", name: "Circular Map", active: true },
    { id: "rail", name: "Linear Map", active: false },
  ],
  [
    { id: "sequence", name: "Sequence Map", active: true },
    { id: "properties", name: "Properties" },
  ],
];

describe("the left navigation (#61)", () => {
  describe("the layout each item asks for", () => {
    it("shows the map alone for Vector", () => {
      assert.deepStrictEqual(ids(columnsFor("vector", DEFAULT)), [["circular*", "rail"]]);
    });

    it("shows the sequence alone for Sequence", () => {
      assert.deepStrictEqual(ids(columnsFor("sequence", DEFAULT)), [["sequence*"]]);
    });

    it("pairs the map with the sequence for Split", () => {
      assert.deepStrictEqual(ids(columnsFor("split", DEFAULT)), [
        ["circular*", "rail"],
        ["sequence*"],
      ]);
    });

    it("shows the properties panel alone for each of its tabs", () => {
      PROPERTIES_TABS.forEach((key) =>
        assert.deepStrictEqual(ids(columnsFor(key, DEFAULT)), [["properties*"]], key)
      );
    });

    it("keeps whichever map tab was in front", () => {
      const onRail = [
        [
          { id: "circular", active: false },
          { id: "rail", active: true },
        ],
      ];
      assert.deepStrictEqual(ids(columnsFor("vector", onRail)), [["circular", "rail*"]]);
      // and does not move it when it was not
      assert.deepStrictEqual(ids(columnsFor("vector", DEFAULT)), [["circular*", "rail"]]);
    });
  });

  // The thing that would break quietly: an alignment panel's id is generated
  // per alignment, so it cannot be named in the nav. If a nav click dropped it
  // from panelsShown the alignment would close without anyone asking.
  describe("an open alignment survives a nav click", () => {
    const withAlignment = [
      [
        { id: "circular", active: false },
        { id: "rail", active: false },
        { id: "align_abc123", type: "alignment", active: true, name: "Sanger reads" },
      ],
      [{ id: "sequence", name: "Sequence Map", active: true }],
    ];
    const alignmentsIn = (cols) =>
      cols.flat().filter((p) => p.type === "alignment").map((p) => p.id);

    VIEWS.filter((v) => v.key !== "history").forEach((v) => {
      it(`carries it into ${v.label}`, () => {
        assert.deepStrictEqual(
          alignmentsIn(columnsFor(v.key, withAlignment)),
          ["align_abc123"],
          `${v.key} dropped the alignment`
        );
      });
    });

    it("keeps it in the column the panels are in, not a column of its own", () => {
      const cols = columnsFor("sequence", withAlignment);
      assert.strictEqual(cols.length, 1);
      assert.strictEqual(cols[0].length, 2);
    });
  });

  // The Cloning tools and the alignment view rearrange the panels too, so the
  // highlight has to come off the layout rather than off the last click.
  describe("which item the layout on screen corresponds to", () => {
    it("calls the editor's own opening layout Split", () => {
      assert.strictEqual(currentKey(fakeEditor(DEFAULT)), "split");
    });

    it("recognises each item's own layout", () => {
      ["vector", "sequence", "split"].forEach((key) =>
        assert.strictEqual(currentKey(fakeEditor(columnsFor(key, DEFAULT))), key, key)
      );
      PROPERTIES_TABS.forEach((key) =>
        assert.strictEqual(currentKey(fakeEditor(columnsFor(key, DEFAULT), key)), key, key)
      );
    });

    it("highlights nothing for a properties tab with no nav item", () => {
      const cols = columnsFor("features", DEFAULT);
      assert.strictEqual(currentKey(fakeEditor(cols, "genbank")), null);
    });

    it("is not confused by an alignment panel sitting beside the map", () => {
      const cols = columnsFor("vector", [
        [
          { id: "circular", active: true },
          { id: "rail", active: false },
          { id: "align_x", type: "alignment", active: false },
        ],
      ]);
      assert.strictEqual(currentKey(fakeEditor(cols)), "vector");
    });

    it("says nothing rather than guessing at a layout it does not know", () => {
      assert.strictEqual(currentKey(fakeEditor([[{ id: "circular" }], [{ id: "properties" }]])), null);
    });
  });
});
