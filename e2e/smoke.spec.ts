import { expect, test } from '@playwright/test';

test('la aplicación compilada carga con estilos y sin infringir la CSP', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Zenv' })).toBeVisible();
  await expect(page.getByRole('main')).toHaveCSS('max-width', '576px');
  expect(problems).toEqual([]);
});
