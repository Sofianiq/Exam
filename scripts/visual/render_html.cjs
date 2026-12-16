// يحوّل صفحة HTML محلية إلى صورة JPEG (تستعمله أوراق المصغّرات): node render_html.cjs <html> <jpg> <العرض>
'use strict'
const { chromium } = require('playwright')
const [html, jpg, width] = process.argv.slice(2)
;(async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: Number(width) || 1800, height: 900 }, deviceScaleFactor: 1 })
  await page.goto('file://' + html)
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => [...document.images].every((i) => i.complete))
  await page.screenshot({ path: jpg, fullPage: true, type: 'jpeg', quality: 86 })
  await browser.close()
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
