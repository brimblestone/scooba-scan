# Scooba Scan

A phone-camera web app for scanning chemical bottles hands-free. It identifies a bottle by its
**institution barcode tag** or by the **CAS number** printed on the label.

**Version 2.3.0.** Point the camera at a bottle: its tag is read in a fraction of a second and
looked up in your lab's inventory (name, CAS, location, amount). Labels without a tag fall back to reading the CAS number.
**Find** helps you locate a specific chemical on the shelf. **Shelf check** checks a whole shelf against the
inventory, exports the results as a file and lists the moves to enter in SciShield.

> ### No data is sent to the cloud
> The app processes your camera images, scan results and inventory **on your device only**, and never uploads them.
> There is no server, account or analytics. See [Privacy](#privacy).

<p>
  <img src="media/start.jpg" width="200" alt="Start screen: Start camera, Find, Load CSV and Try demo, above a green privacy note">
  <img src="media/scan.jpg" width="200" alt="A demo bottle's tag is scanned: its name, location, amount and CAS number appear on a label">
  <img src="media/search.jpg" width="200" alt="Searching for DBU finds 1,8-diazabicyclo[5.4.0]undec-7-ene">
  <img src="media/found.jpg" width="200" alt="A green Found panel with the shelf location, under the picture of the matching bottle">
</p>

<sub>The demo with made-up data. The bottles are drawings standing in for the camera view.</sub>

**Not built yet:** Bulk Add. See [PLAN.md](PLAN.md) for
the roadmap, [CHANGELOG.md](CHANGELOG.md) for what changed, and [MILESTONE0.md](MILESTONE0.md) for measured speed and accuracy.

**Try it:** https://brimblestone.github.io/scooba-scan/ (iPhone Safari or Android Chrome, camera access required)

**New user?** Read the one-page [how-to guide](https://brimblestone.github.io/scooba-scan/help.html).

**No inventory? Try the demo:** open the [demo barcodes](https://brimblestone.github.io/scooba-scan/demo.html) on a
computer, open the app on your phone, tap **Try demo** and scan them. The demo data is made up
([demo-inventory.csv](web/demo-inventory.csv) also shows the file format).

**Safety:** always check the printed label before using a chemical. The camera can misread text, and the inventory file
can be out of date.

## Privacy
Everything runs on your device. The camera feed is processed in the browser by
[zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (barcodes) and [Tesseract.js](https://github.com/naptha/tesseract.js) (text).
Nothing is uploaded and there is no backend or analytics.

- The app's own files are downloaded from GitHub Pages which, like any website host, can see your connection (IP address).
- Only the details the app shows (Container ID, CAS number, name, location, amount) are kept in this browser's storage,
  until you clear it. The file itself and its other columns are not saved. Shelf check also keeps its list of moves
  (Container ID, name, old and new place) until you mark them saved in SciShield, and the results of the checks in your
  current batch until you start a new one. Clearing the inventory does not clear these two.
- The check file leaves the phone only when you export it, to wherever you choose.
- A Content-Security-Policy in the page tells the browser to block connections to any other site.
- **Copy log** only copies a text report to your clipboard. It goes nowhere unless you paste and send it.

## Scan modes
Three buttons at the bottom set how much work the phone does: **Fast** (tags only; cannot read a bottle without a tag),
**Balanced** (tags first, printed CAS only when no tag is in view; the default) and **CAS** (reads text all the time
plus tags; slowest). Your choice is remembered. Live barcode and OCR speed shows at the top of the camera view.

## Find a chemical
Tap **Find**, type a chemical name, a common abbreviation (DBU, DIPEA, mCPBA…), CAS number or tag number, and pick the
match. Abbreviations are matched by CAS number from [a built-in list](src/abbrev.js). Then pan across the shelf: when a
matching bottle's tag is seen (or its printed CAS number has been read twice), scanning stops, the screen shows the
picture that was read and a green **Found** panel gives its location. **Next** looks for another container; **Done**
ends the search. The inventory CSV is needed to search by name.
A tag-number search finds only that bottle; chemicals without a CAS are found by their tags. Check the printed label
before taking the bottle. Scanned barcodes count as lab tags only if they are zero-padded (for example `0000012345`)
or exactly a Container ID of six or more characters.

## Shelf check
Tap **Shelf check** and pick a place: the list holds every place your inventory names, with its bottle count, and you
can search it (`Shelf B2`, `freezer`, a room number). A place is the container's *Specific Location Note* in its room, or
its Bench and Shelf when there is no note, so the same name in either column is one place; case and extra spaces are
ignored. A note ending in `(checked 2026-12-01)` is the same place without it, and a note starting `Not found
2026-12-01` is no place. Then scan along the shelf:

- A bottle the inventory puts there ticks, and the count at the bottom goes up.
- A bottle from somewhere else stops the camera on a **red screen** that shows where it goes. **Put it back** changes
  nothing. **Move to … in inventory** records the new place, on the phone at once and in a list for SciShield.
- A tag that is not in the inventory is noted, without stopping.

**Finish** shows what was correct, what was in the wrong place, and what the inventory lists there that was never
scanned, and adds the check to your **batch**. Checking a place again replaces its earlier results; leaving a check
without finishing keeps it out of the batch. Shelf check reads tags only, so the text reader is switched off while it
runs.

**Export check file** saves the whole batch as one CSV (`scooba-check-2026-12-01.csv`), shared from a phone or
downloaded on a computer. It has one row per bottle: *Result* (`Wrong place`, `Not found`, `Correct` or
`Not in inventory`), *Container ID*, name, CAS, amount, the place checked, the place the inventory had, your *Answer*
(`Move here` or `Put back`) and the date. A bottle found anywhere in the batch is not listed as not found. Don't save
over the file in a spreadsheet, which drops the leading zeros of Container IDs. **Start new batch** clears the results.

**Export for SciShield** makes a second CSV, for SciShield's *Import & Edit Chemicals by Spreadsheet* (a role your lab
must grant; the Import button is on the lab's Chemical Containers page). First choose what to write: accepted moves are
ticked, and each of *Not found* and *Correct* can be left unchanged or given a note (`Not found 2026-12-01, was Shelf B`,
`Shelf B (checked 2026-12-01)`, or text you type). The file has one row for each bottle to change, with *Container ID*,
*Chemical Name*, *CAS Number*, *Building Name* and *Room Number* (only for a move into another room, split at the last
" - " of the room name) and *Specific Location Note*. SciShield matches rows by Container ID, keeps its value for any blank
cell, and shows a preview before you press Finish. Nothing in the file is ever an ID that is not in your inventory. The
column names are in one place, `UPLOAD_HEADER` in [src/upload.js](src/upload.js): check them against the template that
SciShield's Import window offers. An ID that does not match an existing container is added as a **new** container, so
never save this file in a spreadsheet, which drops leading zeros.

**Enter moves by hand** groups the moves by place. For each place: copy the IDs, then in SciShield's ChemTracker open
**Bulk Edit**, paste them into *Container IDs*, Submit, Select All, **Edit selected containers**, fill in the fields
the app shows (*Specific Location Note*, and *Location (space)* if the room changes), check the count and save. Then
tap **Saved in SciShield** to take them off the list. Moves also drop off by themselves when you load a newer export
that already has them. Moves change only those two fields, so old Bench and Shelf values stay in SciShield; the note
takes precedence over them.

## Full-screen on your phone
The camera fills the screen. The latest read shows as a label above the buttons; swipe up for earlier ones. For a view
with no browser toolbars, open the page in Safari, choose **Share → Add to Home Screen**, and launch it from the icon.

## Lab inventory
Tap **Load CSV** and choose your lab's chemical-container export. It is read on the phone and kept in the
browser's local storage. It is never uploaded and is not part of this repository (CSV files are git-ignored).
Scanning a tag then shows the container's name, CAS and location. The file needs the columns `Chemical Name`, `CAS Number`
and `Container ID`; anything else is refused and the current inventory is kept. The start screen shows when the file was
loaded and warns after 30 days.

## Reporting a problem
The log lists the tag and CAS numbers you scanned, so send it privately, never in a public issue.
Open settings, tap **Copy log** and paste it into your report, along with your phone model and the build
shown at the bottom of settings. Please do **not** share photos of labels that show institution tags.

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
