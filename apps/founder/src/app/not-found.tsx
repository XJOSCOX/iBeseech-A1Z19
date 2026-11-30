import Link from 'next/link';
import { CircleHelp } from 'lucide-react';
import { EmptyState } from '@/components/ui/surfaces';
import { text } from '@/config/copy';

export default function NotFound() {
  return (
    <section className="failure-panel">
      <EmptyState icon={<CircleHelp />} title={text.states.missing}>
        {text.states.missingDescription}
      </EmptyState>
      <Link className="button button--secondary" href="/">
        {text.common.back}
      </Link>
    </section>
  );
}
