import Image from '@tiptap/extension-image';

export type ImageAlign = 'left' | 'center' | 'right';

/**
 * Extends TipTap Image with clean percentage width & alignment attributes
 * suitable for work reports, proposals, and print/DOCX/PDF/ODT export.
 */
export const ResizableImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: 75,
        parseHTML: (element) => {
          const dataWidth = element.getAttribute('data-width');
          if (dataWidth) {
            const parsed = Number(dataWidth);
            if (Number.isFinite(parsed) && parsed >= 15 && parsed <= 100) return Math.round(parsed);
          }
          const styleWidth = element.style?.width || '';
          const pctMatch = styleWidth.match(/^(\d+(?:\.\d+)?)%$/);
          if (pctMatch) {
            const parsed = Number(pctMatch[1]);
            if (Number.isFinite(parsed) && parsed >= 15 && parsed <= 100) return Math.round(parsed);
          }
          return 75;
        },
        renderHTML: (attributes) => {
          const w = Math.max(15, Math.min(100, Number(attributes.width) || 75));
          return { 'data-width': String(w) };
        },
      },
      align: {
        default: 'center' as ImageAlign,
        parseHTML: (element): ImageAlign => {
          const attr = element.getAttribute('data-align');
          if (attr === 'left' || attr === 'right' || attr === 'center') return attr;
          return 'center';
        },
        renderHTML: (attributes) => {
          const align: ImageAlign =
            attributes.align === 'left' || attributes.align === 'right'
              ? attributes.align
              : 'center';
          const w = Math.max(15, Math.min(100, Number(attributes.width) || 75));
          const marginStyle =
            align === 'left'
              ? 'margin-left: 0; margin-right: auto;'
              : align === 'right'
                ? 'margin-left: auto; margin-right: 0;'
                : 'margin-left: auto; margin-right: auto;';
          return {
            'data-align': align,
            style: `width: ${w}%; display: block; ${marginStyle}`,
          };
        },
      },
    };
  },
});

/**
 * Converts a local image File into a compact data URL (downscaling oversized camera images
 * past 1600px wide to keep manuscripts fast in IndexedDB, DOCX, ODT, and PDF).
 */
export async function readImageFileAsDataUrl(file: File): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });

  // Preserve SVGs and GIFs verbatim
  if (file.type === 'image/svg+xml' || file.type === 'image/gif') {
    return rawDataUrl;
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image'));
      el.src = rawDataUrl;
    });

    const maxDim = 1600;
    if (img.naturalWidth <= maxDim && img.naturalHeight <= maxDim && rawDataUrl.length < 900_000) {
      return rawDataUrl;
    }

    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return rawDataUrl;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const outType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    return canvas.toDataURL(outType, 0.88);
  } catch {
    return rawDataUrl;
  }
}
