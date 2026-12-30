import { useState } from 'react';
import { FaTrash, FaUpload } from 'react-icons/fa';
import { Restore } from './SettingsControls';
import { ask, notify } from '../feedback';
import {
  imageFileToDataUrl,
  readVerseShareSettings,
  VERSE_SHARE_SETTINGS_KEY,
} from '../verseShare';

export default function VerseShareSettingsSection() {
  const [settings, setSettings] = useState(readVerseShareSettings);
  const [savingImage, setSavingImage] = useState(false);

  const save = next => {
    try {
      localStorage.setItem(VERSE_SHARE_SETTINGS_KEY, JSON.stringify(next));
      setSettings(next);
      return true;
    } catch {
      notify('Could not save verse-share settings on this device. Try a smaller image.', 'error');
      return false;
    }
  };

  const updateField = (field, value) => save({ ...settings, [field]: value });

  const uploadLogo = async file => {
    if (!file) return;
    setSavingImage(true);
    try {
      const logoDataUrl = await imageFileToDataUrl(file, 'logo');
      save({ ...settings, logoDataUrl });
    } catch (error) {
      notify(error.message || 'Could not load the church logo.', 'error');
    } finally {
      setSavingImage(false);
    }
  };

  const uploadBackgrounds = async files => {
    if (!files.length) return;
    if (settings.customBackgrounds.length + files.length > 6) {
      notify('You can save up to six custom backgrounds.', 'error');
      return;
    }
    setSavingImage(true);
    try {
      const additions = await Promise.all(files.map(async (file, index) => ({
        id: `custom-${Date.now()}-${index}`,
        name: file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'My background',
        dataUrl: await imageFileToDataUrl(file, 'background'),
      })));
      save({ ...settings, customBackgrounds: [...settings.customBackgrounds, ...additions] });
    } catch (error) {
      notify(error.message || 'Could not save the selected backgrounds.', 'error');
    } finally {
      setSavingImage(false);
    }
  };

  const removeBackground = id => save({
    ...settings,
    customBackgrounds: settings.customBackgrounds.filter(image => image.id !== id),
  });

  return (
    <div className="settings-section">
      <p className="settings-section-hint">
        Add your church details and logo to verse images. Your information and uploaded images stay on this device.
      </p>

      <div className="settings-group">
        <div className="settings-group-label">Church details</div>
        <div className="settings-group-body">
          <input
            className="settings-input"
            aria-label="Church name"
            placeholder="Church name"
            maxLength={80}
            value={settings.churchName}
            onChange={event => updateField('churchName', event.target.value)}
          />
          <textarea
            className="settings-input verse-share-address-input"
            aria-label="Church address"
            placeholder="Church address"
            maxLength={180}
            value={settings.churchAddress}
            onChange={event => updateField('churchAddress', event.target.value)}
          />
          <input
            className="settings-input"
            aria-label="Church phone"
            placeholder="Phone number"
            type="tel"
            maxLength={40}
            value={settings.churchPhone}
            onChange={event => updateField('churchPhone', event.target.value)}
          />
          <p className="settings-group-hint">Details are centered and kept clear of the verse.</p>
          <Restore label="church details" disabled={savingImage || !(settings.churchName || settings.churchAddress || settings.churchPhone)}
            onClick={async () => {
              if (await ask('Clear the church name, address and phone number? Your logo and backgrounds will stay.', 'Clear details')) {
                save({ ...settings, churchName: '', churchAddress: '', churchPhone: '' });
              }
            }} />
        </div>
      </div>

      <div className="settings-group">
        <div className="settings-group-label">Church logo</div>
        <div className="settings-group-body">
          {settings.logoDataUrl && (
            <div className="verse-share-logo-preview">
              <img src={settings.logoDataUrl} alt="Church logo preview" />
              <button
                type="button"
                className="settings-action-btn settings-action-btn--danger"
                onClick={() => updateField('logoDataUrl', '')}
              >
                <FaTrash /> Remove logo
              </button>
            </div>
          )}
          <label className="settings-action-btn verse-share-upload">
            <FaUpload /> {savingImage ? 'Saving image…' : 'Upload transparent logo'}
            <input
              type="file"
              accept="image/png,image/webp,image/svg+xml"
              disabled={savingImage}
              onChange={event => {
                uploadLogo(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
          </label>
          <p className="settings-group-hint">Use a PNG, WebP, or SVG with a transparent background.</p>
        </div>
      </div>

      <div className="settings-group">
        <div className="settings-group-label">Your backgrounds</div>
        <div className="settings-group-body">
          {settings.customBackgrounds.map(image => (
            <div className="verse-share-background-row" key={image.id}>
              <img src={image.dataUrl} alt="" />
              <span>{image.name}</span>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Remove ${image.name}`}
                onClick={() => removeBackground(image.id)}
              >
                <FaTrash />
              </button>
            </div>
          ))}
          <label className="settings-action-btn verse-share-upload">
            <FaUpload /> {savingImage ? 'Saving image…' : 'Upload backgrounds'}
            <input
              type="file"
              accept="image/*"
              multiple
              disabled={savingImage || settings.customBackgrounds.length >= 6}
              onChange={event => {
                uploadBackgrounds(Array.from(event.target.files || []));
                event.target.value = '';
              }}
            />
          </label>
          <p className="settings-group-hint">Up to six images, resized and stored locally in the app.</p>
        </div>
      </div>
    </div>
  );
}
