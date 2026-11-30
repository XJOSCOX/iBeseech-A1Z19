'use client';

import { Button } from '@/components/ui/controls';
import { Notice } from '@/components/ui/surfaces';
import { text } from '@/config/copy';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <section className="failure-panel">
      <Notice tone="error" title={text.states.error}>
        {text.states.errorDescription}
      </Notice>
      <Button variant="secondary" onClick={reset}>
        {text.states.retry}
      </Button>
    </section>
  );
}
