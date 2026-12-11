import { TOEI_TEXT_WIDTHS, type ToeiTextWidth } from './toei-text-width';

type TextRun = {
  text: string;
  family: string;
  size: string;
  weight: string;
  style: string;
  spacing: number;
};
export type ToeiTextLines = TextRun[][];
type TextInkMetrics = Pick<
  TextMetrics,
  | 'actualBoundingBoxLeft'
  | 'actualBoundingBoxAscent'
  | 'actualBoundingBoxDescent'
  | 'fontBoundingBoxAscent'
  | 'fontBoundingBoxDescent'
>;
let context: CanvasRenderingContext2D | null;
const textWidths = new Map<string, number>();
const inkMeasurements = new Map<string, TextInkMetrics>();
let inkFontsReady: Promise<FontFaceSet> | undefined;
const MAX_CACHED_WIDTHS = 1024;
const MAX_CACHED_INK_MEASUREMENTS = 256;
// WebKit's DOM glyph advances can round above canvas metrics at small cqw sizes.
const TEXT_WIDTH_PADDING = 2;

/** Remeasure when the container or loaded fonts change; release both subscriptions together. */
export function observeToeiTextLayout(
  root: HTMLElement,
  measure: () => void,
  additionalTargets: readonly HTMLElement[] = [],
) {
  // Register cache invalidation before any observer responds to the new fonts.
  document.fonts.addEventListener('loadingdone', clearTextMeasurements);
  let lastWidth = 0;
  // Observe the containing width and any reference boxes that measurement does not resize.
  const observer = new ResizeObserver((entries) => {
    const width = entries.find((entry) => entry.target === root)?.contentRect.width ?? lastWidth;
    const changed = width !== lastWidth || entries.some((entry) => entry.target !== root);
    lastWidth = width;
    if (width > 0 && changed) measure();
  });
  observer.observe(root);
  for (const target of additionalTargets) observer.observe(target);
  const remeasureFonts = () => {
    if (!root.isConnected || !root.clientWidth) return;
    measure();
  };
  document.fonts.addEventListener('loadingdone', remeasureFonts);
  return () => {
    observer.disconnect();
    document.fonts.removeEventListener('loadingdone', remeasureFonts);
  };
}

function clearTextMeasurements() {
  textWidths.clear();
  inkMeasurements.clear();
}

function measureTextInk(canvas: CanvasRenderingContext2D, font: string, text: string) {
  canvas.font = font;
  const fonts = document.fonts;
  const ready = fonts.ready;
  // A new loading cycle can invalidate fallback metrics before loadingdone is delivered.
  if (ready !== inkFontsReady) {
    inkMeasurements.clear();
    inkFontsReady = ready;
  }
  const key = `${canvas.font}\0${text}`;
  const cached = fonts.status === 'loaded' ? inkMeasurements.get(key) : undefined;
  if (cached) return cached;

  const metrics = canvas.measureText(text);
  const ink = {
    actualBoundingBoxLeft: metrics.actualBoundingBoxLeft,
    actualBoundingBoxAscent: metrics.actualBoundingBoxAscent,
    actualBoundingBoxDescent: metrics.actualBoundingBoxDescent,
    fontBoundingBoxAscent: metrics.fontBoundingBoxAscent,
    fontBoundingBoxDescent: metrics.fontBoundingBoxDescent,
  };
  if (fonts.status === 'loaded' && fonts.ready === ready) {
    if (inkMeasurements.size >= MAX_CACHED_INK_MEASUREMENTS) inkMeasurements.clear();
    inkMeasurements.set(key, ink);
  }
  return ink;
}

/** Visible text edges within a single line box, excluding the font's blank margins. */
export function toeiTextInk(element: HTMLElement, text?: string) {
  const style = getComputedStyle(element);
  const height = parseFloat(style.height);
  const canvas = (context ??= document.createElement('canvas').getContext('2d'));
  if (!canvas) return { left: 0, top: 0, bottom: height };
  const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const metrics = measureTextInk(canvas, font, text ?? element.textContent ?? '');
  const baseline = (height + metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2;
  let ascent = metrics.actualBoundingBoxAscent;
  let descent = metrics.actualBoundingBoxDescent;
  if (text === undefined && element.childElementCount) {
    // Smaller kana suffixes share the line's baseline with the main text.
    ascent = 0;
    descent = 0;
    for (const run of readToeiTextLines(element)[0]) {
      const runFont = `${run.style} ${run.weight} ${run.size} ${run.family}`;
      const ink = measureTextInk(canvas, runFont, run.text);
      ascent = Math.max(ascent, ink.actualBoundingBoxAscent);
      descent = Math.max(descent, ink.actualBoundingBoxDescent);
    }
  }
  return {
    left: -metrics.actualBoundingBoxLeft,
    top: baseline - ascent,
    bottom: baseline + descent,
  };
}

export function resetToeiText(element: HTMLElement) {
  element.removeAttribute('data-toei-width');
  element.style.removeProperty('width');
  element.style.removeProperty('--toei-text-scale');
}

/** Preserve the smaller kana suffixes when measuring a line. */
export function readToeiTextLines(element: HTMLElement, multiline = false): ToeiTextLines {
  const lines = multiline && element.children.length ? [...element.children] : [element];
  return lines.map((line) => {
    const runs: TextRun[] = [];
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent) continue;
      const style = getComputedStyle(node.parentElement!);
      runs.push({
        text: node.textContent,
        family: style.fontFamily,
        size: style.fontSize,
        weight: style.fontWeight,
        style: style.fontStyle,
        spacing: parseFloat(style.letterSpacing) || 0,
      });
    }
    return runs;
  });
}

function naturalWidth(lines: ToeiTextLines) {
  context ??= document.createElement('canvas').getContext('2d');
  if (!context) return 0;
  const canvas = context;
  return Math.max(
    0,
    ...lines.map((runs) =>
      runs.reduce((sum, run) => {
        const font = `${run.style} ${run.weight} ${run.size} ${run.family}`;
        const key = `${font}\0${run.text}`;
        let width = textWidths.get(key);
        if (width === undefined) {
          canvas.font = font;
          width = canvas.measureText(run.text).width;
          if (textWidths.size >= MAX_CACHED_WIDTHS) textWidths.clear();
          textWidths.set(key, width);
        }
        return sum + width + [...run.text].length * run.spacing;
      }, 0),
    ),
  );
}

export function toeiTextWidths(lines: ToeiTextLines) {
  const normal = naturalWidth(lines);
  const padding = lines.length ? TEXT_WIDTH_PADDING : 0;
  const widths = Object.fromEntries(
    TOEI_TEXT_WIDTHS.map((width) => [width, (normal * width) / 100 + padding]),
  ) as Record<ToeiTextWidth, number>;
  return { normal, widths };
}

export function applyToeiTextWidth(
  element: HTMLElement,
  normal: number,
  width: ToeiTextWidth,
  multiline = false,
) {
  const scale = width / 100;
  const measured = normal * scale + TEXT_WIDTH_PADDING;
  if (width !== 100) element.setAttribute('data-toei-width', String(width));
  element.style.setProperty('--toei-text-scale', String(scale));
  element.style.width = `${multiline ? measured / scale : measured}px`;
  return measured;
}
