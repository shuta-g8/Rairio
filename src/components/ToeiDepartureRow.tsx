import { useLayoutEffect, useRef } from 'react';
import type { Departure, Route } from '../types';
import { lineSymbol } from '../lib/stations';
import { toeiDisplayLanguage } from '../lib/toei-language';
import { trainCarCount } from '../lib/train-car-count';
import { toeiTrainTypeColor, toeiTrainTypeName } from '../lib/toei-train-type';
import { observeToeiTextLayout } from '../lib/toei-text-measure';
import { toeiShinjukuRowNote } from '../lib/toei-waiting-notices';
import { ToeiDestination } from './ToeiDestination';
import { DepartureRow } from './DepartureBoard';
import { ToeiDepartureRank } from './ToeiDepartureRank';
import { ToeiTrainType } from './ToeiTrainType';
import { useToeiDepartureFlip } from '../hooks/useToeiDepartureFlip';
import { useToeiTextFit } from '../hooks/useToeiTextFit';

interface RowProps {
  departure: Departure;
  route: Route;
  now: Date;
  index: number;
  showRank?: boolean;
}

export function FlippingToeiDepartureRow(props: RowProps) {
  const { departure, phase } = useToeiDepartureFlip(props.departure);
  return <ToeiDepartureRow {...props} departure={departure} phase={phase} />;
}

export function ToeiPassDepartureRow({
  index,
  phase,
}: {
  index: number;
  phase?: ReturnType<typeof useToeiDepartureFlip>['phase'];
}) {
  const ref = useToeiTextFit('pass');
  return (
    <div
      className={`departure-row ${index === 0 ? 'first' : 'second'}`}
      data-special-kind="pass"
      data-flip={phase}
    >
      <div ref={ref} className="departure-destination toei-destination toei-special-destination">
        <div className="toei-destination-heading" lang="ja">
          <span className="destination-name">
            <span className="toei-fit-text">
              <span>通</span>
              <span>過</span>
            </span>
          </span>
        </div>
        <div className="toei-destination-side">
          <div className="toei-destination-translations">
            <span>
              <span lang="en">Pass</span>
              <span className="toei-special-secondary-languages">
                <span lang="zh-Hans">通过</span>
                <span lang="ko">통과</span>
              </span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ToeiDepartureRow({
  departure,
  route,
  now,
  index,
  showRank = true,
  phase,
}: RowProps & { phase?: ReturnType<typeof useToeiDepartureFlip>['phase'] }) {
  const symbol = lineSymbol(route.line);
  const railwayId = route.railwayId || { A: 'Asakusa', I: 'Mita', S: 'Shinjuku' }[symbol];
  const language = toeiDisplayLanguage(now);
  const carCount = trainCarCount(route, departure);
  return (
    <DepartureRow
      departure={departure}
      route={route}
      now={now}
      index={index}
      flip={phase}
      showStatus={false}
      showRank={showRank}
      showType={symbol !== 'E'}
      typeAppearance={{
        name: toeiTrainTypeName(departure.type, railwayId),
        color: toeiTrainTypeColor(departure.type, railwayId),
      }}
      rankContent={
        <ToeiDepartureRank
          index={index}
          now={now}
          type={symbol === 'E' ? undefined : departure.type}
          flipping={!!phase}
        />
      }
      typeContent={
        <ToeiTrainType
          type={departure.type}
          now={now}
          railwayId={railwayId}
          secondary={index > 0}
        />
      }
      trailingContent={
        <>
          <ToeiCarCount count={carCount} language={language} />
          {railwayId === 'Shinjuku' && (
            <ToeiRowNote lines={toeiShinjukuRowNote(route, departure, now)} />
          )}
        </>
      }
      destinationContent={<ToeiDestination route={route} train={departure} language={language} />}
    />
  );
}

function ToeiRowNote({ lines }: { lines?: readonly [string, string] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [first, second] = lines ?? [];
  useLayoutEffect(() => {
    if (!first || !second) return;
    const root = ref.current!;
    const text = [...root.children] as HTMLElement[];
    function fit() {
      const style = getComputedStyle(root);
      const available =
        parseFloat(style.width) - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const width = Math.max(1, ...text.map((line) => parseFloat(getComputedStyle(line).width)));
      root.style.setProperty(
        '--toei-text-scale',
        String(Math.max(0, Math.min(1, available / width))),
      );
    }
    fit();
    return observeToeiTextLayout(root, fit);
  }, [first, second]);

  return (
    <div ref={ref} className="toei-row-note" lang="ja">
      {lines?.map((line, index) => (
        <span key={index} className="toei-fit-text">
          {line}
        </span>
      ))}
    </div>
  );
}

function ToeiCarCount({
  count,
  language,
}: {
  count?: number;
  language: ReturnType<typeof toeiDisplayLanguage>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const hasCount = count !== undefined;
  useLayoutEffect(() => {
    if (!hasCount) return;
    const root = ref.current!;
    const text = [...root.children].flatMap((block) => [...block.children] as HTMLElement[]);
    function fit() {
      for (const label of text) {
        const available = parseFloat(getComputedStyle(label.parentElement!).width);
        const width = parseFloat(getComputedStyle(label).width);
        const scale = Math.min(1, available / Math.max(1, width));
        label.style.setProperty('--toei-car-text-scale', String(scale));
      }
    }
    fit();
    return observeToeiTextLayout(root, fit);
  }, [hasCount, count, language]);

  return (
    <div ref={ref} className="toei-car-count" aria-label={hasCount ? `${count}両編成` : undefined}>
      {hasCount && (
        <>
          <span className="toei-car-number">
            <strong>{count}</strong>
          </span>
          <span className="toei-car-unit">
            <span>両</span>
            <small lang={language} aria-hidden="true">
              {{ ja: 'りょう', en: 'Cars', 'zh-Hans': '节车厢', ko: '량' }[language]}
            </small>
          </span>
        </>
      )}
    </div>
  );
}
