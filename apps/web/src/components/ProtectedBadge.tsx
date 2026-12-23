export const ProtectedBadge = () => (
  <span className="inline-flex items-center gap-1 rounded border border-warn px-1.5 text-xs text-warn">
    <svg viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <rect x="3" y="7" width="10" height="7" rx="1.5" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </svg>
    Protegido
  </span>
);
