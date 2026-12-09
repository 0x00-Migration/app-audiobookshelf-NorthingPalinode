import { randomUUID } from 'node:crypto'
import { test, expect } from 'acdev/test'

const samples = [process.env.ABS_FIXTURE_MP3, process.env.ABS_FIXTURE_MP3_2]

test('Complete the core workflow twice using one persistent profile', async ({ acde }) => {
  const openApp = async () => {
    try {
      return await acde.open('audiobookshelf', { timeout: 35000 })
    } catch (error) {
      // The installed desktop can acknowledge the open by publishing a window
      // even when its dev-control reply does not contain a window handle.
      const opened = acde.window('audiobookshelf')
      await opened.waitFor({ state: 'open', timeout: 35000 }).catch(() => { throw error })
      return opened
    }
  }
  const existing = acde.window('audiobookshelf')
  let app = await existing.isOpen() ? existing : await openApp()
  if (samples.some(s => !s) || samples[0] === samples[1]) throw new Error('Stage two distinct files and set ABS_FIXTURE_MP3 and ABS_FIXTURE_MP3_2.')
  const button = (name) => app.getByRole('button', { name, exact: true })
  const textbox = (name) => app.getByRole('textbox', { name, exact: true })
  const heading = (name) => app.getByRole('heading', { name, exact: true })
  const password = randomUUID() + '-9!'

  // Cold startup and administrator creation each navigate to a fresh document.
  const waitAcrossNavigation = async (locate) => {
    await expect.poll(async () => {
      app = acde.window('audiobookshelf')
      return locate().isVisible().catch(() => false)
    }, { timeout: 60000 }).toBe(true)
  }
  await waitAcrossNavigation(() => heading('Initial Server Setup'))
  await textbox('Password').fill(password)
  await textbox('Confirm Password').fill(password)
  await button('Submit').click()
  const signIn = async () => {
    await waitAcrossNavigation(() => textbox('Username'))
    await textbox('Username').fill('root')
    await textbox('Password').fill(password)
    await button('Submit').click()
  }
  await signIn()
  const libraryLink = () => app.getByRole('link', { name: /import_contacts\s+Library$/ })
  for (let round = 0; round < 2; round++) {
    const sample = samples[round]
    const fixtureTitle = ['Harbor Signal', 'Beacon Passage'][round]
    const libraryName = ['Audio Acceptance', 'Second Listening'][round]
    const revisedTitle = fixtureTitle + ' Revised'
    if (!round) {
      await waitAcrossNavigation(() => heading('Libraries'))
      await button('Add your first library').click()
    } else {
      await button('System Settings').click()
      await app.getByRole('link', {name:'Libraries',exact:true}).click()
      await button('Add Library').click()
    }
    await textbox('Library Name').fill(libraryName)
    await button('Create').click()
    if (round && !await button('Library: ' + libraryName).isVisible()) {
      await app.getByRole('button', {name:/^Library: /}).click()
      await app.getByRole('menuitem', {name:libraryName,exact:true}).click()
    }
    await expect(button('Library: ' + libraryName)).toBeVisible()

    await button('Upload Media').click()
    if (process.env.ABS_IMPORT_METHOD === 'picker') {
      await acde.chooseFiles([sample])
      await button('Choose files').click()
    } else {
      // The normal named-controls path, with the fixture staged in guest Downloads.
      await button('Import from Downloads').click()
      const file = () => button('Select ' + sample.split('/').pop())
      // Wait for the directory read and page forward when the fixture is not on page one.
      await waitAcrossNavigation(() => file().or(button('Next files')))
      while (!await file().isVisible() && await button('Next files').isVisible()) {
        await button('Next files').click()
      }
      // Keyboard activation follows the named control itself. On the Dec 8 public
      // guest pointer coordinates can target the preceding newly expanded row.
      await file().press('Enter')
    }
    await expect(textbox('Title')).toHaveValue(fixtureTitle)
    await button('Upload').click()
    await expect(app.getByText(/Successfully Uploaded/)).toBeVisible({ timeout: 15000 })

    await libraryLink().click()

    await app.getByRole('link', { name: fixtureTitle, exact: true }).click({ timeout: 30000 })
    await expect(heading(fixtureTitle)).toBeVisible()
    await expect(app.getByRole('link', { name: 'Fixture Author', exact: true })).toBeVisible()
    await button('Chapters (3)').click()
    await expect(app.getByRole('button', { name: /Play Across the bay at/ })).toBeVisible()
    await expect.poll(() => app.evaluate(`[...document.images].some((image) =>
      image.currentSrc.includes('/cover') && image.complete && image.naturalWidth > 0)`)).toBe(true)

    await button('Play audiobook').click()
    await expect(button('Pause')).toBeVisible({ timeout: 14000 })
    await button('Next Chapter').click()
    await expect(app.getByText('Across the bay', { exact: true }).last()).toBeVisible()
    await button('Close player').click()

    await button('Edit book metadata').click()
    await textbox('Title').fill(revisedTitle)
    const removeAuthor = app.getByRole('button', { name: /Remove Fixture Author/ })
    await expect(removeAuthor).toBeVisible()
    await removeAuthor.click()
    await textbox('Authors').fill('Avery Coast')
    await textbox('Authors').press('Enter')
    await button('Save & Close').click()
    await expect(heading(revisedTitle)).toBeVisible()
    await expect(app.getByRole('link', { name: 'Avery Coast', exact: true })).toBeVisible()
    await expect(app.getByRole('link', { name: 'Fixture Author', exact: true })).not.toBeVisible()

    const addToCollection = async (collectionName) => {
      await button('More').click()
      await app.getByRole('menuitem', { name: 'Collections', exact: true }).click()
      await textbox('New collection name').fill(collectionName)
      await button('Create').click()
      await expect(app.getByRole('link', { name: collectionName, exact: true })).toBeVisible()
      await app.getByRole('dialog').getByRole('button', { name: 'Close modal', exact: true }).click()
      await expect(heading('Add to Collection')).not.toBeVisible()
    }

    const firstCollection = 'Field Notes ' + (round + 1)
    await addToCollection(firstCollection)
    const itemPath = await app.evaluate('location.pathname')
    await expect(heading(revisedTitle)).toBeVisible()

    await button('Play audiobook').click()
    await expect(button('Pause')).toBeVisible({ timeout: 14000 })
    const mediaTime = () => app.evaluate("document.getElementById('audio-player')?.currentTime ?? -1")
    // Require several seconds of actual playback; a Play/Pause icon alone is not proof.
    await expect.poll(mediaTime, { timeout: 20000 }).toBeGreaterThan(22)
    const closedAt = await mediaTime()
    await app.close()
    await app.waitFor({ state: 'closed', timeout: 35000 })
    app = await openApp()
    // A login prompt is a failure here. Never repair a lost session by logging in again.
    const library = () => app.getByRole('link', { name: /import_contacts\s+Library$/ })
    await waitAcrossNavigation(() => library().or(textbox('Username')))
    if (await textbox('Username').isVisible()) throw new Error('Native reopen lost the signed-in session.')
    await library().click()
    await expect(button('Library: ' + libraryName)).toBeVisible()
    const savedBook = app.getByRole('link', { name: revisedTitle, exact: true })
    await savedBook.click({ timeout: 30000 })
    await expect(heading(revisedTitle)).toBeVisible()
    await expect(app.getByRole('link', { name: 'Avery Coast', exact: true })).toBeVisible()
    await expect(app.getByRole('link', { name: 'Fixture Author', exact: true })).not.toBeVisible()
    if (await app.evaluate('location.pathname') !== itemPath) {
      throw new Error('The reopened book should have the same item ID.')
    }
    await expect(button('Chapters (3)')).toBeVisible()
    await button('Play audiobook').click()
    await expect(button('Pause')).toBeVisible({ timeout: 14000 })
    const resumed = await app.evaluate("document.getElementById('audio-player').currentTime")
    if (resumed < closedAt - 2 || resumed > closedAt + 5) {
      throw new Error('Wrong resume position after native close: ' + resumed + ' vs ' + closedAt)
    }
    await button('Next Chapter').click()
    await expect(app.getByText('Landfall', { exact: true }).last()).toBeVisible()
    await button('Close player').click()

    await app.getByRole('link', { name: /Collections$/ }).click()
    await button(firstCollection).click()
    await app.getByRole('link', { name: revisedTitle, exact: true }).click()
    await expect(heading(revisedTitle)).toBeVisible()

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

    await app.close()
    await app.waitFor({ state: 'closed', timeout: 35000 })
    app = await openApp()
    await waitAcrossNavigation(() => library().or(textbox('Username')))
    if (await textbox('Username').isVisible()) throw new Error('Session lost after close.')
    await expect(button('Library: ' + libraryName)).toBeVisible()
    await app.getByRole('link', { name: /Collections$/ }).click()
    await button(firstCollection).click()
    await app.getByRole('link', { name: fixtureTitle, exact: true }).click()
    await expect(heading(fixtureTitle)).toBeVisible()
    if (await app.evaluate('location.pathname') !== itemPath) throw new Error('Unexpected item after metadata restoration.')
  }
})
