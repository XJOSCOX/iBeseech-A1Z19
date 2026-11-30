import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LockKeyhole } from 'lucide-react';
import { Card, EmptyState } from '@/components/ui/surfaces';
import { text } from '@/config/copy';
import { navigation } from '@/config/navigation';
import { Preferences } from '@/features/settings/preferences';
import { FounderShell } from '@/components/layout/founder-shell';
import { founderConfig } from '@/config/founder';
import {
  hasLocalOrigin,
  localStaffRuntime,
  protectedStaff,
} from '@/features/access/server';
import { StaffSignIn } from '@/features/access/sign-in';
import { StaffAccessRequired } from '@/features/access/session-controls';

type SectionProps = { params: Promise<{ section: string }> };

export async function generateMetadata({
  params,
}: SectionProps): Promise<Metadata> {
  const { section } = await params;
  return { title: navigation.find(({ slug }) => slug === section)?.label };
}

export default async function SectionPage({ params }: SectionProps) {
  const { section } = await params;
  const entry = `/${section}`;
  if (localStaffRuntime()?.path === entry && (await hasLocalOrigin()))
    return <StaffSignIn entry={entry} />;
  const destination = navigation.find(({ slug }) => slug === section);
  if (!destination || !destination.slug) notFound();
  if (!(await protectedStaff())) return <StaffAccessRequired />;
  const details =
    section === 'legal'
      ? text.placeholder.legal
      : section === 'configuration'
        ? text.placeholder.configuration
        : [];
  return (
    <FounderShell name={founderConfig.application}>
      <section aria-labelledby="section-title">
        <header className="page-heading">
          <h1 id="section-title">{destination.label}</h1>
          <p>{destination.description}</p>
        </header>
        {section === 'settings' ? (
          <Preferences />
        ) : (
          <Card>
            <EmptyState icon={<LockKeyhole />} title={text.placeholder.title}>
              {text.placeholder.details}
            </EmptyState>
            {details.length > 0 && (
              <ul className="placeholder-details">
                {details.map((detail) => (
                  <li key={detail}>{detail}</li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </section>
    </FounderShell>
  );
}
