import {
  FaArrowLeft,
  FaBook,
  FaCompass,
  FaMusic,
  FaTv,
  FaChevronRight,
  FaHistory,
  FaImage,
  FaStickyNote,
  FaWifi,
  FaCog,
  FaStop,
  FaStar,
  FaLanguage,
} from 'react-icons/fa';
import BiblePage from './BiblePage';
import ImagePage from './ImagePage';
import NotesPage from './NotesPage';
import ProfileSetupModal from './ProfileSetupModal';
import SongSearchPage from './SongSearchPage';
import TransliterationPage from './TransliterationPage';

export default function MainPage({
  userName,
  deviceCode,
  isOnline,
  showHomeCards,
  startingOfflinePresent,
  startPresenterFromHome,
  homePresentExpanded,
  stopPresenterFromHome,
  onlineTvUrl,
  homeOfflineLink,
  openHomeCard,
  activeTab,
  onBack,
  imageInputRef,
  imageRemoveMode,
  setImageRemoveMode,
  clearScreen,
  uploadedImages,
  activeImageId,
  presentImage,
  removeUploadedImage,
  handleImageUpload,
  imagePosition,
  setImagePosition,
  displayImageSize,
  setDisplayImageSize,
  bibleVerseListRef,
  handleBibleVerseSelect,
  bibleLoading,
  bibleError,
  selectedBibleBook,
  bibleChapterNumber,
  bibleBooks,
  openBibleBook,
  goToBibleChapter,
  bibleVerses,
  selectedBibleChapterIndex,
  activeBibleVerseKey,
  presentBibleVerse,
  bibleRefOnlyMode,
  setBibleRefOnlyMode,
  displayFont,
  setDisplayFont,
  displayFontSize,
  setDisplayFontSize,
  apiBase,
  sqliteEnabled,
  offlineCache,
  setOfflineCache,
  upsertOfflineSongSqlite,
  persistLocallyAndQueue,
  setStorageState,
  writeLocalStorage,
  onSongSelect,
  registerLoadSong,
  showProfileSetup,
  profileNameInput,
  setProfileNameInput,
  completeProfileSetup,
  openSettingsPage,
  registerPageBack,
  searchReset,
}) {
  const homeCards = [
    { key: 'db', label: 'Songs', icon: <FaMusic /> },
    { key: 'bible', label: 'Bible', icon: <FaBook /> },
    { key: 'favorites', label: 'Favorites', icon: <FaStar /> },
    { key: 'recents', label: 'Recents', icon: <FaHistory /> },
    { key: 'images', label: 'Images', icon: <FaImage /> },
    { key: 'notes', label: 'Notes', icon: <FaStickyNote /> },
    { key: 'transliterate', label: 'Convert lyrics', icon: <FaLanguage /> },
    { key: 'browser', label: 'Browser', icon: <FaCompass /> },
  ];

  return (
    <div className={`app-container ${showHomeCards ? 'has-header' : 'no-header'}`}>
      {showHomeCards && (
        <div className="app-header home-header">
          <div className="home-header-row">
            <div className="brand-header">
              <img src="/mark.png" alt="WorshipCast logo" className="brand-logo" />
              <h1>WorshipCast</h1>
            </div>
            <button
              className="settings-icon-btn"
              onClick={() => openHomeCard('settings')}
              aria-label="Settings" title="Settings"
              type="button"
            >
              <FaCog />
            </button>
          </div>
          <div className="home-welcome">
            <span>{userName || 'Anonymous'}</span>
            <span>Device {deviceCode}</span>
          </div>
          {!isOnline && (
            <span className="offline-chip"><FaWifi style={{ marginRight: 4 }} />Offline</span>
          )}
        </div>
      )}

      {showHomeCards ? (
        <main className="content-area home-body">
          <section className="presenter-panel">
            <div className="presenter-row">
              <span><FaTv /> Presenter</span>
              <button
                className={homePresentExpanded ? 'stop-presenter' : 'primary-action'}
                onClick={homePresentExpanded ? stopPresenterFromHome : startPresenterFromHome}
                disabled={startingOfflinePresent}
              >
                {startingOfflinePresent ? 'Starting…' : homePresentExpanded ? 'Stop Presenter' : 'Start Presenter'}
              </button>
            </div>
            {homePresentExpanded && (
              <div className="presenter-links">
                <div>Online TV <a href={onlineTvUrl} target="_blank" rel="noreferrer">{onlineTvUrl}</a></div>
                {homeOfflineLink
                  ? <div>Offline TV <a href={homeOfflineLink} target="_blank" rel="noreferrer">{homeOfflineLink}</a></div>
                  : <span>{startingOfflinePresent ? 'Connecting…' : 'Offline TV unavailable'}</span>}
              </div>
            )}
          </section>
          <nav className="home-cards-grid" aria-label="Main">
            {homeCards.map(card => (
              <button key={card.key} className="home-card" onClick={() => openHomeCard(card.key)}>
                <span className="home-card-icon">{card.icon}</span>
                <span className="home-card-label">{card.label}</span>
                <FaChevronRight className="home-chevron" />
              </button>
            ))}
          </nav>
        </main>
      ) : (
        <div className={`content-area ${activeTab === 'bible' ? 'bible-content-area' : ''} ${activeTab !== 'bible' && activeTab !== 'images' ? 'song-content-area' : ''}`}>
          <div className="section-topbar">
            <div className="section-back-title">
              <button className="back-btn" aria-label="Back" onClick={onBack}>
                <FaArrowLeft />
              </button>
              <div className="section-title">{homeCards.find(c => c.key === activeTab)?.label}</div>
            </div>
            <div className="section-actions">
              {activeTab === 'bible' && (
                <button
                  type="button"
                  className="bible-ref-switch"
                  role="switch"
                  aria-label="Reference only"
                  aria-checked={bibleRefOnlyMode}
                  onClick={() => setBibleRefOnlyMode(previous => !previous)}
                >
                  Ref only
                  <span className={`toggle-switch${bibleRefOnlyMode ? ' on' : ''}`}>
                    <span className="toggle-thumb" />
                  </span>
                </button>
              )}
              {activeTab === 'bible' && !!activeBibleVerseKey && (
                <button
                  className="mini-clear-btn"
                  onClick={clearScreen}
                  title="Clear screen" aria-label="Clear screen"
                  type="button"
                >
                  <FaStop /> Clear
                </button>
              )}
              <button
                className="settings-icon-btn top-settings-btn"
                onClick={openSettingsPage}
                aria-label="Settings" title="Settings"
                type="button"
              >
                <FaCog />
              </button>
            </div>
          </div>
          {activeTab === 'images' && (
            <ImagePage
              imageInputRef={imageInputRef}
              imageRemoveMode={imageRemoveMode}
              setImageRemoveMode={setImageRemoveMode}
              clearScreen={clearScreen}
              uploadedImages={uploadedImages}
              activeImageId={activeImageId}
              presentImage={presentImage}
              removeUploadedImage={removeUploadedImage}
              handleImageUpload={handleImageUpload}
              imagePosition={imagePosition}
              setImagePosition={setImagePosition}
              displayImageSize={displayImageSize}
              setDisplayImageSize={setDisplayImageSize}
            />
          )}

          {activeTab === 'notes' && <NotesPage onBack={onBack} registerPageBack={registerPageBack} />}

          {activeTab === 'transliterate' && (
            <TransliterationPage openHomeCard={openHomeCard} registerPageBack={registerPageBack} />
          )}

          {activeTab === 'bible' && (
            <BiblePage
              bibleVerseListRef={bibleVerseListRef}
              handleBibleVerseSelect={handleBibleVerseSelect}
              bibleLoading={bibleLoading}
              bibleError={bibleError}
              selectedBibleBook={selectedBibleBook}
              bibleChapterNumber={bibleChapterNumber}
              bibleBooks={bibleBooks}
              openBibleBook={openBibleBook}
              goToBibleChapter={goToBibleChapter}
              bibleVerses={bibleVerses}
              selectedBibleChapterIndex={selectedBibleChapterIndex}
              activeBibleVerseKey={activeBibleVerseKey}
              presentBibleVerse={presentBibleVerse}
              displayFont={displayFont}
              setDisplayFont={setDisplayFont}
              displayFontSize={displayFontSize}
              setDisplayFontSize={setDisplayFontSize}
              clearScreen={clearScreen}
              registerPageBack={registerPageBack}
            />
          )}

          {activeTab !== 'images' && activeTab !== 'bible' && activeTab !== 'notes' && activeTab !== 'transliterate' && (
            <SongSearchPage
              key={searchReset}
              activeTab={activeTab}
              apiBase={apiBase}
              sqliteEnabled={sqliteEnabled}
              offlineCache={offlineCache}
              setOfflineCache={setOfflineCache}
              upsertOfflineSongSqlite={upsertOfflineSongSqlite}
              persistLocallyAndQueue={persistLocallyAndQueue}
              setStorageState={setStorageState}
              writeLocalStorage={writeLocalStorage}
              onSongSelect={onSongSelect}
              registerPageBack={registerPageBack}
              openHomeCard={openHomeCard}
              registerLoadSong={registerLoadSong}
            />
          )}
        </div>
      )}

      {showProfileSetup && (
        <ProfileSetupModal
          profileNameInput={profileNameInput}
          setProfileNameInput={setProfileNameInput}
          completeProfileSetup={completeProfileSetup}
          deviceCode={deviceCode}
        />
      )}
    </div>
  );
}
