import Link from 'next/link';

export default function NotFound() {
  return (
    <section aria-labelledby="missing-page">
      <h1 id="missing-page">Page not found</h1>
      <Link href="/">Return to Overview</Link>
    </section>
  );
}
