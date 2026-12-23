import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PAGE_GAP_PX,
  computeMarginAwarePagination,
  estimatePaginationForSetup,
  getPageNumberForCursor,
  normalizeExternalPageBreaksHtml,
  type EstimatedDocBlock,
  type FlowMeasuredBlock,
} from './paginationLogic';
import { DEFAULT_PAGE_SETUP } from './pageSetupLogic';

describe('computeMarginAwarePagination', () => {
  it('keeps short single-page documents on page 1 with exact US Letter sheet height', () => {
    const blocks: FlowMeasuredBlock[] = [
      { pos: 0, nodeSize: 20, height: 42, marginTop: 0, marginBottom: 16, isManualBreak: false },
      { pos: 20, nodeSize: 80, height: 120, marginTop: 0, marginBottom: 16, isManualBreak: false },
      { pos: 100, nodeSize: 80, height: 140, marginTop: 0, marginBottom: 16, isManualBreak: false },
    ];
    const plan = computeMarginAwarePagination(blocks, DEFAULT_PAGE_SETUP);
    assert.equal(plan.pageHeightPx, 1056); // 11" * 96
    assert.equal(plan.marginTopPx, 96);
    assert.equal(plan.marginBottomPx, 96);
    assert.equal(plan.contentHeightPx, 864);
    assert.equal(plan.totalPages, 1);
    assert.equal(plan.totalSheetHeightPx, 1056);
    assert.equal(plan.autoBreaks.length, 0);
    assert.equal(plan.manualBreakCount, 0);
  });

  it('computes exact bottom-margin and top-margin spacers on automatic overflow breaks', () => {
    // 8 blocks of 90px height + 16px marginBottom = 8*90 + 7*16 = 832px (fits inside 864px contentHeight)
    // 9th block pushes total to 832 + 16 + 90 = 938px > 864px -> auto break right before block 9!
    const blocks: FlowMeasuredBlock[] = Array.from({ length: 9 }, (_, i) => ({
      pos: i * 50,
      nodeSize: 50,
      height: 90,
      marginTop: i === 8 ? 24 : 0, // e.g. H2 starting page 2 has 24px margin-top
      marginBottom: 16,
      isManualBreak: false,
    }));

    const plan = computeMarginAwarePagination(blocks, DEFAULT_PAGE_SETUP);
    assert.equal(plan.totalPages, 2);
    assert.equal(plan.autoBreaks.length, 1);
    const brk = plan.autoBreaks[0];
    assert.equal(brk.pos, 400);
    assert.equal(brk.prevPage, 1);
    assert.equal(brk.nextPage, 2);

    // Exact Page 1 height check:
    // marginTop(96) + used(832) + prevMarginBottom(16) + beforeSpacerPx === pageHeightPx(1056)
    assert.equal(plan.marginTopPx + 832 + 16 + brk.beforeSpacerPx, plan.pageHeightPx);
    // Exact Page 2 top margin check:
    // afterSpacerPx + nextBlock.marginTop(24) === marginTopPx(96)
    assert.equal(brk.afterSpacerPx + 24, plan.marginTopPx);
    assert.equal(plan.totalSheetHeightPx, 2 * 1056 + PAGE_GAP_PX);
  });

  it('pads manual chapter breaks to the exact bottom of the ending page and top margin of the new page', () => {
    const blocks: FlowMeasuredBlock[] = [
      { pos: 0, nodeSize: 40, height: 240, marginTop: 0, marginBottom: 16, isManualBreak: false },
      { pos: 40, nodeSize: 1, height: 0, marginTop: 0, marginBottom: 0, isManualBreak: true },
      { pos: 41, nodeSize: 60, height: 600, marginTop: 0, marginBottom: 16, isManualBreak: false },
    ];

    const plan = computeMarginAwarePagination(blocks, DEFAULT_PAGE_SETUP);
    assert.equal(plan.totalPages, 2);
    assert.equal(plan.manualBreakCount, 1);
    assert.equal(plan.autoBreaks.length, 0);

    const mb = plan.manualBreaks[0];
    assert.equal(mb.pos, 40);
    assert.equal(mb.prevPage, 1);
    assert.equal(mb.nextPage, 2);
    // Page 1 total rendered height up to gap edge = marginTop(96) + 240 + 16 + beforeSpacerPx === 1056
    assert.equal(plan.marginTopPx + 240 + 16 + mb.beforeSpacerPx, plan.pageHeightPx);
    // Page 2 top margin below gap edge = 96
    assert.equal(mb.afterSpacerPx, 96);
  });

  it('updates page count and margin spacers immediately when margins change from 0.5" to 1.5"', () => {
    const blocks: FlowMeasuredBlock[] = Array.from({ length: 9 }, (_, i) => ({
      pos: i * 50,
      nodeSize: 50,
      height: 90,
      marginTop: 0,
      marginBottom: 16,
      isManualBreak: false,
    }));

    // With 0.5" top/bottom margins: contentHeight = (11 - 1) * 96 = 960px -> all 9 blocks (938px) fit on 1 page!
    const narrowPlan = computeMarginAwarePagination(blocks, {
      ...DEFAULT_PAGE_SETUP,
      marginTop: 0.5,
      marginBottom: 0.5,
    });
    assert.equal(narrowPlan.totalPages, 1);
    assert.equal(narrowPlan.autoBreaks.length, 0);

    // With 1.5" top/bottom margins: contentHeight = (11 - 3) * 96 = 768px -> breaks onto 2 pages with 144px top margin!
    const widePlan = computeMarginAwarePagination(blocks, {
      ...DEFAULT_PAGE_SETUP,
      marginTop: 1.5,
      marginBottom: 1.5,
    });
    assert.equal(widePlan.totalPages, 2);
    assert.equal(widePlan.autoBreaks[0].afterSpacerPx, 144);
  });

  it('tracks cursor page numbers accurately across automatic and manual page breaks', () => {
    const blocks: FlowMeasuredBlock[] = [
      { pos: 0, nodeSize: 50, height: 500, marginTop: 0, marginBottom: 16, isManualBreak: false },
      { pos: 50, nodeSize: 50, height: 500, marginTop: 0, marginBottom: 16, isManualBreak: false },
      { pos: 100, nodeSize: 1, height: 0, marginTop: 0, marginBottom: 0, isManualBreak: true },
      { pos: 101, nodeSize: 50, height: 200, marginTop: 0, marginBottom: 16, isManualBreak: false },
    ];
    const plan = computeMarginAwarePagination(blocks, DEFAULT_PAGE_SETUP);
    assert.equal(plan.totalPages, 3);
    assert.equal(getPageNumberForCursor(plan, 10), 1);
    assert.equal(getPageNumberForCursor(plan, 60), 2);
    assert.equal(getPageNumberForCursor(plan, 110), 3);
  });

  it('splits a multi-line paragraph cleanly across page boundaries with exact margin spacers', () => {
    // US Letter 1" margins -> contentHeightPx = 864px, marginTop = 96px, marginBottom = 96px.
    // Block 1 uses 750px + 16px margin = 766px, leaving 98px on Page 1.
    // Block 2 is a 6-line paragraph (30px/line = 180px) -> 3 lines (90px) fit on Page 1, 3 lines flow to Page 2.
    const makeLines = (startPos: number, count: number, lineHeight = 30) =>
      Array.from({ length: count }, (_, idx) => ({
        startPos: startPos + idx * 40,
        height: lineHeight,
      }));

    const blocks: FlowMeasuredBlock[] = [
      { pos: 0, nodeSize: 200, height: 750, marginTop: 0, marginBottom: 16, isManualBreak: false },
      {
        pos: 200,
        nodeSize: 260,
        height: 180,
        marginTop: 0,
        marginBottom: 16,
        isManualBreak: false,
        splittable: true,
        lines: makeLines(201, 6, 30),
      },
    ];

    const plan = computeMarginAwarePagination(blocks, DEFAULT_PAGE_SETUP);
    assert.equal(plan.totalPages, 2);
    assert.equal(plan.autoBreaks.length, 1);

    const brk = plan.autoBreaks[0];
    assert.equal(brk.isInlineSplit, true);
    // Split occurs right at the start of line index 3 (pos 201 + 3*40 = 321)
    assert.equal(brk.pos, 321);
    assert.equal(brk.prevPage, 1);
    assert.equal(brk.nextPage, 2);
    // Exact Page 1 height: marginTop(96) + block1(750) + gap(16) + 3 lines(90) + beforeSpacerPx === 1056
    assert.equal(plan.marginTopPx + 750 + 16 + 90 + brk.beforeSpacerPx, plan.pageHeightPx);
    // Exact Page 2 top margin (no paragraph margin-top mid-paragraph): afterSpacerPx === 96
    assert.equal(brk.afterSpacerPx, plan.marginTopPx);

    // Cursor in first half of paragraph -> Page 1; cursor in second half -> Page 2
    assert.equal(getPageNumberForCursor(plan, 250), 1);
    assert.equal(getPageNumberForCursor(plan, 321), 2);
    assert.equal(getPageNumberForCursor(plan, 400), 2);
  });

  it('respects widow & orphan protection (ON keeps >=2 lines together; OFF allows 1-line splits)', () => {
    // Block 1 uses 810px + 16px = 826px -> leaves 38px on Page 1 (room for exactly 1 line of 30px)
    const lines = [
      { startPos: 101, height: 30 },
      { startPos: 141, height: 30 },
      { startPos: 181, height: 30 },
      { startPos: 221, height: 30 },
    ];
    const blocks: FlowMeasuredBlock[] = [
      { pos: 0, nodeSize: 100, height: 810, marginTop: 0, marginBottom: 16, isManualBreak: false },
      {
        pos: 100,
        nodeSize: 160,
        height: 120,
        marginTop: 0,
        marginBottom: 16,
        isManualBreak: false,
        splittable: true,
        lines,
      },
    ];

    // With widowOrphanControl: true (default), 1 orphan line is prevented -> whole paragraph starts on Page 2
    const protectedPlan = computeMarginAwarePagination(blocks, {
      ...DEFAULT_PAGE_SETUP,
      widowOrphanControl: true,
    });
    assert.equal(protectedPlan.totalPages, 2);
    assert.equal(protectedPlan.autoBreaks[0].pos, 100);
    assert.notEqual(protectedPlan.autoBreaks[0].isInlineSplit, true);

    // With widowOrphanControl: false, single-line split is allowed -> line 0 stays on Page 1, lines 1..3 go to Page 2
    const freeFlowPlan = computeMarginAwarePagination(blocks, {
      ...DEFAULT_PAGE_SETUP,
      widowOrphanControl: false,
    });
    assert.equal(freeFlowPlan.totalPages, 2);
    assert.equal(freeFlowPlan.autoBreaks[0].isInlineSplit, true);
    assert.equal(freeFlowPlan.autoBreaks[0].pos, 141);

    // Widow pull-back check: 4-line paragraph where 3 lines (90px) fit on Page 1 (leaving 1 widow line)
    // With widowOrphanControl: true -> pulls 1 line to Page 2 for a clean 2 + 2 split!
    const widowBlocks: FlowMeasuredBlock[] = [
      { pos: 0, nodeSize: 100, height: 750, marginTop: 0, marginBottom: 16, isManualBreak: false },
      {
        pos: 100,
        nodeSize: 160,
        height: 120,
        marginTop: 0,
        marginBottom: 16,
        isManualBreak: false,
        splittable: true,
        lines,
      },
    ];
    const widowProtected = computeMarginAwarePagination(widowBlocks, {
      ...DEFAULT_PAGE_SETUP,
      widowOrphanControl: true,
    });
    assert.equal(widowProtected.autoBreaks[0].isInlineSplit, true);
    assert.equal(widowProtected.autoBreaks[0].pos, 181); // 2 lines on Page 1, 2 lines on Page 2
  });

  it('splits an ultra-long paragraph seamlessly across 3 pages', () => {
    // 65 lines * 30px = 1950px -> Page 1 fits 28 lines (840px), Page 2 fits 28 lines (840px), Page 3 gets 9 lines (270px)
    const giantLines = Array.from({ length: 65 }, (_, idx) => ({
      startPos: 1 + idx * 30,
      height: 30,
    }));
    const blocks: FlowMeasuredBlock[] = [
      {
        pos: 0,
        nodeSize: 2000,
        height: 1950,
        marginTop: 0,
        marginBottom: 16,
        isManualBreak: false,
        splittable: true,
        lines: giantLines,
      },
    ];
    const plan = computeMarginAwarePagination(blocks, DEFAULT_PAGE_SETUP);
    assert.equal(plan.totalPages, 3);
    assert.equal(plan.autoBreaks.length, 2);
    assert.equal(plan.autoBreaks[0].isInlineSplit, true);
    assert.equal(plan.autoBreaks[0].pos, 1 + 28 * 30);
    assert.equal(plan.autoBreaks[1].isInlineSplit, true);
    assert.equal(plan.autoBreaks[1].pos, 1 + 56 * 30);
  });

  it('keeps headings attached to the start of the following paragraph (no orphaned headings)', () => {
    // Block 1 uses 780px + 16px = 796px. Heading is 36px + 12px marginBottom -> fits alone (832px <= 864px),
    // but its following paragraph needs at least 2 lines (60px) -> 832 + 12 + 60 = 904 > 864 -> move heading to Page 2!
    const blocks: FlowMeasuredBlock[] = [
      { pos: 0, nodeSize: 100, height: 780, marginTop: 0, marginBottom: 16, isManualBreak: false },
      {
        pos: 100,
        nodeSize: 40,
        height: 36,
        marginTop: 16,
        marginBottom: 12,
        isManualBreak: false,
        isHeading: true,
      },
      {
        pos: 140,
        nodeSize: 200,
        height: 150,
        marginTop: 0,
        marginBottom: 16,
        isManualBreak: false,
        splittable: true,
        lines: Array.from({ length: 5 }, (_, idx) => ({ startPos: 141 + idx * 30, height: 30 })),
      },
    ];

    const plan = computeMarginAwarePagination(blocks, DEFAULT_PAGE_SETUP);
    assert.equal(plan.totalPages, 2);
    assert.equal(plan.autoBreaks.length, 1);
    assert.equal(plan.autoBreaks[0].pos, 100); // Break occurs BEFORE the heading!
    assert.notEqual(plan.autoBreaks[0].isInlineSplit, true);
  });
});

describe('estimatePaginationForSetup (Pageless mode page count)', () => {
  it('recalculates page count when margins or paper orientation change and honors manual breaks', () => {
    const docBlocks: EstimatedDocBlock[] = Array.from({ length: 12 }, (_, i) => ({
      type: 'paragraph',
      textLength: 320,
      pos: i * 100,
    }));

    const narrow = estimatePaginationForSetup(
      docBlocks,
      { ...DEFAULT_PAGE_SETUP, marginTop: 0.5, marginBottom: 0.5, marginLeft: 0.5, marginRight: 0.5 },
      'mono'
    );
    const wide = estimatePaginationForSetup(
      docBlocks,
      { ...DEFAULT_PAGE_SETUP, marginTop: 1.5, marginBottom: 1.5, marginLeft: 1.5, marginRight: 1.5 },
      'mono'
    );
    assert.ok(
      wide.totalPages > narrow.totalPages,
      `Expected wider margins (${wide.totalPages}p) to produce more pages than narrow margins (${narrow.totalPages}p)`
    );

    const withManualBreak = estimatePaginationForSetup(
      [
        { type: 'paragraph', textLength: 80, pos: 0 },
        { type: 'pageBreak', pos: 80 },
        { type: 'paragraph', textLength: 80, pos: 81 },
      ],
      DEFAULT_PAGE_SETUP,
      'mono',
      90
    );
    assert.equal(withManualBreak.totalPages, 2);
    assert.equal(withManualBreak.currentPage, 2);
    assert.equal(withManualBreak.manualBreakCount, 1);
  });
});

describe('normalizeExternalPageBreaksHtml', () => {
  it('converts Microsoft Word clipboard <br style="page-break-before:always"> to page-break div', () => {
    const wordHtml =
      '<p>End of Chapter 1.</p><br clear="all" style="mso-special-character:line-break;page-break-before:always"><h1>Chapter 2</h1>';
    const normalized = normalizeExternalPageBreaksHtml(wordHtml);
    assert.ok(normalized.includes('<div data-type="page-break"></div>'));
    assert.ok(normalized.includes('<h1>Chapter 2</h1>'));
  });

  it('extracts page-break-before from LibreOffice/Google Docs chapter headings without losing text', () => {
    const loHtml = '<p>Closing line.</p><h1 style="page-break-before: always; margin-top: 0;">Chapter Two</h1>';
    const normalized = normalizeExternalPageBreaksHtml(loHtml);
    assert.ok(normalized.includes('<div data-type="page-break"></div><h1'));
    assert.ok(normalized.includes('Chapter Two</h1>'));
    assert.ok(!/page-break-before\s*:\s*always/i.test(normalized));
  });

  it('handles page-break-after on paragraphs cleanly', () => {
    const html = '<p style="break-after: page;">Dedication page</p><p>Chapter 1</p>';
    const normalized = normalizeExternalPageBreaksHtml(html);
    assert.ok(normalized.includes('Dedication page</p><div data-type="page-break"></div><p>Chapter 1</p>'));
  });
});
