import { randomUUID } from 'node:crypto'
import { test, expect } from 'acdev/test'

const sample = process.env.ABS_FIXTURE_MP3
const fixtureTitle = 'Harbor Signal'

for (const round of [1, 2]) {
  test('Core flow in a fresh profile, round ' + round, async ({ app, acde }) => {
    if (!sample) throw new Error('Set ABS_FIXTURE_MP3 to the generated Harbor Signal.mp3 fixture.')
    const button = (name) => app.getByRole('button', { name, exact: true })
    const textbox = (name) => app.getByRole('textbox', { name, exact: true })
    const heading = (name) => app.getByRole('heading', { name, exact: true })
    const password = randomUUID() + '-9!'
    const libraryName = 'Audio Acceptance ' + round
    const collectionName = 'Field Notes ' + round

    // Cold startup and administrator creation each navigate to a fresh document.
    const waitAcrossNavigation = async (locator) => {
      await expect.poll(() => locator.isVisible().catch(() => false), { timeout: 60000 }).toBe(true)
    }
    await waitAcrossNavigation(heading('Initial Server Setup'))
    await textbox('Password').fill(password)
    await textbox('Confirm Password').fill(password)
    await button('Submit').click()
    const signIn = async () => {
      await waitAcrossNavigation(textbox('Username'))
      await textbox('Username').fill('root')
      await textbox('Password').fill(password)
      await button('Submit').click()
    }
    await signIn()
    const libraryLink = app.getByRole('link', { name: /import_contacts\s+Library$/ })

    await expect(heading('Libraries')).toBeVisible()
    await button('Add your first library').click()
    await textbox('Library Name').fill(libraryName)
    await button('Create').click()
    await expect(button('Library: ' + libraryName)).toBeVisible()

    await button('Upload Media').click()
    await acde.chooseFiles([sample])
    await button('Choose files').click()
    await expect(textbox('Title')).toHaveValue(fixtureTitle)
    await button('Upload').click()
    await expect(app.getByText(/Successfully Uploaded/)).toBeVisible({ timeout: 15000 })

    await libraryLink.click()
    await app.getByRole('link', { name: fixtureTitle, exact: true }).click({ timeout: 30000 })
    await expect(heading(fixtureTitle)).toBeVisible()
    await expect(app.getByRole('link', { name: 'Fixture Author', exact: true })).toBeVisible()
    await button('Chapters (3)').click()
    await expect(app.getByRole('button', { name: /Play Across the bay at/ })).toBeVisible()
    await expect.poll(() => app.evaluate(`[...document.images].some((image) =>
      image.currentSrc.includes('/cover') && image.complete && image.naturalWidth > 0)`)).toBe(true)

    await button('Play').last().click()
    await expect(button('Pause')).toBeVisible({ timeout: 14000 })
    await button('Next Chapter').click()
    await expect(app.getByText('Across the bay', { exact: true }).last()).toBeVisible()
    await button('Close player').click()
    await app.reload()
    await waitAcrossNavigation(app.getByRole('link', { name: /import_contacts\s+Library$/ }).or(textbox('Username')))
    if (await textbox('Username').isVisible()) await signIn()
    await libraryLink.click()
    await app.getByRole('link', { name: fixtureTitle, exact: true }).click({ timeout: 30000 })
    await expect(heading(fixtureTitle)).toBeVisible()
    await button('Play').last().click()
    await expect(button('Pause')).toBeVisible({ timeout: 14000 })
    const resumed = await app.evaluate("document.getElementById('audio-player').currentTime")
    if (!(resumed >= 17 && resumed < 30)) throw new Error('Playback did not resume near chapter two: ' + resumed)
    await button('Close player').click()

    await button('Edit').last().click()
    await textbox('Title').fill('Harbor Signal Revised')
    const removeAuthor = app.getByRole('button', { name: /Remove Fixture Author/ })
    if (await removeAuthor.isVisible()) await removeAuthor.click()
    await textbox('Authors').fill('Avery Coast')
    await textbox('Authors').press('Enter')
    await button('Save & Close').click()
    await expect(heading('Harbor Signal Revised')).toBeVisible()
    await expect(app.getByRole('link', { name: 'Avery Coast', exact: true })).toBeVisible()

    if (round === 2) {
      await button('Book tools').click()
      await button('Check audio integrity').click()
      await expect(app.getByText('1 of 1 tracks decoded.', { exact: true })).toBeVisible()
      await button('Find identical audio').click()
      await expect(app.getByText('No identical audio found in this library.', { exact: true })).toBeVisible()
      await button('Generate listening plan').click()
      await expect(app.getByRole('region', { name: 'Listening plan results' })).toBeVisible()
      await button('View metadata history').click()
      await button('Review version 1 for restore').click()
      await button('Restore title and authors').click()
      await expect(heading(fixtureTitle)).toBeVisible()
      await expect(app.getByRole('link', { name: 'Fixture Author', exact: true })).toBeVisible()
      await button('Book tools').click()
    }

    await button('More').click()
    await app.getByRole('menuitem', { name: 'Collections', exact: true }).click()
    await textbox('New collection name').fill(collectionName)
    await button('Create').click()
    await expect(app.getByRole('link', { name: collectionName, exact: true })).toBeVisible()
  })
}
