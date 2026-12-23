import { randomInt, randomUUID } from 'node:crypto';
import { expect, type Page, test as base } from '@playwright/test';

export const password = 'una frase larga y segura';
export const newEmail = () => `${randomUUID()}@zenv.test`;

/** Cada prueba usa su propia IP para no compartir límites, y falla si la consola muestra errores. */
export const test = base.extend<{ problems: string[] }>({
  // oxlint-disable-next-line no-empty-pattern -- firma que exige Playwright
  extraHTTPHeaders: async ({}, use) => {
    await use({ 'x-forwarded-for': `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}` });
  },
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('console', (message) => {
        // Las respuestas 4xx esperadas también aparecen en la consola.
        if (message.type() === 'error' && !message.text().includes('status of 4')) problems.push(message.text());
      });
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

/** Ruta del último enlace enviado por correo, leído de Mailpit. */
export async function mailLink(email: string, subject: string) {
  const mailpit = 'http://127.0.0.1:58025/api/v1';
  let link = '';
  await expect(async () => {
    const query = encodeURIComponent(`to:${email} subject:"${subject}"`);
    const { messages } = (await (await fetch(`${mailpit}/search?query=${query}`)).json()) as { messages: { ID: string }[] };
    expect(messages.length).toBeGreaterThan(0);
    const { Text } = (await (await fetch(`${mailpit}/message/${messages[0]?.ID}`)).json()) as { Text: string };
    link = /https?:\/\/[^/\s]+(\/\S+)/.exec(Text)?.[1] ?? '';
  }).toPass({ timeout: 5000 });
  return link;
}

export async function signUp(page: Page, name = 'Ana') {
  const email = newEmail();
  await page.goto('/registro');
  await page.getByLabel('Nombre').fill(name);
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByText('Revisa tu correo')).toBeVisible();
  await page.goto(await mailLink(email, 'Confirma tu correo'));
  await page.getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Activar la cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Proyectos' })).toBeVisible();
  return email;
}

export async function logIn(page: Page, email: string, pass = password) {
  await page.goto('/entrar');
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill(pass);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

/** Cuenta nueva con un proyecto abierto en Development. */
export async function newProject(page: Page) {
  await signUp(page);
  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.getByLabel('Nombre').fill('api-pagos');
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  await expect(page.getByText('Este entorno aún no tiene variables')).toBeVisible();
}

export { expect };
