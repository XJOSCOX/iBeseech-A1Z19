import { text } from '@/config/copy';

export default function Loading() {
  return (
    <p className="loading" role="status">
      {text.states.loading}
    </p>
  );
}
