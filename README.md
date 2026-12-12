# Frontrow

A private Chrome extension that suggests **what to post** and **where and what to comment** on LinkedIn and X, based on your niche, your writing, how you scroll, and what's trending.
It never posts, comments, likes or clicks for you. Everything (memory and AI) stays on your Mac.

## Install (once)

```bash
npm install
npm run build
```

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and choose `dist/chrome-mv3`.
3. Pin Frontrow and click its icon. The setup screen opens.

For live reload while developing, run `npm run dev` instead.

## Local AI (Ollama)

- Ollama must be running (open the Ollama app).
- It works now with your installed `llama3.2`. When you have Wi-Fi, pull the recommended model and Frontrow switches to it automatically:
  ```bash
  ollama pull qwen3.5:9b
  ```
- Memory search uses `mxbai-embed-large`, which is already installed.
- If the extension says Ollama refused the connection, run
  `launchctl setenv OLLAMA_ORIGINS "chrome-extension://*"`, then quit and reopen Ollama.
  (The extension already strips the Origin header, so this shouldn't be needed.)

## How to use it

- **Scroll your feeds.** Posts get a small score badge. ● **Worth a comment** means it's a good opportunity. Click the badge for three drafts in your voice, edit one, then copy it.
- **Visit your own profile** and click **Learn my voice from this page** so drafts sound like you.
- **Brand** (dashboard, key `2`) is your brand brain: what you want to be known for, your real story, your audience, the people you want to connect with and why, your content pillars, beliefs, how you think, and your persona on each network. Frontrow fills what it can from your profile and suggests more from your activity (**Learn from my activity**, also done automatically every few days). Replies to posts on your pillars include **Your take** from your point of view, posts by people you want to meet rank higher and get conversation-starting replies, and post ideas each build a pillar.
- **The dashboard** (toolbar icon) has Today (3 post ideas and the best conversations), Conversations, Trends, Memory (see, edit or delete what it learned; export; forget) and Settings.

## What it learns from

Pausing on a post (3s or more), quick skips, "see more", your likes, comments, reposts and saves, the comments you write, which drafts you copy, and how you edit them before posting. Learning is paused by the toggle in the sidebar.

## Development

```bash
npm test                              # unit tests
OLLAMA_IT=1 npx vitest run tests/ollama.integration.test.ts   # live tests against local Ollama
npm run typecheck
```

Site-specific selectors live in `src/content/linkedin.ts` and `src/content/x.ts`. When LinkedIn or X change their markup, fix them there.
