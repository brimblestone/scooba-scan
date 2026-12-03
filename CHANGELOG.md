# Changelog

## 2.3.1 — 2026-12-03
A redesigned **How to use** page, in the app's own label look.
- Jump links to Scan, Find, Shelf check, Inventory and Tips stay in view while you read, and mark the section you opened.
- Each section has a drawn icon. Button names appear as small dark labels, like the buttons they name.
- Shelf check is five numbered steps, and the three export buttons are explained one by one.
- It now says where the **Batch** button is: on the start screen and at the top of the place list.
- Problems and tips are a tidier list. The wording is otherwise unchanged.

## 2.3.0 — 2026-12-02
**Export for SciShield**: a file for SciShield's spreadsheet import, with a different note on every bottle.
- New button on the batch screen. Choose what to write for each group: accepted moves, *Not found* (a note, or text you
  type) and *Correct* (a checked date). Bottles left unchanged are not in the file.
- One row for each bottle to change: Container ID, name, CAS, and the note. Building and room number are filled only
  for a move into another room.
- Tags that are not in the inventory are never written, and a move whose room cannot be split into building and room
  number is left out and reported.
- A file for uploading is refused if loaded as the inventory.
- **Export check file** stays as the record of the whole batch.

## 2.2.0 — 2026-12-01
**Export a check file**: only the places you checked, not the whole inventory.
- Each finished check joins a **batch**, kept on the phone until you start a new one. Checking a place again replaces
  its results.
- **Export check file** saves the batch as one CSV: wrong place (with your answer), not found, correct, and tags not in
  the inventory. A check file cannot be loaded as the inventory by mistake.
- The summary now reads Correct, Wrong place, Not found, Not in inventory.
- **Update SciShield** is now **Enter moves by hand**, and asks only for Specific Location Note, plus the room when it
  changes.
- A place recorded under Bench or Shelf and one with the same name in the note are now one place, named as written
  (a bench called "Pat Bench" no longer shows as "Bench Pat Bench"). Moves are always written as a note.
- Leaving a check you have not finished now asks first, and so does finishing one with nothing scanned.

## 2.1.0 — 2026-12-01
**Shelf check**: check a whole shelf against the inventory.
- Pick a place from the places your inventory names (searchable, with bottle counts), then scan along it. Bottles
  that belong there tick; the count of bottles still to find goes down.
- A bottle that belongs elsewhere stops the camera on a red screen with its proper place. **Put it back**, or
  **Move** it here in the inventory.
- **Finish** lists what was found, moved, put back, never scanned, and not in the inventory.
- **Update SciShield** lists the moves by place, with the Container IDs to paste into ChemTracker's Bulk Edit and the
  fields to fill in. The list is kept on the phone until you mark it saved, or load an export that already has it.
- The inventory now keeps location as its parts (room, bench, shelf, note). An inventory saved by an older version
  needs the export loaded again before Shelf check can use it.

## 2.0.0 — 2026-11-30
A shorter, redesigned interface that looks like a bottle label: white tags with black type, one deep green.
- **More camera view.** The latest read is a small label; swipe up (or tap "earlier reads") for older ones. The idle
  messages and mode explanation are gone; short notes appear only when something happens.
- **Find** moved to a green button beside the scan modes, and is also on the start screen.
- Live barcode fps, OCR time and inventory count are back at the top of the camera view.
- Start screen: Start camera, Find, Load CSV and Try demo, with a green note that everything stays on the phone and
  that each browser holds one inventory file.
- Found panel leads with the shelf location; "Keep looking" is now "Next".
- Settings are shorter, with tuning under "Advanced". The how-to page is cut to one short page.
- Emoji replaced by a drawn icon set. New app icon, link preview, demo page and screenshots.
- Scanning, matching, storage and privacy are unchanged.

## 1.7.0 — 2026-11-30
- Find: a printed CAS number must now be read twice, from two different pictures, before FOUND. Barcode tags still
  count at once.
- Fixed: a stray quotation mark in the inventory CSV could silently drop rows. A quote inside a field is now ordinary
  text, and a file with a quoted field that does not close properly is refused.
- The "barcode fps" and "OCR ms" readouts moved from the camera view into settings.
- Sharing the app's link now shows a title, description and picture. The README has screenshots of the demo.

## 1.6.1 — 2026-11-30
- Fixed: after an update, a phone could keep running old cached code, so new features such as abbreviation search did
  not work. Each release now loads its own scripts.

## 1.6.0 — 2026-11-30
Abbreviation search and a demo anyone can try.
- **Try the demo** on the start screen loads a made-up inventory (never saved, and offered only when none is loaded),
  with a page of matching barcodes (`demo.html`) to scan from a second screen or a printout.
- Find also matches a container ID that contains letters, typed in full.
- Find understands common abbreviations and nicknames (DBU, DIPEA, mCPBA, Pd(PPh3)4, XPhos…, about 340 chemicals),
  matched by CAS number, so it works whatever name the inventory file uses. An abbreviation with two meanings
  (TEA, DMP, DMA…) lists both and must be picked by tapping. Abbreviations also work with no inventory loaded.

## 1.5.2 — 2026-11-29
Security and storage fixes.
- Only the details the app shows (Container ID, CAS number, name, location, amount) are saved on the phone, not the
  whole CSV. An inventory saved by an earlier version is reduced the first time this version opens.
- If saving or clearing the inventory fails, the app now says so instead of reporting success.
- A Content-Security-Policy makes the browser block scripts and connections from any other site. The page script moved
  to `app.js` so inline scripts can be forbidden.

## 1.5.1 — 2026-11-29
Fixes for cases where scanning could point to the wrong bottle, or miss one.
- FOUND now shows the picture the match was read from, not the live camera, which may have moved to a neighbouring
  bottle while the text was being read. The banner asks you to check the printed label. Pictures taken before a search
  started, or before "Keep looking", can no longer match. The banner moved to the bottom and the sheet is put away
  while it shows, so the picture stays visible.
- A scanned barcode is taken for a lab tag only if it is zero-padded (9-11 digits) or exactly a Container ID of six or
  more characters, so short vendor and lot numbers are no longer identified as lab containers. Typed searches still
  ignore leading zeros.
- Chemicals without a CAS number can now be found, by their containers' tags.
- Searching a tag number now finds only that bottle, not every bottle of the same chemical.

## 1.5.0 — 2026-11-29
Getting ready for lab testing.
- A file that is not the inventory export is refused with the missing columns named, and the current inventory is kept.
- The start screen has a **Load inventory CSV** button and shows the container count, load date and file name, with a
  warning after 30 days. Clearing the inventory now asks first.
- The screen is kept awake while scanning, where the browser supports it.
- After switching apps or locking the phone, a frozen or lost camera is restarted. A **Restart camera** button appears
  if that fails.
- New one-page how-to guide (`help.html`), linked from the start screen and settings, including a label-check safety note.
- License notices for the bundled libraries are shipped with the app (`licenses.txt`).
- A clear "No data is sent to the cloud" statement on the start screen, in the how-to guide and at the top of the README.
- Fixed: a whole-number amount ending in zero, such as `500` in a spreadsheet-saved file, was shown as `5`.

## 1.4.0 — 2026-11-25
Scan modes: choose how much work the phone does.
- Three buttons at the bottom of the screen (your choice is remembered):
  - **⚡ Fast** reads tags only. No text reader is loaded at all, so it is the fastest and coolest mode, but a
    bottle without a tag is not read.
  - **⚖ Balanced** (default) reads tags first. One text reader runs only when no lab tag has been read for about a
    second and a half, so tags get the whole processor and untagged labels are still picked up.
  - **🔎 CAS** reads printed CAS text all the time with two readers, plus tags. Slowest, most thorough.
- Switching modes starts or stops the text readers on the spot (they are shut down to free memory when not needed).
- When searching in Fast mode, the "Looking for" card warns that a bottle with no tag will not be found.
- The "OCR … ms" chip shows a dash when no text reader is running. The old "CAS text reader" checkbox and
  "workers" setting are replaced by the modes.

## 1.3.0 — 2026-11-25
Faster tag scanning, with the same field of view.
- **Scanning starts the moment the camera does.** The CAS text reader used to load first, delaying tag scanning by
  seconds; it now loads in the background and joins in when ready.
- **Lab tag formats only by default** (Code 128, Code 39, ITF, Codabar, Code 93). On the test photos this is about 4x faster
  (59 ms -> 15 ms per 1920 px frame) with the same lab-tag recall. Vendor QR / Data Matrix codes are an opt-in setting
  ("Also read vendor QR / Data Matrix codes"), since they cost about 2.5x more and nothing uses them yet.
- **Full camera resolution, no downscaling.** Shrinking frames loses tags (1440 px read 5 of 8, 960 px read 1), so frames
  are decoded as the camera delivers them. The 4K camera setting is now a trial for reading smaller or farther tags.
- **Decoding follows the camera's frames** (requestVideoFrameCallback, never waiting more than 30 ms) instead of a
  tight loop that could decode the same picture twice.

## 1.2.0 — 2026-11-25
Celebration when Find reaches its goal.
- Enter the CAS you are looking for first; the start button then reads "Start scanning". Scan shelves; the moment a
  matching bottle is read, scanning stops and the camera freezes on it.
- Confetti burst, a pop-in "🎉 FOUND!" banner, a pulsing green glow and a short rising fanfare (plus a vibration
  on phones that allow it; iPhone does not). Reduced-motion phones skip the confetti and animations.
- "Keep looking" un-freezes the camera and resumes (skipping bottles already found); "Done" ends the search.

## 1.1.1 — 2026-11-25
Find mode fixes from phone testing.
- The tiny 🔍 icon is replaced by a full-width "Find a chemical — name or CAS" search bar under the stats. While you
  are searching it reads "Looking for: …"; tap it to change the target.
- A CAS typed **without hyphens** now works (`67641` finds 67-64-1). The iPhone number pad has no hyphen key. Spaces,
  dots and typographic dashes from iOS smart punctuation are accepted too, and partial CAS numbers still list every match.
- A valid CAS that is not in the inventory can still be searched for; a mistyped one explains that its check digit fails.

## 1.1.0 — 2026-11-25
Find mode.
- New 🔍 button: search the inventory by chemical name, CAS number (full or partial) or tag number, and pick what to
  look for. The page shows how many containers you have and where to try first.
- Scan until a matching bottle is seen: a tag whose inventory record has that CAS, or a CAS text read equal to the target.
  A big FOUND banner shows that container's tag, location and amount, plus where the other containers with that CAS are.
  It beeps, vibrates where the phone allows it (not on iPhone), and pauses scanning.
- "Keep looking" resumes and skips bottles already found; "Done" (or ✕) ends the search.
- You can pick a target before starting the camera. A CAS number can be typed even without an inventory loaded.

## 1.0.0 — 2026-11-25
First release.
- Full-screen camera with a bottom sheet showing the latest reads; settings behind a gear.
- Barcode tags (Code 128 and others) read from the whole frame with zxing-wasm, about 80 ms per frame.
- Load the lab's chemical-container CSV on the phone (kept in the browser, never uploaded): a tag read shows the
  chemical name, CAS, location and amount; "Not in inventory" and duplicate tag numbers are flagged.
- CAS text reader (Tesseract.js) as a backup for labels without a tag: checksum-validated, repairs dropped hyphens
  and look-alike characters, and shows how many containers hold that CAS and where.
- Add to Home Screen support for a no-toolbar view; build stamp and "Copy log" for test reports.
- Not included yet: Find mode, Bulk Add / CSV export, audit mode.

## Earlier builds (not tagged)
- 0.5.0 full-screen layout, 0.4.0 inventory lookup, 0.3.0 zxing-wasm (the old JS ZXing read 0 of 38 test photos),
  0.2.0 reticle crop / parallel OCR / blur filter, 0.1.0 scanner spike. Details in MILESTONE0.md.
