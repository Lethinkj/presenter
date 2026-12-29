import Fuse from 'fuse.js';

export const normalizeText = value => String(value || '').normalize('NFC').toLowerCase()
  .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

const vowels = {
  அ: 'a', ஆ: 'aa', இ: 'i', ஈ: 'ee', உ: 'u', ஊ: 'oo', எ: 'e', ஏ: 'ae',
  ஐ: 'ai', ஒ: 'o', ஓ: 'oa', ஔ: 'au',
};
const consonants = {
  க: 'k', ங: 'ng', ச: 's', ஞ: 'nj', ட: 't', ண: 'n', த: 'th', ந: 'n',
  ப: 'p', ம: 'm', ய: 'y', ர: 'r', ல: 'l', வ: 'v', ழ: 'zh', ள: 'l',
  ற: 'r', ன: 'n', ஜ: 'j', ஷ: 'sh', ஸ: 's', ஹ: 'h', ஶ: 'sh',
};
const signs = {
  'ா': 'aa', 'ி': 'i', 'ீ': 'ee', 'ு': 'u', 'ூ': 'oo', 'ெ': 'e',
  'ே': 'ae', 'ை': 'ai', 'ொ': 'o', 'ோ': 'oa', 'ௌ': 'au', '்': '',
};

// Compare phonetic keys only during search. Keep the original spelling for display.
export function phoneticKey(text) {
  const roman = normalizeText(text)
    .replace(/[க-ஹ][ாிீுூெேைொோௌ்]?|[அ-ஔ]/gu, syllable => {
      const [letter, sign] = syllable;
      return vowels[letter] ?? (consonants[letter] || letter) + (signs[sign] ?? 'a');
    });
  return roman.replace(/\biya?e/g, 'ye').replace(/aa+/g, 'a').replace(/oa/g, 'o')
    .replace(/ae/g, 'e').replace(/ee/g, 'i').replace(/oo/g, 'u')
    .replace(/dh|th|d/g, 't').replace(/sh|ch/g, 's').replace(/g/g, 'k')
    .replace(/b/g, 'p').replace(/zh/g, 'l').replace(/w/g, 'v')
    .replace(/([a-z])\1+/g, '$1');
}

function rank(value, query, words) {
  if (value === query) return 5;
  if (value.startsWith(query)) return 4;
  if (value.includes(' ' + query)) return 3;
  if (value.includes(query)) return 2;
  return words.length > 1 && words.every(word => value.includes(word)) ? 1 : 0;
}

export function createSongIndex(items) {
  const entries = items.map(item => ({
    item,
    name: normalizeText(item.title),
    alias: phoneticKey(item.title),
  }));
  let fuzzy;
  const options = {
    keys: ['name', 'alias'], threshold: 0.32, minMatchCharLength: 2, ignoreLocation: true,
  };
  return (text, { letter = false, limit = 100 } = {}) => {
    const query = normalizeText(text);
    if (!query) return [];
    const alias = phoneticKey(query);
    const words = query.split(' ');
    const romanWords = alias.split(' ');
    const useAlias = /[a-z]/.test(query);
    const hits = [];
    for (const entry of entries) {
      const direct = rank(entry.name, query, words);
      const roman = useAlias ? rank(entry.alias, alias, romanWords) : 0;
      const score = Math.max(direct * 2 + (direct ? 1 : 0), roman * 2);
      if (score >= (letter ? 8 : 1)) hits.push({ item: entry.item, score });
    }
    if (!hits.length && !letter && query.length > 2) {
      fuzzy ??= new Fuse(entries, options);
      const pattern = alias === query ? query : { $or: [{ name: query }, { alias }] };
      return fuzzy.search(pattern, { limit }).map(hit => hit.item.item);
    }
    return hits.sort((a, b) => b.score - a.score || a.item.title.length - b.item.title.length)
      .slice(0, limit).map(hit => hit.item);
  };
}
