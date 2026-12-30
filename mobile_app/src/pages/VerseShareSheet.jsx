import { androidShare, prepareImageFile } from '../shareImage';
import { useEffect, useMemo, useState } from 'react';
import {
  FaArrowLeft, FaDownload, FaImage, FaShareAlt, FaTimes,
} from 'react-icons/fa';
import { notify } from '../feedback';
import {
  DEFAULT_VERSE_BACKGROUNDS,
  renderVerseShareImage,
} from '../verseShare';

function shareText(verse) {
  return `${verse.text}\n\n— ${verse.reference}`;
}

export default function VerseShareSheet({ verse, settings, onClose }) {
  const [mode, setMode] = useState('choose');
  const [selectedId, setSelectedId] = useState(DEFAULT_VERSE_BACKGROUNDS[0].id);
  const [sharing, setSharing] = useState(false);
  const backgrounds = useMemo(() => [
    ...DEFAULT_VERSE_BACKGROUNDS,
    ...settings.customBackgrounds.map(image => ({ ...image, custom: true })),
  ], [settings.customBackgrounds]);
  const selectedBackground = backgrounds.find(image => image.id === selectedId) || backgrounds[0];

  const handleShareText = async () => {
    if (!navigator.share) {
      setMode('text-fallback');
      return;
    }
    try {
      await navigator.share({
        title: verse.reference,
        text: shareText(verse),
      });
    } catch (error) {
      if (error?.name !== 'AbortError') notify('Could not open the share menu.', 'error');
    }
  };

  const copyVerseText = async () => {
    try {
      await navigator.clipboard.writeText(shareText(verse));
      notify('Verse copied.', 'success');
    } catch {
      notify('Could not copy the verse.', 'error');
    }
  };

  // Each preview owns one render, including taps while encoding is still underway.
  const prepareImage = useMemo(() => {
    let pending;
    return () => {
      if (!pending) {
        pending = renderVerseShareImage({
          background: selectedBackground,
          verseText: verse.text,
          reference: verse.reference,
          settings,
        }).then(prepareImageFile);
        pending.catch(() => { pending = null; });
      }
      return pending;
    };
  }, [selectedBackground, verse.text, verse.reference, settings]);

  useEffect(() => {
    if (mode !== 'image') return;
    const timer = window.setTimeout(prepareImage, 100);
    return () => window.clearTimeout(timer);
  }, [mode, prepareImage]);

  const shareImage = async () => {
    setSharing(true);
    try {
      const send = await prepareImage();
      await send();
    } catch (error) {
      if (error?.name !== 'AbortError') notify(error?.message || 'Could not share the verse image.', 'error');
    } finally {
      setSharing(false);
    }
  };

  const openWhatsApp = () => {
    const url = `https://wa.me/?text=${encodeURIComponent(shareText(verse))}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const closeOnEscape = event => {
    if (event.key === 'Escape') onClose();
  };

  return (
    <div className="verse-share-backdrop" onClick={onClose} onKeyDown={closeOnEscape}>
      <section
        className="verse-share-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="verse-share-heading"
        onClick={event => event.stopPropagation()}
      >
        <div className="verse-share-handle" />
        <div className="verse-share-heading">
          {mode !== 'choose' && (
            <button type="button" className="icon-btn" aria-label="Back" onClick={() => setMode('choose')}>
              <FaArrowLeft />
            </button>
          )}
          <h2 id="verse-share-heading">
            {mode === 'image' ? 'Choose a background' : mode === 'text-fallback' ? 'Share verse text' : 'Share verse'}
          </h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <FaTimes />
          </button>
        </div>

        <p className="verse-share-reference">{verse.reference}</p>
        {mode === 'choose' && (
          <>
            <blockquote className="verse-share-quote">{verse.text}</blockquote>
            <div className="verse-share-choice-list">
              <button type="button" className="verse-share-choice" onClick={handleShareText}>
                <FaShareAlt />
                <span><strong>Share as text</strong><small>Open your phone's share menu</small></span>
              </button>
              <button type="button" className="verse-share-choice" onClick={() => setMode('image')}>
                <FaImage />
                <span><strong>Share as image</strong><small>Pick a background and make a verse card</small></span>
              </button>
            </div>
          </>
        )}

        {mode === 'text-fallback' && (
          <div className="verse-share-choice-list">
            <button type="button" className="verse-share-choice" onClick={openWhatsApp}>
              <FaShareAlt />
              <span><strong>WhatsApp</strong><small>Share the verse and reference</small></span>
            </button>
            <button type="button" className="verse-share-choice" onClick={copyVerseText}>
              <FaDownload />
              <span><strong>Copy text</strong><small>Paste it into any app</small></span>
            </button>
          </div>
        )}

        {mode === 'image' && (
          <>
            <div className="verse-share-background-grid" aria-label="Choose verse background">
              {backgrounds.map(background => (
                <button
                  type="button"
                  key={background.id}
                  className={`verse-share-background-option${selectedBackground.id === background.id ? ' selected' : ''}`}
                  style={{ backgroundImage: `url("${background.dataUrl || background.src}")` }}
                  disabled={sharing}
                  aria-pressed={selectedBackground.id === background.id}
                  onClick={() => setSelectedId(background.id)}
                >
                  <span>{background.name}</span>
                </button>
              ))}
            </div>
            <div
              className="verse-share-card-preview"
              style={{ backgroundImage: `linear-gradient(rgba(0,0,0,.52),rgba(0,0,0,.62)),url("${selectedBackground.dataUrl || selectedBackground.src}")` }}
            >
              <div className="verse-share-card-brand">
                {settings.logoDataUrl && <img src={settings.logoDataUrl} alt="" />}
                {settings.churchName && <strong>{settings.churchName}</strong>}
              </div>
              <p>{verse.text}</p>
              <strong className="verse-share-card-reference">{verse.reference}</strong>
              {(settings.churchAddress || settings.churchPhone) && (
                <small>{[settings.churchAddress, settings.churchPhone].filter(Boolean).join(' · ')}</small>
              )}
            </div>
            {!selectedBackground.custom && (
              <p className="verse-share-credit">
                Photo by <a href={selectedBackground.url} target="_blank" rel="noreferrer">{selectedBackground.credit}</a> on Unsplash
              </p>
            )}
            <button type="button" className="primary-action verse-share-submit" onClick={shareImage} disabled={sharing}>
              <FaShareAlt /> {sharing ? 'Preparing image…' : 'Share image'}
            </button>
            <p className="settings-group-hint verse-share-share-hint">
              {androidShare ? 'Choose WhatsApp or another app to send your verse card as a photo.' : 'If sharing is unavailable, the image will download instead.'}
            </p>
          </>
        )}
      </section>
    </div>
  );
}
