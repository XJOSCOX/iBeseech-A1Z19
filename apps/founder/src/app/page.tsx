import { Overview } from '@/features/overview/overview';
import { FounderShell } from '@/components/layout/founder-shell';
import { founderConfig } from '@/config/founder';
import {
  StaffAccessRequired,
  StaffSessionControls,
} from '@/features/access/session-controls';
import { protectedStaff } from '@/features/access/server';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const staff = await protectedStaff();
  if (!staff || staff.locked)
    return <StaffAccessRequired locked={staff?.locked ?? false} />;
  return (
    <FounderShell
      name={founderConfig.application}
      areas={staff.areas}
      role={staff.role}
      lockRemainingMs={staff.lockRemainingMs}
    >
      <Overview areas={staff.areas} role={staff.role} recent={staff.recent} />
      <StaffSessionControls canInvite={false} />
    </FounderShell>
  );
}
