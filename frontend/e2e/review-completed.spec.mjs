import { expect, test } from '@playwright/test'

const run = { run_id: 'cf0a1cbe-a75e-4360-98ab-d203fac09077', name: 'Testlauf', model: 'Testmodell', completed: true, saved: 2, manual: 2 }
const rows = [
  { ...run, user_id: 1, username: 'Prüferin' },
  { ...run, user_id: 2, username: 'Prüfer' },
  { ...run, run_id: 'afb45177-b309-4efb-8aae-7b6f5562df22', user_id: 1, username: 'Prüferin', name: 'Anderer Lauf' },
]

async function openCompletedReviews(page, isAdmin) {
  await page.route('**/api/auth/me', route => route.fulfill({ json: { username: 'test', is_admin: isAdmin } }))
  await page.route('**/api/review-progress', route => route.fulfill({ json: { items: rows } }))
  await page.goto('/#review-completed')
  await expect(page.getByRole('row').filter({ hasText: run.name })).toHaveCount(2)
}

test('Administratoren löschen alle Einträge eines abgeschlossenen Prüf-Runs nach Bestätigung', async ({ page }) => {
  let deleteRequests = 0
  await page.route(`**/api/review/${run.run_id}`, route => {
    expect(route.request().method()).toBe('DELETE')
    deleteRequests += 1
    return deleteRequests === 1
      ? route.fulfill({ status: 500, json: { detail: 'Prüfung konnte nicht gelöscht werden.' } })
      : route.fulfill({ json: { ok: true } })
  })
  await openCompletedReviews(page, true)
  const deleteButton = page.getByRole('button', { name: 'Prüfung Testlauf löschen' })
  await expect(deleteButton).toHaveCount(1)

  page.once('dialog', dialog => dialog.dismiss())
  await deleteButton.click()
  expect(deleteRequests).toBe(0)

  page.once('dialog', dialog => dialog.accept())
  await deleteButton.click()
  await expect(page.getByRole('alert')).toHaveText('Prüfung konnte nicht gelöscht werden.')
  await expect(page.getByRole('row').filter({ hasText: run.name })).toHaveCount(2)

  page.once('dialog', dialog => dialog.accept())
  await deleteButton.click()
  await expect(page.getByRole('row').filter({ hasText: run.name })).toHaveCount(0)
  await expect(page.getByRole('row').filter({ hasText: 'Anderer Lauf' })).toBeVisible()
  expect(deleteRequests).toBe(2)
})

test('Nutzer ohne Adminrechte können abgeschlossene Prüf-Runs ansehen', async ({ page }) => {
  await openCompletedReviews(page, false)
  await expect(page.getByRole('button', { name: 'Ergebnisse' })).toHaveCount(rows.length)
  await expect(page.getByRole('button', { name: /löschen/ })).toHaveCount(0)
})
