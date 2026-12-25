import { AxeBuilder } from '@axe-core/playwright';
import { expect, newEmail, test } from './helpers.ts';

const sizes = { móvil: { width: 375, height: 812 }, escritorio: { width: 1280, height: 800 } };

for (const [device, viewport] of Object.entries(sizes)) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`la demo se recorre sin cuenta y no deja cambiar nada (${device}, ${colorScheme})`, async ({ page, browserName }, info) => {
      test.skip(browserName !== 'chromium' && (device !== 'móvil' || colorScheme !== 'light'), 'Es lenta: los demás navegadores hacen un solo recorrido');
      test.slow();
      await page.setViewportSize(viewport);
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      const check = async (where: string) => {
        await expect(page.getByText('Cargando…')).toHaveCount(0);
        const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
        expect(violations.map((v) => `${where}: ${v.id} ${v.nodes.map((n) => n.html).join(' ')}`)).toEqual([]);
        expect(await page.evaluate<number>('document.documentElement.scrollWidth - innerWidth'), `${where} se sale de la pantalla`).toBeLessThanOrEqual(0);
        // En WebKit, la propia captura inyecta un estilo que la CSP rechaza.
        if (browserName !== 'webkit') await info.attach(where, { body: await page.screenshot(), contentType: 'image/png' });
      };

      await page.goto('/entrar');
      const enter = page.getByRole('button', { name: 'Ver demo' });
      await expect(enter).toBeInViewport();
      await check('entrar');
      await enter.click();
      await expect(page.getByRole('heading', { name: 'Proyectos' })).toBeVisible();
      await expect(page.getByText('Estás en la demo')).toBeVisible();
      await check('proyectos');

      await page.getByRole('link', { name: 'api-pagos', exact: true }).click();
      await page.getByRole('button', { name: 'Mostrar STRIPE_SECRET_KEY' }).click();
      await expect(page.getByText('clave-falsa-de-prueba-3')).toBeVisible();
      await page.getByRole('button', { name: 'Nueva variable' }).click();
      await page.getByRole('dialog').getByLabel('Nombre').fill('NUEVA');
      await page.getByRole('dialog').getByLabel('Valor').fill('x');
      await page.getByRole('button', { name: 'Crear variable' }).click();
      await expect(page.getByRole('alert')).toContainText('La demo es de solo lectura');
      await check('solo lectura');
      await page.keyboard.press('Escape');

      await page.getByLabel('Entorno').selectOption('Production');
      await page.getByRole('button', { name: 'Mostrar JWT_SECRET' }).click();
      await expect(page.getByRole('alert')).toContainText('la demo no tiene');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await check('protegido');

      for (const name of ['Comparar', 'Auditoría', 'Miembros']) {
        await page.getByRole('link', { name }).click();
        await page.getByRole('heading', { level: 1, name }).waitFor();
        await check(name);
      }
      await page.getByRole('link', { name: 'Demo', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Tu cuenta' })).toBeVisible();
      await expect(page.getByText('Esta sesión')).toHaveCount(1);
      await check('cuenta');
    });
  }
}

test('desde la demo se puede crear una cuenta, o salir', async ({ page }) => {
  await page.goto('/entrar');
  await page.getByRole('button', { name: 'Ver demo' }).click();
  await page.getByRole('link', { name: 'Crear una cuenta' }).click();
  await page.getByLabel('Nombre').fill('Ana');
  await page.getByLabel('Correo').fill(newEmail());
  await page.getByLabel('Contraseña').fill('una frase larga y segura');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByText('Revisa tu correo')).toBeVisible();
  await page.goto('/');
  await page.getByRole('button', { name: 'Salir' }).click();
  await expect(page.getByRole('button', { name: 'Ver demo' })).toBeVisible();
});
