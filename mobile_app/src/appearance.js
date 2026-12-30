export const accents = {
  Gold: '255, 198, 71',
  Sky: '137, 201, 255',
  Mint: '104, 224, 187',
  Rose: '255, 161, 181',
};

export function applyAppearance(accent, motion) {
  const root = document.documentElement;
  root.dataset.accent = Object.keys(accents).includes(accent) ? accent : 'Gold';
  root.style.setProperty('--accent-rgb', accents[root.dataset.accent]);
  root.dataset.motion = motion ? 'on' : 'off';
}

export function initAppearance() {
  applyAppearance(localStorage.getItem('accent'), localStorage.getItem('motion') !== 'off');
}
