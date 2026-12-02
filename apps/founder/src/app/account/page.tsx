import { FounderShell } from '@/components/layout/founder-shell';
import { founderConfig } from '@/config/founder';
import { navigation } from '@/config/navigation';
import { StaffAccountPanel } from '@/features/access/staff-account';
import { protectedStaff } from '@/features/access/server';
import { StaffAccessRequired } from '@/features/access/session-controls';

const account = navigation.find(({ slug }) => slug === 'account');

export const dynamic = 'force-dynamic';

export default async function AccountPage() {
  const staff = await protectedStaff();
  if (!staff || staff.locked)
    return <StaffAccessRequired locked={staff?.locked ?? false} />;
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
      <section aria-labelledby="account-title">
        <header className="overview-intro">
          <h1 id="account-title">{account?.label}</h1>
          <p>{account?.description}</p>
        </header>
        <StaffAccountPanel
          supportsMfaRenewal={staff.supportsMfaRenewal ?? false}
        />
      </section>
    </FounderShell>
  );
}
