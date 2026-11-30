// Generates the app icons in web/ from an inline SVG: a bottle label with a barcode and the green band.
// Run: node tools/make-icons.mjs
import sharp from 'sharp';
const bars = [[0,5],[9,3],[15,7],[26,3],[32,5],[41,3],[47,7],[58,3],[64,5],[73,3],[79,6]]; // [x, width], 85 wide
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" fill="#0d0d0d"/>
<rect x="14" y="20" width="100" height="88" rx="9" fill="#f7f6f1"/>
${bars.map(([x, w]) => `<rect x="${21.5 + x}" y="31" width="${w}" height="44" fill="#0d0d0d"/>`).join('')}
<path d="M14 83h100v16a9 9 0 0 1-9 9H23a9 9 0 0 1-9-9z" fill="#1d6b47"/></svg>`;
for (const [name, size] of [['icon-180.png', 180], ['icon-192.png', 192], ['icon-512.png', 512]]) {
  await sharp(Buffer.from(svg), { density: 72 * size / 128 }).resize(size, size).png().toFile(`web/${name}`);
}
console.log('icons written');
