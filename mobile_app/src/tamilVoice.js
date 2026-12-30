import { registerPlugin } from '@capacitor/core';
import { useSyncExternalStore } from 'react';

export const TamilVoice = registerPlugin('TamilVoice');
export const voicePreference = 'tamilVoiceMode';

// The Android download can outlive either the Songs page or Settings.
let current = { state: 'unknown' };
let checking;
let installing;
const listeners = new Set();

function update(state, percent) {
  current = { state, percent };
  listeners.forEach(listener => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTamilPack() {
  return useSyncExternalStore(subscribe, () => current);
}

export function reportRecognitionError(code) {
  if (code === 'UNSUPPORTED') update('unsupported');
  if (code === 'MODEL_MISSING') update('download');
  if (code === 'PENDING') update('pending');
}

export function refreshTamilPack() {
  if (installing) return Promise.resolve(current.state);
  if (!checking) {
    checking = TamilVoice.checkPack().then(result => {
      const state = result?.text || 'unknown';
      if (state !== 'unknown' || !['unsupported', 'pending', 'download'].includes(current.state)) update(state);
      return current.state;
    }).catch(() => current.state).finally(() => { checking = null; });
  }
  return checking;
}

export function installTamilPack() {
  if (installing) return installing;
  update('downloading');
  installing = (async () => {
    let handle;
    try {
      if (checking) await checking;
      handle = await TamilVoice.addListener?.('packProgress', ({ percent }) => update('downloading', percent));
      const result = await TamilVoice.install();
      update(result?.status || 'pending');
      return result;
    } catch (error) {
      update(error.code === 'UNSUPPORTED' ? 'unsupported' : 'failed');
      throw error;
    } finally {
      handle?.remove();
      installing = null;
    }
  })();
  return installing;
}
