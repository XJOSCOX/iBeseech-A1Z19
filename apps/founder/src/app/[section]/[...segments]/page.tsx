import { notFound } from 'next/navigation';
import { StaffSignIn } from '@/features/access/sign-in';
import { hasLocalOrigin, localStaffRuntime } from '@/features/access/server';

export default async function PrivateEntry({
  params,
}: {
  params: Promise<{ section: string; segments: string[] }>;
}) {
  const { section, segments } = await params;
  const entry = '/' + [section, ...segments].join('/');
  if (localStaffRuntime()?.path !== entry || !(await hasLocalOrigin()))
    notFound();
  return <StaffSignIn entry={entry} />;
}
