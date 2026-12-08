import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { CheckIcon } from '@phosphor-icons/react/dist/csr/Check';
import { useEffect, useId, useRef, useState } from 'react';
import { lineName, lineSymbol } from '../lib/stations';
import type { Route } from '../types';
import { RailMark } from './RailMark';

function RouteChoice({ route }: { route: Route }) {
  return (
    <span className="rail-map-route-choice">
      <span aria-hidden="true">
        <RailMark color={route.color} symbol={lineSymbol(route.line)} railwayId={route.id} />
      </span>
      <span>
        <strong>{lineName(route.line)}</strong>
        <small>{route.direction}方面</small>
      </span>
    </span>
  );
}

export function RailMapRoutePicker({
  routes,
  selected,
  onSelect,
}: {
  routes: Route[];
  selected: Route;
  onSelect: (id: string) => void;
}) {
  const id = useId();
  const picker = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const open = active !== null;
  const selectedIndex = routes.indexOf(selected);
  const activeIndex = active === null ? selectedIndex : Math.min(active, routes.length - 1);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !picker.current?.contains(event.target)) setActive(null);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  useEffect(() => {
    if (open)
      document.getElementById(`${id}-option-${activeIndex}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex, id]);

  function choose(route: Route) {
    onSelect(route.id);
    setActive(null);
  }

  return (
    <div
      className="rail-map-route"
      ref={picker}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setActive(null);
      }}
    >
      <span id={`${id}-label`}>路線・方面</span>
      <div className="rail-map-route-field">
        <button
          type="button"
          role="combobox"
          className="station-search-field rail-map-route-trigger"
          aria-labelledby={`${id}-label ${id}-selected`}
          aria-expanded={open}
          aria-controls={open ? `${id}-options` : undefined}
          aria-activedescendant={open ? `${id}-option-${activeIndex}` : undefined}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            setActive(open ? null : selectedIndex);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              const step = event.key === 'ArrowDown' ? 1 : -1;
              setActive(
                open ? Math.max(0, Math.min(routes.length - 1, activeIndex + step)) : selectedIndex,
              );
            } else if (open && (event.key === 'Home' || event.key === 'End')) {
              event.preventDefault();
              setActive(event.key === 'Home' ? 0 : routes.length - 1);
            } else if (open && (event.key === 'Enter' || event.key === ' ')) {
              event.preventDefault();
              choose(routes[activeIndex]);
            } else if (open && event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setActive(null);
            }
          }}
        >
          <span id={`${id}-selected`}>
            <RouteChoice route={selected} />
          </span>
          <CaretDownIcon size={16} aria-hidden="true" />
        </button>
        {open && (
          <div
            id={`${id}-options`}
            className="station-results"
            role="listbox"
            aria-labelledby={`${id}-label`}
          >
            {routes.map((route, index) => (
              <button
                key={route.id}
                id={`${id}-option-${index}`}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={route.id === selected.id}
                data-active={index === activeIndex || undefined}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(route)}
              >
                <RouteChoice route={route} />
                {route.id === selected.id && <CheckIcon size={16} aria-hidden="true" />}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
