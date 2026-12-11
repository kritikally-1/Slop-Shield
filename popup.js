const $ = id => document.getElementById(id);
const TOGGLES = ['enabled', 'youtube', 'web', 'skipShorts'];
const SELECTS = ['ytHeuristicAction', 'webAction'];

function esc(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

async function init() {
  const s = await SS.load();
  TOGGLES.forEach(k => { $(k).checked = !!s[k]; $(k).onchange = () => SS.set({ [k]: $(k).checked }); });
  SELECTS.forEach(k => { $(k).value = s[k]; $(k).onchange = () => SS.set({ [k]: $(k).value }); });
  $('textThreshold').value = s.textThreshold; $('thVal').textContent = s.textThreshold;
  $('textThreshold').oninput = () => { $('thVal').textContent = $('textThreshold').value; };
  $('textThreshold').onchange = () => SS.set({ textThreshold: +$('textThreshold').value });
  $('opts').onclick = e => { e.preventDefault(); chrome.runtime.openOptionsPage(); };

  const st = s.stats || {};
  $('stats').innerHTML =
    `<div><b>${(st.ytFlagged || 0) + (st.shortsSkipped || 0)}</b><span>YouTube slop caught</span></div>` +
    `<div><b>${st.pagesFlagged || 0}</b><span>AI-written pages/posts</span></div>` +
    `<div><b>${(st.searchHidden || 0) + (st.sitesBlocked || 0)}</b><span>Sites &amp; results blocked</span></div>`;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let status = null;
  try { status = await chrome.tabs.sendMessage(tab.id, { type: 'ss-status' }); } catch (e) {}
  renderPage(status, tab, s);
}

function renderPage(st, tab, s) {
  const box = $('page');
  if (!st) { box.innerHTML = '<div class="muted">Slop Shield can’t run on this page (browser pages, the Web Store, or the page loaded before install — reload it).</div>'; return; }
  if (st.site === 'youtube') {
    box.innerHTML = `<h2>YouTube</h2><div>${st.flagged} slop video${st.flagged === 1 ? '' : 's'} caught on this page.</div>
      <div class="hint">Hover any video and click <b>🚫 Slop</b> to block its channel.</div>`;
    return;
  }
  const host = esc(st.host);
  let html = `<h2>${host}</h2>`;
  const r = st.result;
  if (st.skipped) html += '<div class="muted">Skipped (AI chat app or editor).</div>';
  else if (st.allowed) html += '<div class="muted">On your “not slop” list.</div>';
  else if (st.search) html += '<div class="muted">Search page — blocklisted sites are filtered from results.</div>';
  else if (!r) html += '<div class="muted">Not scanned yet.</div>';
  else if (r.mode === 'feed') html += `<div>${r.flaggedPosts} of ${r.posts} posts look AI-written.</div>`;
  else if (r.note) html += `<div class="muted">${esc(r.note)} (score ${r.score}).</div>`;
  else {
    const flagged = r.score >= s.textThreshold;
    html += `<div style="display:flex;align-items:center;gap:10px"><div class="score" style="color:${flagged ? '#e5484d' : '#30a46c'}">${r.score}</div>
      <div>${flagged ? 'Looks AI-written' : 'Looks human-written'}<div class="hint">${r.words} words · threshold ${s.textThreshold}</div></div></div>`;
    if (r.top && r.top.length) html += '<div class="tags">' + r.top.map(([k, c]) => `<span>${esc(k)}${c > 1 ? ' ×' + c : ''}</span>`).join('') + '</div>';
  }
  html += `<div class="btns">
    <button id="bBlock">${st.blocked ? 'Blocked' : 'Block site'}</button>
    <button id="bAllow">Not slop</button>
    <button id="bScan">Rescan</button>
    ${r && r.mode === 'page' ? '<button id="bHl">Highlight tells</button>' : ''}
  </div>`;
  box.innerHTML = html;
  $('bBlock').onclick = async () => { await SS.addToList('blockedDomains', st.host); await SS.removeFromList('allowedDomains', st.host); window.close(); };
  $('bAllow').onclick = async () => { await SS.addToList('allowedDomains', st.host); await SS.removeFromList('blockedDomains', st.host); window.close(); };
  $('bScan').onclick = async () => { await chrome.tabs.sendMessage(tab.id, { type: 'ss-rescan' }); setTimeout(init, 600); };
  if ($('bHl')) $('bHl').onclick = () => { chrome.tabs.sendMessage(tab.id, { type: 'ss-highlight' }); window.close(); };
}

init();
