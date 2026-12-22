# Tools

| Tool | What it does |
| --- | --- |
| `check-nonograms.js` | Checks the Nonograms picture pack: unique ids, and every picture has exactly one solution that line logic reaches without guessing. `--show` prints them. The tests run the same check. |
| `build-chapters.mjs` | Builds `public/nonograms/assets/1.6.0/chapters.js` from the colour pixel art in `pictures/chapters/*.js` (order in `order.js`, colours in `pictures/palette.js`). Flips the fewest cells needed for one logical solution and lists them so the art can be touched up. `--preview` writes `/tmp/nonogram-preview.html`, a contact sheet of every picture. |
| `build-nonograms.mjs` | Builds `public/nonograms/assets/1.6.0/big.js`: pixelates the SVG drawings in `pictures/pictures.js` (needs Playwright's Chromium; set `CHROME` to use another browser), flips the fewest cells needed for one logical solution, and fills the hard random pools. `--pictures` redoes only the pictures; `--pool=25:40` redoes one pool on every CPU core. A full run takes about 15 minutes. |
| `build-letters.mjs` | Rebuilds `public/letters/assets/<version>/words.js` (word lists and daily wheels) from SCOWL. |
| `letters-blocklist.txt` | Words Letters never accepts, even though SCOWL has them. |

## Letters word lists

Letters uses [SCOWL](http://wordlist.aspell.net/) word lists, by way of the `wordlist-english` npm package (1.2.1). SCOWL is copyright Kevin Atkinson and others, under a permissive licence; the full notice is in `licenses/scowl.txt`.

```sh
cd /tmp && npm pack wordlist-english@1.2.1 && tar xzf wordlist-english-1.2.1.tgz
node tools/build-letters.mjs /tmp/package
```

If you change the lists after the site is live, write them to a new version folder (`assets/1.0.1/`) and update the page, `sw.js` and `_headers`, because versioned files are cached for a year. Changing the wheels reshuffles which wheel lands on which day.
