import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { notify } from './feedback';

export default function useKeepAwake(enabled, setEnabled, presenter) {
  useEffect(() => {
    let disposed = false;
    let lock;
    const failed = () => {
      if (disposed || document.hidden) return;
      setEnabled(false);
      notify('Could not keep the screen on. Check your device settings.', 'error');
    };

    if (Capacitor.getPlatform() === 'android') {
      presenter.setKeepAwake({ enabled }).catch(failed);
      return () => { disposed = true; };
    }
    if (!enabled) return;

    const request = async () => {
      if (document.hidden || lock) return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (disposed || document.hidden) {
          await next.release();
          return;
        }
        lock = next;
        next.addEventListener('release', () => { lock = null; });
      } catch {
        failed();
      }
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', request);
      lock?.release().catch(() => {});
    };
  }, [enabled, setEnabled, presenter]);
}
