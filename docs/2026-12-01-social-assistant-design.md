# Social Visibility Assistant — Design

Date: 2026-12-01
Status: Draft for approval

## Intent

A personal tool that helps grow visibility on LinkedIn and X by **suggesting** what to post and where/what to comment. It learns from the user's profile, past posts, the posts they engage with, and current trends.

The user writes and publishes everything manually. The tool never posts, comments, likes or clicks on their behalf.

## Goals

- Suggest original post ideas plus drafts, grounded in the user's niche, voice and today's trends.
- Spot posts in the feed that are worth commenting on (relevant topic, rising, early enough for the comment to be seen).
- Draft 2–3 comment options per post, in the user's voice, that add something (an insight, an experience, a counterpoint) rather than "Great post!".
- Provide a daily plan: post ideas plus a shortlist of comment opportunities.
- Cost nothing to run.

## Non-goals

- Posting, commenting, scheduling or any other automated action on either platform.
- Analytics such as follower growth charts (maybe later).
- Multi-user support or a hosted service. This is a single-user local tool.

## Anti-goals (failure even if it "works")

- Getting the account flagged. The extension stays passive: it reads only what's already on screen, sends no background requests to LinkedIn or X, and never crawls.
- Generic AI-sounding drafts. If the drafts don't sound like the user, the tool has failed.
- Needing paid APIs or servers.

## Constraints

- X's free API can't read feeds or search, and LinkedIn's API doesn't expose the feed to individuals. Data therefore comes from the pages the user browses.
- The LinkedIn and X page markup changes often, so the code that reads posts from a page must be isolated and easy to fix.
- Reading page content via an extension is a grey area under both platforms' terms. Keeping the extension passive and personal-use only minimises the risk.

## Approaches considered

1. **In-feed browser extension**: suggestions appear while scrolling. It's live and in context, but only works while the user is browsing.
2. **Daily digest dashboard**: a planned routine, but it can only show posts the extension already saw.
3. **Both** ✅ **Chosen by the user.** The extension collects posts and gives suggestions in the feed. A dashboard shows the daily plan and post ideas.

## Design

### Shape: one Chrome extension (Manifest V3), no server

- **Content scripts** for `linkedin.com` and `x.com` read the posts visible on screen and add the "Suggest" UI.
- **Background service worker** handles storage, scoring, AI calls and trend fetching.
- **Dashboard** is a full-page extension page (`dashboard.html`) opened from the toolbar icon. Because it's part of the extension, no local server is needed. *(My call.)*
- **Storage** is IndexedDB inside the extension, so all data stays on the machine.
- **Stack:** WXT (Vite-based extension framework), React 19, TypeScript, Tailwind CSS v4 (dashboard), plain CSS in the in-page shadow-root panel, Motion, Dexie (IndexedDB), Lucide icons, Instrument Serif and Geist fonts, and Vitest. *(User constraint: total downloads under 500 MB; node_modules is about 185 MB.)*
- **Ollama CORS:** a declarativeNetRequest rule removes the `Origin` header on requests to `localhost:11434`, so Ollama needs no config change.
- **Interim model:** until `qwen3.5:9b` is pulled, it automatically uses the best installed chat model (currently `llama3.2:latest`).

### Data captured (passively, from pages the user visits)

- **Feed posts:** platform, URL, author name/headline, text, timestamp, like/comment/repost counts, first-seen time. Seeing a post twice gives a growth rate.
- **User's own profile and activity:** when the user opens their own profile or activity page, their posts and comments are saved as voice samples. The user presses a "Learn from this page" button, so it's always deliberate.
- **Engagement signals:** which suggestions the user copied, so the tool learns which topics and styles they actually use.

### Memory: it learns continuously from how the user browses

The tool keeps a local, growing memory so suggestions improve every day. Everything it learns comes from watching the user's own behaviour on pages they open. It never acts.

**What it observes**
- **Scroll and dwell:** how long each post stays on screen. Stopping on a post (more than ~3s) is a soft interest signal; scrolling past quickly is a weak negative.
- **Expands:** clicking "see more" on a post is a stronger interest signal.
- **The user's own manual actions:** clicks on Like, Comment, Repost or Bookmark buttons, and the text of comments the user actually submits. These are strong signals and also voice samples.
- **Suggestions:** whether a suggestion was copied, ignored or regenerated. When a later comment or post by the user closely matches a copied draft, the tool records what the user changed, to learn their edits (e.g. "always shortens", "removes emojis").
- **Own posts:** captured whenever seen on the profile or activity pages (automatically once onboarding is done, plus the manual "Learn from this page" button).

**What it remembers (memory stores in IndexedDB)**
| Store | Contents | How it's used |
|---|---|---|
| Interest profile | topic → weight, updated by signals above, slowly decaying so old interests fade | ranking feed posts, filtering trends, choosing post-idea topics |
| Author affinity | author → weight (interactions, dwell, flagged targets) | boosting comment opportunities from people who matter to the user |
| Voice memory | user's own posts and comments, plus edits made to drafts | example selection and style rules in prompts |
| Episodic log | timestamped events (saw, dwelled, liked, commented, copied) | recomputing the profiles; "what did I engage with this week" |
| Topic history | what the user posted about and when | avoids repeating ideas; suggests follow-ups on topics that did well |

**Recall:** each post and voice sample gets an embedding from the local Ollama `mxbai-embed-large` model. When drafting a comment or post, the most similar past posts and comments by the user are retrieved as examples, so drafts reflect what the user has actually said before on that subject.

**Nightly consolidation:** once a day (or when the dashboard opens), the background worker recomputes the interest profile and author affinity from the episodic log. It also refreshes the AI-written "voice profile" summary, and prunes raw events older than 90 days while keeping the computed profiles.

**User control** *(my call)*
- Memory is on by default, with a **pause** toggle in the toolbar.
- A **Memory** tab in the dashboard shows what it learned (top topics, top authors, voice rules), and the user can edit or delete any item.
- Export or import memory as JSON (a backup or move to another computer), and a "forget everything" button.

### Onboarding (one-time settings form)

Niche/topics, target audience, goals (e.g. job hunting, thought leadership, getting clients), tone, languages, topics to avoid, and the AI provider/key.

### Trends (free sources, fetched at most a few times a day)

Google Trends daily RSS (by region), Hacker News top stories API, Reddit `.json` for subreddits the user picks, and any RSS feeds the user adds. These are filtered to the user's topics by keyword match plus an AI relevance check.

### Comment-opportunity scoring

Each captured post gets a score from:
- topic match with the user's niche
- recency (fresher posts score higher, decaying over about 24h)
- engagement velocity (fast-rising posts score higher)
- comment count (fewer comments means the user's comment is more likely to be seen)
- author relevance (authors the user has engaged with before or flagged as targets score higher)

Posts above a threshold get a 🔥 badge in the feed. The top ones go in the dashboard list.

### AI layer

- **The default is fully local and open source: Ollama on the user's Mac** (M3, 16 GB RAM, Ollama already installed). It costs nothing, has no limits and no data leaves the machine. *(User decision: everything free and local.)*
  - Writing model: **`qwen3.5:9b`** (6.6 GB, Apache 2.0, multilingual), run with thinking mode off for speed. Fallback: `qwen3:8b` (about 5 GB) if the 9B feels slow. A settings dropdown lists every installed Ollama model so it can be swapped. The 1B/3B models already installed are too weak for good drafts.
  - Embedding model: `mxbai-embed-large`, which is already installed.
  - Ollama must allow calls from the extension (`OLLAMA_ORIGINS=chrome-extension://*`); the setup guide covers this.
- Optional switch in settings: Google Gemini free tier, for better drafts if the user ever wants it. It's off by default.
- Prompts include a short **voice profile** (generated once from the user's own posts and refreshed on demand) plus 3–5 of the user's real posts as examples.
- **Comment drafts:** 3 options with different angles (add an insight, share an experience, a respectful counterpoint or question), each kept short, with a ban on generic openers.
- **Post ideas:** 3 per day, each with a hook, a draft body, the reason it's timely (which trend or feed topic), and the suggested platform (LinkedIn long-form or an X short post/thread).
- Results are cached so the daily quota isn't spent twice on the same post.

### UI

In-feed (both sites):
```
┌ Post by Jane ─────────────── [🔥 Suggest] ┐
│ "AI agents are overhyped..."              │
│  → Insight:  "Agree on X, but in my..."   │
│  → Story:    "We tried this last..."      │
│  → Question: "Curious how you..."  [Copy] │
└───────────────────────────────────────────┘
```

Dashboard:
```
Today ─ Mon 1 Dec
[Post ideas]  3 cards: hook · draft · why now · [Copy] [Regenerate]
[Comment on]  top 10 posts: author · snippet · score · open link · drafts
[Trends]      topics rising in your niche
[Memory]      what it learned: topics, authors, voice rules · edit/delete · export
[Settings]    profile, sources, AI provider
```

## Left to the builder

- Exact page selectors for LinkedIn and X (kept in one adapter file per site).
- Scoring weights and threshold (sensible defaults that can be tuned in settings).
- Signal weights for dwell, expand, like and comment, and the decay rate for interests.
- Prompt wording within the rules above.
- Dashboard styling.
