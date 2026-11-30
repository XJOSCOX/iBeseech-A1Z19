import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { securityHeaders } from './src/config/security.ts';

export default {
  poweredByHeader: false,
  turbopack: { root: fileURLToPath(new URL('../..', import.meta.url)) },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders(process.env.NODE_ENV === 'development'),
      },
    ];
  },
};
