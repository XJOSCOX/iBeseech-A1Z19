import type { ComponentProps, ReactNode } from 'react';

type ButtonProps = ComponentProps<'button'> & {
  variant?: 'primary' | 'secondary';
};

export function Button({
  variant = 'primary',
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`button button--${variant} ${className}`}
      {...props}
    />
  );
}
export function IconButton({
  className = '',
  type = 'button',
  ...props
}: ComponentProps<'button'>) {
  return (
    <button type={type} className={`icon-button ${className}`} {...props} />
  );
}
export function TextInput(props: ComponentProps<'input'>) {
  return <input className="field" {...props} />;
}
export function Select(props: ComponentProps<'select'>) {
  return <select className="field" {...props} />;
}
export function Checkbox({
  children,
  ...props
}: ComponentProps<'input'> & { children: ReactNode }) {
  return (
    <label className="check-control">
      <input {...props} type="checkbox" />
      {children}
    </label>
  );
}
export function Switch({
  children,
  ...props
}: ComponentProps<'input'> & { children: ReactNode }) {
  return (
    <label className="switch">
      <input {...props} type="checkbox" role="switch" />
      <span aria-hidden="true" className="switch-track" />
      {children}
    </label>
  );
}
