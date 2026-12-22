import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computePaginationLayout,
  normalizeExternalPageBreaksHtml,
} from './paginationLogic';
import { DEFAULT_PAGE_SETUP } from './pageSetupLogic';

describe('computePaginationLayout', () => {
  it('keeps short single-page documents on page 1 with zero auto breaks', () => {
    const result = computePaginationLayout(
      [
        { top: 0, height: 40, isManualBreak: false },
        { top: 56, height: 120, isManualBreak: false },
        { top: 192, height: 140, isManualBreak: false },
      ],
      DEFAULT_PAGE_SETUP
    );
    assert.equal(result.contentHeightPx, 864); // (11 - 2) * 96
    assert.equal(result.totalPages, 1);
    assert.equal(result.autoBreaks.length, 0);
    assert.equal(result.manualBreakCount, 0);
  });

  it('inserts an automatic overflow break when blocks exceed printable page height', () => {
    const result = computePaginationLayout(
      [
        { top: 0, height: 420, isManualBreak: false },
        { top: 436, height: 400, isManualBreak: false },
        { top: 852, height: 140, isManualBreak: false },
      ],
      DEFAULT_PAGE_SETUP
    );
    assert.equal(result.totalPages, 2);
    assert.equal(result.autoBreaks.length, 1);
    assert.equal(result.autoBreaks[0].pageNumber, 2);
    assert.equal(result.autoBreaks[0].yPx, 852);
  });

  it('resets page height accumulation on manual page breaks (chapter starts)', () => {
    const result = computePaginationLayout(
      [
        { top: 0, height: 300, isManualBreak: false },
        { top: 320, height: 36, isManualBreak: true },
        { top: 420, height: 700, isManualBreak: false },
      ],
      DEFAULT_PAGE_SETUP
    );
    // Without reset, 300 + 700 would have triggered an auto break.
    // With manual break reset, Chapter 2 fits cleanly on Page 2!
    assert.equal(result.totalPages, 2);
    assert.equal(result.manualBreakCount, 1);
    assert.deepEqual(result.manualBreakPages, [2]);
    assert.equal(result.autoBreaks.length, 0);
  });

  it('recalculates overflow breaks when switching to landscape or narrow margins', () => {
    const landscapeSetup = {
      ...DEFAULT_PAGE_SETUP,
      orientation: 'landscape' as const,
      marginTop: 1,
      marginBottom: 1,
    };
    // Landscape Letter height = 8.5", minus 2" margins = 6.5" * 96 = 624px
    const result = computePaginationLayout(
      [
        { top: 0, height: 350, isManualBreak: false },
        { top: 366, height: 320, isManualBreak: false },
      ],
      landscapeSetup
    );
    assert.equal(result.contentHeightPx, 624);
    assert.equal(result.totalPages, 2);
    assert.equal(result.autoBreaks.length, 1);
    assert.equal(result.autoBreaks[0].pageNumber, 2);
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
