// Writes web/licenses.txt: the notices for every third-party component the app ships to the browser.
// Usage: node tools/make-licenses.mjs   (also run by `npm run build`)
import { readFileSync, writeFileSync } from 'node:fs';

const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n').trim();
const version = (p) => JSON.parse(read(`node_modules/${p}/package.json`)).version;
const rule = '='.repeat(78);

const mit = (copyright) => `MIT License

${copyright}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

const bsdDisclaimer = `THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`;

const apache = read('node_modules/tesseract.js-core/LICENSE');

// [name, license, where it comes from, full text (null = the Apache 2.0 text printed once at the end)]
const parts = [
  [`zxing-wasm ${version('zxing-wasm')} (barcode reader)`, 'MIT', 'https://github.com/Sec-ant/zxing-wasm', read('node_modules/zxing-wasm/LICENSE')],
  ['zxing-cpp (compiled into zxing-wasm)', 'Apache-2.0', 'https://github.com/zxing-cpp/zxing-cpp', null],
  [`Tesseract.js ${version('tesseract.js')} (text reader)`, 'Apache-2.0', 'https://github.com/naptha/tesseract.js', null],
  [`tesseract.js-core ${version('tesseract.js-core')}`, 'Apache-2.0', 'https://github.com/naptha/tesseract.js-core', null],
  ['Tesseract OCR (compiled into tesseract.js-core)', 'Apache-2.0', 'https://github.com/tesseract-ocr/tesseract', null],
  ['English trained data (eng.traineddata)', 'Apache-2.0', 'https://github.com/tesseract-ocr/tessdata', null],
  ['Leptonica (compiled into tesseract.js-core)', 'BSD-2-Clause', 'https://github.com/DanBloomberg/leptonica', `Copyright (C) 2001-2020 Leptonica. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:
1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

${bsdDisclaimer}`],
  [`wasm-feature-detect ${version('wasm-feature-detect')}`, 'Apache-2.0', 'https://github.com/GoogleChromeLabs/wasm-feature-detect', null],
  [`idb-keyval ${version('idb-keyval')}`, 'Apache-2.0', 'https://github.com/jakearchibald/idb-keyval', null],
  [`bmp-js ${version('bmp-js')}`, 'MIT', 'https://github.com/shaozilee/bmp-js', read('node_modules/bmp-js/LICENSE')],
  [`is-url ${version('is-url')}`, 'MIT', 'https://github.com/segmentio/is-url', read('node_modules/is-url/LICENSE-MIT')],
  [`zlib.js ${version('zlibjs')}`, 'MIT', 'https://github.com/imaya/zlib.js', read('node_modules/zlibjs/LICENSE')],
  [`regenerator-runtime ${version('regenerator-runtime')}`, 'MIT', 'https://github.com/facebook/regenerator', read('node_modules/regenerator-runtime/LICENSE')],
  ['buffer', 'MIT', 'https://github.com/feross/buffer', mit('Copyright (c) Feross Aboukhadijeh, and other contributors.\nParts are based on node.js: Copyright Node.js contributors. All rights reserved.')],
  ['base64-js', 'MIT', 'https://github.com/beatgammit/base64-js', mit('Copyright (c) 2014 Jameson Little')],
  ['ieee754', 'BSD-3-Clause', 'https://github.com/feross/ieee754', `Copyright 2008 Fair Oaks Labs, Inc.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:
1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors
   may be used to endorse or promote products derived from this software without
   specific prior written permission.

${bsdDisclaimer}`],
];

const out = [
  'Scooba Scan: open-source licenses',
  '',
  'Scooba Scan itself:',
  '',
  read('LICENSE'),
  '',
  'It ships the third-party components below.',
  '',
  ...parts.map(([name, license, url]) => `- ${name}: ${license}, ${url}`),
  ...parts.filter((p) => p[3]).flatMap(([name, , , text]) => ['', rule, name, rule, '', text]),
  '', rule, 'Apache License 2.0, for the components marked Apache-2.0 above', rule, '', apache, '',
].join('\n');

writeFileSync('web/licenses.txt', out);
console.log(`Wrote web/licenses.txt (${parts.length} components)`);
