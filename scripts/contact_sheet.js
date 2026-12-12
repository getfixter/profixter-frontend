/* eslint-disable @typescript-eslint/no-require-imports -- a plain Node script, like the other scripts/ */
/* Tiles screenshots N to a sheet with their names: node scripts/contact_sheet.js <dir> <outDir> [perSheet] [prefixFilter] */
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const dir = process.argv[2];
const out = process.argv[3];
const per = Number(process.argv[4] || 3);
const filter = process.argv[5] || "";
fs.mkdirSync(out, { recursive: true });
(async () => {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".png") && f.startsWith(filter)).sort();
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: per * 410, height: 900 } });
  for (let i = 0; i < files.length; i += per) {
    const group = files.slice(i, i + per);
    const cells = group
      .map((f) => `<figure><figcaption>${f}</figcaption><img src="data:image/png;base64,${fs.readFileSync(path.join(dir, f)).toString("base64")}"></figure>`)
      .join("");
    await page.setContent(`<style>body{margin:0;display:flex;gap:10px;background:#888;font:12px sans-serif}figure{margin:0;width:400px}figcaption{color:#fff;padding:2px}img{width:400px;display:block}</style>${cells}`);
    await page.screenshot({ path: path.join(out, `sheet-${String(i / per + 1).padStart(2, "0")}.png`), fullPage: true });
  }
  await b.close();
  console.log(Math.ceil(files.length / per), "sheets");
})();
