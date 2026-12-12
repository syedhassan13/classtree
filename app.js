'use strict';
/* ------------------------------------------------------------------ *
 * Functions injected into Classroom pages (must be self-contained).
 * ------------------------------------------------------------------ */

const SCANNER_VERSION = 3;

// Runs on the course's Classwork tab: scrolls to load everything and returns
// { items: [{topic, id, title, url, files, expanded}], meta } in page order.
// Detection uses layered rules: the ORIGINAL rule is always tried first and the backup
// rules only run when the rule before them finds nothing.
async function injectedListItems(opts) {
  opts = opts || {};
  const patient = !!opts.patient, slow = opts.slow ? 2 : 1;
  const longWait = (patient || opts.slow) ? 3 : 1;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const main = document.querySelector('main') || document.body;
  const prefix = (location.pathname.match(/^\/u\/\d+/) || [''])[0];
  const courseId = (location.pathname.match(/\/(?:w|c)\/([^\/?#]+)/) || [])[1];
  const meta = {
    version: 3 /* keep equal to SCANNER_VERSION */, itemRule: null, topicRule: null, attachRule: 'links', moreRule: 'view-more',
    backupUsed: false, ruleCounts: { items: {}, topics: {} }
  };

  // 0. wait (up to 30 s) until the page has actually rendered its items
  const altRendered = () => !!main.querySelector('a[href*="/details"]')
    || main.querySelectorAll('li [aria-expanded],[role="listitem"] [aria-expanded]').length > 3;
  for (let i = 0; i < 60 * longWait; i++) {
    if (main.querySelector('[data-stream-item-id]')) break;
    if (i >= 30 && altRendered()) break;           // backup: page uses different markup
    await sleep(500);
  }

  // 1. scroll until the page stops growing (lazy loading)
  const scrollers = () => [document.scrollingElement, ...main.querySelectorAll('*')]
    .filter(e => e && e.scrollHeight > e.clientHeight + 50);
  let last = -1, same = 0;
  for (let i = 0; i < 80 && same < 3; i++) {
    let h = 0;
    for (const s of scrollers()) { s.scrollTop = s.scrollHeight; h += s.scrollHeight; }
    await sleep(800 * slow);
    if (h === last) same++; else { same = 0; last = h; }
  }
  for (const s of scrollers()) s.scrollTop = 0;

  // 1b. each topic shows a few items and a "View more" button: click until the item count stops growing
  const primaryCount = () => new Set([...main.querySelectorAll('[data-stream-item-id]')].map(e => e.getAttribute('data-stream-item-id'))).size;
  const itemCount = () => primaryCount() || main.querySelectorAll('li [aria-expanded],[role="listitem"] [aria-expanded]').length;
  const isMore = b => {
    const t = (b.innerText || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
    return t.length < 40 && /view\s*more/i.test(t);
  };
  // backup: other wording / languages ("Show more", "Voir plus", ...). Never matches menu buttons like "More options".
  const isMoreAlt = b => {
    const t = (b.innerText || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
    return t.length < 40 && /(view|show|load|see)\s*more|ver\s*m[aá]s|voir\s*plus|mehr\s*anzeigen|ver\s*mais|mostra\s*altro/i.test(t);
  };
  let prevCount = -1, stableRounds = 0;
  for (let round = 0; round < 40 && stableRounds < 3; round++) {
    const buttons = [...main.querySelectorAll('button,[role="button"]')];
    let more = buttons.filter(isMore);
    if (!more.length) { more = buttons.filter(isMoreAlt); if (more.length) meta.moreRule = 'alt-text'; }
    if (!more.length) break;
    for (const b of more) {
      try { b.scrollIntoView({ block: 'center' }); b.click(); } catch (e) {}
      await sleep(80);
    }
    await sleep(1500 * slow);
    const c = itemCount();
    if (c === prevCount) stableRounds++; else { stableRounds = 0; prevCount = c; }
  }
  window.scrollTo(0, 0);

  // 2a. ITEM rules. Each returns Map(containerElement -> {id, url|null, numeric}).
  const detailsRe = /\/c\/([^\/?#]+)\/(a|m|sa|mc)\/([^\/?#]+)/;
  const rowOf = el => el.closest('li,[role="listitem"]');
  const inChrome = el => !!el.closest('nav,header,aside,[role="navigation"],[role="banner"]');
  const itemRules = [
    // rule 1 = the original rule: <li> that contains an element with data-stream-item-id
    ['id-tag', () => {
      const m = new Map(), ids = new Set();
      for (const li of main.querySelectorAll('li')) {
        const el = li.querySelector('[data-stream-item-id]');
        if (!el) continue;
        const id = el.getAttribute('data-stream-item-id');
        if (!id || ids.has(id)) continue;
        ids.add(id); m.set(li, { id, url: null, numeric: true });
      }
      return m;
    }],
    // rule 2: any data-*id attribute whose value is different for every list row
    ['id-attr', () => {
      const per = new Map();
      for (const el of main.querySelectorAll('*')) {
        for (const at of el.attributes) {
          if (!/^data-.*id$/.test(at.name) || !/^[\w-]{5,}$/.test(at.value)) continue;
          const c = rowOf(el);
          if (!c || inChrome(c)) continue;
          const o = per.get(c) || per.set(c, {}).get(c);
          if (!(at.name in o)) o[at.name] = at.value;
        }
      }
      const names = {};
      for (const o of per.values()) for (const k in o) (names[k] = names[k] || []).push(o[k]);
      let best = null, bestN = 1;
      for (const k in names) { const v = names[k]; if (v.length > bestN && new Set(v).size >= v.length * 0.9) { best = k; bestN = v.length; } }
      const m = new Map(), ids = new Set();
      if (!best) return m;
      const distinctIn = p => new Set([...p.querySelectorAll('[' + best + ']')].map(e => e.getAttribute(best))).size;
      for (const [c, o] of per) {
        const id = o[best];
        if (!id || ids.has(id)) continue;
        // the attachments may live outside the innermost row: use the outermost row that still contains only this item
        let top = c;
        for (let p = top.parentElement && rowOf(top.parentElement); p && p !== main && !inChrome(p); p = p.parentElement && rowOf(p.parentElement)) {
          if (distinctIn(p) > 1) break;
          top = p;
        }
        ids.add(id); m.set(top, { id, url: null, numeric: /^\d{6,}$/.test(id) });
      }
      return m;
    }],
    // rule 3: rows that contain a link to an item page (/c/<course>/<a|m|sa|mc>/<id>)
    ['links', () => {
      const m = new Map(), ids = new Set();
      for (const a of main.querySelectorAll('a[href]')) {
        const mm = a.href.match(detailsRe);
        if (!mm || ids.has(mm[3])) continue;
        const c = rowOf(a) || a.parentElement;
        if (!c || m.has(c)) continue;
        ids.add(mm[3]);
        m.set(c, { id: mm[3], url: `${location.origin}${prefix}/c/${mm[1]}/${mm[2]}/${mm[3]}/details`, numeric: false });
      }
      return m;
    }],
    // rule 4: purely structural: list rows that have an expandable header (the most common nesting level wins)
    ['structure', () => {
      const cands = [...main.querySelectorAll('li,[role="listitem"]')].filter(li =>
        !inChrome(li) && (li.querySelector('[aria-expanded]') || li.querySelector('[role="button"]')) && (li.innerText || '').trim());
      const set = new Set(cands);
      const depth = c => { let d = 0; for (let p = c.parentElement; p && p !== main; p = p.parentElement) if (set.has(p)) d++; return d; };
      const byDepth = new Map();
      for (const c of cands) { const d = depth(c); (byDepth.get(d) || byDepth.set(d, []).get(d)).push(c); }
      let best = [];
      for (const arr of byDepth.values()) if (arr.length > best.length) best = arr;
      // prefer the outermost level that still has (almost) as many rows as the most common level
      let bestDepth = Infinity;
      for (const [d, arr] of byDepth) if (arr.length >= best.length * 0.9 && d < bestDepth) { bestDepth = d; best = arr; }
      const m = new Map();
      best.forEach((c, i) => m.set(c, { id: 's' + i, url: '', numeric: false }));
      return m;
    }]
  ];
  let itemMap = null;
  const found = [];
  for (const [name, fn] of itemRules) {
    let r; try { r = fn(); } catch (e) { r = new Map(); }
    meta.ruleCounts.items[name] = r.size;
    found.push([name, r]);
  }
  let pick = found.find(f => f[1].size) || null;
  if (pick) {
    // the first rule that finds anything wins, UNLESS a later rule finds at least twice as many items:
    // then the first rule only matched part of the page (for example after a partial redesign)
    const at = found.indexOf(pick);
    const better = found.find((f, i) => i > at && f[1].size >= Math.max(pick[1].size * 2, pick[1].size + 3));
    if (better) { meta.partialRule = `${pick[0]}:${pick[1].size}`; pick = better; }
    itemMap = pick[1]; meta.itemRule = pick[0];
  }
  if (!itemMap) itemMap = new Map();
  const usedBackup = !!meta.itemRule && meta.itemRule !== 'id-tag';

  // 2b. TOPIC rules. Each returns Map(headingElement -> text); first rule with any result wins.
  const lineOf = n => (n.innerText || n.textContent || '').trim().split('\n')[0].trim();
  const inItem = n => { for (const c of itemMap.keys()) if (c.contains(n)) return true; return false; };
  const topicRules = [
    // rule 1 = the original rule: every <h2> is a topic
    ['h2', () => { const m = new Map(); for (const h of main.querySelectorAll('h2')) { const t = lineOf(h); if (t) m.set(h, t); } return m; }],
    // rule 2: other heading levels / role="heading"
    ['heading', () => {
      const m = new Map();
      for (const h of main.querySelectorAll('h3,h4,[role="heading"]')) {
        if (inItem(h) || inChrome(h)) continue;
        const t = lineOf(h); if (t && t.length < 100) m.set(h, t);
      }
      return m;
    }],
    // rule 3: labelled sections / groups / <details> summaries
    ['region', () => {
      const m = new Map();
      for (const r of main.querySelectorAll('[role="region"][aria-label],[role="group"][aria-label],section[aria-label],details>summary')) {
        if (inItem(r) || inChrome(r)) continue;
        const t = (r.getAttribute('aria-label') || lineOf(r)).trim(); if (t && t.length < 100) m.set(r, t);
      }
      return m;
    }]
  ];
  let topicMap = null;
  for (const [name, fn] of topicRules) {
    let r; try { r = fn(); } catch (e) { r = new Map(); }
    meta.ruleCounts.topics[name] = r.size;
    if (!topicMap && r.size) { topicMap = r; meta.topicRule = name; }
  }
  // rule 4: nearest short text block before an item's list (only if nothing else found)
  const siblingTopic = c => {
    for (let cur = c, d = 0; cur && cur !== main && d < 8; cur = cur.parentElement, d++) {
      for (let s = cur.previousElementSibling; s; s = s.previousElementSibling) {
        let hasItem = false;
        for (const k of itemMap.keys()) if (s === k || s.contains(k)) { hasItem = true; break; }
        if (hasItem) continue;
        const t = lineOf(s); if (t && t.length < 100) return t;
      }
    }
    return '';
  };
  const useSibling = !topicMap && itemMap.size > 0;

  // 2c. walk in document order: topic nodes set the current topic, item nodes become items
  const out = [], lis = [];
  let topic = '';
  const walker = document.createTreeWalker(main, NodeFilter.SHOW_ELEMENT);
  let n;
  while ((n = walker.nextNode())) {
    if (topicMap && topicMap.has(n)) { topic = topicMap.get(n); continue; }
    const info = itemMap.get(n);
    if (!info) continue;
    const lines = (n.innerText || '').split('\n').map(s => s.trim()).filter(Boolean);
    const label = (lines[0] || '').toLowerCase();
    // line 1 is usually an icon name ("book", "assignment"); title follows it
    const title = (lines[1] && /^[a-z_]+$/.test(lines[1]) ? lines[2] : lines[1]) || '';
    const kind = /material/.test(label) ? 'm' : /question/.test(label) ? 'sa' : 'a';
    const url = info.url !== null ? info.url : (info.numeric ? `${location.origin}${prefix}/c/${courseId}/${kind}/${btoa(info.id)}/details` : '');
    if (useSibling) topic = siblingTopic(n);
    out.push({ topic, id: info.id, title, url });
    lis.push(n);
  }
  if (useSibling) {
    meta.ruleCounts.topics.sibling = new Set(out.map(o => o.topic).filter(Boolean)).size;
    if (meta.ruleCounts.topics.sibling) meta.topicRule = 'sibling';
  }
  meta.backupUsed = usedBackup || (!!meta.topicRule && meta.topicRule !== 'h2');

  // 3. expand each item in place (like clicking it) and read its attachments
  const ownHost = /(^|\.)(google\.[a-z.]+|gstatic\.com|googleusercontent\.com|googleapis\.com)$/;
  const classify = a => {
    let href = a.href, u;
    try {
      u = new URL(href);
      if (/(^|\.)google\.[a-z.]+$/.test(u.hostname) && u.pathname === '/url') {
        href = u.searchParams.get('q') || u.searchParams.get('url') || href;
        u = new URL(href);
      }
    } catch (e) { return null; }
    let kind = null, id = null, m;
    if ((m = href.match(/drive\.google\.com\/file\/d\/([\w-]+)/))) { kind = 'file'; id = m[1]; }
    else if ((m = href.match(/drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([\w-]+)/))) { kind = 'file'; id = m[1]; }
    else if ((m = href.match(/docs\.google\.com\/(document|presentation|spreadsheets)\/d\/([\w-]+)/))) { kind = m[1]; id = m[2]; }
    else if (/drive\.google\.com\/drive\/folders\//.test(href)) { kind = 'folder'; id = href; }
    else if (/forms\.gle|docs\.google\.com\/forms/.test(href)) { kind = 'link'; id = href; }
    else if (/^https?:$/.test(u.protocol) && !ownHost.test(u.hostname)) { kind = 'link'; id = href; }
    if (!kind) return null;
    const title = (a.getAttribute('aria-label') || a.innerText || '').trim().split('\n')[0]
      .replace(/^Attachment:\s*([^:]{1,25}:\s*)?/i, '');
    return { kind, id, title, url: href };
  };
  // header = the clickable row that expands an item. Backup rules only apply when item detection used a backup rule.
  const findHeader = li => li.querySelector('[role="button"][aria-expanded]')
    || (usedBackup ? (li.querySelector('[aria-expanded]:not([aria-haspopup])')
        || li.querySelector('[role="button"]:not([aria-haspopup]),button:not([aria-haspopup])')
        || li.firstElementChild) : null);
  const detailsBody = li => [...li.querySelectorAll('a[href]')].some(a => /\/details(\?|$)/.test(a.href));
  const altBody = li => {
    const h = findHeader(li);
    const open = h && h.getAttribute('aria-expanded') === 'true' && (li.innerText || '').length > ((h.innerText) || '').length + 5;
    return !!open || [...li.querySelectorAll('a[href]')].some(a => classify(a));
  };
  const hasBody = li => detailsBody(li) || (usedBackup && altBody(li));

  // 3a. open every item; Classroom then loads their attachments in parallel
  const opened = [];
  for (const li of lis) {
    const hdr = findHeader(li);
    if (hdr && hdr.getAttribute('aria-expanded') !== 'true') {
      try { hdr.click(); opened.push(hdr); } catch (e) {}
      await sleep(120);
    }
  }
  // patient mode: measure how slowly the first item opens and scale every later wait by it
  let scale = 1;
  if (patient && lis.length) {
    const t1 = Date.now();
    for (let i = 0; i < 120 && !hasBody(lis[0]); i++) await sleep(250);
    scale = Math.min(5, Math.max(1, (Date.now() - t1 + 1000) / 1500));
  }
  // 3b. wait until every item shows its body and the number of attachments stops changing
  const attachCount = () => lis.reduce((s, li) => s + [...li.querySelectorAll('a[href]')].filter(a => classify(a)).length, 0);
  const stableNeeded = patient ? Math.round(16 * scale * slow) : 8;     // x0.5 s
  const capMs = patient ? 240000 * slow : 60000;
  let lastN = -1, stableFor = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < capMs) {
    await sleep(500);
    const n2 = attachCount();
    const allOpen = lis.every(hasBody) || (usedBackup && Date.now() - t0 > 15000);
    if (n2 === lastN && allOpen) { if (++stableFor >= stableNeeded) break; } else { stableFor = 0; lastN = n2; }
  }
  // 3c. read each item
  let deep = usedBackup; // backup attachment rule: look for Drive ids anywhere in the item's HTML
  const deepFiles = li => {
    const html = li.innerHTML.replace(/&amp;/g, '&');
    const res = [], seenD = new Set();
    const add = (kind, id) => { if (!seenD.has(kind + id)) { seenD.add(kind + id); res.push({ kind, id, title: '', url: '' }); } };
    let m, re = /drive\.google\.com\/file\/d\/([\w-]{10,})/g;
    while ((m = re.exec(html))) add('file', m[1]);
    re = /docs\.google\.com\/(document|presentation|spreadsheets)\/d\/([\w-]{10,})/g;
    while ((m = re.exec(html))) add(m[1], m[2]);
    re = /drive\.google\.com\/(?:open|uc)\?(?:[^"'#<>]*&)?id=([\w-]{10,})/g;
    while ((m = re.exec(html))) add('file', m[1]);
    return res;
  };
  const readItem = k => {
    const li = lis[k];
    const files = [], seenF = new Set();
    for (const a of li.querySelectorAll('a[href]')) {
      const f = classify(a);
      if (f && !seenF.has(f.kind + f.id)) { seenF.add(f.kind + f.id); files.push(f); }
    }
    if (deep && !files.length) for (const f of deepFiles(li)) files.push(f);
    out[k].files = files;
    out[k].expanded = hasBody(li);
  };
  const readAll = () => { for (let k = 0; k < out.length; k++) readItem(k); };
  const signature = () => out.map(o => o.files.map(f => f.kind + f.id).join(',')).join('|');
  readAll();
  // every item came back empty although items exist: the link markup probably changed, so use the HTML scan
  if (!deep && out.length >= 5 && out.every(o => !o.files.length)) {
    deep = true; meta.attachRule = 'html-scan'; readAll();
    if (out.every(o => !o.files.length)) meta.attachRule = 'links';
  }
  if (usedBackup) meta.attachRule = 'html-scan+links';

  if (patient) {
    // repeated passes: stop only when two passes in a row give an identical result
    let prev = signature();
    for (let pass = 0; pass < 6; pass++) {
      await sleep(3000 * scale * slow);
      readAll();
      const cur = signature();
      if (cur === prev) break;
      prev = cur;
    }
    // targeted retry for items that still show nothing: close and re-open them all, then wait again
    const empties = out.map((o, k) => k).filter(k => !out[k].files.length);
    if (empties.length) {
      for (const k of empties) {
        const hdr = findHeader(lis[k]);
        if (hdr) { try { hdr.click(); await sleep(150); hdr.click(); } catch (e) {} }
        await sleep(100);
      }
      let lastE = -1, stableE = 0;
      const tE = Date.now();
      while (Date.now() - tE < 30000 * scale * slow) {
        await sleep(500);
        const n3 = empties.reduce((c, k) => c + [...lis[k].querySelectorAll('a[href]')].filter(a => classify(a)).length, 0);
        if (n3 === lastE) { if (++stableE >= Math.round(10 * scale * slow)) break; } else { stableE = 0; lastE = n3; }
      }
      for (const k of empties) readItem(k);
    }
  }
  for (const hdr of opened) { try { hdr.click(); } catch (e) {} }
  meta.items = out.length;
  meta.topics = new Set(out.map(o => o.topic)).size;
  meta.notOpened = out.filter(o => !o.expanded).length;
  meta.attachments = out.reduce((s, o) => s + o.files.length, 0);
  return { items: out, meta };
}

// Structure-only snapshot of the page for bug reports. Contains NO names, titles or text from the course.
function injectedDiagnostics() {
  const main = document.querySelector('main') || document.body;
  const count = sel => { try { return main.querySelectorAll(sel).length; } catch (e) { return -1; } };
  const attrNames = {};
  for (const el of main.querySelectorAll('*')) for (const a of el.attributes) if (/^(data-|aria-|role)/.test(a.name)) attrNames[a.name] = (attrNames[a.name] || 0) + 1;
  const top = Object.entries(attrNames).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, v]) => `${k}:${v}`);
  const moreButtons = {};
  for (const b of main.querySelectorAll('button,[role="button"]')) {
    const t = (b.innerText || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
    if (t && t.length < 30 && /more|plus|m[aá]s|mehr|mais|altro/i.test(t)) moreButtons[t] = (moreButtons[t] || 0) + 1;
  }
  const li = main.querySelector('[data-stream-item-id]') ? main.querySelector('[data-stream-item-id]').closest('li') : main.querySelector('li [aria-expanded]') && main.querySelector('li [aria-expanded]').closest('li');
  const outline = (el, d = 0) => !el || d > 3 ? '' : `${el.tagName.toLowerCase()}[${[...el.attributes].map(a => a.name).filter(n => /^(data-|aria-|role)/.test(n)).join(',')}]` + (d < 3 && el.firstElementChild ? ' > ' + outline(el.firstElementChild, d + 1) : '');
  return {
    pathPattern: location.pathname.replace(/\/(c|w)\/[^\/]+/, '/$1/<id>').replace(/\/(a|m|sa|mc)\/[^\/]+/, '/$1/<id>'),
    lang: document.documentElement.lang, mainFound: !!document.querySelector('main'),
    counts: {
      h1: count('h1'), h2: count('h2'), h3: count('h3'), roleHeading: count('[role="heading"]'),
      li: count('li'), listitem: count('[role="listitem"]'), liWithExpanded: count('li [aria-expanded]'),
      streamItemId: new Set([...main.querySelectorAll('[data-stream-item-id]')].map(e => e.getAttribute('data-stream-item-id'))).size,
      detailsLinks: [...main.querySelectorAll('a[href]')].filter(a => /\/c\/[^\/]+\/(a|m|sa|mc)\/[^\/]+/.test(a.href)).length,
      driveFileLinks: [...main.querySelectorAll('a[href]')].filter(a => /drive\.google\.com\/file\/d\//.test(a.href)).length,
      docsLinks: [...main.querySelectorAll('a[href]')].filter(a => /docs\.google\.com\/(document|presentation|spreadsheets)\/d\//.test(a.href)).length,
      expandedTrue: count('[aria-expanded="true"]'), expandedFalse: count('[aria-expanded="false"]')
    },
    moreButtonLabels: moreButtons,
    topAttributeNames: top,
    firstItemOutline: li ? outline(li) : null
  };
}


// Runs on an item's details page: returns {title, files:[{kind,id,title,url}]}
async function injectedScrapeDetails(opts) {
  opts = opts || {};
  const mult = (opts.patient ? 2 : 1) * (opts.slow ? 2 : 1);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const ownHost = /(^|\.)(google\.[a-z.]+|gstatic\.com|googleusercontent\.com|googleapis\.com)$/;
  const collect = () => {
    const main = document.querySelector('main') || document.body;
    const res = [], seen = new Set();
    for (const a of main.querySelectorAll('a[href]')) {
      let href = a.href, u;
      try {
        u = new URL(href);
        if (u.hostname === 'www.google.com' && u.pathname === '/url') {
          href = u.searchParams.get('q') || u.searchParams.get('url') || href;
          u = new URL(href);
        }
      } catch (e) { continue; }
      let kind = null, id = null, m;
      if ((m = href.match(/drive\.google\.com\/file\/d\/([\w-]+)/))) { kind = 'file'; id = m[1]; }
      else if ((m = href.match(/drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([\w-]+)/))) { kind = 'file'; id = m[1]; }
      else if ((m = href.match(/docs\.google\.com\/(document|presentation|spreadsheets)\/d\/([\w-]+)/))) { kind = m[1]; id = m[2]; }
      else if (/drive\.google\.com\/drive\/folders\//.test(href)) { kind = 'folder'; id = href; }
      else if (/^https?:$/.test(u.protocol) && !ownHost.test(u.hostname)) { kind = 'link'; id = href; }
      else if (/forms\.gle|docs\.google\.com\/forms/.test(href)) { kind = 'link'; id = href; }
      if (!kind || seen.has(kind + id)) continue;
      seen.add(kind + id);
      const title = (a.getAttribute('aria-label') || a.innerText || '').trim().split('\n')[0]
        .replace(/^Attachment:\s*([^:]{1,25}:\s*)?/i, '');
      res.push({ kind, id, title, url: href });
    }
    return res;
  };
  const start = Date.now();
  let lastCount = -1, stable = 0;
  while (Date.now() - start < 14000 * mult) {
    const c = collect().length;
    if (c > 0 && c === lastCount) { if (++stable >= 3) break; } else { stable = 0; lastCount = c; }
    if (c === 0 && Date.now() - start > 6000 * mult) break;
    await sleep(700);
  }
  const h1s = [...document.querySelectorAll('h1')];
  const h1 = h1s[h1s.length - 1];
  const title = ((h1 && h1.innerText) || document.title || '').replace(/\s*-\s*Google Classroom\s*$/i, '').trim();
  return { title, files: collect() };
}

// Debug helper: outline of what the page looks like to the scanner.
function injectedDebug() {
  const main = document.querySelector('main') || document.body;
  return {
    url: location.href,
    headings: [...main.querySelectorAll('h1,h2,h3,[role="heading"]')].slice(0, 200)
      .map(e => ({ tag: e.tagName, level: e.getAttribute('aria-level'), text: (e.innerText || '').trim().slice(0, 100) })),
    anchors: [...main.querySelectorAll('a[href]')].slice(0, 300)
      .map(a => ({ href: a.href.slice(0, 200), text: (a.innerText || '').trim().slice(0, 60) })),
    collapsed: main.querySelectorAll('[aria-expanded="false"]').length,
    scannerVersion: 2,
    streamItems: new Set([...main.querySelectorAll('[data-stream-item-id]')].map(e => e.getAttribute('data-stream-item-id'))).size,
    h2: main.querySelectorAll('h2').length,
    mainFound: !!document.querySelector('main')
  };
}

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */
const $ = id => document.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const san = s => (String(s).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim().slice(0, 120)) || '_';
const logHistory = [];
function log(msg, cls = '') {
  logHistory.push(`[${new Date().toLocaleTimeString()}] ${msg}`); if (logHistory.length > 500) logHistory.shift();
  const box = $('logBox');
  const line = document.createElement('div');
  if (cls) line.className = cls;
  line.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
  box.appendChild(line);
  box.scrollTop = box.scrollHeight;
}
// progress bar: a plain div, so it fills reliably in every theme (an HTML <progress> can stay empty after being "busy")
let barMax = 1, barDone = 0;
function drawBar() {
  const bar = $('progress');
  bar.classList.remove('busy');
  $('progressFill').style.width = Math.min(100, Math.round((barDone / Math.max(barMax, 1)) * 100)) + '%';
  bar.setAttribute('aria-valuemax', String(barMax)); bar.setAttribute('aria-valuenow', String(barDone));
}
function setStatus(text, done, total) {
  $('progText').textContent = text;
  if (total != null) { barMax = Math.max(total, 1); $('progTotal').textContent = '/' + total; }
  if (done != null) { barDone = done; $('progCount').textContent = done; }
  if (total != null || done != null) drawBar();
}
// scanning has no known total: show the bar as "busy"
function setBusy(text) {
  $('progText').textContent = text;
  $('progress').classList.add('busy'); $('progress').removeAttribute('aria-valuenow');
  $('progCount').textContent = '0'; $('progTotal').textContent = '';
}

/* ------------------------------------------------------------------ *
 * Activity: the friendly "What just happened" panel
 * (the full text log above stays available for bug reports)
 * ------------------------------------------------------------------ */
const activity = { stats: { items: 0, files: 0, folders: 0 }, files: [], steps: [], view: 'files' };
const SHOW_MAX = 100;
const STATE_TEXT = { saved: '✓ Saved', skipped: '✓ Already there', failed: '✗ Failed', retry: '↻ Trying again', paused: '⏸ Paused' };
const nowShort = () => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
let actTimer = 0;
function actRender() {
  if (actTimer) return;
  actTimer = setTimeout(() => { actTimer = 0; drawActivity(); }, 120); // calm repainting while 3 files finish at once
}
function actReset() {
  activity.stats = { items: 0, files: 0, folders: 0 }; activity.files = []; activity.steps = [];
  barMax = 1; barDone = 0; drawBar(); $('progCount').textContent = '0'; $('progTotal').textContent = '';
  drawActivity();
}
function actStat(k, v) { activity.stats[k] = v; actRender(); }
function actStep(title, detail = '', cls = '') { activity.steps.push({ title, detail, cls, time: nowShort() }); actRender(); }
function actFile(key, patch) {
  let e = activity.files.find(x => x.key === key);
  if (!e) activity.files.push(e = { key });
  Object.assign(e, patch); actRender();
}
function fileTypeLabel(name) {
  const m = /\.([A-Za-z0-9]{2,5})$/.exec(name || '');
  return m ? m[1].toUpperCase() : 'FILE';
}
function drawActivity() {
  $('statItems').textContent = activity.stats.items;
  $('statFiles').textContent = activity.stats.files;
  $('statFolders').textContent = activity.stats.folders;
  const fl = $('filesList'); fl.textContent = '';
  const rank = { failed: 0, retry: 1, paused: 1 };
  const sorted = activity.files.map((e, i) => [e, i]).sort((a, b) => (rank[a[0].state] ?? 2) - (rank[b[0].state] ?? 2) || a[1] - b[1]).map(x => x[0]);
  if (!sorted.length) {
    const p = document.createElement('div'); p.className = 'list-empty';
    p.textContent = 'Nothing yet. Press "Download my whole course" and your files will show up here.';
    fl.appendChild(p);
  }
  for (const e of sorted.slice(0, SHOW_MAX)) {
    const row = document.createElement('div'); row.className = 'row-item';
    const badge = document.createElement('div'); badge.className = 'badge'; badge.textContent = e.type || fileTypeLabel(e.name);
    const main = document.createElement('div'); main.className = 'ri-main';
    const t = document.createElement('div'); t.className = 'ri-title'; t.textContent = e.name || '';
    const s = document.createElement('div'); s.className = 'ri-sub'; s.textContent = e.note ? `${e.folder || ''}${e.folder ? ' — ' : ''}${e.note}` : (e.folder || '');
    main.append(t, s);
    const st = document.createElement('div'); st.className = 'ri-state ' + e.state; st.textContent = STATE_TEXT[e.state] || '';
    row.append(badge, main, st); fl.appendChild(row);
  }
  if (sorted.length > SHOW_MAX) {
    const f = document.createElement('p'); f.className = 'list-foot'; f.textContent = `Showing ${SHOW_MAX} of ${sorted.length} files (problems first). The full list is in the download report.`; fl.appendChild(f);
  } else if (sorted.length) {
    const f = document.createElement('p'); f.className = 'list-foot'; f.textContent = `Showing ${sorted.length} of ${sorted.length} files.`; fl.appendChild(f);
  }
  const sl = $('stepsList'); sl.textContent = '';
  if (!activity.steps.length) {
    const p = document.createElement('div'); p.className = 'list-empty'; p.textContent = 'The steps ClassTree takes will appear here.'; sl.appendChild(p);
  }
  for (const s of activity.steps) {
    const row = document.createElement('div'); row.className = 'step' + (s.cls ? ' ' + s.cls : '');
    const main = document.createElement('div'); main.className = 'ri-main';
    const t = document.createElement('div'); t.className = 'ri-title'; t.textContent = s.title;
    const d = document.createElement('div'); d.className = 'ri-sub'; d.textContent = s.detail;
    main.append(t, d);
    const tm = document.createElement('div'); tm.className = 'ri-time'; tm.textContent = s.time;
    row.append(main, tm); sl.appendChild(row);
  }
}
function showActivityView(v) {
  activity.view = v;
  $('filesList').style.display = v === 'files' ? '' : 'none';
  $('stepsList').style.display = v === 'steps' ? '' : 'none';
  for (const [id, on] of [['viewFiles', v === 'files'], ['viewSteps', v === 'steps']]) {
    $(id).classList.toggle('active', on); $(id).setAttribute('aria-pressed', String(on));
  }
}
$('viewFiles').onclick = () => showActivityView('files');
$('viewSteps').onclick = () => showActivityView('steps');
drawActivity();
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const k = i++; await fn(items[k], k); }
  }));
}
async function waitLoaded(tabId) {
  const tries = (settings.slowMode || settings.patientScan) ? 240 : 60; // x0.5 s
  await sleep(1200);
  for (let i = 0; i < tries; i++) {
    const t = await chrome.tabs.get(tabId);
    if (t.status === 'complete') return;
    await sleep(500);
  }
}
// directory handle persistence
const idb = () => new Promise((res, rej) => {
  const r = indexedDB.open('gcrdl', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
async function kvGet(k) { const db = await idb(); return new Promise(res => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); }); }
async function kvSet(k, v) { const db = await idb(); return new Promise(res => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = () => res(); }); }

/* ------------------------------------------------------------------ *
 * Settings (all OFF by default = the behaviour that already works)
 * ------------------------------------------------------------------ */
const DEFAULT_SETTINGS = {
  patientScan: false,     // repeated passes + targeted retry when reading attachments
  retryDownloads: false,  // retry failed files, stall detection
  pauseOffline: false,    // pause downloads while offline
  slowMode: false,        // doubled waits, one download at a time
  report: false           // download-report.txt + "Retry failed files"
};
let settings = { ...DEFAULT_SETTINGS };

function applySettingsToUI() {
  for (const k of Object.keys(DEFAULT_SETTINGS)) $('set_' + k).checked = !!settings[k];
}
async function loadSettings() {
  const { settings: saved } = await chrome.storage.local.get('settings');
  settings = { ...DEFAULT_SETTINGS, ...(saved || {}) };
  delete settings.separateWindow; // option was removed; ignore a value saved by an earlier version
  applySettingsToUI();
}
for (const k of Object.keys(DEFAULT_SETTINGS)) {
  $('set_' + k).addEventListener('change', async () => {
    settings[k] = $('set_' + k).checked;
    await chrome.storage.local.set({ settings });
    await updateRetryButton();
  });
}
$('resetSettings').onclick = async () => {
  settings = { ...DEFAULT_SETTINGS };
  await chrome.storage.local.set({ settings });
  applySettingsToUI();
  await updateRetryButton();
};
function showTab(name) {
  $('viewMain').style.display = name === 'main' ? '' : 'none';
  $('viewSettings').style.display = name === 'settings' ? '' : 'none';
  $('tabMain').classList.toggle('active', name === 'main');
  $('tabSettings').classList.toggle('active', name === 'settings');
  $('tabMain').setAttribute('aria-pressed', String(name === 'main'));
  $('tabSettings').setAttribute('aria-pressed', String(name === 'settings'));
}

/* ------------------------------------------------------------------ *
 * Themes (Classic is the default). Stored in chrome.storage.local as `ui`.
 * ------------------------------------------------------------------ */
const THEMES = [
  { id: 'classic', label: 'Classic', style: 'bold', bg: '#100E1A', card: '#191628', line: '#3A3554', text: '#F5F2FF', accent: '#C8FF4D', radius: '99px', shadow: '3px 3px 0 #8B6CFF' },
  { id: 'ocean', label: 'Ocean', style: 'bold', bg: '#0B1220', card: '#121C30', line: '#2D4064', text: '#F5F2FF', accent: '#5CE1E6', radius: '99px', shadow: '3px 3px 0 #4D7CFF' },
  { id: 'sunset', label: 'Sunset', style: 'bold', bg: '#1A0F12', card: '#27171C', line: '#553440', text: '#FFF4F4', accent: '#FFB02E', radius: '99px', shadow: '3px 3px 0 #FF5C72' },
  { id: 'candy', label: 'Candy', style: 'bold', bg: '#160F1F', card: '#221731', line: '#4A356A', text: '#FBF3FF', accent: '#FF8AD8', radius: '99px', shadow: '3px 3px 0 #6FD6FF' },
  { id: 'graphite', label: 'Graphite', style: 'clean', bg: '#111316', card: '#191C21', line: '#2E333C', text: '#ECEEF2', accent: '#7AA2FF', radius: '4px', shadow: 'none' },
  { id: 'daylight', label: 'Daylight', style: 'clean', bg: '#F6F7F9', card: '#FFFFFF', line: '#DDE1E8', text: '#171A21', accent: '#3451D1', radius: '4px', shadow: 'none' },
  { id: 'sage', label: 'Sage', style: 'clean', bg: '#F3F5F1', card: '#FFFFFF', line: '#D8DED3', text: '#182019', accent: '#2F6B4F', radius: '4px', shadow: 'none' },
  { id: 'navy', label: 'Navy', style: 'clean', bg: '#0E1726', card: '#152136', line: '#2C3D5C', text: '#EAF0FA', accent: '#E8B45A', radius: '4px', shadow: 'none' },
  { id: 'mono', label: 'Mono', style: 'clean', bg: '#FFFFFF', card: '#FFFFFF', line: '#D6D6D6', text: '#111111', accent: '#111111', radius: '4px', shadow: 'none' }
];
const ui = { theme: 'classic', custom: {}, mine: [], mineId: null, themeName: '' };
const themeById = id => THEMES.find(t => t.id === id) || THEMES[0];
function lum(c) {
  const lin = [1, 3, 5].map(i => { const v = parseInt(c.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function contrast(a, b) { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
const saveUi = () => chrome.storage.local.set({ ui: { theme: ui.theme, custom: ui.custom, mine: ui.mine, mineId: ui.mineId } });

function paintTheme() {
  const root = $('app'), cur = themeById(ui.theme), c = ui.custom, st = root.style;
  root.dataset.theme = cur.id; root.dataset.style = cur.style;
  ['--bg', '--card', '--text', '--accent', '--on-accent', '--accent-text', '--soft', '--line', '--muted', '--label'].forEach(k => st.removeProperty(k));
  ['bg', 'card', 'text', 'accent'].forEach(k => { if (c[k]) st.setProperty('--' + k, c[k]); });
  if (c.card || c.text) {
    st.setProperty('--soft', 'color-mix(in srgb, var(--text) 7%, var(--card))');
    st.setProperty('--line', 'color-mix(in srgb, var(--text) 22%, var(--card))');
  }
  if (c.bg || c.card || c.text) {
    st.setProperty('--muted', 'color-mix(in srgb, var(--text) 82%, var(--bg))');
    st.setProperty('--label', 'var(--text)');
  }
  if (c.accent) st.setProperty('--on-accent', lum(c.accent) > 0.179 ? '#000000' : '#FFFFFF');
  if (c.accent || c.bg || c.card || c.text) st.setProperty('--accent-text', 'var(--text)');
}
function themeButton(opts) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'theme-btn'; b.setAttribute('aria-pressed', String(!!opts.on));
  const prev = document.createElement('span'); prev.className = 'theme-prev'; prev.style.background = opts.bg;
  const i1 = document.createElement('i'), i2 = document.createElement('i'), i3 = document.createElement('i');
  i1.style.background = opts.text; i2.style.background = opts.line; i3.style.background = opts.accent;
  i3.style.borderRadius = opts.radius; i3.style.boxShadow = opts.shadow;
  prev.append(i1, i2, i3);
  const name = document.createElement('span'); name.className = 'theme-name'; name.textContent = opts.label;
  b.append(prev, name); b.onclick = opts.pick;
  return b;
}
function renderThemes() {
  const cur = themeById(ui.theme), c = ui.custom;
  for (const [host, style] of [['boldThemes', 'bold'], ['cleanThemes', 'clean']]) {
    const box = $(host); box.textContent = '';
    for (const t of THEMES.filter(x => x.style === style)) {
      box.appendChild(themeButton({ ...t, on: t.id === ui.theme && !ui.mineId, pick: () => { ui.theme = t.id; ui.custom = {}; ui.mineId = null; applyTheme(); } }));
    }
  }
  const mine = $('myThemes'); mine.textContent = '';
  $('noMine').style.display = ui.mine.length ? 'none' : '';
  for (const m of ui.mine) {
    const base = themeById(m.base), on = ui.mineId === m.id;
    const wrap = document.createElement('div'); wrap.className = 'theme-wrap';
    wrap.appendChild(themeButton({ label: m.name, bg: m.colours.bg, text: m.colours.text, line: m.colours.card, accent: m.colours.accent, radius: base.radius, shadow: base.style === 'bold' ? base.shadow : 'none', on,
      pick: () => { ui.theme = m.base; ui.custom = { ...m.colours }; ui.mineId = m.id; applyTheme(); } }));
    const del = document.createElement('button'); del.type = 'button'; del.className = 'theme-del'; del.textContent = 'Delete'; del.setAttribute('aria-label', 'Delete theme ' + m.name);
    del.onclick = () => { ui.mine = ui.mine.filter(x => x.id !== m.id); if (on) ui.mineId = null; applyTheme(); };
    wrap.appendChild(del); mine.appendChild(wrap);
  }
  for (const k of ['bg', 'card', 'text', 'accent']) { const el = $('c_' + k); if (document.activeElement !== el) el.value = c[k] ?? cur[k]; }
  const textNow = c.text ?? cur.text;
  $('lowContrast').style.display = (contrast(textNow, c.bg ?? cur.bg) < 4.5 || contrast(textNow, c.card ?? cur.card) < 4.5) ? '' : 'none';
}
function applyTheme(persist = true) {
  paintTheme(); renderThemes();
  if (persist) saveUi().catch(() => {});
}
for (const k of ['bg', 'card', 'text', 'accent']) {
  $('c_' + k).addEventListener('input', () => { ui.custom = { ...ui.custom, [k]: $('c_' + k).value }; ui.mineId = null; applyTheme(); });
}
$('themeName').addEventListener('input', () => { ui.themeName = $('themeName').value; });
$('saveTheme').onclick = () => {
  const cur = themeById(ui.theme), c = ui.custom;
  const entry = {
    id: 'mine-' + Date.now(),
    name: ui.themeName.trim() || 'My theme ' + (ui.mine.length + 1),
    base: ui.theme,
    colours: { bg: c.bg ?? cur.bg, card: c.card ?? cur.card, text: c.text ?? cur.text, accent: c.accent ?? cur.accent }
  };
  ui.mine = [...ui.mine, entry]; ui.mineId = entry.id; ui.custom = { ...entry.colours };
  ui.themeName = ''; $('themeName').value = '';
  applyTheme();
};
$('clearColours').onclick = () => { ui.custom = {}; ui.mineId = null; applyTheme(); };
async function loadUi() {
  try {
    const { ui: saved } = await chrome.storage.local.get('ui');
    if (saved) {
      if (THEMES.some(t => t.id === saved.theme)) ui.theme = saved.theme;
      if (saved.custom && typeof saved.custom === 'object') ui.custom = saved.custom;
      if (Array.isArray(saved.mine)) ui.mine = saved.mine.filter(m => m && m.id && m.colours);
      ui.mineId = saved.mineId || null;
    }
  } catch (e) { /* keep defaults */ }
  applyTheme(false);
}
$('tabMain').onclick = () => showTab('main');
$('tabSettings').onclick = () => showTab('settings');

async function updateRetryButton() {
  const { lastScan } = await chrome.storage.local.get('lastScan');
  $('retryBtn').style.display = (settings.report && lastScan && lastScan.items && lastScan.items.length) ? '' : 'none';
}

/* ------------------------------------------------------------------ *
 * Form, folder and tab selection
 * ------------------------------------------------------------------ */
let dirHandle = null;
const FIELDS = ['uni', 'sem', 'course'];

function updatePath() {
  $('pathPreview').textContent = [dirHandle ? dirHandle.name : '(choose a folder)', ...FIELDS.map(f => $(f).value.trim() || '\u2026')].join(' / ');
}
async function init() {
  await loadUi();
  await loadSettings();
  const saved = await chrome.storage.local.get(FIELDS);
  for (const f of FIELDS) if (saved[f] != null) $(f).value = saved[f];
  for (const f of FIELDS) $(f).addEventListener('input', () => { chrome.storage.local.set({ [f]: $(f).value }); updatePath(); });
  dirHandle = (await kvGet('dir')) || null;
  if (dirHandle) $('dirName').textContent = dirHandle.name;
  updatePath();
  await refreshTabs();
  await updateRetryButton();
}

$('pickDir').onclick = async () => {
  try {
    dirHandle = await showDirectoryPicker({ mode: 'readwrite' });
    await kvSet('dir', dirHandle);
    $('dirName').textContent = dirHandle.name;
    updatePath();
  } catch (e) { if (e.name !== 'AbortError') log('Folder pick failed: ' + e.message, 'err'); }
};

async function refreshTabs() {
  const tabs = (await chrome.tabs.query({ url: 'https://classroom.google.com/*' }))
    .filter(t => /\/(c|w)\/[^/]+/.test(t.url));
  const sel = $('tabSel');
  sel.innerHTML = '';
  tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0)); // most recently used first
  for (const t of tabs) {
    const o = document.createElement('option');
    o.value = t.id;
    o.textContent = (t.title || t.url).replace(/\s*-\s*Classroom$/i, '').replace(/\s*-\s*Google Classroom$/i, '').replace(/^Classwork for\s+/i, '');
    sel.appendChild(o);
  }
  $('tabRow').style.display = tabs.length > 1 ? '' : 'none';
  $('openRow').style.display = tabs.length === 0 ? '' : 'none';
  $('tabInfo').textContent = tabs.length === 0
    ? 'No Google Classroom course is open. Open Classroom and click on your course.'
    : tabs.length === 1 ? '' : 'Several Classroom tabs are open. Choose the course below.';
  $('heroCourse').textContent = tabs.length === 0 ? 'No course open' : (sel.options[sel.selectedIndex] || sel.options[0]).textContent;
  return tabs;
}
$('refreshTabs').onclick = refreshTabs;
$('tabSel').onchange = () => { const o = $('tabSel').options[$('tabSel').selectedIndex]; if (o) $('heroCourse').textContent = o.textContent; };
$('openClassroom').onclick = () => chrome.tabs.create({ url: 'https://classroom.google.com/', active: true });

// keep the course list current while the student opens/closes Classroom tabs
let tabsBusy = false; // don't reshuffle the list in the middle of a scan/download
const autoRefreshTabs = () => { if (!tabsBusy) refreshTabs().catch(() => {}); };
chrome.tabs.onUpdated.addListener((id, info) => { if (info.url || info.status === 'complete') autoRefreshTabs(); });
chrome.tabs.onRemoved.addListener(autoRefreshTabs);
window.addEventListener('focus', autoRefreshTabs);

/* ------------------------------------------------------------------ *
 * Scan
 * ------------------------------------------------------------------ */
async function scan(tabId) {
  const tab = await chrome.tabs.get(tabId);
  const m = tab.url.match(/classroom\.google\.com(\/u\/(\d+))?\/(?:c|w)\/([^\/?#]+)/);
  if (!m) throw new Error('That tab is not a Classroom course page.');
  const user = m[2] || '0';
  const cwUrl = `https://classroom.google.com${m[1] || ''}/w/${m[3]}/t/all`;
  const opts = { patient: settings.patientScan, slow: settings.slowMode };

  const scanTabId = tabId;
  const me = await chrome.tabs.getCurrent();
  try {
    log('Opening the Classwork tab…');
    setBusy('Opening your Classwork tab…');
    actStep('Opened your Classwork tab', 'Getting your course ready to read.');
    await chrome.tabs.update(tabId, { url: cwUrl });
    await waitLoaded(scanTabId);
    await sleep(settings.slowMode ? 5000 : 2000);

    log(settings.patientScan
      ? 'Reading topics, items and attachments patiently (re-checking until stable; this can take several minutes)…'
      : 'Reading topics, items and attachments: the Classwork tab comes to the front and opens each item. Please don\'t touch it (1-3 min)…');
    setBusy(settings.patientScan ? 'Reading your course patiently. This can take a few minutes…' : 'Reading every topic and item. Please don\'t touch the Classwork tab (1-3 min)…');
    actStep('Read every topic and item', settings.patientScan ? 'Checking again and again until two checks in a row match (a few minutes).' : 'The Classwork tab comes to the front for a bit. Please don\'t touch it (1-3 min).');
    await chrome.tabs.update(scanTabId, { active: true }); // background tabs get throttled timers
    let scanned;
    try {
      [{ result: scanned }] = await chrome.scripting.executeScript({ target: { tabId: scanTabId }, func: injectedListItems, args: [opts] });
    } finally {
      if (me) chrome.tabs.update(me.id, { active: true }).catch(() => {});
    }
    const items = scanned && scanned.items, meta = (scanned && scanned.meta) || {};
    if (!items || !items.length) {
      actStep('No items found', 'ClassTree could not find any items on the Classwork page.', 'err');
      await saveScanInfo(meta, ['No items were found on the Classwork page.']);
      showHealth(['No items were found on the Classwork page.']);
      throw new Error('No items found. If the Classwork tab shows your items, Google may have changed Classroom and this extension needs an update. Open Settings > "Report a problem" to tell the developer.');
    }
    const nFiles = items.reduce((s, i) => s + (i.files || []).length, 0);
    const notOpened = items.filter(i => !i.expanded && i.url);
    log(`Found ${items.length} items with ${nFiles} attachments/links.`);
    actStat('items', items.length); actStat('files', nFiles);
    actStep(`Found ${items.length} items`, `With ${nFiles} files and links.`);
    if (meta.backupUsed) actStep('Classroom looks different', 'Backup detection rules were used. Please check the result.', 'err');
    if (meta.backupUsed) log(`Note: Classroom's page looks different from what this extension expects (backup detection rules were used: items=${meta.itemRule}, topics=${meta.topicRule || 'none'}). Please check the result and report a problem in Settings if anything is missing.`, 'err');
    const warnings = evaluateHealth(items, meta);
    await saveScanInfo(meta, warnings);
    showHealth(warnings);
    if (settings.patientScan) {
      const empty = items.filter(i => !(i.files || []).length).length;
      log(`${empty} of ${items.length} items have no attachments after repeated checks (assignment sections for individual classes are often empty).`);
    }
    if (!notOpened.length) return { user, items, meta };

    // Fallback: items that would not expand in place are opened on their own page (visible, one at a time)
    log(`${notOpened.length} item(s) did not expand; opening them one by one…`);
    actStep(`Re-checking ${notOpened.length} items`, 'These did not open in place, so each is opened on its own.');
    let done = 0;
    setStatus(`Re-checking 0/${notOpened.length}`, 0, notOpened.length);
    await pool(notOpened, 1, async it => {
      let tabX;
      try {
        tabX = await chrome.tabs.create({ url: it.url, active: true });
        await waitLoaded(tabX.id);
        const [r] = await chrome.scripting.executeScript({ target: { tabId: tabX.id }, func: injectedScrapeDetails, args: [opts] });
        it.files = r.result.files || [];
        if (r.result.title && !it.title) it.title = r.result.title;
      } catch (e) {
        it.files = []; log(`Could not read "${it.title}": ${e.message}`, 'err');
      } finally {
        if (tabX) chrome.tabs.remove(tabX.id).catch(() => {});
      }
      done++; setStatus(`Re-checking ${done}/${notOpened.length}`, done);
    });
    return { user, items, meta };
  } finally {
    if (me) chrome.tabs.update(me.id, { active: true }).catch(() => {});
  }
}

/* ------------------------------------------------------------------ *
 * Download
 * ------------------------------------------------------------------ */
async function getDir(parts) {
  let d = dirHandle;
  for (const p of parts) d = await d.getDirectoryHandle(san(p), { create: true });
  return d;
}
const EXPORTS = {
  presentation: id => [`https://docs.google.com/presentation/d/${id}/export/pptx`, 'pptx'],
  document: id => [`https://docs.google.com/document/d/${id}/export?format=docx`, 'docx'],
  spreadsheets: id => [`https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`, 'xlsx']
};
function headerName(res) {
  const cd = res.headers.get('content-disposition') || '';
  let m = cd.match(/filename\*=UTF-8''([^;]+)/i);
  if (m) { try { return decodeURIComponent(m[1]); } catch (e) {} }
  m = cd.match(/filename="?([^";]+)"?/i);
  return m ? m[1] : null;
}
class PermanentError extends Error { constructor(m) { super(m); this.permanent = true; } }

// fetch that gives up only when NO data arrives for stallMs (used when "retry & stall detection" is on)
async function fetchGuarded(url, stallMs) {
  const ctl = new AbortController();
  let timer;
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => ctl.abort(new Error(`stalled: no data for ${stallMs / 1000} s`)), stallMs); };
  arm();
  let res;
  try { res = await fetch(url, { credentials: 'include', signal: ctl.signal }); }
  catch (e) { clearTimeout(timer); throw ctl.signal.aborted ? ctl.signal.reason : e; }
  const guard = new TransformStream({
    transform(chunk, c) { arm(); c.enqueue(chunk); },
    flush() { clearTimeout(timer); }
  });
  return { res, stream: () => res.body.pipeThrough(guard), stop: () => clearTimeout(timer) };
}
async function doFetch(url) {
  if (settings.retryDownloads) return fetchGuarded(url, 60000);
  const res = await fetch(url, { credentials: 'include' });
  return { res, stream: () => res.body, stop: () => {} };
}

async function attemptDownload(job, user) {
  const { f, parts, used } = job;
  let url, ext = '';
  if (f.kind === 'file') {
    url = `https://drive.usercontent.google.com/download?id=${f.id}&export=download&confirm=t&authuser=${user}`;
  } else {
    [url, ext] = EXPORTS[f.kind](f.id);
    url += (url.includes('?') ? '&' : '?') + `authuser=${user}`;
  }

  // retry runs: skip files that are already on disk without contacting Google
  if (job.precheck && f.title && /\.[A-Za-z0-9]{2,5}$/.test(f.title)) {
    const known = san(f.title);
    if (!used.has(known.toLowerCase())) {
      try {
        const d = await getDir(parts);
        const existing = await (await d.getFileHandle(known)).getFile();
        if (existing.size > 0) { used.add(known.toLowerCase()); return `${known} (already existed, skipped)`; }
      } catch (e) { /* not there */ }
    }
  }

  let g = await doFetch(url);
  if (!g.res.ok && f.kind === 'file') {
    g.stop();
    g = await doFetch(`https://drive.google.com/uc?export=download&id=${f.id}&authuser=${user}`);
  }
  const res = g.res;
  const type = res.headers.get('content-type') || '';
  if (!res.ok || type.startsWith('text/html')) {
    g.stop();
    const msg = `blocked or no access (HTTP ${res.status})`;
    throw (res.status >= 500 ? new Error(msg) : new PermanentError(msg));
  }

  let name = headerName(res) || f.title || f.id;
  if (ext && !/\.[A-Za-z0-9]{2,5}$/.test(name)) name += '.' + ext;
  name = san(name);

  const dir = await getDir(parts);
  let final = name, n = 2;
  while (used.has(final.toLowerCase())) {
    const dot = name.lastIndexOf('.');
    final = dot > 0 ? `${name.slice(0, dot)} (${n++})${name.slice(dot)}` : `${name} (${n++})`;
  }
  used.add(final.toLowerCase());

  try {
    const existing = await (await dir.getFileHandle(final)).getFile();
    if (existing.size > 0) { g.stop(); res.body && res.body.cancel(); return `${final} (already existed, skipped)`; }
  } catch (e) { /* not there yet */ }

  const fh = await dir.getFileHandle(final, { create: true });
  const w = await fh.createWritable();
  try { await g.stream().pipeTo(w); }
  catch (e) {
    g.stop();
    used.delete(final.toLowerCase());
    try { await dir.removeEntry(final); } catch (_) {}
    throw e;
  }
  return final;
}

let offlineLogged = false;
async function waitOnline() {
  if (navigator.onLine) return;
  if (!offlineLogged) { offlineLogged = true; log('⏸ No internet connection. Paused; will continue automatically when it is back…'); actStep('Paused: no internet', 'ClassTree will carry on by itself when your connection is back.', 'err'); }
  await new Promise(r => window.addEventListener('online', r, { once: true }));
  if (offlineLogged) { offlineLogged = false; log('▶ Connection is back. Resuming…', 'ok'); actStep('Internet is back', 'Downloads are carrying on.'); }
  await sleep(1500);
}

async function downloadOne(job, user) {
  if (!settings.retryDownloads && !settings.pauseOffline) return attemptDownload(job, user); // exactly the default behaviour
  const delays = [2000, 5000, 15000];
  let attempt = 0;
  for (;;) {
    if (settings.pauseOffline) {
      if (!navigator.onLine) actFile(job.label, { name: job.f.title || job.f.id, folder: job.folder, state: 'paused', note: 'Waiting for your internet' });
      await waitOnline();
    }
    try { return await attemptDownload(job, user); }
    catch (e) {
      if (settings.pauseOffline && !navigator.onLine) continue;           // offline: wait, don't use up a retry
      if (!settings.retryDownloads || e.permanent || attempt >= delays.length) throw e;
      log(`↻ retry ${attempt + 1}/${delays.length} in ${delays[attempt] / 1000}s: ${job.label} (${e.message})`);
      actFile(job.label, { name: job.f.title || job.f.id, folder: job.folder, state: 'retry', note: `try ${attempt + 2} of ${delays.length + 1} in ${delays[attempt] / 1000}s (${e.message})` });
      await sleep(delays[attempt++]);
    }
  }
}

/* ------------------------------------------------------------------ *
 * Build the folder tree from a scan and download into it
 * ------------------------------------------------------------------ */
async function downloadPhase(sc, isRetry) {
  const { user, items, base } = sc;
  const jobs = [], linkLines = new Map();
  const itemNames = new Map(); // topic -> Set of used item-folder names
  let folders = 0;
  for (const it of items) {
    const topic = san(it.topic || 'No topic');
    const names = itemNames.get(topic) || itemNames.set(topic, new Set()).get(topic);
    let name = san(it.title || it.id), n = 2;
    const orig = name;
    while (names.has(name.toLowerCase())) name = `${orig} (${n++})`;
    names.add(name.toLowerCase());
    const parts = [...base, topic, name];
    await getDir(parts); folders++;               // folder exists even if the item has no files
    const used = new Set(), seen = new Set();
    for (const f of it.files || []) {
      if (f.kind in EXPORTS || f.kind === 'file') {
        if (seen.has(f.id)) continue;
        seen.add(f.id);
        jobs.push({ f, parts, used, precheck: isRetry, folder: `${topic} / ${name}`, label: `${topic} / ${name} / ${f.title || f.id}` });
      } else {
        const key = parts.join('/');
        if (!linkLines.has(key)) linkLines.set(key, { parts, lines: [] });
        linkLines.get(key).lines.push(`${f.title || ''} ${f.url}`.trim());
      }
    }
  }
  actStat('folders', folders);
  if (isRetry) { actStat('items', items.length); actStat('files', items.reduce((n, i) => n + (i.files || []).length, 0)); }
  actStep(`Made ${folders} folders`, `Then started downloading ${jobs.length} file${jobs.length === 1 ? '' : 's'}.`);
  log(`Created ${folders} folders. Downloading ${jobs.length} file(s)${settings.slowMode ? ' one at a time (slow-connection mode)' : ''}…`);

  const results = [];
  let done = 0, ok = 0, fail = 0;
  setStatus(`Downloaded 0/${jobs.length}`, 0, jobs.length);
  await pool(jobs, settings.slowMode ? 1 : 3, async job => {
    try {
      const r = await downloadOne(job, user); ok++; log(`✓ ${job.label} → ${r}`, 'ok');
      const skipped = /already existed/.test(r);
      actFile(job.label, { name: r.replace(/ \(already existed, skipped\)$/, ''), folder: job.folder, state: skipped ? 'skipped' : 'saved', note: '' });
      results.push({ label: job.label, status: /already existed/.test(r) ? 'skipped' : 'saved', detail: r });
    } catch (e) {
      fail++; log(`✗ ${job.label}: ${e.message}`, 'err');
      actFile(job.label, { name: job.f.title || job.f.id, folder: job.folder, state: 'failed', note: e.message });
      results.push({ label: job.label, status: 'failed', detail: e.message });
    }
    done++; setStatus(`Downloaded ${done}/${jobs.length}`, done);
  });

  for (const { parts, lines } of linkLines.values()) {
    const dir = await getDir(parts);
    const fh = await dir.getFileHandle('Links.txt', { create: true });
    const w = await fh.createWritable();
    await w.write(lines.join('\n') + '\n');
    await w.close();
  }
  if (linkLines.size) log(`Saved links (YouTube etc.) as Links.txt in ${linkLines.size} folder(s).`);

  if (settings.report) await writeReport(sc, results, items);
  actStep('Finished', `${ok} saved, ${fail} failed.`, fail ? 'err' : '');
  setStatus(!jobs.length ? 'Nothing was downloaded: no files were found in this course. Try "Scan patiently" in Settings.'
    : fail ? `${ok} saved, ${fail} failed. See the list below.` : `All ${ok} files saved. You are set.`);
  log(`Finished: ${ok} files saved, ${fail} failed. Location: ${dirHandle.name}/${base.join('/')}`, fail ? 'err' : 'ok');
  if (fail && settings.report) log('Some files failed. Press "Retry failed files (no rescan)" to try only the missing ones again.', 'err');
}

async function writeReport(sc, results, items) {
  const by = s => results.filter(r => r.status === s);
  const empty = items.filter(i => !(i.files || []).length);
  const L = [];
  L.push('ClassTree - report');
  L.push(new Date().toString());
  L.push(`Course folder: ${sc.base.join('/')}`);
  L.push('');
  L.push(`Saved: ${by('saved').length}   Already existed (skipped): ${by('skipped').length}   Failed: ${by('failed').length}`);
  L.push(`Items scanned: ${items.length}   Items with no attachments: ${empty.length}`);
  L.push('');
  L.push(`=== FAILED (${by('failed').length}) ===`);
  for (const r of by('failed')) L.push(`${r.label}  -  ${r.detail}`);
  L.push('');
  L.push(`=== SAVED (${by('saved').length}) ===`);
  for (const r of by('saved')) L.push(r.label + '  ->  ' + r.detail);
  L.push('');
  L.push(`=== ITEMS WITH NO ATTACHMENTS (${empty.length}) ===`);
  for (const i of empty) L.push(`${i.topic || 'No topic'} / ${i.title || i.id}`);
  try {
    const dir = await getDir(sc.base);
    const fh = await dir.getFileHandle('download-report.txt', { create: true });
    const w = await fh.createWritable();
    await w.write(L.join('\n') + '\n');
    await w.close();
    log('Report saved: download-report.txt in the course folder.');
  } catch (e) { log('Could not write the report: ' + e.message, 'err'); }
}

/* ------------------------------------------------------------------ *
 * Health check + bug report
 * ------------------------------------------------------------------ */
// Where bug reports go. Nothing is sent automatically: the student's own email opens with the report pre-filled.
const BUG_REPORT_EMAIL = 'syedmuhammadhassan816@gmail.com';

function evaluateHealth(items, meta) {
  const w = [];
  const total = items.reduce((s, i) => s + (i.files || []).length, 0);
  if (meta.backupUsed) w.push('Classroom looks different from what this extension expects, so backup detection rules were used. Results may be incomplete.');
  if (items.length && !meta.topicRule) w.push('No topic headings were recognised, so everything is placed in one "No topic" folder.');
  const notOpened = items.filter(i => !i.expanded).length;
  if (items.length >= 5 && notOpened > items.length * 0.3) w.push(`${notOpened} of ${items.length} items could not be opened to read their attachments.`);
  if (items.length >= 5 && total === 0) w.push('No attachments were found in any item. If the course really has files, Classroom may have changed.');
  return w;
}
async function saveScanInfo(meta, warnings) {
  try { await chrome.storage.local.set({ lastScanInfo: { at: new Date().toISOString(), meta, warnings } }); } catch (e) { /* ignore */ }
}
function showHealth(warnings) {
  const box = $('health');
  if (!warnings || !warnings.length) { box.style.display = 'none'; return; }
  const ul = $('healthList');
  ul.innerHTML = '';
  for (const t of warnings) { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); }
  box.style.display = '';
}
$('healthReport').onclick = async () => {
  showTab('settings');
  $('bugText').value = $('bugText').value || 'The scan showed a warning: ' + [...$('healthList').children].map(li => li.textContent).join(' ');
  await prepareReport();
  $('bugText').scrollIntoView({ block: 'center' });
};

async function buildReport() {
  const L = [];
  L.push('=== What went wrong (written by the student) ===');
  L.push($('bugText').value.trim() || '(no description)');
  L.push('');
  L.push('=== Environment ===');
  L.push(`Extension version: ${chrome.runtime.getManifest().version} (scanner v${SCANNER_VERSION})`);
  L.push(`Browser: ${navigator.userAgent}`);
  L.push(`Language: ${navigator.language}`);
  L.push(`Time: ${new Date().toISOString()}`);
  L.push(`Settings turned on: ${Object.keys(settings).filter(k => settings[k]).join(', ') || 'none (defaults)'}`);
  L.push('');
  L.push('=== Last scan ===');
  const { lastScanInfo } = await chrome.storage.local.get('lastScanInfo');
  if (lastScanInfo) {
    L.push(`When: ${lastScanInfo.at}`);
    L.push(JSON.stringify(lastScanInfo.meta));
    L.push('Warnings: ' + ((lastScanInfo.warnings || []).join(' | ') || 'none'));
  } else L.push('No scan has been run in this browser yet.');
  if ($('bugIncludeDiag').checked) {
    L.push('');
    L.push('=== Classroom page structure (no course names or text) ===');
    try {
      const tabs = await refreshTabs();
      if (!tabs.length) L.push('No Classroom course tab is open.');
      else {
        const tabId = parseInt($('tabSel').value, 10) || tabs[0].id;
        const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func: injectedDiagnostics });
        L.push(JSON.stringify(result, null, 1));
      }
    } catch (e) { L.push('Could not collect: ' + e.message); }
  }
  if ($('bugIncludeLog').checked) {
    L.push('');
    L.push('=== Activity log (contains the names of course items) ===');
    L.push(...logHistory.slice(-60));
  }
  return L.join('\n');
}
async function prepareReport() {
  $('bugPreview').value = 'Collecting…';
  $('bugPreview').value = await buildReport();
}
const bugSubject = () => `ClassTree bug report (v${chrome.runtime.getManifest().version})`;
async function currentReport() {
  if (!$('bugPreview').value.trim() || $('bugPreview').value === 'Collecting…') await prepareReport();
  return $('bugPreview').value;
}
async function copyText(t) { try { await navigator.clipboard.writeText(t); return true; } catch (e) { return false; } }
const CUT = '\n\n[This text was shortened for the email link. The FULL report was copied to your clipboard: please paste it below this line.]';
function shortBody(report, max) { return report.length <= max ? report : report.slice(0, max) + CUT; }

$('bugPrepare').onclick = prepareReport;
$('bugCopy').onclick = async () => { const r = await currentReport(); $('bugStatus').textContent = (await copyText(r)) ? 'Report copied to the clipboard.' : 'Could not copy automatically: select the text above and copy it.'; };
$('bugGmail').onclick = async () => {
  const r = await currentReport();
  const copied = await copyText(r);
  const url = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(BUG_REPORT_EMAIL)}&su=${encodeURIComponent(bugSubject())}&body=${encodeURIComponent(shortBody(r, 1800))}`;
  chrome.tabs.create({ url });
  $('bugStatus').textContent = 'Gmail opened with the report addressed to the developer. Review it and press Send.' + (copied && r.length > 1800 ? ' (Full report is on your clipboard.)' : '');
};
$('bugMailto').onclick = async () => {
  const r = await currentReport();
  const copied = await copyText(r);
  const url = `mailto:${BUG_REPORT_EMAIL}?subject=${encodeURIComponent(bugSubject())}&body=${encodeURIComponent(shortBody(r, 1400))}`;
  chrome.tabs.create({ url });
  $('bugStatus').textContent = 'Your email app should open with the report. Review it and press Send.' + (copied && r.length > 1400 ? ' (Full report is on your clipboard.)' : '');
};
$('bugSave').onclick = async () => {
  const r = await currentReport();
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([r], { type: 'text/plain' })), download: 'classroom-downloader-bug-report.txt' });
  a.click();
  $('bugStatus').textContent = `Saved classroom-downloader-bug-report.txt to your Downloads folder. You can attach it to an email to ${BUG_REPORT_EMAIL}.`;
};
$('bugEmailShown').textContent = BUG_REPORT_EMAIL;

/* ------------------------------------------------------------------ *
 * Buttons
 * ------------------------------------------------------------------ */
async function ensureFolderPermission() {
  let perm = await dirHandle.queryPermission({ mode: 'readwrite' });
  if (perm !== 'granted') perm = await dirHandle.requestPermission({ mode: 'readwrite' });
  return perm === 'granted';
}

$('runBtn').onclick = async () => {
  const uni = $('uni').value.trim(), sem = $('sem').value.trim(), course = $('course').value.trim();
  if (!uni || !sem || !course) return alert('Please fill in university, semester and course name.');
  if (!dirHandle) return alert('Please choose a destination folder.');
  const tabs = await refreshTabs();
  if (!tabs.length) return alert('Open your course in Google Classroom first.');
  const tabId = parseInt($('tabSel').value, 10) || tabs[0].id;
  if (!(await ensureFolderPermission())) return alert('Permission to write to the folder was denied.');

  $('runBtn').disabled = true; $('retryBtn').disabled = true; tabsBusy = true;
  actReset();
  try {
    const { user, items } = await scan(tabId);
    const sc = { user, items, base: [uni, sem, course].map(san), savedAt: Date.now() };
    if (settings.report) await chrome.storage.local.set({ lastScan: sc });
    await downloadPhase(sc, false);
  } catch (e) {
    log('Stopped: ' + e.message, 'err');
    actStep('Stopped', e.message, 'err'); setStatus('Stopped. ' + e.message);
  }
  tabsBusy = false;
  $('runBtn').disabled = false; $('retryBtn').disabled = false;
  await updateRetryButton();
  refreshTabs().catch(() => {});
};

$('retryBtn').onclick = async () => {
  const { lastScan } = await chrome.storage.local.get('lastScan');
  if (!lastScan) return alert('No saved scan found. Run a full scan first.');
  if (!dirHandle) return alert('Please choose a destination folder.');
  if (!(await ensureFolderPermission())) return alert('Permission to write to the folder was denied.');
  $('runBtn').disabled = true; $('retryBtn').disabled = true;
  actReset();
  try {
    log('Retrying from the saved scan (files that already exist are skipped)…');
    await downloadPhase(lastScan, true);
  } catch (e) {
    log('Stopped: ' + e.message, 'err');
    actStep('Stopped', e.message, 'err'); setStatus('Stopped. ' + e.message);
  }
  $('runBtn').disabled = false; $('retryBtn').disabled = false;
};

init();
