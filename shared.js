// Slop Shield — shared settings, storage helpers and detectors.
// Loaded before every content script and by the popup/options pages.

const SS_DEFAULTS = {
  enabled: true,
  youtube: true,
  web: true,

  // YouTube
  ytBlockedAction: 'hide',     // channels you blocked: 'hide' | 'blur' | 'label'
  ytHeuristicAction: 'blur',   // detected / learned slop: 'hide' | 'blur' | 'label'
  skipShorts: true,            // auto-skip slop in the Shorts player
  autoLearn: true,             // learn channels from YouTube's "Altered or synthetic content" label

  // Web
  webAction: 'badge',          // 'badge' | 'blur' | 'off'
  textThreshold: 60,           // 0-100 slop score needed to flag text
  filterSearch: true,          // hide blocklisted sites in Google/Bing/DDG/Brave/Startpage results
  blockSubscribedSites: false, // also full-page block sites that are only on subscribed lists

  // Lists
  blockedChannels: [],
  allowedChannels: [],
  learnedChannels: [],
  blockedDomains: [],
  allowedDomains: [],
  customPhrases: [],
  subscriptions: [
    'https://raw.githubusercontent.com/laylavish/uBlockOrigin-HUGE-AI-Blocklist/main/list_uBlacklist.txt'
  ],
  subscribedDomains: [],
  lastSubscriptionUpdate: 0,

  stats: { ytFlagged: 0, shortsSkipped: 0, pagesFlagged: 0, searchHidden: 0, sitesBlocked: 0 }
};

const SS = {
  DEFAULTS: SS_DEFAULTS,

  load() {
    return new Promise(res => chrome.storage.local.get(SS_DEFAULTS, res));
  },

  set(obj) {
    return new Promise(res => chrome.storage.local.set(obj, res));
  },

  async addToList(key, value) {
    value = (value || '').trim();
    if (!value) return;
    const cur = (await new Promise(r => chrome.storage.local.get({ [key]: [] }, r)))[key];
    if (cur.some(v => v.toLowerCase() === value.toLowerCase())) return;
    cur.push(value);
    await SS.set({ [key]: cur });
  },

  async removeFromList(key, value) {
    const cur = (await new Promise(r => chrome.storage.local.get({ [key]: [] }, r)))[key];
    await SS.set({ [key]: cur.filter(v => v.toLowerCase() !== (value || '').toLowerCase()) });
  },

  stat(key, n = 1) {
    try { chrome.runtime.sendMessage({ type: 'ss-stat', key, n }).catch(() => {}); } catch (e) {}
  },

  // ---------- domains ----------
  cleanHost(h) {
    h = (h || '').trim().toLowerCase();
    h = h.replace(/^[a-z*]+:\/\//, '').replace(/^\*\./, '').split(/[/?#:]/)[0];
    return h.replace(/^www\./, '');
  },

  hostFromUrl(u) {
    try {
      const url = new URL(u, location.href);
      // unwrap Google/Bing redirect links
      const q = url.searchParams.get('q') || url.searchParams.get('url') || url.searchParams.get('u');
      if (/\/url$/.test(url.pathname) && q && /^https?:/.test(q)) return SS.cleanHost(new URL(q).hostname);
      return SS.cleanHost(url.hostname);
    } catch (e) { return ''; }
  },

  makeDomainSet(list) {
    return new Set((list || []).map(SS.cleanHost).filter(Boolean));
  },

  // true if host or any parent domain is in the set
  hostInSet(host, set) {
    if (!host || !set || !set.size) return false;
    const parts = SS.cleanHost(host).split('.');
    for (let i = 0; i < parts.length - 1; i++) {
      if (set.has(parts.slice(i).join('.'))) return true;
    }
    return false;
  },

  // ---------- channels ----------
  normChannel(x) {
    x = (x || '').trim().toLowerCase();
    x = x.replace(/^https?:\/\/(www\.|m\.)?youtube\.com\//, '').replace(/^channel\//, '').replace(/[/?#].*$/, '');
    try { x = decodeURIComponent(x); } catch (e) {}
    return x;
  },

  makeChannelSet(list) {
    const s = new Set();
    (list || []).forEach(v => {
      const n = SS.normChannel(v);
      if (!n) return;
      s.add(n);
      if (n.startsWith('@')) s.add(n.slice(1)); else s.add('@' + n);
    });
    return s;
  },

  channelInSet(info, set) {
    if (!set || !set.size) return false;
    const keys = [info.handle, info.channelId, (info.name || '').trim().toLowerCase()];
    return keys.some(k => k && set.has(k));
  },

  // ---------- text detector ----------
  // Weighted tells of LLM-written prose. "strong" = chatbot leftovers that are near-certain.
  TEXT_RULES: [
    { re: /\bas an ai(?: language)? model\b/gi, w: 40, label: 'as an AI language model', strong: true },
    { re: /\b(?:as of )?my (?:last )?(?:knowledge|training)(?: data)? (?:cutoff|cut-off|update)\b/gi, w: 40, label: 'knowledge cutoff', strong: true },
    { re: /\bregenerate response\b/gi, w: 40, label: 'regenerate response', strong: true },
    { re: /\bi (?:cannot|can't|am unable to) (?:fulfill|assist with|help with) (?:this|that|your) request\b/gi, w: 40, label: 'refusal boilerplate', strong: true },
    { re: /\b(?:sure|certainly|absolutely)! here(?:'s| is) (?:a|an|the|your)\b/gi, w: 40, label: '"Certainly! Here is…"', strong: true },
    { re: /\[(?:insert|your) [a-z ]{2,30}\]/gi, w: 30, label: '[insert …] placeholder', strong: true },

    { re: /\bdelv(?:e|es|ed|ing)\b/gi, w: 3, label: 'delve' },
    { re: /\btapestr(?:y|ies)\b/gi, w: 3, label: 'tapestry' },
    { re: /\b(?:is|as|stands as|serves as) a testament to\b/gi, w: 3, label: 'testament to' },
    { re: /\bever[- ](?:evolving|changing) (?:landscape|world|field|realm)\b/gi, w: 3, label: 'ever-evolving landscape' },
    { re: /\bin today'?s (?:fast[- ]paced|digital|modern|ever[- ]changing|interconnected|competitive) (?:world|age|landscape|era|environment)\b/gi, w: 4, label: "in today's fast-paced world" },
    { re: /\bnavigat(?:e|es|ing) the (?:complexities|intricacies|nuances|challenges|landscape)\b/gi, w: 3, label: 'navigate the complexities' },
    { re: /\bunlock(?:s|ing)? (?:the|your|its|their) (?:full |true )?potential\b/gi, w: 3, label: 'unlock the potential' },
    { re: /\bharness(?:es|ing)? the (?:full )?power\b/gi, w: 3, label: 'harness the power' },
    { re: /\bembark(?:s|ing)? on (?:a|an|your|this) (?:journey|adventure|quest)\b/gi, w: 3, label: 'embark on a journey' },
    { re: /\b(?:it'?s|it is) (?:important|crucial|essential|worth) (?:to note|noting|to remember|to consider|to understand)\b/gi, w: 3, label: "it's important to note" },
    { re: /\bplays? (?:a|an) (?:crucial|pivotal|vital|key|significant|essential|integral) role\b/gi, w: 2, label: 'plays a crucial role' },
    { re: /\bin the (?:realm|world) of\b/gi, w: 2, label: 'in the realm of' },
    { re: /\bwhether you'?re (?:a )?(?:seasoned|novice|beginner|first[- ]time)\b/gi, w: 3, label: "whether you're a seasoned…" },
    { re: /\blook no further\b/gi, w: 3, label: 'look no further' },
    { re: /\blet'?s (?:dive|delve) (?:in|into|deeper)\b/gi, w: 3, label: "let's dive in" },
    { re: /\bdive (?:deep(?:er)? )?into\b/gi, w: 1.5, label: 'dive into' },
    { re: /\bgame[- ]chang(?:er|ing)\b/gi, w: 2, label: 'game-changer' },
    { re: /\ba (?:myriad|plethora) of\b/gi, w: 2, label: 'a myriad of' },
    { re: /\brich (?:tapestry|history|culture|heritage)\b/gi, w: 1.5, label: 'rich history' },
    { re: /\b(?:elevate|supercharge|revolutioni[sz]e) (?:your|the)\b/gi, w: 2, label: 'elevate your…' },
    { re: /\bseamless(?:ly)?\b/gi, w: 1 },
    { re: /\b(?:robust|pivotal|paramount|multifaceted|intricate|meticulous(?:ly)?|holistic|commendable|invaluable|transformative|bustling|nestled|showcas(?:e|es|ing)|underscor(?:e|es|ing)|foster(?:s|ing)?|leverag(?:e|es|ing)|streamlin(?:e|es|ing)|resonat(?:e|es|ing)|boasts?|realm)\b/gi, w: 0.8 },
    { re: /\b(?:furthermore|moreover|additionally|consequently|notably)\b/gi, w: 0.6 },
    { re: /\b(?:in conclusion|in summary|to sum (?:it )?up)\b/gi, w: 1.5 },
    { re: /\bnot (?:just|only|merely|simply) (?:a|an|about|for|the)\b/gi, w: 1.5, label: '"not just a…"' },
    { re: /\b(?:it'?s|this is|that'?s|this isn'?t|it isn'?t) (?:not )?(?:just )?[^.!?\n]{1,50}?[,;—–] (?:it'?s|this is|that'?s)\b/gi, w: 2.5, label: '"it\'s not X — it\'s Y"' },
    { re: /\b(?:isn'?t|wasn'?t|is not|was not) (?:just|only|merely|simply|really)? ?(?:about )?[^.!?\n]{1,60}?[—–;,] (?:it|this|that|they)(?:'s| is| was| are| were)\b/gi, w: 2.5, label: '"wasn\'t just X — it was Y"' },
    { re: /\bhere'?s (?:the thing|the kicker|the truth|why it matters)\b/gi, w: 1.5, label: "here's the thing" },
    { re: /[🚀✨💡🔥✅👉📌🎯]/gu, w: 1, label: 'hype emoji', noHighlight: true }
  ],

  _customRules: [],
  setCustomPhrases(list) {
    SS._customRules = (list || []).map(p => p.trim()).filter(Boolean).map(p => ({
      re: new RegExp('\\b' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'gi'), w: 3, label: p
    }));
  },

  wordCount(t) {
    const m = (t || '').match(/[A-Za-zÀ-ɏ0-9']+/g);
    return m ? m.length : 0;
  },

  scoreText(raw) {
    const text = (raw || '').replace(/[’‘]/g, "'");
    const words = SS.wordCount(text);
    const hits = {};
    let total = 0, strong = false;
    for (const r of SS.TEXT_RULES.concat(SS._customRules)) {
      r.re.lastIndex = 0;
      const m = text.match(r.re);
      if (!m) continue;
      total += r.w * m.length;
      if (r.strong) strong = true;
      if (r.label) hits[r.label] = (hits[r.label] || 0) + m.length;
      else m.forEach(x => { const k = x.toLowerCase(); hits[k] = (hits[k] || 0) + 1; });
    }
    const dashes = (text.match(/—/g) || []).length;
    if (words > 0 && dashes) {
      const per1k = dashes / words * 1000;
      const add = Math.min(6, per1k * 0.25) * words / 1000;
      total += add;
      if (per1k >= 6) hits['em dashes'] = dashes;
    }
    // short texts are noisy, so judge them as if they were at least 250 words long
    const density = words ? total / Math.max(words, 250) * 1000 : 0;
    let score = Math.round(100 * (1 - Math.exp(-Math.max(0, density - 4) / 12)));
    if (strong) score = Math.max(score, 92);
    const top = Object.entries(hits).sort((a, b) => b[1] - a[1]).slice(0, 6);
    return { score, words, density: Math.round(density * 10) / 10, strong, top };
  },

  // ---------- YouTube title/description detector ----------
  YT_RULES: [
    { re: /#(?:ai|aiart|aigenerated|aivideo|aianimation|aimusic|aicat|aicats|aibaby|aistory|aishorts|aicover|aifilm|aimovie|aisong|aiartwork|aiartcommunity|generativeai|midjourney|stablediffusion|sora|sora2|veo|veo3|kling|klingai|runwayml|hailuo|pikalabs|suno|sunoai|udio|dalle|leonardoai)\b/gi, w: 60, label: 'AI hashtag' },
    { re: /\b(?:ai[- ]generated|generated (?:by|with|using) ai|made (?:with|by|using) ai|created (?:with|by|using) ai|ai[- ]made)\b/gi, w: 50, label: '"AI generated"' },
    { re: /\b(?:made|created|generated) (?:with|using|in|by) (?:midjourney|sora|veo ?\d?|kling|runway|suno|udio|pika|hailuo|stable diffusion|dall-?e)\b/gi, w: 60, label: 'made with an AI generator' },
    { re: /\b(?:ai|a\.i\.) (?:cover|song|voice|version|remix|trailer|movie|film|animation|story|stories|music|slop)\b/gi, w: 35, label: '"AI cover/trailer/…"' },
    { re: /\b(?:19[3-8]0s|50s|60s|70s|80s) (?:super ?)?panavision\b/gi, w: 50, label: '"1950s Panavision" trend' },
    { re: /[(\[](?:ai|a\.i\.)(?: generated| version| art| video)?[)\]]/gi, w: 50, label: '"(AI)" in title' },
    { re: /\bconcept trailer\b/gi, w: 25, label: 'concept trailer' },
    { re: /\b(?:sad|poor|crying|abandoned|starving|homeless|hungry) (?:little |baby )?(?:cat|kitten|kitty|puppy|dog|baby|grandma|grandpa)\b/gi, w: 20, label: 'sob-story bait' },
    { re: /\b(?:altered or synthetic content|digitally generated)\b/gi, w: 70, label: 'YouTube synthetic-content label' }
  ],
  YT_THRESHOLD: 50,

  scoreYouTube(text) {
    let score = 0; const reasons = [];
    for (const r of SS.YT_RULES) {
      r.re.lastIndex = 0;
      if (r.re.test(text || '')) { score += r.w; reasons.push(r.label); }
    }
    // videos *about* AI tools (reviews, tutorials, news) are not slop themselves
    if (score && score < 100 && /\b(?:review|tutorial|how to|explained|vs\.?|versus|news|tools?|test(?:ed|ing)?|compar(?:e|ison)|detect(?:or|ing|ion)?|course|guide)\b/i.test(text || '')) {
      score -= 30; reasons.push('(looks like a video about AI tools)');
    }
    for (const r of SS._customRules) { // your own phrases flag a video on their own
      r.re.lastIndex = 0;
      if (r.re.test(text || '')) { score += 50; reasons.push('"' + r.label + '"'); }
    }
    return { score: Math.min(100, score), reasons };
  }
};
