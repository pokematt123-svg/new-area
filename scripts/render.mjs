// Renders the static site from the saved daily entries in data/days.

import fs from 'node:fs';
import path from 'node:path';

const esc = (s = '') => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const prettyDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-CA', {
  weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
});
const shortDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-CA', {
  year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC',
});

function coords(lat, lon) {
  if (lat == null) return '';
  const f = (v, pos, neg) => `${Math.abs(v).toFixed(3)}° ${v >= 0 ? pos : neg}`;
  return `${f(lat, 'N', 'S')}, ${f(lon, 'E', 'W')}`;
}

const mapsUrl = (e) => `https://www.google.com/maps/search/?api=1&query=${e.lat},${e.lon}`;
const osmEmbed = (e) => {
  const d = 0.06;
  const bbox = [e.lon - d * 1.6, e.lat - d, e.lon + d * 1.6, e.lat + d].map((n) => n.toFixed(4)).join(',');
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${e.lat},${e.lon}`;
};

function head({ title, description, image, root }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
${image ? `<meta property="og:image" content="${esc(image)}">` : ''}
<meta name="theme-color" content="#f4efe6" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#17150f" media="(prefers-color-scheme: dark)">
<link rel="icon" href="${root}favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,300..600;1,6..72,300..600&family=Instrument+Sans:wght@400;500;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="${root}style.css">
</head>`;
}

function masthead(root, iso) {
  return `<header class="masthead">
  <a class="wordmark" href="${root}">New Area</a>
  <nav><a href="${root}archive/">Every area so far</a></nav>
</header>`;
}

export function renderDay(entry, { root, prev, next, isToday }) {
  const [hero, ...gallery] = entry.photos;
  const where = [entry.region, entry.country].filter(Boolean).join(', ');
  const description = entry.description
    ? entry.description.charAt(0).toUpperCase() + entry.description.slice(1)
    : where;

  const body = entry.writeup.map((p) => `
      <h2>${esc(p.heading)}</h2>
      <p>${esc(p.text)}</p>`).join('');

  const galleryHtml = gallery.length ? `
    <aside class="gallery${gallery.length % 2 ? ' odd' : ''}" aria-label="More photos">
      ${gallery.map((ph) => `<a href="${esc(ph.page)}">
        <img src="${esc(ph.src.replace('/1280px-', '/960px-'))}" alt="${esc(ph.caption || entry.name)}" loading="lazy" width="${ph.width}" height="${ph.height}">
      </a>`).join('\n      ')}
    </aside>` : '';

  const photoCredits = entry.photos.map((ph) => `<li><a href="${esc(ph.page)}">${esc(ph.file.replace(/^File:/, ''))}</a>, by ${esc(ph.author)}, <a href="${esc(ph.licenceUrl)}">${esc(ph.licence)}</a></li>`).join('\n        ');

  return `${head({
    title: isToday ? `New Area · ${entry.name}` : `${entry.name} · New Area`,
    description: `${entry.name}, ${where}. Today's area on New Area.`,
    image: hero?.src,
    root,
  })}
<body>
${masthead(root)}
<main>
  <div class="dateline">
    <span>${isToday ? 'Today’s area' : 'Area'} · No. ${entry.number}</span>
    <time datetime="${entry.date}">${prettyDate(entry.date)}</time>
  </div>

  ${hero ? `<figure class="hero">
    <img src="${esc(hero.src)}" alt="${esc(hero.caption || entry.name)}" width="${hero.width}" height="${hero.height}" fetchpriority="high">
  </figure>` : ''}

  <section class="intro">
    <h1>${esc(entry.name)}</h1>
    <p class="where">${esc(description)}</p>
    <p class="coords">${coords(entry.lat, entry.lon)}</p>
    <p class="actions">
      <a class="button" href="${mapsUrl(entry)}">View on Google Maps</a>
      <a class="quiet" href="${esc(entry.url)}">Read the full article</a>
    </p>
  </section>

  <div class="body${gallery.length ? '' : ' solo'}">
    <article class="writeup">${body}
    </article>
${galleryHtml}
  </div>
  <figure class="map">
    <iframe title="Map of ${esc(entry.name)}" src="${osmEmbed(entry)}" loading="lazy"></iframe>
    <figcaption>Map data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors</figcaption>
  </figure>

  <nav class="pager">
    ${prev ? `<a href="${root}day/${prev.date}/">← ${esc(prev.name)}</a>` : '<span></span>'}
    ${next ? `<a href="${root}day/${next.date}/">${esc(next.name)} →</a>` : '<span class="muted">A new area arrives every day at 9:00 AM Toronto time.</span>'}
  </nav>

  <footer class="sources">
    <h2>Sources</h2>
    <ul>
      <li><a href="${esc(entry.url)}">${esc(entry.title)}</a>, Wikipedia, <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></li>
      ${entry.voyage ? `<li><a href="${esc(entry.voyage.url)}">${esc(entry.voyage.title)}</a>, Wikivoyage, <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></li>` : ''}
      <li><a href="https://www.wikidata.org/wiki/${esc(entry.qid)}">${esc(entry.qid)}</a>, Wikidata, CC0</li>
    </ul>
    <h3>Photos</h3>
    <ul class="small">
        ${photoCredits}
    </ul>
    <p class="small">${entry.aiWritten
      ? 'The write-up was drafted by Claude from the sources above.'
      : 'The write-up is excerpted and condensed from the sources above.'} Text is shared under CC BY-SA 4.0.</p>
  </footer>
</main>
</body>
</html>
`;
}

export function renderArchive(entries, { root }) {
  const rows = [...entries].reverse().map((e) => `
    <li>
      <a href="${root}day/${e.date}/">
        ${e.photos[0] ? `<img src="${esc(e.photos[0].src.replace('/1280px-', '/330px-'))}" alt="" loading="lazy">` : '<span class="noimg"></span>'}
        <span class="name">${esc(e.name)}</span>
        <span class="meta">${esc(e.country || '')}</span>
        <span class="meta">${shortDate(e.date)}</span>
      </a>
    </li>`).join('');
  return `${head({ title: 'Every area so far · New Area', description: 'Every place New Area has visited.', root })}
<body>
${masthead(root)}
<main>
  <div class="dateline"><span>The archive</span><span>${entries.length} area${entries.length === 1 ? '' : 's'}</span></div>
  <h1 class="archive-title">Every area so far</h1>
  <ul class="archive">${rows}
  </ul>
</main>
</body>
</html>
`;
}

export function writeSite(entries, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  entries.sort((a, b) => a.date.localeCompare(b.date));
  entries.forEach((e, i) => { e.number = i + 1; });

  entries.forEach((e, i) => {
    const prev = entries[i - 1];
    const next = entries[i + 1];
    const dir = path.join(outDir, 'day', e.date);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), renderDay(e, { root: '../../', prev, next, isToday: false }));
  });

  const latest = entries[entries.length - 1];
  if (latest) {
    fs.writeFileSync(path.join(outDir, 'index.html'), renderDay(latest, {
      root: '', prev: entries[entries.length - 2], next: null, isToday: true,
    }));
  }
  fs.mkdirSync(path.join(outDir, 'archive'), { recursive: true });
  fs.writeFileSync(path.join(outDir, 'archive', 'index.html'), renderArchive(entries, { root: '../' }));
}
