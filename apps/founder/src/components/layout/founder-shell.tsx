'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ChevronRight,
  LayoutGrid,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { founderConfig } from '@/config/founder';
import { navigation } from '@/config/navigation';
import { sidebarStorageKey } from '@/config/appearance';
import { text } from '@/config/copy';
import { IconButton } from '../ui/controls';
import { Modal } from '../ui/overlays';
import { AppearanceControl } from './appearance-control';

function Navigation({
  path,
  onNavigate,
}: {
  path: string;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label={text.shell.nav} className="navigation">
      {navigation.map(({ slug, label, icon: Icon }) => {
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
    </nav>
  );
}

export function FounderShell({
  name,
  children,
}: {
  name: string;
  children: ReactNode;
}) {
  const path = usePathname();
  const current = navigation.find(({ slug }) => '/' + slug === path);
  const [collapsed, setCollapsed] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);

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

  function toggleSidebar() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(sidebarStorageKey, next ? 'collapsed' : 'expanded');
    } catch {
      /* The current view still updates. */
    }
  }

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
          <Link href="/" prefetch={false} className="brand">
            <span className="brand-mark">
              <LayoutGrid aria-hidden="true" />
            </span>
            <span className="brand-copy">
              <strong>{founderConfig.product}</strong>
              <span>{name}</span>
            </span>
          </Link>
        </div>
        <div className="header-actions">
          <span className="local">
            <span aria-hidden="true" />
            {text.common.local}
          </span>
          <AppearanceControl id="header-appearance" />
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
        <Navigation path={path} />
      </aside>
      <Modal
        dialogRef={drawer}
        titleId="mobile-nav"
        title={name}
        className="drawer"
      >
        <Navigation path={path} onNavigate={() => drawer.current?.close()} />
      </Modal>
      <main id="main-content" tabIndex={-1} className="shell-main">
        {current?.slug && (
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
