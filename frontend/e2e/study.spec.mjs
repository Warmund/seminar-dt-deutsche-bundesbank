import { execFileSync } from 'node:child_process'
import { expect, test } from '@playwright/test'

test('a participant opens an invitation and saves a study decision', async ({ page }) => {
  const code = execFileSync('python', ['e2e_seed.py'], {
    cwd: new URL('../../backend/', import.meta.url),
    encoding: 'utf8',
  }).trim()

  let preparations = 0
  await page.route('**/api/study/me/cases/1/prepared-text', route => {
    preparations++
    return route.fulfill({ json: {
      sources: { website: [{ kind: 'heading', text: 'Wir verkaufen Waren im Einzelhandel.' }] },
      fallback: true,
    } })
  })

  await page.goto(`/#study/?${new URLSearchParams({ code })}`)
  await expect(page.getByRole('textbox')).toHaveValue(code)
  await page.getByRole('button', { name: 'Weiter' }).click()
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Studie starten' }).click()

  await expect(page.getByRole('heading', { name: 'E2E-Beispielbetrieb' })).toBeVisible()
  await expect(page.getByText('Wir verkaufen Waren im Einzelhandel.')).toBeVisible()
  expect(preparations).toBe(0)
  await page.getByRole('tab', { name: 'Textfeld aufbereitet' }).click()
  await expect(page.getByRole('heading', { level: 4, name: 'Wir verkaufen Waren im Einzelhandel.' })).toBeVisible()
  await expect(page.getByText(/DeepSeek|Uni Mainz/)).toHaveCount(0)
  expect(preparations).toBe(1)
  await page.getByRole('radio', { name: 'Vorschlag bestätigen (G)' }).click()
  await page.getByRole('radiogroup', { name: 'Wie sicher sind Sie sich?' }).getByRole('radio', { name: '4', exact: true }).click()
  const rationale = page.getByLabel('Ihre Begründung', { exact: false })
  await rationale.fill('Der Betrieb verkauft Waren im Einzelhandel.')
  await page.getByRole('button', { name: 'Entscheidung speichern' }).click()
  await expect(page.getByText('Gespeichert', { exact: true })).toBeVisible()

  await page.reload()
  await expect(rationale).toHaveValue('Der Betrieb verkauft Waren im Einzelhandel.')
})

test('a participant does not see which model answered, also after reload', async ({ page }) => {
  const messages = []
  await page.route('**/api/study/me', route => route.fulfill({ json: {
    participant_code: 'P01', language: 'de', status: 'running', total: 1,
    cases: [{ rank: 1, name: 'Beispielbetrieb', decided: false }],
  } }))
  await page.route('**/api/study/me/events', route => route.fulfill({ json: { ok: true } }))
  await page.route('**/api/study/me/cases/1', route => route.fulfill({ json: {
    rank: 1, name: 'Beispielbetrieb', texts: {}, tags: {}, images: {}, clues: {},
    ai: { code: 'G', explanation: '', evidence: [], confidence: null },
    entry: { final_code: null, certainty: null, rationale: '', messages },
  } }))
  await page.route('**/api/study/me/cases/1/chat', route => {
    const reply = { question: route.request().postDataJSON().question, answer: 'Die Quelle nennt Einzelhandel.', fallback: 'quota' }
    messages.push(reply)
    return route.fulfill({ json: reply })
  })

  await page.goto('/#study/')
  await page.getByRole('textbox', { name: 'Ihre Frage' }).fill('Was spricht für die Zuordnung?')
  await page.getByRole('button', { name: 'Fragen', exact: true }).click()
  const answer = page.getByText('Die Quelle nennt Einzelhandel.')
  await expect(answer).toBeVisible()
  await expect(page.getByText(/DeepSeek|Fallback/)).toHaveCount(0)
  await page.reload()
  await expect(answer).toBeVisible()
  await expect(page.getByText(/DeepSeek|Fallback/)).toHaveCount(0)
})
