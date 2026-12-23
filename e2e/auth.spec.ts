import { expect, logIn, mailLink, password, signUp, test } from './helpers.ts';

test('registro, verificación, salida y entrada', async ({ page }) => {
  const email = await signUp(page);
  expect(page.url()).not.toContain('token');
  await page.getByRole('button', { name: 'Salir' }).click();
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  await page.goto('/cuenta');
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();

  await logIn(page, email, 'no es la contraseña');
  await expect(page.getByRole('alert')).toContainText('incorrectos');
  await logIn(page, email);
  await expect(page.getByRole('heading', { name: 'Proyectos' })).toBeVisible();
});

test('recuperar la contraseña', async ({ page, context }) => {
  const email = await signUp(page);
  await context.clearCookies();
  await page.goto('/recuperar');
  await page.getByLabel('Correo').fill(email);
  await page.getByRole('button', { name: 'Enviar enlace' }).click();
  await expect(page.getByText('recibirás un enlace')).toBeVisible();
  await page.goto(await mailLink(email, 'Elige una contraseña'));
  await page.getByLabel('Contraseña nueva').fill('otra frase todavía más larga');
  await page.getByRole('button', { name: 'Guardar contraseña' }).click();
  await expect(page.getByText('Contraseña cambiada')).toBeVisible();
  await logIn(page, email, 'otra frase todavía más larga');
  await expect(page.getByRole('heading', { name: 'Proyectos' })).toBeVisible();
});

test('gestionar la cuenta', async ({ page }) => {
  await signUp(page);
  await page.getByRole('link', { name: 'Ana' }).click();
  await page.getByLabel('Nombre').fill('Ana María');
  await page.getByRole('button', { name: 'Guardar nombre' }).click();
  await expect(page.getByRole('link', { name: 'Ana María' })).toBeVisible();
  await expect(page.getByText('Esta sesión')).toBeVisible();

  await page.getByLabel('Contraseña actual').fill('mala');
  await page.getByLabel('Contraseña nueva').fill('otra frase todavía más larga');
  await page.getByRole('button', { name: 'Cambiar contraseña' }).click();
  await expect(page.getByRole('alert')).toContainText('no es correcta');
  await page.getByLabel('Contraseña actual').fill(password);
  await page.getByRole('button', { name: 'Cambiar contraseña' }).click();
  await expect(page.getByText('Contraseña cambiada')).toBeVisible();

  await page.getByRole('button', { name: 'Eliminar mi cuenta' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Eliminar mi cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
});
