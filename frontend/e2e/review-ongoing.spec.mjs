import { expect, test } from '@playwright/test'

test('Die eigene Prüfzeile öffnet die Arbeitsliste, der Löschbutton bleibt separat', async ({ page }) => {
  const run = { run_id: 'cf0a1cbe-a75e-4360-98ab-d203fac09077', name: 'Laufende Prüfung', model: 'Testmodell', completed: false, saved: 1, manual: 2, variant: 'A' }
  await page.route('**/api/auth/me', route => route.fulfill({ json: { username: 'test', is_admin: true } }))
  await page.route('**/api/review-progress?include_new=true', route => route.fulfill({ json: { items: [
    { ...run, user_id: 1, username: 'test' },
    { ...run, user_id: 2, username: 'andere-person' },
  ] } }))
  let opened = 0
  await page.route(`**/api/review/${run.run_id}`, route => {
    expect(route.request().method()).toBe('GET')
    opened += 1
    return route.fulfill({ json: { name: run.name, model: run.model, settings: { variant: 'A', threshold: 0.8, thresholds: {} }, items: [] } })
  })
  await page.goto('/#review')

  await page.getByRole('row').filter({ hasText: 'andere-person' }).getByText('1 / 2').click()
  const ownRow = page.getByRole('row').filter({ has: page.getByRole('button', { name: run.name, exact: true }) })
  page.once('dialog', dialog => dialog.dismiss())
  await ownRow.getByRole('button', { name: /löschen/ }).click()

  await ownRow.getByText('1 / 2').click()
  await expect(page.getByText('Arbeitsliste', { exact: true })).toBeVisible()
  expect(opened).toBe(1)

  await ownRow.getByRole('button', { name: run.name, exact: true }).press('Enter')
  await expect.poll(() => opened).toBe(2)
})
