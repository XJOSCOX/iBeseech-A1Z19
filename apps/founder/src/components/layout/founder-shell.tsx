'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ChevronRight,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { hasSectionIntro, visibleNavigation } from '@/config/navigation';
import { sidebarStorageKey } from '@/config/appearance';
import { text } from '@/config/copy';
import { staffRequest } from '@/features/access/client';
import { MfaRenewal } from '@/features/access/mfa-renewal';
import {
  StaffAccessRequired,
  StaffSignOut,
} from '@/features/access/session-controls';
import { IconButton } from '../ui/controls';
import { Modal } from '../ui/overlays';
import { ThemeSwitch } from './appearance-control';
import { FounderBrand } from './founder-brand';

function Navigation({
  path,
  onNavigate,
  areas,
}: {
  path: string;
  onNavigate?: () => void;
  areas: readonly string[];
}) {
  const entries = visibleNavigation(areas);
  return (
    <nav aria-label={text.shell.nav} className="navigation">
      {(['Workspace', 'People', 'Governance', 'Personal'] as const).map(
        (group) => {
          const groupEntries = entries.filter((entry) => entry.group === group);
          if (!groupEntries.length) return null;
          return (
            <div className="navigation-group" key={group}>
              <p className="navigation-label">{group}</p>
              {groupEntries.map(({ slug, label, icon: Icon }) => {
                const href = '/' + slug;
                return (
                  <Link
                    key={href}
                    href={href}
                    prefetch={false}
                    aria-current={path === href ? 'page' : undefined}
                    onClick={onNavigate}
                    title={label}
                  >
                    <Icon aria-hidden="true" />
                    <span>{label}</span>
                  </Link>
                );
              })}
            </div>
          );
        },
      )}
    </nav>
  );
}

export function FounderShell({
  name,
  children,
  areas,
  role,
  staffName,
  lockRemainingMs,
  mfaRemainingMs,
}: {
  name: string;
  children: ReactNode;
  areas: readonly string[];
  role?: string | undefined;
  staffName?: string | undefined;
  lockRemainingMs?: number | undefined;
  mfaRemainingMs?: number | undefined;
}) {
  const path = usePathname();
  const current = visibleNavigation(areas).find(
    ({ slug }) => '/' + slug === path,
  );
  const [collapsed, setCollapsed] = useState(false);
  const [locked, setLocked] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const roleLabel = role
    ? role.charAt(0).toUpperCase() + role.slice(1)
    : 'Staff';
  const displayName = staffName || roleLabel;
  const initials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0]?.toLocaleUpperCase())
    .join('');

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(sidebarStorageKey) === 'collapsed');
    } catch {
      /* Expanded is the default. */
    }
  }, []);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 48rem)');
    const closeDrawer = () => {
      if (desktop.matches) drawer.current?.close();
    };
    desktop.addEventListener('change', closeDrawer);
    return () => desktop.removeEventListener('change', closeDrawer);
  }, []);

  useEffect(() => {
    if (lockRemainingMs === undefined || locked) return;
    let stopped = false;
    let until = Date.now() + lockRemainingMs;
    let lastTouch = 0;
    let pending = false;
    let timer: number;

    function schedule() {
      window.clearTimeout(timer);
      timer = window.setTimeout(
        () => void verify(false),
        Math.max(100, until - Date.now()),
      );
    }

    async function verify(touch: boolean) {
      if (pending) return;
      pending = true;
      const result = await staffRequest(
        touch ? 'activity' : 'session-status',
        {},
      );
      pending = false;
      if (stopped) return;
      if (result.ok && typeof result.lockRemainingMs === 'number') {
        until = Date.now() + result.lockRemainingMs;
        schedule();
      } else if (result.locked || Date.now() >= until) {
        setLocked(true);
      } else {
        schedule();
      }
    }

    function activity(event: Event) {
      const now = Date.now();
      if (!event.isTrusted || document.hidden || now - lastTouch < 10_000)
        return;
      lastTouch = now;
      void verify(now < until);
    }

    function checkOnReturn() {
      if (!document.hidden && Date.now() >= until) void verify(false);
    }

    schedule();
    document.addEventListener('pointerdown', activity);
    document.addEventListener('keydown', activity);
    document.addEventListener('wheel', activity, { passive: true });
    document.addEventListener('touchmove', activity, { passive: true });
    document.addEventListener('visibilitychange', checkOnReturn);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener('pointerdown', activity);
      document.removeEventListener('keydown', activity);
      document.removeEventListener('wheel', activity);
      document.removeEventListener('touchmove', activity);
      document.removeEventListener('visibilitychange', checkOnReturn);
    };
  }, [lockRemainingMs, locked]);

  function toggleSidebar() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(sidebarStorageKey, next ? 'collapsed' : 'expanded');
    } catch {
      /* The current view still updates. */
    }
  }

  if (locked) return <StaffAccessRequired locked />;

  return (
    <div className="shell" data-collapsed={collapsed}>
      <a className="skip" href="#main-content">
        {text.shell.skip}
      </a>
      <header className="shell-header">
        <div className="header-start">
          <IconButton
            className="mobile-toggle"
            aria-label={text.shell.open}
            aria-haspopup="dialog"
            onClick={() => drawer.current?.showModal()}
          >
            <Menu aria-hidden="true" />
          </IconButton>
          <Link
            href="/"
            prefetch={false}
            className="header-brand"
            aria-label="iBeseech Administration Center"
          >
            <FounderBrand />
          </Link>
        </div>
        <div className="header-actions">
          <ThemeSwitch />
          <Link
            href="/account"
            prefetch={false}
            className="header-identity"
            aria-label={`Account and security for ${displayName}`}
          >
            <span className="header-avatar" aria-hidden="true">
              {initials}
            </span>
            <span className="header-identity-copy">
              <strong>{displayName}</strong>
              {staffName && <small>{roleLabel}</small>}
            </span>
          </Link>
          <StaffSignOut />
        </div>
      </header>
      <aside className="shell-sidebar" id="founder-sidebar">
        <div className="sidebar-heading">
          <IconButton
            aria-controls="founder-sidebar"
            aria-expanded={!collapsed}
            aria-label={collapsed ? text.shell.expand : text.shell.collapse}
            onClick={toggleSidebar}
          >
            {collapsed ? (
              <PanelLeftOpen aria-hidden="true" />
            ) : (
              <PanelLeftClose aria-hidden="true" />
            )}
          </IconButton>
        </div>
        <Navigation path={path} areas={areas} />
      </aside>
      <Modal
        dialogRef={drawer}
        titleId="mobile-nav"
        title={name}
        className="drawer"
      >
        <Navigation
          path={path}
          areas={areas}
          onNavigate={() => drawer.current?.close()}
        />
      </Modal>
      <main id="main-content" tabIndex={-1} className="shell-main">
        {mfaRemainingMs !== undefined && (
          <MfaRenewal remainingMs={mfaRemainingMs} />
        )}
        {current?.slug && !hasSectionIntro(current.slug) && (
          <nav aria-label={text.shell.breadcrumb} className="breadcrumb">
            <Link href="/" prefetch={false}>
              {text.overview.title}
            </Link>
            <ChevronRight aria-hidden="true" />
            <span aria-current="page">{current.label}</span>
          </nav>
        )}
        {children}
      </main>
    </div>
  );
}
