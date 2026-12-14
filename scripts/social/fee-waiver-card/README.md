# Fee waiver post card

Branded 1080x1350 image (LinkedIn portrait) for the daily fee waiver post.

![Example card](example.png)

1. Copy `example.json` and change the text. Fields:
   - `school` (required), `who` (who applies free; `<b>` allowed)
   - `big` (default `$0`; use e.g. `Waived` for automatic waivers, longer text shrinks), `bigSub` (default `to apply`)
   - `tag` (pill top right, default `Fee-free`), `country` (default `United States`)
   - `chips` (short facts), `deadline` (orange chip; leave out if none)
   - `url`, `note` (footer; put the .edu domain and check date in `note`)
2. Render:

   ```
   node scripts/social/fee-waiver-card/render.mjs my-post.json out/my-post.png
   ```

Needs Chromium for Playwright (`npx playwright install chromium`) and internet for the Outfit/Inter fonts.
Brand colours come from `src/app.css` (navy `#0f172a`, orange `#f97316`) and the logo from `static/abroaducate-new-icon1.png`.
Open `template.html` in a browser to tweak the design with sample text.
