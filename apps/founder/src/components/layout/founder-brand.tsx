import Image from 'next/image';
import { founderConfig } from '@/config/founder';

export function FounderBrand() {
  return (
    <span className="brand">
      <Image
        src="/ibeseech-logo.png"
        alt=""
        width={40}
        height={40}
        unoptimized
        className="founder-logo"
      />
      <span className="brand-copy">
        <strong>{founderConfig.product}</strong>
        <span>{founderConfig.application}</span>
      </span>
    </span>
  );
}
