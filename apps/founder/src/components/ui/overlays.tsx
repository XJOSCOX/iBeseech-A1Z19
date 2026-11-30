'use client';

import type { ReactNode, Ref } from 'react';
import { X } from 'lucide-react';
import { text } from '@/config/copy';
import { IconButton } from './controls';

export function Modal({
  dialogRef,
  titleId,
  title,
  children,
  className = '',
}: {
  dialogRef: Ref<HTMLDialogElement>;
  titleId: string;
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <dialog
      ref={dialogRef}
      className={`modal ${className}`}
      aria-labelledby={titleId}
    >
      <div className="modal-header">
        <h2 id={titleId}>{title}</h2>
        <form method="dialog">
          <IconButton type="submit" aria-label={text.common.close}>
            <X aria-hidden="true" />
          </IconButton>
        </form>
      </div>
      {children}
    </dialog>
  );
}
export function Dropdown({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <details className="dropdown">
      <summary>{label}</summary>
      <div className="dropdown-content">{children}</div>
    </details>
  );
}
