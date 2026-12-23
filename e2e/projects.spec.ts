import { expect, mailLink, newProject, signUp, test } from './helpers.ts';

test('crear un proyecto, invitar y eliminar', async ({ page, browser }) => {
  const guestContext = await browser.newContext({ ignoreHTTPSErrors: true, extraHTTPHeaders: { 'x-forwarded-for': '10.99.0.1' } });
  const guest = await guestContext.newPage();
  const guestEmail = await signUp(guest, 'Luis');
  await signUp(page);

  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.getByLabel('Nombre').fill('api-pagos');
  await page.getByRole('button', { name: 'Crear proyecto' }).click();
  await page.getByRole('link', { name: 'Miembros' }).click();
  await page.getByLabel('Correo de la persona').fill(guestEmail);
  await page.getByLabel('Rol de la invitación').selectOption('Developer');
  await page.getByRole('button', { name: 'Enviar invitación' }).click();
  await expect(page.getByRole('list', { name: 'Invitaciones pendientes' })).toContainText(guestEmail);

  await guest.goto(await mailLink(guestEmail, 'Invitación a un proyecto'));
  await guest.getByRole('button', { name: 'Aceptar invitación' }).click();
  await guest.getByRole('link', { name: 'Miembros' }).click();
  await expect(guest.getByRole('row', { name: /Luis/ })).toContainText('Developer');
  await expect(guest.getByLabel('Correo de la persona')).toHaveCount(0);
  await guest.getByRole('link', { name: 'Ajustes' }).click();
  await expect(guest.getByLabel('Nombre')).toBeDisabled();
  await guestContext.close();

  await page.reload();
  await page.getByRole('row', { name: /Luis/ }).getByRole('button', { name: 'Expulsar' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Expulsar' }).click();
  await expect(page.getByRole('row', { name: /Luis/ })).toHaveCount(0);

  await page.getByRole('link', { name: 'Ajustes' }).click();
  await page.getByRole('button', { name: 'Nuevo entorno' }).click();
  await page.getByRole('dialog').getByLabel('Nombre').fill('QA');
  await page.getByLabel('Protegido').check();
  await page.getByRole('button', { name: 'Guardar entorno' }).click();
  await expect(page.getByRole('list', { name: 'Entornos' }).getByRole('listitem').filter({ hasText: 'QA' })).toContainText('Protegido');
  await page.getByRole('button', { name: 'Eliminar proyecto' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Eliminar proyecto' })).toBeDisabled();
  await dialog.getByLabel(/Escribe/).fill('api-pagos');
  await dialog.getByRole('button', { name: 'Eliminar proyecto' }).click();
  await expect(page.getByText('Aún no tienes proyectos')).toBeVisible();
});

test('la pantalla de proyectos muestra los entornos y la actividad', async ({ page }) => {
  await newProject(page);
  await page.getByRole('button', { name: 'Nueva variable' }).click();
  await page.getByRole('dialog').getByLabel('Nombre').fill('API_KEY');
  await page.getByRole('dialog').getByLabel('Valor').fill('valor-marcador');
  await page.getByRole('button', { name: 'Crear variable' }).click();
  await expect(page.getByRole('button', { name: 'API_KEY', exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Zenv' }).click();
  await expect(page.getByRole('link', { name: 'Development 1 variable' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Actividad reciente' }).getByRole('listitem')).toHaveText(/Ana creó API_KEY.*api-pagos · Development/);
  await page.getByRole('link', { name: 'Staging Vacío · Añadir variables' }).click();
  await expect(page).toHaveTitle('Staging · Zenv');
  await expect(page.getByText('Este entorno aún no tiene variables')).toBeVisible();
});
