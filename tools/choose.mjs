// Picks one answer on a sheet of choices, the way a player does: press the plate, press the picture.
//   await choose(page, 'weather', 'snow')
export async function choose(page, id, value) {
  // The published game before 1.6 still had plain lists. The speed comparison opens that one as well.
  if (await page.locator(`select#${id}`).isVisible()) {
    await page.locator(`select#${id}`).selectOption(value)
    return
  }
  await page.locator(`#${id}Chip, #${id}Name`).click()
  await page.locator(`dialog.choice [data-value="${value}"]`).click()
  await page.locator('dialog.choice').waitFor({ state: 'detached' })
}
