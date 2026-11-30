import Link from 'next/link';
import type { ReactNode } from 'react';
import { LayoutDashboard } from 'lucide-react';
import { founderConfig } from '@/config/founder';

export function FounderShell({
  name,
  children,
}: {
  name: string;
  children: ReactNode;
}) {
  return (
    <div className="shell">
      <a className="skip" href="#main-content">
        Skip to content
      </a>
      <header className="shell-header">
        <strong>
          {founderConfig.product} / {name}
        </strong>
        <span className="local">{founderConfig.environment}</span>
      </header>
      <aside className="shell-sidebar">
        <nav aria-label="Founder Center">
          <Link href="/">
            <LayoutDashboard aria-hidden="true" size={20} /> Overview
          </Link>
        </nav>
      </aside>
      <main id="main-content" tabIndex={-1} className="shell-main">
        {children}
      </main>
    </div>
  );
}
