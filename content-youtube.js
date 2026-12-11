// Slop Shield — YouTube: feeds, search, sidebar, Shorts player, watch page.
(() => {
  let S = null, ver = 0;
  let blocked, learned, allowed;
  let flaggedThisPage = 0;

  const TILE_SEL = [
    'ytd-rich-item-renderer', 'ytd-video-renderer', 'ytd-compact-video-renderer',
    'ytd-grid-video-renderer', 'ytd-reel-item-renderer', 'ytd-playlist-video-renderer',
    'yt-lockup-view-model', 'ytm-shorts-lockup-view-model', 'ytm-shorts-lockup-view-model-v2',
    'ytm-video-with-context-renderer', 'ytm-compact-video-renderer', 'ytm-rich-item-renderer'
  ].join(',');

  const TITLE_SEL = [
    '#video-title', 'a#video-title-link', '.yt-lockup-metadata-view-model-wiz__title',
    '.yt-lockup-metadata-view-model__title', '.shortsLockupViewModelHostMetadataTitle',
    '.shortsLockupViewModelHostOutsideMetadataTitle', 'h3 a', 'h3', '.media-item-headline'
  ].join(',');

  const NAME_SEL = [
    'ytd-channel-name #text', '#channel-name #text', '#channel-name a',
    '.yt-content-metadata-view-model-wiz__metadata-text', '.yt-content-metadata-view-model__metadata-text',
    'a[href^="/@"]', '.media-item-byline'
  ].join(',');

  const SNIPPET_SEL = '#description-text, .metadata-snippet-text, yt-formatted-string.metadata-snippet-text';

  const clean = s => (s || '').replace(/\s+/g, ' ').trim();

  function linkInfo(root) {
    let handle = '', channelId = '';
    for (const a of root.querySelectorAll('a[href]')) {
      const h = a.getAttribute('href') || '';
      let m;
      if (!handle && (m = h.match(/^(?:https?:\/\/[^/]+)?\/(@[^/?#]+)/))) {
        try { handle = decodeURIComponent(m[1]).toLowerCase(); } catch (e) { handle = m[1].toLowerCase(); }
      }
      if (!channelId && (m = h.match(/\/channel\/(UC[\w-]+)/))) channelId = m[1].toLowerCase();
      if (handle && channelId) break;
    }
    return { handle, channelId };
  }

  function tileInfo(el) {
    const { handle, channelId } = linkInfo(el);
    const tEl = el.querySelector(TITLE_SEL);
    const title = tEl ? clean(tEl.getAttribute('title') || tEl.getAttribute('aria-label') || tEl.textContent) : '';
    const nEl = el.querySelector(NAME_SEL);
    const name = nEl ? clean(nEl.textContent) : '';
    const sn = el.querySelector(SNIPPET_SEL);
    const snippet = sn ? clean(sn.textContent) : '';
    let text = [title, name, snippet].join(' ');
    if (!title) text = clean(el.textContent).slice(0, 400);
    const sig = (title || text.slice(0, 120)) + '|' + handle + '|' + name;
    return { handle, channelId, name, title, text, sig };
  }

  function classify(info, { heuristics = true } = {}) {
    if (SS.channelInSet(info, allowed)) return null;
    if (SS.channelInSet(info, blocked)) return { kind: 'blocked', reason: 'Channel is on your blocklist' };
    if (SS.channelInSet(info, learned)) return { kind: 'learned', reason: 'Channel has posted videos YouTube labels "altered or synthetic"' };
    if (heuristics) {
      const r = SS.scoreYouTube(info.text);
      if (r.score >= SS.YT_THRESHOLD) return { kind: 'heuristic', reason: r.reasons.join(', ') };
    }
    return null;
  }

  function channelKey(info) { return info.handle || info.channelId || info.name; }

  // ---------- tile UI ----------
  function resetTile(el) {
    el.classList.remove('ss-hidden', 'ss-blurred');
    el.querySelectorAll(':scope > .ss-overlay, :scope > .ss-chip').forEach(n => n.remove());
  }

  function applyTile(el, v, info) {
    resetTile(el);
    if (!v) return;
    const action = v.kind === 'blocked' ? S.ytBlockedAction : S.ytHeuristicAction;
    if (action === 'hide') { el.classList.add('ss-hidden'); return; }
    if (action === 'label') {
      const chip = document.createElement('div');
      chip.className = 'ss-chip';
      chip.textContent = '🤖 Likely AI slop';
      chip.title = v.reason;
      el.appendChild(chip);
      return;
    }
    el.classList.add('ss-blurred');
    const ov = document.createElement('div');
    ov.className = 'ss-overlay';
    ov.innerHTML = '<b>🤖 Likely AI slop</b><span class="ss-why"></span><div class="ss-btns"><button data-a="show">Show</button><button data-a="allow">Not slop</button></div>';
    ov.querySelector('.ss-why').textContent = v.reason;
    ov.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      const a = e.target && e.target.getAttribute && e.target.getAttribute('data-a');
      if (a === 'show') { el.dataset.ssRevealed = el.dataset.ssSig; resetTile(el); }
      if (a === 'allow') {
        const k = channelKey(info);
        if (k) { SS.addToList('allowedChannels', k); SS.removeFromList('learnedChannels', k); SS.removeFromList('blockedChannels', k); }
        el.dataset.ssRevealed = el.dataset.ssSig; resetTile(el);
      }
    }, true);
    el.appendChild(ov);
  }

  function ensureFlagBtn(el) {
    if (el.querySelector(':scope > .ss-flag-btn')) return;
    el.classList.add('ss-tile');
    const b = document.createElement('button');
    b.className = 'ss-flag-btn';
    b.textContent = '🚫 Slop';
    b.title = 'Slop Shield: block this channel as AI slop';
    b.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      const info = tileInfo(el);
      const k = channelKey(info);
      if (!k) { toast('No channel shown on this tile — open the video to block its channel.'); return; }
      SS.addToList('blockedChannels', k);
      SS.removeFromList('allowedChannels', k);
      toast('Blocked ' + k + ' as AI slop');
    }, true);
    el.appendChild(b);
  }

  function scanTiles() {
    let newFlags = 0;
    document.querySelectorAll(TILE_SEL).forEach(el => {
      if (el.parentElement && el.parentElement.closest(TILE_SEL)) return; // handle outermost tile only
      const info = tileInfo(el);
      if (!info.title && !info.handle && !info.name) return;
      if (el.dataset.ssSig === info.sig && el.dataset.ssVer === String(ver)) return;
      const isNew = el.dataset.ssSig !== info.sig;
      el.dataset.ssSig = info.sig; el.dataset.ssVer = String(ver);
      ensureFlagBtn(el);
      if (el.dataset.ssRevealed === info.sig) { resetTile(el); return; }
      const v = classify(info);
      applyTile(el, v, info);
      if (v && isNew) newFlags++;
    });
    if (newFlags) { flaggedThisPage += newFlags; SS.stat('ytFlagged', newFlags); }
  }

  function clearAll() {
    document.querySelectorAll('.ss-hidden, .ss-blurred').forEach(resetTile);
    document.querySelectorAll('.ss-flag-btn, .ss-yt-banner').forEach(n => n.remove());
    document.querySelectorAll('[data-ss-sig]').forEach(el => { delete el.dataset.ssSig; });
  }

  // ---------- synthetic label + learning ----------
  const SYNTH_RE = /altered or synthetic content|significantly edited or digitally generated/i;

  function learn(info) {
    const k = channelKey(info);
    if (!k || !S.autoLearn || SS.channelInSet(info, allowed) || SS.channelInSet(info, blocked) || SS.channelInSet(info, learned)) return;
    SS.addToList('learnedChannels', info.handle || k);
  }

  // ---------- watch page ----------
  let lastWatchKey = '';
  function checkWatch() {
    if (location.pathname !== '/watch') { lastWatchKey = ''; document.querySelectorAll('.ss-yt-banner').forEach(n => n.remove()); return; }
    const meta = document.querySelector('ytd-watch-metadata');
    if (!meta) return;
    const owner = meta.querySelector('#owner') || meta;
    const { handle, channelId } = linkInfo(owner);
    const nEl = owner.querySelector('ytd-channel-name #text, #channel-name #text');
    const titleEl = meta.querySelector('#title h1, h1');
    const info = { handle, channelId, name: nEl ? clean(nEl.textContent) : '', title: titleEl ? clean(titleEl.textContent) : '' };
    info.text = info.title;
    const vid = new URLSearchParams(location.search).get('v');
    const descText = meta.textContent + ' ' + Array.from(document.querySelectorAll('ytd-structured-description-content-renderer, ytd-info-panel-content-renderer')).map(n => n.textContent).join(' ');
    const synthetic = SYNTH_RE.test(descText);
    const key = vid + '|' + handle + '|' + synthetic;
    if (key === lastWatchKey) return;
    lastWatchKey = key;
    document.querySelectorAll('.ss-yt-banner').forEach(n => n.remove());

    if (synthetic) learn(info);
    const v = classify(info);
    if (!v && !synthetic) return;

    const banner = document.createElement('div');
    banner.className = 'ss-yt-banner';
    let msg;
    if (v && v.kind === 'blocked') {
      msg = '🛑 This channel is on your AI-slop blocklist. The video was paused.';
      const video = document.querySelector('video');
      if (video) { video.pause(); setTimeout(() => video.pause(), 800); }
    } else if (synthetic) {
      msg = '🤖 YouTube labels this video "Altered or synthetic content".';
    } else {
      msg = '🤖 Possible AI slop: ' + v.reason;
    }
    banner.innerHTML = '<span class="ss-msg"></span><button data-a="block">Block channel</button><button data-a="allow">Not slop</button><button data-a="x">✕</button>';
    banner.querySelector('.ss-msg').textContent = msg;
    if (v && v.kind === 'blocked') banner.querySelector('[data-a="block"]').remove();
    banner.addEventListener('click', e => {
      const a = e.target.getAttribute && e.target.getAttribute('data-a');
      const k = channelKey(info);
      if (a === 'block' && k) { SS.addToList('blockedChannels', k); SS.removeFromList('allowedChannels', k); toast('Blocked ' + k); }
      if (a === 'allow' && k) { SS.addToList('allowedChannels', k); SS.removeFromList('blockedChannels', k); SS.removeFromList('learnedChannels', k); }
      if (a) banner.remove();
    });
    const host = document.querySelector('#below') || meta.parentElement;
    if (host) host.prepend(banner);
  }

  // ---------- Shorts player ----------
  let lastShortId = '', shortSeenAt = 0;
  const skipped = new Set();
  function checkShorts() {
    const m = location.pathname.match(/^\/shorts\/([\w-]+)/);
    if (!m) return;
    const id = m[1];
    if (id !== lastShortId) { lastShortId = id; shortSeenAt = Date.now(); return; }
    if (Date.now() - shortSeenAt < 900 || skipped.has(id)) return;
    const active = document.querySelector('ytd-reel-video-renderer[is-active]');
    if (!active || active.dataset.ssCheckedFor === id) return;
    active.dataset.ssCheckedFor = id;
    const { handle, channelId } = linkInfo(active);
    const chA = active.querySelector('a[href^="/@"]');
    const text = clean(active.textContent).slice(0, 1200);
    const info = { handle, channelId, name: chA ? clean(chA.textContent) : '', text };
    const synthetic = SYNTH_RE.test(text);
    if (synthetic) learn(info);
    const v = classify(info) || (synthetic ? { kind: 'learned', reason: 'YouTube synthetic-content label' } : null);
    if (!v || !S.skipShorts) return;
    skipped.add(id);
    SS.stat('shortsSkipped');
    toast('⏭ Skipped AI slop — ' + v.reason);
    const next = document.querySelector('#navigation-button-down button, #navigation-button-down ytd-button-renderer button, button[aria-label="Next video"]');
    if (next) next.click();
    else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, bubbles: true }));
  }

  // ---------- misc ----------
  function toast(msg) {
    const t = document.createElement('div');
    t.className = 'ss-toast';
    t.textContent = msg;
    document.documentElement.appendChild(t);
    setTimeout(() => t.remove(), 2800);
  }

  let pending = false;
  function run() {
    if (pending) return;
    pending = true;
    setTimeout(() => {
      pending = false;
      if (!S) return;
      if (!S.enabled || !S.youtube) { clearAll(); return; }
      try { scanTiles(); checkWatch(); checkShorts(); } catch (e) { console.debug('[Slop Shield]', e); }
    }, 250);
  }

  function applySettings(s) {
    S = s;
    blocked = SS.makeChannelSet(S.blockedChannels);
    learned = SS.makeChannelSet(S.learnedChannels);
    allowed = SS.makeChannelSet(S.allowedChannels);
    SS.setCustomPhrases(S.customPhrases);
    ver++;
    lastWatchKey = '';
    run();
  }

  SS.load().then(applySettings);
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local') return;
    const keys = Object.keys(ch);
    if (keys.length === 1 && keys[0] === 'stats') return;
    SS.load().then(applySettings);
  });

  new MutationObserver(run).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('yt-navigate-finish', run);
  setInterval(run, 1500); // Shorts/watch metadata update without always adding nodes

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg && msg.type === 'ss-status') {
      reply({ site: 'youtube', host: location.hostname, flagged: flaggedThisPage, enabled: !!(S && S.enabled && S.youtube) });
    }
  });
})();
