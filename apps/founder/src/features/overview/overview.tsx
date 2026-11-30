import { Activity, CalendarDays, Flag, ShieldCheck, Users } from 'lucide-react';
import { Card, EmptyState, Status } from '@/components/ui/surfaces';
import { text } from '@/config/copy';

const icons = [Users, ShieldCheck, Flag, CalendarDays] as const;

export function Overview() {
  return (
    <section aria-labelledby="overview-title">
      <header className="page-heading">
        <h1 id="overview-title">{text.overview.title}</h1>
        <p>{text.overview.description}</p>
      </header>
      <div className="metrics">
        {text.overview.metrics.map((metric, index) => {
          const Icon = icons[index] ?? Activity;
          return (
            <Card key={metric.label} className="metric">
              <div className="metric-label">
                <span className="icon-tile">
                  <Icon aria-hidden="true" />
                </span>
                <h2>{metric.label}</h2>
              </div>
              <p className="metric-value" aria-label={text.common.unavailable}>
                —
              </p>
              <p className="metric-detail">{metric.detail}</p>
            </Card>
          );
        })}
      </div>
      <div className="overview-grid">
        <Card>
          <header className="panel-heading">
            <h2>{text.overview.activity}</h2>
          </header>
          <EmptyState icon={<Activity />} title={text.overview.noActivity}>
            {text.overview.noActivityDetail}
          </EmptyState>
        </Card>
        <Card>
          <header className="panel-heading">
            <h2>{text.overview.connections}</h2>
            <p>{text.overview.connectionsDetail}</p>
          </header>
          <ul className="connection-list">
            {text.overview.systems.map((system) => (
              <li key={system}>
                <span>{system}</span>
                <Status>{text.common.unavailable}</Status>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </section>
  );
}
