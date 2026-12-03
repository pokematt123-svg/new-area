#!/usr/bin/env node
// Daily job: if today's area (in Toronto time) hasn't been picked yet and it's
// 9:00 AM or later in Toronto, pick one, save it to data/days, and rebuild site/.
//
//   node scripts/build.mjs            normal daily run
//   node scripts/build.mjs --force    pick today's area now, replacing any existing one
//   node scripts/build.mjs --render   only rebuild the HTML from saved data

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pickPlace, placeDetails, findPhotos } from './sources.mjs';
import { extractiveWriteup, aiWriteup, countWords } from './writeup.mjs';
import { writeSite } from './render.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DAYS = path.join(ROOT, 'data', 'days');
const SITE = path.join(ROOT, 'site');
const TZ = 'America/Toronto';
const PUBLISH_HOUR = 9;

const args = new Set(process.argv.slice(2));
const log = (...m) => console.log('[new-area]', ...m);

function torontoNow() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

function loadEntries() {
  fs.mkdirSync(DAYS, { recursive: true });
  return fs.readdirSync(DAYS).filter((f) => f.endsWith('.json')).sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(DAYS, f), 'utf8')));
}

async function makeEntry(date, exclude) {
  for (let attempt = 1; attempt <= 15; attempt++) {
    const picked = await pickPlace({ exclude, log });
    const place = await placeDetails(picked);
    if (place.lat == null) { exclude.add(place.qid); continue; }
    const photos = await findPhotos(place);
    if (photos.length < 2) {
      log(`"${place.title}" has too few free photos, trying again`);
      exclude.add(place.qid);
      continue;
    }
    let writeup = await aiWriteup(place);
    const aiWritten = Boolean(writeup);
    if (!writeup) writeup = extractiveWriteup(place);
    if (countWords(writeup) < 140) {
      log(`"${place.title}" gave too little text, trying again`);
      exclude.add(place.qid);
      continue;
    }
    const { wikipediaText, articleImages, leadImage, voyage, ...rest } = place;
    return {
      date,
      ...rest,
      voyage: voyage ? { title: voyage.title, url: voyage.url } : null,
      photos,
      writeup,
      aiWritten,
      words: countWords(writeup),
      generatedAt: new Date().toISOString(),
    };
  }
  throw new Error('Gave up after several places without enough photos or text.');
}

async function main() {
  const entries = loadEntries();
  const { date, hour } = torontoNow();
  const have = entries.some((e) => e.date === date);

  if (!args.has('--render')) {
    if (args.has('--force') || (!have && hour >= PUBLISH_HOUR)) {
      log(`picking the area for ${date}`);
      const exclude = new Set(entries.filter((e) => e.date !== date).map((e) => e.qid));
      const entry = await makeEntry(date, exclude);
      fs.writeFileSync(path.join(DAYS, `${date}.json`), `${JSON.stringify(entry, null, 2)}\n`);
      log(`${date}: ${entry.name}, ${entry.country} (${entry.words} words, ${entry.photos.length} photos)`);
      const idx = entries.findIndex((e) => e.date === date);
      if (idx >= 0) entries[idx] = entry; else entries.push(entry);
    } else {
      log(have ? `${date} is already done` : `it's ${hour}:00 in Toronto, waiting for ${PUBLISH_HOUR}:00`);
    }
  }

  writeSite(entries, SITE);
  log(`site rebuilt with ${entries.length} area(s)`);
}

main().catch((err) => { console.error(err); process.exit(1); });
