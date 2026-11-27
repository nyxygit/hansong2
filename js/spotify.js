import { getAccessToken } from './auth.js';

async function apiFetch(url, options = {}) {
  const token = await getAccessToken();
  if (!token) throw new Error('No access token');

  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.headers || {})
    }
  });

  if (res.status === 204) return null;
  if (!res.ok) {
    let detail = '';
    try { detail = await res.text(); } catch {}
    throw new Error(`Spotify API error: ${res.status} ${detail}`);
  }

  return res.json();
}

export async function getCurrentlyPlaying() {
  return apiFetch('https://api.spotify.com/v1/me/player/currently-playing');
}

export async function playPause() {
  const data = await apiFetch('https://api.spotify.com/v1/me/player');
  if (data && data.is_playing) {
    return apiFetch('https://api.spotify.com/v1/me/player/pause', { method: 'PUT' });
  }
  return apiFetch('https://api.spotify.com/v1/me/player/play', { method: 'PUT' });
}

export async function nextTrack() {
  return apiFetch('https://api.spotify.com/v1/me/player/next', { method: 'POST' });
}

export async function previousTrack() {
  return apiFetch('https://api.spotify.com/v1/me/player/previous', { method: 'POST' });
}

export async function seek(positionMs) {
  const ms = Math.max(0, Math.floor(positionMs));
  return apiFetch(`https://api.spotify.com/v1/me/player/seek?position_ms=${ms}`, {
    method: 'PUT'
  });
}

export async function getUserPlaylists() {
  const all = [];
  let url = 'https://api.spotify.com/v1/me/playlists?limit=50';

  while (url) {
    const data = await apiFetch(url);
    if (!data) break;
    all.push(...data.items);
    url = data.next;
  }

  return all;
}

export async function playContext(contextUri, offsetPosition = 0) {
  return apiFetch('https://api.spotify.com/v1/me/player/play', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      context_uri: contextUri,
      offset: { position: offsetPosition }
    })
  });
}

/**
 * Fetch tracks for a playlist.
 *
 * Uses GET /playlists/{id} which returns the first 100 tracks embedded
 * in `tracks.items`. This endpoint is not affected by the recent change
 * that makes /playlists/{id}/tracks return 403 for new apps.
 *
 * For longer playlists this only returns the first 100 tracks.
 */
export async function getPlaylistTracks(playlistId) {
  const data = await apiFetch(
    `https://api.spotify.com/v1/playlists/${playlistId}`
  );
  if (!data) return [];

  // Spotify has changed the shape over time:
  //   newer:  data.items.items[].item
  //   older:  data.tracks.items[].track
  // Handle both.
  const container = data.items || data.tracks;
  const items = container?.items || [];

  return items.map(entry => ({
    track: entry?.item || entry?.track || null
  }));
}