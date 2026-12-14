import { expect, test } from '@playwright/test'

test('Mehrfach-Code und einzelner Testlauf lassen sich unabhängig benennen', async ({ page }) => {
  let inviteName = 'Studie'
  let sessionName = null
  const caseSet = { id: 5, name: 'Fallset', positions: [0] }
  const sessionId = 'c71b39ea-c5f9-4627-8fa9-32446216c044'
  const invite = { id: 7, case_set_name: caseSet.name, access_code: 'TEST-CODE', language: 'de', active: true, sessions: 1, completed: 0 }
  const session = { id: sessionId, case_set_id: caseSet.id, case_set_name: caseSet.name, participant_code: 'P01', language: 'de', status: 'created', invite_id: invite.id, decided: 0, total: 1, case_seconds: null, raw_tlx: null }
  await page.route('**/api/auth/me', route => route.fulfill({ json: { username: 'admin', is_admin: true } }))
  await page.route('**/api/study/admin/case-sets', route => route.fulfill({ json: { items: [caseSet] } }))
  await page.route('**/api/study/admin/sessions', route => route.fulfill({ json: { items: [{ ...session, name: sessionName, invite_name: inviteName }] } }))
  await page.route('**/api/study/admin/invites', route => route.fulfill({ json: { items: [{ ...invite, name: inviteName }] } }))
  await page.route('**/api/study/admin/invites/7/name', route => {
    expect(route.request().method()).toBe('PUT')
    inviteName = route.request().postDataJSON().name
    return route.fulfill({ json: { ok: true } })
  })
  await page.route(`**/api/study/admin/sessions/${sessionId}/name`, route => {
    expect(route.request().method()).toBe('PUT')
    sessionName = route.request().postDataJSON().name
    return route.fulfill({ json: { ok: true } })
  })

  await page.goto('/#study-runs')
  const inviteRow = page.getByRole('row').filter({ hasText: invite.access_code })
  const sessionRow = page.getByRole('row').filter({ hasText: session.participant_code })
  await inviteRow.getByRole('button', { name: 'Umbenennen' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Neue Studie')
  await dialog.getByRole('button', { name: 'Speichern' }).click()
  await expect(inviteRow).toContainText('Neue Studie')
  await expect(sessionRow).toContainText('Neue Studie')

  await sessionRow.getByRole('button', { name: 'Umbenennen' }).click()
  await dialog.getByLabel('Name', { exact: true }).fill('Einzeltermin')
  await dialog.getByRole('button', { name: 'Speichern' }).click()
  await expect(sessionRow).toContainText('Einzeltermin')
  await expect(inviteRow).toContainText('Neue Studie')
})
