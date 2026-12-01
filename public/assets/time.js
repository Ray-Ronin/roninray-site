// @ts-check
// Tools & methods page, "How long it took": recounts commits and play-tests and fills in the hours and bars.
//   Game commits: /build/data.json (rebuilt on every deploy), plus any newer ones from GitHub, the same way the build log does.
//   Website commits: GitHub's count for this site's own repo.
//   Play-tests: every CP-<letter> named in a game commit subject.
// The numbers written in the page are the fallback if any of this can't load.
import { parseMessage } from './buildlog.js';

const GAME_REPO = 'Ray-Ronin/hogg-squash';
const SITE_REPO = 'Ray-Ronin/roninray-site';
/** Minutes of my time per commit, game or website: asking Claude, reading what it did, trying it, approving it. */
const MIN_PER_COMMIT = 10;
/** Minutes per play-test: playing, writing notes, deciding what to fix. */
const MIN_PER_PLAYTEST = 30;
/** One-time estimates that aren't in any commits. */
const RESEARCH_HOURS = 4;
const OUTSIDE_WRITING_HOURS = 3;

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

function show() {
  const parts = {
    research: RESEARCH_HOURS,
    writing: OUTSIDE_WRITING_HOURS,
    site: state.siteCommits * MIN_PER_COMMIT / 60,
    game: 0,
    playtests: 0,
  };
  const game = state.game;
  if (game?.length) {
    const playtests = new Set(game.flatMap(c => [...c.subject.matchAll(/\bCP-([A-Z])\b/g)].map(m => m[1]))).size;
    parts.game = game.length * MIN_PER_COMMIT / 60;
    parts.playtests = playtests * MIN_PER_PLAYTEST / 60;
    fill('commits', game.length);
    fill('playtests', playtests);
    fill('commit-hours', Math.round(parts.game));
    fill('playtest-hours', Math.round(parts.playtests));
    fill('first', day(game[0].date, false));
    fill('last', day(game[game.length - 1].date, true));
  } else {
    return; // without the game's history, keep the page's numbers
  }
  fill('site-commits', state.siteCommits);
  fill('site-hours', Math.round(parts.site));
  const total = Object.values(parts).reduce((a, b) => a + b, 0);
  fill('total', Math.round(total));
  for (const li of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('.time-rows [data-part]'))) {
    const hours = parts[/** @type {keyof typeof parts} */ (li.dataset.part)] ?? 0;
    li.style.setProperty('--w', `${Math.round(hours / total * 100)}%`);
  }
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
