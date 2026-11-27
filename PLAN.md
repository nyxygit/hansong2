# HanSong — Execution Plan

**Objective.** Connect to the user's Spotify, play Chinese songs, and display
lyrics in simplified Chinese with pinyin and English translations, kept in sync
with the music.

**Current stage.** Baseline recreated and running, and Phase 2 v1 is shipped:
pinyin renders under every lyric line. The app authenticates, controls playback,
fetches synced LRC, converts to simplified, and translates. Sync still has no
calibration or caching, and there is no way to find Chinese music inside the app.

---

## 1. Where the project stands

### Working (by code inspection)

| Area | Implementation |
|---|---|
| Auth | PKCE login, token refresh, logout — `js/auth.js` |
| Playback | Play/pause, next/prev, seek, start playlist — `js/spotify.js` |
| Track state | Polls `/me/player/currently-playing` every 3 s, interpolates a virtual clock between polls, resync bursts after seeks |
| Lyrics | LRCLIB exact match → search fallback; LRC parsed to `{ms, text}` |
| Simplified | OpenCC `tw/hk/t` → `cn` |
| Pinyin | Word segmentation + per-character annotation, **study overlay only** |
| Translation | Chrome Translator API → Transformers.js worker → MyMemory |
| Study | Word breakdown, per-line seek, loop verse, play/pause |
| UI | Playlist picker, track sidebar, progress drag, active-line highlight |

### Verified during setup (2026-11-04)

- Files match the source byte-for-byte (10/10 hashes).
- `server.js` serves every asset with correct MIME types; 404s are handled.
- Headless Chrome 156: OpenCC and pinyin-pro load; `我們的故事 → 我们的故事`;
  LRC `[00:29.36]` → `29360 ms`; segmentation returns `后来 | 我 | 总算 | 学会 …`;
  LRCLIB responds `200` with 44 synced lines over CORS; MyMemory responds.
- The hardcoded Spotify **client ID is recognised** by accounts.spotify.com
  (login page, not an invalid-client error). Redirect URI registration can only
  be confirmed by completing a real login.

### Not yet verified (needs your Spotify account)

- Playlist listing and track rendering, especially under Spotify's new-app
  restrictions (`403` on `/playlists/{id}/tracks`, possibly `null` track objects).
- Playback control (Premium + an active device).
- Real-world lyric coverage for the Chinese tracks you listen to.

### Gaps against the objective

| # | Gap | Impact |
|---|---|---|
| 1 | ~~Pinyin hidden behind the 📖 button~~ | Fixed in Phase 2: hanzi → pinyin → translation per line |
| 2 | Single lyric source, no offset, no cache | Many songs show nothing, drift, or re-fetch every load |
| 3 | No way to find Chinese music | You must already own a playlist |
| 4 | Line-by-line MyMemory translation | Slow, literal, no context |
| 5 | `妳` and similar variants survive conversion | Text is not fully simplified |
| 6 | No error surfaces | Premium/device/403 failures appear only in the console |
| 7 | Desktop-only layout | Track list disappears below 780 px |

---

## 2. Target architecture

Keep the app static and backend-free; add two internal layers:

```
                    ┌──────────────────────────────┐
  Spotify API ─────►│  player state + timeline      │
                    └──────────────┬───────────────┘
                                   │ track id, progress
                    ┌──────────────▼───────────────┐
  LRCLIB ──────────►│  lyric pipeline              │
  (optional proxy)  │  fetch → normalize → LRC     │
                    │  → OpenCC → offset           │
                    └──────────────┬───────────────┘
                                   │ lines[]
              ┌────────────────────┼────────────────────┐
              ▼                    ▼                    ▼
        pinyin model        translation model      IndexedDB cache
     (segment + annotate)   (batched, cached)      (per track id)
              └────────────────────┴────────────────────┘
                                   ▼
                         renderer (3 rows per line)
                    pinyin ruby / hanzi / translation
```

New modules: `js/lyric-cache.js` (IndexedDB), `js/annotate.js` (line model),
`js/settings.js` (persisted toggles + offset). `app.js` keeps orchestration only.

---

## 3. Phases

### Phase 0 — Foundation ✅ done

- [x] Recreate `index.html`, `css/`, `js/` in this workspace
- [x] Add `server.js`, `package.json`, `.gitignore`, `README.md`
- [x] Verify assets, libraries, CORS, LRC parsing in a real browser
- [x] Confirm client ID is recognised

### Phase 1 — Prove the pipeline with your account · ~0.5 day

Goal: find every blocker before building on top of it.

- [ ] Log in; confirm tokens survive a reload and refresh correctly
- [ ] Load a playlist; confirm the sidebar renders (watch for `403` / `null` tracks)
- [ ] Start playback from HanSong; surface Premium and no-active-device errors
- [ ] Play 5 real Chinese tracks end to end: lyrics, simplified, translation
- [ ] Add a `?debug=1` overlay: track id, lyric source, line count, offset,
      translation engine, fetch/translate timings
- [ ] Record failures in `NOTES.md`

**Acceptance:** 5/5 tracks show synced lyrics with correct highlighting; no
console errors; any API restriction is documented with a fallback.

### Phase 2 — Pinyin in the main view · ✅ v1 done

Goal: satisfy "display … pinyin" without opening a modal.

- [x] `pinyinLine(text)` — syllable-separated pinyin, punctuation attached, `''`
      for lines with no Han characters (romanised choruses)
- [x] Renderer builds three rows per line: hanzi, pinyin, translation
- [x] Pinyin hidden via a class, so toggling never re-renders or recomputes
- [x] **Pinyin** toggle in the top bar, persisted in `localStorage`
- [x] Annotate once per line model; highlight only toggles a class
- [x] CSS for the pinyin row, active-line emphasis, compact `< 720px` top bar
- [x] Lyric text written with `textContent` — closes an HTML-injection path from
      LRCLIB data that the old `innerHTML` renderer had
- [x] Translation toggle in the top bar, persisted like pinyin
- [x] Learning mode: hide the full pinyin line, show ruby pinyin only on saved words
- [ ] Ruby alignment above each character, if the under-line layout proves imprecise

**Verified:** a stubbed 4-line render produced
`故事的小黄花 / gù shì de xiǎo huáng huā` and
`从出生那年就飘着 / cóng chū shēng nà nián jiù piāo zhe`, skipped pinyin for the
romanised line, and persisted the toggle state. Whole-line annotation keeps
particles correct (`下课了，我们去吃饭吧 / xià kè le， wǒ men qù chī fàn ba`) and
keeps Latin words intact (`Hello 世界 / Hello shì jiè`). The study overlay slices
the same annotation per word. Screenshots checked at 1280 px and 500 px.

**Acceptance:** every line shows accurate pinyin; polyphones resolve in context
(`音乐 yuè`, `银行 háng`, `长江 cháng`); the toggle persists; a 60-line song
highlights smoothly.

### Phase 3 — Sync reliability · ~1.5–2 days

Goal: lyrics that are present, aligned, and instant on reload.

- [x] Per-track offset: buttons under the progress bar and `[` / `]` keys shift
      ±50 ms, saved per track
- [ ] Apply offset to highlighting only — never to seek
- [ ] `parseLrc`: multiple timestamps per line, `mm:ss` and `hh:mm:ss`,
      1–3 digit fractions, skip metadata tags
- [ ] Matching: strip `feat.`, `Remastered`, `Live`, unify brackets; retry `/get`
      without album; ±3 s duration tolerance; rank `/search` by duration + title
- [ ] IndexedDB cache `{ trackId → synced, plain, source, offset, model, version }`
- [ ] Prefetch the next queue item once the current track resolves
- [ ] Unsynced fallback: scrollable text, highlighting disabled, "find better sync"
- [ ] Variant cleanup after OpenCC (`妳 → 你`, `祢`, stray full-width spaces)
- [ ] *Optional experiment:* local proxy in `server.js` to a Chinese lyric source
      (NetEase/QQ) for better C-pop coverage — flagged, off by default

**Acceptance:** reloading a song is instant with no network; offset persists;
previously failing tracks either resolve or are documented.

### Phase 4 — Translation quality and speed · ~1 day

- [ ] Batch lines with concurrency 3–4 instead of strictly serial
- [ ] Persist translations with the lyric cache; invalidate on model version bump
- [ ] Show which engine produced the text; allow manual override in settings
- [ ] Strip trailing spaces and HTML entities from MyMemory output
- [ ] Whole-song context: translate in chunks, not isolated lines
- [ ] *Optional:* bring-your-own-key (OpenAI-compatible) for context-aware,
      higher-quality lyric translation
- [ ] Word gloss: dedupe across the song, cache, reuse in the study overlay

**Acceptance:** a 40-line song translates in under ~10 s on the browser engine;
second load makes zero translation requests.

### Phase 5 — Finding Chinese music · ~1 day

- [ ] Search box over Spotify `/search` (tracks + playlists)
- [ ] Detect Han characters to mark Chinese results; "Chinese only" filter
- [ ] Curated starter list of well-known Chinese tracks (classic + modern)
- [ ] Play a search result directly (`uris` / `context_uri`)
- [ ] Device picker via `/me/player/devices` + transfer playback

**Acceptance:** search "周杰伦", pick a track, hear it — without leaving HanSong.

### Phase 6 — Study features and polish · ~1.5 days

- [x] Save words from the study overlay (hanzi, pinyin, gloss; grouped by song,
      highlighted in the lyric view)
- [ ] Export as CSV and Anki-compatible TSV
- [ ] Keyboard shortcuts: space, ←/→, `p`, `Esc`
- [ ] Mobile: bottom-sheet track list, sticky mini-player
- [ ] Error surfaces: Premium required, no active device, `403`, no lyrics
- [ ] Settings panel: toggles, offset, engine, reset cache

**Acceptance:** usable on a phone; vocab export imports into Anki.

### Phase 7 — Hardening · ~0.5 day

- [ ] PWA manifest + service worker for the app shell and cached lyrics
- [ ] QA matrix: Chrome/Edge, 360/768/1440 px, three playlists
- [ ] Update `README.md`; add a licence note (lyrics remain copyrighted; personal use)

---

## 4. Risks and constraints

| Risk | Likelihood | Mitigation |
|---|---|---|
| Spotify new-app restrictions block playlist items | Medium | Verify in Phase 1; fall back to search / queue / current track |
| Account lacks Premium | Medium | Playback control needs Premium; document and surface clearly |
| LRCLIB lacks a track | Medium | Search fallback, cache, optional Chinese source proxy |
| Lyrics drift from Spotify's audio (edits/intros) | Medium | Per-track offset calibration (Phase 3) |
| MyMemory rate limits / poor quality | High | Cache, batch, prefer browser engine, optional BYO key |
| Chrome Translator API unavailable | Medium | Existing three-tier fallback already covers it |
| Unlicensed lyric redistribution | Low (personal use) | Keep local, no public deployment |

## 5. Decisions

- **Pinyin layout** — one pinyin line under each lyric line. *Decided.*
- **Playback** — Spotify Premium with an active device. *Confirmed.*
- **Vocab saving** — built: click-to-save in the study panel, grouped by song,
  highlighted in the lyrics, with a Words panel. *Done.*
- **Translation** — free engines only for now; an optional API key for better
  lyric translation is still open.
- **Discovery** — still open; the app is playlist-driven today.

## 6. Sequencing

Phases 1 and 2 deliver the core experience and should come first. Phase 3 makes
it trustworthy; Phase 4 makes it pleasant; 5–7 make it a product. Total estimate
is roughly 6–8 focused days.

## 7. Progress log

- **2026-11-04 — baseline + pinyin.** Files recreated; zero-dependency dev server
  on `:5500`; pinyin line under every lyric; translations toggle; whole-line
  annotation so particles resolve correctly.
- **2026-11-04 — study changes.** Removed the study play / play-verse / loop
  controls; added per-song saved words with lyric highlighting and a Words
  panel; replaced auto-skip with the translations toggle; logout now preserves
  saved words.
- **2026-11-06 — smoother reading.** The lyric view now eases toward the active
  line (retargeting mid-scroll) and fades by distance from it; a per-track
  timing nudge (buttons and `[` / `]`) compensates for lyrics that lag fast
  songs.
- **2026-11-06 — learning mode.** A toggle swaps the full pinyin line for ruby
  annotations on saved words only, so the lyric view drills the vocabulary you
  marked.
