import { launch } from './lib.mjs'
const dir = process.argv[2]
const browser = await launch()
for (const [w, h] of [[1280, 800], [390, 844]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } })
  await page.goto('http://127.0.0.1:4719/#lesen')
  const save = page.getByRole('button', { name: 'Speichern', exact: true })
  await save.waitFor()
  await page.screenshot({ path: `${dir}/lesen-${w}-vorher.png` })
  await save.click()
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${dir}/lesen-${w}-nachher.png` })
}
await browser.close()
