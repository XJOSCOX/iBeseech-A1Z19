import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { Card, Status } from '@/components/ui/surfaces';
import { visibleNavigation } from '@/config/navigation';

export function Overview({
  areas,
  role,
  recent,
}: {
  areas: readonly string[];
  role?: string | undefined;
  recent?: boolean | undefined;
}) {
  const workspaces = visibleNavigation(areas).filter(({ slug }) => slug !== '');
  return (
    <section aria-labelledby="overview-title">
      <header className="page-heading admin-overview-heading">
        <div>
          <h1 id="overview-title">Overview</h1>
          <p>Access the staff tools available to your account.</p>
        </div>
        {role && (
          <Status>{role.charAt(0).toUpperCase() + role.slice(1)}</Status>
        )}
      </header>
      {recent === false && (
        <p className="admin-auth-note">
          Sign in again with your authenticator to reopen areas that require
          recent MFA.
        </p>
      )}
      <div className="workspace-grid">
        {workspaces.map(({ slug, label, description, icon: Icon }) => (
          <Link
            href={'/' + slug}
            prefetch={false}
            key={slug}
            className="workspace-link"
          >
            <Card className="workspace-card">
              <span className="icon-tile">
                <Icon aria-hidden="true" />
              </span>
              <div>
                <h2>{label}</h2>
                <p>{description}</p>
              </div>
              <ArrowUpRight className="workspace-arrow" aria-hidden="true" />
            </Card>
          </Link>
        ))}
      </div>
    </section>
  );
}

type SystemState = 'ready' | 'not-ready' | 'fixture' | 'unavailable';

export function SystemStatus({ status }: { status: SystemState }) {
  const label = {
    ready: 'Ready',
    'not-ready': 'Not ready',
    fixture: 'Local fixture',
    unavailable: 'Unavailable',
  }[status];
  return (
    <Card>
      <header className="panel-heading">
        <h2>Backend readiness</h2>
      </header>
      <ul className="connection-list">
        <li>
          <span>Staff session</span>
          <Status tone="success">Verified</Status>
        </li>
        <li>
          <span>Development API and database</span>
          <Status tone={status === 'ready' ? 'success' : 'neutral'}>
            {label}
          </Status>
        </li>
      </ul>
    </Card>
  );
}
