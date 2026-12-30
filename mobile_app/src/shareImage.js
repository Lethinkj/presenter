import { Capacitor, registerPlugin } from '@capacitor/core';

const ImageShare = registerPlugin('ImageShare');
export const androidShare = Capacitor.getPlatform() === 'android';

export async function prepareImageFile(blob) {
  if (androidShare) {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    const data = dataUrl.split(',')[1];
    return () => ImageShare.share({ type: blob.type, data });
  }
  const extension = blob.type === 'image/jpeg' ? 'jpg' : blob.type.split('/')[1];
  const file = new File([blob], 'worshipcast.' + extension, { type: blob.type });
  return () => shareBrowserFile(file);
}

function shareBrowserFile(file) {
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    return navigator.share({ files: [file] });
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export async function shareImageDataUrl(dataUrl) {
  const header = /^data:(image\/[\w.+-]+);base64,/i.exec(dataUrl);
  if (androidShare && header) {
    return ImageShare.share({ type: header[1], data: dataUrl.slice(header[0].length) });
  }
  const blob = await (await fetch(dataUrl)).blob();
  const send = await prepareImageFile(blob);
  return send();
}
