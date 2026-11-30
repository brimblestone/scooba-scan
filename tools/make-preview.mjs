// Draws web/preview.png, the picture shown when the app's link is shared (LinkedIn and others): a bottle label with a
// demo barcode. Run by hand after a change: node tools/make-preview.mjs   (not part of the build: it uses this
// computer's fonts)
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { prepareZXingModule, writeBarcode } from 'zxing-wasm/writer';

prepareZXingModule({ overrides: { wasmBinary: readFileSync('node_modules/zxing-wasm/dist/writer/zxing_writer.wasm') } });
const { svg } = await writeBarcode('DEMO-0009', { format: 'Code128', scale: 4, addQuietZones: true, addHRT: false });
const [, w, h] = /<svg width="(\d+)" height="(\d+)"/.exec(svg);
const bars = /<g[\s\S]*<\/g>/.exec(svg)[0].replace(/ id="barcode"/, '');

const font = 'font-family="Segoe UI, Helvetica, Arial, sans-serif"';
const mono = 'font-family="Consolas, Menlo, monospace"';
const image = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
  <rect width="1200" height="630" fill="#0d0d0d"/>
  <g ${font} fill="#f7f6f1">
    <text x="72" y="232" font-size="92" font-weight="700" letter-spacing="-2">Scooba Scan</text>
    <text x="74" y="298" font-size="40" fill="#aaa69c">Find the bottle.</text>
  </g>
  <rect x="72" y="362" width="486" height="112" rx="10" fill="#1d6b47"/>
  <g ${font} fill="#f7f6f1" font-size="30">
    <text x="102" y="408" font-weight="700">Stays on your phone</text>
    <text x="102" y="448">No cloud, no account</text>
  </g>
  <rect x="652" y="96" width="476" height="438" rx="14" fill="#f7f6f1"/>
  <g ${font} fill="#0d0d0d">
    <text x="684" y="164" font-size="48" font-weight="700">DBU</text>
    <text ${mono} x="1096" y="162" font-size="28" text-anchor="end">6674-22-2</text>
    <text x="684" y="204" font-size="26">Demo Lab · bench B · shelf 3</text>
  </g>
  <svg x="680" y="232" width="420" height="168" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${bars}</svg>
  <text ${mono} x="890" y="428" font-size="26" fill="#0d0d0d" text-anchor="middle">DEMO-0009</text>
  <path d="M652 452h476v68a14 14 0 0 1-14 14H666a14 14 0 0 1-14-14z" fill="#1d6b47"/>
  <text ${font} x="684" y="509" font-size="42" font-weight="800" fill="#f7f6f1">Found</text>
</svg>`;
await sharp(Buffer.from(image)).png().toFile('web/preview.png');
console.log('web/preview.png written');
