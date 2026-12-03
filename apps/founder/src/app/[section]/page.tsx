import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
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
import { StaffAdministration, StaffInvitations } from '@/features/admin/staff';
import { PackageAdministration } from '@/features/admin/packages';
import { AuditAdministration } from '@/features/admin/audit';
import { MemberAdministration } from '@/features/admin/members';
import { OnboardingAdministration } from '@/features/admin/onboarding';
import { DiscoveryAdministration } from '@/features/admin/discovery';
import { LocationAdministration } from '@/features/admin/location';
import { MarketAdministration } from '@/features/admin/markets';
import { RegistrationAdministration } from '@/features/admin/registration';
import { SystemStatus } from '@/features/overview/overview';
import { systemStatusData } from '@/features/overview/overview-data';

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
  const staff = await protectedStaff();
  if (!staff || staff.locked)
    return <StaffAccessRequired locked={staff?.locked ?? false} />;
  if (!staff.areas.includes(section)) notFound();
  return (
    <FounderShell
      name={founderConfig.application}
      areas={staff.areas}
      role={staff.role}
      staffName={staff.name}
      lockRemainingMs={staff.lockRemainingMs}
      mfaRemainingMs={
        staff.supportsMfaRenewal ? staff.mfaRemainingMs : undefined
      }
    >
      <section aria-labelledby="section-title">
        {section !== 'staff' &&
          section !== 'invitations' &&
          section !== 'configuration' && (
            <header className="overview-intro">
              <h1 id="section-title">{destination.label}</h1>
              <p>{destination.description}</p>
            </header>
          )}
        {section === 'settings' ? (
          <Preferences />
        ) : section === 'staff' ? (
          <StaffAdministration
            founder={staff.role === 'founder'}
            title={destination.label}
            description={destination.description}
          />
        ) : section === 'invitations' ? (
          <StaffInvitations
            founder={staff.role === 'founder'}
            title={destination.label}
            description={destination.description}
          />
        ) : section === 'packages' ? (
          <PackageAdministration actorId={staff.staff ?? ''} />
        ) : section === 'audit-logs' ? (
          <AuditAdministration />
        ) : section === 'members' ? (
          <MemberAdministration founder={staff.role === 'founder'} />
        ) : section === 'onboarding' ? (
          <OnboardingAdministration
            supportsMfaRenewal={staff.supportsMfaRenewal ?? false}
            locationAvailable={staff.areas.includes('location')}
          />
        ) : section === 'discovery' ? (
          <DiscoveryAdministration
            locationAvailable={staff.areas.includes('location')}
          />
        ) : section === 'location' ? (
          <LocationAdministration
            auditAvailable={staff.areas.includes('audit-logs')}
          />
        ) : section === 'markets' ? (
          <MarketAdministration />
        ) : section === 'configuration' ? (
          <RegistrationAdministration
            title={destination.label}
            description={destination.description}
          />
        ) : section === 'system-status' ? (
          <SystemStatus statistics={await systemStatusData()} />
        ) : (
          notFound()
        )}
      </section>
    </FounderShell>
  );
}
