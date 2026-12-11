# Slop Shield — AI slop detector & blocker

A Chrome / Edge extension (Manifest V3) that catches AI slop on **YouTube** and across **the rest of the web**.
Everything runs locally in your browser. No account, no API key, and nothing about your browsing leaves your machine.
The only network request is the daily download of the blocklists you subscribe to.

## Install (Windows, Chrome or Edge)
1. Unzip `slop-shield.zip` somewhere permanent, for example `Documents\slop-shield`. Don't delete the folder afterwards, because the browser loads the extension from it.
2. Open `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode** (top-right in Chrome, left sidebar in Edge).
4. Click **Load unpacked** and choose the `slop-shield` folder (the one that contains `manifest.json`).
5. Pin the purple shield icon. Reload any tabs that were already open.

## What it does

### YouTube
| Feature | How |
|---|---|
| Blur or hide slop videos in Home, Search, the sidebar, subscriptions and Shorts shelves | AI hashtags (`#aicat`, `#midjourney`, `#sora`, `#veo3`…), "AI generated" / "made with AI", trend patterns ("1950s Panavision", "(AI)"), sob-story bait. Videos *about* AI tools (reviews, tutorials) are let through |
| **🚫 Slop** button when you hover a video | Blocks that channel with one click. Blocked channels are hidden everywhere |
| **Learns from YouTube's own label** | When you open a video that YouTube marks *"Altered or synthetic content"*, the channel is remembered and its other videos get flagged in your feeds |
| Auto-skip in the Shorts player | Slop Shorts are skipped and you see a toast saying why |
| Watch-page banner | Warns you about labelled or flagged videos, and pauses videos from blocked channels |

### The rest of the web
| Feature | How |
|---|---|
| **AI-written text score (0–100)** on articles and blogs | A weighted count of LLM tells per 1,000 words: "delve", "tapestry", "it's important to note", "in today's fast-paced world", "it's not X — it's Y", heavy em-dash use, hype emoji, and so on. Chatbot leftovers ("As an AI language model", "[insert name]") score near 100 instantly |
| Badge with the top tells, plus **Highlight tells** | Shows exactly which phrases triggered the score |
| Feed mode (X/Twitter, Reddit, LinkedIn, any page with many `<article>` posts) | Scores each post on its own and tags or blurs the sloppy ones |
| **Block a site** (badge button, popup, or right-click → *Block this site as AI slop*) | Shows a full-page block screen with Go back / Show this time / Unblock |
| **Search-result filtering** on Google (web + images), Bing, DuckDuckGo, Brave and Startpage | Hides results from blocked sites and from subscribed lists, leaving a "show" link in their place |
| Blocklist subscriptions | Works with uBlacklist, uBlock `||site^`, hosts-file and plain-domain lists. The default list is the community *HUGE AI Blocklist* (around 1,100 sites full of AI images), refreshed daily |

AI chat apps (Claude, ChatGPT, Gemini…) and editors (Gmail, Google Docs, Outlook) are skipped on purpose.

## Settings
Click the icon to see this page's score, the on/off toggles, the sensitivity slider and your stats.
**Blocklists & settings** opens the full page, where you can edit channel and site lists, allowlists, your own slop phrases, subscriptions, and export or import your settings.

## Honest limitations
- Detecting AI text with heuristics gives you a **signal, not proof**. Careful human writers sometimes use these phrases, and lightly edited AI text can slip through. That's why the default is a badge, not a block, and why every flag has **Not slop** and **Show** buttons.
- The extension can't judge YouTube *video content* (frames or audio) client-side. It only sees titles, hashtags, channels and YouTube's synthetic-content label.
- YouTube changes its page structure often. If tiles stop being caught, the selectors at the top of `content-youtube.js` are the place to update.

## Files
`manifest.json` · `shared.js` (detectors and storage) · `content-youtube.js` · `content-web.js` · `background.js` (right-click menu, stats, list downloads) · `popup.*` · `options.*` · `content.css` · `ui.css`

## Ideas for v2
- An optional LLM or small local classifier (for example a distilled RoBERTa detector through ONNX/transformers.js) as a second opinion on borderline pages
- A shared, crowd-sourced channel blocklist, so one person's 🚫 Slop click helps everyone
- C2PA / Content Credentials checks on images
- A Firefox port (needs only small manifest changes)
