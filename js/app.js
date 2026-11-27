import { login, handleRedirect, isLoggedIn, logout } from './auth.js';
import {
  getCurrentlyPlaying,
  playPause,
  nextTrack,
  previousTrack,
  seek,
  getUserPlaylists,
  getPlaylistTracks,
  playContext
} from './spotify.js';
import { fetchLyrics, parseLrc, toSimplified } from './lyrics.js';
import { translateLines, translateWords } from './translate.js';
import { segmentLine, annotateText, pinyinLine } from './pinyin.js';
import {
  isSaved,
  toggleWord,
  removeWord,
  getSavedGroups,
  savedCount,
  clearSavedWords
} from './saved-words.js';

/* ---------- Tuning ---------- */

const POLL_INTERVAL_MS        = 3000;
const RESYNC_INTERVAL_MS      = 400;
const RESYNC_BURST_COUNT      = 8;
const SEEK_CONFIRM_TOLERANCE  = 1200;
const SEEK_CONFIRM_TIMEOUT_MS = 2000;

/* ---------- DOM ---------- */

const loginBtn      = document.getElementById('login-btn');
const logoutBtn     = document.getElementById('logout-btn');
const lyricsEl      = document.getElementById('lyrics');
const playPauseBtn  = document.getElementById('play-pause-btn');
const nextBtn       = document.getElementById('next-btn');
const prevBtn       = document.getElementById('prev-btn');
const artworkEl     = document.getElementById('artwork');
const trackTitleEl  = document.getElementById('track-title');
const trackArtistEl = document.getElementById('track-artist');

const progressTrack  = document.getElementById('progress-track');
const progressFill   = document.getElementById('progress-fill');
const progressThumb  = document.getElementById('progress-thumb');
const timeCurrentEl  = document.getElementById('time-current');
const timeTotalEl    = document.getElementById('time-total');

const syncRow       = document.getElementById('sync-row');
const syncValueEl   = document.getElementById('sync-value');
const syncEarlierBtn = document.getElementById('sync-earlier');
const syncLaterBtn  = document.getElementById('sync-later');
const syncResetBtn  = document.getElementById('sync-reset');

const playlistSelect    = document.getElementById('playlist-select');
const pinyinToggle      = document.getElementById('pinyin-toggle');
const translationToggle = document.getElementById('translation-toggle');
const learningToggle    = document.getElementById('learning-toggle');

const wordsBtn      = document.getElementById('words-btn');
const wordsCountEl  = document.getElementById('words-count');
const wordsPanel    = document.getElementById('words-panel');
const wordsCloseBtn = document.getElementById('words-close');
const wordsBody     = document.getElementById('words-body');
const wordsClearBtn = document.getElementById('words-clear');

const sidebar       = document.getElementById('sidebar');
const sidebarTitle  = document.getElementById('sidebar-title');
const sidebarCount  = document.getElementById('sidebar-count');
const trackListEl   = document.getElementById('track-list');

const studyPanel        = document.getElementById('study-panel');
const studyCloseBtn     = document.getElementById('study-close');
const studyPrevBtn      = document.getElementById('study-prev');
const studyNextBtn      = document.getElementById('study-next');
const studyPositionEl   = document.getElementById('study-position');
const studyBreakdownEl  = document.getElementById('study-breakdown');
const studyFullTransEl  = document.getElementById('study-full-translation');

/* ---------- State ---------- */

let currentTrackId    = null;
let lyricLines        = [];
let currentLineIndex  = -1;
let pollInterval      = null;
let isPlaying         = false;
let lastProgress      = 0;
let lastSync          = 0;
let trackDuration     = 0;

let isDragging        = false;

let studyIndex        = -1;

let resyncTimer       = null;
let pollInFlight      = false;
let seekToken         = 0;

let pendingSeek       = null;

// Lyric timing. Positive lead shows lyrics earlier, compensating a laggy track.
let hasSyncedLyrics = false;
let lyricLeadMs = 0;

const LEAD_KEY = 'hansong:lyricLead';
let leadMap = {};
try {
  const savedLeads = JSON.parse(localStorage.getItem(LEAD_KEY) || '{}');
  leadMap = savedLeads && typeof savedLeads === 'object' ? savedLeads : {};
} catch {
  leadMap = {};
}

// Smooth-scroll state for the lyric view.
let scrollRaf = null;
let scrollTargetY = null;
let scrollLastTs = 0;
let scrollPauseUntil = 0;
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

// Playlist context
let currentPlaylistUri   = null;
let currentPlaylistId    = null;
let playlistTracks       = [];   // [{ uri, id, name, artists, index }]
let activeTrackListEl    = null;

// Track currently loaded, used as the bucket when saving vocabulary.
let currentTrack = null;   // { id, name, artist }

const wordGlossCache  = new Map();

// Reading preferences survive reloads.
const PINYIN_KEY = 'hansong:showPinyin';
const TRANSLATION_KEY = 'hansong:showTranslation';
const LEARNING_KEY = 'hansong:learningMode';
let showPinyin = localStorage.getItem(PINYIN_KEY) !== '0';
let showTranslation = localStorage.getItem(TRANSLATION_KEY) !== '0';
// Learning mode hides the full pinyin line and annotates saved words instead.
let learningMode = localStorage.getItem(LEARNING_KEY) === '1';

/* ---------- Polling (declared before init) ---------- */

function startPolling() {
  if (pollInterval) clearInterval(pollInterval);
  pollInterval = setInterval(updateCurrentlyPlaying, POLL_INTERVAL_MS);
  updateCurrentlyPlaying();
}

/* ---------- Boot ---------- */

async function init() {
  applyReadingPrefs();
  applyLearningMode();
  refreshWordCount();
  await handleRedirect();

  if (!isLoggedIn()) {
    loginBtn.style.display = 'inline-block';
    logoutBtn.style.display = 'none';
    playlistSelect.disabled = true;
    return;
  }

  loginBtn.style.display = 'none';
  logoutBtn.style.display = 'inline-block';

  await loadUserPlaylists();
  startPolling();
  requestAnimationFrame(tick);
}

/* ---------- Playlist picker ---------- */

async function loadUserPlaylists() {
  playlistSelect.disabled = true;
  playlistSelect.innerHTML = '<option value="">Loading playlists…</option>';

  try {
    const playlists = await getUserPlaylists();

    playlistSelect.innerHTML = '<option value="">Select a playlist…</option>';

    playlists
      .filter(p => p && p.uri)
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.uri;
        opt.textContent = `${p.name} (${p.tracks?.total ?? '?'})`;
        opt.dataset.playlistId = p.id;
        playlistSelect.appendChild(opt);
      });

    playlistSelect.disabled = false;
  } catch (err) {
    console.error('Failed to load playlists', err);
    playlistSelect.innerHTML = '<option value="">Could not load playlists</option>';
  }
}

async function startPlaylist(uri, playlistId) {
  if (!uri) {
    currentPlaylistUri = null;
    currentPlaylistId = null;
    playlistTracks = [];
    renderSidebar();
    return;
  }

  currentPlaylistUri = uri;
  currentPlaylistId = playlistId;

  // Fetch track list and start playback in parallel
  const tracksPromise = fetchAndRenderPlaylistTracks(playlistId);

  try {
    await playContext(uri, 0);
    setPlayPauseIcon(true);
    scheduleResync();
  } catch (err) {
    console.error('Failed to start playlist', err);
  }

  await tracksPromise;
}

async function fetchAndRenderPlaylistTracks(playlistId) {
  sidebar.hidden = false;
  sidebarTitle.textContent = 'Loading…';
  sidebarCount.textContent = '';
  trackListEl.innerHTML = '<div class="sidebar-status">Loading tracks…</div>';

  try {
    const items = await getPlaylistTracks(playlistId);

    // Flatten into a simple list, filtering out podcast episodes and local files
    playlistTracks = items
      .map((item, index) => {
        const t = item?.track;
        if (!t || !t.uri || t.is_local) return null;
        if (t.type && t.type !== 'track') return null;
        return {
          uri: t.uri,
          id: t.id,
          name: t.name,
          artists: t.artists?.map(a => a.name).join(', ') || '',
          index
        };
      })
      .filter(Boolean);

    const selectedOpt = playlistSelect.selectedOptions[0];
    const playlistName = selectedOpt?.textContent?.replace(/\s*\(\d+\)\s*$/, '') || 'Playlist';
    sidebarTitle.textContent = playlistName;
    sidebarCount.textContent = `${playlistTracks.length} tracks`;

    if (!playlistTracks.length) {
      trackListEl.innerHTML = '<div class="sidebar-status">This playlist has no playable tracks.</div>';
    } else {
      renderSidebar();
    }
  } catch (err) {
    console.error('Failed to load playlist tracks', err);
    // Keep the sidebar visible and show the error — don't hide it
    sidebarTitle.textContent = 'Error';
    sidebarCount.textContent = '';
    trackListEl.innerHTML =
      '<div class="sidebar-status">Could not load tracks. Try logging out and back in.</div>';
  }
}

function renderSidebar() {
  trackListEl.innerHTML = '';
  activeTrackListEl = null;

  if (!playlistTracks.length) {
    // Only hide when we genuinely have nothing to show and no error
    if (!trackListEl.querySelector('.sidebar-status')) {
      sidebar.hidden = true;
    }
    return;
  }

  sidebar.hidden = false;

  playlistTracks.forEach((t, i) => {
    const li = document.createElement('li');
    li.className = 'track-item';
    li.dataset.uri = t.uri;
    li.dataset.trackId = t.id;

    li.innerHTML = `
      <span class="track-index">${i + 1}</span>
      <span class="track-item-body">
        <span class="track-item-title">${escapeHtml(t.name)}</span>
        <span class="track-item-artist">${escapeHtml(t.artists)}</span>
      </span>
    `;

    li.addEventListener('click', () => onTrackListClick(t));
    trackListEl.appendChild(li);
  });

  if (currentTrackId) highlightSidebarTrack(currentTrackId);
}

async function onTrackListClick(t) {
  if (!currentPlaylistUri) return;

  try {
    await playContext(currentPlaylistUri, t.index);
    setPlayPauseIcon(true);
    highlightSidebarTrack(t.id);
    currentTrackId = t.id;
    scheduleResync();
  } catch (err) {
    console.error('Failed to play track', err);
  }
}

function highlightSidebarTrack(trackId) {
  if (activeTrackListEl) activeTrackListEl.classList.remove('active');

  const el = trackListEl.querySelector(`[data-track-id="${cssEscape(trackId)}"]`);
  if (el) {
    el.classList.add('active');
    activeTrackListEl = el;
    el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  } else {
    activeTrackListEl = null;
  }
}

/* ---------- Play/pause icon sync ---------- */

function setPlayPauseIcon(playing) {
  isPlaying = playing;
  playPauseBtn.textContent = playing ? '⏸' : '▶';
}

/* ---------- Virtual clock ---------- */

function currentPosition() {
  if (pendingSeek) return pendingSeek.positionMs;
  const elapsed = isPlaying ? performance.now() - lastSync : 0;
  return lastProgress + elapsed;
}

/* ---------- Spotify polling ---------- */

async function updateCurrentlyPlaying() {
  if (pollInFlight) return;
  pollInFlight = true;

  try {
    const data = await getCurrentlyPlaying();

    if (!data || !data.item) {
      trackTitleEl.textContent = 'Nothing playing';
      trackArtistEl.textContent = '';
      artworkEl.removeAttribute('src');
      lyricsEl.innerHTML = '';
      lyricLines = [];
      currentLineIndex = -1;
      trackDuration = 0;
      pendingSeek = null;
      currentTrack = null;
      // Reset so the same track reloads its lyrics when playback resumes.
      currentTrackId = null;
      hasSyncedLyrics = false;
      lyricLeadMs = 0;
      updateSyncUI();
      stopScrollAnimation();
      setPlayPauseIcon(false);
      updateProgressUI(0);
      return;
    }

    const track = data.item;

    currentTrack = {
      id: track.id,
      name: track.name,
      artist: (track.artists || []).map(a => a.name).join(', ')
    };

    trackTitleEl.textContent = track.name;
    trackArtistEl.textContent = track.artists.map(a => a.name).join(', ');

    const imageUrl = track.album?.images?.[0]?.url;
    if (imageUrl && artworkEl.src !== imageUrl) artworkEl.src = imageUrl;

    trackDuration = track.duration_ms || 0;
    timeTotalEl.textContent = formatTime(trackDuration);

    setPlayPauseIcon(!!data.is_playing);

    if (track.id !== currentTrackId) {
      highlightSidebarTrack(track.id);
    }

    const apiPos = data.progress_ms || 0;
    const now = performance.now();

    if (!isDragging) {
      if (pendingSeek) {
        const age = now - pendingSeek.issuedAt;
        const landed =
          Math.abs(apiPos - pendingSeek.positionMs) < SEEK_CONFIRM_TOLERANCE;
        const timedOut = age > SEEK_CONFIRM_TIMEOUT_MS;

        if (landed || timedOut) {
          pendingSeek = null;
          lastProgress = apiPos;
          lastSync = now;
        }
      } else {
        lastProgress = apiPos;
        lastSync = now;
      }
    }

    if (track.id !== currentTrackId) {
      currentTrackId = track.id;
      pendingSeek = null;
      loadLeadForTrack(track.id);
      hasSyncedLyrics = false;
      updateSyncUI();
      closeStudy();
      await loadLyricsForTrack(track);
    }
  } catch (err) {
    console.error(err);
  } finally {
    pollInFlight = false;
  }
}

function scheduleResync() {
  if (resyncTimer) clearInterval(resyncTimer);

  let remaining = RESYNC_BURST_COUNT;
  updateCurrentlyPlaying();
  remaining--;

  resyncTimer = setInterval(() => {
    updateCurrentlyPlaying();
    remaining--;
    if (remaining <= 0) {
      clearInterval(resyncTimer);
      resyncTimer = null;
    }
  }, RESYNC_INTERVAL_MS);
}

/* ---------- Animation loop ---------- */

function tick() {
  const pos = currentPosition();
  highlightCurrentLine(pos);
  if (!isDragging) updateProgressUI(pos);

  requestAnimationFrame(tick);
}

/* ---------- Progress bar ---------- */

function formatTime(ms) {
  const total = Math.max(0, Math.floor((ms || 0) / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function updateProgressUI(ms) {
  if (!trackDuration) {
    progressFill.style.width = '0%';
    progressThumb.style.left = '0%';
    timeCurrentEl.textContent = '0:00';
    return;
  }
  const pct = Math.max(0, Math.min(100, (ms / trackDuration) * 100));
  progressFill.style.width = pct + '%';
  progressThumb.style.left = pct + '%';
  timeCurrentEl.textContent = formatTime(ms);
}

function msFromPointer(e) {
  const rect = progressTrack.getBoundingClientRect();
  const x = (e.clientX ?? 0) - rect.left;
  const frac = Math.max(0, Math.min(1, x / rect.width));
  return frac * trackDuration;
}

progressTrack.addEventListener('pointerdown', e => {
  if (!trackDuration) return;
  isDragging = true;
  progressTrack.setPointerCapture(e.pointerId);
  updateProgressUI(msFromPointer(e));
});

progressTrack.addEventListener('pointermove', e => {
  if (!isDragging) return;
  updateProgressUI(msFromPointer(e));
});

progressTrack.addEventListener('pointerup', e => {
  if (!isDragging) return;
  isDragging = false;
  doSeek(msFromPointer(e));
});

progressTrack.addEventListener('pointercancel', () => { isDragging = false; });

/* ---------- Unified seek ---------- */

async function doSeek(positionMs, { silent = false } = {}) {
  const myToken = ++seekToken;

  pendingSeek = { positionMs, issuedAt: performance.now() };
  currentLineIndex = -1;

  highlightCurrentLine(positionMs);
  updateProgressUI(positionMs);

  try {
    await seek(positionMs);
    if (myToken !== seekToken) return;
    scheduleResync();
  } catch (err) {
    if (myToken !== seekToken) return;
    pendingSeek = null;
    if (!silent) console.error('Seek failed', err);
    updateCurrentlyPlaying();
  }
}

/* ---------- Lyrics loading ---------- */

async function loadLyricsForTrack(track) {
  lyricsEl.innerHTML = '<p class="status">Loading lyrics…</p>';
  lyricLines = [];
  currentLineIndex = -1;
  stopScrollAnimation();
  scrollPauseUntil = 0;
  hasSyncedLyrics = false;
  updateSyncUI();

  let raw = null;
  try {
    raw = await fetchLyrics(track);
  } catch (err) {
    console.warn('Lyrics fetch failed', err);
  }

  if (!raw || (!raw.synced && !raw.plain)) {
    lyricsEl.innerHTML = '<p class="status">No lyrics found for this track.</p>';
    updateSyncUI();
    return;
  }

  let lines;
  if (raw.synced) {
    lines = parseLrc(raw.synced);
  } else {
    lines = raw.plain
      .split('\n')
      .map(text => ({ ms: null, text: text.trim() }))
      .filter(l => l.text);
  }

  lines = lines.map(line => ({ ...line, text: toSimplified(line.text) }));

  lyricsEl.innerHTML = '<p class="status">Translating…</p>';
  lines = await translateLines(lines);

  lyricLines = lines;
  hasSyncedLyrics = lines.length > 0 && lines[0].ms !== null;
  updateSyncUI();
  renderLyrics();
}

function renderLyrics() {
  stopScrollAnimation();
  lyricsEl.innerHTML = '';

  lyricLines.forEach((line, index) => {
    // Annotate once per line model; toggling visibility never recomputes.
    if (line.pinyin === undefined) {
      line.pinyin = pinyinLine(line.text);
    }
    if (line.segments === undefined) {
      line.segments = segmentLine(line.text);
    }

    const div = document.createElement('div');
    div.className = 'lyric-line';
    div.dataset.index = index;

    const textWrap = document.createElement('div');
    textWrap.className = 'lyric-text';

    const chinese = document.createElement('div');
    chinese.className = 'chinese';

    if (line.annotation === undefined) {
      line.annotation = annotateText(line.text);
    }

    let charOffset = 0;

    for (const seg of line.segments) {
      const len = [...seg.text].length;
      const chars = line.annotation.slice(charOffset, charOffset + len);
      charOffset += len;

      if (!seg.isWordLike) {
        chinese.appendChild(document.createTextNode(seg.text));
        continue;
      }

      const span = document.createElement('span');
      span.className = 'lyric-word';
      span.dataset.word = seg.text;
      span._chars = chars;
      fillWordSpan(span, seg.text, chars);
      chinese.appendChild(span);
    }

    textWrap.appendChild(chinese);

    if (line.pinyin) {
      const pinyin = document.createElement('div');
      pinyin.className = 'pinyin';
      pinyin.lang = 'zh-Latn';
      pinyin.textContent = line.pinyin;
      textWrap.appendChild(pinyin);
    }

    if (line.translation) {
      const translation = document.createElement('div');
      translation.className = 'translation';
      translation.textContent = line.translation;
      textWrap.appendChild(translation);
    }

    div.appendChild(textWrap);

    const studyBtn = document.createElement('button');
    studyBtn.className = 'study-btn';
    studyBtn.type = 'button';
    studyBtn.setAttribute('aria-label', 'Study this line');
    studyBtn.textContent = '📖';
    studyBtn.addEventListener('click', e => {
      e.stopPropagation();
      openStudy(index);
    });
    div.appendChild(studyBtn);

    if (line.ms !== null) {
      div.classList.add('seekable');
      div.addEventListener('click', () => {
        if (lyricLines[index].ms !== null) doSeek(lyricLines[index].ms);
      });
    }

    lyricsEl.appendChild(div);
  });
}

/* ---------- Lyric scrolling ---------- */

function stopScrollAnimation() {
  if (scrollRaf) cancelAnimationFrame(scrollRaf);
  scrollRaf = null;
  scrollTargetY = null;
}

function targetScrollFor(el) {
  const containerRect = lyricsEl.getBoundingClientRect();
  const elRect = el.getBoundingClientRect();

  const centered =
    lyricsEl.scrollTop +
    (elRect.top + elRect.height / 2) -
    (containerRect.top + containerRect.height / 2);

  const max = Math.max(0, lyricsEl.scrollHeight - lyricsEl.clientHeight);
  return Math.max(0, Math.min(max, centered));
}

function scrollToLine(index, { instant = false } = {}) {
  if (performance.now() < scrollPauseUntil) return;

  const el = lyricsEl.querySelector(`.lyric-line[data-index="${index}"]`);
  if (!el) return;

  const target = targetScrollFor(el);

  if (instant || prefersReducedMotion.matches) {
    stopScrollAnimation();
    lyricsEl.scrollTop = target;
    return;
  }

  scrollTargetY = target;

  if (!scrollRaf) {
    scrollLastTs = performance.now();
    scrollRaf = requestAnimationFrame(stepScroll);
  }
}

function stepScroll(ts) {
  const dt = Math.min(64, Math.max(1, ts - scrollLastTs));
  scrollLastTs = ts;

  if (scrollTargetY === null) {
    scrollRaf = null;
    return;
  }

  const current = lyricsEl.scrollTop;
  const diff = scrollTargetY - current;

  if (Math.abs(diff) < 0.6) {
    lyricsEl.scrollTop = scrollTargetY;
    scrollRaf = null;
    return;
  }

  // Exponential smoothing: frame-rate independent, and retargets mid-flight
  // so a fast song never queues up a stack of competing scrolls.
  const factor = 1 - Math.exp(-dt / 170);
  lyricsEl.scrollTop = current + diff * factor;
  scrollRaf = requestAnimationFrame(stepScroll);
}

function pauseAutoScroll() {
  scrollPauseUntil = performance.now() + 3500;
  stopScrollAnimation();
}

lyricsEl.addEventListener('wheel', pauseAutoScroll, { passive: true });
lyricsEl.addEventListener('touchmove', pauseAutoScroll, { passive: true });

/* ---------- Lyric timing ---------- */

function updateSyncUI() {
  const visible = hasSyncedLyrics && !!currentTrackId;
  syncRow.hidden = !visible;
  if (!visible) return;

  const sign = lyricLeadMs > 0 ? '+' : lyricLeadMs < 0 ? '−' : '';
  syncValueEl.textContent =
    lyricLeadMs === 0 ? '0 ms' : `${sign}${Math.abs(lyricLeadMs)} ms`;
  syncValueEl.classList.toggle('adjusted', lyricLeadMs !== 0);
  syncResetBtn.hidden = lyricLeadMs === 0;
}

function loadLeadForTrack(trackId) {
  const saved = Number(leadMap[trackId]);
  lyricLeadMs = Number.isFinite(saved) ? saved : 0;
}

function persistLead() {
  if (!currentTrackId) return;

  if (lyricLeadMs === 0) delete leadMap[currentTrackId];
  else leadMap[currentTrackId] = lyricLeadMs;

  try {
    localStorage.setItem(LEAD_KEY, JSON.stringify(leadMap));
  } catch (err) {
    console.warn('Could not save lyric timing', err);
  }
}

function adjustLead(delta) {
  if (!hasSyncedLyrics || !currentTrackId) return;

  const next = Math.max(-2000, Math.min(2000, lyricLeadMs + delta));
  if (next === lyricLeadMs) return;

  lyricLeadMs = next;
  persistLead();
  updateSyncUI();
  highlightCurrentLine(currentPosition());
}

function resetLead() {
  if (lyricLeadMs === 0) return;

  lyricLeadMs = 0;
  persistLead();
  updateSyncUI();
  highlightCurrentLine(currentPosition());
}

syncEarlierBtn.addEventListener('click', () => adjustLead(50));
syncLaterBtn.addEventListener('click', () => adjustLead(-50));
syncResetBtn.addEventListener('click', resetLead);

/* ---------- Active line ---------- */

function highlightCurrentLine(progressMs) {
  if (!lyricLines.length || lyricLines[0].ms === null) return;

  const effective = progressMs + lyricLeadMs;

  let index = -1;
  for (let i = 0; i < lyricLines.length; i++) {
    if (lyricLines[i].ms <= effective) index = i;
    else break;
  }

  if (index === currentLineIndex) return;

  const firstHighlight = currentLineIndex === -1;
  currentLineIndex = index;

  lyricsEl.querySelectorAll('.lyric-line').forEach((el, i) => {
    el.classList.toggle('active', i === index);

    if (index < 0) {
      el.style.removeProperty('--line-opacity');
      return;
    }

    const distance = Math.abs(i - index);
    const opacity =
      distance === 0 ? 1 : Math.max(0.24, 0.62 - (distance - 1) * 0.12);

    el.style.setProperty('--line-opacity', String(opacity));
  });

  if (index >= 0) {
    scrollToLine(index, { instant: firstHighlight });
  }
}

/* ---------- Study panel ---------- */

async function openStudy(index) {
  if (index < 0 || index >= lyricLines.length) return;
  studyIndex = index;
  studyPanel.hidden = false;
  await renderStudy();
}

function closeStudy() {
  studyPanel.hidden = true;
  studyIndex = -1;
}

async function renderStudy() {
  const line = lyricLines[studyIndex];
  if (!line) return;

  studyPositionEl.textContent = `Line ${studyIndex + 1} of ${lyricLines.length}`;
  studyPrevBtn.disabled = studyIndex === 0;
  studyNextBtn.disabled = studyIndex === lyricLines.length - 1;

  const segments = segmentLine(line.text);
  const wordTexts = segments.filter(s => s.isWordLike).map(s => s.text);
  const glosses = await glossWords(wordTexts);

  // Annotate the whole line once so particles agree with the main view,
  // then slice the result into the segmented words.
  const annotated = annotateText(line.text);
  let charOffset = 0;

  let gi = 0;
  const words = segments.map(seg => {
    const len = [...seg.text].length;
    const chars = annotated.slice(charOffset, charOffset + len);
    charOffset += len;

    return {
      text: seg.text,
      isWordLike: seg.isWordLike,
      chars,
      gloss: seg.isWordLike ? (glosses[gi++] || '') : ''
    };
  });

  studyBreakdownEl.innerHTML = '';
  words.forEach(w => {
    const el = document.createElement('div');
    el.className = 'word';
    el.dataset.word = w.text;

    const pinyinHtml = w.chars
      .map(c => `<span>${escapeHtml(c.pinyin)}</span>`)
      .join('');
    const charsHtml = w.chars
      .map(c => `<span>${escapeHtml(c.char)}</span>`)
      .join('');

    el.innerHTML = `
      <div class="word-pinyin">${pinyinHtml}</div>
      <div class="word-chars">${charsHtml}</div>
      ${w.gloss ? `<div class="word-gloss">${escapeHtml(w.gloss)}</div>` : ''}
    `;

    const hasHan = w.chars.some(c => c.isZh);

    if (w.isWordLike && hasHan && currentTrackId) {
      const saved = isSaved(currentTrackId, w.text);

      el.classList.add('savable');
      el.tabIndex = 0;
      el.setAttribute('role', 'button');
      el.title = saved ? 'Saved — click to remove' : 'Click to save this word';
      if (saved) el.classList.add('saved');

      const toggle = () => handleWordSave(w, el);
      el.addEventListener('click', toggle);
      el.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggle();
        }
      });
    }

    studyBreakdownEl.appendChild(el);
  });

  studyFullTransEl.textContent = line.translation || '(no translation)';
}

async function glossWords(words) {
  const missing = words.filter(w => !wordGlossCache.has(w));

  if (missing.length) {
    try {
      const results = await translateWords(missing);
      missing.forEach((w, i) => wordGlossCache.set(w, results[i] || ''));
    } catch (err) {
      console.warn('Word gloss failed', err);
      missing.forEach(w => wordGlossCache.set(w, ''));
    }
  }

  return words.map(w => wordGlossCache.get(w) || '');
}

/* ---------- Utilities ---------- */

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cssEscape(str) {
  if (window.CSS && typeof CSS.escape === 'function') return CSS.escape(str);
  return String(str).replace(/["\\]/g, '\\$&');
}

/* ---------- Study panel events ---------- */

studyCloseBtn.addEventListener('click', closeStudy);

studyPanel.addEventListener('click', e => {
  if (e.target === studyPanel) closeStudy();
});

document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  const tag = (e.target && e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

  // Shift lyric timing without leaving the keyboard.
  if (e.key === '[') { adjustLead(50); e.preventDefault(); return; }
  if (e.key === ']') { adjustLead(-50); e.preventDefault(); return; }

  if (e.key !== 'Escape') return;
  if (!wordsPanel.hidden) closeWordsPanel();
  else if (!studyPanel.hidden) closeStudy();
});

async function goToStudy(index) {
  if (index < 0 || index >= lyricLines.length) return;
  await openStudy(index);
  const line = lyricLines[studyIndex];
  if (line && line.ms !== null) {
    doSeek(line.ms);
  }
}

studyPrevBtn.addEventListener('click', () => goToStudy(studyIndex - 1));
studyNextBtn.addEventListener('click', () => goToStudy(studyIndex + 1));

/* ---------- Reading preferences ---------- */

function applyReadingPrefs() {
  lyricsEl.classList.toggle('hide-pinyin', !showPinyin);
  lyricsEl.classList.toggle('hide-translation', !showTranslation);
  pinyinToggle.checked = showPinyin;
  translationToggle.checked = showTranslation;
}

pinyinToggle.addEventListener('change', () => {
  showPinyin = pinyinToggle.checked;
  localStorage.setItem(PINYIN_KEY, showPinyin ? '1' : '0');
  applyReadingPrefs();
});

translationToggle.addEventListener('change', () => {
  showTranslation = translationToggle.checked;
  localStorage.setItem(TRANSLATION_KEY, showTranslation ? '1' : '0');
  applyReadingPrefs();
});

/* ---------- Learning mode ---------- */

function applyLearningMode() {
  lyricsEl.classList.toggle('learning-mode', learningMode);
  learningToggle.checked = learningMode;
  // The full pinyin line is irrelevant while learning mode is on.
  pinyinToggle.disabled = learningMode;

  lyricsEl.querySelectorAll('.lyric-word').forEach(el => {
    fillWordSpan(el, el.dataset.word || '', el._chars);
  });
}

learningToggle.addEventListener('change', () => {
  learningMode = learningToggle.checked;
  localStorage.setItem(LEARNING_KEY, learningMode ? '1' : '0');
  applyLearningMode();
});

/* ---------- Saved words ---------- */

function refreshWordCount() {
  const n = savedCount();
  wordsCountEl.textContent = String(n);
  wordsBtn.setAttribute('aria-label', `Saved words (${n})`);
}

function refreshSavedHighlights() {
  lyricsEl.querySelectorAll('.lyric-word').forEach(el => {
    fillWordSpan(el, el.dataset.word || '', el._chars);
  });
}

/**
 * Render one lyric word. Normally plain text (saved words just get a tint),
 * but in learning mode a saved word becomes ruby text so only the vocabulary
 * you have marked carries pinyin.
 */
function fillWordSpan(span, word, chars) {
  const saved = !!currentTrackId && isSaved(currentTrackId, word);
  span.classList.toggle('saved-word', saved);

  const hasPinyin = Array.isArray(chars) && chars.some(c => c.pinyin);

  if (!saved || !learningMode || !hasPinyin) {
    span.textContent = word;
    return;
  }

  const ruby = document.createElement('ruby');
  for (const ch of chars) {
    ruby.appendChild(document.createTextNode(ch.char));
    if (ch.pinyin) {
      const rt = document.createElement('rt');
      rt.textContent = ch.pinyin;
      ruby.appendChild(rt);
    }
  }

  span.replaceChildren(ruby);
}

function handleWordSave(word, el) {
  if (!currentTrackId || !currentTrack) return;

  const pinyin = word.chars.map(c => c.pinyin).filter(Boolean).join(' ');
  const saved = toggleWord({
    trackId: currentTrackId,
    trackName: currentTrack.name,
    artist: currentTrack.artist,
    word: word.text,
    pinyin,
    gloss: word.gloss
  });

  el.classList.toggle('saved', saved);
  el.title = saved ? 'Saved — click to remove' : 'Click to save this word';
}

function renderWordsPanel() {
  wordsBody.innerHTML = '';

  const groups = getSavedGroups();

  if (!groups.length) {
    const empty = document.createElement('p');
    empty.className = 'words-empty';
    empty.textContent = 'No saved words yet. Open a lyric line, then click a word to save it.';
    wordsBody.appendChild(empty);
    wordsClearBtn.hidden = true;
    return;
  }

  wordsClearBtn.hidden = false;

  for (const group of groups) {
    const section = document.createElement('section');
    section.className = 'word-group';

    const head = document.createElement('div');
    head.className = 'word-group-head';

    const meta = document.createElement('div');
    meta.className = 'word-group-meta';

    const title = document.createElement('div');
    title.className = 'word-group-title';
    title.textContent = group.trackName || 'Unknown track';

    const artist = document.createElement('div');
    artist.className = 'word-group-artist';
    artist.textContent = group.artist || '';

    meta.append(title, artist);

    const badge = document.createElement('span');
    badge.className = 'word-group-count';
    badge.textContent = `${group.words.length} word${group.words.length === 1 ? '' : 's'}`;

    head.append(meta, badge);
    section.appendChild(head);

    const list = document.createElement('ul');
    list.className = 'word-list';

    for (const item of group.words) {
      const li = document.createElement('li');
      li.className = 'saved-item';

      const main = document.createElement('div');
      main.className = 'saved-main';

      const line1 = document.createElement('div');
      line1.className = 'saved-line1';

      const hanzi = document.createElement('span');
      hanzi.className = 'saved-hanzi';
      hanzi.textContent = item.word;

      const py = document.createElement('span');
      py.className = 'saved-pinyin';
      py.textContent = item.pinyin || '';

      line1.append(hanzi, py);

      const gloss = document.createElement('div');
      gloss.className = 'saved-gloss';
      gloss.textContent = item.gloss || '—';

      main.append(line1, gloss);

      const remove = document.createElement('button');
      remove.className = 'saved-remove';
      remove.type = 'button';
      remove.setAttribute('aria-label', `Remove ${item.word}`);
      remove.textContent = '✕';
      remove.addEventListener('click', () => removeWord(item.trackId, item.word));

      li.append(main, remove);
      list.appendChild(li);
    }

    section.appendChild(list);
    wordsBody.appendChild(section);
  }
}

function openWordsPanel() {
  renderWordsPanel();
  wordsPanel.hidden = false;
}

function closeWordsPanel() {
  wordsPanel.hidden = true;
}

wordsBtn.addEventListener('click', openWordsPanel);
wordsCloseBtn.addEventListener('click', closeWordsPanel);

wordsPanel.addEventListener('click', e => {
  if (e.target === wordsPanel) closeWordsPanel();
});

wordsClearBtn.addEventListener('click', () => {
  if (!savedCount()) return;
  if (window.confirm('Remove all saved words? This cannot be undone.')) {
    clearSavedWords();
  }
});

window.addEventListener('hansong:words-changed', () => {
  refreshWordCount();
  refreshSavedHighlights();
  if (!wordsPanel.hidden) renderWordsPanel();
});

/* ---------- Topbar events ---------- */

playlistSelect.addEventListener('change', () => {
  const opt = playlistSelect.selectedOptions[0];
  const playlistId = opt?.dataset.playlistId || '';
  startPlaylist(playlistSelect.value, playlistId);
});

/* ---------- Main playback events ---------- */

loginBtn.addEventListener('click', login);
logoutBtn.addEventListener('click', logout);

playPauseBtn.addEventListener('click', async () => {
  const desired = !isPlaying;
  setPlayPauseIcon(desired);

  try {
    await playPause();
    scheduleResync();
  } catch (err) {
    console.error(err);
    updateCurrentlyPlaying();
  }
});

nextBtn.addEventListener('click', async () => {
  try {
    await nextTrack();
    scheduleResync();
  } catch (err) {
    console.error(err);
  }
});

prevBtn.addEventListener('click', async () => {
  try {
    await previousTrack();
    scheduleResync();
  } catch (err) {
    console.error(err);
  }
});

init();