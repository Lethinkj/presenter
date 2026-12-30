export const FONTS = [
  { label: 'Tamil Sans', value: "'Noto Sans Tamil', sans-serif" },
  { label: 'Tamil Serif', value: "'Noto Serif Tamil', serif" },
  { label: 'Rounded', value: "'Baloo Thambi 2', sans-serif" },
  { label: 'Catamaran', value: "'Catamaran', sans-serif" },
  { label: 'Inter', value: "'Inter', sans-serif" },
  { label: 'Serif', value: "'Georgia', serif" },
  { label: 'Lato', value: "'Lato', sans-serif" },
  { label: 'Roboto Slab', value: "'Roboto Slab', serif" },
  { label: 'Courier', value: "'Courier New', monospace" },
];

export const WEIGHTS = [
  { label: 'Regular', value: 400 },
  { label: 'Medium', value: 500 },
  { label: 'Semi-bold', value: 600 },
  { label: 'Bold', value: 700 },
  { label: 'Extra bold', value: 800 },
  { label: 'Black', value: 900 },
];

export const DEFAULT_TV_FONT = { fontFamily: FONTS[0].value, fontWeight: 800 };

export function readPresenterFont() {
  const previous = localStorage.getItem('displayFont');
  const weight = Number(localStorage.getItem('displayFontWeight'));
  return {
    fontFamily: FONTS.find(font => font.value === previous)?.value || DEFAULT_TV_FONT.fontFamily,
    fontWeight: WEIGHTS.some(item => item.value === weight) ? weight : DEFAULT_TV_FONT.fontWeight,
  };
}
