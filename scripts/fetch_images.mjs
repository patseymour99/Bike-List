#!/usr/bin/env node
/**
 * Fetch a photo for each bike from Wikimedia Commons into images/.
 *
 * Run this on a machine WITH internet access (it can't run in a sandboxed
 * environment that blocks the web):
 *
 *     node scripts/fetch_images.mjs
 *
 * For each bike it searches Commons, SCORES the candidates (same rules as the
 * in-browser lookup: JPEG/PNG only, big enough, landscape preferred, no
 * logos/engine-detail/brochure shots, model-name matches rewarded) and
 * downloads the winner as images/bike-<nn>.jpg, recording the source page in
 * images/ATTRIBUTIONS.md (Commons images are freely licensed but most require
 * attribution). The dashboard automatically shows any images/bike-<nn>.jpg it
 * finds — no data edits needed. Delete a file to fall back to the web lookup /
 * illustration, or replace it with a better photo of the actual bike.
 */

import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dataSrc = await readFile(path.join(root, "js", "data.js"), "utf8");

// Pull make/model/search out of data.js without executing browser globals.
const bikes = [...dataSrc.matchAll(/make:\s*"([^"]+)",\s*model:\s*"([^"]+)",\s*year:\s*(?:\d+|null),\s*cc:\s*\d+,\s*category:\s*"[^"]+",\s*search:\s*"([^"]+)"/g)]
  .map(([, make, model, search], i) => ({ seq: i + 1, make, model, search }));

if (bikes.length === 0) {
  console.error("Could not parse any bikes out of js/data.js");
  process.exit(1);
}
console.log(`Found ${bikes.length} bikes. Fetching from Wikimedia Commons…\n`);

await mkdir(path.join(root, "images"), { recursive: true });
const attributions = ["# Image sources", "", "Photos fetched from Wikimedia Commons — check each file page for its licence and author.", ""];
const API = "https://commons.wikimedia.org/w/api.php";
const HEADERS = { "User-Agent": "garage-dashboard/1.0 (personal project)" };
let ok = 0;

// Same scoring rules as js/app.js — keep the two in sync.
const BAD_SUBJECT =
  /logo|badge|emblem|crest|\bengine\b|\bmotor\b|exhaust|silencer|cylinder|carburet|crank|piston|cockpit|dashboard|speedo|instrument|odometer|drawing|diagram|sketch|blueprint|brochure|advert|poster|leaflet|helmet|jacket|glove|boot|patent|toy|die.?cast|scale model|lego|tank\b|\bseat\b|\bwheel\b|\bfork\b|swingarm|sprocket|number plate|licence|license plate/i;

function scorePhoto(info, title, tokens, index) {
  if (!info || !/^image\/(jpeg|png)$/.test(info.mime || "")) return -Infinity;
  const w = info.width || 0, h = info.height || 0;
  if (w < 500 || h < 350) return -Infinity;
  if (BAD_SUBJECT.test(title)) return -Infinity;
  const aspect = w / h;
  let s = 0;
  s -= Math.min(3, Math.abs(aspect - 1.5) * 2);
  if (aspect < 1) s -= 2.5;
  if (aspect > 2.4) s -= 2;
  s += Math.min(w, 1600) / 1600;
  const t = title.toLowerCase();
  tokens.forEach((tok) => { if (t.includes(tok)) s += 0.7; });
  s -= index * 0.05;
  return s;
}

async function search(query) {
  const url = `${API}?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}` +
    "&gsrlimit=20&gsrnamespace=6&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=1200&format=json";
  const res = await fetch(url, { headers: HEADERS });
  const json = await res.json();
  return (json?.query?.pages ? Object.values(json.query.pages) : []).sort((a, b) => a.index - b.index);
}

function pickBest(pages, tokens) {
  let best = null, bestScore = 0.01;
  pages.forEach((pg, i) => {
    const info = pg.imageinfo?.[0];
    const s = scorePhoto(info, pg.title || "", tokens, i) + 3;
    if (s > bestScore) { bestScore = s; best = info; }
  });
  return best;
}

for (const b of bikes) {
  const file = `bike-${String(b.seq).padStart(2, "0")}.jpg`;
  const key = b.search || `${b.make} ${b.model}`;
  const tokens = key.toLowerCase().split(/[\s-]+/).filter((t) => t.length >= 2);
  try {
    let info = pickBest(await search(`${key} motorcycle`), tokens);
    if (!info) info = pickBest(await search(`${b.make} ${b.model}`), tokens);
    if (!info?.thumburl) throw new Error("no usable photo in the results");
    const imgRes = await fetch(info.thumburl, { headers: HEADERS });
    if (!imgRes.ok) throw new Error(`download failed (${imgRes.status})`);
    await writeFile(path.join(root, "images", file), Buffer.from(await imgRes.arrayBuffer()));
    attributions.push(`- \`${file}\` (#${b.seq} ${b.make} ${b.model}): ${info.descriptionurl || info.url}`);
    ok++;
    console.log(`  ✔ #${b.seq} ${b.make} ${b.model} → images/${file}`);
  } catch (e) {
    console.log(`  ✘ #${b.seq} ${b.make} ${b.model}: ${e.message} — card keeps its illustration`);
  }
  await new Promise((r) => setTimeout(r, 400)); // be polite to the API
}

await writeFile(path.join(root, "images", "ATTRIBUTIONS.md"), attributions.join("\n") + "\n");
console.log(`\nDone: ${ok}/${bikes.length} images saved. Review them — a generic model photo`);
console.log("may not match the exact bike; swap in your own photos with the same filenames.");
