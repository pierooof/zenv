import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, signUp, test } from './helpers.ts';

async function newProject(page: Page) {
  await signUp(page);
  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.getByLabel('Nombre').fill('api-pagos');
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  await expect(page.getByText('Este entorno aún no tiene variables')).toBeVisible();
}

async function addVariable(page: Page, name: string, value: string, sensitive = true) {
  await page.getByRole('button', { name: 'Nueva variable' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nombre').fill(name);
  await dialog.getByLabel('Valor').fill(value);
  if (!sensitive) await dialog.getByLabel('Sensible').uncheck();
  await dialog.getByRole('button', { name: 'Crear variable' }).click();
  await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
}

test('T-VAR-05: un secreto solo está en la página mientras se muestra', async ({ page }) => {
  await newProject(page);
  await addVariable(page, 'API_KEY', 'valor-marcador');
  await addVariable(page, 'LOG_LEVEL', 'debug', false);
  await expect(page.getByRole('row', { name: /LOG_LEVEL/ })).toContainText('debug');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Mostrar API_KEY' })).toBeVisible();
  expect(await page.content()).not.toContain('valor-marcador');

  await page.clock.install();
  await page.getByRole('button', { name: 'Mostrar API_KEY' }).click();
  await expect(page.getByText('valor-marcador')).toBeVisible();
  await page.clock.runFor(31_000);
  await expect(page.getByText('valor-marcador')).toHaveCount(0);
  expect(await page.content()).not.toContain('valor-marcador');
});

test('T-VAR-06: buscar por nombre y descripción, y usar la tabla con el teclado', async ({ page }) => {
  await newProject(page);
  await addVariable(page, 'AAA', 'secreto-buscado');
  await addVariable(page, 'BBB', 'x');
  await page.getByRole('button', { name: 'BBB', exact: true }).focus();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  const panel = page.getByRole('complementary');
  await panel.getByRole('button', { name: 'Editar' }).click();
  await panel.getByLabel('Descripción').fill('Pasarela de pago');
  await panel.getByLabel('Cambiar el valor').check();
  await panel.getByLabel('Nuevo valor').fill('uno\ndos');
  await panel.getByRole('button', { name: 'Guardar' }).click();
  await expect(panel.getByText('v2')).toBeVisible();
  await panel.getByRole('button', { name: 'Mostrar AAA' }).click();
  await expect(panel.getByText('uno\ndos')).toBeVisible();
  await panel.getByRole('button', { name: 'Mostrar versión 1' }).click();
  await expect(panel.getByText('secreto-buscado')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);

  await page.keyboard.press('/');
  await page.keyboard.type('pasarela');
  await expect(page.getByText('1 variable', { exact: true })).toBeVisible();
  await page.getByRole('searchbox').fill('uno');
  await expect(page.getByText('Ninguna variable coincide')).toBeVisible();
});

test('duplicar un entorno, comparar y eliminar', async ({ page }) => {
  await newProject(page);
  await addVariable(page, 'API_KEY', 'uno');
  await addVariable(page, 'SOLO_DEV', 'x');
  await page.getByRole('button', { name: 'Duplicar' }).click();
  await page.getByRole('combobox', { name: 'Destino' }).selectOption('Staging');
  await page.getByRole('dialog').getByRole('button', { name: 'Duplicar' }).click();
  await expect(page.getByText('2 creadas')).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar' }).click();

  await page.getByLabel('Entorno').selectOption('Staging');
  await page.getByRole('button', { name: 'SOLO_DEV', exact: true }).click();
  await page.getByRole('complementary').getByRole('button', { name: 'Eliminar' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Eliminar' }).click();
  await expect(page.getByText('1 variable', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Historial' }).click();
  await expect(page.getByRole('list', { name: 'Historial' }).getByRole('listitem').first()).toContainText('Ana eliminó SOLO_DEV');
  await page.getByRole('link', { name: 'Auditoría' }).click();
  await expect(page.getByRole('list', { name: 'Auditoría' })).toContainText('copió Development en Staging: 2 creadas');

  await page.getByRole('link', { name: 'Comparar' }).click();
  await expect(page.getByRole('row', { name: /API_KEY/ })).toContainText('Igual');
  await expect(page.getByRole('row', { name: /SOLO_DEV/ })).toContainText('Falta en Staging');
  await page.getByLabel('Solo diferencias').check();
  await expect(page.getByRole('row', { name: /API_KEY/ })).toHaveCount(0);
});

test('importar con errores, corregir, y exportar lo mismo', async ({ page }) => {
  await newProject(page);
  await page.getByRole('button', { name: 'Importar' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Archivo .env').setInputFiles({ name: '.env', mimeType: 'text/plain', buffer: Buffer.from('A=1\nA=2\n') });
  await dialog.getByRole('button', { name: 'Revisar' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Línea 2: el nombre está repetido (ya aparece en la línea 1)');
  await expect(dialog.getByRole('button', { name: 'Importar' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Volver' }).click();
  await dialog.getByLabel('O pega el contenido').fill("A=1\nB='dos palabras'\n");
  await dialog.getByRole('button', { name: 'Revisar' }).click();
  await dialog.getByRole('button', { name: 'Importar' }).click();
  await expect(dialog.getByText('2 creadas')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cerrar' }).click();

  await page.getByRole('button', { name: 'Exportar' }).click();
  const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Descargar' }).click()]);
  expect(file.suggestedFilename()).toBe('api-pagos.development.env');
  expect(readFileSync(await file.path(), 'utf8')).toBe("A=1\nB='dos palabras'\n");
});
