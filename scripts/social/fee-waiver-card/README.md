# Fee waiver post card

Image for the daily fee waiver post: a 1080x1080 square by default, or a 1080x1350 portrait.

![Example card](example.png)

1. Copy `example.json` and change the text. Fields:
   - `format`: `square` (default, 1080x1080) or `portrait` (1080x1350)
   - `branded`: unbranded by default; `true` shows the Abroaducate logo and name. Set `url` (e.g. `abroaducate.com`) to show it in the footer; leave `url` and `note` empty to drop the footer bar
   - `school` (required), `who` (who applies free; `<b>` allowed)
   - `big` (default `$0`; use e.g. `Waived` for automatic waivers, longer text shrinks), `bigSub` (default `to apply`)
   - `tag` (pill top right, default `Fee-free`), `country` (default `United States`)
   - `chips` (short facts), `deadline` (orange chip; leave out if none)
   - `url`, `note` (footer; put the .edu domain and check date in `note`)
2. Render:

   ```
   node scripts/social/fee-waiver-card/render.mjs my-post.json out/my-post.png
   ```

   Add `--width=350` to export a smaller copy. Don't post that one on LinkedIn: the feed shows images about 550px wide, and on phones at full screen width, so a 350px file gets stretched and looks blurry. A 1080 square appears at the same size on screen and stays sharp.

Needs Chromium for Playwright (`npx playwright install chromium`) and internet for the Outfit/Inter fonts.
Brand colours come from `src/app.css` (navy `#0f172a`, orange `#f97316`) and the logo from `static/abroaducate-new-icon1.png`.
Open `template.html` in a browser to tweak the design with sample text.
