// Slop Shield — the rest of the web: site blocking, search-result filtering,
// and AI-written-text detection (whole pages and feed posts).
(() => {
  if (window.top !== window) return;
  const host = SS.cleanHost(location.hostname);

  // AI chat apps and editors where AI text is expected (or is your own writing).
  const SKIP_HOSTS = new Set(['claude.ai', 'chatgpt.com', 'chat.openai.com', 'gemini.google.com', 'aistudio.google.com',
    'perplexity.ai', 'copilot.microsoft.com', 'poe.com', 'chat.deepseek.com', 'grok.com', 'meta.ai', 'chat.mistral.ai',
    'mail.google.com', 'docs.google.com', 'outlook.live.com', 'outlook.office.com']);

  const SEARCH_ENGINES = [
    { test: () => /(^|\.)google\.[a-z.]+$/.test(host) && /^\/(search|webhp)?$/.test(location.pathname), items: '#rso .MjjYud, #rso div.g, #search div.g, div[data-lpage]' },
    { test: () => /(^|\.)bing\.com$/.test(host), items: 'li.b_algo, .imgpt' },
    { test: () => /(^|\.)duckduckgo\.com$/.test(host), items: 'article[data-testid="result"], li[data-layout="organic"], .tile--img' },
    { test: () => host === 'search.brave.com', items: '#results .snippet[data-type="web"], #results .snippet' },
    { test: () => /(^|\.)startpage\.com$/.test(host), items: '.w-gl__result, .result' }
  ];
  const engine = SEARCH_ENGINES.find(e => e.test());

  let S = null, manualBlocked, listBlocked, allowedSet;
  let lastResult = null, badgeDismissedFor = '', blockedShown = false;

  // ---------- full-page block ----------
  function blockReason() {
    if (SS.hostInSet(host, allowedSet)) return null;
    if (SS.hostInSet(host, manualBlocked)) return 'it is on your AI-slop blocklist';
    if (S.blockSubscribedSites && SS.hostInSet(host, listBlocked)) return 'it is on a subscribed AI-content blocklist';
    return null;
  }

  function showBlockPage(reason) {
    if (blockedShown) return;
    try { if (sessionStorage.getItem('ss-allow-once') === '1') return; } catch (e) {}
    blockedShown = true;
    SS.stat('sitesBlocked');
    const wrap = document.createElement('div');
    wrap.id = 'ss-block-host';
    const root = wrap.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        .bg{position:fixed;inset:0;z-index:2147483647;background:#0f1115;color:#e8eaf0;display:flex;align-items:center;justify-content:center;font:15px/1.5 system-ui,Segoe UI,Roboto,sans-serif}
        .card{max-width:460px;padding:32px;text-align:center}
        h1{font-size:22px;margin:0 0 8px} p{color:#aab0bd;margin:0 0 22px}
        button{font:inherit;border:0;border-radius:8px;padding:9px 16px;margin:4px;cursor:pointer;background:#2a2f3a;color:#e8eaf0}
        button.p{background:#7c5cff;color:#fff}
        .host{color:#fff;font-weight:600}
      </style>
      <div class="bg"><div class="card">
        <div style="font-size:42px">🛡️</div>
        <h1>Blocked by Slop Shield</h1>
        <p><span class="host"></span> was blocked because <span class="why"></span>.</p>
        <button class="p" data-a="back">Go back</button>
        <button data-a="once">Show this time</button>
        <button data-a="unblock">Unblock site</button>
      </div></div>`;
    root.querySelector('.host').textContent = host;
    root.querySelector('.why').textContent = reason;
    root.addEventListener('click', e => {
      const a = e.target.getAttribute && e.target.getAttribute('data-a');
      if (a === 'back') { if (history.length > 1) history.back(); else location.href = 'about:blank'; }
      if (a === 'once') { try { sessionStorage.setItem('ss-allow-once', '1'); } catch (e) {} unblockView(); }
      if (a === 'unblock') { SS.removeFromList('blockedDomains', host); SS.addToList('allowedDomains', host); unblockView(); }
    });
    document.documentElement.appendChild(wrap);
    document.documentElement.style.setProperty('overflow', 'hidden', 'important');
    pauseMedia();
    document.addEventListener('DOMContentLoaded', pauseMedia);
  }
  function pauseMedia() { if (blockedShown) document.querySelectorAll('video,audio').forEach(m => { try { m.pause(); } catch (e) {} }); }
  function unblockView() {
    blockedShown = false;
    const w = document.getElementById('ss-block-host'); if (w) w.remove();
    document.documentElement.style.removeProperty('overflow');
    scheduleScan();
  }

  // ---------- search results ----------
  function filterSearch() {
    if (!engine || !S.filterSearch) return;
    let n = 0;
    document.querySelectorAll(engine.items).forEach(item => {
      if (item.dataset.ssChecked) return;
      if (item.parentElement && item.parentElement.closest('[data-ss-checked="hidden"]')) return;
      const a = item.querySelector('a[href^="http"], a[href^="/url"]');
      const url = item.getAttribute('data-lpage') || (a && a.getAttribute('href')) || '';
      const h = SS.hostFromUrl(url);
      if (!h || h === host) return;
      item.dataset.ssChecked = 'ok';
      if (SS.hostInSet(h, allowedSet)) return;
      if (!(SS.hostInSet(h, manualBlocked) || SS.hostInSet(h, listBlocked))) return;
      item.dataset.ssChecked = 'hidden';
      item.classList.add('ss-hidden');
      n++;
      if (item.matches('div[data-lpage], .imgpt, .tile--img')) return; // image tiles: just hide
      const note = document.createElement('div');
      note.className = 'ss-search-note';
      note.textContent = 'Slop Shield hid a result from ' + h + ' · ';
      const show = document.createElement('a');
      show.href = '#'; show.textContent = 'show';
      show.addEventListener('click', e => { e.preventDefault(); item.classList.remove('ss-hidden'); note.remove(); });
      note.appendChild(show);
      item.before(note);
    });
    if (n) SS.stat('searchHidden', n);
  }

  // ---------- text detection ----------
  const FEED_SEL = 'article, shreddit-post, .feed-shared-update-v2, [data-testid="tweet"]';
  const BLOCK_SEL = 'p, li, blockquote, h2, h3, h4, dd';
  const EXCLUDE = 'nav, footer, header, aside, form, [role="navigation"], [contenteditable="true"], #ss-badge-host';

  function textBlocks(root) {
    const out = [];
    for (const el of root.querySelectorAll(BLOCK_SEL)) {
      if (out.length > 800) break;
      if (el.closest(EXCLUDE) || el.querySelector('p, li')) continue;
      const t = el.innerText || '';
      if (SS.wordCount(t) >= 6) out.push({ el, t });
    }
    return out;
  }

  function scanPage() {
    const root = document.querySelector('article, main, [role="main"]') || document.body;
    if (!root) return null;
    const blocks = textBlocks(root);
    let text = blocks.map(b => b.t).join('\n');
    if (SS.wordCount(text) < 120) text = (root.innerText || '').slice(0, 30000);
    const r = SS.scoreText(text);
    r.blocks = blocks;
    return r;
  }

  function scanFeed(items) {
    let n = 0;
    items.forEach(item => {
      if (item.closest(EXCLUDE) && !item.matches('article')) return;
      const t = (item.innerText || '').slice(0, 8000);
      const sig = t.length + ':' + t.slice(0, 40);
      if (item.dataset.ssSig === sig) return;
      item.dataset.ssSig = sig;
      item.querySelectorAll(':scope > .ss-item-chip').forEach(c => c.remove());
      item.classList.remove('ss-iblur');
      if (SS.wordCount(t) < 40) return;
      const r = SS.scoreText(t);
      if (r.score < S.textThreshold) return;
      n++;
      const chip = document.createElement('div');
      chip.className = 'ss-item-chip';
      chip.textContent = '🤖 AI-slop score ' + r.score;
      chip.title = 'Tells: ' + r.top.map(([k, c]) => c > 1 ? k + ' ×' + c : k).join(', ') + (S.webAction === 'blur' ? '\nClick the post to reveal.' : '');
      item.prepend(chip);
      if (S.webAction === 'blur') {
        item.classList.add('ss-iblur');
        item.addEventListener('click', function rev(e) {
          if (item.classList.contains('ss-iblur')) { e.preventDefault(); e.stopPropagation(); item.classList.remove('ss-iblur'); }
          item.removeEventListener('click', rev, true);
        }, true);
      }
    });
    if (n) SS.stat('pagesFlagged', n);
    return n;
  }

  function detect() {
    if (S.webAction === 'off' || SKIP_HOSTS.has(host) || SS.hostInSet(host, allowedSet) || engine) return;
    const items = Array.from(document.querySelectorAll(FEED_SEL)).filter(i => !(i.parentElement && i.parentElement.closest(FEED_SEL)));
    if (items.length >= 3) {
      const words = items.map(i => SS.wordCount(i.innerText || ''));
      const total = words.reduce((a, b) => a + b, 0);
      if (total && Math.max(...words) / total < 0.6) {
        const n = scanFeed(items);
        const flagged = document.querySelectorAll('.ss-item-chip').length;
        lastResult = { mode: 'feed', flaggedPosts: flagged, posts: items.length };
        return n;
      }
    }
    const r = scanPage();
    if (!r) return;
    const wasFlagged = lastResult && lastResult.mode === 'page' && lastResult.score >= S.textThreshold;
    lastResult = { mode: 'page', score: r.score, words: r.words, top: r.top, strong: r.strong };
    if (r.words < 150 && !r.strong) { lastResult.note = 'Too little text to judge'; return; }
    if (r.score < S.textThreshold) { removeBadge(); return; }
    if (!wasFlagged) SS.stat('pagesFlagged');
    if (S.webAction === 'blur') blurParagraphs(r.blocks);
    if (badgeDismissedFor !== location.href) showBadge(r);
  }

  function blurParagraphs(blocks) {
    blocks.forEach(({ el, t }) => {
      if (el.dataset.ssP) return;
      el.dataset.ssP = '1';
      if (SS.wordCount(t) < 25) return;
      const pr = SS.scoreText(t);
      if (pr.score < S.textThreshold) return;
      el.classList.add('ss-pblur');
      el.title = 'Slop Shield: this paragraph looks AI-written (score ' + pr.score + '). Click to reveal.';
      el.addEventListener('click', () => { el.classList.remove('ss-pblur'); el.removeAttribute('title'); }, { once: true });
    });
  }

  // ---------- badge ----------
  function removeBadge() { const b = document.getElementById('ss-badge-host'); if (b) b.remove(); }

  function verdict(score) {
    return score >= 85 ? 'Very likely AI-written' : score >= 70 ? 'Likely AI-written' : 'Possibly AI-written';
  }

  function showBadge(r) {
    let wrap = document.getElementById('ss-badge-host');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'ss-badge-host';
      wrap.attachShadow({ mode: 'open' });
      document.documentElement.appendChild(wrap);
    }
    const root = wrap.shadowRoot;
    const col = r.score >= 85 ? '#ff5c7a' : r.score >= 70 ? '#ff9f43' : '#f6c945';
    root.innerHTML = `
      <style>
        .b{position:fixed;right:16px;bottom:16px;z-index:2147483646;width:290px;background:#14161c;color:#e8eaf0;border-radius:14px;
           box-shadow:0 8px 30px rgba(0,0,0,.35);font:13px/1.45 system-ui,Segoe UI,Roboto,sans-serif;padding:14px 14px 12px;border:1px solid #2a2f3a}
        .top{display:flex;align-items:center;gap:10px}
        .score{font:700 22px/1 system-ui,sans-serif;color:${col};min-width:44px}
        .v{font-weight:600} .s{color:#9aa1ae;font-size:12px}
        .tells{margin:10px 0;color:#c9ced8;font-size:12px}
        .tells span{display:inline-block;background:#232733;border-radius:6px;padding:2px 6px;margin:2px 3px 0 0}
        button{font:inherit;font-size:12px;border:0;border-radius:7px;padding:6px 9px;margin:2px 2px 0 0;cursor:pointer;background:#2a2f3a;color:#e8eaf0}
        button:hover{background:#363c4a} .x{position:absolute;top:8px;right:8px;background:none;padding:2px 6px;color:#9aa1ae}
      </style>
      <div class="b">
        <button class="x" data-a="x" title="Dismiss">✕</button>
        <div class="top"><div class="score">${r.score}</div><div><div class="v">🤖 ${verdict(r.score)}</div><div class="s">Slop Shield score · ${r.words} words</div></div></div>
        <div class="tells"></div>
        <button data-a="hl">Highlight tells</button><button data-a="block">Block site</button><button data-a="allow">Not slop</button>
      </div>`;
    const tells = root.querySelector('.tells');
    r.top.forEach(([k, c]) => { const s = document.createElement('span'); s.textContent = c > 1 ? k + ' ×' + c : k; tells.appendChild(s); });
    root.querySelector('.b').addEventListener('click', e => {
      const a = e.target.getAttribute && e.target.getAttribute('data-a');
      if (a === 'x') { badgeDismissedFor = location.href; removeBadge(); }
      if (a === 'hl') { highlight(); e.target.textContent = 'Highlighted'; }
      if (a === 'block') { SS.addToList('blockedDomains', host); SS.removeFromList('allowedDomains', host); }
      if (a === 'allow') { SS.addToList('allowedDomains', host); removeBadge(); }
    });
  }

  function highlight() {
    const rules = SS.TEXT_RULES.concat(SS._customRules).filter(r => !r.noHighlight);
    const re = new RegExp(rules.map(r => '(?:' + r.re.source + ')').join('|'), 'gi');
    const root = document.querySelector('article, main, [role="main"]') || document.body;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: n => (n.parentElement && !n.parentElement.closest('script,style,textarea,mark.ss-mark,#ss-badge-host,' + EXCLUDE)) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
    });
    const nodes = []; while (walker.nextNode() && nodes.length < 5000) nodes.push(walker.currentNode);
    let first = null;
    nodes.forEach(node => {
      const txt = node.nodeValue.replace(/[’‘]/g, "'");
      re.lastIndex = 0;
      if (!re.test(txt)) return;
      re.lastIndex = 0;
      const frag = document.createDocumentFragment();
      let last = 0, m;
      const orig = node.nodeValue;
      while ((m = re.exec(txt))) {
        if (!m[0]) { re.lastIndex++; continue; }
        frag.appendChild(document.createTextNode(orig.slice(last, m.index)));
        const mark = document.createElement('mark');
        mark.className = 'ss-mark';
        mark.textContent = orig.slice(m.index, m.index + m[0].length);
        frag.appendChild(mark);
        if (!first) first = mark;
        last = m.index + m[0].length;
      }
      frag.appendChild(document.createTextNode(orig.slice(last)));
      node.parentNode.replaceChild(frag, node);
    });
    if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  // ---------- orchestration ----------
  let timer = null, lastScan = 0;
  function scheduleScan(delay = 1200, force = false) {
    clearTimeout(timer);
    if (!force && lastScan && !engine) delay = Math.max(delay, 2500 - (Date.now() - lastScan)); // throttle busy pages
    timer = setTimeout(() => {
      if (!S || !S.enabled || !S.web) return;
      lastScan = Date.now();
      try {
        const why = blockReason();
        if (why) { showBlockPage(why); if (blockedShown) return; }
        filterSearch();
        detect();
      } catch (e) { console.debug('[Slop Shield]', e); }
    }, Math.max(0, delay));
  }

  function applySettings(s) {
    S = s;
    manualBlocked = SS.makeDomainSet(S.blockedDomains);
    listBlocked = SS.makeDomainSet(S.subscribedDomains);
    allowedSet = SS.makeDomainSet(S.allowedDomains);
    SS.setCustomPhrases(S.customPhrases);
    if (!S.enabled || !S.web) { removeBadge(); return; }
    const why = blockReason();
    if (why) showBlockPage(why);
    else if (blockedShown) unblockView();
    if (SS.hostInSet(host, allowedSet)) {
      removeBadge();
      document.querySelectorAll('.ss-pblur, .ss-iblur').forEach(el => el.classList.remove('ss-pblur', 'ss-iblur'));
      document.querySelectorAll('.ss-item-chip').forEach(el => el.remove());
    }
    if (engine) document.querySelectorAll('[data-ss-checked="ok"]').forEach(el => delete el.dataset.ssChecked);
    scheduleScan(engine ? 50 : 1200);
  }

  SS.load().then(applySettings);
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local') return;
    const keys = Object.keys(ch);
    if (keys.length === 1 && keys[0] === 'stats') return;
    SS.load().then(applySettings);
  });

  const startObserving = () => new MutationObserver(muts => {
    if (muts.every(m => [...m.addedNodes].every(n => n.nodeType === 1 && (n.id === 'ss-badge-host' || n.classList.contains('ss-item-chip') || n.classList.contains('ss-search-note') || n.tagName === 'MARK')))) return;
    scheduleScan(engine ? 300 : 2000);
  }).observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObserving); else startObserving();

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (!msg) return;
    if (msg.type === 'ss-status') {
      reply({ site: 'web', host, result: lastResult, blocked: blockedShown, skipped: SKIP_HOSTS.has(host), search: !!engine,
              allowed: SS.hostInSet(host, allowedSet), enabled: !!(S && S.enabled && S.web) });
    }
    if (msg.type === 'ss-rescan') { badgeDismissedFor = ''; lastResult = null; document.querySelectorAll('[data-ss-sig]').forEach(e => delete e.dataset.ssSig); scheduleScan(0, true); reply({ ok: true }); }
    if (msg.type === 'ss-highlight') { highlight(); reply({ ok: true }); }
  });
})();
