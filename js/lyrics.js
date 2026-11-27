const LRCLIB_BASE = 'https://lrclib.net/api';

export async function fetchLyrics(track) {
  const artist = track.artists?.[0]?.name || '';
  const title = track.name || '';
  const album = track.album?.name || '';
  const duration = Math.round((track.duration_ms || 0) / 1000);

  const params = new URLSearchParams({
    artist_name: artist,
    track_name: title,
    album_name: album,
    duration: duration
  });

  let res = await fetch(`${LRCLIB_BASE}/get?${params}`);

  if (!res.ok) {
    const searchParams = new URLSearchParams({ q: `${artist} ${title}` });
    const searchRes = await fetch(`${LRCLIB_BASE}/search?${searchParams}`);
    if (!searchRes.ok) return null;

    const results = await searchRes.json();
    if (!results.length) return null;

    // Prefer an entry with synced lyrics
    const best = results.find(r => r.syncedLyrics) || results[0];
    return {
      synced: best.syncedLyrics || '',
      plain: best.plainLyrics || ''
    };
  }

  const data = await res.json();
  return {
    synced: data.syncedLyrics || '',
    plain: data.plainLyrics || ''
  };
}

export function parseLrc(lrc) {
  if (!lrc) return [];

  return lrc
    .split('\n')
    .map(line => {
      const m = line.match(/^\[(\d{2}):(\d{2})(?:\.(\d{2,3}))?\](.*)/);
      if (!m) return null;

      const ms =
        Number(m[1]) * 60000 +
        Number(m[2]) * 1000 +
        (m[3] ? Number(m[3].padEnd(3, '0')) : 0);

      return { ms, text: m[4].trim() };
    })
    .filter(Boolean);
}

/* ---------- Traditional → Simplified ---------- */

let converters = null;

function getConverters() {
  if (converters) return converters;
  if (!window.OpenCC) return null;

  converters = [
    window.OpenCC.Converter({ from: 'tw', to: 'cn' }),
    window.OpenCC.Converter({ from: 'hk', to: 'cn' }),
    window.OpenCC.Converter({ from: 't',  to: 'cn' })
  ];
  return converters;
}

export function toSimplified(text) {
  const cs = getConverters();
  if (!cs) {
    console.warn('OpenCC not loaded — text unchanged:', text);
    return text;
  }

  for (const c of cs) {
    const out = c(text);
    if (out !== text) return out;
  }
  return text;
}