# Scooba Scan

A phone-camera web app for scanning chemical bottles hands-free. It identifies a bottle by its
**institution barcode tag** or by the **CAS number** printed on the label.

**Version 1.7.0.** Point the camera at a bottle: its tag is read in a fraction of a second and
looked up in your lab's inventory (name, CAS, location, amount). Labels without a tag fall back to reading the CAS number.
**Find mode** helps you locate a specific chemical on the shelf.

> ### 🔒 No data is sent to the cloud
> The app processes your camera images, scan results and inventory **on your device only**, and never uploads them.
> There is no server, account or analytics. See [Privacy](#privacy).

<p>
  <img src="media/scan.jpg" width="240" alt="A demo bottle's tag is scanned and its name, CAS number, location and amount appear">
  <img src="media/search.jpg" width="240" alt="Searching for DBU finds 1,8-diazabicyclo[5.4.0]undec-7-ene">
  <img src="media/found.jpg" width="240" alt="A green FOUND banner over the picture of the matching bottle">
</p>

<sub>The demo with made-up data. The bottles are drawings standing in for the camera view.</sub>

**Not built yet:** Bulk Add / CSV export and shelf audit. See [PLAN.md](PLAN.md) for
the roadmap, [CHANGELOG.md](CHANGELOG.md) for what changed, and [MILESTONE0.md](MILESTONE0.md) for measured speed and accuracy.

**Try it:** https://brimblestone.github.io/scooba-scan/ (iPhone Safari or Android Chrome, camera access required)

**New user?** Read the one-page [how-to guide](https://brimblestone.github.io/scooba-scan/help.html).

**No inventory? Try the demo:** open the [demo barcodes](https://brimblestone.github.io/scooba-scan/demo.html) on a
computer, open the app on your phone, tap **Try the demo** and scan them. The demo data is made up
([demo-inventory.csv](web/demo-inventory.csv) also shows the file format).

**Safety:** always check the printed label before using a chemical. The camera can misread text, and the inventory file
can be out of date.

## Privacy
Everything runs on your device. The camera feed is processed in the browser by
[zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (barcodes) and [Tesseract.js](https://github.com/naptha/tesseract.js) (text).
Nothing is uploaded and there is no backend or analytics.

- The app's own files are downloaded from GitHub Pages which, like any website host, can see your connection (IP address).
- Only the details the app shows (Container ID, CAS number, name, location, amount) are kept in this browser's storage,
  until you clear it. The file itself and its other columns are not saved.
- A Content-Security-Policy in the page tells the browser to block connections to any other site.
- **Copy log** only copies a text report to your clipboard. It goes nowhere unless you paste and send it.

## Scan modes
Three buttons at the bottom of the screen set how much work the phone does:
**⚡ Fast** (tags only, fastest and coolest, but cannot read a bottle without a tag),
**⚖ Balanced** (tags first; reads the printed CAS only when no tag is in view; the default) and
**🔎 CAS** (reads printed CAS text all the time plus tags; slowest, most thorough).
Your choice is remembered.

## Find a chemical
Tap the 🔍 button, type a chemical name, a common abbreviation (DBU, DIPEA, mCPBA…), CAS number or tag number, and pick
the match. Abbreviations are matched by CAS number from [a built-in list](src/abbrev.js). The page tells you how many
containers you have and where to look first. Then tap **Start scanning** and pan across the shelf: when a matching
bottle's tag is seen (or its printed CAS number has been read twice), scanning stops, the screen shows the picture that was read, and you get confetti, a fanfare and
a green FOUND banner with its location. **Keep looking** finds the next
container; **Done** ends the search. The inventory CSV is needed to search by name.
A tag-number search finds only that bottle; chemicals without a CAS are found by their tags. Check the printed label
before taking the bottle. Scanned barcodes count as lab tags only if they are zero-padded (for example `0000012345`)
or exactly a Container ID of six or more characters.

## Full-screen on your phone
The camera fills the screen and the latest reads appear in a sheet at the bottom (tap its header to see more;
the gear opens settings). For a true full-screen view with no browser toolbars, open the page in Safari and choose
**Share → Add to Home Screen**, then launch it from the new icon.

## Lab inventory
Tap **Load inventory CSV** and choose your lab's chemical-container export. It is read on the phone and kept in the
browser's local storage. It is never uploaded and is not part of this repository (CSV files are git-ignored).
Scanning a tag then shows the container's name, CAS and location. The file needs the columns `Chemical Name`, `CAS Number`
and `Container ID`; anything else is refused and the current inventory is kept. The start screen shows when the file was
loaded and warns after 30 days.

## Giving feedback during testing
The log lists the tag and CAS numbers you scanned, so send it privately, never in a public issue.
Tap **Copy log** on the page and paste it into your report, along with your phone model and the build
shown at the bottom of the page. Please do **not** share photos of labels that show institution tags.

## Development
```
npm install
npm test            # unit tests for CAS extraction + checksum
npm run harness     # OCR accuracy over test-data/private (needs your own photos + expected.json)
npm run serve       # local dev server (https for a phone on the same network, http://localhost:8080 on this machine)
npm run build       # builds docs/ for GitHub Pages
```
Test photos live in `test-data/private/` and are git-ignored.

## License
[MIT](LICENSE). Bundled libraries keep their own licenses: see
[the license notices](https://brimblestone.github.io/scooba-scan/licenses.txt) (`web/licenses.txt`).
