import {
  Activity,
  Layers3,
  Monitor,
  ShieldCheck,
  Timer,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { Card, Status } from '@/components/ui/surfaces';
import type { OverviewData, SystemStatusData } from './overview-data';

const systemLabels = {
  ready: 'Ready',
  'not-ready': 'Not ready',
  fixture: 'Local fixture',
  unavailable: 'Unavailable',
};
const number = new Intl.NumberFormat('en-US');

function Statistics({
  label,
  metrics,
}: {
  label: string;
  metrics: {
    label: string;
    value: number | string | undefined;
    icon: LucideIcon;
    detail: string;
  }[];
}) {
  return (
    <dl className="overview-statistics" aria-label={label}>
      {metrics.map(({ label, value, icon: Icon, detail }) =>
        value === undefined ? null : (
          <Card className="overview-statistic" key={label}>
            <dt>
              <span className="icon-tile" aria-hidden="true">
                <Icon />
              </span>
              {label}
            </dt>
            <dd>
              <strong>
                {typeof value === 'number' ? number.format(value) : value}
              </strong>
              <span>{detail}</span>
            </dd>
          </Card>
        ),
      )}
    </dl>
  );
}

export function Overview({
  statistics,
  recent,
}: {
  statistics: OverviewData;
  recent?: boolean | undefined;
}) {
  const {
    admitted,
    reserved,
    capacity,
    slots,
    staff,
    revision,
    sessions,
    status,
  } = statistics;
  const metrics = [
    {
      label: 'Member accounts',
      value: admitted,
      icon: Users,
      detail: 'Admitted registrations',
    },
    {
      label: 'Staff accounts',
      value: staff,
      icon: ShieldCheck,
      detail: 'Accounts counted toward staff capacity',
    },
    {
      label: 'Onboarding revision',
      value: revision,
      icon: Layers3,
      detail: 'Currently published configuration',
    },
    {
      label: 'Your sessions',
      value: sessions,
      icon: Monitor,
      detail: 'Active staff sign-ins',
    },
  ];
  const used =
    admitted !== undefined && reserved !== undefined
      ? admitted + reserved
      : undefined;
  return (
    <section aria-labelledby="overview-title">
      <header className="overview-intro">
        <div className="overview-intro-content">
          <div>
            <h1 id="overview-title">Overview</h1>
            <p>
              See current registration, staff access, and onboarding at a
              glance.
            </p>
          </div>
          <div className="overview-health">
            <span>Backend status</span>
            <Status tone={status === 'ready' ? 'success' : 'neutral'}>
              {systemLabels[status]}
            </Status>
          </div>
        </div>
        {recent === false && (
          <p className="admin-auth-note">
            Sensitive actions require a fresh authenticator check.
          </p>
        )}
      </header>
      <Statistics label="Workspace statistics" metrics={metrics} />
      {capacity !== undefined && slots !== undefined && used !== undefined && (
        <section
          aria-labelledby="overview-capacity"
          className="card overview-capacity"
        >
          <div className="overview-capacity-heading">
            <div>
              <h2 id="overview-capacity">Registration capacity</h2>
              <p>
                Member accounts and pending reservations count toward the limit.
              </p>
            </div>
            <Status>
              {number.format(slots)} {slots === 1 ? 'slot' : 'slots'} available
            </Status>
          </div>
          {capacity > 0 && (
            <meter
              min={0}
              max={capacity}
              value={Math.min(used, capacity)}
              aria-labelledby="overview-capacity"
            />
          )}
          <p className="overview-capacity-totals">
            <span>{number.format(used)} used</span>
            <span>{number.format(capacity)} limit</span>
          </p>
        </section>
      )}
    </section>
  );
}

export function SystemStatus({ statistics }: { statistics: SystemStatusData }) {
  const { status, build, responseMs } = statistics;
  const metrics = [
    {
      label: 'API and database',
      value: systemLabels[status],
      icon: Activity,
      detail:
        status === 'fixture'
          ? 'Connected to the local test environment'
          : 'Development backend readiness',
    },
    {
      label: 'Staff session',
      value: 'Verified',
      icon: ShieldCheck,
      detail: 'Signed in to the Administration Center',
    },
    {
      label: 'Backend build',
      value: build ? `Build ${build.build}` : undefined,
      icon: Layers3,
      detail: build ? `Version ${build.version}` : '',
    },
    {
      label: 'Readiness response time',
      value:
        responseMs === undefined
          ? undefined
          : `${number.format(responseMs)} ms`,
      icon: Timer,
      detail: 'Measured from the Founder server',
    },
  ];
  return (
    <section
      className="card system-readiness"
      aria-labelledby="backend-readiness"
    >
      <header className="panel-heading">
        <h2 id="backend-readiness">Backend readiness</h2>
      </header>
      <div className="panel-content">
        <Statistics label="System checks" metrics={metrics} />
      </div>
    </section>
  );
}
