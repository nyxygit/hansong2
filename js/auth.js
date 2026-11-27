import { CLIENT_ID, REDIRECT_URI, SCOPES } from './config.js';

const AUTH_URL = 'https://accounts.spotify.com/authorize';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';

function generateRandomString(length) {
  const possible =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const values = crypto.getRandomValues(new Uint8Array(length));
  return values.reduce((acc, x) => acc + possible[x % possible.length], '');
}

async function sha256(plain) {
  const encoder = new TextEncoder();
  const data = encoder.encode(plain);
  return crypto.subtle.digest('SHA-256', data);
}

function base64url(input) {
  return btoa(String.fromCharCode(...new Uint8Array(input)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function storeTokens(data) {
  localStorage.setItem('access_token', data.access_token);
  if (data.refresh_token) {
    localStorage.setItem('refresh_token', data.refresh_token);
  }
  localStorage.setItem('expires_at', Date.now() + data.expires_in * 1000);
}

export async function login() {
  const verifier = generateRandomString(64);
  localStorage.setItem('pkce_verifier', verifier);

  const hashed = await sha256(verifier);
  const challenge = base64url(hashed);

  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    scope: SCOPES,
    code_challenge_method: 'S256',
    code_challenge: challenge
  });

  window.location.href = `${AUTH_URL}?${params.toString()}`;
}

export async function handleRedirect() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  if (!code) return false;

  const verifier = localStorage.getItem('pkce_verifier');

  const body = new URLSearchParams({
    client_id: CLIENT_ID,
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: verifier
  });

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });

  const data = await res.json();

  if (data.access_token) {
    storeTokens(data);
    window.history.replaceState({}, document.title, REDIRECT_URI);
    return true;
  }

  console.error('Token exchange failed', data);
  return false;
}

export function isLoggedIn() {
  return (
    !!localStorage.getItem('access_token') ||
    !!localStorage.getItem('refresh_token')
  );
}

export async function getAccessToken() {
  const token = localStorage.getItem('access_token');
  const expiresAt = Number(localStorage.getItem('expires_at'));

  if (token && Date.now() < expiresAt - 60000) {
    return token;
  }

  return refreshAccessToken();
}

async function refreshAccessToken() {
  const refreshToken = localStorage.getItem('refresh_token');
  if (!refreshToken) return null;

  const body = new URLSearchParams({
    client_id: CLIENT_ID,
    grant_type: 'refresh_token',
    refresh_token: refreshToken
  });

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });

  const data = await res.json();

  if (data.access_token) {
    storeTokens(data);
    return data.access_token;
  }

  return null;
}

export function logout() {
  // Drop only auth state. Saved words and reading preferences belong to the
  // user and must survive a logout.
  ['access_token', 'refresh_token', 'expires_at', 'pkce_verifier'].forEach(key =>
    localStorage.removeItem(key)
  );
  window.location.reload();
}