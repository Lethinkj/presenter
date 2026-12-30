import { Capacitor } from '@capacitor/core';
import { useEffect, useRef, useState } from 'react';
import { LuMic, LuSquare } from 'react-icons/lu';

import VoiceSettings from './VoiceSettings';
import { TamilVoice, voicePreference as preference, refreshTamilPack, installTamilPack, reportRecognitionError, useTamilPack } from '../tamilVoice';

const canRetryOnline = ['UNSUPPORTED', 'UNAVAILABLE', 'MODEL_MISSING', 'PENDING', 'SETTINGS', 'SERVICE', 'NETWORK'];

function VoiceSetup({ services, onChoose, onClose }) {
  const dialog = useRef(null);
  const [pack, setPack] = useState(services.offline ? 'checking' : 'unavailable');
  const [download, setDownload] = useState(false);

  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    if (services.offline) refreshTamilPack().then(setPack);
    return () => el.close();
  }, [services]);

  return (
    <dialog ref={dialog} className="app-dialog voice-setup" aria-labelledby="voice-title"
      onCancel={e => { e.preventDefault(); onClose(); }}>
      <h2 id="voice-title"><LuMic /> Tamil voice search</h2>
      <p>Say a song title in Tamil. Microphone access is requested when you tap the mic.</p>
      {pack === 'checking' && <p role="status">Checking offline Tamil support…</p>}
      {pack === 'installed' && <p>Offline Tamil is installed.</p>}
      {pack === 'pending' && <p>Android is preparing offline Tamil.</p>}
      {pack === 'unsupported' && <p>This speech service doesn’t support Tamil offline.</p>}
      {pack === 'unknown' && <p>Android will check Tamil support when you use the mic.</p>}
      {pack === 'unavailable' && <p>This phone has no on-device speech service.</p>}
      {pack === 'download' && (
        <label className="settings-toggle-row">
          <input type="checkbox" checked={download} onChange={e => setDownload(e.target.checked)} />
          Download the offline Tamil pack now using internet data
        </label>
      )}
      {services.system && (
        <p>{services.offline ? 'With “Use both”, the app tries offline first. If unavailable, ' : 'With online search, '}
          Android may send your speech to its provider over the internet.</p>
      )}
      <div className="message-actions">
        {services.system && <button disabled={pack === 'checking'} className="primary-action"
          onClick={() => onChoose('both', download)}>{services.offline ? 'Use both' : 'Allow online search'}</button>}
        {services.offline && <button disabled={pack === 'checking'} onClick={() => onChoose('offline', download)}>Offline only</button>}
        <button onClick={onClose}>Not now</button>
      </div>
    </dialog>
  );
}

export default function TamilVoiceSearch({ onResult, settings = false }) {
  const [mode, setMode] = useState(() => localStorage.getItem(preference));
  const [services, setServices] = useState(null);
  const [setup, setSetup] = useState(false);
  const [action, setAction] = useState('');
  const [notice, setNotice] = useState(null);
  const active = useRef(false);
  const pack = useTamilPack();

  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return;
    let disposed = false;
    TamilVoice.available().then(result => {
      if (disposed || !(result.system || result.offline)) return;
      setServices(result);
      if (!settings && !localStorage.getItem(preference)) setSetup(true);
    }).catch(() => {});
    return () => {
      disposed = true;
      if (active.current) {
        active.current = false;
        TamilVoice.cancel().catch(() => {});
      }
    };
  }, [settings]);

  useEffect(() => {
    if (!notice || notice.install) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  async function search(mode) {
    if (services.offline) {
      try {
        return await TamilVoice.listen({ system: false });
      } catch (reason) {
        reportRecognitionError(reason.code);
        if (!active.current || mode !== 'both' || !services.system || !canRetryOnline.includes(reason.code)) throw reason;
        if (!navigator.onLine) throw reason;
      }
    }
    if (mode !== 'both' || !services.system) throw new Error('Offline speech recognition is unavailable.');
    setAction('system');
    return TamilVoice.listen({ system: true });
  }

  async function run(install = false) {
    if (active.current) {
      await TamilVoice.cancel().catch(() => {});
      return;
    }
    const mode = localStorage.getItem(preference);
    if (!install && !['both', 'offline'].includes(mode)) return setSetup(true);
    active.current = !install;
    setAction(install ? 'install' : 'listen');
    setNotice(null);
    try {
      const { text } = install ? await installTamilPack() : await search(mode);
      if (text && (install || active.current)) {
        if (install) setNotice({ message: text });
        else onResult(text.trim());
      }
    } catch (reason) {
      setNotice({ message: reason.message || 'Tamil voice search unavailable.', install: reason.code === 'MODEL_MISSING' });
    } finally {
      active.current = false;
      setAction('');
    }
  }

  function choose(mode, download) {
    if (mode) localStorage.setItem(preference, mode);
    else localStorage.removeItem(preference);
    setMode(mode);
    setSetup(false);
    setNotice(null);
    if (download) run(true);
  }

  if (!services) return settings ? <p className="settings-info-box">Tamil voice search requires an Android speech service on this phone.</p> : null;
  return (
    <>
      {setup && <VoiceSetup services={services} onChoose={choose} onClose={() => localStorage.getItem(preference) ? setSetup(false) : choose('ask', false)} />}
      {settings ? (
        <VoiceSettings services={services} disabled={!!action} preference={mode}
          onReset={() => choose(null, false)} onSetup={() => setSetup(true)} onDownload={() => run(true)} />
      ) : (
        <button className="voice-search" disabled={pack.state === 'downloading'} aria-label={action ? 'Stop voice search' : 'Search by voice in Tamil'}
          aria-pressed={!!action} onClick={() => run()}>
          {action ? <LuSquare /> : <LuMic />}
        </button>
      )}
      {((action && !settings) || notice) && (
        <div className={settings ? 'settings-group-hint' : 'voice-status'} role="status">
          {notice?.message || (action === 'install' ? 'Requesting offline Tamil from Android…'
            : action === 'system' ? 'Android voice search · தமிழில் பேசுங்கள்…' : 'தமிழில் பேசுங்கள்…')}
          {notice?.install && (
            <div className="message-actions">
              <button onClick={() => setNotice(null)}>Dismiss</button>
              <button className="primary-action" onClick={() => run(true)}>Download Tamil</button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
