import { execFileSync } from 'node:child_process'
import { expect, test } from '@playwright/test'

test('a participant opens an invitation and saves a study decision', async ({ page }) => {
  const code = execFileSync('python', ['e2e_seed.py'], {
    cwd: new URL('../../backend/', import.meta.url),
    encoding: 'utf8',
  }).trim()

  let preparations = 0
  page.on('request', request => { if (request.url().endsWith('/prepared-text')) preparations++ })

  await page.goto(`/#study/?${new URLSearchParams({ code })}`)
  await expect(page.getByRole('textbox')).toHaveValue(code)
  await page.getByRole('button', { name: 'Weiter' }).click()
  await expect(page.getByText('Willkommen zur Nutzerstudie')).toBeVisible()
  await expect(page.getByText('Insgesamt dauert die Teilnahme etwa 45 bis 60 Minuten.')).toBeVisible()
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Studie starten' }).click()

  await expect(page.getByRole('heading', { name: 'E2E-Beispielbetrieb' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Webinhalte', selected: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: /Texte|Textfeld aufbereitet/ })).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 4, name: 'Wir verkaufen Waren im Einzelhandel.', exact: true })).toBeVisible()
  await expect(page.getByText(/DeepSeek|Uni Mainz/)).toHaveCount(0)
  await expect(page.getByText('Stellen Sie hier Ihre Frage an die KI.')).toBeVisible()
  expect(preparations).toBe(0)
  await page.getByRole('radio', { name: 'Vorschlag bestätigen (G)' }).click()
  await page.getByRole('radiogroup', { name: 'Wie sicher sind Sie sich?' }).getByRole('radio', { name: '4', exact: true }).click()
  const rationale = page.getByLabel('Ihre Begründung', { exact: false })
  await rationale.fill('Der Betrieb verkauft Waren im Einzelhandel.')
  const save = page.getByRole('button', { name: 'Entscheidung speichern' })
  await expect(save).toBeDisabled()
  await page.getByRole('checkbox', { name: 'Webinhalte' }).check()
  await page.getByRole('checkbox', { name: 'Keine davon' }).check()
  await expect(page.getByRole('checkbox', { name: 'Webinhalte' })).not.toBeChecked()
  await page.getByRole('checkbox', { name: 'Webinhalte' }).check()
  await expect(page.getByRole('checkbox', { name: 'Keine davon' })).not.toBeChecked()
  await save.click()
  await expect(page.getByText('Alle Fälle sind entschieden.')).toBeVisible()

  await page.reload()
  await expect(page.getByText('Alle Fälle sind entschieden.')).toBeVisible()
  await expect(rationale).toHaveCount(0)
  await page.getByRole('button', { name: 'Fälle abschließen' }).click()
  await expect(page.getByRole('heading', { name: 'Fragebogen', exact: true })).toBeVisible()
})

async function mockStudy(page, tags, messages = []) {
  await page.route('**/api/study/me', route => route.fulfill({ json: {
    participant_code: 'P01', language: 'de', status: 'running', total: 1,
    cases: [{ rank: 1, name: 'Beispielbetrieb', decided: false }],
  } }))
  await page.route('**/api/study/me/events', route => route.fulfill({ json: { ok: true } }))
  await page.route('**/api/study/me/cases/1', route => route.fulfill({ json: {
    rank: 1, name: 'Beispielbetrieb', sources: {}, tags, images: {}, clues: {},
    ai: { code: 'G', explanation: '', evidence: [], confidence: null },
    entry: { final_code: null, certainty: null, rationale: '', messages },
  } }))
}

test('Workshop-Teilnehmende sehen den Workshop-Text', async ({ page }) => {
  await page.route('**/api/study/me', route => route.fulfill({ json: {
    participant_code: 'P01', language: 'de', status: 'created', intro: 'workshop', total: 8, cases: [],
  } }))
  await page.goto('/#study/')
  await expect(page.getByText('Bei technischen Problemen hilft Ihnen das Teammitglied neben Ihnen.', { exact: false })).toBeVisible()
  await expect(page.getByText(/03\.01\.2027|Fachwissen|Seminarforum/)).toHaveCount(0)
})

test('Bei Wiederaufnahme bleiben gespeicherte Fälle gesperrt', async ({ page }) => {
  await mockStudy(page, {})
  await page.route('**/api/study/me', route => route.fulfill({ json: {
    participant_code: 'P01', language: 'de', status: 'running', total: 2,
    cases: [{ rank: 1, name: 'Beispielbetrieb', decided: false }, { rank: 2, name: 'Erledigt', decided: true }],
  } }))
  await page.goto('/#study/')
  const navigation = page.getByRole('navigation', { name: 'Fälle' })
  await expect(navigation.getByRole('button', { name: /2/ })).toBeDisabled()
  await expect(navigation.getByRole('button', { name: '1' })).toBeEnabled()
  await expect(page.getByText('Nach dem Speichern können Sie diesen Fall nicht erneut öffnen oder ändern.')).toBeVisible()
})

test('Ortsangaben übersetzen Merkmale und bündeln Adressen ohne Webseiten', async ({ page }) => {
  await mockStudy(page, {
    'addr:city': 'Frankfurt', 'addr:postcode': '60311', 'addr:street': 'Markt', 'addr:housenumber': '2a',
    'addr:country': 'DE', name: 'Museum_Café', craft: 'metal_construction', leisure: 'fitness_centre',
    website: 'https://example.org', 'contact:website': 'https://example.com',
  })
  await page.goto('/#study/')
  await page.getByRole('tab', { name: 'Ortsangaben aus OSM' }).click()
  const panel = page.getByRole('tabpanel')
  await expect(panel.getByText(/OpenStreetMap/)).toBeVisible()
  for (const row of ['Straße Markt 2a', 'Ort 60311 Frankfurt', 'Land Deutschland', 'Name Museum_Café', 'Handwerk Metallbau', 'Freizeit Fitnessstudio']) {
    await expect(panel.getByRole('row', { name: row, exact: true })).toBeVisible()
  }
  await expect(panel.getByRole('row')).toHaveCount(6)
})

test('Eine Webseite allein ergibt keine Ortsangaben', async ({ page }) => {
  await mockStudy(page, { website: 'https://example.org' })
  await page.goto('/#study/')
  await page.getByRole('tab', { name: 'Ortsangaben aus OSM' }).click()
  await expect(page.getByText('Keine Ortsangaben vorhanden.')).toBeVisible()
})

test('a participant does not see which model answered, also after reload', async ({ page }) => {
  const messages = []
  await mockStudy(page, {}, messages)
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
