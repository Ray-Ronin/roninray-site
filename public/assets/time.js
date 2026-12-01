// @ts-check
// Tools & methods page, "How long it took": recounts commits and play-tests, fills in the hours and bars,
// and draws the calendar of when the game was worked on.
//   Game commits: /build/data.json (rebuilt on every deploy), plus any newer ones from GitHub, the same way the build log does.
//   Website commits: GitHub's count for this site's own repo.
//   Play-tests: every CP-<letter> named in a game commit subject.
// The numbers written in the page are the fallback if any of this can't load.
import { parseMessage } from './buildlog.js';

const GAME_REPO = 'Ray-Ronin/hogg-squash';
const SITE_REPO = 'Ray-Ronin/roninray-site';
/** Minutes of my time per commit: asking Claude, waiting while it worked, reading what it did, trying it, approving it.
 *  Both are the median gap between commits made within an hour of each other, measured from the GitHub history on 2026-12-01
 *  (game: 55 back-to-back gaps, median 17 min; website: 21 gaps, median 7 min). */
const MIN_PER_GAME_COMMIT = 17;
const MIN_PER_SITE_COMMIT = 7;
/** Minutes per play-test: playing, writing notes, deciding what to fix. */
const MIN_PER_PLAYTEST = 30;
/** One-time estimates that aren't in any commits. */
const RESEARCH_HOURS = 4;
const OUTSIDE_WRITING_HOURS = 3;
/** The calendar's time axis: 6 AM to midnight. */
const CAL_START = 6, CAL_END = 24;

const PLAYTEST = /\bCP-([A-Z])\b/g;
const TZ = 'America/Chicago';
/** @param {string} iso @param {boolean} year */
const day = (iso, year) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(year && { year: 'numeric' }), timeZone: TZ });

/** @param {string} key @param {string | number} value */
function fill(key, value) {
  for (const el of document.querySelectorAll(`[data-t="${key}"]`)) el.textContent = String(value);
}

/** What we know so far. Starts from the numbers written in the page. */
const state = {
  /** @type {{ date: string, subject: string }[] | null} */ game: null,
  siteCommits: Number(document.querySelector('[data-t="site-commits"]')?.textContent) || 0,
};

/** Sizes each row's bar against its own group's total. @param {string} group @param {Record<string, number>} parts */
function bars(group, parts) {
  const total = Object.values(parts).reduce((a, b) => a + b, 0);
  for (const li of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll(`.time-rows[data-group="${group}"] [data-part]`))) {
    const hours = parts[li.dataset.part ?? ''] ?? 0;
    li.style.setProperty('--w', `${Math.round(hours / total * 100)}%`);
  }
  return total;
}

function show() {
  const game = state.game;
  if (!game?.length) return; // without the game's history, keep the page's numbers
  const playtests = new Set(game.flatMap(c => [...c.subject.matchAll(PLAYTEST)].map(m => m[1]))).size;
  const gameParts = {
    commits: game.length * MIN_PER_GAME_COMMIT / 60,
    playtests: playtests * MIN_PER_PLAYTEST / 60,
    research: RESEARCH_HOURS,
  };
  const siteParts = {
    site: state.siteCommits * MIN_PER_SITE_COMMIT / 60,
    writing: OUTSIDE_WRITING_HOURS,
  };
  fill('commits', game.length);
  fill('playtests', playtests);
  fill('commit-hours', Math.round(gameParts.commits));
  fill('playtest-hours', Math.round(gameParts.playtests));
  fill('first', day(game[0].date, false));
  fill('last', day(game[game.length - 1].date, true));
  fill('site-commits', state.siteCommits);
  fill('site-hours', Math.round(siteParts.site));
  fill('game-total', Math.round(bars('game', gameParts)));
  fill('site-total', Math.round(bars('site', siteParts)));
  renderCalendar(game);
}

// ---- The calendar: one row per day, a block of estimated work ending at each commit. ----

const partsFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const clockFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });

/** A commit's Chicago calendar day (YYYY-MM-DD) and minutes after midnight. @param {string} iso */
function local(iso) {
  /** @type {Record<string, string>} */
  const p = {};
  for (const { type, value } of partsFmt.formatToParts(new Date(iso))) p[type] = value;
  return { key: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute) };
}

/** @param {string} key YYYY-MM-DD, read as a plain date (no time zone) */
const keyDate = key => new Date(`${key}T12:00:00Z`);
/** @param {string} key @param {Intl.DateTimeFormatOptions} opts */
const keyLabel = (key, opts) => keyDate(key).toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });
/** @param {number} h */
const hoursText = h => (h < 1 ? `${Math.round(h * 60)} min` : `${h.toFixed(1)} h`);

/** @param {string} tag @param {string} [cls] @param {string} [text] */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/** @param {{ date: string, subject: string }[]} commits */
function renderCalendar(commits) {
  const box = document.getElementById('work-cal');
  if (!box) return;

  /** @type {Map<string, { minute: number, len: number, playtest: boolean, date: string, subject: string }[]>} */
  const days = new Map();
  for (const c of commits) {
    const { key, minute } = local(c.date);
    // A play-test's own commit starts with its name ("CP-B: play-test answers", "Plan: CP-H done"),
    // unlike the coding sessions that fixed its notes ("S4b: CP-B fix-ups").
    const playtest = /^(Plan: )?CP-[A-Z]\b/.test(c.subject);
    const list = days.get(key) ?? [];
    list.push({ minute, len: playtest ? MIN_PER_PLAYTEST : MIN_PER_GAME_COMMIT, playtest, date: c.date, subject: c.subject });
    days.set(key, list);
  }
  const keys = [...days.keys()].sort();
  if (!keys.length) return;

  const span = (CAL_END - CAL_START) * 60;
  const out = document.createDocumentFragment();

  // Time axis.
  const axis = el('div', 'cal-row cal-axis');
  axis.setAttribute('aria-hidden', 'true');
  axis.append(el('span'));
  const ticks = el('span', 'cal-strip');
  for (let h = CAL_START; h <= CAL_END; h += 3) {
    const t = el('span', `cal-tick${h % 6 ? ' minor' : ''}`, h % 12 === 0 ? (h === 12 ? '12p' : '12a') : `${h % 12}${h < 12 ? 'a' : 'p'}`);
    t.style.left = `${(h - CAL_START) * 60 / span * 100}%`;
    ticks.append(t);
  }
  axis.append(ticks, el('span'));
  out.append(axis);

  const list = el('ol', 'cal-days');
  const first = keyDate(keys[0]), last = keyDate(keys[keys.length - 1]);
  let off = 0;
  const flushOff = () => {
    if (!off) return;
    list.append(el('li', 'cal-off', `· ${off} day${off === 1 ? '' : 's'} off ·`));
    off = 0;
  };
  for (let d = first; d <= last; d = new Date(d.getTime() + 864e5)) {
    const key = d.toISOString().slice(0, 10);
    const work = days.get(key);
    if (!work) { off++; continue; }
    flushOff();

    const hours = work.reduce((a, w) => a + w.len, 0) / 60;
    const row = el('li', 'cal-row');
    const label = el('span', 'cal-date');
    label.append(el('span', 'cal-wd', keyLabel(key, { weekday: 'short' }) + ' '), keyLabel(key, { month: 'short', day: 'numeric' }));
    label.setAttribute('aria-hidden', 'true');

    const strip = el('span', 'cal-strip');
    strip.setAttribute('aria-hidden', 'true');
    for (const w of work) {
      const start = Math.max(w.minute - w.len, CAL_START * 60), end = Math.min(w.minute, CAL_END * 60);
      if (end <= start) continue;
      const b = el('span', `cal-block${w.playtest ? ' playtest' : ''}`);
      b.style.left = `${(start - CAL_START * 60) / span * 100}%`;
      b.style.width = `${(end - start) / span * 100}%`;
      b.title = `${clockFmt.format(new Date(w.date))} · ${w.subject}`;
      strip.append(b);
    }

    const total = el('span', 'cal-hours', hoursText(hours));
    total.setAttribute('aria-hidden', 'true');
    const said = el('span', 'sr-only',
      `${keyLabel(key, { weekday: 'long', month: 'long', day: 'numeric' })}: about ${hoursText(hours).replace(' h', ' hours')}, ` +
      (work.length === 1
        ? `1 commit at ${clockFmt.format(new Date(work[0].date))}.`
        : `${work.length} commits between ${clockFmt.format(new Date(work[0].date))} and ${clockFmt.format(new Date(work[work.length - 1].date))}.`));
    row.append(said, label, strip, total);
    list.append(row);
  }
  out.append(list);

  const legend = el('p', 'cal-legend');
  legend.append(
    el('span', 'cal-key'), ` commit (${MIN_PER_GAME_COMMIT} min)`,
    el('span', 'cal-key playtest'), ` play-test (${MIN_PER_PLAYTEST} min)`,
  );
  legend.setAttribute('aria-hidden', 'true');
  out.append(legend);

  box.replaceChildren(out);
}

/** The number of commits in a repo, from the last page of a one-per-page listing. */
async function countCommits(/** @type {string} */ repo) {
  const res = await fetch(`https://api.github.com/repos/${repo}/commits?per_page=1`);
  if (!res.ok) return null;
  const last = res.headers.get('Link')?.match(/[?&]page=(\d+)>; rel="last"/);
  return last ? Number(last[1]) : (await res.json()).length;
}

async function loadGame() {
  /** @type {{ head?: string | null, commits?: { date: string, subject: string }[] }} */
  let data = {};
  try {
    const res = await fetch('/build/data.json', { cache: 'no-cache' });
    if (res.ok) data = await res.json();
  } catch { /* fall back to the page's numbers */ }
  state.game = data.commits ?? [];
  show();
  if (!data.head) return; // without a deployed log there is nothing to be newer than

  // Game commits made since the last deploy (60 GitHub requests an hour per visitor).
  try {
    const res = await fetch(`https://api.github.com/repos/${GAME_REPO}/commits?per_page=50`);
    if (!res.ok) return;
    /** @type {{ sha: string, commit: { message: string, author: { date: string } } }[]} */
    const list = await res.json();
    const fresh = [];
    for (const c of list) {
      if (c.sha === data.head) break;
      fresh.push({ date: c.commit.author.date, subject: parseMessage(c.commit.message).subject });
    }
    if (fresh.length) { state.game = state.game.concat(fresh.reverse()); show(); }
  } catch { /* keep the data.json numbers */ }
}

async function loadSite() {
  try {
    const n = await countCommits(SITE_REPO);
    if (n) { state.siteCommits = n; show(); }
  } catch { /* keep the page's number */ }
}

loadGame();
loadSite();
