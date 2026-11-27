// Saved vocabulary, grouped by track. Persisted in localStorage so a study
// session survives refreshes and logouts.

const STORAGE_KEY = 'hansong:savedWords';

const keyOf = (trackId, word) => `${trackId}\u0000${word}`;

function read() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];

    return parsed.filter(
      it =>
        it &&
        typeof it.trackId === 'string' &&
        typeof it.word === 'string' &&
        it.word.length > 0
    );
  } catch {
    return [];
  }
}

let items = read();
let savedKeys = new Set(items.map(it => keyOf(it.trackId, it.word)));

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch (err) {
    console.warn('Could not persist saved words', err);
  }

  savedKeys = new Set(items.map(it => keyOf(it.trackId, it.word)));
  window.dispatchEvent(new CustomEvent('hansong:words-changed'));
}

export function isSaved(trackId, word) {
  if (!trackId || !word) return false;
  return savedKeys.has(keyOf(trackId, word));
}

export function savedCount() {
  return items.length;
}

/** Adds the word, or removes it if already saved. Returns the new state. */
export function toggleWord(entry) {
  const { trackId, word } = entry;
  if (!trackId || !word) return false;

  const k = keyOf(trackId, word);

  if (savedKeys.has(k)) {
    items = items.filter(it => keyOf(it.trackId, it.word) !== k);
    persist();
    return false;
  }

  items.push({
    trackId,
    trackName: entry.trackName || '',
    artist: entry.artist || '',
    word,
    pinyin: entry.pinyin || '',
    gloss: entry.gloss || '',
    savedAt: Date.now()
  });
  persist();
  return true;
}

export function removeWord(trackId, word) {
  const k = keyOf(trackId, word);
  if (!savedKeys.has(k)) return;

  items = items.filter(it => keyOf(it.trackId, it.word) !== k);
  persist();
}

export function clearSavedWords() {
  if (!items.length) return;
  items = [];
  persist();
}

/** Groups saved words by track, most recently studied track first. */
export function getSavedGroups() {
  const groups = new Map();

  for (const it of items) {
    if (!groups.has(it.trackId)) {
      groups.set(it.trackId, {
        trackId: it.trackId,
        trackName: it.trackName,
        artist: it.artist,
        words: [],
        lastSavedAt: 0
      });
    }

    const g = groups.get(it.trackId);
    g.words.push(it);
    g.lastSavedAt = Math.max(g.lastSavedAt, it.savedAt || 0);
  }

  return [...groups.values()]
    .sort((a, b) => b.lastSavedAt - a.lastSavedAt)
    .map(g => ({
      ...g,
      words: g.words.sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0))
    }));
}
