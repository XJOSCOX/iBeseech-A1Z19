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
  if (!staff) return <StaffAccessRequired />;
  return (
    <FounderShell name={founderConfig.application}>
      <Overview />
      <StaffSessionControls
        canInvite={staff.role === 'founder' && staff.recent === true}
      />
    </FounderShell>
  );
}
