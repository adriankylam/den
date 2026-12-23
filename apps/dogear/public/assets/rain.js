// Rain on outdoor tasks (from the Home weather, /api/v1/hub/rain; owner only). An outdoor task
// (label @outdoor, @outside, @garden or @yard, or a title like "mow the lawn") due on a day with a
// 50% or higher chance of rain shows an umbrella with the chance.
import { api, store } from './store.js';

const OUTDOOR_LABELS = /^(outdoors?|outside|garden|gardening|yard)$/i;
const OUTDOOR_WORDS = /\b(mow|mowing|lawns?|garden(ing)?|weed(ing)?|hedges?|prun(e|ing)|wash (the )?car|car wash|gutters?|bbq|barbecue|picnic|hike|hiking|bushwalk|walk the dog|dog walk|bike ride|cycle|cycling|paint (the )?(fence|deck|house)|fence|deck|pool|washing (on the line|out)|hang (out )?(the )?washing|outdoors?|outside|park run|parkrun|beach|camping|sweep (the )?(path|driveway)|leaves|compost|plant(ing)?)\b/i;
export function isOutdoor(t) {
  return (t.labels || []).some((l) => OUTDOOR_LABELS.test(l)) || OUTDOOR_WORDS.test(t.title || '');
}
let rainDays = null; // Map date -> { rain, text }
let rainAt = 0;
try { const c = JSON.parse(localStorage.getItem('dogear:rain') || 'null'); if (c && Date.now() - c.at < 6 * 3600e3) { rainDays = new Map(c.days.map((d) => [d.date, d])); rainAt = c.at; } } catch { /* none */ }
export async function loadRain(onNews) {
  if (!store.isOwner || Date.now() - rainAt < 30 * 60e3) return;
  rainAt = Date.now();
  try {
    const r = await api('GET', '/api/v1/hub/rain');
    rainDays = new Map((r.days || []).map((d) => [d.date, d]));
    try { localStorage.setItem('dogear:rain', JSON.stringify({ at: Date.now(), days: r.days || [] })); } catch { /* full */ }
    onNews();
  } catch { /* no umbrellas today */ }
}
export function rainFor(t) {
  if (!rainDays || t.done_at || !t.due || !isOutdoor(t)) return null;
  const d = rainDays.get(t.due);
  return d && d.rain >= 50 ? d : null;
}
