import type { ParagraphIndentConfig, SpecialIndentType } from '../types/editor';

export const DEFAULT_PARAGRAPH_INDENT: ParagraphIndentConfig = {
  leftIndent: 0,
  rightIndent: 0,
  specialType: 'none',
  specialIndent: 0,
};

export function clampIndentInches(value: unknown, max = 4): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(Math.min(max, num) * 100) / 100;
}

export function normalizeParagraphIndent(
  raw?: Partial<ParagraphIndentConfig> | null
): ParagraphIndentConfig {
  const leftIndent = clampIndentInches(raw?.leftIndent, 4);
  const rightIndent = clampIndentInches(raw?.rightIndent, 4);
  const specialType: SpecialIndentType =
    raw?.specialType === 'first-line' || raw?.specialType === 'hanging'
      ? raw.specialType
      : 'none';
  const specialIndent =
    specialType === 'none' ? 0 : clampIndentInches(raw?.specialIndent, 3);

  return {
    leftIndent,
    rightIndent,
    specialType: specialIndent > 0 ? specialType : 'none',
    specialIndent: specialIndent > 0 ? specialIndent : 0,
  };
}

export function hasNonZeroIndent(config?: Partial<ParagraphIndentConfig> | null): boolean {
  const norm = normalizeParagraphIndent(config);
  return norm.leftIndent > 0 || norm.rightIndent > 0 || norm.specialIndent > 0;
}

/**
 * Converts a ParagraphIndentConfig into deterministic inline CSS declarations
 * using physical inch units (matching Print Layout, @media print, and EPUB).
 */
export function buildIndentInlineStyle(config?: Partial<ParagraphIndentConfig> | null): string {
  const norm = normalizeParagraphIndent(config);
  const parts: string[] = [];

  if (norm.specialType === 'hanging' && norm.specialIndent > 0) {
    const totalLeft = Math.round((norm.leftIndent + norm.specialIndent) * 100) / 100;
    if (totalLeft > 0) parts.push(`margin-left: ${totalLeft}in`);
    if (norm.rightIndent > 0) parts.push(`margin-right: ${norm.rightIndent}in`);
    parts.push(`text-indent: -${norm.specialIndent}in`);
  } else {
    if (norm.leftIndent > 0) parts.push(`margin-left: ${norm.leftIndent}in`);
    if (norm.rightIndent > 0) parts.push(`margin-right: ${norm.rightIndent}in`);
    if (norm.specialType === 'first-line' && norm.specialIndent > 0) {
      parts.push(`text-indent: ${norm.specialIndent}in`);
    }
  }

  return parts.join('; ');
}

function parseCssLengthToInches(rawVal: string): number {
  const m = rawVal.trim().match(/^(-?\d+(?:\.\d+)?)\s*(in|pt|px|cm|mm|em|rem)?$/i);
  if (!m) return 0;
  const num = parseFloat(m[1]);
  if (!Number.isFinite(num)) return 0;
  const unit = (m[2] || 'in').toLowerCase();
  switch (unit) {
    case 'in':
      return num;
    case 'pt':
      return num / 72;
    case 'px':
      return num / 96;
    case 'cm':
      return num / 2.54;
    case 'mm':
      return num / 25.4;
    case 'em':
    case 'rem':
      return num * (16 / 96);
    default:
      return num;
  }
}

/**
 * Parses indentation settings from a `<p ...>` HTML opening-tag attribute string
 * (reading PhosphorWrite data-* attributes first, with CSS inline-style fallback).
 */
export function parseIndentFromHtmlAttrs(attrString: string): ParagraphIndentConfig | undefined {
  if (!attrString) return undefined;

  const dataLeft = attrString.match(/data-left-indent="([^"]+)"/i)?.[1];
  const dataRight = attrString.match(/data-right-indent="([^"]+)"/i)?.[1];
  const dataSpecialType = attrString.match(/data-special-indent-type="([^"]+)"/i)?.[1];
  const dataSpecial = attrString.match(/data-special-indent="([^"]+)"/i)?.[1];

  if (dataLeft || dataRight || dataSpecialType || dataSpecial) {
    const parsed = normalizeParagraphIndent({
      leftIndent: dataLeft ? Number(dataLeft) : 0,
      rightIndent: dataRight ? Number(dataRight) : 0,
      specialType:
        dataSpecialType === 'first-line' || dataSpecialType === 'hanging'
          ? dataSpecialType
          : 'none',
      specialIndent: dataSpecial ? Number(dataSpecial) : 0,
    });
    return hasNonZeroIndent(parsed) ? parsed : undefined;
  }

  const styleMatch = attrString.match(/style="([^"]+)"/i)?.[1];
  if (!styleMatch) return undefined;

  const marginLeftRaw = styleMatch.match(/margin-left\s*:\s*([^;]+)/i)?.[1];
  const marginRightRaw = styleMatch.match(/margin-right\s*:\s*([^;]+)/i)?.[1];
  const textIndentRaw = styleMatch.match(/text-indent\s*:\s*([^;]+)/i)?.[1];

  const ml = marginLeftRaw ? parseCssLengthToInches(marginLeftRaw) : 0;
  const mr = marginRightRaw ? parseCssLengthToInches(marginRightRaw) : 0;
  const ti = textIndentRaw ? parseCssLengthToInches(textIndentRaw) : 0;

  if (ti < 0) {
    const hanging = Math.abs(ti);
    const baseLeft = Math.max(0, ml - hanging);
    const parsed = normalizeParagraphIndent({
      leftIndent: baseLeft,
      rightIndent: mr,
      specialType: 'hanging',
      specialIndent: hanging,
    });
    return hasNonZeroIndent(parsed) ? parsed : undefined;
  }

  const parsed = normalizeParagraphIndent({
    leftIndent: ml,
    rightIndent: mr,
    specialType: ti > 0 ? 'first-line' : 'none',
    specialIndent: ti > 0 ? ti : 0,
  });
  return hasNonZeroIndent(parsed) ? parsed : undefined;
}
