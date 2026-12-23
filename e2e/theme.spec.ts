import { expect, newProject, test } from './helpers.ts';

test('el tema se cambia con el botón, se recuerda y parte del sistema', async ({ page }) => {
  const background = () => page.evaluate<string>('getComputedStyle(document.body).backgroundColor');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/entrar');
  await page.getByRole('button', { name: 'Cambiar a modo claro' }).waitFor();
  const dark = await background();
  await page.getByRole('button', { name: 'Cambiar a modo claro' }).click();
  await expect(page.getByRole('button', { name: 'Cambiar a modo oscuro' })).toBeVisible();
  const light = await background();
  expect(light).not.toBe(dark);
  await page.reload();
  await page.getByRole('button', { name: 'Cambiar a modo oscuro' }).waitFor();
  expect(await background()).toBe(light);
});

test('un desplegable se usa con el teclado', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Los demás abren la lista del sistema, fuera de la página');
  await newProject(page);
  await page.getByLabel('Entorno').focus();
  await page.keyboard.press('Space');
  const staging = page.getByRole('option', { name: 'Staging' });
  await expect(staging).toBeVisible();
  await expect(staging).toHaveCSS('font-size', '15px');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Entorno')).toHaveValue(/.+/);
  await expect(page).toHaveTitle('Staging · Zenv');
});
