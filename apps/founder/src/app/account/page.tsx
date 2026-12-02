import { FounderShell } from '@/components/layout/founder-shell';
import { founderConfig } from '@/config/founder';
import { StaffAccountPanel } from '@/features/access/staff-account';
import { protectedStaff } from '@/features/access/server';
import { StaffAccessRequired } from '@/features/access/session-controls';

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
      <StaffAccountPanel
        supportsMfaRenewal={staff.supportsMfaRenewal ?? false}
      />
    </FounderShell>
  );
}
