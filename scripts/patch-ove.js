// Small fixes to the open-vector-editor UMD bundle, applied after `yarn install`.
// Each patch is idempotent and only warns if the target text isn't found
// (e.g. after an OVE upgrade), so installs never fail because of it.
const fs = require("fs");
const path = require("path");

const bundlePath = path.join(
  __dirname,
  "..",
  "node_modules",
  "open-vector-editor",
  "umd",
  "open-vector-editor.js"
);

const patches = [
  {
    name: "pairwise alignment uses the right chromatogram for each read",
    from: "chromatogramData: seqsToAlign[innerIndex].chromatogramData",
    to: "chromatogramData: seqsToAlign[innerIndex > 0 ? topIndex + 1 : 0].chromatogramData",
  },
  {
    name: "alignments show chromatograms and reference features by default",
    from: "  axisNumbers: true,\n  chromatogram: false,\n  dnaColors: false,\n  features: false,",
    to: "  axisNumbers: true,\n  chromatogram: true,\n  dnaColors: false,\n  features: true,",
  },
  {
    // AlignmentView deletes its data when it unmounts, which happens on every
    // tab switch inside the editor, leaving "No Tracks Found" when you come back
    name: "alignments survive switching tabs",
    from: "    removeAlignmentFromRedux({\n      id: id\n    });\n    this.onShortcutCopy",
    to: "    // (alignment kept in redux so it still shows after switching tabs)\n    this.onShortcutCopy",
  },
  {
    // Two things were wrong with the trace canvas. It was sized in CSS pixels,
    // so on a Retina screen the display blew every trace up 2x -- that is the
    // softness. And a whole-plasmid read asks for a canvas wider than the
    // 65,535px browsers allow, and an oversized canvas draws nothing at all.
    // Paint at the device's own resolution, backing off only as far as the cap
    // forces, and give the element an explicit CSS size so the height can be
    // read back on later paints instead of the bitmap we just rescaled.
    name: "chromatograms are drawn at the screen's real resolution",
    from: "  var maxHeight = peakCanvas.height;",
    to: "  var maxHeight = parseFloat(peakCanvas.style.height) || peakCanvas.height;",
  },
  {
    name: "chromatograms fit the canvas size browsers allow",
    from: "  var maxWidth = seqLengthWithGaps * charWidth;\n  peakCanvas.width = maxWidth;",
    to:
      "  var maxWidth = seqLengthWithGaps * charWidth;\n" +
      "  var pxRatio = Math.min(window.devicePixelRatio || 1, 65535 / Math.max(maxWidth, 1));\n" +
      "  peakCanvas.width = Math.round(maxWidth * pxRatio);\n" +
      "  peakCanvas.height = Math.round(maxHeight * pxRatio);\n" +
      "  peakCanvas.style.width = maxWidth + \"px\";\n" +
      "  peakCanvas.style.height = maxHeight + \"px\";\n" +
      "  ctx.setTransform(pxRatio, 0, 0, pxRatio, 0, 0);",
  },
  {
    // a full-height trace pushes the next read off the screen
    name: "chromatograms are not as tall",
    from: '    ref: canvasRef,\n    height: "100"',
    to: '    ref: canvasRef,\n    height: "62"',
  },
  {
    name: "alignment track names are red, or blue for the selected read",
    from: 'className: "alignmentTrackNameDiv",',
    to: 'className: "alignmentTrackNameDiv " + (i === 0 ? "ove-track-template" : "ove-track-read ove-track-read-" + i),',
  },
  {
    name: "alignment track names carry a direction arrow and row controls",
    from: "minimal: true\n        }), name), ",
    to: "minimal: true\n        }), window.oveReadTracks ? window.oveReadTracks.controls(react_default.a, i, name, i === 0) : null, name), ",
  },
  {
    name: "previous/next mismatch buttons in the alignment top bar",
    from: 'className: "alignmentViewBackButton"\n    })), ',
    to: 'className: "alignmentViewBackButton"\n    })), window.oveRenderMismatchNav ? window.oveRenderMismatchNav(react_default.a, _this4) : null, window.oveReadTracks ? window.oveReadTracks.topBar(react_default.a) : null, ',
  },
  {
    name: "alignment feature labels shown by default",
    from: "  alignmentAnnotationLabelVisibility: {\n    features: false,",
    to: "  alignmentAnnotationLabelVisibility: {\n    features: true,",
  },
  {
    name: "pairwise alignment feature labels shown by default",
    from: "  pairwise_alignmentAnnotationLabelVisibility: {\n    features: false,",
    to: "  pairwise_alignmentAnnotationLabelVisibility: {\n    features: true,",
  },
  {
    // Same dialog, same scope: `this.props` carries the primer's bases, its
    // coordinates and redux-form's `change`, which is everything the
    // hybridisation view needs. OVE's own getAdditionalEditAnnotationComps
    // prop is left alone for other uses.
    name: "hybridisation view in the add/edit primer dialog",
    from: "getAdditionalEditAnnotationComps && getAdditionalEditAnnotationComps(this.props),",
    to: "getAdditionalEditAnnotationComps && getAdditionalEditAnnotationComps(this.props), (window.ovePrimerDialog ? window.ovePrimerDialog.render(react_default.a, this.props) : null),",
  },
  {
    // the shared Add/Edit annotation dialog has `change` (redux-form) and
    // `initialValues` in scope here, which is all the colour field needs
    name: "colour picker in the add/edit annotation dialog",
    from: "})), renderTypes || null, renderTags || null,",
    to: "})), renderTypes || null, (window.oveFeatureColorField ? window.oveFeatureColorField(react_default.a, { change: change, initialValues: initialValues, readOnly: _this2.props.readOnly, annotationTypePlural: annotationTypePlural }) : null), renderTags || null,",
  },
  {
    // OVE overwrote the colour with the type's on every save, and indexed
    // getFeatureToColorMap instead of calling it (so it wrote undefined).
    // Keep an explicitly chosen colour; fall back to the type's when unset.
    name: "saving a feature keeps its chosen colour",
    from: "                    updatedData.color = getFeatureToColorMap[updatedData.type];",
    to: "                    if (!updatedData.color) updatedData.color = getFeatureToColorMap()[updatedData.type];",
  },
  {
    // Upstream gave every CDS feature its own translation, stopping dead at
    // that feature's end. src/features/cdsReadThrough.js instead returns one
    // translation per reading frame — tag, linker and gene share a row — and
    // carries it through to the next in-frame stop codon.
    name: "one CDS translation per reading frame, read through to the stop codon",
    from: "Object(lodash[\"reduce\"])(cdsFeatures, function (acc, cdsFeature) {\n    acc[cdsFeature.id] = translationsSelector_extends({}, cdsFeature, {\n      translationType: \"CDS Feature\"\n    });\n    return acc;\n  }, {})",
    to: "(window.oveCdsTranslations ? window.oveCdsTranslations(cdsFeatures, sequence, isCircular) : Object(lodash[\"reduce\"])(cdsFeatures, function (acc, cdsFeature) {\n    acc[cdsFeature.id] = translationsSelector_extends({}, cdsFeature, {\n      translationType: \"CDS Feature\"\n    });\n    return acc;\n  }, {}))",
  },
  {
    // updateEditor hard-codes disregardUndo, so anything written through the
    // public editor API lands outside the undo stack. The meta argument the
    // underlying function already takes is simply never passed on; with it,
    // a caller can ask for its change to be undoable (#48).
    name: "editor.updateEditor can ask for its change to be undoable",
    from: "  editor.updateEditor = function (values) {\n    updateEditor(createVectorEditor_store, editorName, values);\n  };",
    to: "  editor.updateEditor = function (values, extraMeta) {\n    updateEditor(createVectorEditor_store, editorName, values, extraMeta);\n  };",
  },
  {
    // How much of each read actually matched. The space under a read's name was
    // empty, and "is this clone right" is the first thing anyone asks of an
    // alignment, so the count goes there rather than in a separate report.
    name: "each read's name says how many of its bases match the template",
    from: "}, \"TRIMMED\"), sequenceData.sequence.length, \" bps\")), /*#__PURE__*/react_default.a.createElement(HorizontalPanelDragHandle, {",
    to: "}, \"TRIMMED\"), sequenceData.sequence.length, \" bps\", window.oveReadTracks ? window.oveReadTracks.matchSummary(react_default.a, i, alignmentTracks) : null)), /*#__PURE__*/react_default.a.createElement(HorizontalPanelDragHandle, {",
  },
  {
    // The alignment dialog took sequences from disk or from pasted text only.
    // src/alignment/openTabs.js adds the sequences already open in a tab, which
    // is the only way to reach one the Cloning tools built and nobody saved.
    name: "the alignment dialog offers the sequences already open in a tab",
    from: "      }), /*#__PURE__*/react_default.a.createElement(\"h6\", {\n        style: {\n          marginTop: 15\n        }\n      }, \"Sequences To Align: \")",
    to: "      }), window.oveAlignOpenTabs && window.oveAlignOpenTabs.picker(react_default.a, function (seq) {\n        fields.push(seq);\n      }, sequencesToAlign), /*#__PURE__*/react_default.a.createElement(\"h6\", {\n        style: {\n          marginTop: 15\n        }\n      }, \"Sequences To Align: \")",
  },
  {
    // ...and a row that came from a tab says so, since it has no file behind it
    name: "a sequence added from a tab is marked as one",
    from: "        }, \" \", \"(\", addedSeq.sequence.length, \" bps)\")), index === templateSeqIndex",
    to: "        }, \" \", \"(\", addedSeq.sequence.length, \" bps)\")), addedSeq.fromOpenTab && /*#__PURE__*/react_default.a.createElement(\"div\", {\n          className: classnames_default()(common_classes.TAG, common_classes.ROUND)\n        }, \"open tab\"), index === templateSeqIndex",
  },
  {
    // The find bar only highlighted the match you were on. Handing it to
    // src/features/findShortcuts.js makes it the editor's selection too, so
    // everything that already works on a selection works on a search hit.
    name: "the match the find bar is on becomes the selection",
    from: "  return {\n    matchesTotal: matchesTotal,\n    searchLayers: searchLayers,\n    matchedSearchLayer: matchedSearchLayer\n  };\n});",
    to: "  window.oveFindSelection && window.oveFindSelection.onMatch(matchedSearchLayer, findTool);\n  return {\n    matchesTotal: matchesTotal,\n    searchLayers: searchLayers,\n    matchedSearchLayer: matchedSearchLayer\n  };\n});",
  },
  {
    // The alignment view's cmd+C listener is added in the constructor and the
    // flag its removal tests is the return of addEventListener, i.e. undefined,
    // so it was never taken off the document again.
    name: "the alignment's cmd+C listener goes away with the alignment",
    from: "_this.onShortcutCopy = document.addEventListener(\"keydown\", _this.handleAlignmentCopy);",
    to: "document.addEventListener(\"keydown\", _this.handleAlignmentCopy);\n    // addEventListener returns undefined, so the flag componentWillUnmount\n    // tests before removing the listener was never set and the listener\n    // outlived every alignment view that had ever been opened\n    _this.onShortcutCopy = true;",
  },
  {
    // ...and while it is there it only answers for the alignment when there is
    // actually a selection in the alignment. Otherwise cmd+C anywhere in the
    // editor returned every alignment track as FASTA instead of the selection.
    name: "the alignment only takes cmd+C when something in it is selected",
    from: "      if (event.key === \"c\" && !event.shiftKey && (event.metaKey === true || event.ctrlKey === true)) {",
    to: "      var oveAlignSel = ((((_this.props.store.getState().VectorEditor || {}).__allEditorsOptions || {}).alignments || {})[_this.props.id] || {}).selectionLayer || {};\n      if (event.key === \"c\" && !event.shiftKey && (event.metaKey === true || event.ctrlKey === true) && oveAlignSel.start >= 0 && oveAlignSel.end >= 0) {",
  },
  {
    // An ORF translation that spans exactly the bases of a CDS translation we
    // already draw is the same protein twice, one row above the other.
    name: "an ORF translation that repeats a CDS translation is not drawn twice",
    from: "showOrfTranslations && showOrfs ? Object(lodash[\"reduce\"])(orfs, function (acc, orf) {\n    acc[orf.id] = translationsSelector_extends({}, orf, {\n      translationType: \"ORF\"\n    });\n    return acc;\n  }, {}) : {}",
    to: "showOrfTranslations && showOrfs ? Object(lodash[\"reduce\"])(orfs, function (acc, orf) {\n    if (showCdsFeatureTranslations && showFeatures && window.oveOrfDuplicatesCds && window.oveOrfDuplicatesCds(orf, cdsFeatures, sequence, isCircular)) return acc;\n    acc[orf.id] = translationsSelector_extends({}, orf, {\n      translationType: \"ORF\"\n    });\n    return acc;\n  }, {}) : {}",
  },
  {
    // ...and the residues that came from the read-through are drawn in a muted
    // colour, since they are inferred rather than annotated.
    name: "read-through residues are visually muted",
    from: "      } else {\n        color = aminoAcid.color;\n      }\n      return /*#__PURE__*/react_default.a.createElement(Translations_AASliver, {",
    to: "      } else {\n        color = aminoAcid.color;\n      }\n      var oveRt = window.oveReadThroughColor && window.oveReadThroughColor(annotation, aminoAcidSliver.sequenceIndex);\n      if (oveRt) color = oveRt;\n      return /*#__PURE__*/react_default.a.createElement(Translations_AASliver, {",
  },
  {
    // Mismatch-tolerant search (src/features/mismatchSearch.js). When
    // "mismatches allowed" is 0 the editor's own exact search runs unchanged.
    name: "find tool can tolerate mismatches",
    from: "function searchLayersSelector(sequence, isCircular, isOpen, searchString, ambiguousOrLiteral, dnaOrAA, isProtein, proteinSequence) {\n  if (!searchString || !isOpen) {\n    return [];\n  }",
    to: "function searchLayersSelector(sequence, isCircular, isOpen, searchString, ambiguousOrLiteral, dnaOrAA, isProtein, proteinSequence, oveMismatches) {\n  if (!searchString || !isOpen) {\n    return [];\n  }\n  if (oveMismatches > 0 && !isProtein && dnaOrAA === \"DNA\" && window.oveMismatchFind) {\n    return window.oveMismatchFind.searchLayers(sequence, searchString, {\n      isCircular: isCircular,\n      mismatches: oveMismatches,\n      ambiguous: ambiguousOrLiteral === \"AMBIGUOUS\",\n      searchReverseStrand: true\n    });\n  }",
  },
  {
    // ...and the allowance has to be an input to the memoised selector, or
    // changing it would not recompute the hits.
    name: "mismatch allowance feeds the search selector",
    from: "}, function (state) {\n  return state.sequenceData.proteinSequence;\n}, searchLayersSelector));",
    to: "}, function (state) {\n  return state.sequenceData.proteinSequence;\n}, function (state) {\n  return state.findTool && state.findTool.oveMismatches;\n}, searchLayersSelector));",
  },
  {
    // The marks drawn over mismatched bases are search layers too, so that
    // they paint in the sequence map, but they are not matches: without this
    // the find bar would count them and "next match" would stop on them.
    name: "mismatch marks are not counted as matches",
    from: "  var matchesTotal = searchLayers.length;",
    to: "  var matchesTotal = searchLayers.filter(function (l) {\n    return !l.oveMismatchMark;\n  }).length;",
  },
  {
    // With "Highlight All" off the editor keeps only the active match, which
    // would drop that match's own mismatch marks. Keep the marks that fall
    // inside it — they are the point of the search.
    name: "the active match keeps its mismatch marks",
    from: "  if (!findTool.highlightAll && searchLayers[findTool.matchNumber] || searchLayers.length > MAX_MATCHES_DISPLAYED) {\n    searchLayers = [searchLayers[findTool.matchNumber]];\n  }",
    to: "  if (!findTool.highlightAll && searchLayers[findTool.matchNumber] || searchLayers.length > MAX_MATCHES_DISPLAYED) {\n    var oveActive = searchLayers[findTool.matchNumber];\n    var oveInside = function (l) {\n      if (!oveActive || !l || !l.oveMismatchMark) return false;\n      return oveActive.start <= oveActive.end ? l.start >= oveActive.start && l.start <= oveActive.end : l.start >= oveActive.start || l.start <= oveActive.end;\n    };\n    searchLayers = [oveActive].concat(searchLayers.filter(oveInside));\n  }",
  },
  {
    name: "find bar offers a mismatch allowance",
    from: "var findOptionsEls = [/*#__PURE__*/react_default.a.createElement(htmlSelect_HTMLSelect, {\n      key: \"dnaoraa\",",
    to: "var findOptionsEls = [window.oveMismatchFind && window.oveMismatchFind.control(react_default.a), /*#__PURE__*/react_default.a.createElement(htmlSelect_HTMLSelect, {\n      key: \"dnaoraa\",",
  },
  {
    // ...and the active hit's mismatches are spelled out next to the match
    // counter ("3/96  2 mismatches: 412 A>G, 418 T>C"), in both the inline and
    // the expanded find bar.
    name: "find bar names the active match's mismatches",
    from: "}, matchesTotal > 0 ? matchNumber + 1 : 0, \"/\", matchesTotal), /*#__PURE__*/react_default.a.createElement(buttons_Button, {\n      \"data-test\": \"veFindPreviousMatchButton\",",
    to: "}, matchesTotal > 0 ? matchNumber + 1 : 0, \"/\", matchesTotal), window.oveMismatchFind && window.oveMismatchFind.activeDetail(react_default.a), /*#__PURE__*/react_default.a.createElement(buttons_Button, {\n      \"data-test\": \"veFindPreviousMatchButton\",",
  },
  {
    // Amino-acid search (src/features/proteinSearch.js). OVE's own AA search
    // reports a hit in every reading frame, most of which encode nothing in
    // the construct. Keep the hits whose frame is actually on screen.
    name: "amino-acid search is kept to the frames on screen",
    from: "function searchLayersSelector(sequence, isCircular, isOpen, searchString, ambiguousOrLiteral, dnaOrAA, isProtein, proteinSequence, oveMismatches) {",
    to: "function searchLayersSelector(sequence, isCircular, isOpen, searchString, ambiguousOrLiteral, dnaOrAA, isProtein, proteinSequence, oveMismatches, oveFrameTranslations, oveAnnotationVisibility, oveFeatures, oveMinimumOrfSize) {",
  },
  {
    // ...and the scope has to reach the selector, or it would be memoised on
    // the old frames and never recompute when one is switched on.
    name: "the displayed frames feed the search selector",
    from: "}, function (state) {\n  return state.findTool && state.findTool.oveMismatches;\n}, searchLayersSelector));",
    to: "}, function (state) {\n  return state.findTool && state.findTool.oveMismatches;\n}, function (state) {\n  return state.frameTranslations;\n}, function (state) {\n  return state.annotationVisibility;\n}, function (state) {\n  return state.sequenceData.features;\n}, function (state) {\n  return state.minimumOrfSize;\n}, searchLayersSelector));",
  },
  {
    name: "out-of-frame amino-acid hits are dropped",
    from: "  return matches.map(function (match) {\n    return searchLayersSelector_extends({}, match, {\n      forward: !match.bottomStrand,",
    to: "  if (dnaOrAA !== \"DNA\" && window.oveProteinSearch) {\n    matches = window.oveProteinSearch.inScope(matches, {\n      sequence: sequence,\n      frames: window.oveProteinSearch.framesShown(oveFrameTranslations),\n      features: oveFeatures,\n      orfsShown: !!((oveAnnotationVisibility || {}).orfs || (oveAnnotationVisibility || {}).orfTranslations),\n      minimumOrfSize: oveMinimumOrfSize\n    });\n  }\n  return matches.map(function (match) {\n    return searchLayersSelector_extends({}, match, {\n      forward: !match.bottomStrand,",
  },
  {
    // Simulate PCR could only use primers that were already annotations.
    // src/features/pastedPrimers.js adds a paste box and hands the tool a
    // primer placed on the template; `bases` carries any 5' tail, which the
    // tool's own product assembly already knows how to splice in.
    name: "simulate PCR accepts pasted primers",
    from: "  var fPrimer = sequenceData.primers[forwardPrimer];",
    to: "  var ovePasted = window.ovePastedPrimers && window.ovePastedPrimers.virtual();\n  if (ovePasted && Object.keys(ovePasted).length) {\n    sequenceData = PCRTool_extends({}, sequenceData, {\n      primers: PCRTool_extends({}, sequenceData.primers, ovePasted)\n    });\n  }\n  var fPrimer = sequenceData.primers[forwardPrimer];",
  },
  {
    name: "simulate PCR shows the paste box",
    from: "  }, /*#__PURE__*/react_default.a.createElement(ReactSelectField, {\n    noResultsText: \"Create a new primer in the forward direction to use it in this tool\",",
    to: "  }, window.ovePastedPrimers ? window.ovePastedPrimers.render(react_default.a, props) : null, /*#__PURE__*/react_default.a.createElement(ReactSelectField, {\n    noResultsText: \"No forward primer annotations on this sequence \\u2014 paste bases above instead\",",
  },
  {
    name: "simulate PCR reverse primer empty state mentions pasting",
    from: "    noResultsText: \"Create a new primer in the reverse direction to use it in this tool\",",
    to: "    noResultsText: \"No reverse primer annotations on this sequence \\u2014 paste bases above instead\",",
  },
  {
    // GC was already computed here behind the showGCContent flag; Tm was a
    // separate status bar item quoting a different model. One suffix now
    // carries both, so the status bar line and the selection's hover title
    // agree with each other and with the Cloning menu.
    name: "Tm and GC in the selection message",
    from: '(showGCContent && !isProtein ? " (" + GCContent(GCDecimalDigits) + "% GC)" : "")',
    to: '(window.oveSelectionStats ? window.oveSelectionStats.suffix({ selectionLayer: _selectionLayer, sequenceData: sequenceData, showGCContent: showGCContent, GCDecimalDigits: GCDecimalDigits, isProtein: isProtein }) : (showGCContent && !isProtein ? " (" + GCContent(GCDecimalDigits) + "% GC)" : ""))',
  },
  {
    // upstream's Tm item would print a second, different number next to the
    // one in the selection line; ours states the conditions instead
    name: "status bar Tm item states the conditions",
    from: "showMeltingTemp && /*#__PURE__*/react_default.a.createElement(MeltingTemp, {\n    WrapperToUse: StatusBarItem,\n    sequence: sequence\n  })",
    to: "showMeltingTemp && (window.oveSelectionStats ? window.oveSelectionStats.statusItem(react_default.a, StatusBarItem, sequence) : /*#__PURE__*/react_default.a.createElement(MeltingTemp, {\n    WrapperToUse: StatusBarItem,\n    sequence: sequence\n  }))",
  },
  {
    // 400px cannot hold an alignment of a primer against its template, and
    // the add/edit dialogs then run the full height of the window
    name: "wider add/edit annotation dialogs",
    from: "    isDraggable: true,\n    width: 400\n  }",
    to: "    isDraggable: true,\n    width: 580\n  }",
  },
  {
    // the primer dialog printed upstream's Tm right above the hybridisation
    // view's own, ~6 C apart on the same bases
    name: "one melting temperature in the add/edit primer dialog",
    from: "  })), /*#__PURE__*/react_default.a.createElement(MeltingTemp, {\n    InnerWrapper: AddOrEditPrimerDialog_InnerWrapperMeltingTemp,\n    sequence: bases\n  })));",
    to: "  })), null /* ove: upstream Tm removed; the hybridisation view reports it */));",
  },
  {
    // The bases field re-colours itself against the binding coordinates, so
    // when those move its DOM is replaced under the caret and typing jumps
    // back to the start. Upstream restores the caret only when the bases
    // themselves change; now that the coordinates follow the bases, they
    // move on the same keystroke.
    name: "caret survives the binding site moving while you type",
    from: "  Object(react[\"useEffect\"])(function () {\n    EditCaretPosition.restoreSelection(inputRef.current, caretPosition);\n    // eslint-disable-next-line react-hooks/exhaustive-deps\n  }, [bases]);",
    to: "  Object(react[\"useEffect\"])(function () {\n    EditCaretPosition.restoreSelection(inputRef.current, caretPosition);\n    // eslint-disable-next-line react-hooks/exhaustive-deps\n  }, [bases]);\n  Object(react[\"useEffect\"])(function () {\n    var el = inputRef.current;\n    // only while this field is the one being typed in: otherwise clicking a\n    // binding site in the list below would pull the caret up here\n    if (el && (el === document.activeElement || el.contains(document.activeElement))) {\n      EditCaretPosition.restoreSelection(el, caretPosition);\n    }\n    // eslint-disable-next-line react-hooks/exhaustive-deps\n  }, [start, end, forward]);",
  },
  {
    // Backspace/Delete on a clicked annotation deleted the SEQUENCE under it
    // (#9): the binding only ever saw caretPosition and selectionLayer, and
    // clicking an annotation sets the selection to its range. `this.props`
    // here carries selectedAnnotations and the deleteFeature/Part/Primer
    // actions, so the fork's handler has everything it needs; it returns
    // false whenever the keystroke is not an annotation delete, and the
    // original sequence delete runs as before.
    name: "backspace on a selected annotation deletes the annotation",
    from: "      this.combokeys.bind([\"backspace\", \"del\"], function (event) {\n        // Handle shortcut\n        _this2.handleDnaDelete(event);\n      });",
    to: "      this.combokeys.bind([\"backspace\", \"del\"], function (event) {\n        // ove: an annotation selected by clicking is deleted as an annotation\n        if (window.oveDeleteAnnotation && window.oveDeleteAnnotation.handle(_this2.props, event)) return;\n        // Handle shortcut\n        _this2.handleDnaDelete(event);\n      });",
  },
  {
    // The editor's File menu gained items whose contents change while the app
    // runs -- the recent-file list, and whether there is a closed window to
    // reopen (#21). getFilteredMenu memoizes on the filter function itself, so
    // a filter that keeps its identity is called exactly once and its answer
    // is kept for the life of the editor; handing over a new function instead
    // does not help, because menuFilter is a creation-time prop that
    // updateEditor does not propagate. Key the cache on a version the app
    // bumps instead: the menu is rebuilt when it has actually changed, and not
    // on every render.
    name: "the editor menu can be rebuilt when its contents change",
    from: "      return menuFilter(menuDef);\n    }));",
    to: "      return menuFilter(menuDef);\n    }, function () {\n      // ove: see scripts/patch-ove.js -- the File menu's contents change\n      return window.oveMenuVersion || 0;\n    }));",
  },
  {
    // When a primer has no bases of its own the dialog seeds the Bases field
    // with the stretch of template the annotation covers, as the field's
    // defaultValue -- so redux-form adopts it as the real value, not just as
    // something on screen. For a primer made from a selection that is the
    // point. For one made with no selection the range is a single base --
    // OVE falls back to `{ start: caret, end: caret }` -- so the field opens
    // holding whichever base the caret happened to be on, and that letter
    // has to be deleted before the actual oligo can be typed or pasted. A
    // one-base range is not a primer, so seed nothing and leave it empty.
    name: "a primer created with no selection starts with an empty bases field",
    from: "  if (!bases) {\n    var bps = getSequenceWithinRange(normalizedSelection, sequenceData.sequence);",
    to: "  if (!bases && start !== end) {\n    var bps = getSequenceWithinRange(normalizedSelection, sequenceData.sequence);",
  },
  {
    // Primers drawn with their bases got an arrowhead a fifth of a character
    // wide, which at any normal zoom is a bevel rather than a point: the one
    // thing a primer has to tell you at a glance is which way it reads, and
    // it did not. 1.6 character widths is a head you can see without looking
    // for it, and it is the same shape a feature already uses, only longer.
    name: "primers point visibly in the row view",
    from: "    }, annotation.bases && {\n      pointiness: 3,\n      arrowPointiness: 0.2\n    }, {",
    to: "    }, annotation.bases && {\n      pointiness: 3,\n      arrowPointiness: 1.6\n    }, {",
  },
  {
    // With arrowPointiness above 1 the head can be asked to be longer than
    // the annotation itself, which puts the back of the arrow in front of its
    // tip and draws a bowtie. Upstream never hit this because nothing passed
    // a value above 1. Capping at the full width turns the worst case into a
    // plain triangle, and is a no-op for every value <= 1, charWN already
    // being at most the width.
    name: "an arrowhead is never longer than the annotation it points from",
    from: "  charWN = arrowPointiness * charWN;",
    to: "  charWN = Math.min(arrowPointiness * charWN, width);",
  },
  {
    // New Primer had no key at all upstream -- in a fork built around primer
    // work, the wrong one of the three to be missing. mod+r is the repo
    // owner's pick; it was the View menu's Reload, which is removed in
    // src/main_utils/menu.js so the key reaches the editor at all (#24).
    name: "cmd+r creates a primer",
    from: "  newPrimer: {\n    handler: function handler(props) {\n      return props.handleNewPrimer();\n    },",
    to: "  newPrimer: {\n    hotkey: \"mod+r\",\n    hotkeyProps: {\n      preventDefault: true\n    },\n    handler: function handler(props) {\n      return props.handleNewPrimer();\n    },",
  },
  {
    // mod+t for New Feature, asked for by the repo owner. Nothing held it:
    // not the editor, not this app's menus, not the browser. The upstream
    // mod+k goes with it -- one item, one key, so the menu says what the
    // keyboard does (#24).
    name: "cmd+t creates a feature",
    from: "    hotkey: \"mod+k\",",
    to: "    hotkey: \"mod+t\",",
  },
  {
    // Clicking an amino acid handed on the bare codon range, with no strand.
    // On a reverse-strand gene the selection therefore looked like a forward
    // one: the New Feature dialog opened on Positive, and the CDS default
    // below refused it because the strand did not match the gene's.
    name: "clicking an amino acid keeps the translation's strand",
    from: "        onClick: function onClick(event) {\n          _onClick({\n            annotation: aminoAcidSliver.codonRange,",
    to: "        onClick: function onClick(event) {\n          _onClick({\n            annotation: {\n              start: aminoAcidSliver.codonRange.start,\n              end: aminoAcidSliver.codonRange.end,\n              forward: !(annotation && annotation.forward === false)\n            },",
  },
  {
    // Shift-clicking a second annotation took the start of the existing
    // selection and the end of the new one, whichever way round they were.
    // Click an amino acid on a reverse gene and shift-click one further
    // along the protein -- which is a LOWER base number -- and you got
    // start > end, which on a circular plasmid means the long way round the
    // origin. Every other branch of this function picks the shorter range;
    // this one now does too.
    name: "shift-clicking backwards selects the short way round",
    from: "        } else {\n          selectionLayerUpdate({\n            forward: newRange.forward,\n            start: selectionLayer.start,\n            end: newRange.end\n          });\n        }",
    to: "        } else {\n          var forwardRange = {\n            forward: newRange.forward,\n            start: selectionLayer.start,\n            end: newRange.end\n          };\n          var backwardRange = {\n            forward: newRange.forward,\n            start: newRange.start,\n            end: selectionLayer.end\n          };\n          selectionLayerUpdate(getRangeLength(backwardRange, sequenceLength) < getRangeLength(forwardRange, sequenceLength) ? backwardRange : forwardRange);\n        }",
  },
  {
    // Annotating an ORF is the commonest reason to draw a feature, and the
    // dialog opened on "misc_feature" every time -- so a coding sequence got
    // written to the file as misc_feature whenever someone forgot to change
    // it. src/features/orfFeatureType.js decides; it returns null for
    // anything that is not a clean ORF, which leaves OVE's default alone.
    name: "a feature over an ORF, or over amino acids, opens as a CDS",
    from: "        showAddOrEditAnnotationDialog({\n          type: key.toLowerCase(),\n          annotation: withEditorProps_extends({}, rangeToUse, {\n            forward: !(selectionLayer.forward === false)\n          })\n        });",
    to: "        var orfType = key === \"Feature\" && window.oveOrfFeatureType\n          ? window.oveOrfFeatureType.typeFor({\n              sequence: sequenceData.sequence,\n              start: rangeToUse.start,\n              end: rangeToUse.end,\n              forward: !(selectionLayer.forward === false),\n              circular: sequenceData.circular,\n              features: sequenceData.features,\n              orfsShown: !!((props.annotationVisibility || {}).orfs || (props.annotationVisibility || {}).orfTranslations),\n              minimumOrfSize: props.minimumOrfSize,\n              frames: Object.keys(props.frameTranslations || {}).filter(function (f) { return props.frameTranslations[f]; }).map(Number)\n            })\n          : null;\n        showAddOrEditAnnotationDialog({\n          type: key.toLowerCase(),\n          annotation: withEditorProps_extends({}, rangeToUse, {\n            forward: !(selectionLayer.forward === false)\n          }, orfType ? { type: orfType } : {})\n        });",
  },
  {
    name: "alignment tool note reflects the built-in local aligner",
    from: "Note: This tool requires an alignment server to be hooked up for it to work properly. It will NOT work in the OVE demo page.",
    to: "Alignments run locally on this computer (no server needed). Tip: add .ab1 files, tick \\\"Align Sequencing Reads to Reference Sequence\\\" and optionally \\\"Auto-Trim\\\".",
  },
  {
    name: "cut-site labels say how often the enzyme cuts and what end it leaves",
    from: `      if (numberOfCuts === 1) {
        cutsite.labelColor = mergedCutsiteColors.single;
        cutsite.labelClassname = "singleCutter";
      } else if (numberOfCuts === 2) {
        cutsite.labelColor = mergedCutsiteColors["double"];
        cutsite.labelClassname = "doubleCutter";
      } else {
        cutsite.labelColor = mergedCutsiteColors.multi;
        cutsite.labelClassname = "multiCutter";
      }`,
    to: `      if (numberOfCuts === 1) {
        cutsite.labelColor = mergedCutsiteColors.single;
        cutsite.labelClassname = "singleCutter";
      } else if (numberOfCuts === 2) {
        cutsite.labelColor = mergedCutsiteColors["double"];
        cutsite.labelClassname = "doubleCutter";
      } else {
        cutsite.labelColor = mergedCutsiteColors.multi;
        cutsite.labelClassname = "multiCutter";
      }
      // the line above never reaches the DOM: the label renderer reads
      // labelClassName, not labelClassname. Set it, and say what kind of cut
      // it is, so the map answers "what can I cut with?" on its own.
      cutsite.labelClassName = [
        numberOfCuts === 1 ? "veCutUnique" : numberOfCuts === 2 ? "veCutTwice" : "veCutMulti",
        cutsite.topSnipPosition === cutsite.bottomSnipPosition ? "veCutBlunt" : "veCutSticky",
        cutsite.restrictionEnzyme && cutsite.restrictionEnzyme.isType2S ? "veCutType2s" : "",
      ].join(" ");`,
  },
  {
    name: "the cut-site panel has a Type column",
    from: `      fields: [{
        path: "name",
        type: "string"
      }, {
        path: "numberOfCuts",
        type: "number"
      }, {
        path: "groups",
        type: "string"
      }]`,
    to: `      fields: [{
        path: "name",
        type: "string"
      }, {
        path: "numberOfCuts",
        type: "number"
      }, {
        path: "cutKind",
        type: "string",
        displayName: "Type"
      }, {
        path: "groups",
        type: "string"
      }]`,
  },
  {
    name: "the cut-site panel says unique / overhang / Type IIS",
    from: `      return {
        cutsiteGroup: cutsiteGroup,
        id: name,
        name: name,
        numberOfCuts: cutsiteGroup.length,
        enzyme: cutsiteGroup[0].restrictionEnzyme,
        groups: groups`,
    to: `      var cutsiteEnzyme = cutsiteGroup[0].restrictionEnzyme || {};
      // what the map's bold / faded / dotted / arrow marks mean, in words
      var overhang = Math.abs(cutsiteEnzyme.topSnipOffset - cutsiteEnzyme.bottomSnipOffset);
      var cutKind = [
        cutsiteGroup.length === 1 ? "unique" : cutsiteGroup.length + "\\u00d7",
        overhang ? overhang + " nt " + (cutsiteEnzyme.topSnipOffset < cutsiteEnzyme.bottomSnipOffset ? "5\\u2032" : "3\\u2032") + " overhang" : "blunt",
        cutsiteEnzyme.isType2S ? "Type IIS" : null
      ].filter(Boolean).join(" \\u00b7 ");
      return {
        cutsiteGroup: cutsiteGroup,
        id: name,
        name: name,
        numberOfCuts: cutsiteGroup.length,
        cutKind: cutKind,
        enzyme: cutsiteGroup[0].restrictionEnzyme,
        groups: groups`,
  },
  {
    name: "the editor's own ab1 reader accepts PLOC tag 1",
    from: `  peakLocations: { tagName: "PLOC", tagNum: 2, typeToReturn: "getShort" },`,
    to: `  peakLocations: { tagName: "PLOC", tagNum: 2, alsoTagNum: 1, typeToReturn: "getShort" },`,
  },
  {
    name: "the editor's own ab1 reader falls back to the other tag number",
    from: `      if (currTagName == inTag.tagName && tagNum === inTag.tagNum) {`,
    to: `      const tagNumMatches =
        tagNum === inTag.tagNum ||
        (inTag.alsoTagNum !== undefined && tagNum === inTag.alsoTagNum && output === undefined);
      if (currTagName == inTag.tagName && tagNumMatches) {`,
  },
];

if (!fs.existsSync(bundlePath)) {
  console.warn(`[patch-ove] ${bundlePath} not found, skipping`);
  process.exit(0);
}

// bio-parsers is patched too: its .ab1 reader looks for the peak locations
// under PLOC tag 2 only, and plenty of sequencing vendors write PLOC tag 1.
// Those files then crash the parser outright ("Cannot read properties of
// undefined"), which is why real traces would not open.
const ab1Path = path.join(__dirname, "..", "node_modules", "bio-parsers", "lib", "parsers", "ab1ToJson.js");
const ab1Patches = [
  {
    name: "ab1 files that carry PLOC tag 1 instead of tag 2",
    from: `      if (currTagName == inTag.tagName && tagNum === inTag.tagNum) {`,
    to: `      var tagNumMatches = tagNum === inTag.tagNum || (inTag.alsoTagNum !== undefined && tagNum === inTag.alsoTagNum && output === undefined);

      if (currTagName == inTag.tagName && tagNumMatches) {`,
  },
  {
    name: "ab1 peak locations accept either tag number",
    from: `  peakLocations: {
    tagName: "PLOC",
    tagNum: 2,`,
    to: `  peakLocations: {
    tagName: "PLOC",
    tagNum: 2,
    alsoTagNum: 1,`,
  },
];

function applyPatches(file, list, label) {
  if (!fs.existsSync(file)) {
    console.warn(`[patch-ove] ${file} not found, skipping ${label}`);
    return;
  }
  let text = fs.readFileSync(file, "utf8");
  for (const { name, from, to } of list) {
    if (text.includes(to)) console.log(`[patch-ove] already applied: ${name}`);
    else if (text.includes(from)) {
      text = text.split(from).join(to);
      console.log(`[patch-ove] applied: ${name}`);
    } else console.warn(`[patch-ove] target not found, skipped: ${name}`);
  }
  fs.writeFileSync(file, text);
}
applyPatches(ab1Path, ab1Patches, "bio-parsers");

let source = fs.readFileSync(bundlePath, "utf8");
for (const { name, from, to } of patches) {
  if (source.includes(to)) {
    console.log(`[patch-ove] already applied: ${name}`);
  } else if (source.includes(from)) {
    source = source.split(from).join(to);
    console.log(`[patch-ove] applied: ${name}`);
  } else {
    console.warn(`[patch-ove] target not found, skipped: ${name}`);
  }
}
fs.writeFileSync(bundlePath, source);
