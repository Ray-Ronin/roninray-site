// @ts-check
// Play old versions page: one card per playable version, from public/build/data.json (made by scripts/build.mjs at
// deploy time from content/versions.json). Each version is the game's files at that commit, served at /versions/<id>/;
// this list is /versions/ itself (public/versions/index.html).

const TZ = 'America/Chicago';
// Old versions open in a new tab so this list stays where you left it.
const NEW_TAB = { target: '_blank', rel: 'noopener' };

/** @param {string} iso */
const day = iso => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: TZ });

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

/**
 * @typedef {{ id: string, tag: string, date: string, title: string, about: string, note?: string, modes?: { label: string, query: string }[] }} Version
 */

async function main() {
  const box = /** @type {HTMLElement} */ (document.getElementById('versions'));
  const status = /** @type {HTMLElement} */ (document.getElementById('versions-status'));
  try {
    const res = await fetch('/build/data.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(String(res.status));
    /** @type {{ versions?: Version[] }} */
    const data = await res.json();
    const versions = data.versions ?? [];
    box.replaceChildren(...versions.map(v => h('article', { class: 'version', id: `v-${v.id}` },
      h('div', { class: 'v-head' }, h('span', { class: 'tag kind-session' }, v.tag), h('span', {}, day(v.date))),
      h('h3', {}, v.title),
      h('p', {}, v.about),
      v.note ? h('p', { class: 'v-note' }, v.note) : null,
      h('div', { class: 'v-play' },
        h('a', { class: 'play', href: `/versions/${v.id}/`, ...NEW_TAB }, 'PLAY'),
        (v.modes ?? []).map(m => h('a', { class: 'play alt', href: `/versions/${v.id}/${m.query}`, ...NEW_TAB }, m.label)),
      ),
    )));
    status.textContent = versions.length ? `${versions.length} playable versions.` : 'No playable versions yet.';
  } catch {
    status.textContent = "The list of versions couldn't load. Try reloading the page.";
  }
}

main();
