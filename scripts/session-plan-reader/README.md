# Session plan reader

Turns one of the Technical Director's weekly session-plan PDFs into plan data for footballmgr.au (`footballmgr-session-plan` v1, §4 of `claude/session-plans-brief.md`), without retyping a word. Written 8 Dec 2026 for Cycle 1 · Weeks 1 to 5.

It needs Python 3 with `pdfplumber`, and `pdftotext` (poppler) for the check.

## Adding the next plan

1. Put the PDF in a folder of its own.
2. Add an entry to `specs.json` with only `"year"` and `"file"` (the PDF's name), under a key such as `week6`.
3. `python3 -I build_plan.py <plan.pdf> specs.json <out.json> week6`. It stops and lists each block's organisation items.
4. Write one letter per item into `"setup"` for each block (`s1b1` is Session 1, block 1): `A` area, `P` players, `M` mark out, `X` the plan's own player count ("12 players", kept once as `writtenFor`). Run step 3 again.
5. `python3 -I check_plan.py <out.json> <plan.pdf>`. It must end with `0 missing`. Read the "loose" lines against the page: they are strings whose letters match but whose spacing pdftotext reads differently.
6. Look at each page beside the data once. The check proves the words are on the page; it does not prove a section was not left out.

## What each file does

- `planpdf.py` reads the five pages from the PDF's own text objects: where each run of text sits, its font, size and colour. It knows the template: page 1 is the focus panel and Session 1 block 1; pages 2 to 4 hold two practice cards each; page 5 is game day. The diagram box is the white panel in each card, read from the page's shapes.
- `build_plan.py` applies the conventions: headings set in capitals go to sentence case (names of moves in `KEEP`, or a plan's own `"keep"` list, hold their capitals); "How it works" is stored one sentence to a line; the organisation line is sorted by the letters in `specs.json`; sizes given per age band become a map; the week is the plan's "w/b" date in the spec's year and must be a Monday.
- `check_plan.py` checks every string in the data against its page with a second reader, adds up each session, and fails on anything missing.
- `specs.json` holds the hand-made part for each plan read so far.

## When it stops

It stops, and says where, if: the PDF is not five pages of 959.76 × 540 pt; the strip across the top differs between pages; a card has a section label it does not know; a title bar, a coaching point or a step is not in the shape it expects; the letters for a block do not match its items; the "session at a glance" bar disagrees with the blocks; stage minutes do not add up; or the week is not a Monday. A stop means the template changed or the plan has something new. Fix the reader or the spec; do not work around it by hand.

## Stages

A block gets `stages` only when the plan gives every stage its minutes. "1v1 (10 min) … 2v2 (8 min) and 3v3 (7 min)" is picked up by itself. Other wording goes in the spec, as Week 5 does: `"stages": {"s1b1": [["Free play", 10], ["With the scoring zone", 10]]}`.

## Checked on 8 Dec 2026

The reader reproduced the hand-copied Week 1 string for string (only the right-hand diagram boxes differ, by 0.0003 of the page width). Weeks 2 to 5: 219, 214, 213 and 214 strings, none missing.
