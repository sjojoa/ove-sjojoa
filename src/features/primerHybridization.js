// Where a primer hybridises, under parameters the user can see and change.
//
// The question this answers is "does this primer bind where I think it does,
// and how well" — asked while the primer's own bases are being edited, so it
// has to be cheap enough to run on every keystroke and honest about three
// different things a base can be: paired with the template, mispaired with it,
// or part of a 5' tail that was never meant to pair at all. A view that calls
// a Gibson overlap or a restriction site a mismatch is worse than no view.
//
// Sites are anchored at the primer's 3' end, because that is the end a
// polymerase extends from: a run of matching bases there is what makes a
// binding site, and the match is then grown 5'-ward for as long as the bases
// keep pairing. Whatever is left over at the 5' end is the tail. This is the
// rule the old whole-oligo alignment in cloningTools.js got wrong — it allowed
// a couple of mismatches across the full length of the oligo, which rejects
// every tailed primer outright.
(function (root, factory) {
  const req = typeof require === "function" && typeof module !== "undefined";
  const api = factory(
    req ? require("./mismatchSearch") : root.oveMismatchSearch,
    // dnaTools pulls in @teselagen/sequence-utils, so it is optional: without
    // it the Tm filter simply does not apply.
    req ? require("../cloning/dnaTools") : root.dnaTools
  );
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof root !== "undefined" && root.document) root.ovePrimerHybridization = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (search, dna) {
  // How many bases may hang unpaired off the primer's 3' terminus before the
  // site stops being worth showing. Not a parameter: whether a polymerase
  // will use such a site is a question about the enzyme, not the sequence --
  // a proofreading one (Q5, Phusion, Pfu) will chew the overhang back with
  // its 3'→5' exonuclease and extend, while Taq will not. So the site is
  // reported with the overhang drawn unpaired, and the judgement is left to
  // whoever is running the reaction.
  const MAX_UNPAIRED_3PRIME = 5;

  // Defaults a newly opened sequence starts from. They are deliberately
  // permissive about tails and strict about the 3' end.
  const DEFAULT_PARAMS = {
    // how long the pairing stretch at the 3' end must be before anything is
    // called a binding site
    minMatch3Prime: 15,
    // one mismatch within the pairing stretch, with matching bases either
    // side of it. Two neighbouring mismatches destabilise a duplex far more
    // than two separated ones, so "isolated" is the distinction worth making.
    allowIsolatedMismatch: true,
    // a short stretch can pair perfectly and still not hold at the reaction's
    // temperature
    minTm: 40,
    // sites where the 5' end pairs but the 3' end does not. No product comes
    // off them, so they are off by default, but where a tail anneals is worth
    // knowing.
    show5PrimeOnly: false,
    minMatch5Prime: 15,
  };

  const COMP = {
    a: "t", t: "a", u: "a", g: "c", c: "g", y: "r", r: "y", s: "s", w: "w",
    k: "m", m: "k", b: "v", v: "b", d: "h", h: "d", n: "n", x: "x",
  };
  const comp = (b) => COMP[b] || b;
  const clean = (s) => String(s || "").replace(/[^A-Za-z]/g, "").toLowerCase();
  const pairs = (templateBase, primerBase) =>
    search.basesMatch(templateBase, comp(primerBase), true);

  const tmOf = (seq) => {
    const D = dna || (typeof window !== "undefined" && window.dnaTools);
    if (!D || !seq || seq.length < 2) return NaN;
    const t = D.tm(seq);
    return Number.isFinite(t) ? t : NaN;
  };

  // The template base the primer's base at `k` steps 5'-ward of its 3' end
  // would pair with, or null when the alignment has run off a linear end.
  function partnerAt(seq, anchor, k, bottomStrand, isCircular) {
    const n = seq.length;
    const raw = bottomStrand ? anchor + k : anchor - k;
    if (raw < 0 || raw >= n) {
      if (!isCircular) return null;
      return { index: ((raw % n) + n) % n };
    }
    return { index: raw };
  }

  // One alignment, anchored with the primer's 3'-terminal base on `anchor`.
  //
  // The walk counts two things that are usually the same: kp, how far 5' of
  // the 3' end we are along the primer, and kt, how far along the template.
  // A single-base bulge makes them differ -- an extra base in the primer that
  // the template has no partner for, or a template base the primer skips --
  // and without that the bases 5' of an insertion all land against the wrong
  // partners and the whole run is written off as a tail.
  function growFrom3Prime(seq, primer, anchor, bottomStrand, params, isCircular) {
    const len = primer.length;
    const n = seq.length;
    const mismatches = [];
    const map = new Array(len).fill(null);
    let indel = null;
    let lastMatch = -1;
    // bases hanging unpaired off the 3' terminus, before the duplex starts
    let overhang3 = 0;
    let kp = 0;
    let kt = 0;
    const baseAt = (steps) => {
      const at = partnerAt(seq, anchor, steps, bottomStrand, isCircular);
      if (!at) return null;
      return { index: at.index, base: bottomStrand ? seq[at.index] : comp(seq[at.index]) };
    };
    for (; kp < len && kt < n; kp++, kt++) {
      const at = baseAt(kt);
      if (!at) break;
      const primerBase = primer[len - 1 - kp];
      if (pairs(at.base, primerBase)) {
        lastMatch = kp;
        map[len - 1 - kp] = at.index;
        continue;
      }
      // A base this close to the 3' terminus that does not pair is not a
      // flaw inside a duplex -- the duplex simply starts further in. Lift
      // everything from the tip up to here off the template and carry on,
      // rather than calling it a mismatch or throwing the site away.
      // Whether a polymerase chews the overhang back and extends is a
      // question about the enzyme, so the site is shown either way.
      if (kp < MAX_UNPAIRED_3PRIME) {
        overhang3 = kp + 1;
        for (let j = 0; j < overhang3; j++) map[len - 1 - j] = null;
        lastMatch = -1;
        continue;
      }

      // An unpaired 3' tip and a second defect in the same reading is almost
      // always one duplex slid along: the dangling bases buy the register
      // that the bulge or mismatch then pays back. One claim at a time.
      if (overhang3) break;

      // A bulge, before calling this a mismatch. One or the other, once.
      //
      // Only when a decent run of pairing follows it. Any two sequences can
      // be made to agree for one more base by sliding one along, so without
      // that a 5' tail gets eaten a base at a time instead of being called a
      // tail -- which is the thing this view exists to tell apart.
      const RUN_AFTER_INDEL = 6;
      const runFrom = (p0, t0) => {
        let run = 0;
        for (let i = 0; p0 + i < len && t0 + i < n; i++) {
          const b = baseAt(t0 + i);
          if (!b || !pairs(b.base, primer[len - 1 - (p0 + i)])) break;
          run += 1;
        }
        return run;
      };
      // An unpaired 3' tip and a bulge in the same reading is almost always
      // the same duplex slid along rather than a second defect: the dangling
      // bases buy the register the bulge then pays back. One claim at a time.
      if (overhang3) break;

      if (params.allowSingleIndel !== false && !indel) {
        const nextPrimer = kp + 1 < len ? primer[len - 1 - (kp + 1)] : null;
        const nextTemplate = baseAt(kt + 1);
        // an extra base in the primer: it has no partner, and the base 5' of
        // it pairs with the template base this one failed against
        if (nextPrimer && pairs(at.base, nextPrimer) && runFrom(kp + 1, kt) >= RUN_AFTER_INDEL) {
          indel = { kind: "insertion", primerIndex: len - 1 - kp, base: primerBase.toUpperCase() };
          map[len - 1 - kp] = null;
          kt -= 1; // the template does not advance for an inserted base
          continue;
        }
        // a base the primer skips: the template has one the primer does not
        if (
          nextTemplate &&
          pairs(nextTemplate.base, primerBase) &&
          runFrom(kp, kt + 1) >= RUN_AFTER_INDEL
        ) {
          indel = {
            kind: "deletion",
            primerIndex: len - 1 - kp,
            templateIndex: at.index,
            templateBase: at.base.toUpperCase(),
          };
          // the loop header advances the template; the primer stays where it
          // is, so this base meets the next template base along
          kp -= 1;
          continue;
        }
      }

      if (!params.allowIsolatedMismatch || mismatches.length) break;
      mismatches.push({
        primerIndex: len - 1 - kp,
        templateIndex: at.index,
        base: primerBase.toUpperCase(),
        templateBase: at.base.toUpperCase(),
      });
      map[len - 1 - kp] = at.index;
    }
    // The annealing region has to end on a pairing base at both ends; a
    // mismatch at its 5' edge is just the first base of the tail. `footprint`
    // is how much of the primer sits on the template, overhang included;
    // `L` is how much of it is actually paired.
    const footprint = lastMatch + 1;
    const L = footprint - overhang3;
    if (L < params.minMatch3Prime || L < 2) return null;
    const kept = mismatches.filter((m) => len - 1 - m.primerIndex < footprint);

    const annealStart = len - footprint;
    const annealSeq = primer.slice(annealStart, len - overhang3);
    // the bulged base pairs with nothing, so it contributes no stacking
    const inAnneal = indel && len - 1 - indel.primerIndex < footprint ? indel : null;
    const pairedSeq =
      inAnneal && inAnneal.kind === "insertion"
        ? annealSeq.slice(0, inAnneal.primerIndex - annealStart) +
          annealSeq.slice(inAnneal.primerIndex - annealStart + 1)
        : annealSeq;
    const tm = tmOf(pairedSeq);
    if (Number.isFinite(tm) && tm < params.minTm) return null;

    // the template covers one base fewer than the primer across an insertion,
    // and one more across a deletion
    const templateSpan =
      footprint + (inAnneal ? (inAnneal.kind === "insertion" ? -1 : 1) : 0);
    const end3 = anchor;
    const other = bottomStrand ? anchor + templateSpan - 1 : anchor - templateSpan + 1;
    const wrapped = ((other % n) + n) % n;
    return {
      start: bottomStrand ? end3 : wrapped,
      end: bottomStrand ? wrapped : end3,
      bottomStrand,
      threePrimeEnd: end3,
      annealLength: L,
      annealSeq: annealSeq.toUpperCase(),
      tail: primer.slice(0, annealStart).toUpperCase(),
      tailLength: annealStart,
      // unpaired bases at the 3' tip: no polymerase without proofreading will
      // extend from them, but the duplex 5' of them is real
      overhang3Length: overhang3,
      overhang3Seq: overhang3 ? primer.slice(len - overhang3).toUpperCase() : "",
      mismatches: kept,
      mismatchCount: kept.length,
      indel: inAnneal,
      map,
      tm,
      fivePrimeOnly: false,
    };
  }

  // The mirror image: the 5' end pairs, the 3' end does not. Nothing extends
  // from these, so they are reported as what they are and never ranked first.
  function growFrom5Prime(seq, primer, anchor, bottomStrand, params, isCircular) {
    const len = primer.length;
    const n = seq.length;
    let matched = 0;
    for (let k = 0; k < len && k < n; k++) {
      // the 5' end sits at `anchor` and the primer runs the other way round
      const raw = bottomStrand ? anchor - k : anchor + k;
      if (raw < 0 || raw >= n) {
        if (!isCircular) break;
      }
      const index = ((raw % n) + n) % n;
      const templateBase = bottomStrand ? seq[index] : comp(seq[index]);
      if (!pairs(templateBase, primer[k])) break;
      matched = k + 1;
    }
    // a primer that pairs all the way through is a 3' site, already reported
    if (matched < params.minMatch5Prime || matched >= len) return null;
    const annealSeq = primer.slice(0, matched);
    const tm = tmOf(annealSeq);
    if (Number.isFinite(tm) && tm < params.minTm) return null;
    const other = bottomStrand ? anchor - matched + 1 : anchor + matched - 1;
    const wrapped = ((other % n) + n) % n;
    return {
      start: bottomStrand ? wrapped : anchor,
      end: bottomStrand ? anchor : wrapped,
      bottomStrand,
      threePrimeEnd: null,
      annealLength: matched,
      annealSeq: annealSeq.toUpperCase(),
      tail: primer.slice(matched).toUpperCase(),
      tailLength: len - matched,
      mismatches: [],
      mismatchCount: 0,
      tm,
      fivePrimeOnly: true,
    };
  }

  // { primer, sites, reason, params }
  function findSites(template, primerBases, options) {
    const opts = options || {};
    const params = Object.assign({}, DEFAULT_PARAMS, opts.params || opts);
    const primer = clean(primerBases);
    const seq = clean(template);
    const isCircular = !!opts.isCircular;
    const out = { primer: primer.toUpperCase(), sites: [], reason: null, params };

    if (!primer) return Object.assign(out, { reason: "no primer bases" });
    if (!seq) return Object.assign(out, { reason: "no template" });
    if (primer.length < params.minMatch3Prime) {
      return Object.assign(out, {
        reason: `this primer is ${primer.length} nt, shorter than the ${params.minMatch3Prime} bases currently required to match at the 3′ end`,
      });
    }

    let sites = [];
    for (let anchor = 0; anchor < seq.length; anchor++) {
      const top = growFrom3Prime(seq, primer, anchor, false, params, isCircular);
      if (top) sites.push(top);
      const bottom = growFrom3Prime(seq, primer, anchor, true, params, isCircular);
      if (bottom) sites.push(bottom);
      if (params.show5PrimeOnly) {
        const t5 = growFrom5Prime(seq, primer, anchor, false, params, isCircular);
        if (t5) sites.push(t5);
        const b5 = growFrom5Prime(seq, primer, anchor, true, params, isCircular);
        if (b5) sites.push(b5);
      }
    }

    sites.sort(
      (a, b) =>
        (a.fivePrimeOnly ? 1 : 0) - (b.fivePrimeOnly ? 1 : 0) ||
        // Fewest things wrong with it first. A bulge counts: without the old
        // 3'-protection rule there is nothing else stopping a bulged reading
        // of a perfectly good primer from tying with the clean one, and any
        // two sequences can be made to agree for one more base by sliding
        // one of them along.
        (a.overhang3Length || 0) + a.mismatchCount + (a.indel ? 1 : 0) -
          ((b.overhang3Length || 0) + b.mismatchCount + (b.indel ? 1 : 0)) ||
        a.mismatchCount - b.mismatchCount ||
        b.annealLength - a.annealLength ||
        a.start - b.start ||
        (a.bottomStrand ? 1 : 0) - (b.bottomStrand ? 1 : 0)
    );
    // One place the primer binds, not several readings of it. A bulge or an
    // unpaired 3' tip buys an alternative alignment over almost the same
    // bases -- especially in a homopolymer run, where sliding the duplex one
    // base along costs nothing -- and the best reading of a place is the only
    // one worth showing. Two real binding sites do not overlap.
    const covered = [];
    const spanOf = (s) => {
      const out2 = new Set();
      for (let i = s.start; ; i = (i + 1) % seq.length) {
        out2.add(i);
        if (i === s.end) break;
      }
      return out2;
    };
    out.sites = sites.filter((s) => {
      const span = spanOf(s);
      const clash = covered.some(
        (c) => c.bottomStrand === s.bottomStrand && [...span].some((i) => c.span.has(i))
      );
      if (clash) return false;
      covered.push({ bottomStrand: s.bottomStrand, span });
      return true;
    });
    sites = out.sites;
    if (!sites.length) {
      out.reason = `no binding site: no ${params.minMatch3Prime}+ base stretch at this primer's 3′ end pairs with the template${
        params.allowIsolatedMismatch ? " (one isolated mismatch allowed)" : ""
      }, counting from at most ${MAX_UNPAIRED_3PRIME} unpaired bases in from the 3′ tip`;
    }
    return out;
  }

  // Per-base, 5'→3' along the primer, for rendering: what each base is and
  // what it is sitting over.
  // [{ base, state: "tail" | "match" | "mismatch", templateIndex, partner }]
  function alignment(site, primerIn, template) {
    const primer = clean(primerIn || "");
    const seq = clean(template || "");
    const len = primer.length;
    const n = seq.length;
    const mm = new Set(site.mismatches.map((m) => m.primerIndex));
    // bases dangling off the 3' tip sit on the template but pair with nothing
    const over3 = site.overhang3Length || 0;
    const footprint = site.annealLength + over3;
    const out = [];
    for (let i = 0; i < len; i++) {
      // k counts 5'-ward from the 3' end for a 3'-anchored site; a 5'-only
      // site is anchored the other way round
      const isOverhang3 = !site.fivePrimeOnly && over3 > 0 && i >= len - over3;
      const inAnneal = site.fivePrimeOnly
        ? i < site.annealLength
        : i >= len - footprint && !isOverhang3;
      let templateIndex = null;
      if (inAnneal && n && site.map) {
        // the walk recorded which template base each primer base met, which
        // is the only honest answer once a bulge is in play
        templateIndex = site.map[i];
      } else if (inAnneal && n) {
        const raw = site.fivePrimeOnly
          ? site.bottomStrand
            ? (site.end - i)
            : (site.start + i)
          : site.bottomStrand
          ? site.start + (len - 1 - i)
          : site.end - (len - 1 - i);
        templateIndex = ((raw % n) + n) % n;
      }
      const partner =
        templateIndex === null
          ? null
          : (site.bottomStrand ? seq[templateIndex] : comp(seq[templateIndex])).toUpperCase();
      out.push({
        base: primer[i].toUpperCase(),
        state: isOverhang3
          ? "overhang3"
          : !inAnneal
          ? "tail"
          : site.indel && site.indel.kind === "insertion" && site.indel.primerIndex === i
            ? "insertion"
            : mm.has(i)
              ? "mismatch"
              : "match",
        templateIndex,
        partner,
      });
    }
    return out;
  }

  // The alignment as drawn columns: one per printed position, each carrying
  // the template base it actually sits over, with `context` flanks either end.
  //
  // The template index comes off the walk's own map, not from counting out
  // from an anchor. Counting assumes one primer base per template base, which
  // a bulge breaks: every column to one side of it then shows a partner that
  // base never met, and the duplex reads as a run of mismatches that are not
  // there.
  function alignmentColumns(site, primerIn, template, isCircular, context) {
    const rows = alignment(site, primerIn, template);
    const seq = clean(template);
    const n = seq.length;
    const CONTEXT = context == null ? 8 : context;
    const step = site.bottomStrand ? -1 : 1;
    const stepFrom = (idx, d) => {
      if (idx == null || !n) return null;
      const raw = idx + d;
      if (raw >= 0 && raw < n) return raw;
      return isCircular ? ((raw % n) + n) % n : null;
    };
    const partnerAt = (idx) =>
      idx == null ? null : (site.bottomStrand ? seq[idx] : comp(seq[idx])).toUpperCase();

    const cols = rows.map((row) => ({
      onSite: true,
      base: row.base,
      state: row.state,
      templateIndex: row.templateIndex,
    }));
    // A template base the primer steps over gets a column of its own with
    // nothing above it, so the gap stays visible and the two lines stay in
    // register instead of closing up over it. It sits 3' of the primer base
    // that stepped over it.
    if (site.indel && site.indel.kind === "deletion" && site.indel.primerIndex < rows.length) {
      cols.splice(site.indel.primerIndex + 1, 0, {
        onSite: true,
        base: null,
        state: "skipped",
        templateIndex: site.indel.templateIndex,
      });
    }
    // The template under the 5' tail and the flanks, stepped out from the
    // outermost mapped column: away from the bulge the two strands advance
    // together again. An inserted base keeps its null — the template has
    // nothing under it, and that blank is the bulge.
    const first = cols.findIndex((c) => c.templateIndex != null);
    let last = -1;
    cols.forEach((c, i) => {
      if (c.templateIndex != null) last = i;
    });
    if (first >= 0) {
      for (let i = first - 1; i >= 0; i--)
        cols[i].templateIndex = stepFrom(cols[i + 1].templateIndex, -step);
      for (let i = last + 1; i < cols.length; i++)
        cols[i].templateIndex = stepFrom(cols[i - 1].templateIndex, step);
      for (let k = 0; k < CONTEXT; k++) {
        cols.unshift({
          onSite: false,
          base: null,
          state: "context",
          templateIndex: stepFrom(cols[0].templateIndex, -step),
        });
        cols.push({
          onSite: false,
          base: null,
          state: "context",
          templateIndex: stepFrom(cols[cols.length - 1].templateIndex, step),
        });
      }
    }
    cols.forEach((c) => {
      c.partner = partnerAt(c.templateIndex);
    });
    return cols;
  }

  // "1 240–259 (top) · 20 nt annealing · 6 nt 5′ tail · 1 mismatch · Tm 61.2 °C"
  function describe(site) {
    const bits = [
      `${site.start + 1}–${site.end + 1} (${site.bottomStrand ? "bottom" : "top"} strand)`,
      `${site.annealLength} nt annealing`,
    ];
    if (site.tailLength) bits.push(`${site.tailLength} nt ${site.fivePrimeOnly ? "3′" : "5′"} tail`);
    if (site.overhang3Length)
      bits.push(`${site.overhang3Length} nt unpaired at the 3′ end`);
    if (site.mismatchCount)
      bits.push(
        `${site.mismatchCount} mismatch${site.mismatchCount > 1 ? "es" : ""} (${site.mismatches
          .map((m) => `${m.templateIndex + 1} ${m.templateBase}·${m.base}`)
          .join(", ")})`
      );
    if (Number.isFinite(site.tm)) bits.push(`Tm ${site.tm.toFixed(1)} °C`);
    if (site.fivePrimeOnly) bits.push("5′ end only — will not extend");
    return bits.join(" · ");
  }

  const reverseComplement = (seq) => search.reverseComplement(clean(seq)).toUpperCase();

  return { findSites, alignment, alignmentColumns, describe, reverseComplement, DEFAULT_PARAMS };
});
