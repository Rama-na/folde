/**
 * The icons a phone keeps and the picture a link shows in a chat. Drawn in Chromium from
 * the same font and colours as the site, and committed. Run `npm run images` after adding
 * a page or changing a figure; the static suite notices a page without one.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { BRAND } from "../lib/brand";
import { GUIDES } from "../lib/guides";
import { launchBrowser } from "./browser";

const font = readFileSync("app/fonts/Archivo.woff2").toString("base64");
const ticks = (count: number, gap: number, tall: number): string =>
  Array.from({ length: count }, (_, i) => `<i style="left:${i * gap}px;height:${i % 5 === 0 ? tall : i % 5 === 2 ? tall * 0.62 : tall * 0.4}px"></i>`).join("");

const card = (figure: string, line: string): string => `<!doctype html><style>
  @font-face { font-family: Archivo; src: url(data:font/woff2;base64,${font}); font-weight: 400 750; font-stretch: 75% 112%; }
  * { margin: 0; box-sizing: border-box; }
  body { width: 1200px; height: 630px; background: #ffd21f; color: #15130a; font-family: Archivo; position: relative; overflow: hidden; }
  .ticks { position: absolute; inset: 0 0 auto 0; height: 130px; }
  .ticks i { position: absolute; top: 0; width: 5px; background: #15130a; }
  .figure { position: absolute; left: 64px; bottom: 150px; right: 64px; font-size: ${Math.min(330, Math.floor(1900 / Math.max(figure.length, 1)))}px; font-weight: 750; font-stretch: 75%; letter-spacing: -.045em; line-height: .8; white-space: nowrap; }
  .line { position: absolute; left: 68px; bottom: 60px; font-size: 40px; font-weight: 600; letter-spacing: -.02em; }
  .name { position: absolute; right: 64px; bottom: 60px; font-size: 40px; font-weight: 750; font-stretch: 88%; letter-spacing: -.03em; }
</style><div class="ticks">${ticks(40, 31, 120)}</div><p class="figure">${figure}</p><p class="line">${line}</p><p class="name">${BRAND.name}</p>`;

async function main(): Promise<void> {
  mkdirSync("public/social", { recursive: true });
  mkdirSync("public/icons", { recursive: true });
  const icon = readFileSync("public/icon.svg", "utf8");
  // A phone cuts its own shape out of these two, so they run to the edges.
  const square = icon.replace(' rx="7"', "");
  const inset = square.replace(/(<rect[^>]*>)([\s\S]*)(<\/svg>)/, '$1<g transform="translate(5.1 5.1) scale(.68)">$2</g>$3');
  for (const [name, svg, size] of [["192", icon, 192], ["512", icon, 512], ["touch", square, 180], ["maskable", inset, 512]] as const) {
    await sharp(Buffer.from(svg), { density: 1200 }).resize(size, size).png({ palette: true }).toFile(`public/icons/${name}.png`);
  }
  const browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  const cards: [string, string, string][] = [
    ["home", "200 KB", "Photos and PDFs, under the limit"],
    ["guide", "20 to 50 KB", "What each exam form accepts"],
    ...GUIDES.map(({ slug, figure, heading }): [string, string, string] => [slug, figure, heading === figure ? "" : heading]),
  ];
  for (const [name, figure, line] of cards) {
    await page.setContent(card(figure, line));
    await page.evaluate(() => document.fonts.ready);
    writeFileSync(`public/social/${name}.png`, await sharp(await page.screenshot()).png({ palette: true, colours: 32 }).toBuffer());
  }
  await browser.close();
  console.log(`  ${cards.length} social images and 4 icons`);
}
void main();
