import { useLayoutEffect, useRef } from 'react';
import { toeiDisplayLanguage } from '../lib/toei-language';
import { observeToeiTextLayout, toeiTextInk } from '../lib/toei-text-measure';

const TRANSLATIONS = [
  { lang: 'ja', labels: ['せんぱつ', 'じはつ'] },
  { lang: 'en', labels: ['1st', '2nd'] },
  { lang: 'zh-Hans', labels: ['先出发', '后出发'] },
  { lang: 'ko', labels: ['이번 열차', '다음 열차'] },
] as const;

// Checked against photographed Oedo Line LCDs at Kachidoki (May 2019):
// https://ys223.blogspot.com/2019/05/lcd.html
// IMG_1183 (kana), IMG_1184 (English), IMG_1185 (Chinese), IMG_1186 (Korean).
export function ToeiDepartureRank({
  index,
  now,
  type,
  flipping,
}: {
  index: number;
  now: Date;
  type?: string;
  flipping: boolean;
}) {
  const order = index === 0 ? 0 : 1;
  const translation = TRANSLATIONS.find(({ lang }) => lang === toeiDisplayLanguage(now))!;
  const mainRef = useRef<HTMLSpanElement>(null);
  const readingRef = useRef<HTMLSpanElement>(null);
  const deferredFit = useRef<(() => void) | undefined>(undefined);
  const limitWidth = order === 0 && (translation.lang === 'ja' || translation.lang === 'ko');
  useLayoutEffect(() => {
    const main = mainRef.current!;
    const reading = readingRef.current!;
    const rank = main.parentElement!;
    const row = main.closest<HTMLElement>('.departure-type')!;
    const departure = row.closest<HTMLElement>('.departure-row')!;
    const face = departure.closest<HTMLElement>('.toei-board-face')!;
    const badge = row.querySelector<HTMLElement>('.train-type');
    const name = badge?.querySelector<HTMLElement>('.toei-type-name > .toei-fit-text');
    const label = badge?.querySelector<HTMLElement>('.toei-type-translation > .toei-fit-text');

    // The containing block is positioned, so offsets do not include the row's flip transform.
    function top(element: HTMLElement) {
      let y = 0;
      for (let node: HTMLElement | null = element; node && node !== row;) {
        y += node.offsetTop;
        node = node.offsetParent as HTMLElement | null;
      }
      return y;
    }
    function fit() {
      if (limitWidth) {
        const scale = Math.min(
          1,
          parseFloat(getComputedStyle(main).width) / parseFloat(getComputedStyle(reading).width),
        );
        if (Number.isFinite(scale)) reading.style.setProperty('--toei-rank-width', String(scale));
      } else reading.style.removeProperty('--toei-rank-width');

      const mainInk = toeiTextInk(main);
      const readingInk = toeiTextInk(reading);
      let upper = 0;
      let lower = 0;
      if (order === 1) {
        const frame = badge ?? rank;
        const frameTop = top(frame);
        const height = frame.offsetHeight;
        const inset = Math.max(1.5, height * 0.06);
        const inkHeight = mainInk.bottom - mainInk.top + readingInk.bottom - readingInk.top;
        const gap = height - 2 * inset - inkHeight;
        // Leave narrow rows alone when their letters already nearly touch.
        const snugInset = inset + Math.min(height * 0.02, Math.max(0, (gap - 0.5) / 2));
        upper = frameTop + snugInset - top(main) - mainInk.top;
        lower = frameTop + height - snugInset - top(reading) - readingInk.bottom;
      } else if (name && label) {
        const kanji = [...name.childNodes]
          .filter(
            (node) =>
              !(node instanceof Element && node.matches('.toei-type-prefix, .toei-type-airplane')),
          )
          .map((node) => node.textContent)
          .join('');
        upper = top(name) + toeiTextInk(name, kanji).top - top(main) - mainInk.top;
        lower = top(label) + toeiTextInk(label).bottom - top(reading) - readingInk.bottom;
      } else if (!badge) {
        // Use the configured gap between glyphs when no type badge supplies alignment.
        const gap = parseFloat(getComputedStyle(rank).rowGap);
        const readingTop = top(reading) + readingInk.top;
        const mainBottom = top(main) + mainInk.bottom;
        upper = Math.max(0, (readingTop - mainBottom - gap) / 2);
        lower = -upper;
      }
      main.style.setProperty('--toei-rank-shift', `${upper}px`);
      reading.style.setProperty('--toei-rank-shift', `${lower}px`);
      if (order !== 0) return;

      // Both rows already use a fixed perspective for this turn. Wait until the
      // row is face-on to measure the next turn without interrupting its transform.
      if (departure.hasAttribute('data-flip')) {
        deferredFit.current = fit;
        return;
      }
      deferredFit.current = undefined;
      const bounds = departure.getBoundingClientRect();
      const labelBounds = main.getBoundingClientRect();
      const edge = face.getBoundingClientRect().left;

      const gap = labelBounds.left + mainInk.left - edge;
      if (gap <= 0 || !bounds.width) return;
      const axisY = bounds.top + bounds.height / 2;
      const depth = Math.max(
        Math.abs(labelBounds.top + mainInk.top - axisY),
        Math.abs(labelBounds.top + mainInk.bottom - axisY),
      );
      // At 90°, the nearer ink edge has its maximum depth. Solve d/(d - depth)
      // so that projecting the label's left edge reaches the display frame.
      const axisToEdge = bounds.left + bounds.width / 2 - edge;
      const perspective = Math.max(bounds.height / 2 + 1, (axisToEdge * depth) / gap);
      face.style.setProperty('--toei-flip-perspective', `${perspective}px`);
    }
    fit();
    const stopObserving = observeToeiTextLayout(row, fit, [
      main,
      reading,
      ...(order === 0 ? [departure] : []),
      ...(badge ? [badge] : []),
    ]);
    return () => {
      stopObserving();
      deferredFit.current = undefined;
    };
  }, [order, limitWidth, translation.lang, type]);
  useLayoutEffect(() => {
    if (!flipping) deferredFit.current?.();
  }, [flipping]);

  return (
    <>
      <span ref={mainRef} className="toei-rank-main">
        {order === 0 ? '先発' : '次発'}
      </span>
      <span className="toei-rank-translation" lang={translation.lang} aria-hidden="true">
        <span ref={readingRef} className="toei-rank-reading">
          {translation.labels[order]}
        </span>
      </span>
    </>
  );
}
