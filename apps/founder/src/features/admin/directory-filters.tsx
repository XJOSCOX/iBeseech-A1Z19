'use client';

import { Check, ChevronDown, ListFilter, Search } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Button, IconButton, TextInput } from '@/components/ui/controls';
import { str, type useList } from './shared';

export function DirectoryFilters({
  state: { query, search, status },
  queryLabel,
  placeholder,
  statuses,
}: {
  state: ReturnType<typeof useList>;
  queryLabel: string;
  placeholder: string;
  statuses: Record<string, string>;
}) {
  const [expanded, setExpanded] = useState(false);
  const panel = useId();
  const control = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!expanded) return;
    function dismissOutside(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !control.current?.contains(event.target)
      )
        setExpanded(false);
    }
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setExpanded(false);
      if (control.current?.contains(document.activeElement))
        toggle.current?.focus();
    }
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [expanded]);

  function apply(nextStatus: string) {
    search(query, nextStatus);
    setExpanded(false);
    toggle.current?.focus();
  }

  return (
    <div className="directory-filters">
      <div className="directory-toolbar">
        <div className="directory-filter-control" ref={control}>
          <Button
            ref={toggle}
            className="directory-filter-toggle"
            variant="secondary"
            aria-expanded={expanded}
            aria-controls={panel}
            onClick={() => setExpanded((open) => !open)}
          >
            <ListFilter size={16} aria-hidden="true" />
            <span>Filters</span>
            {status && (
              <span className="directory-filter-selection">
                {statuses[status]}
              </span>
            )}
            <ChevronDown
              className="directory-filter-chevron"
              size={14}
              aria-hidden="true"
            />
          </Button>
          <div
            id={panel}
            className="directory-filter-panel"
            hidden={!expanded}
            role="group"
            aria-label="Account status"
          >
            <p>Account status</p>
            {Object.entries({ '': 'All statuses', ...statuses }).map(
              ([value, label]) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={value === status}
                  onClick={() => apply(value)}
                >
                  {label}
                  {value === status && <Check aria-hidden="true" size={16} />}
                </button>
              ),
            )}
          </div>
        </div>
        <form
          className="directory-search"
          role="search"
          aria-label="Directory search"
          onSubmit={(event) => {
            event.preventDefault();
            search(
              str(new FormData(event.currentTarget).get('query')).trim(),
              status,
            );
          }}
        >
          <TextInput
            type="search"
            name="query"
            aria-label={queryLabel}
            placeholder={placeholder}
            defaultValue={query}
            maxLength={120}
          />
          <IconButton type="submit" aria-label="Search" title="Search">
            <Search size={18} aria-hidden="true" />
          </IconButton>
        </form>
      </div>
    </div>
  );
}
