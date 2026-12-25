import { type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes, useEffect, useId, useRef } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../lib/api.ts';
import { useConfig } from '../lib/session.ts';

export const linkClass = 'underline decoration-2 underline-offset-4 hover:bg-open hover:text-open-ink';

const variants = {
  primary: 'closes h-9 bg-ink px-4 text-canvas [--fill-ink:var(--open-ink)] [--fill:var(--open)]',
  secondary: 'closes h-9 border-2 border-ink px-3.5 [--fill-ink:var(--canvas)] [--fill:var(--ink)]',
  ghost: 'equals-under px-0 pt-1',
  danger: 'closes h-9 border-2 border-danger px-3.5 text-danger [--fill-ink:var(--canvas)] [--fill:var(--danger)]',
};

export const buttonClass = (variant: keyof typeof variants = 'secondary') =>
  `inline-flex items-center justify-center gap-1.5 rounded-control font-semibold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]}`;

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof variants; busy?: boolean };

export function Button({ variant, busy = false, disabled, className = '', type = 'button', ...props }: ButtonProps) {
  return (
    // oxlint-disable-next-line react/button-has-type -- el tipo llega por props, con «button» por defecto
    <button type={type} disabled={disabled || busy} aria-busy={busy} className={`${buttonClass(variant)} ${className}`} {...props} />
  );
}

const controlClass =
  'rounded-control border border-control bg-surface py-2 pl-3 placeholder:text-muted focus-visible:border-ink focus-visible:outline-offset-0 disabled:opacity-60';

export const inputClass = `${controlClass} w-full pr-3`;
export const pickerClass = `${controlClass} picker max-w-full pr-9`;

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
        <input type="checkbox" aria-describedby={hint ? id : undefined} className="size-4" {...props} />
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

/** Para los visitantes de la demo. No aparece si el registro está cerrado. */
export function SignUpLink() {
  const { data: config } = useConfig();
  return config?.registrationEnabled ? <Link to="/registro" className={linkClass}>Crear una cuenta</Link> : null;
}

export function ErrorMessage({ error }: { error: unknown }) {
  if (!error) return null;
  const known = error instanceof ApiError ? error : undefined;
  if (known?.code === 'DEMO_READ_ONLY') return <p role="alert" className="whitespace-normal">{known.message}. <SignUpLink /></p>;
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
      className={`w-full ${wide ? 'max-w-3xl' : 'max-w-md'} between-bars bg-surface p-6 text-ink`}
    >
      <h2 id={titleId} className="display mb-5 text-2xl">{title}</h2>
      {children}
    </dialog>
  );
}

/** `title` da nombre a la pestaña cuando el contenido no es solo texto. */
export function PageTitle({ children, actions, title }: { children: ReactNode; actions?: ReactNode; title?: string }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <title>{`${title ?? String(children)} · Zenv`}</title>
      <h1 className="display min-w-0 text-[clamp(2rem,1.4rem+2.6vw,3.5rem)]">{children}</h1>
      {actions && <div className="flex flex-wrap gap-2 pb-1">{actions}</div>}
    </div>
  );
}

export const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="grid gap-5 grid-cols-[minmax(0,1fr)] border-t-2 border-ink py-8 md:grid-cols-[14rem_1fr] md:gap-8">
    <h2 className="display text-xl">{title}</h2>
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5 [&>.sheet]:border-t [&>.sheet]:border-line">{children}</div>
  </section>
);
