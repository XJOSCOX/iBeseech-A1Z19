import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { FounderShell } from '@/components/layout/founder-shell';
import { appearanceBootstrap } from '@/config/appearance';
import { founderConfig } from '@/config/founder';
import '@/styles/globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Founder Center · iBeseech',
    template: '%s · Founder Center',
  },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: appearanceBootstrap }} />
      </head>
      <body>
        <FounderShell name={founderConfig.application}>{children}</FounderShell>
      </body>
    </html>
  );
}
