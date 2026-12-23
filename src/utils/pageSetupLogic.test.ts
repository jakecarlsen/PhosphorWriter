import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PAGE_SETUP,
  buildDynamicPrintCss,
  formatMarginSummary,
  getPageLayoutPx,
  normalizePageSetup,
} from './pageSetupLogic';

test('normalizePageSetup defaults to US Letter portrait 1 inch margins', () => {
  const norm = normalizePageSetup();
  assert.deepEqual(norm, DEFAULT_PAGE_SETUP);
});

test('normalizePageSetup clamps extreme margins so writable width stays >= 2.5 inches', () => {
  const norm = normalizePageSetup({
    paperSize: 'letter',
    orientation: 'portrait',
    marginLeft: 3.5,
    marginRight: 3.5,
    marginTop: 0.05,
    marginBottom: 1,
  });
  assert.ok(norm.marginLeft + norm.marginRight <= 6.01, 'Left + Right margins must leave >= 2.5in content');
  assert.equal(norm.marginTop, 0.25, 'Minimum margin clamps to 0.25in');
});

test('getPageLayoutPx swaps dimensions accurately for landscape orientation', () => {
  const portrait = getPageLayoutPx({ ...DEFAULT_PAGE_SETUP, paperSize: 'letter', orientation: 'portrait' });
  const landscape = getPageLayoutPx({ ...DEFAULT_PAGE_SETUP, paperSize: 'letter', orientation: 'landscape' });

  assert.equal(portrait.widthPx, 816);
  assert.equal(portrait.minHeightPx, 1056);
  assert.equal(landscape.widthPx, 1056);
  assert.equal(landscape.minHeightPx, 816);
  assert.equal(landscape.contentWidthIn, 9);
});

test('buildDynamicPrintCss outputs exact @page size, margin, and widow/orphan rules', () => {
  const css = buildDynamicPrintCss({
    paperSize: 'a4',
    orientation: 'portrait',
    marginTop: 0.75,
    marginRight: 0.5,
    marginBottom: 0.75,
    marginLeft: 0.5,
  });
  assert.match(css, /size:\s*8\.27in 11\.69in;/);
  assert.match(css, /margin:\s*0\.75in 0\.5in 0\.75in 0\.5in;/);
  assert.match(css, /orphans:\s*2;\s*widows:\s*2;/);

  const allowSingleCss = buildDynamicPrintCss({
    ...DEFAULT_PAGE_SETUP,
    widowOrphanControl: false,
  });
  assert.match(allowSingleCss, /orphans:\s*1;\s*widows:\s*1;/);
});

test('formatMarginSummary produces clean human-readable labels', () => {
  assert.equal(formatMarginSummary(DEFAULT_PAGE_SETUP), '1" margins');
  assert.equal(
    formatMarginSummary({ ...DEFAULT_PAGE_SETUP, marginLeft: 0.75, marginRight: 0.75 }),
    '1" T/B · 0.75" L/R'
  );
});
