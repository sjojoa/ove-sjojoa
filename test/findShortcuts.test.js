const assert = require("assert");
const F = require("../src/features/findShortcuts");

// a stand-in editor: records what it was asked to update
function fakeEditor(state) {
  const calls = [];
  return {
    calls,
    getState: () => state,
    updateEditor: (patch) => {
      calls.push(patch);
      Object.assign(state, patch);
    },
  };
}
const now = (fn) => fn();
const open = { isOpen: true };

describe("find shortcuts (#51)", () => {
  // the module remembers the match it last acted on; closing the bar clears it
  beforeEach(() => F.onMatch(null, { isOpen: false }, () => fakeEditor({}), now));

  describe("the match becomes the selection", () => {
    it("selects the match the find bar is on", () => {
      const ed = fakeEditor({ findTool: open, selectionLayer: {} });
      F.onMatch({ start: 10, end: 20 }, open, () => ed, now);
      assert.deepStrictEqual(ed.calls, [{ selectionLayer: { start: 10, end: 20, forward: true } }]);
    });

    it("follows every step through the matches", () => {
      const ed = fakeEditor({ findTool: open, selectionLayer: {} });
      F.onMatch({ start: 10, end: 20 }, open, () => ed, now);
      F.onMatch({ start: 30, end: 40 }, open, () => ed, now);
      assert.strictEqual(ed.calls.length, 2);
      assert.deepStrictEqual(ed.calls[1], { selectionLayer: { start: 30, end: 40, forward: true } });
    });

    it("keeps a reverse-strand match on its own strand", () => {
      const ed = fakeEditor({ findTool: open, selectionLayer: {} });
      F.onMatch({ start: 10, end: 20, forward: false }, open, () => ed, now);
      assert.strictEqual(ed.calls[0].selectionLayer.forward, false);
    });

    it("does not re-select the same match on every re-render", () => {
      const ed = fakeEditor({ findTool: open, selectionLayer: {} });
      F.onMatch({ start: 10, end: 20 }, open, () => ed, now);
      F.onMatch({ start: 10, end: 20 }, open, () => ed, now);
      assert.strictEqual(ed.calls.length, 1);
    });

    it("leaves the selection alone when there is no match", () => {
      const ed = fakeEditor({ findTool: open, selectionLayer: {} });
      F.onMatch({ start: -1, end: -1 }, open, () => ed, now);
      assert.deepStrictEqual(ed.calls, []);
    });

    it("leaves the selection alone while the find bar is shut", () => {
      const ed = fakeEditor({ findTool: {}, selectionLayer: {} });
      F.onMatch({ start: 10, end: 20 }, { isOpen: false }, () => ed, now);
      assert.deepStrictEqual(ed.calls, []);
    });

    it("re-selects the same match after the bar is closed and reopened", () => {
      const ed = fakeEditor({ findTool: open, selectionLayer: {} });
      F.onMatch({ start: 10, end: 20 }, open, () => ed, now);
      F.onMatch({ start: 10, end: 20 }, { isOpen: false }, () => ed, now);
      ed.updateEditor({ selectionLayer: { start: 0, end: 5 } }); // the user selected something else
      F.onMatch({ start: 10, end: 20 }, open, () => ed, now);
      assert.deepStrictEqual(ed.calls[ed.calls.length - 1], {
        selectionLayer: { start: 10, end: 20, forward: true },
      });
    });

    it("leaves a match that is already the selection alone", () => {
      const ed = fakeEditor({ findTool: open, selectionLayer: { start: 10, end: 20, forward: true } });
      F.onMatch({ start: 10, end: 20 }, open, () => ed, now);
      assert.deepStrictEqual(ed.calls, []);
    });
  });

  describe("opening the bar in a mode", () => {
    const doc = { querySelector: () => null };

    it("cmd+F asks for DNA mode and starts from the first match", () => {
      const ed = fakeEditor({ findTool: { isOpen: false, dnaOrAA: "AA", matchNumber: 7, searchString: "atg" } });
      F.openFind(F.DNA, doc, ed);
      assert.deepStrictEqual(ed.calls[0].findTool, {
        isOpen: true, dnaOrAA: "DNA", matchNumber: 0, searchString: "atg",
      });
    });

    it("cmd+shift+F asks for protein mode, keeping what was typed", () => {
      const ed = fakeEditor({ findTool: { isOpen: true, dnaOrAA: "DNA", matchNumber: 3, searchString: "MDYK" } });
      F.openFind(F.AA, doc, ed);
      assert.strictEqual(ed.calls[0].findTool.dnaOrAA, "AA");
      assert.strictEqual(ed.calls[0].findTool.searchString, "MDYK");
    });
  });
});
