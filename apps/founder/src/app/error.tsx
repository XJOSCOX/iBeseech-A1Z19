'use client';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <section aria-labelledby="page-error">
      <h1 id="page-error">This page could not load</h1>
      <button type="button" onClick={reset}>
        Try again
      </button>
    </section>
  );
}
