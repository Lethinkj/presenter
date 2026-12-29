export default function ProfileSetupModal({
  profileNameInput,
  setProfileNameInput,
  completeProfileSetup,
  deviceCode
}) {
  return (
    <div className="modal-overlay profile-overlay">
      <form className="profile-setup" role="dialog" aria-modal="true" aria-labelledby="profile-heading"
        onSubmit={event => { event.preventDefault(); completeProfileSetup(); }}>
        <div className="profile-brand">
          <img src="/brand-logo.png" alt="WorshipCast" className="profile-logo" />
        </div>
        <h2 className="modal-title" id="profile-heading">Welcome</h2>
        <label htmlFor="profile-name">Your name</label>
        <div className="input-clear-wrap">
          <input
            id="profile-name"
            className="modal-input"
            placeholder="Your Name"
            autoComplete="name"
            enterKeyHint="done"
            value={profileNameInput}
            onChange={e => setProfileNameInput(e.target.value)}
          />
          {profileNameInput && (
            <button type="button" className="text-clear-btn" onClick={() => setProfileNameInput('')}>Clear</button>
          )}
        </div>
        <p>Device code · {deviceCode}</p>
        <button type="submit" className="primary-action">Continue</button>
      </form>
    </div>
  );
}
