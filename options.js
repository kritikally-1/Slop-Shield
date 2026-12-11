const $ = id => document.getElementById(id);
const LISTS = ['blockedChannels', 'allowedChannels', 'learnedChannels', 'customPhrases', 'blockedDomains', 'allowedDomains', 'subscriptions'];
const SELECTS = ['ytBlockedAction', 'ytHeuristicAction'];
const TOGGLES = ['autoLearn', 'skipShorts', 'filterSearch', 'blockSubscribedSites'];

const lines = t => Array.from(new Set(t.split(/\r?\n/).map(x => x.trim()).filter(Boolean)));

async function load() {
  const s = await SS.load();
  LISTS.forEach(k => { $(k).value = (s[k] || []).join('\n'); const c = $('c-' + k); if (c) c.textContent = (s[k] || []).length || ''; });
  SELECTS.forEach(k => { $(k).value = s[k]; });
  TOGGLES.forEach(k => { $(k).checked = !!s[k]; });
  const when = s.lastSubscriptionUpdate ? new Date(s.lastSubscriptionUpdate).toLocaleString() : 'never';
  $('subInfo').textContent = `${s.subscribedDomains.length} sites · updated ${when}`;
}

async function save() {
  const obj = {};
  LISTS.forEach(k => { obj[k] = lines($(k).value); });
  obj.blockedDomains = obj.blockedDomains.map(SS.cleanHost).filter(Boolean);
  obj.allowedDomains = obj.allowedDomains.map(SS.cleanHost).filter(Boolean);
  SELECTS.forEach(k => { obj[k] = $(k).value; });
  TOGGLES.forEach(k => { obj[k] = $(k).checked; });
  await SS.set(obj);
  $('saved').textContent = 'Saved ✓';
  setTimeout(() => { $('saved').textContent = ''; }, 1800);
  load();
}

$('save').onclick = save;
TOGGLES.concat(SELECTS).forEach(k => { $(k).onchange = () => SS.set({ [k]: $(k).type === 'checkbox' ? $(k).checked : $(k).value }); });

$('refresh').onclick = async () => {
  await save();
  $('refreshMsg').textContent = 'Downloading…';
  const r = await chrome.runtime.sendMessage({ type: 'ss-refresh-lists' });
  const errs = (r.report || []).filter(x => x.error);
  $('refreshMsg').textContent = `${r.total} sites loaded` + (errs.length ? ` · ${errs.length} list(s) failed: ${errs.map(e => e.error).join(', ')}` : '');
  load();
};

$('export').onclick = async () => {
  const s = await SS.load();
  delete s.subscribedDomains;
  const url = URL.createObjectURL(new Blob([JSON.stringify(s, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = 'slop-shield-settings.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$('import').onclick = () => $('file').click();
$('file').onchange = async () => {
  const f = $('file').files[0]; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    const clean = {};
    Object.keys(SS.DEFAULTS).forEach(k => { if (k in data && typeof data[k] === typeof SS.DEFAULTS[k]) clean[k] = data[k]; });
    await SS.set(clean);
    $('saved').textContent = 'Imported ✓';
    load();
  } catch (e) { alert('Could not read that file: ' + e.message); }
};

load();
