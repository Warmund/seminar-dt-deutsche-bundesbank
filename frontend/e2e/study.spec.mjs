import { execFileSync } from 'node:child_process'
import { expect, test } from '@playwright/test'

test('a participant opens an invitation and saves a study decision', async ({ page }) => {
  const code = execFileSync('python', ['e2e_seed.py'], {
    cwd: new URL('../../backend/', import.meta.url),
    encoding: 'utf8',
  }).trim()

  await page.goto(`/#study/?${new URLSearchParams({ code })}`)
  await expect(page.getByRole('textbox')).toHaveValue(code)
  await page.getByRole('button', { name: 'Weiter' }).click()
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Studie starten' }).click()

  await expect(page.getByRole('heading', { name: 'E2E-Beispielbetrieb' })).toBeVisible()
  await page.getByRole('radio', { name: 'Vorschlag bestätigen (G)' }).click()
  await page.getByRole('radiogroup', { name: 'Wie sicher sind Sie sich?' }).getByRole('radio', { name: '4', exact: true }).click()
  const rationale = page.getByLabel('Ihre Begründung', { exact: false })
  await rationale.fill('Der Betrieb verkauft Waren im Einzelhandel.')
  await page.getByRole('button', { name: 'Entscheidung speichern' }).click()
  await expect(page.getByText('Gespeichert', { exact: true })).toBeVisible()

  await page.reload()
  await expect(rationale).toHaveValue('Der Betrieb verkauft Waren im Einzelhandel.')
})
