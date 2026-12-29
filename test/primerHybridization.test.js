const assert = require("assert");
const {
  findSites,
  alignment,
  alignmentColumns,
  describe: describeSite,
  reverseComplement,
  DEFAULT_PARAMS,
} = require("../src/features/primerHybridization");

// 300 bp of non-repetitive template, so a 15+ base stretch is unique in it
const T = (
  "GGCATGAGGGCGGCGGTGGTAGCGCCGGTGGCGGTGGCAGCATGGGCAGCAGCCATCATTACGATCACAGCAGC" +
  "GGCCTGGTGCCGCGCGGCAGCCATATGAAATTCGAACTGGTCGAGTCGAGCTTTCCGGATCCAGTTAAGCTTAC" +
  "CGTGCAAGATTTCTACGGTAAACCGTCCATTCTGGAAAACGGTAAATTAGTGGACCTTCAGATTCTGCGTGAAT" +
  "TTGCCGTATAGCACCGTTTAACCATGGTCTAGAGGTACCCTGCAGGAATTCACTAGTCCCGGGTTAACGCGTAC"
).toUpperCase();

const params = (over) => Object.assign({}, DEFAULT_PARAMS, over);

describe("primer hybridisation: finding binding sites", () => {
  it("places a plain primer on the top strand", () => {
    const primer = T.slice(40, 62);
    const r = findSites(T, primer, {});
    assert.strictEqual(r.reason, null);
    assert.strictEqual(r.sites.length, 1);
    const s = r.sites[0];
    assert.deepStrictEqual([s.start, s.end], [40, 61]);
    assert.strictEqual(s.bottomStrand, false);
    assert.strictEqual(s.annealLength, 22);
    assert.strictEqual(s.tailLength, 0);
    assert.strictEqual(s.mismatchCount, 0);
  });

  it("places a primer found on the bottom strand, with its 3' end at the low coordinate", () => {
    // a reverse primer reads right-to-left on the map, so the base a
    // polymerase extends from is the leftmost one
    const primer = reverseComplement(T.slice(100, 124));
    const r = findSites(T, primer, {});
    assert.strictEqual(r.sites.length, 1);
    const s = r.sites[0];
    assert.deepStrictEqual([s.start, s.end], [100, 123]);
    assert.strictEqual(s.bottomStrand, true);
    assert.strictEqual(s.threePrimeEnd, 100);
  });

  it("treats a 5' tail as a tail, not as mismatches", () => {
    const primer = "GGATCCGAATTC" + T.slice(150, 172);
    const r = findSites(T, primer, {});
    assert.strictEqual(r.sites.length, 1);
    const s = r.sites[0];
    assert.strictEqual(s.annealLength, 22);
    assert.strictEqual(s.tail, "GGATCCGAATTC");
    assert.deepStrictEqual([s.start, s.end], [150, 171]);
    assert.strictEqual(s.mismatchCount, 0);
  });

  it("places a tail far longer than the annealing region (a Gibson overlap)", () => {
    const overlap = "CAGTCTGACTGACATTAGCCGTTAGCAG";
    const primer = overlap + T.slice(200, 222);
    const r = findSites(T, primer, {});
    assert.strictEqual(r.sites.length, 1);
    const s = r.sites[0];
    assert.strictEqual(s.threePrimeEnd, 221);
    assert.ok(s.annealLength >= 22);
    assert.strictEqual(s.annealLength + s.tailLength, primer.length);
    assert.strictEqual(s.mismatchCount, 0);
  });

  it("counts tail bases that happen to pair as part of the annealing region", () => {
    // the boundary between tail and annealing region is where pairing stops,
    // which is all that can be known from the sequences: a tail base sitting
    // over its own complement is paired whatever it was put there for. It
    // moves the reported boundary, never the site or the product.
    const anneal = T.slice(200, 222);
    // one tail base that pairs (it equals the template base just 5' of the
    // site), the rest of the tail deliberately not pairing
    const junction = T[199];
    const filler = T[198] === "C" ? "AAAAAA" : "CCCCCC";
    const r = findSites(T, filler + junction + anneal, {});
    assert.strictEqual(r.sites[0].annealLength, 23);
    assert.strictEqual(r.sites[0].tailLength, 6);
  });

  it("allows one isolated mismatch 5' of the protected 3' end", () => {
    const bases = T.slice(40, 65).split("");
    bases[2] = bases[2] === "A" ? "C" : "A"; // 23 bases from the 3' end
    const r = findSites(T, bases.join(""), {});
    assert.strictEqual(r.sites.length, 1);
    const s = r.sites[0];
    assert.strictEqual(s.mismatchCount, 1);
    assert.strictEqual(s.mismatches[0].templateIndex, 42);
    assert.strictEqual(s.annealLength, 25);
  });

  it("refuses the same mismatch when the isolated-mismatch allowance is off", () => {
    const bases = T.slice(40, 65).split("");
    bases[2] = bases[2] === "A" ? "C" : "A";
    const r = findSites(T, bases.join(""), { params: params({ allowIsolatedMismatch: false }) });
    // the 3' side of the mismatch still matches over 22 bases, so the site is
    // still found — only shorter, with the mismatch left in the tail
    assert.strictEqual(r.sites.length, 1);
    assert.strictEqual(r.sites[0].mismatchCount, 0);
    assert.strictEqual(r.sites[0].annealLength, 22);
  });

  it("reports a site whose 3' terminal bases do not pair, as an overhang", () => {
    const bases = T.slice(40, 65).split("");
    bases[bases.length - 2] = bases[bases.length - 2] === "A" ? "C" : "A";
    const r = findSites(T, bases.join(""), {});
    // whether a polymerase chews this back and extends is the enzyme's
    // business, so the site is shown with the dangling bases marked rather
    // than thrown away
    const s = r.sites[0];
    assert.ok(s, "an unpaired 3' tip should not hide the duplex behind it");
    // the swapped base is one in from the end, so the duplex starts two in
    assert.strictEqual(s.overhang3Length, 2);
    assert.strictEqual(s.overhang3Seq, bases.slice(-2).join(""));
    assert.strictEqual(s.mismatchCount, 0, "a dangling tip is not a mismatch");
    assert.strictEqual(s.annealLength, 23);
  });

  it("will not call two adjacent mismatches isolated", () => {
    const bases = T.slice(40, 65).split("");
    bases[2] = bases[2] === "A" ? "C" : "A";
    bases[3] = bases[3] === "A" ? "C" : "A";
    const r = findSites(T, bases.join(""), {});
    assert.strictEqual(r.sites.length, 1);
    // the pair stops the match, so only the 3' side of them anneals
    assert.strictEqual(r.sites[0].mismatchCount, 0);
    assert.strictEqual(r.sites[0].annealLength, 21);
  });

  it("honours the 3' match length, so a short anneal stops being a site", () => {
    const primer = "CCCCCCCCCCCCCCCCCCCC" + T.slice(60, 76); // 16 nt anneal
    assert.strictEqual(findSites(T, primer, { params: params({ minTm: 0 }) }).sites.length, 1);
    assert.strictEqual(
      findSites(T, primer, { params: params({ minMatch3Prime: 20, minTm: 0 }) }).sites.length,
      0
    );
  });

  it("drops a site whose annealing region melts below the Tm floor", () => {
    const primer = T.slice(60, 76); // 16 nt, AT-rich enough to sit near 50 °C
    const low = findSites(T, primer, { params: params({ minTm: 0 }) });
    assert.strictEqual(low.sites.length, 1);
    assert.ok(Number.isFinite(low.sites[0].tm));
    const high = findSites(T, primer, {
      params: params({ minTm: low.sites[0].tm + 5 }),
    });
    assert.strictEqual(high.sites.length, 0);
  });

  it("reports every site, best first, when a primer binds more than once", () => {
    const repeated = T.slice(40, 62);
    const twice = T + repeated + T.slice(0, 20);
    const r = findSites(twice, repeated, {});
    assert.strictEqual(r.sites.length, 2);
    assert.ok(r.sites.every((s) => s.mismatchCount === 0));
    assert.ok(r.sites[0].start < r.sites[1].start);
  });

  it("ranks an exact site above a mismatched one and a longer one above a shorter", () => {
    const bases = T.slice(40, 65).split("");
    bases[2] = bases[2] === "A" ? "C" : "A";
    const mismatched = bases.join("");
    // a second copy of the template that matches the primer exactly, so one
    // site is perfect and the original is the mismatched one
    const withSecondCopy = T + mismatched;
    const r = findSites(withSecondCopy, mismatched, {});
    assert.ok(r.sites.length >= 2);
    assert.strictEqual(r.sites[0].mismatchCount, 0);
    assert.strictEqual(r.sites[0].start, T.length);
  });

  it("finds a site that wraps the origin of a circular template", () => {
    const primer = T.slice(-10) + T.slice(0, 12);
    assert.strictEqual(findSites(T, primer, { isCircular: false }).sites.length, 0);
    const r = findSites(T, primer, { isCircular: true });
    assert.strictEqual(r.sites.length, 1);
    assert.strictEqual(r.sites[0].start, T.length - 10);
    assert.strictEqual(r.sites[0].end, 11);
  });

  it("says why nothing was found when the primer is shorter than the 3' requirement", () => {
    const r = findSites(T, T.slice(40, 50), {});
    assert.deepStrictEqual(r.sites, []);
    assert.ok(/shorter than/.test(r.reason));
  });

  it("ignores whitespace, digits and case in the pasted bases", () => {
    const messy = "  1 " + T.slice(40, 62).toLowerCase().replace(/(.{5})/g, "$1 ") + "\n";
    const r = findSites(T, messy, {});
    assert.strictEqual(r.sites.length, 1);
    assert.strictEqual(r.sites[0].annealLength, 22);
  });

  it("matches an N in the primer against anything", () => {
    const bases = T.slice(40, 65).split("");
    bases[2] = "N";
    const r = findSites(T, bases.join(""), {});
    assert.strictEqual(r.sites.length, 1);
    assert.strictEqual(r.sites[0].mismatchCount, 0);
    assert.strictEqual(r.sites[0].annealLength, 25);
  });

  it("finds 5'-only sites only when asked, and marks them as non-extending", () => {
    // a primer whose 5' half matches here and whose 3' half matches nothing
    const primer = T.slice(40, 58) + "CCCCCGGGGGCCCCCGGGGG";
    assert.strictEqual(findSites(T, primer, {}).sites.length, 0);
    const r = findSites(T, primer, { params: params({ show5PrimeOnly: true }) });
    assert.strictEqual(r.sites.length, 1);
    assert.strictEqual(r.sites[0].fivePrimeOnly, true);
    assert.strictEqual(r.sites[0].annealLength, 18);
    assert.ok(/will not extend/.test(describeSite(r.sites[0])));
  });

  it("never ranks a 5'-only site above a real one", () => {
    const primer = "GGATCCGAATTC" + T.slice(150, 172);
    const r = findSites(T, primer, { params: params({ show5PrimeOnly: true, minMatch5Prime: 8 }) });
    assert.strictEqual(r.sites[0].fivePrimeOnly, false);
  });
});

describe("primer hybridisation: per-base alignment", () => {
  it("marks tail, match and mismatch separately", () => {
    const bases = T.slice(40, 65).split("");
    bases[4] = bases[4] === "A" ? "C" : "A";
    const primer = "GGATCC" + bases.join("");
    const r = findSites(T, primer, {});
    const a = alignment(r.sites[0], primer, T);
    assert.strictEqual(a.length, primer.length);
    assert.deepStrictEqual(
      a.slice(0, 6).map((x) => x.state),
      ["tail", "tail", "tail", "tail", "tail", "tail"]
    );
    assert.strictEqual(a[10].state, "mismatch");
    assert.strictEqual(a[11].state, "match");
    assert.strictEqual(a[a.length - 1].state, "match");
  });

  it("pairs each annealing base with the template base underneath it, top strand", () => {
    const primer = "AAAA" + T.slice(40, 62);
    const a = alignment(findSites(T, primer, {}).sites[0], primer, T);
    a.forEach((x, i) => {
      if (x.state === "tail") {
        assert.strictEqual(x.templateIndex, null);
      } else {
        assert.strictEqual(x.templateIndex, 40 + i - 4);
        // the primer sits on the top strand, so it pairs with the bottom one
        assert.notStrictEqual(x.partner, x.base);
      }
    });
  });

  it("pairs each annealing base with the template base underneath it, bottom strand", () => {
    const primer = "AAAA" + reverseComplement(T.slice(100, 124));
    const a = alignment(findSites(T, primer, {}).sites[0], primer, T);
    const annealing = a.filter((x) => x.state !== "tail");
    assert.ok(annealing.length >= 24);
    // the primer's 3'-most base sits at the low coordinate and the annealing
    // region runs rightwards from it, because a reverse primer reads leftwards
    assert.strictEqual(annealing[annealing.length - 1].templateIndex, 100);
    assert.strictEqual(annealing[0].templateIndex, 100 + annealing.length - 1);
  });
});

describe("primer hybridisation: reverse complement", () => {
  it("flips a primer and leaves it findable the other way round", () => {
    const primer = T.slice(40, 62);
    const flipped = reverseComplement(primer);
    assert.strictEqual(reverseComplement(flipped), primer);
    assert.strictEqual(findSites(T, flipped, {}).sites[0].bottomStrand, true);
  });
});

describe("what the walk forgives away from the 3\u2032 tip", () => {
  // A 30mer over a unique stretch, so the only question is what the walk
  // forgives. minMatch3Prime is a required pairing length, not a zone of
  // perfection: a bulge or a mismatch in the primer's middle used to throw
  // the whole site away even with fifteen perfect bases below it.
  const region = T.slice(100, 130);
  const drop = (i) => region.slice(0, i) + region.slice(i + 1);
  const swap = (i) => region.slice(0, i) + (region[i] === "A" ? "C" : "A") + region.slice(i + 1);

  it("binds across a base missing from the middle", () => {
    const s = findSites(T, drop(15), {}).sites[0];
    assert.ok(s, "a single-base deletion mid-primer should still bind");
    assert.strictEqual(s.tailLength, 0);
    assert.strictEqual(s.indel.kind, "deletion");
  });

  it("binds across a mismatch in the middle", () => {
    const s = findSites(T, swap(20), {}).sites[0];
    assert.ok(s, "an isolated mismatch mid-primer should still bind");
    assert.strictEqual(s.mismatchCount, 1);
  });

  it("calls an unpaired base at the very 3\u2032 end an overhang, not a mismatch", () => {
    const s = findSites(T, swap(29), {}).sites[0];
    assert.ok(s, "the duplex 5\u2032 of the dangling base is still real");
    assert.strictEqual(s.overhang3Length, 1);
    assert.strictEqual(s.mismatchCount, 0);
    assert.strictEqual(s.indel, null);
    assert.strictEqual(s.annealLength, 29);
  });

  it("lifts the whole tip when the defect is a few bases in", () => {
    // a mismatch three from the end takes the two pairing bases 3' of it
    // with it: the duplex ends where the trouble starts
    const s = findSites(T, swap(27), {}).sites[0];
    assert.ok(s);
    assert.strictEqual(s.overhang3Length, 3);
    assert.strictEqual(s.mismatchCount, 0);
    assert.strictEqual(s.annealLength, 27);
  });

  it("gives up once the 3\u2032 end dangles too far to be worth showing", () => {
    // eight bases of nonsense on the end: past any proofreading rescue
    const r = findSites(T, region + "GGGGGGGG", {});
    assert.strictEqual(r.sites.length, 0);
    assert.ok(/no binding site/.test(r.reason));
  });

  it("will not take a bulge and a dangling tip in the same reading", () => {
    // the dangling bases would buy the register the bulge pays back, which
    // is one duplex slid along rather than two defects
    const r = findSites(T, drop(15) + "GG", {});
    r.sites.forEach((s) =>
      assert.ok(!(s.overhang3Length && s.indel), "overhang and bulge together")
    );
  });

  it("reports one reading of a place, not every alignment of it", () => {
    // a clean primer has exactly one answer, however many ways a bulge could
    // be slid through it
    assert.strictEqual(findSites(T, region, {}).sites.length, 1);
  });
});

describe("a single-base bulge (#62)", () => {
  const region = "GTCACGCACAGGCGCGCCCTCCTG";
  const tpl = "TTACGGATACCTGTCCGCCTTT" + region + "ACTTCACGCAGGTTACCGGAT";
  const site = (primer, opts) => findSites(tpl, primer, { isCircular: false, ...opts }).sites[0];

  it("reads an extra base in the primer as a bulge, not as a tail", () => {
    const s = site("GTCACGCATCAGGCGCGCCCTCCTG");
    assert.strictEqual(s.annealLength, 25);
    assert.strictEqual(s.tailLength, 0);
    assert.strictEqual(s.mismatchCount, 0);
    assert.strictEqual(s.indel.kind, "insertion");
  });

  it("reads a base the primer skips as a bulge on the template side", () => {
    const s = site("GTCACGCAAGGCGCGCCCTCCTG");
    assert.strictEqual(s.tailLength, 0);
    assert.strictEqual(s.indel.kind, "deletion");
  });

  it("still prefers a plain mismatch when one explains the primer", () => {
    const s = site("GTCACGCATAGGCGCGCCCTCCTG");
    assert.strictEqual(s.mismatchCount, 1);
    assert.strictEqual(s.indel, null);
  });

  it("leaves a clean primer alone", () => {
    const s = site(region);
    assert.strictEqual(s.annealLength, region.length);
    assert.strictEqual(s.indel, null);
    assert.strictEqual(s.mismatchCount, 0);
  });

  it("allows only one bulge", () => {
    // two separate extra bases
    const s = site("GTCACGCATCAGGCGTCGCCCTCCTG");
    assert.ok(!s || s.tailLength > 0, "a second bulge should not be absorbed");
  });

  it("can be turned off", () => {
    const s = site("GTCACGCATCAGGCGCGCCCTCCTG", { params: { ...DEFAULT_PARAMS, allowSingleIndel: false } });
    assert.ok(!s || s.tailLength > 0);
  });

  it("marks the bulged base in the alignment rows", () => {
    const primer = "GTCACGCATCAGGCGCGCCCTCCTG";
    const s = site(primer);
    const rows = alignment(s, primer, tpl);
    const ins = rows.filter((r) => r.state === "insertion");
    assert.strictEqual(ins.length, 1);
    assert.strictEqual(ins[0].partner, null, "a bulged base pairs with nothing");
  });
});

describe("the drawn columns keep the two strands in register", () => {
  // The whole point: a bulge must not shift the partners of the bases either
  // side of it. Before the columns were built off the walk's own map, a
  // single extra or missing base re-pointed every column 5' of it at the
  // wrong template base, and a perfectly good primer drew as a run of
  // mismatches.
  const region = T.slice(100, 125);
  const columnsFor = (primer) => {
    const r = findSites(T, primer, {});
    assert.strictEqual(r.sites.length > 0, true, `no site for ${primer}`);
    return alignmentColumns(r.sites[0], primer, T, false);
  };
  // every column that holds a primer base and claims to pair really does
  const pairsUp = { A: "T", T: "A", G: "C", C: "G" };
  const checkMatches = (cols) =>
    cols
      .filter((c) => c.state === "match")
      .forEach((c) =>
        assert.strictEqual(
          pairsUp[c.base],
          c.partner,
          `column ${c.base}/${c.partner} is called a match but does not pair`
        )
      );

  it("pairs every matched column correctly with no bulge", () => {
    checkMatches(columnsFor(region));
  });

  it("pairs every matched column correctly across an extra primer base", () => {
    const cols = columnsFor(region.slice(0, 12) + "T" + region.slice(12));
    checkMatches(cols);
    const bulge = cols.filter((c) => c.state === "insertion");
    assert.strictEqual(bulge.length, 1);
    assert.strictEqual(bulge[0].partner, null, "an inserted base sits over nothing");
  });

  it("leaves a gap column for a template base the primer skips", () => {
    const primer = region.slice(0, 12) + region.slice(13);
    const cols = columnsFor(primer);
    checkMatches(cols);
    const gap = cols.filter((c) => c.state === "skipped");
    assert.strictEqual(gap.length, 1, "the skipped base needs a column of its own");
    assert.strictEqual(gap[0].base, null, "nothing sits over it");
    assert.ok(gap[0].partner, "but the template base it skipped is shown");
    // the primer's bases all still appear, in order, around the gap
    assert.strictEqual(
      cols
        .filter((c) => c.onSite && c.base)
        .map((c) => c.base)
        .join(""),
      primer
    );
  });

  it("runs the template on unbroken under a 5' tail", () => {
    const primer = "GGGGCCCCGG" + region;
    const cols = columnsFor(primer);
    checkMatches(cols);
    const tail = cols.filter((c) => c.state === "tail");
    assert.strictEqual(tail.length, 10);
    tail.forEach((c) => assert.ok(c.partner, "the tail shows what it is sitting over"));
  });
});
