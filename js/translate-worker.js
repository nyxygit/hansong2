import { pipeline } from 'https://cdn.jsdelivr.net/npm/@xenova/transformers@3';

let translatorPromise = null;

function getTranslator() {
  if (!translatorPromise) {
    translatorPromise = pipeline('translation', 'Xenova/opus-mt-zh-en');
  }
  return translatorPromise;
}

self.onmessage = async (e) => {
  const { id, texts } = e.data;
  try {
    const translator = await getTranslator();
    const out = [];
    for (const text of texts) {
      if (!text.trim()) { out.push(''); continue; }
      const res = await translator(text, { max_length: 512 });
      out.push(res[0]?.translation_text ?? '');
    }
    self.postMessage({ id, translations: out });
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};