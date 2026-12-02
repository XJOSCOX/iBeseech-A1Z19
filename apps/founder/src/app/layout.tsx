import type { Metadata } from 'next';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';
import { appearanceBootstrap } from '@/config/appearance';
import '@/styles/globals.css';

const appFont = localFont({
  src: '../../../android/app/src/development/res/font/nunito_variable.ttf',
  weight: '200 1000',
  variable: '--font-founder-sans',
});
const entryFont = localFont({
  src: '../../../android/app/src/development/res/font/dm_serif_text_regular.ttf',
  weight: '400',
  variable: '--font-founder-display',
});

export const metadata: Metadata = {
  title: {
    default: 'iBeseech Administration Center',
    template: '%s · iBeseech Administration Center',
  },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${appFont.variable} ${entryFont.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: appearanceBootstrap }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
