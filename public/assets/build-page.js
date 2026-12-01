// @ts-check
// Build log page: renders public/build/data.json (made by scripts/build.mjs at deploy time),
// then asks GitHub for anything committed to the game since that deploy.
import { parseMessage, groupCommits } from './buildlog.js';

const REPO = 'Ray-Ronin/hogg-squash';
const KIND_LABEL = { setup: 'SETUP', prep: 'PREP', session: 'SESSION', checkpoint: 'PLAY-TEST', art: 'ART' };
const TZ = 'America/Chicago';
// GitHub and old-version links open in a new tab so the log stays where you left it.
const NEW_TAB = { target: '_blank', rel: 'noopener' };

/** @param {string} iso @param {boolean} [year] */
const day = (iso, year = false) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year && { year: 'numeric' }), timeZone: TZ });
/** @param {string} iso */
const time = iso => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ });

/**
 * Small element builder. Text is always added as text, never as HTML.
 * @param {string} tag @param {Record<string, any>} [attrs] @param {...any} kids
 */
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v; else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid);
  return el;
}
/** @param {string} id */
const $ = id => /** @type {HTMLElement} */ (document.getElementById(id));
// The research step is written by hand in index.html; keep it at the top when the log is rebuilt.
const research = document.getElementById('step-research');

/** @param {any} data */
function render(data) {
  /** @type {import('./buildlog.js').Commit[]} */
  const commits = data.commits;
  const groups = groupCommits(commits);
  const byTag = new Map((data.versions ?? []).map((/** @type {any} */ v) => [v.tag, v]));
  /** @type {Record<string, { text: string, draft?: boolean }>} */
  const reflections = data.reflections ?? {};
  // A tag can come back later in the log (CP-F was replayed). Its anchor goes on the first step, its reflection on the last.
  const lastOfTag = new Map(groups.map((g, i) => [g.tag, i]));
  const usedIds = new Set();

  document.getElementById('commit-count')?.replaceChildren(commits.length.toLocaleString('en-US'));

  // The log, oldest first
  $('log').replaceChildren(...(research ? [research] : []), ...groups.map((g, i) => {
    const first = g.commits[0].date, last = g.commits[g.commits.length - 1].date;
    const when = day(first) === day(last) ? day(first, true) : `${day(first)} – ${day(last, true)}`;
    const v = g.tag ? byTag.get(g.tag) : null;
    const id = i === groups.length - 1 ? 'latest' : `step-${g.tag ?? 'setup'}`;
    const firstUse = !usedIds.has(id);
    usedIds.add(id);
    const reflection = g.tag && lastOfTag.get(g.tag) === i ? reflections[g.tag] : null;
    return h('li', { class: `step${g.kind === 'checkpoint' ? ' step-checkpoint' : ''}`, id: firstUse ? id : null },
      h('div', { class: 'step-side' },
        h('span', { class: `tag kind-${g.kind}` }, g.tag ?? 'GO'),
        h('span', { class: 'kind' }, KIND_LABEL[/** @type {keyof KIND_LABEL} */ (g.kind)] ?? ''),
      ),
      h('div', { class: 'step-body' },
        h('h3', {}, h('button', { type: 'button', class: 'step-toggle', 'aria-expanded': 'true' }, g.title)),
        h('p', { class: 'step-date' }, `${when} · ${g.commits.length} commit${g.commits.length === 1 ? '' : 's'}`),
        h('ol', { class: 'commits' }, g.commits.map(c => h('li', { class: 'commit' },
          h('p', { class: 'sum' }, c.live ? h('span', { class: 'new' }, 'NEW') : null, c.summary || c.subject),
          h('p', { class: 'meta' },
            h('a', { href: `https://github.com/${REPO}/commit/${c.hash}`, ...NEW_TAB }, h('code', {}, c.short)),
            ` · ${day(c.date)}, ${time(c.date)}`, c.summary ? ` · ${c.subject}` : null),
          c.details ? h('details', {}, h('summary', {}, 'Technical notes'), h('pre', {}, c.details)) : null,
        ))),
        reflection ? h('div', { class: `reflection${reflection.draft ? ' draft' : ''}` },
          h('p', { class: 'reflection-label' }, 'MY REFLECTION'),
          h('p', {}, reflection.text),
        ) : null,
        v ? h('a', { class: 'play', href: `/versions/${v.id}/`, ...NEW_TAB }, 'Play this version') : null,
      ),
    );
  }));


  if (data.generatedAt) $('updated').textContent = `Log rebuilt ${day(data.generatedAt, true)}. Newer commits appear here as soon as they're on GitHub.`;
}

/** Show or hide one step's commits. @param {Element} step @param {boolean} collapsed */
function setCollapsed(step, collapsed) {
  step.classList.toggle('collapsed', collapsed);
  step.querySelector('.step-toggle')?.setAttribute('aria-expanded', String(!collapsed));
}

// Clicking a step's title collapses or expands that step. Steps start expanded.
$('log').addEventListener('click', e => {
  const btn = /** @type {Element} */ (e.target).closest('.step-toggle');
  const step = btn?.closest('.step');
  if (step) setCollapsed(step, !step.classList.contains('collapsed'));
});

// Collapse or expand every step at once.
$('log-toggle').addEventListener('click', e => {
  const btn = /** @type {HTMLButtonElement} */ (e.currentTarget);
  const collapse = btn.getAttribute('aria-expanded') === 'true';
  for (const step of $('log').querySelectorAll('.step')) setCollapsed(step, collapse);
  btn.setAttribute('aria-expanded', String(!collapse));
  btn.textContent = collapse ? 'EXPAND ALL' : 'COLLAPSE ALL';
});

async function main() {
  /** @type {any} */
  let data = null;
  try {
    const res = await fetch('/build/data.json', { cache: 'no-cache' });
    if (res.ok) data = await res.json();
  } catch { /* fall through to GitHub only */ }
  if (data) render(data);
  else data = { commits: [], versions: [], head: null };

  // Anything committed since the last deploy comes straight from GitHub (60 requests an hour per visitor).
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/commits?per_page=50`);
    if (!res.ok) throw new Error(String(res.status));
    /** @type {{ sha: string, commit: { message: string, author: { date: string } } }[]} */
    const list = await res.json();
    const fresh = [];
    for (const c of list) {
      if (c.sha === data.head) break;
      // Only mark commits NEW when there is a deployed log to be newer than.
      fresh.push({ hash: c.sha, short: c.sha.slice(0, 7), date: c.commit.author.date, ...parseMessage(c.commit.message), live: Boolean(data.head) });
    }
    if (fresh.length) {
      data.commits = data.commits.concat(fresh.reverse());
      render(data);
    }
  } catch {
    if (!data.commits.length) $('updated').textContent = "The build log couldn't load. The full history is on GitHub.";
  }
}

main();
