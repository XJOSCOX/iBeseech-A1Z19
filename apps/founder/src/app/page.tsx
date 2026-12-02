import { Overview } from '@/features/overview/overview';
import { overviewData } from '@/features/overview/overview-data';
import { FounderShell } from '@/components/layout/founder-shell';
import { founderConfig } from '@/config/founder';
import { StaffAccessRequired } from '@/features/access/session-controls';
import { protectedStaff } from '@/features/access/server';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const staff = await protectedStaff();
  if (!staff || staff.locked)
    return <StaffAccessRequired locked={staff?.locked ?? false} />;
  const statistics = await overviewData(staff.areas, staff.role);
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
      <Overview
        statistics={statistics}
        recent={staff.supportsMfaRenewal ? undefined : staff.recent}
      />
    </FounderShell>
  );
}
