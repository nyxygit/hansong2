const lineCache = new Map();
const wordCache = new Map();

/* ---------- Translation engine chain ---------- */

// Chrome/Edge's built-in Translator API (best; no download, no key)
async function createChromeEngine() {
  if (!('Translator' in self)) return null;

  const opts = { sourceLanguage: 'zh', targetLanguage: 'en' };
  let availability;
  try {
    availability = await self.Translator.availability(opts);
  } catch {
    return null;
  }
  if (availability === 'unavailable') return null;

  let translator;
  try {
    translator = await self.Translator.create(opts);
  } catch {
    return null;
  }

  return async (texts) => {
    const out = [];
    for (const text of texts) {
      if (!text.trim()) { out.push(''); continue; }
      try {
        out.push(await translator.translate(text));
      } catch {
        out.push('');
      }
    }
    return out;
  };
}

// Transformers.js on-device model (works everywhere, first run downloads ~80MB)
function createTransformersEngine() {
  return new Promise((resolve, reject) => {
    let worker;
    try {
      worker = new Worker(
        new URL('./translate-worker.js', import.meta.url),
        { type: 'module' }
      );
    } catch (err) {
      reject(err);
      return;
    }

    let nextId = 0;
    const pending = new Map();

    worker.onmessage = (e) => {
      const { id, translations, error } = e.data;
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      error ? p.reject(new Error(error)) : p.resolve(translations);
    };

    worker.onerror = (err) => {
      // Fail all pending, then reject the setup
      for (const p of pending.values()) p.reject(err);
      pending.clear();
      reject(err);
    };

    const run = (texts) =>
      new Promise((res, rej) => {
        const id = nextId++;
        pending.set(id, { resolve: res, reject: rej });
        worker.postMessage({ id, texts });
      });

    // Warm-up: if the model can't load, fail setup so we fall through
    run(['你好'])
      .then(() => resolve(run))
      .catch(reject);
  });
}

// MyMemory — always available, rate-limited, so we throttle
function createMyMemoryEngine() {
  return async (texts) => {
    const out = [];
    for (const text of texts) {
      if (!text.trim()) { out.push(''); continue; }
      if (wordCache.has(text)) { out.push(wordCache.get(text)); continue; }

      try {
        const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
          text
        )}&langpair=zh-CN|en`;
        const res = await fetch(url);
        const data = await res.json();
        const translated = data.responseData?.translatedText || '';
        wordCache.set(text, translated);
        out.push(translated);
      } catch (err) {
        console.warn('MyMemory failed for', text, err);
        out.push('');
      }

      await new Promise(r => setTimeout(r, 120));
    }
    return out;
  };
}

let enginePromise = null;

async function getEngine() {
  if (!enginePromise) {
    enginePromise = (async () => {
      for (const make of [
        createChromeEngine,
        createTransformersEngine,
        createMyMemoryEngine
      ]) {
        try {
          const engine = await make();
          if (engine) return engine;
        } catch (err) {
          console.warn('Translation engine unavailable, trying next', err);
        }
      }
      throw new Error('No translation engine available');
    })();
  }
  return enginePromise;
}

/* ---------- Public API ---------- */

export async function translateText(text) {
  if (!text.trim()) return '';
  if (lineCache.has(text)) return lineCache.get(text);

  const engine = await getEngine();
  const [result] = await engine([text]);
  lineCache.set(text, result);
  return result;
}

export async function translateLines(lines) {
  const engine = await getEngine();
  const texts = lines.map(l => l.text);
  const translations = await engine(texts);

  return lines.map((line, i) => ({
    ...line,
    translation: translations[i] || ''
  }));
}

export async function translateWords(words) {
  const engine = await getEngine();
  return engine(words);
}