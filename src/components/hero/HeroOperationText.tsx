import { memo, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { OperationsSnapshot } from '../../../shared/railways';
import { summarizeOperations } from '../../lib/operations';
import { LoadingSpinner } from '../LoadingStatus';
export const HeroOperationText = memo(function HeroOperationText({
  snapshot,
  loading,
  previous,
}: {
  snapshot: OperationsSnapshot | null;
  loading: boolean;
  previous: boolean;
}) {
  const summary = summarizeOperations(snapshot);
  let message = summary.text;
  if (loading) message = '運行情報を確認しています。';
  else if (snapshot && previous) message = `前回取得情報：${summary.text} 最新情報は未確認です。`;
  const viewport = useRef<HTMLParagraphElement>(null);
  const content = useRef<HTMLSpanElement>(null);
  const [scrollDistance, setScrollDistance] = useState(0);
  const scrolling = !loading && scrollDistance > 0;

  useLayoutEffect(() => {
    if (loading) return;
    const container = viewport.current!;
    const text = content.current!;
    const measure = () => {
      const width = text.getBoundingClientRect().width;
      setScrollDistance(width > container.clientWidth ? width + 48 : 0);
      container.scrollLeft = 0;
    };
    measure();
    // Recheck on viewport changes and when the web font changes the text width.
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    observer.observe(text);
    return () => observer.disconnect();
  }, [loading, message]);

  return (
    <p
      ref={viewport}
      className="hero-operation-text"
      data-state={loading ? undefined : summary.state}
      data-scrolling={scrolling ? '' : undefined}
      role="status"
      aria-atomic="true"
      tabIndex={scrolling ? 0 : undefined}
      title={message}
      style={{ '--operation-scroll-duration': `${scrollDistance / 40}s` } as CSSProperties}
    >
      <span className={loading ? 'hero-operation-loading' : 'hero-operation-track'} key={message}>
        {loading && <LoadingSpinner />}
        <span className="hero-operation-message" ref={content}>
          {message}
        </span>
        {scrolling && (
          <span className="hero-operation-copy" aria-hidden="true">
            {message}
          </span>
        )}
      </span>
    </p>
  );
});
