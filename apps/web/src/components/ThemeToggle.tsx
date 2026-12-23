import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

const system = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => (document.documentElement.dataset['theme'] ?? (system.matches ? 'dark' : 'light')) === 'dark';

export function ThemeToggle() {
  const [dark, setDark] = useState(isDark);
  useEffect(() => {
    const update = () => setDark(isDark());
    system.addEventListener('change', update);
    return () => system.removeEventListener('change', update);
  }, []);

  const apply = () => {
    const theme = dark ? 'light' : 'dark';
    document.documentElement.dataset['theme'] = theme;
    localStorage.setItem('theme', theme);
    flushSync(() => setDark(!dark));
  };

  function toggle(button: HTMLElement) {
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return apply();

    // El tema nuevo se abre en círculo desde el botón hasta cubrir la esquina más lejana.
    const { left, top, width, height } = button.getBoundingClientRect();
    const [x, y] = [left + width / 2, top + height / 2];
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const circle = (r: number) => `circle(${r}px at ${x}px ${y}px)`;
    document.startViewTransition(apply).ready.then(
      () =>
        document.documentElement.animate(
          { clipPath: [circle(0), circle(radius)] },
          { duration: 550, easing: 'cubic-bezier(.4, 0, .2, 1)', pseudoElement: '::view-transition-new(root)' },
        ),
      // El navegador puede omitir la animación, por ejemplo con la pestaña oculta: el tema ya ha cambiado.
      () => {},
    );
  }

  return (
    <button
      type="button" aria-label={dark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'} onClick={(event) => toggle(event.currentTarget)}
      className="closes grid size-9 shrink-0 place-items-center rounded-control [--fill-ink:var(--open-ink)] [--fill:var(--open)]"
    >
      <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden="true">
        {dark ? (
          <path d="M7 12a5 5 0 1 0 10 0a5 5 0 1 0-10 0M11 1h2v4h-2zM11 19h2v4h-2zM1 11h4v2H1zM19 11h4v2h-4zM3.5 4.9l1.4-1.4 2.9 2.9-1.4 1.4zM16.2 17.6l1.4-1.4 2.9 2.9-1.4 1.4zM3.5 19.1l2.9-2.9 1.4 1.4-2.9 2.9zM16.2 6.4l2.9-2.9 1.4 1.4-2.9 2.9z" />
        ) : (
          <path d="M21 14.5A9.5 9.5 0 0 1 9.5 3a9.5 9.5 0 1 0 11.5 11.5z" />
        )}
      </svg>
    </button>
  );
}
