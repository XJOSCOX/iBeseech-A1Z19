import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { securityHeaders } from './src/config/security.ts';

export default {
  poweredByHeader: false,
  serverExternalPackages: [
    '@ibeseech/database',
    '@ibeseech/configuration',
    'pg',
  ],
  turbopack: { root: fileURLToPath(new URL('../..', import.meta.url)) },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders(process.env.NODE_ENV === 'development'),
      },
      {
        source: '/((?!_next/static|_next/image).*)',
        headers: [{ key: 'Cache-Control', value: 'no-store, private' }],
      },
    ];
  },
};
