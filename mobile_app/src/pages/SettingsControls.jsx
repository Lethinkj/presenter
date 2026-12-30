import { useState } from 'react';
import { accents, applyAppearance } from '../appearance';
import { LuRotateCcw, LuMinus, LuPlus } from 'react-icons/lu';
import PresenterFontControls from '../PresenterFontControls';
import { DEFAULT_TV_FONT } from '../presenterFont';

export function Restore({ label, onClick, disabled, text = 'Restore default' }) {
  return (
    <button className="restore-setting" type="button" disabled={disabled}
      aria-label={`Restore ${label} to default`} onClick={onClick}>
      <LuRotateCcw /> {text}
    </button>
  );
}

function SizeControl({ label, value, setValue, min, max, step, start, unit = '%' }) {
  const auto = value === 'auto';
  return (
    <div className="size-row">
      <button className="size-step-btn" aria-label={`Decrease ${label}`} disabled={value === min}
        onClick={() => setValue(auto ? start[0] : Math.max(min, value - step))}><LuMinus /></button>
      <output className="size-value" aria-label={label}>{auto ? 'Auto fit' : value + unit}</output>
      <button className="size-step-btn" aria-label={`Increase ${label}`} disabled={value === max}
        onClick={() => setValue(auto ? start[1] : Math.min(max, value + step))}><LuPlus /></button>
    </div>
  );
}

function AppearanceSettings() {
  const [accent, setAccent] = useState(document.documentElement.dataset.accent);
  const [motion, setMotion] = useState(document.documentElement.dataset.motion === 'on');

  function update(color, animate) {
    applyAppearance(color, animate);
    setAccent(color);
    setMotion(animate);
    localStorage.setItem('accent', color);
    localStorage.setItem('motion', animate ? 'on' : 'off');
  }

  return (
    <div className="settings-group">
      <div className="settings-group-label">Appearance</div>
      <div className="settings-group-body">
        <div className="accent-options" role="group" aria-label="Accent color">
          {Object.entries(accents).map(([name, rgb]) => (
            <button type="button" key={name} style={{ '--swatch': rgb }}
              aria-pressed={name === accent} onClick={() => update(name, motion)}>
              <span aria-hidden="true">{name === accent && '✓'}</span>{name}
            </button>
          ))}
        </div>
        <Restore label="accent color" disabled={accent === 'Gold'} onClick={() => update('Gold', motion)} />
        <label className="settings-toggle-row">App animations
          <input type="checkbox" checked={motion} onChange={e => update(accent, e.target.checked)} />
        </label>
        <p className="settings-group-hint">Includes the launch animation. Reduced motion on your phone takes priority.</p>
        <Restore label="animations" disabled={motion} onClick={() => update(accent, true)} />
      </div>
    </div>
  );
}

export function ReadingSettings({ appTextSize, setAppTextSize, keepAwake, setKeepAwake }) {
  return (
    <div className="settings-section">
      <AppearanceSettings />
      <div className="settings-group">
        <div className="settings-group-label">App text size</div>
        <div className="settings-group-body">
          <div className="reading-sample">
            <strong>WorshipCast</strong>
            <div lang="ta">கர்த்தர் என் மேய்ப்பர்</div>
          </div>
          <SizeControl label="app text size" value={appTextSize} setValue={setAppTextSize} min={85} max={130} step={5} />
          <p className="settings-group-hint">Adjust text on this phone. TV text has its own controls.</p>
          <Restore label="app text size" onClick={() => setAppTextSize(100)} disabled={appTextSize === 100} />
        </div>
      </div>
      <div className="settings-group">
        <div className="settings-group-label">Phone screen</div>
        <div className="settings-group-body">
          <label className="settings-toggle-row">
            <input type="checkbox" role="switch" checked={keepAwake}
              onChange={event => setKeepAwake(event.target.checked)} />
            <span>Keep the screen on while WorshipCast is open</span>
          </label>
          <Restore label="screen timeout" onClick={() => setKeepAwake(false)} disabled={!keepAwake} />
        </div>
      </div>
    </div>
  );
}

export function TvSettings({ displayFont, setDisplayFont, displayFontSize, setDisplayFontSize,
  displayImageSize, setDisplayImageSize, centerImage, bibleRefOnlyMode, setBibleRefOnlyMode }) {
  return (
    <div className="settings-section">
      <p className="settings-section-hint">Changes apply to the TV immediately while presenting.</p>
      <div className="settings-group">
        <div className="settings-group-label">TV text size</div>
        <div className="settings-group-body">
          <SizeControl label="TV text size" value={displayFontSize} setValue={setDisplayFontSize}
            min={2} max={20} step={1} start={[7, 9]} unit="vw" />
          <p className="settings-group-hint">Auto fit uses the space available. Manual sizes are a percentage of the TV width.</p>
          <Restore label="TV text size" onClick={() => setDisplayFontSize('auto')} disabled={displayFontSize === 'auto'} />
        </div>
      </div>
      <div className="settings-group">
        <div className="settings-group-label">Type and weight</div>
        <div className="settings-group-body">
          <PresenterFontControls font={displayFont} onChange={setDisplayFont} />
          <Restore label="TV font" text="Restore font" onClick={() => setDisplayFont(prev => ({ ...prev, fontFamily: DEFAULT_TV_FONT.fontFamily }))}
            disabled={displayFont.fontFamily === DEFAULT_TV_FONT.fontFamily} />
          <Restore label="TV weight" text="Restore weight" onClick={() => setDisplayFont(prev => ({ ...prev, fontWeight: DEFAULT_TV_FONT.fontWeight }))}
            disabled={displayFont.fontWeight === DEFAULT_TV_FONT.fontWeight} />
        </div>
      </div>
      <div className="settings-group">
        <div className="settings-group-label">Image size and position</div>
        <div className="settings-group-body">
          <SizeControl label="image size" value={displayImageSize} setValue={setDisplayImageSize}
            min={20} max={200} step={5} start={[80, 105]} />
          <Restore label="image size" text="Restore auto fit" disabled={displayImageSize === 'auto'} onClick={() => setDisplayImageSize('auto')} />
          <Restore label="image position" text="Center image" onClick={centerImage} />
        </div>
      </div>
      <div className="settings-group">
        <div className="settings-group-label">Bible</div>
        <div className="settings-group-body">
          <label className="settings-toggle-row">
            <input type="checkbox" role="switch" checked={bibleRefOnlyMode}
              onChange={e => setBibleRefOnlyMode(e.target.checked)} />
            Show the reference only
          </label>
          <Restore label="Bible display" onClick={() => setBibleRefOnlyMode(false)} disabled={!bibleRefOnlyMode} />
        </div>
      </div>
    </div>
  );
}
