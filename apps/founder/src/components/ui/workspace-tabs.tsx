'use client';

import type { KeyboardEvent, ReactNode } from 'react';

export const workspaceTabId = (group: string, view: string) =>
  group + '-' + encodeURIComponent(view);

export function WorkspaceTabs<View extends string>({
  label,
  tabsId,
  views,
  tab,
  onSelect,
}: {
  label: string;
  tabsId: string;
  views: readonly View[];
  tab: View;
  onSelect: (view: View) => void;
}) {
  function navigateTabs(event: KeyboardEvent<HTMLDivElement>) {
    const index = views.indexOf(tab);
    let target: number;
    switch (event.key) {
      case 'Home':
        target = 0;
        break;
      case 'End':
        target = views.length - 1;
        break;
      case 'ArrowLeft':
        target = (index + views.length - 1) % views.length;
        break;
      case 'ArrowRight':
        target = (index + 1) % views.length;
        break;
      default:
        return;
    }
    const view = views[target];
    if (!view) return;
    event.preventDefault();
    onSelect(view);
    document.getElementById(workspaceTabId(tabsId, view))?.focus();
  }

  return (
    <div
      className="workspace-tabs"
      role="tablist"
      aria-label={label}
      onKeyDown={navigateTabs}
    >
      {views.map((view) => (
        <button
          key={view}
          type="button"
          id={workspaceTabId(tabsId, view)}
          role="tab"
          aria-selected={tab === view}
          aria-controls={workspaceTabId(tabsId, view) + '-panel'}
          tabIndex={tab === view ? 0 : -1}
          onClick={() => onSelect(view)}
        >
          {view}
        </button>
      ))}
    </div>
  );
}

export function WorkspaceTabPanel({
  tabsId,
  view,
  active,
  children,
}: {
  tabsId: string;
  view: string;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <div
      id={workspaceTabId(tabsId, view) + '-panel'}
      aria-labelledby={workspaceTabId(tabsId, view)}
      role="tabpanel"
      hidden={!active}
      tabIndex={0}
    >
      {children}
    </div>
  );
}
