export const VERSE_SHARE_SETTINGS_KEY = 'worship_verse_share_settings';

export const DEFAULT_VERSE_BACKGROUNDS = [
  {
    id: 'sunset',
    name: 'Sunset Cross',
    src: '/verse-backgrounds/cross-sunset.jpg',
    credit: 'Nikola Tomašić',
    url: 'https://unsplash.com/photos/a-cross-is-silhouetted-against-a-sunset-BtHyiBgnwf8',
  },
  {
    id: 'hill',
    name: 'Hilltop Cross',
    src: '/verse-backgrounds/cross-hill.jpg',
    credit: 'Cdoncel',
    url: 'https://unsplash.com/photos/a-cross-on-a-hill-with-a-sunset-in-the-background-rsEzCapRG74',
  },
  {
    id: 'evening',
    name: 'Evening Cross',
    src: '/verse-backgrounds/cross-evening.jpg',
    credit: 'Adriel Sand',
    url: 'https://unsplash.com/photos/a-cross-is-silhouetted-against-a-sunset-sky-BPGhU1gzWWU',
  },
  {
    id: 'mountain',
    name: 'Mountain Cross',
    src: '/verse-backgrounds/cross-mountain.jpg',
    credit: 'Javier Balseiro',
    url: 'https://unsplash.com/photos/a-cross-stands-atop-a-misty-mountain-peak-574gqdi-LII',
  },
];

export function readVerseShareSettings() {
  const defaults = {
    churchName: '',
    churchAddress: '',
    churchPhone: '',
    logoDataUrl: '',
    customBackgrounds: [],
  };

  try {
    const saved = JSON.parse(localStorage.getItem(VERSE_SHARE_SETTINGS_KEY) || '{}');
    return {
      ...defaults,
      ...saved,
      churchName: String(saved.churchName || '').slice(0, 80),
      churchAddress: String(saved.churchAddress || '').slice(0, 180),
      churchPhone: String(saved.churchPhone || '').slice(0, 40),
      logoDataUrl: typeof saved.logoDataUrl === 'string' ? saved.logoDataUrl : '',
      customBackgrounds: Array.isArray(saved.customBackgrounds)
        ? saved.customBackgrounds.filter(image => image?.id && image?.dataUrl).slice(0, 6)
        : [],
    };
  } catch {
    return defaults;
  }
}

export function imageFileToDataUrl(file, kind) {
  if (!file?.type?.startsWith('image/')) {
    return Promise.reject(new Error('Choose an image file.'));
  }
  if (file.size > 15 * 1024 * 1024) {
    return Promise.reject(new Error('Image must be 15 MB or smaller.'));
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxDimension = kind === 'logo' ? 640 : 1600;
      const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) {
        reject(new Error('Could not process this image.'));
        return;
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const type = kind === 'logo' ? 'image/webp' : 'image/jpeg';
      const dataUrl = canvas.toDataURL(type, kind === 'logo' ? 0.9 : 0.84);
      resolve(dataUrl.startsWith(`data:${type}`) ? dataUrl : canvas.toDataURL('image/png'));
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not open this image.'));
    };
    image.src = objectUrl;
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not load the selected background image.'));
    image.src = src;
  });
}

function wrapText(context, text, maxWidth) {
  const lines = [];
  let line = '';
  for (const word of String(text || '').split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export async function renderVerseShareImage({ background, verseText, reference, settings }) {
  const width = 1080;
  const height = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create the share image.');

  const image = await loadImage(background.dataUrl || background.src);
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const imageWidth = image.naturalWidth * scale;
  const imageHeight = image.naturalHeight * scale;
  context.drawImage(image, (width - imageWidth) / 2, (height - imageHeight) / 2, imageWidth, imageHeight);

  const shade = context.createLinearGradient(0, 0, 0, height);
  shade.addColorStop(0, 'rgba(0,0,0,0.46)');
  shade.addColorStop(0.38, 'rgba(0,0,0,0.54)');
  shade.addColorStop(0.68, 'rgba(0,0,0,0.58)');
  shade.addColorStop(1, 'rgba(0,0,0,0.72)');
  context.fillStyle = shade;
  context.fillRect(0, 0, width, height);

  if (settings.logoDataUrl) {
    const logo = await loadImage(settings.logoDataUrl);
    const logoScale = Math.min(190 / logo.naturalWidth, 130 / logo.naturalHeight, 1);
    const logoWidth = logo.naturalWidth * logoScale;
    const logoHeight = logo.naturalHeight * logoScale;
    context.drawImage(logo, (width - logoWidth) / 2, 72, logoWidth, logoHeight);
  }

  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.shadowColor = 'rgba(0,0,0,0.8)';
  context.shadowBlur = 18;

  context.fillStyle = '#f6d76f';
  context.font = "700 43px 'Manrope', 'Noto Sans Tamil', sans-serif";
  context.fillText(settings.churchName || ' ', width / 2, settings.logoDataUrl ? 260 : 175, 900);

  let fontSize = 66;
  let lines;
  do {
    context.font = `700 ${fontSize}px 'Noto Sans Tamil', 'Manrope', sans-serif`;
    lines = wrapText(context, verseText, 860);
    if (lines.length * fontSize * 1.42 <= 560 || fontSize <= 40) break;
    fontSize -= 2;
  } while (fontSize >= 40);

  const lineHeight = fontSize * 1.42;
  const verseCenter = 680;
  context.fillStyle = '#fff';
  lines.forEach((line, index) => {
    context.fillText(line, width / 2, verseCenter + (index - (lines.length - 1) / 2) * lineHeight, 900);
  });

  context.shadowBlur = 10;
  context.fillStyle = '#f6d76f';
  context.font = "600 34px 'Manrope', 'Noto Sans Tamil', sans-serif";
  context.fillText(reference, width / 2, 1050, 920);

  context.shadowBlur = 0;
  context.fillStyle = 'rgba(255,255,255,0.82)';
  context.font = "400 24px 'Manrope', 'Noto Sans Tamil', sans-serif";
  if (settings.churchAddress) context.fillText(settings.churchAddress, width / 2, 1165, 920);
  if (settings.churchPhone) context.fillText(settings.churchPhone, width / 2, settings.churchAddress ? 1210 : 1175, 920);

  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error('Could not export the share image.'));
    }, 'image/jpeg', 0.92);
  });
}
