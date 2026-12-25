// Picks one answer on a sheet of choices, the way a player does: press the plate, press the picture.
//   await choose(page, 'weather', 'snow')
export async function choose(page, id, value) {
  await page.locator(`#${id}Chip, #${id}Name`).click()
  await page.locator(`dialog.choice [data-value="${value}"]`).click()
  await page.locator('dialog.choice').waitFor({ state: 'detached' })
}
