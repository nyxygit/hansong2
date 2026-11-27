# HanSong

Learn Chinese through the music you already listen to.

HanSong follows your Spotify playback and shows the current song's lyrics in
**simplified Chinese**, with **pinyin** and an **English translation**, highlighted
in time with the music. Each lyric line reads top to bottom as hanzi → pinyin →
translation; both rows can be hidden from the top bar and those choices are
remembered. Click any line to open the study overlay for a word-by-word
breakdown, then click a word to save it. Saved words are tinted amber in the
lyrics and grouped by song under the **Words** button. **Learning mode** turns
the full pinyin line off and shows pinyin only above the words you have saved,
turning the lyrics into a review sheet.

---

## Requirements

| Requirement | Notes |
|---|---|
| Node.js 18+ | Only used to serve the static files |
| Spotify **Premium** | Playback control goes through the Web API |
| A Spotify app | Redirect URI must be `http://127.0.0.1:5500/` |
| Chrome or Edge | Recommended: uses the built-in Translator API |

## Run it

```powershell
cd "D:\Deepseek Projects\HanSong"
npm start
```

Open <http://127.0.0.1:5500/>.

> Keep the origin exactly `http://127.0.0.1:5500`. That URI is registered with
> Spotify; a different port or `localhost` will fail the login redirect. If you
> must change it, update both `js/config.js` and the Redirect URI in the
> Spotify dashboard.

## Daily use

Two shortcuts are on your Desktop:

| Shortcut | What it does |
|---|---|
| **HanSong** | Starts the server if it is not running, then opens <http://127.0.0.1:5500/> |
| **HanSong (Stop)** | Stops the server |

The server runs hidden in the background, so closing the browser tab does not
stop it. Double-click **HanSong** any time to reopen the app.

From a terminal:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\hansong.ps1 start
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\hansong.ps1 stop
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\hansong.ps1 status
```

`npm stop` and `npm run status` do the same thing.

## Reading along

Lyrics ease toward the current line instead of snapping, and each line's opacity
fades with distance from the active one, so fast songs stay readable. Scrolling
pauses for a few seconds if you scroll by hand.

With **Learning mode** on, the full pinyin line is hidden and pinyin appears only
above saved words, as ruby text over the characters.

If a track's lyrics run ahead of or behind the music, nudge the timing under the
progress bar: **earlier** or **later** in 50 ms steps. `[` moves the lyrics
earlier and `]` moves them later. The offset is saved per track, shown in green
when non-zero, and **reset** clears it.

## Spotify setup (one time)

1. Open the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard).
2. Create an app (any name).
3. Add Redirect URI `http://127.0.0.1:5500/` and save.
4. Copy the **Client ID** into `js/config.js` (`CLIENT_ID`).
   The project already ships with the client ID it was built against.
5. Under **User Management**, add the account you log in with. Apps in
   development mode are limited to 25 users.

Audio never plays inside the page. HanSong is a remote control: open the Spotify
desktop app or phone, start playback, and HanSong follows the active device.

## How it works

```
Spotify Web API ──► current track / progress ──► app.js
                                                 │
LRCLIB ──► synced LRC ──► parse ──► OpenCC ──────┤
                                    (trad→simp)  │
pinyin-pro + Intl.Segmenter ──► pinyin ──────────┤
                                                 ▼
Translation engine chain ──► English ──► lyrics view (highlighted by timestamp)
```

- **Auth** — OAuth 2.0 Authorization Code + PKCE, entirely in the browser.
  No client secret, no backend.
- **Lyrics** — [LRCLIB](https://lrclib.net) by exact match, falling back to its
  search endpoint. Traditional characters are converted with OpenCC.
- **Pinyin** — `Intl.Segmenter` splits lines into words; `pinyin-pro` annotates
  the whole line so particles and polyphones resolve in context (了 `le`,
  着 `zhe`, 银行 `háng`).
- **Translation** — tries the browser's built-in Translator API first, then an
  on-device Transformers.js model in a worker, then MyMemory.
- **Saved words** — clicking a word in the study panel stores its hanzi, pinyin
  and gloss in `localStorage`, grouped by track. Nothing leaves the browser.

## Files

| File | Role |
|---|---|
| `index.html` | Page shell |
| `css/styles.css` | All styling |
| `js/config.js` | Client ID, redirect URI, scopes |
| `js/auth.js` | PKCE login, token storage, refresh |
| `js/spotify.js` | Thin Web API wrapper |
| `js/lyrics.js` | LRCLIB lookup, LRC parsing, OpenCC |
| `js/pinyin.js` | Segmentation, pinyin line, per-word annotation |
| `js/saved-words.js` | Per-track vocabulary storage and grouping |
| `js/translate.js` | Translation engine chain and caches |
| `js/translate-worker.js` | Transformers.js worker |
| `js/app.js` | State, polling, rendering, study overlay |
| `server.js` | Zero-dependency dev server on port 5500 |
| `scripts/hansong.ps1` | Start / stop / status helper behind the shortcuts |

## Known limitations

- **Pinyin is a reading line, not ruby.** It sits under each line, one syllable
  per space; it is not aligned character-by-character above the hanzi.
- **Saved words live in this browser only.** They survive logout, but there is no
  export or sync yet.
- **Lyrics depend on LRCLIB's community catalogue.** Obscure or instrumental
  tracks may have no entry, and some entries are unsynced.
- **No caching.** Every page load re-fetches and re-translates.
- **Timing is manual and per track.** If a track drifts, use the timing control
  or `[` / `]`; there is no automatic sync detection.
- **New Spotify app restrictions.** Apps created recently may receive `403` on
  playlist item endpoints; if the sidebar stays empty, that is the cause.
- **Machine translation is literal.** MyMemory in particular translates line by
  line without context.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `INVALID_CLIENT` on login | Client ID in `js/config.js` is wrong |
| Redirect mismatch | Origin must be `127.0.0.1:5500`, not `localhost` or another port |
| Login works, nothing plays | No active device, or account is not Premium |
| `403` when loading a playlist | New-app API restriction; see plan Phase 1 |
| No lyrics found | LRCLIB has no entry for that recording |
| Translation never appears | Browser offline, or all engines blocked/rate-limited |
