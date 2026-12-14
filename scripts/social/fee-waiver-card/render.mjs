// Render a fee waiver post card as a PNG.
// Square 1080x1080 by default; set "format": "portrait" for 1080x1350.
// Unbranded by default; set "branded": true and "url" to show the Abroaducate logo, name and site.
// Pass --width=N to export a smaller copy (e.g. --width=350); LinkedIn upscales small images, so they look soft.
//
//   node scripts/social/fee-waiver-card/render.mjs posts/wayne-state.json out/wayne-state.png
//
// The JSON holds the card text; see example.json for every field.
// Needs Playwright with Chromium (already a dev dependency: npx playwright install chromium).
import { chromium } from '@playwright/test';
import { readFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const widthArg = args.find((a) => a.startsWith('--width='));
const [input, output = 'fee-waiver-card.png'] = args.filter((a) => !a.startsWith('--'));
const outWidth = widthArg ? Number(widthArg.split('=')[1]) : 1080;
if (!input) {
	console.error('Usage: node render.mjs <card.json> [out.png]');
	process.exit(1);
}

const defaults = {
	format: 'square',
	branded: false,
	tag: 'Fee-free',
	country: 'United States',
	big: '$0',
	bigSub: 'to apply',
	chips: [],
	url: '',
	note: "Verified on the<br>school's own page"
};
const data = { ...defaults, ...JSON.parse(await readFile(input, 'utf8')) };
const logo = await readFile(resolve(here, '../../../static/abroaducate-new-icon1.png'));
data.logo = `data:image/png;base64,${logo.toString('base64')}`;

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch(proxy ? { proxy: { server: proxy } } : {});
const height = data.format === 'portrait' ? 1350 : 1080;
// Lay out at 1080 wide, then scale the screenshot to the requested width.
const page = await browser.newPage({ viewport: { width: 1080, height }, deviceScaleFactor: outWidth / 1080 });
await page.addInitScript(() => { window.__RENDERING__ = true; });
await page.goto(pathToFileURL(resolve(here, 'template.html')).href, { waitUntil: 'networkidle' });
await page.evaluate((d) => window.fill(d), data);
await page.evaluate(() => document.fonts.ready);
await mkdir(dirname(resolve(output)), { recursive: true });
await page.screenshot({ path: output, type: 'png' });
await browser.close();
console.log(`Saved ${output}`);
