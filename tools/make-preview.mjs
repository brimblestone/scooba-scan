// Draws web/preview.png, the picture shown when the app's link is shared (LinkedIn and others), with a demo barcode.
// Run by hand after a change: node tools/make-preview.mjs   (not part of the build: it uses this computer's fonts)
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { prepareZXingModule, writeBarcode } from 'zxing-wasm/writer';

prepareZXingModule({ overrides: { wasmBinary: readFileSync('node_modules/zxing-wasm/dist/writer/zxing_writer.wasm') } });
const { svg } = await writeBarcode('DEMO-0009', { format: 'Code128', scale: 4, addQuietZones: true, addHRT: false });
const [, w, h] = /<svg width="(\d+)" height="(\d+)"/.exec(svg);
const bars = /<g[\s\S]*<\/g>/.exec(svg)[0].replace(/ id="barcode"/, '');

const font = 'font-family="Segoe UI, Helvetica, Arial, sans-serif"';
const card = { x: 730, y: 150, w: 400, h: 330 };
const image = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
  <rect width="1200" height="630" fill="#0b0f14"/>
  <g ${font} fill="#e8eef6">
    <text x="80" y="190" font-size="84" font-weight="700">Scooba Scan</text>
    <text x="80" y="272" font-size="38">Find chemical bottles</text>
    <text x="80" y="322" font-size="38">with your phone camera</text>
    <text x="80" y="398" font-size="28" fill="#8a9bb0">Barcode tags and CAS numbers,</text>
    <text x="80" y="436" font-size="28" fill="#8a9bb0">matched against your lab’s inventory</text>
  </g>
  <rect x="80" y="486" width="520" height="66" rx="14" fill="#102a20" stroke="#3ddc97" stroke-width="3"/>
  <text x="340" y="529" ${font} font-size="29" font-weight="700" fill="#3ddc97" text-anchor="middle">No data is sent to the cloud</text>
  <rect x="${card.x}" y="${card.y}" width="${card.w}" height="${card.h}" rx="22" fill="#ffffff"/>
  <svg x="${card.x + 30}" y="${card.y + 40}" width="${card.w - 60}" height="170" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${bars}</svg>
  <g ${font} fill="#111111" text-anchor="middle">
    <text x="${card.x + card.w / 2}" y="${card.y + 250}" font-size="30" font-weight="700">DBU</text>
    <text x="${card.x + card.w / 2}" y="${card.y + 292}" font-size="24" fill="#555555">CAS 6674-22-2 · demo tag</text>
  </g>
  <g fill="none" stroke="#58a6ff" stroke-width="8" stroke-linecap="round">
    <path d="M700 170v-50h50"/><path d="M1160 170v-50h-50"/><path d="M700 460v50h50"/><path d="M1160 460v50h-50"/>
  </g>
</svg>`;
await sharp(Buffer.from(image)).png().toFile('web/preview.png');
console.log('web/preview.png written');
