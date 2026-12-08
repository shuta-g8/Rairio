import { useLayoutEffect, useRef } from 'react';

const BOARD_WIDTHS_PER_SECOND = 0.11;
const REPEAT_PAUSE_SECONDS = 3;
let informationEpoch: number | undefined;

/** Scroll one complete sequence offscreen, then leave the row empty before repeating. */
export function useToeiInformationScroll(contentKey: string, continuous = false) {
  const viewport = useRef<HTMLDivElement>(null);
  const sequence = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = viewport.current!;
    const text = sequence.current!;
    const board = root.closest<HTMLElement>('.toei-board')!;
    informationEpoch ??= Date.now();
    const elapsed = continuous ? (Date.now() - informationEpoch) / 1000 : 0;
    let previousWidth = 0;
    let previousViewport = 0;
    let previousText = 0;
    const measure = () => {
      const boardWidth = board.getBoundingClientRect().width;
      const viewportWidth = root.clientWidth;
      const textWidth = text.getBoundingClientRect().width;
      if (
        !boardWidth ||
        !viewportWidth ||
        (previousWidth === boardWidth &&
          previousViewport === viewportWidth &&
          previousText === textWidth)
      )
        return;
      previousWidth = boardWidth;
      previousViewport = viewportWidth;
      previousText = textWidth;
      const speed = boardWidth * BOARD_WIDTHS_PER_SECOND;
      const duration = (viewportWidth + textWidth) / speed + REPEAT_PAUSE_SECONDS;
      root.style.setProperty('--toei-information-start', `${viewportWidth}px`);
      root.style.setProperty('--toei-information-duration', `${duration}s`);
      root.style.setProperty('--toei-information-delay', `${-(elapsed % duration)}s`);
      root.style.setProperty(
        '--toei-information-pause-distance',
        `${speed * REPEAT_PAUSE_SECONDS}px`,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    observer.observe(text);
    return () => observer.disconnect();
  }, [contentKey, continuous]);
  return { viewport, sequence };
}
