// Word segmentation + pinyin annotation.

let _pro = null;
function pro() {
  if (_pro) return _pro;
  if (typeof window !== 'undefined' && window.pinyinPro) _pro = window.pinyinPro;
  return _pro;
}

const segmenter =
  typeof Intl !== 'undefined' && Intl.Segmenter
    ? new Intl.Segmenter('zh-Hans', { granularity: 'word' })
    : null;

/**
 * Split a Chinese line into word-like segments and punctuation.
 */
export function segmentLine(text) {
  if (!text) return [];

  if (!segmenter) {
    // Fallback: one character per "word"
    return [...text].map(ch => ({
      text: ch,
      isWordLike: /\p{Script=Han}/u.test(ch)
    }));
  }

  return [...segmenter.segment(text)].map(s => ({
    text: s.segment,
    isWordLike: !!s.isWordLike
  }));
}

const HAN_RE = /\p{Script=Han}/u;
const PUNCT_RE = /[^\p{L}\p{N}\s]/u;

/**
 * Annotate every character of a line with pinyin, using the whole line as
 * context so particles and polyphones resolve correctly (了 le, 着 zhe,
 * 银行 háng). Returns one entry per character.
 */
export function annotateText(text) {
  const chars = [...(text || '')];
  const p = pro();

  if (!p) {
    return chars.map(ch => ({ char: ch, pinyin: '', isZh: HAN_RE.test(ch) }));
  }

  let details = [];
  try {
    details = p.pinyin(text, { type: 'all', toneType: 'symbol' }) || [];
  } catch (err) {
    console.warn('pinyin failed for', text, err);
  }

  // pinyin-pro returns one detail per character; if that ever diverges we
  // leave the line blank rather than risk mismatched syllables.
  const aligned = details.length === chars.length;
  if (!aligned) console.warn('pinyin alignment mismatch for:', text);

  return chars.map((ch, i) => {
    const isZh = HAN_RE.test(ch);
    const d = aligned ? details[i] : null;

    return {
      char: ch,
      pinyin: isZh && d && d.isZh && typeof d.pinyin === 'string' ? d.pinyin : '',
      isZh
    };
  });
}

/**
 * Build one readable pinyin line for a whole lyric line.
 *
 * Syllables are separated by single spaces, e.g. `hòu lái wǒ zǒng suàn …`,
 * which is the conventional layout for learners. Latin words stay together,
 * punctuation attaches to the preceding syllable, and lines with no Han
 * characters return '' so no empty row is rendered.
 */
export function pinyinLine(text) {
  if (!text || !HAN_RE.test(text)) return '';

  const parts = [];
  let latin = '';

  const flushLatin = () => {
    if (latin) {
      parts.push(latin);
      latin = '';
    }
  };

  for (const { char, pinyin, isZh } of annotateText(text)) {
    if (isZh) {
      flushLatin();
      parts.push(pinyin || char);
      continue;
    }

    if (/^\s+$/.test(char)) {
      flushLatin();
      continue;
    }

    if (PUNCT_RE.test(char)) {
      if (latin) latin += char;
      else if (parts.length) parts[parts.length - 1] += char;
      else parts.push(char);
      continue;
    }

    latin += char;
  }

  flushLatin();
  return parts.join(' ').trim();
}

/**
 * Annotate a single word. Prefer annotateText() when the whole line is
 * available, because context decides particles such as 了 and 着.
 */
export function annotateWord(word) {
  return annotateText(word);
}