import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, mailLink, newEmail, newProject, password, signUp, test } from './helpers.ts';

/** Atajo por la API para preparar datos con la sesión de la página. */
const call = (page: Page, method: string, path: string, body: unknown) =>
  page.evaluate(
    async ([m, p, b]) => {
      const res = await fetch(`/api/v1${p}`, { method: m as string, headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
      return res.status === 204 ? null : res.json();
    },
    [method, path, body] as const,
  );
const projectPath = (page: Page) => `/projects/${/proyectos\/([\w-]+)/.exec(page.url())?.[1]}`;

test('un Developer no accede a los valores de Production', async ({ page, browser }) => {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, extraHTTPHeaders: { 'x-forwarded-for': '10.98.0.1' } });
  const developer = await context.newPage();
  const email = await signUp(developer, 'Luis');
  await newProject(page);
  await page.getByLabel('Entorno').selectOption('Production');
  await expect(page.getByText('Protegido')).toBeVisible();
  const environment = `${projectPath(page)}/environments/${page.url().split('/').at(-1)}`;
  await call(page, 'POST', `${environment}/variables`, { name: 'API_KEY', value: 'valor-marcador', isSensitive: false });
  await call(page, 'POST', `${projectPath(page)}/invitations`, { email, role: 'DEVELOPER' });
  await developer.goto(await mailLink(email, 'Invitación a un proyecto'));
  await developer.getByRole('button', { name: 'Aceptar invitación' }).click();
  await developer.getByLabel('Entorno').selectOption('Production');
  await developer.getByRole('button', { name: 'API_KEY', exact: true }).click();
  await expect(developer.getByRole('complementary')).toContainText('v1');
  for (const name of [/^Mostrar/, 'Exportar', 'Importar', 'Editar', 'Duplicar', 'Nueva variable']) {
    await expect(developer.getByRole('button', { name })).toHaveCount(0);
  }
  expect(await developer.content()).not.toContain('valor-marcador');
  await context.close();
});

test('leer Production pide la contraseña si no es reciente', async ({ page }) => {
  await newProject(page);
  await page.getByLabel('Entorno').selectOption('Production');
  await page.getByRole('button', { name: 'Nueva variable' }).click();
  await page.getByRole('dialog').getByLabel('Nombre').fill('API_KEY');
  await page.getByRole('dialog').getByLabel('Valor').fill('secreto');
  await page.getByRole('button', { name: 'Crear variable' }).click();
  // Simula una contraseña antigua: el servidor responde lo mismo que pasados 10 minutos.
  await page.route('**/reveal', (route) => route.fulfill({ status: 403, json: { error: { code: 'REAUTH_REQUIRED', message: '' }, requestId: '' } }), { times: 1 });
  await page.getByRole('button', { name: 'Mostrar API_KEY' }).click();
  await page.getByRole('dialog').getByLabel('Contraseña').fill(password);
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.getByText('secreto', { exact: true })).toBeVisible();
});

test('crear, editar y eliminar una variable solo con el teclado', async ({ page, browserName }) => {
  await newProject(page);
  // Safari solo recorre los botones con Alt+Tab, según su configuración.
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  const tabTo = async (name: string, role: 'button' | 'textbox' = 'button') => {
    const target = page.getByRole(role, { name, exact: true });
    await expect(async () => {
      await page.keyboard.press(tab);
      await expect(target).toBeFocused({ timeout: 50 });
    }).toPass({ intervals: [0] });
  };
  await tabTo('Nueva variable');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('dialog').getByLabel('Nombre').focus();
  await page.keyboard.type('API_KEY');
  await tabTo('Valor', 'textbox');
  await page.keyboard.type('uno');
  await tabTo('Crear variable');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await tabTo('API_KEY');
  await page.keyboard.press('Enter');
  await tabTo('Eliminar');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('complementary')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'API_KEY', exact: true })).toBeFocused();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`accesibilidad de las pantallas principales (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    const check = async (where: string) => {
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(violations.map((v) => `${where}: ${v.id} ${v.nodes.map((n) => n.html).join(' ')}`)).toEqual([]);
    };
    await page.goto('/entrar');
    await page.getByRole('button', { name: 'Entrar' }).waitFor();
    await check('entrar');
    await newProject(page);
    const environment = `${projectPath(page)}/environments/${page.url().split('/').at(-1)}`;
    await call(page, 'POST', `${environment}/variables`, { name: 'API_KEY', value: 'x', description: 'Pasarela' });
    await call(page, 'POST', `${environment}/variables`, { name: 'LOG_LEVEL', value: 'debug', isSensitive: false });
    await call(page, 'POST', `${projectPath(page)}/invitations`, { email: newEmail(), role: 'VIEWER' });
    await page.reload();
    await page.getByRole('button', { name: 'API_KEY', exact: true }).click();
    await page.getByRole('button', { name: 'Mostrar versión 1' }).waitFor();
    await check('variables');
    await page.getByRole('button', { name: 'Nueva variable' }).click();
    await check('nueva variable');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Importar' }).click();
    await page.getByLabel('O pega el contenido').fill('API_KEY=2\nB=${X}\nB=1');
    await page.getByRole('button', { name: 'Revisar' }).click();
    await page.getByRole('alert').waitFor();
    await check('importar');
    await page.keyboard.press('Escape');
    for (const name of ['Comparar', 'Historial', 'Auditoría', 'Miembros', 'Ajustes']) {
      await page.getByRole('link', { name }).click();
      await page.getByRole('heading', { level: 1, name }).waitFor();
      await expect(page.getByText('Cargando…')).toHaveCount(0);
      await check(name);
    }
    await page.getByRole('link', { name: 'Ana' }).click();
    await page.getByRole('heading', { level: 1 }).waitFor();
    await check('cuenta');
    await page.getByRole('link', { name: 'Zenv' }).click();
    await page.getByRole('link', { name: /api-pagos/ }).waitFor();
    await check('proyectos');
  });
}
