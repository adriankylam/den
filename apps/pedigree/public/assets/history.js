// Historic events shown among a person's facts (webtrees "historic events"), so a life can be
// read against what was happening at the time. Managers choose the lists in tree settings.
import { state } from './store.js';
import { parseDate } from './gedcom.js';

export const LISTS = {
  'au-history': { label: 'Australian history', events: [
    ['26 JAN 1788', 'The First Fleet arrives at Sydney Cove'],
    ['30 AUG 1835', 'Settlers land at the site of Melbourne'],
    ['1 JUL 1851', 'Victoria becomes a separate colony from New South Wales'],
    ['1851', 'Gold rushes begin in New South Wales and Victoria'],
    ['1 JUL 1853', 'Civil registration of births, deaths and marriages begins in Victoria'],
    ['3 DEC 1854', 'Eureka Stockade at Ballarat'],
    ['JAN 1868', 'The last convict ship arrives, in Western Australia'],
    ['1 JAN 1901', 'Federation: the Commonwealth of Australia is formed'],
    ['12 JUN 1902', 'Women gain the vote in federal elections'],
    ['28 JUL 1914', 'The First World War begins'],
    ['25 APR 1915', 'Australian and New Zealand troops land at Gallipoli'],
    ['11 NOV 1918', 'Armistice: the First World War ends'],
    ['1919', 'The influenza pandemic reaches Australia'],
    ['OCT 1929', 'The Great Depression begins'],
    ['3 SEP 1939', 'Australia enters the Second World War'],
    ['19 FEB 1942', 'Japanese bombing of Darwin'],
    ['15 AUG 1945', 'Victory in the Pacific'],
    ['26 JAN 1949', 'Australian citizenship comes into effect'],
    ['22 NOV 1956', 'The Olympic Games open in Melbourne'],
    ['14 FEB 1966', 'Decimal currency replaces pounds, shillings and pence'],
    ['27 MAY 1967', 'Referendum to count Aboriginal people in the census'],
    ['3 MAR 1986', 'The Australia Act cuts the last legal ties to Britain'],
    ['13 FEB 2008', 'National Apology to the Stolen Generations'],
  ] },
  'au-pm': { label: 'Australian prime ministers', events: [
    ['1 JAN 1901', 'Edmund Barton'], ['24 SEP 1903', 'Alfred Deakin'], ['27 APR 1904', 'Chris Watson'], ['18 AUG 1904', 'George Reid'],
    ['5 JUL 1905', 'Alfred Deakin'], ['13 NOV 1908', 'Andrew Fisher'], ['2 JUN 1909', 'Alfred Deakin'], ['29 APR 1910', 'Andrew Fisher'],
    ['24 JUN 1913', 'Joseph Cook'], ['17 SEP 1914', 'Andrew Fisher'], ['27 OCT 1915', 'Billy Hughes'], ['9 FEB 1923', 'Stanley Bruce'],
    ['22 OCT 1929', 'James Scullin'], ['6 JAN 1932', 'Joseph Lyons'], ['7 APR 1939', 'Earle Page'], ['26 APR 1939', 'Robert Menzies'],
    ['29 AUG 1941', 'Arthur Fadden'], ['7 OCT 1941', 'John Curtin'], ['6 JUL 1945', 'Frank Forde'], ['13 JUL 1945', 'Ben Chifley'],
    ['19 DEC 1949', 'Robert Menzies'], ['26 JAN 1966', 'Harold Holt'], ['19 DEC 1967', 'John McEwen'], ['10 JAN 1968', 'John Gorton'],
    ['10 MAR 1971', 'William McMahon'], ['5 DEC 1972', 'Gough Whitlam'], ['11 NOV 1975', 'Malcolm Fraser'], ['11 MAR 1983', 'Bob Hawke'],
    ['20 DEC 1991', 'Paul Keating'], ['11 MAR 1996', 'John Howard'], ['3 DEC 2007', 'Kevin Rudd'], ['24 JUN 2010', 'Julia Gillard'],
    ['27 JUN 2013', 'Kevin Rudd'], ['18 SEP 2013', 'Tony Abbott'], ['15 SEP 2015', 'Malcolm Turnbull'], ['24 AUG 2018', 'Scott Morrison'],
    ['23 MAY 2022', 'Anthony Albanese'],
  ].map(([d, n]) => [d, `${n} becomes Prime Minister`]) },
  'uk-monarchs': { label: 'British monarchs', events: [
    ['22 AUG 1485', 'Henry VII'], ['21 APR 1509', 'Henry VIII'], ['28 JAN 1547', 'Edward VI'], ['10 JUL 1553', 'Jane'], ['19 JUL 1553', 'Mary I'],
    ['17 NOV 1558', 'Elizabeth I'], ['24 MAR 1603', 'James I'], ['27 MAR 1625', 'Charles I'], ['29 MAY 1660', 'Charles II'], ['6 FEB 1685', 'James II'],
    ['13 FEB 1689', 'William III and Mary II'], ['8 MAR 1702', 'Anne'], ['1 AUG 1714', 'George I'], ['11 JUN 1727', 'George II'], ['25 OCT 1760', 'George III'],
    ['29 JAN 1820', 'George IV'], ['26 JUN 1830', 'William IV'], ['20 JUN 1837', 'Victoria'], ['22 JAN 1901', 'Edward VII'], ['6 MAY 1910', 'George V'],
    ['20 JAN 1936', 'Edward VIII'], ['11 DEC 1936', 'George VI'], ['6 FEB 1952', 'Elizabeth II'], ['8 SEP 2022', 'Charles III'],
  ].map(([d, n]) => [d, `${n} becomes monarch`]) },
  'uk-census': { label: 'Censuses of England and Wales', events: [
    ['1 JUL 1837', 'Civil registration of births, deaths and marriages begins in England and Wales'],
    ['6 JUN 1841', 'Census'], ['30 MAR 1851', 'Census'], ['7 APR 1861', 'Census'], ['2 APR 1871', 'Census'], ['3 APR 1881', 'Census'],
    ['5 APR 1891', 'Census'], ['31 MAR 1901', 'Census'], ['2 APR 1911', 'Census'], ['19 JUN 1921', 'Census'], ['29 SEP 1939', 'The 1939 Register is taken'],
  ] },
  'world-wars': { label: 'World wars', events: [
    ['28 JUL 1914', 'The First World War begins'], ['11 NOV 1918', 'The First World War ends'],
    ['1 SEP 1939', 'The Second World War begins'], ['8 MAY 1945', 'Victory in Europe'], ['2 SEP 1945', 'The Second World War ends'],
  ] },
};

const parsed = new Map();
function events(id) {
  if (!parsed.has(id)) parsed.set(id, LISTS[id].events.map(([d, text]) => ({ date: parseDate(d), text, list: LISTS[id].label })));
  return parsed.get(id);
}

// Events between birth and death (sort keys), as fact-like rows.
export function historicFor(x, bornSort, deathSort) {
  const ids = (state.info && state.info.settings && state.info.settings.historic) || [];
  if (bornSort == null || bornSort === -Infinity || !ids.length) return [];
  const end = deathSort == null ? Infinity : deathSort;
  const out = [];
  for (const id of ids) {
    if (!LISTS[id]) continue;
    for (const e of events(id)) if (e.date.sort != null && e.date.sort > bornSort && e.date.sort < end) out.push({ historic: true, label: e.list, text: e.text, date: e.date });
  }
  return out;
}
