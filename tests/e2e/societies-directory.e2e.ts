import { expect, test } from '@playwright/test'

test.describe('societies directory', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test.beforeEach(async ({ page }) => {
    await page.goto('/societies', { waitUntil: 'networkidle' })
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Societies & affinity groups')
  })

  test('overview opens the first chapter and exposes the inline committee', async ({ page }) => {
    const start = page.getByRole('link', { name: 'Explore communities' })
    const first = page.locator('main section[aria-labelledby]').first()
    await expect(start).toHaveAttribute('href', `#${await first.getAttribute('id')}`)
    await start.click()
    await expect(first).toBeInViewport()
    const wie = page.getByRole('region', { name: 'Women in Engineering' })
    await expect(wie.getByRole('heading', { name: /^Execom/ })).toBeVisible()
    await expect(wie.locator('figcaption').filter({ hasText: 'Sneha Thomas' })).toContainText('Treasurer')
    await expect(wie.getByRole('link', { name: 'Full profile' })).toHaveAttribute('href', '/societies/wie')
  })

  test('rail tracks the chapter in view even when scrolling without a click', async ({ page }) => {
    const rail = page.getByRole('navigation', { name: 'Society index' })
    const overview = rail.getByRole('link', { name: 'Overview' })
    await expect(overview).toHaveAttribute('aria-current', 'location')
    await page.locator('#ras').evaluate(node => node.scrollIntoView({ behavior: 'instant' }))
    await expect(rail.getByRole('link', { name: 'Robotics & Automation' })).toHaveAttribute('aria-current', 'location')
    await expect(overview).not.toHaveAttribute('aria-current', 'location')
    await overview.click()
    await expect(overview).toHaveAttribute('aria-current', 'location')
  })

  test('keyboard navigation activates a chapter and updates its URL', async ({ page }) => {
    const rail = page.getByRole('navigation', { name: 'Society index' })
    const link = rail.getByRole('link', { name: 'Women in Engineering' })
    await link.focus()
    await expect(link).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/#wie$/)
    await expect(link).toHaveAttribute('aria-current', 'location')
    await expect(page.locator('#wie h2')).toBeInViewport()
  })

  test.describe('mobile', () => {
    test.use({ viewport: { width: 390, height: 844 } })

    test('index closes on Escape and navigates without horizontal overflow', async ({ page }) => {
      const picker = page.getByRole('button', { name: 'Societies', exact: true })
      const dialog = page.getByRole('dialog', { name: 'Societies' })
      await expect(page.getByRole('navigation', { name: 'Society index' })).toBeHidden()
      await picker.click()
      await expect(dialog).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
      await expect(picker).toBeFocused()
      await picker.click()
      await dialog.getByRole('link', { name: 'Robotics & Automation' }).click()
      await expect(dialog).toBeHidden()
      await expect(page).toHaveURL(/#ras$/)
      await expect(page.locator('#ras h2')).toBeInViewport()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
    })
  })
})
