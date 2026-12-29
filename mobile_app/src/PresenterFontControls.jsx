import { FONTS, WEIGHTS } from './presenterFont';

export default function PresenterFontControls({ font, onChange }) {
  return (
    <div className="drawer-section">
      <div className="drawer-label">TV font</div>
      <div className="presenter-faces">
        {FONTS.map(({ label, value }) => (
          <button type="button" key={value}
            className="font-chip"
            aria-pressed={font.fontFamily === value}
            onClick={() => onChange({ ...font, fontFamily: value })}>
            <span lang="ta" style={{ fontFamily: value, fontWeight: font.fontWeight }}>அன்பு</span>
            <span>{label}</span>
          </button>
        ))}
      </div>
      <div className="drawer-label">Text weight</div>
      <div className="presenter-weights">
        {WEIGHTS.map(({ label, value }) => (
          <button type="button" key={value}
            className="font-chip"
            aria-pressed={font.fontWeight === value}
            style={{ fontWeight: value }}
            onClick={() => onChange({ ...font, fontWeight: value })}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
