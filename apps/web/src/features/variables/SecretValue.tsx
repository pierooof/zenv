import { useState } from 'react';
import { Button, ErrorMessage } from '../../components/ui.tsx';
import { useReveal } from './useReveal.ts';

export function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button variant="ghost" onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true))}>
      {copied ? 'Copiado' : 'Copiar'}
    </Button>
  );
}

/** Valor cerrado tras las barras, que miden siempre lo mismo, y el botón que lo muestra. */
export function SecretValue({ path, name, canReveal, full = false }: { path: string; name: string; canReveal: boolean; full?: boolean }) {
  const { value, show, hide, busy, error } = useReveal(path);
  return (
    <span className={full ? 'grid justify-items-start gap-2' : 'flex flex-wrap items-start gap-x-4'}>
      <span className="secret max-w-full" data-open={value === null ? undefined : true}>
        {value === null ? (
          <span className="sr-only">Oculto</span>
        ) : (
          <code className={`exposed ${full ? 'inline-block max-h-60 overflow-auto break-all whitespace-pre-wrap' : 'block truncate'}`}>
            {value === '' ? '(vacío)' : value}
          </code>
        )}
      </span>
      <span className="flex shrink-0 gap-4">
        {canReveal && (
          <Button variant="ghost" aria-label={`${value === null ? 'Mostrar' : 'Ocultar'} ${name}`} busy={busy} onClick={value === null ? show : hide}>
            {value === null ? 'Mostrar' : 'Ocultar'}
          </Button>
        )}
        {value !== null && <CopyButton value={value} />}
      </span>
      <ErrorMessage error={error} />
    </span>
  );
}
