// Turns the Wikipedia and Wikivoyage text into a short write-up (300 words max).
// By default this is pure text selection: no AI, no cost.
// If ANTHROPIC_API_KEY is set, Claude rewrites the same sources into a smoother
// piece instead, and we fall back to the free version on any problem.

export const MAX_WORDS = 300;

const words = (s) => (s.match(/\S+/g) || []).length;

/** Split a plain-text extract (with "== Heading ==" markers) into sections. */
export function sections(text) {
  const out = [{ level: 1, heading: '', body: '' }];
  for (const line of text.split('\n')) {
    const m = line.match(/^(={2,6})\s*(.+?)\s*\1\s*$/);
    if (m) out.push({ level: m[1].length, heading: m[2], body: '' });
    else out[out.length - 1].body += `${line}\n`;
  }
  return out;
}

/** Body of a section plus its sub-sections. */
function sectionWithChildren(all, idx) {
  const lvl = all[idx].level;
  let body = all[idx].body;
  for (let i = idx + 1; i < all.length && all[i].level > lvl; i++) body += all[i].body;
  return body;
}

export function clean(text) {
  let t = text;
  // Drop parentheticals full of pronunciations, other scripts, or coordinates.
  for (let i = 0; i < 3; i++) {
    t = t.replace(/\s*\(([^()]*)\)/g, (whole, inner) => {
      const noisy = /[;:/ˈˌ]|listen|pronounced|IPA|[^\u0000-ɏ‐-‧\s]/.test(inner)
        || inner.trim() === '' || inner.length > 90;
      return noisy ? '' : whole;
    });
  }
  return t
    .replace(/\[\d+\]/g, '')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function sentences(text) {
  return clean(text)
    .split('\n')
    .filter((para) => words(para) >= 6)
    .join(' ')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“‘(])/)
    .map((s) => s.trim())
    .filter((s) => s && !/may refer to|^See also/i.test(s));
}

/** Whole sentences, up to `max` words. Always returns at least one sentence if any exist. */
function take(text, max) {
  const out = [];
  let n = 0;
  for (const s of sentences(text)) {
    const w = words(s);
    if (out.length && n + w > max) break;
    if (!out.length && w > max) {
      out.push(`${s.split(/\s+/).slice(0, max).join(' ').replace(/[,;:]$/, '')}…`);
      n = max;
      break;
    }
    out.push(s);
    n += w;
  }
  return out.join(' ');
}

function pickHistory(all) {
  const idx = all.findIndex((s, i) => i > 0 && /history|etymology|origin|background|toponymy/i.test(s.heading)
    && words(sectionWithChildren(all, i)) >= 40);
  return idx > 0 ? sectionWithChildren(all, idx) : '';
}

function pickVoyage(voyage) {
  if (!voyage) return '';
  const all = sections(voyage.text);
  const understand = all.findIndex((s) => /^understand$/i.test(s.heading));
  if (understand > 0 && words(all[understand].body) >= 25) return all[understand].body;
  const see = all.findIndex((s) => /^(see|do)$/i.test(s.heading));
  if (see > 0 && words(sectionWithChildren(all, see)) >= 25) return sectionWithChildren(all, see);
  return words(all[0].body) >= 25 ? all[0].body : '';
}

/** The free, no-AI write-up. Returns [{heading, text}] totalling <= MAX_WORDS. */
export function extractiveWriteup(place) {
  const all = sections(place.wikipediaText);
  const lead = all[0].body;
  const history = pickHistory(all);
  const voyage = pickVoyage(place.voyage);

  const budget = { lead: 150, history: 95, voyage: 55 };
  if (!voyage) { budget.lead += 25; budget.history += 30; budget.voyage = 0; }
  if (!history) { budget.lead += budget.history; budget.history = 0; }

  const parts = [];
  const leadText = take(lead, budget.lead);
  if (leadText) parts.push({ heading: 'The place', text: leadText });
  if (history) {
    const h = take(history, budget.history);
    // Skip if it just repeats the lead.
    if (h && !leadText.includes(h.slice(0, 60))) parts.push({ heading: 'A little history', text: h });
  }
  if (voyage) {
    const v = take(voyage, budget.voyage);
    if (v) parts.push({ heading: 'If you go', text: v });
  }
  return enforceLimit(parts);
}

export function enforceLimit(parts) {
  let total = parts.reduce((n, p) => n + words(p.text), 0);
  while (total > MAX_WORDS && parts.length) {
    const last = parts[parts.length - 1];
    const ss = last.text.split(/(?<=[.!?])\s+/);
    if (ss.length > 1) last.text = ss.slice(0, -1).join(' ');
    else parts.pop();
    total = parts.reduce((n, p) => n + words(p.text), 0);
  }
  return parts;
}

export const countWords = (parts) => parts.reduce((n, p) => n + words(p.text), 0);

/** Optional: Claude writes the piece from the same sources. */
export async function aiWriteup(place) {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  let Anthropic;
  try {
    ({ default: Anthropic } = await import('@anthropic-ai/sdk'));
  } catch {
    console.warn('ANTHROPIC_API_KEY is set but @anthropic-ai/sdk is not installed; using the free write-up.');
    return null;
  }
  const source = [
    `WIKIPEDIA ARTICLE "${place.title}":\n${clean(place.wikipediaText).split(/\s+/).slice(0, 5000).join(' ')}`,
    place.voyage ? `WIKIVOYAGE GUIDE "${place.voyage.title}":\n${clean(place.voyage.text).split(/\s+/).slice(0, 2500).join(' ')}` : '',
  ].filter(Boolean).join('\n\n');

  try {
    const client = new Anthropic();
    const response = await client.messages.create({
      model: process.env.NEW_AREA_MODEL || 'claude-opus-5-5',
      max_tokens: 4000,
      output_config: { effort: 'low' },
      system: 'You write the daily entry for "New Area", a website that introduces one place on Earth each day. '
        + 'Write in plain, warm, specific prose, like a good travel magazine. No clichés ("hidden gem", "nestled", "tapestry", "vibrant"), no exclamation marks, no lists. '
        + 'Use only facts found in the sources provided. Never invent anything.',
      messages: [{
        role: 'user',
        content: `${source}\n\nWrite about ${place.name} in three short sections with these exact headings on their own lines: `
          + '"## The place", "## A little history", "## If you go". If the sources have nothing for a section, leave that section out. '
          + `Total length must be under ${MAX_WORDS - 20} words. Output only the sections.`,
      }],
    });
    if (response.stop_reason === 'refusal') return null;
    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
    const parts = text.split(/^##\s+/m).map((chunk) => chunk.trim()).filter(Boolean).map((chunk) => {
      const [heading, ...rest] = chunk.split('\n');
      return { heading: heading.trim(), text: rest.join(' ').replace(/\s+/g, ' ').trim() };
    }).filter((p) => p.heading && p.text);
    if (!parts.length) return null;
    return enforceLimit(parts);
  } catch (err) {
    console.warn(`AI write-up failed (${err.message}); using the free write-up.`);
    return null;
  }
}
