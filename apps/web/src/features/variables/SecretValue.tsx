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

/** Valor oculto, siempre con la misma longitud, y el botón que lo muestra. */
export function SecretValue({ path, name, canReveal, full = false }: { path: string; name: string; canReveal: boolean; full?: boolean }) {
  const { value, show, hide, busy, error } = useReveal(path);
  return (
    <span className={full ? 'grid justify-items-start gap-2' : 'flex items-center gap-2'}>
      {value === null ? (
        <span className="font-mono text-muted"><span aria-hidden="true">••••••••</span><span className="sr-only">Oculto</span></span>
      ) : (
        <code className={full ? 'max-h-60 w-full overflow-auto rounded-md border border-line p-2 break-all whitespace-pre-wrap' : 'truncate'}>
          {value === '' ? <span className="text-muted">(vacío)</span> : value}
        </code>
      )}
      <span className="flex shrink-0">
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
