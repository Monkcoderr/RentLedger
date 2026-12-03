import { chromium } from 'playwright-core'
import { mkdir } from 'node:fs/promises'

const baseUrl = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5173'
const originalPin = process.env.E2E_PIN ?? '4826'
const temporaryPin = originalPin === '5937' ? '6842' : '5937'
const runId = Date.now().toString().slice(-6)
const landlordName = `E2E Owner ${runId}`
const upiId = `owner${runId}@bank`

function luminance(rgb) {
  const values = rgb.match(/[\d.]+/g)?.slice(0, 3).map(Number) ?? [0, 0, 0]
  const linear = values.map((value) => { const channel = value / 255; return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}
function contrastRatio(foreground, background) {
  const light = Math.max(luminance(foreground), luminance(background))
  const dark = Math.min(luminance(foreground), luminance(background))
  return (light + 0.05) / (dark + 0.05)
}
async function enterPin(page, pin, label) {
  for (const digit of pin) await page.getByRole('button', { name: digit, exact: true }).click()
  await page.getByRole('button', { name: label, exact: true }).click()
}
async function authenticate(page) {
  const welcome = page.getByRole('heading', { name: 'Welcome back', exact: true })
  const setup = page.getByRole('heading', { name: 'Create your PIN', exact: true })
  await Promise.race([welcome.waitFor(), setup.waitFor()])
  if (await setup.isVisible().catch(() => false)) {
    await enterPin(page, originalPin, 'Continue')
    await page.getByRole('heading', { name: 'Confirm your PIN', exact: true }).waitFor()
    await enterPin(page, originalPin, 'Save PIN')
  } else await enterPin(page, originalPin, 'Unlock')
}
async function layout(page) {
  return page.evaluate(() => ({ viewportWidth: innerWidth, scrollWidth: document.documentElement.scrollWidth, color: getComputedStyle(document.body).color, background: getComputedStyle(document.body).backgroundColor, theme: document.documentElement.dataset.theme ?? 'light' }))
}

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, acceptDownloads: true })
await context.addInitScript(() => { localStorage.setItem('flatledger-theme', 'light'); localStorage.setItem('flatledger-privacy-blur', 'false') })
const page = await context.newPage()
const consoleErrors = []
const pageErrors = []
const failedRequests = []
const badResponses = []
page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()) })
page.on('pageerror', (error) => pageErrors.push(error.message))
page.on('requestfailed', (request) => failedRequests.push(`${request.method()} ${request.url()}: ${request.failure()?.errorText}`))
page.on('response', (response) => { if (response.status() >= 400) badResponses.push(`${response.status()} ${response.url()}`) })

try {
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' })
  await authenticate(page)
  await page.getByRole('heading', { name: /^Hello,/ }).waitFor()

  const visited = []
  const routeChecks = [
    { label: 'Home', heading: /^Hello,/, path: '/' },
    { label: 'Flats', heading: 'Flats', path: '/flats' },
    { label: 'Billing', heading: 'Billing', path: '/billing' },
    { label: 'Payments', heading: 'Payments', path: '/payments' },
  ]
  let maxHorizontalOverflow = 0
  for (const route of routeChecks) {
    await page.getByRole('link', { name: route.label, exact: true }).click()
    await page.getByRole('heading', { name: route.heading, exact: typeof route.heading === 'string' }).waitFor()
    const state = await layout(page)
    maxHorizontalOverflow = Math.max(maxHorizontalOverflow, state.scrollWidth - state.viewportWidth)
    visited.push(new URL(page.url()).pathname)
  }

  await page.getByRole('button', { name: 'Open settings', exact: true }).click()
  await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor()
  await page.getByLabel('Landlord Name', { exact: true }).waitFor()
  await page.waitForTimeout(400)
  visited.push(new URL(page.url()).pathname)
  const lightLayout = await layout(page)

  await page.getByLabel('Default Electricity Rate', { exact: true }).fill('9.25')
  await page.getByLabel('UPI ID', { exact: true }).fill(upiId)
  await page.getByLabel('Landlord Name', { exact: true }).fill(landlordName)
  const formValues = {
    name: await page.getByLabel('Landlord Name', { exact: true }).inputValue(),
    rate: await page.getByLabel('Default Electricity Rate', { exact: true }).inputValue(),
    upi: await page.getByLabel('UPI ID', { exact: true }).inputValue(),
  }
  await page.getByRole('button', { name: 'Save Changes', exact: true }).click()
  await page.getByText('Settings saved', { exact: true }).waitFor()
  const savedSettings = await page.evaluate(async () => (await fetch('/api/settings')).json())
  if (savedSettings.landlord_name !== landlordName) throw new Error(`Settings name mismatch: form=${JSON.stringify(formValues)} server=${JSON.stringify(savedSettings)}`)

  const csvPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: /Export CSV Report/ }).click()
  const csvDownload = await csvPromise
  const jsonPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: /Download JSON Backup/ }).click()
  const jsonDownload = await jsonPromise

  await page.getByRole('button', { name: 'Change PIN', exact: true }).click()
  await page.getByLabel('Current PIN', { exact: true }).fill(originalPin)
  await page.getByLabel('New PIN', { exact: true }).fill(temporaryPin)
  await page.getByLabel('Confirm New PIN', { exact: true }).fill(temporaryPin)
  await page.getByRole('button', { name: 'Change PIN', exact: true }).last().click()
  await page.getByText('PIN changed. Other sessions were revoked.', { exact: true }).waitFor()
  await page.getByRole('heading', { name: 'Change PIN', exact: true }).waitFor({ state: 'hidden' })

  await page.getByRole('button', { name: 'Change PIN', exact: true }).click()
  await page.getByLabel('Current PIN', { exact: true }).fill(temporaryPin)
  await page.getByLabel('New PIN', { exact: true }).fill(originalPin)
  await page.getByLabel('Confirm New PIN', { exact: true }).fill(originalPin)
  await page.getByRole('button', { name: 'Change PIN', exact: true }).last().click()
  await page.getByText('PIN changed. Other sessions were revoked.', { exact: true }).waitFor()
  await page.getByRole('heading', { name: 'Change PIN', exact: true }).waitFor({ state: 'hidden' })

  await page.getByRole('button', { name: 'Dark', exact: true }).click()
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  await page.waitForTimeout(300)
  const darkLayout = await layout(page)
  maxHorizontalOverflow = Math.max(maxHorizontalOverflow, darkLayout.scrollWidth - darkLayout.viewportWidth)

  await page.getByRole('link', { name: 'Home', exact: true }).click()
  await page.getByRole('heading', { name: `Hello, ${landlordName}`, exact: true }).waitFor()
  const greetingUpdated = true
  await page.getByRole('button', { name: 'Open settings', exact: true }).click()
  await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor()

  await mkdir('test-artifacts', { recursive: true })
  await page.screenshot({ path: 'test-artifacts/phase6-settings-390x844.png' })

  const result = {
    viewport: { width: 390, height: 844 },
    visited,
    settings: { landlordName, upiId, defaultUnitRate: 9.25, greetingUpdated },
    downloads: { csv: csvDownload.suggestedFilename(), json: jsonDownload.suggestedFilename() },
    pinChangedAndRestored: true,
    light: { contrast: contrastRatio(lightLayout.color, lightLayout.background), horizontalOverflow: lightLayout.scrollWidth - lightLayout.viewportWidth },
    dark: { contrast: contrastRatio(darkLayout.color, darkLayout.background), horizontalOverflow: darkLayout.scrollWidth - darkLayout.viewportWidth },
    maxHorizontalOverflow,
    consoleErrors,
    pageErrors,
    failedRequests,
    badResponses,
  }
  const failures = []
  if (visited.join(',') !== '/,/flats,/billing,/payments,/settings') failures.push('Not all five routes were visited.')
  if (!csvDownload.suggestedFilename().endsWith('.csv') || !jsonDownload.suggestedFilename().endsWith('.json')) failures.push('CSV or JSON download was not created.')
  if (result.light.contrast < 4.5 || result.dark.contrast < 4.5) failures.push('Light or dark contrast was below 4.5:1.')
  if (maxHorizontalOverflow > 0) failures.push('Horizontal overflow was detected.')
  if (consoleErrors.length || pageErrors.length || failedRequests.length || badResponses.length) failures.push('Console, page, network, or HTTP errors were recorded.')
  console.log(JSON.stringify({ ...result, failures }, null, 2))
  if (failures.length) process.exitCode = 1
} finally {
  await browser.close()
}
