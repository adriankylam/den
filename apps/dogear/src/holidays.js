// Victorian public holidays (worked out from the rules in the Public Holidays Act 1993) and
// Victorian government school terms, for the family calendar. No API: the rules cover any
// year, and the term dates are the Department of Education's published list (update the
// TERMS table when a new year is published, usually a few years ahead).
//
// Sources: business.vic.gov.au (public holidays, checked 22 Dec 2026 for 2027) and
// vic.gov.au/school-term-dates-and-holidays-victoria (terms, checked 22 Dec 2026).

const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const dow = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 Sunday
export function addDays(day, n) {
  const t = new Date(`${day}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

// The nth weekday (0 Sunday .. 6 Saturday) of a month; n = -1 for the last one.
function nthWeekday(y, m, wd, n) {
  if (n > 0) {
    const first = dow(y, m, 1);
    return iso(y, m, 1 + ((wd - first + 7) % 7) + (n - 1) * 7);
  }
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return iso(y, m, last - ((dow(y, m, last) - wd + 7) % 7));
}

// Easter Sunday (Gregorian, the "anonymous" algorithm).
export function easter(y) {
  const a = y % 19; const b = Math.floor(y / 100); const c = y % 100;
  const d = Math.floor(b / 4); const e = b % 4; const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3); const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4); const k = c % 4; const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(y, month, day);
}

// The Friday before the AFL Grand Final is set each year by the government once the AFL
// fixes the date. Known ones here; other years show the usual Friday, marked "expected".
const GRAND_FINAL_FRIDAY = { 2025: '2025-09-26', 2026: '2026-09-25' };

// -> [{ day, name, expected? }] in date order.
export function vicHolidays(y) {
  const out = [];
  const add = (day, name, extra = {}) => out.push({ day, name, ...extra });
  // New Year's Day and Australia Day: on a weekend, the Monday after is the holiday too.
  add(iso(y, 1, 1), "New Year's Day");
  if (dow(y, 1, 1) === 6) add(iso(y, 1, 3), "New Year's Day (extra day)");
  if (dow(y, 1, 1) === 0) add(iso(y, 1, 2), "New Year's Day (extra day)");
  const aus = dow(y, 1, 26);
  if (aus === 6) add(iso(y, 1, 28), 'Australia Day (Monday)');
  else if (aus === 0) add(iso(y, 1, 27), 'Australia Day (Monday)');
  else add(iso(y, 1, 26), 'Australia Day');
  add(nthWeekday(y, 3, 1, 2), 'Labour Day');
  const e = easter(y);
  add(addDays(e, -2), 'Good Friday');
  add(addDays(e, -1), 'Easter Saturday');
  add(e, 'Easter Sunday');
  add(addDays(e, 1), 'Easter Monday');
  add(iso(y, 4, 25), 'Anzac Day'); // no extra day in Victoria when it falls on a weekend
  add(nthWeekday(y, 6, 1, 2), "King's Birthday");
  const gf = GRAND_FINAL_FRIDAY[y];
  if (gf) add(gf, 'Friday before the AFL Grand Final');
  else add(addDays(nthWeekday(y, 9, 6, -1), -1), 'Friday before the AFL Grand Final (expected)', { expected: true });
  add(nthWeekday(y, 11, 2, 1), 'Melbourne Cup');
  // Christmas and Boxing Day: a weekend one gets the next free weekday.
  const xmas = dow(y, 12, 25);
  add(iso(y, 12, 25), 'Christmas Day');
  add(iso(y, 12, 26), 'Boxing Day');
  if (xmas === 5) add(iso(y, 12, 28), 'Boxing Day (extra day)'); // Boxing Day is a Saturday
  if (xmas === 6) { add(iso(y, 12, 27), 'Christmas Day (extra day)'); add(iso(y, 12, 28), 'Boxing Day (extra day)'); }
  if (xmas === 0) add(iso(y, 12, 27), 'Christmas Day (extra day)'); // Boxing Day is the Monday
  return out.sort((a, b) => a.day.localeCompare(b.day));
}

// Government school terms: [start, end] per term (first and last day of term; Term 1 starts
// with teachers, students come a day or so later).
export const TERMS = {
  2025: [['2025-01-28', '2025-04-04'], ['2025-04-22', '2025-07-04'], ['2025-07-21', '2025-09-19'], ['2025-10-06', '2025-12-19']],
  2026: [['2026-01-27', '2026-04-02'], ['2026-04-20', '2026-06-26'], ['2026-07-13', '2026-09-18'], ['2026-10-05', '2026-12-18']],
  2027: [['2027-01-27', '2027-03-25'], ['2027-04-12', '2027-06-25'], ['2027-07-12', '2027-09-17'], ['2027-10-04', '2027-12-17']],
  2028: [['2028-01-27', '2028-03-31'], ['2028-04-18', '2028-06-30'], ['2028-07-17', '2028-09-22'], ['2028-10-09', '2028-12-21']],
  2029: [['2029-01-29', '2029-03-29'], ['2029-04-16', '2029-06-29'], ['2029-07-16', '2029-09-21'], ['2029-10-08', '2029-12-21']],
  2030: [['2030-01-29', '2030-04-05'], ['2030-04-23', '2030-06-28'], ['2030-07-15', '2030-09-20'], ['2030-10-07', '2030-12-20']],
};

// Terms touching [from, to]: [{ year, term, start, end }].
export function termsBetween(from, to) {
  const out = [];
  for (let y = Number(from.slice(0, 4)) - 1; y <= Number(to.slice(0, 4)); y++) {
    (TERMS[y] || []).forEach(([start, end], i) => { if (start <= to && end >= from) out.push({ year: y, term: i + 1, start, end }); });
  }
  return out;
}

export function holidaysBetween(from, to) {
  const out = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
    for (const h of vicHolidays(y)) if (h.day >= from && h.day <= to) out.push(h);
  }
  return out;
}
