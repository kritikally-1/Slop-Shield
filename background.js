// Slop Shield — service worker: defaults, right-click menu, stats, blocklist subscriptions.
importScripts('shared.js');

chrome.runtime.onInstalled.addListener(async () => {
  const cur = await SS.load();          // merges stored values over defaults
  await SS.set(cur);
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'ss-block-link', title: "Block this link's site as AI slop", contexts: ['link'] });
    chrome.contextMenus.create({ id: 'ss-block-page', title: 'Block this site as AI slop', contexts: ['page'] });
  });
  chrome.alarms.create('ss-refresh-lists', { periodInMinutes: 24 * 60 });
  refreshLists();
});

chrome.alarms.onAlarm.addListener(a => { if (a.name === 'ss-refresh-lists') refreshLists(); });

chrome.contextMenus.onClicked.addListener(info => {
  const url = info.menuItemId === 'ss-block-link' ? info.linkUrl : info.pageUrl;
  let host = '';
  try { host = SS.cleanHost(new URL(url).hostname); } catch (e) {}
  if (!host) return;
  if (/(^|\.)youtube\.com$/.test(host)) return; // block channels on YouTube, not YouTube itself
  SS.addToList('blockedDomains', host);
  SS.removeFromList('allowedDomains', host);
});

// Stats are written only here so content scripts in many tabs don't race.
let statQueue = Promise.resolve();
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg) return;
  if (msg.type === 'ss-stat') {
    statQueue = statQueue.then(async () => {
      const { stats } = await new Promise(r => chrome.storage.local.get({ stats: SS.DEFAULTS.stats }, r));
      stats[msg.key] = (stats[msg.key] || 0) + (msg.n || 1);
      await SS.set({ stats });
    });
  }
  if (msg.type === 'ss-refresh-lists') {
    refreshLists().then(reply);
    return true;
  }
});

// Parses uBlacklist / uBlock / hosts / plain-domain lists. Keeps whole-site rules only.
function parseList(text) {
  const out = new Set();
  for (let line of text.split(/\r?\n/)) {
    line = line.trim();
    if (!line || /^[#!\[]/.test(line) || line.startsWith('/') || line.startsWith('@')) continue;
    let m;
    if ((m = line.match(/^\*:\/\/(?:\*\.)?([a-z0-9.-]+\.[a-z]{2,})\/\*$/i))) out.add(m[1].toLowerCase());          // uBlacklist
    else if ((m = line.match(/^\|\|([a-z0-9.-]+\.[a-z]{2,})\^(?:\$.*)?$/i))) out.add(m[1].toLowerCase());          // ||example.com^
    else if ((m = line.match(/^(?:0\.0\.0\.0|127\.0\.0\.1)\s+([a-z0-9.-]+\.[a-z]{2,})$/i))) out.add(m[1].toLowerCase()); // hosts file
    else if ((m = line.match(/^([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/i))) out.add(m[1].toLowerCase());                    // plain domain
  }
  return out;
}

async function refreshLists() {
  const s = await SS.load();
  const all = new Set();
  const report = [];
  for (const url of s.subscriptions || []) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const set = parseList(await res.text());
      set.forEach(d => all.add(d));
      report.push({ url, count: set.size });
    } catch (e) {
      report.push({ url, error: String(e.message || e) });
    }
  }
  const ok = report.some(r => !r.error);
  if (ok || !(s.subscriptions || []).length) {
    await SS.set({ subscribedDomains: Array.from(all), lastSubscriptionUpdate: Date.now() });
  }
  return { total: all.size, report };
}
