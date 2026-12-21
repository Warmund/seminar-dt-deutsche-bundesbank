import { expect, test } from '@playwright/test'

test('Name und Beschreibung eines festgeschriebenen Fallsets bleiben bearbeitbar', async ({ page }) => {
  const run = { id: 'cf0a1cbe-a75e-4360-98ab-d203fac09077', name: 'Klassifikationslauf', model: 'Testmodell', done: 1, total: 1, owner: 'Admin' }
  let caseSet = {
    id: 1, name: 'Studie', note: 'Bisherige Beschreibung', run_id: run.id, run_name: run.name, model: run.model,
    positions: [0], threshold: 0.8, difficulty: {}, order_mode: 'balanced', intro: 'pretest', locked: true, sessions: 1,
  }
  await page.route('**/api/auth/me', route => route.fulfill({ json: { username: 'admin', is_admin: true } }))
  await page.route('**/api/study/admin/case-sets', route => route.fulfill({ json: { items: [caseSet] } }))
  await page.route('**/api/study/admin/runs', route => route.fulfill({ json: { items: [run] } }))
  await page.route(`**/api/study/admin/runs/${run.id}/candidates`, route => route.fulfill({ json: { items: [] } }))
  await page.route('**/api/study/admin/case-sets/1/details', route => {
    expect(route.request().method()).toBe('PUT')
    const details = route.request().postDataJSON()
    expect(details).toEqual({ name: 'Neue Studie', note: 'Neue Beschreibung' })
    caseSet = { ...caseSet, ...details }
    return route.fulfill({ json: caseSet })
  })

  await page.goto('/#study-sets')
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click()
  await expect(page.locator('#set-threshold')).toHaveValue('80')
  await expect(page.getByRole('combobox', { name: 'Klassifikationslauf' })).toBeDisabled()
  await expect(page.getByRole('combobox', { name: 'Reihenfolge der Fälle' })).toBeDisabled()
  await page.getByLabel('Name', { exact: true }).fill('Neue Studie')
  await page.getByLabel('Beschreibung', { exact: true }).fill('Neue Beschreibung')
  await page.getByRole('button', { name: 'Name und Beschreibung speichern' }).click()
  await expect(page.getByText('Neue Studie', { exact: true })).toBeVisible()
  await expect(page.getByText('Neue Beschreibung', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Neues Fallset' }).click()
  await expect(page.locator('#set-threshold')).toHaveValue('90')
})
