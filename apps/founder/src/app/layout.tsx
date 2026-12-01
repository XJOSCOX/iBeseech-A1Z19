import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { appearanceBootstrap } from '@/config/appearance';
import '@/styles/globals.css';

export const metadata: Metadata = {
  title: {
    default: 'iBeseech Administration Center',
    template: '%s · iBeseech Administration Center',
  },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: appearanceBootstrap }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
