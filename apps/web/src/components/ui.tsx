import { type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes, useEffect, useId, useRef } from 'react';
import { ApiError } from '../lib/api.ts';

const variants = {
  primary: 'bg-accent text-accent-ink hover:opacity-90',
  secondary: 'border border-line bg-surface hover:bg-hover',
  ghost: 'text-muted hover:bg-hover hover:text-ink',
  danger: 'border border-danger text-danger hover:bg-danger hover:text-canvas',
};

export const buttonClass = (variant: keyof typeof variants = 'secondary') =>
  `inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-3 font-medium whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]}`;

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof variants; busy?: boolean };

export function Button({ variant, busy = false, disabled, className = '', type = 'button', ...props }: ButtonProps) {
  return (
    // oxlint-disable-next-line react/button-has-type -- el tipo llega por props, con «button» por defecto
    <button type={type} disabled={disabled || busy} aria-busy={busy} className={`${buttonClass(variant)} ${className}`} {...props} />
  );
}

export const inputClass =
  'w-full rounded-md border border-control bg-surface px-2.5 py-1.5 placeholder:text-muted disabled:opacity-60';

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode; error?: string | undefined };

export function Field({ label, hint, error, className = '', ...props }: FieldProps) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="font-medium">{label}</label>
      <input
        id={id}
        className={`${inputClass} ${error ? 'border-danger' : ''} ${className}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        {...props}
      />
      {hint && <p id={`${id}-hint`} className="text-muted">{hint}</p>}
      {error && <p id={`${id}-error`} className="text-danger">{error}</p>}
    </div>
  );
}

export function TextArea({ label, className = '', ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="font-medium">{label}</label>
      <textarea id={id} spellCheck={false} autoComplete="off" className={`${inputClass} font-mono ${className}`} {...props} />
    </div>
  );
}

export function Checkbox({ label, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode }) {
  const id = useId();
  return (
    <div>
      <label className="flex items-center gap-2 font-medium">
        <input type="checkbox" aria-describedby={hint ? id : undefined} className="size-4 accent-accent" {...props} />
        {label}
      </label>
      {hint && <p id={id} className="mt-1 pl-6 text-muted">{hint}</p>}
    </div>
  );
}

const detailMessages: Record<string, string> = {
  contains_email: 'no puede contener tu correo',
  too_small: 'es demasiado corto',
  too_big: 'es demasiado largo',
  custom: 'no está permitido',
};

export function ErrorMessage({ error }: { error: unknown }) {
  if (!error) return null;
  const known = error instanceof ApiError ? error : undefined;
  const detail = known?.details[0];
  return (
    <p role="alert" className="text-danger">
      {known?.message ?? 'Se ha producido un error inesperado'}
      {detail && `: ${detail.path} ${detailMessages[detail.code] ?? 'no es válido'}`}
    </p>
  );
}

export function Loading() {
  return <output className="block p-6 text-muted">Cargando…</output>;
}

export function Dialog({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className={`w-full ${wide ? 'max-w-3xl' : 'max-w-md'} rounded-lg border border-line bg-surface p-5 text-ink shadow-lg`}
    >
      <h2 id={titleId} className="mb-4 text-base font-semibold">{title}</h2>
      {children}
    </dialog>
  );
}

export function PageTitle({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-lg font-semibold">{children}</h1>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="grid gap-4 border-t border-line py-6">
    <h2 className="text-base font-semibold">{title}</h2>
    {children}
  </section>
);
