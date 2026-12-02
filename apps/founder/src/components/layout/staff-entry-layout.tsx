import type { ReactNode } from 'react';
import { ThemeSwitch } from './appearance-control';
import { FounderBrand } from './founder-brand';

export function StaffEntryLayout({ children }: { children: ReactNode }) {
  return (
    <div className="staff-entry">
      <header className="staff-entry-header">
        <FounderBrand />
        <ThemeSwitch />
      </header>
      <div className="staff-entry-body">
        <div className="staff-entry-brand" aria-hidden="true">
          <p>
            Administration
            <br />
            Center
          </p>
        </div>
        <main className="staff-entry-main">{children}</main>
      </div>
    </div>
  );
}
