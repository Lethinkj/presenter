import { Capacitor, registerPlugin } from '@capacitor/core';

const ImageShare = registerPlugin('ImageShare');
export const androidShare = Capacitor.getPlatform() === 'android';

export async function shareImageFile(blob) {
  if (androidShare) {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    await ImageShare.share({ type: blob.type, data: dataUrl.split(',')[1] });
    return;
  }
  const extension = blob.type === 'image/jpeg' ? 'jpg' : blob.type.split('/')[1];
  const file = new File([blob], 'worshipcast.' + extension, { type: blob.type });
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] });
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = file.name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
