# Andrew Seymour’s Garage — a lifetime on two wheels

A dashboard of every motorbike Andrew has owned since 2004 — all 57 of them,
from a 1953 Royal Enfield Bullet to a 2026 Honda ADV 350.
Static site, zero dependencies — open `index.html` in a browser and it just works.

## Views

- **The opening** — arrive at the roller door under the garage sign; tap (or
  wait) and it rolls up to reveal bikes standing inside under the lamp, then
  the dashboard fades in. Once per session; skipped for reduced-motion users.
- **Inside the garage** — all 57 machines lined up wheel to wheel under
  individual shop lights, with floor reflections; scroll along the line and
  tap any bike to pull it out
- **Headline stats** — bikes owned, buying rate, marques, vintage span, biggest
  engine, combined horsepower — counting up as they come into view
- **Seven decades of machinery** — every bike placed at its model year, coloured
  by marque, with a **▶ Replay** button that re-buys the whole collection in
  arrival order
- **The garage** — a place card for every machine in arrival order, with search,
  category/marque filters, and sorting by arrival, engine size, vintage, power,
  or power-to-weight
- **The buying spree** — engine size of each arrival, 1st to 57th
- **The lifetime litres** — cumulative displacement, arrival by arrival
- **Power vs weight** — every machine by muscle and mass, with hp/kg guide lines
- **What kind of rider?** — the collection by category (off-road leads, obviously)
- **The marque tally** — all the makers, from Yamaha and KTM down to the one-offs
- **Vintages by decade** — when the bikes themselves were built
- **Nations of the garage** — where the marques call home
- **Two-stroke heart, four-stroke head** — engine type across each category
- **Bought it again** — models owned more than once (WR 450 ×4…)
- **Garage records** — the elder, the monster, the tiddler, the featherweight,
  the anvil, pound-for-pound, lifetime displacement
- **Table view** — the full record, sortable by any column, with CSV export

## Interactive bits

- **Click any bike** — card, chart dot, record, or table row — for a detail
  modal with photo, full specs, and ←/→ navigation through the collection.
- **Hover a card** and the same bike lights up in every chart (and vice versa).
- **Click a bar** in the category or marque charts to filter the garage to it.
- **Search** matches make, model, engine, note, thoughts, category, origin, and year.
- **A frosted section nav** stays pinned to the top; panels rise in as you scroll.

## Andrew's own photos & thoughts

Open any bike and the page is editable in place — no tools, no code:

- **📷 Use your own photo** — pick a photo and it replaces the stock image
  everywhere, instantly. Photos are resized and compressed automatically
  ("Remove your photo" brings the stock image back).
- **＋ Add your thoughts** — Andrew's own words about the bike, shown on its
  card (signed "— Andrew") and in the detail view, and included in search
  and the CSV export.

Edits are saved in the browser itself (IndexedDB), so they survive reloads
without any server. The footer has **Back up photos & thoughts** — a single
JSON file — and **Restore from backup** to carry everything to another
browser or machine.

## Updating the data

Everything is driven by `js/data.js`. Each bike is one object, listed in the
order it arrived:

```js
{ make: "Yamaha", model: "WR 450", year: 2008, cc: 450,
  category: "Off-road", search: "Yamaha WR450F",
  engine: "5-valve 4-stroke single", hp: 55, kg: 123,
  image: "images/wr450.jpg", note: "WR450 number two." }
```

- `year` is the bike's model year (`null` if unrecorded).
- `category` is one of: Off-road, Trials, Road, Adventure, Scooter, Classic, Mini.
- `hp` and `kg` are typical claimed figures — approximate, they feed the
  power-to-weight view and are labelled "≈" everywhere they appear.
- Engine sizes and model identifications are best-effort — correct them freely.
- New marques need an entry in `MAKE_INFO` (country + flag) for the nations view.

Every chart, stat, and record recomputes automatically from the list.

## Bike photos

Cards show real photos, resolved in this priority order:

1. **Your own photo** — `image: "images/my-bullet.jpg"` in `js/data.js`, or just
   drop a file at `images/bike-<nn>.jpg` (nn = the bike's arrival number).
2. **A permanent downloaded photo** — run `node scripts/fetch_images.mjs` on a
   machine with internet; it saves a Wikimedia Commons photo per bike into
   `images/` with an attribution list.
3. **A live Wikimedia Commons lookup** — with no local file, the page finds a
   photo of the model itself at view time. Candidates are *scored*, not taken
   first-hit: too-small images, portraits, panoramas, and detail shots (logos,
   engines, dashboards, brochures…) are rejected, and sharper photos whose
   titles match the model win. Results are cached per browser and each photo
   links to its Commons source page. The `search` field in `js/data.js` tunes
   the query per bike.
4. **The livery illustration** — the offline fallback when nothing else resolves.

Wikimedia photos show *the model*, not Dad's actual bike — swapping in real
photos of his machines via option 1 always wins.
