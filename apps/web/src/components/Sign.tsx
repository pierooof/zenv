const shapes = {
  /** La Z de Zenv: un signo igual con una diagonal entre sus barras. */
  zenv: <path className="mark-diagonal" d="M16.5 7.9H23V8L7.5 16.1H1V16z" />,
  equal: null,
  different: <path d="M14.5 0h5L9.5 24h-5z" />,
};

/** Signos del sistema, siempre junto a un texto que dice lo mismo. */
export const Sign = ({ kind, className = 'size-4' }: { kind: keyof typeof shapes | 'missing'; className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
    {kind === 'missing' ? (
      <path d="M1 10h22v4H1z" />
    ) : (
      <>
        <path d="M1 4h22v4H1zM1 16h22v4H1z" />
        {shapes[kind]}
      </>
    )}
  </svg>
);
