import { useCallback, useEffect, useState } from 'react';
import { LuRefreshCw } from 'react-icons/lu';
import { refreshTamilPack, useTamilPack } from '../tamilVoice';
import { Restore } from './SettingsControls';

const labels = {
  checking: 'Checking…',
  unknown: 'Android hasn’t reported a status',
  unavailable: 'On-device speech unavailable',
  unsupported: 'Offline Tamil isn’t supported by this speech service',
  installed: 'Installed',
  download: 'Available to download',
  pending: 'Waiting for Android to install',
  downloading: 'Downloading…',
  failed: 'Couldn’t complete download',
};

export default function VoiceSettings({ services, onSetup, onDownload, disabled, preference, onReset }) {
  const pack = useTamilPack();
  const [checking, setChecking] = useState(services.offline);
  const mode = preference === 'both' ? (services.offline ? 'Offline first, then Android' : 'Android speech service')
    : preference === 'offline' ? 'Offline only' : 'Ask before use';
  const refresh = useCallback(async () => {
    setChecking(true);
    await refreshTamilPack();
    setChecking(false);
  }, []);

  useEffect(() => {
    if (!services.offline) return;
    const onVisible = () => { if (!document.hidden) refresh(); };
    const timer = setTimeout(onVisible, 0);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh, services.offline]);

  useEffect(() => {
    if (pack.state !== 'pending') return;
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, 10000);
    return () => clearInterval(timer);
  }, [pack.state, refresh]);

  const status = !services.offline ? 'unavailable' : checking ? 'checking' : pack.state;
  const busy = disabled || checking || pack.state === 'downloading';
  return (
    <div className="settings-section">
      <div className="settings-group">
        <div className="settings-group-label">Offline language</div>
        <div className="settings-group-body">
          <strong lang="ta">தமிழ் · Tamil (India)</strong>
          <span className="language-status" role="status">
            {status === 'downloading' && Number.isFinite(pack.percent) ? `Downloading · ${pack.percent}%` : labels[status]}
          </span>
          {status === 'downloading' && <progress aria-label="Tamil download" max="100" value={pack.percent} />}
          {['download', 'failed'].includes(status) && (
            <>
              <p className="settings-group-hint">Android needs internet access for this one-time download.</p>
              <button disabled={busy} className="primary-action" onClick={onDownload}>Download Tamil</button>
            </>
          )}
          {status === 'unknown' && <p className="settings-group-hint">Try the microphone in Songs. Some Android speech services only report support when you start a search.</p>}
          {services.offline && <button disabled={busy} className="settings-action-btn" onClick={refresh}><LuRefreshCw /> Refresh status</button>}
        </div>
      </div>
      <div className="settings-group">
        <div className="settings-group-label">Voice search mode</div>
        <div className="settings-group-body">
          <strong>{mode}</strong>
          <p className="settings-group-hint">Offline only keeps speech on this phone. With online fallback, Android may send speech to its provider.</p>
          <button className="settings-action-btn" disabled={busy} onClick={onSetup}>Change voice mode</button>
          <Restore label="voice mode" disabled={busy || !preference || preference === 'ask'} onClick={onReset} />
          <p className="settings-group-hint">Restoring the default asks again before microphone use. Installed languages stay on your phone.</p>
        </div>
      </div>
    </div>
  );
}
