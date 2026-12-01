import { NextRequest, NextResponse } from 'next/server.js';
import { founderConfig } from './config/founder.ts';

export function proxy(request: NextRequest) {
  if (
    request.headers.get('host') !== `localhost:${founderConfig.address.port}` ||
    !['GET', 'HEAD'].includes(request.method)
  ) {
    return NextResponse.next();
  }

  const location = new URL(founderConfig.address.origin);
  location.pathname = request.nextUrl.pathname;
  location.search = request.nextUrl.search;
  return NextResponse.redirect(location, {
    status: 307,
    headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}
