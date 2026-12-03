// Everything that talks to Wikipedia, Wikivoyage, Wikidata, and Wikimedia Commons.
// All of these are free, keyless APIs. Please keep requests sequential and polite.

const REPO = process.env.GITHUB_REPOSITORY
  ? `https://github.com/${process.env.GITHUB_REPOSITORY}`
  : 'local run';
const CONTACT = process.env.NEW_AREA_CONTACT ? `; ${process.env.NEW_AREA_CONTACT}` : '';
const UA = `NewAreaBot/1.1 (place-of-the-day static site; ${REPO}${CONTACT}) node/${process.versions.node}`;

const WP = 'https://en.wikipedia.org/w/api.php';
const WV = 'https://en.wikivoyage.org/w/api.php';
const WD = 'https://www.wikidata.org/w/api.php';
const COMMONS = 'https://commons.wikimedia.org/w/api.php';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Wikimedia asks bots to go slowly: one request at a time, with a pause.
const GAP_MS = 1000;
let lastRequest = 0;

export async function api(base, params) {
  const url = new URL(base);
  for (const [k, v] of Object.entries({ format: 'json', formatversion: '2', maxlag: 5, ...params })) {
    url.searchParams.set(k, String(v));
  }
  const MAX = 8;
  for (let attempt = 1; attempt <= MAX; attempt++) {
    const wait = lastRequest + GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequest = Date.now();
    let res;
    try {
      res = await fetch(url, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA } });
    } catch (err) {
      if (attempt === MAX) throw err;
      await sleep(2000 * attempt);
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      if (attempt === MAX) throw new Error(`HTTP ${res.status} from ${url.host} after ${MAX} tries`);
      const retryAfter = Number(res.headers.get('retry-after'));
      const pause = (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 5 * attempt) * 1000 + 1000;
      console.warn(`[new-area] ${url.host} says slow down (HTTP ${res.status}); waiting ${Math.round(pause / 1000)}s`);
      await sleep(pause);
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const data = await res.json();
    if (data?.error?.code === 'maxlag') {
      await sleep(5000);
      continue;
    }
    return data;
  }
  throw new Error(`Gave up on ${url.host}`);
}

// ---------- What counts as a "local area" ----------

// Matched (as whole words) against the English labels of a place's Wikidata
// "instance of" values. BAD always wins over GOOD.
const GOOD = [
  'village', 'town', 'city', 'neighbourhood', 'neighborhood', 'district', 'suburb',
  'quarter', 'hamlet', 'municipality', 'commune', 'settlement', 'island', 'islands',
  'archipelago', 'national park', 'park', 'nature reserve', 'protected area',
  'mountain', 'volcano', 'lake', 'valley', 'canyon', 'gorge', 'beach', 'bay', 'fjord',
  'peninsula', 'old town', 'historic district', 'historic centre', 'historic center',
  'ward', 'borough', 'locality', 'census-designated place', 'unincorporated community',
  'oasis', 'waterfall', 'glacier', 'forest', 'wetland', 'cape', 'headland',
  'archaeological site', 'market town', 'resort town', 'township', 'frazione',
  'civil parish', 'parish', 'barrio', 'urban-type settlement', 'kampung', 'desa',
  'mountain range', 'hill', 'atoll', 'lagoon', 'marsh', 'heath', 'moor', 'plateau',
  'conservation area', 'wildlife sanctuary', 'biosphere reserve', 'square', 'precinct',
  'arrondissement', 'subdistrict', 'barangay', 'mahalle', 'county seat', 'port city',
];
const BAD = [
  'company', 'business', 'enterprise', 'restaurant', 'hotel', 'shop', 'store',
  'school', 'university', 'college', 'hospital', 'station', 'airport', 'church',
  'mosque', 'temple', 'cathedral', 'building', 'house', 'bridge', 'road', 'street',
  'highway', 'motorway', 'railway', 'power station', 'power plant', 'mine', 'dam',
  'stadium', 'museum', 'cemetery', 'tower', 'office', 'factory', 'brand',
  'organization', 'organisation', 'military', 'prison', 'constituency', 'electoral',
  'sports', 'club', 'shopping', 'mall', 'golf', 'car park', 'business park',
  'industrial park', 'amusement park', 'theme park', 'science park',
  'technology park', 'retail park', 'office park', 'trailer park', 'water park',
  'industrial', 'ghost town', 'former', 'school district', 'census tract',
  'zip code', 'postal code', 'statistical', 'electoral ward', 'police',
  // Administrative units read like paperwork, not places.
  'district of', 'municipal district', 'raion', 'hromada', 'county of', 'prefecture of',
  'province of', 'region of', 'state of', 'federated state', 'okrug', 'oblast', 'governorate',
  'congressional', 'legislative', 'riding', 'parliamentary',
];

const wordRe = (w) => new RegExp(`(^|[^a-z])${w.replace(/[-]/g, '\\-')}([^a-z]|$)`, 'i');
const GOOD_RE = GOOD.map(wordRe);
const BAD_RE = BAD.map(wordRe);

export function classifyTypes(labels) {
  const joined = labels.map((l) => l.toLowerCase());
  if (joined.some((l) => BAD_RE.some((re) => re.test(l)))) return false;
  return joined.some((l) => GOOD_RE.some((re) => re.test(l)));
}

// ---------- Picking a random place ----------

function randomPoint() {
  // Uniform on the sphere, limited to latitudes where people actually live.
  for (;;) {
    const lat = (Math.asin(2 * Math.random() - 1) * 180) / Math.PI;
    if (lat < -56 || lat > 71) continue;
    const lon = Math.random() * 360 - 180;
    return { lat, lon };
  }
}

async function wikidataEntities(ids, props) {
  const out = {};
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const data = await api(WD, {
      action: 'wbgetentities', ids: chunk.join('|'), props, languages: 'en',
    });
    Object.assign(out, data.entities || {});
  }
  return out;
}

const claimIds = (entity, prop) =>
  (entity?.claims?.[prop] || [])
    .filter((c) => c.rank !== 'deprecated')
    .map((c) => c.mainsnak?.datavalue?.value?.id)
    .filter(Boolean);

const label = (entity) => entity?.labels?.en?.value;

/**
 * Throw random darts at the globe until one lands near a Wikipedia article
 * about a real area (not a business or a building).
 */
export async function pickPlace({ exclude = new Set(), maxTries = 300, log = () => {} } = {}) {
  for (let tries = 1; tries <= maxTries; tries++) {
    const pt = randomPoint();
    const geo = await api(WP, {
      action: 'query', list: 'geosearch', gscoord: `${pt.lat}|${pt.lon}`,
      gsradius: 10000, gslimit: 50, gsnamespace: 0, gsprimary: 'primary',
    });
    const hits = geo?.query?.geosearch || [];
    if (!hits.length) continue;
    log(`dart ${tries}: ${hits.length} articles near ${pt.lat.toFixed(2)}, ${pt.lon.toFixed(2)}`);

    const pages = await api(WP, {
      action: 'query', pageids: hits.map((h) => h.pageid).join('|'),
      prop: 'pageprops|info|pageimages', ppprop: 'wikibase_item|disambiguation', piprop: 'name',
    });
    const candidates = (pages?.query?.pages || []).filter(
      (p) => p.pageprops?.wikibase_item && !('disambiguation' in (p.pageprops || {}))
        && p.length >= 6000 && p.pageimage && !exclude.has(p.pageprops.wikibase_item),
    );
    if (!candidates.length) continue;

    const entities = await wikidataEntities(
      candidates.map((p) => p.pageprops.wikibase_item), 'claims|sitelinks|labels|descriptions',
    );
    const typeIds = [...new Set(candidates.flatMap((p) => claimIds(entities[p.pageprops.wikibase_item], 'P31')))];
    if (!typeIds.length) continue;
    const typeEntities = await wikidataEntities(typeIds, 'labels');

    const good = candidates.filter((p) => {
      const ent = entities[p.pageprops.wikibase_item];
      const types = claimIds(ent, 'P31').map((id) => label(typeEntities[id]) || '');
      return classifyTypes(types);
    });
    if (!good.length) continue;

    // Favour richer articles, but keep it a lottery.
    good.sort((a, b) => b.length - a.length);
    const pool = good.slice(0, 3);
    const page = pool[Math.floor(Math.random() * pool.length)];
    const entity = entities[page.pageprops.wikibase_item];
    log(`picked "${page.title}" after ${tries} darts`);
    return { page, entity };
  }
  throw new Error('Could not find a suitable place. Try running again.');
}

// ---------- Gathering details ----------

export async function placeDetails({ page, entity }) {
  const qid = entity.id;
  const coordData = await api(WP, {
    action: 'query', pageids: page.pageid, prop: 'coordinates|extracts|images|pageimages|info',
    explaintext: 1, exsectionformat: 'wiki', imlimit: 50, piprop: 'name', inprop: 'url',
  });
  const p = coordData.query.pages[0];
  const coord = p.coordinates?.[0];

  // Country and the region it sits in.
  const countryIds = claimIds(entity, 'P17');
  const adminIds = claimIds(entity, 'P131');
  const lookups = [...new Set([...countryIds.slice(0, 1), ...adminIds.slice(0, 1)])];
  const places = lookups.length ? await wikidataEntities(lookups, 'labels') : {};
  const country = label(places[countryIds[0]]) || '';
  let region = label(places[adminIds[0]]) || '';
  if (region === country) region = '';

  // Wikivoyage, when the place has a travel guide.
  let voyage = null;
  const wvTitle = entity.sitelinks?.enwikivoyage?.title;
  if (wvTitle) {
    const v = await api(WV, {
      action: 'query', titles: wvTitle, prop: 'extracts|info', explaintext: 1,
      exsectionformat: 'wiki', inprop: 'url', redirects: 1,
    });
    const vp = v?.query?.pages?.[0];
    if (vp && !vp.missing && vp.extract) voyage = { title: vp.title, url: vp.fullurl, text: vp.extract };
  }

  return {
    qid,
    title: p.title,
    url: p.fullurl,
    name: label(entity) || p.title,
    description: entity.descriptions?.en?.value || '',
    country,
    region,
    lat: coord?.lat,
    lon: coord?.lon,
    wikipediaText: p.extract || '',
    leadImage: p.pageimage ? `File:${p.pageimage}` : null,
    articleImages: (p.images || []).map((i) => i.title),
    voyage,
  };
}

// ---------- Photos from Wikimedia Commons ----------

const BAD_FILE = /(^|[^a-z])(map|karte|carte|mapa|locator|location|logo|flag|coat[ _]of[ _]arms|wappen|escudo|blason|emblem|seal|diagram|plan|chart|graph|signature|icon|symbol|svg|census|population|chart|scheme|schema|drawing|sketch|aerial[ _]view[ _]map)([^a-z]|$)/i;
const WILDLIFE = /(species|taxon|animalia|plantae|fungi|\binsects?\b|mollus|\bfish(es)?\b|birds? of|\baves\b|reptil|amphibia|mammal|lepidoptera|coleoptera|diptera|hymenoptera|arachnid|spider|flora of|fauna of|inaturalist|specimen|macro photograph)/i;
const stripHtml = (s = '') => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

export async function findPhotos(place, max = 7) {
  const titles = [];
  const add = (t) => {
    const norm = t && t.replace(/_/g, ' ');
    if (norm && !titles.includes(norm)) titles.push(norm);
  };
  add(place.leadImage);
  place.articleImages.forEach(add);
  if (place.lat != null) {
    const geo = await api(COMMONS, {
      action: 'query', list: 'geosearch', gscoord: `${place.lat}|${place.lon}`,
      gsradius: 3000, gslimit: 40, gsnamespace: 6,
    });
    (geo?.query?.geosearch || []).forEach((g) => add(g.title));
  }
  const usable = titles.filter((t) => /\.(jpe?g)$/i.test(t) && !BAD_FILE.test(t)).slice(0, 50);
  if (!usable.length) return [];

  const info = await api(COMMONS, {
    action: 'query', titles: usable.join('|'), prop: 'imageinfo',
    iiprop: 'url|size|mime|extmetadata', iiurlwidth: 1280,
  });
  const byTitle = Object.fromEntries((info?.query?.pages || []).map((pg) => [pg.title, pg]));
  const normalized = Object.fromEntries((info?.query?.normalized || []).map((n) => [n.from, n.to]));

  const photos = [];
  const seen = new Set();
  for (const t of usable) {
    const pg = byTitle[normalized[t] || t];
    const ii = pg?.imageinfo?.[0];
    if (!ii || pg.missing || seen.has(pg.title)) continue;
    seen.add(pg.title);
    if (ii.mime !== 'image/jpeg' || ii.width < 900 || ii.height < 500) continue;
    const ratio = ii.width / ii.height;
    if (ratio < 0.6 || ratio > 2.4) continue;
    const meta = ii.extmetadata || {};
    // Skip wildlife close-ups and specimens: we want the place, not the oysters.
    if (WILDLIFE.test(meta.Categories?.value || '')) continue;
    const licence = stripHtml(meta.LicenseShortName?.value);
    if (!licence) continue;
    photos.push({
      file: pg.title,
      page: ii.descriptionurl,
      src: (ii.thumburl || ii.url).split('?')[0],
      width: ii.thumbwidth || ii.width,
      height: ii.thumbheight || ii.height,
      landscape: ratio >= 1.2,
      author: stripHtml(meta.Artist?.value) || 'Unknown author',
      licence,
      licenceUrl: meta.LicenseUrl?.value || ii.descriptionurl,
      caption: stripHtml(meta.ImageDescription?.value).slice(0, 160),
    });
    if (photos.length >= max) break;
  }
  // The hero should be a landscape shot.
  const heroIdx = photos.findIndex((ph) => ph.landscape);
  if (heroIdx > 0) photos.unshift(photos.splice(heroIdx, 1)[0]);
  return photos;
}
