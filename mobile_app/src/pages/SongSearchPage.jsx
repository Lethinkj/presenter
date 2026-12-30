import TamilVoiceSearch from './TamilVoiceSearch';
import { usePageBack } from '../usePageBack';
import { notify } from '../feedback';
import { useState, useEffect, useRef, useCallback } from 'react';
import { createSongIndex } from '../utils/tamilSearch';
import axios from 'axios';
import { FaSearch, FaPlus, FaSave, FaStar, FaRegStar } from 'react-icons/fa';
import { supabase } from '../lib/supabase';
import { initOfflineSqlite, loadOfflineSongs, bulkUpsertOfflineSongs } from '../offlineSqlite';
import { syncSongs, hasTamilCatalog } from '../utils/syncManager';
import AddSongModal from './AddSongModal';

// ── Helpers ──────────────────────────────────────────────────────────────────

const loadTabSearchState = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem('tabSearchState') || '{}');
    return {
      db: parsed.db || '',
      favorites: parsed.favorites || '',
      images: parsed.images || '',
      bible: parsed.bible || '',
      recents: parsed.recents || '',
    };
  } catch {
    return { db: '', favorites: '', images: '', bible: '', recents: '' };
  }
};

const readJsonLocalStorageSafely = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
};

function SongTitle({ title }) {
  const parts = title.match(/^(.*?\p{Script=Tamil}.*?)\s+(?:[-–—]\s*)?([A-Za-z][^\p{Script=Tamil}]*)$/u);
  if (!parts) return <p className="song-title">{title}</p>;
  return (
    <>
      <p lang="ta" className="song-title">{parts[1]}</p>
      <p className="song-title song-alias">{parts[2]}</p>
    </>
  );
}

const sameSong = (a, b) => a.id && b.id ? a.id === b.id : a.title === b.title;

const parseUrl = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return null;
  try { return new URL(raw); } catch {
    try { return new URL(`https://${raw}`); } catch { return null; }
  }
};

const getWebDomain = (url) => {
  if (!url) return 'Web';
  const parsed = parseUrl(String(url));
  if (!parsed) return 'Web';
  return parsed.hostname.replace(/^www\./i, '') || 'Web';
};

// Module-level session cache — survives component unmounts (e.g. navigating to song presentation)
const _session = { results: [], selectedLetter: null };

// ── Component ─────────────────────────────────────────────────────────────────

export default function SongSearchPage({
  activeTab,
  apiBase,
  sqliteEnabled,
  offlineCache,
  setOfflineCache,
  upsertOfflineSongSqlite,
  persistLocallyAndQueue,
  setStorageState,
  writeLocalStorage,
  onSongSelect,
  registerPageBack,
  openHomeCard,
  registerLoadSong,
}) {
  const [tabSearch, setTabSearch] = useState(() => loadTabSearchState());
  const [results, setResultsRaw] = useState(() => _session.tab === activeTab ? _session.results : []);
  const [loading, setLoading] = useState(false);
  const [selectedLetter, setSelectedLetterRaw] = useState(() => activeTab === 'db' && _session.tab === 'db' ? _session.selectedLetter : null);

  const setResults = useCallback((val) => {
    const next = typeof val === 'function' ? val(_session.results) : val;
    _session.tab = activeTab;
    _session.results = next;
    setResultsRaw(next);
  }, [activeTab]);
  const setSelectedLetter = (val) => {
    _session.selectedLetter = val;
    setSelectedLetterRaw(val);
  };

  const [favorites, setFavorites] = useState(() => {
    const parsed = readJsonLocalStorageSafely('worship_favorites', []);
    return Array.isArray(parsed) ? parsed : [];
  });
  const [recentSongs, setRecentSongs] = useState(() => {
    const parsed = readJsonLocalStorageSafely('worship_recent_songs', []);
    return Array.isArray(parsed) ? parsed : [];
  });
  const recentSongsRef = useRef(recentSongs);

  const [syncProgress, setSyncProgress] = useState({ active: false, phase: 'idle', downloaded: 0, total: null, message: '' });

  const [showAddModal, setShowAddModal] = useState(false);
  const [addTitle, setAddTitle] = useState('');
  const [addMode, setAddMode] = useState('manual');
  const [manualStanzas, setManualStanzas] = useState(['']);
  const [autoText, setAutoText] = useState('');
  const [addSaving, setAddSaving] = useState(false);
  const [addError, setAddError] = useState('');

  useEffect(() => {
    if (activeTab !== 'db') return;
    const prefill = sessionStorage.getItem('addSongPrefill');
    if (!prefill) return;
    sessionStorage.removeItem('addSongPrefill');
    setAutoText(prefill);
    setAddMode('auto');
    setAddTitle('');
    setShowAddModal(true);
  }, [activeTab]);
  usePageBack(registerPageBack, () => {
    if (!showAddModal) return false;
    if (addSaving) return true;
    setShowAddModal(false);
    return true;
  });
  const [savingWebSongs, setSavingWebSongs] = useState({});

  const [index, setIndex] = useState(null);
  const searchGenRef = useRef(0);
  const cancelSearch = useCallback(() => { ++searchGenRef.current; }, []);

  const offlineCacheRef = useRef(offlineCache);
  useEffect(() => { offlineCacheRef.current = offlineCache; }, [offlineCache]);
  const handleSongSelectRef = useRef(null);

  const updateIndex = useCallback(items => {
    const search = createSongIndex(items);
    setIndex(() => search);
  }, []);

  // Persist search state and lists
  useEffect(() => { writeLocalStorage('tabSearchState', JSON.stringify(tabSearch), 'search state'); }, [tabSearch, writeLocalStorage]);
  useEffect(() => { writeLocalStorage('worship_favorites', JSON.stringify(favorites), 'favorites'); }, [favorites, writeLocalStorage]);

  // On Android, use the titles from the existing sync instead of downloading them twice.
  useEffect(() => {
    if (sqliteEnabled) return;
    let cancelled = false;
    (async () => {
      try {
        const PAGE = 1000;
        let all = [], from = 0;
        while (true) {
          const { data, error } = await supabase.from('songs').select('id, title').eq('is_deleted', false).order('id').range(from, from + PAGE - 1);
          if (error) throw error;
          if (cancelled) return;
          if (!data?.length) break;
          all = all.concat(data);
          if (data.length < PAGE) break;
          from += PAGE;
        }
        if (!cancelled && all.length > 0) {
          updateIndex(all);
        }
      } catch (e) { console.error('[Fuse] Failed to build index:', e); }
    })();
    return () => { cancelled = true; };
  }, [updateIndex, sqliteEnabled]);

  // Init SQLite + background sync on native
  useEffect(() => {
    if (!sqliteEnabled) return;
    let cancelled = false;
    (async () => {
      try {
        const ok = await initOfflineSqlite();
        if (!ok) return;
        const songs = await loadOfflineSongs();
        if (cancelled) return;
        if (songs.length > 0) {
          const map = {};
          for (const song of songs) map[song.id] = song;
          setOfflineCache(map);
          if (hasTamilCatalog() || !navigator.onLine) updateIndex(songs);
        } else {
          const localList = Object.values(offlineCacheRef.current || {});
          if (localList.length) await bulkUpsertOfflineSongs(localList);
        }
        setStorageState(prev => ({ ...prev, loaded: true, directory: 'SQLite', permission: 'app-data-only', lastError: '' }));

        if (!cancelled) {
          const progressHandler = ({ phase, downloaded, total, titles }) => {
            if (cancelled) return;
            if (titles) updateIndex(titles);
            const messages = {
              counting: 'Checking for updates...', checking: 'Checking for updates...',
              downloading: total ? `Downloading ${downloaded}/${total}...` : `Downloading ${downloaded}...`,
              saving: `Saving ${downloaded}/${total ?? '?'}...`,
              syncing: 'Syncing updates...', done: '',
            };
            setSyncProgress({ active: phase !== 'done', phase, downloaded: downloaded ?? 0, total: total ?? null, message: messages[phase] ?? '' });
          };
          try {
            const { songs: synced, stats } = await syncSongs(supabase, { onProgress: progressHandler });
            if (cancelled) return;
            setSyncProgress({ active: false, phase: 'done', downloaded: 0, total: null, message: '' });
            if (synced.length > 0 && !stats.failed) {
              updateIndex(synced);
              const map = {};
              for (const song of synced) map[song.id] = song;
              setOfflineCache(map);
            }
            if (stats.updated > 0 || stats.deleted > 0 || stats.added > 0)
              console.log(`[Sync] +${stats.added} updated:${stats.updated} deleted:${stats.deleted}`);
          } catch (syncErr) {
            if (!cancelled) {
              if (!hasTamilCatalog() && songs.length) updateIndex(songs);
              setSyncProgress({ active: false, phase: 'error', downloaded: 0, total: null, message: '' });
              console.error('[Sync] Background sync failed:', syncErr?.message || syncErr);
            }
          }
        }
      } catch (err) {
        if (!cancelled)
          setStorageState(prev => ({ ...prev, lastError: `SQLite init failed: ${err?.message || err}` }));
      }
    })();
    return () => { cancelled = true; };
  }, [sqliteEnabled, updateIndex, setOfflineCache, setStorageState]);

  // ── Search ──────────────────────────────────────────────────────────────────

  const handleSearch = useCallback(async () => {
    const searchQuery = tabSearch[activeTab] || '';
    if (activeTab === 'favorites' || activeTab === 'recents') {
      const songs = activeTab === 'favorites' ? favorites : recentSongs;
      if (!searchQuery.trim()) { setResults(songs); return; }
      setResults(createSongIndex(songs)(searchQuery, { limit: songs.length }));
      return;
    }
    if (activeTab !== 'db') return;
    const query = selectedLetter || searchQuery.trim();
    if (!query) { setLoading(false); setResults([]); return; }
    const gen = ++searchGenRef.current;
    setLoading(true);
    const show = items => {
      if (gen === searchGenRef.current) {
        setResults(items.map(({ id, title }) => ({ id, title, source: 'db' })));
      }
    };
    try {
      if (index) {
        show(index(query, { letter: !!selectedLetter }));
      } else {
        const { data, error } = await supabase.from('songs').select('id, title')
          .eq('is_deleted', false).ilike('title', query + '%').order('title').limit(100);
        if (error) throw error;
        show(data || []);
      }
    } catch {
      const cached = Object.values(offlineCacheRef.current || {});
      show(createSongIndex(cached)(query, { letter: !!selectedLetter }));
      if (!cached.length && gen === searchGenRef.current) notify('Song search failed. Check your connection.', 'error');
    } finally {
      if (gen === searchGenRef.current) setLoading(false);
    }
  }, [activeTab, tabSearch, favorites, recentSongs, index, selectedLetter, setResults]);

  const handleLetterFilter = letter => {
    cancelSearch();
    setSelectedLetter(letter);
    setTabSearch(prev => ({ ...prev, db: '' }));
  };

  // Auto-refresh favorites/recents when tab or data changes
  useEffect(() => {
    if (activeTab === 'favorites' || activeTab === 'recents') handleSearch();
  }, [activeTab, handleSearch]);

  // Live debounced search on DB tab
  useEffect(() => {
    if (activeTab !== 'db') return;
    const query = tabSearch.db || '';
    if (!selectedLetter && !query.trim()) { setLoading(false); setResults([]); return; }
    const timer = setTimeout(() => handleSearch(), selectedLetter ? 0 : 220);
    return () => { clearTimeout(timer); cancelSearch(); };
  }, [activeTab, tabSearch.db, selectedLetter, handleSearch, setResults, cancelSearch]);

  // ── Song Select ─────────────────────────────────────────────────────────────

  const recordRecentSong = songMetadata => {
    const recentItem = { title: songMetadata.title, source: songMetadata.source, id: songMetadata.id, url: songMetadata.url, offline: !!songMetadata.offline };
    const key = item => `${item.source || ''}:${item.id || item.url || item.title || ''}`;
    const updated = [recentItem, ...recentSongsRef.current.filter(item => key(item) !== key(recentItem))].slice(0, 20);
    recentSongsRef.current = updated;
    setRecentSongs(updated);
    writeLocalStorage('worship_recent_songs', JSON.stringify(updated), 'recent songs');
  };

  const handleSongSelect = async (songMetadata, songIndex) => {
    setLoading(true);
    const queueResults = _session.results;
    const queueIndex = songIndex ?? queueResults.findIndex(r => (r.id && r.id === songMetadata.id) || (r.url && r.url === songMetadata.url) || r.title === songMetadata.title);
    try {
      if (songMetadata.source === 'db') {
        let stanzasData = [];
        if (offlineCache[songMetadata.id]) {
          stanzasData = offlineCache[songMetadata.id].stanzas;
        } else {
          const { data, error } = await supabase.from('lyrics').select('lyrics').eq('song_id', songMetadata.id).order('stanza_number', { ascending: true });
          if (error) throw error;
          stanzasData = data.map(item => item.lyrics);
          const entry = { id: songMetadata.id, title: songMetadata.title, stanzas: stanzasData, source: 'db' };
          setOfflineCache(prev => ({ ...prev, [songMetadata.id]: entry }));
          upsertOfflineSongSqlite(entry);
        }
        recordRecentSong(songMetadata);
        onSongSelect({ id: songMetadata.id, title: songMetadata.title, stanzas: stanzasData, isCached: true }, queueResults, queueIndex);
      } else {
        const res = await axios.get(`${apiBase}/lyrics?url=${encodeURIComponent(songMetadata.url)}`);
        recordRecentSong(songMetadata);
        onSongSelect({ url: songMetadata.url, title: songMetadata.title, stanzas: res.data, isCached: false }, queueResults, queueIndex);
      }
    } catch {
      const cached = offlineCache[songMetadata.id];
      if (cached) {
        recordRecentSong(songMetadata);
        onSongSelect({ id: cached.id, title: cached.title, stanzas: cached.stanzas, isCached: true }, queueResults, queueIndex);
      }
      else notify('Error fetching lyrics. Song not available offline.', 'error');
    } finally { setLoading(false); }
  };

  handleSongSelectRef.current = handleSongSelect;

  // Intercepts URL pastes — always fresh (not memoized) so it reads latest tabSearch
  const handleSearchOrUrl = () => {
    const q = (tabSearch[activeTab] || '').trim();
    if (/^https?:\/\//i.test(q)) {
      let title = '';
      try {
        const u = new URL(q);
        const songParam = u.searchParams.get('song');
        const keywordParam = u.searchParams.get('keyword');
        if (songParam) title = songParam.replace(/\+/g, ' ').trim();
        else if (keywordParam) title = keywordParam.replace(/\+/g, ' ').trim();
      } catch { /* Use the domain as the fallback title. */ }
      if (!title) title = getWebDomain(q);
      handleSongSelect({ url: q, title, source: 'web' }, 0);
    } else {
      handleSearch();
    }
  };

  // Let parent call handleSongSelect for queue-based navigation (e.g. swipe in presentation)
  if (registerLoadSong) registerLoadSong(handleSongSelect);

  const handleSaveWebResultToDb = async (songItem) => {
    const key = songItem.url || songItem.title;
    setSavingWebSongs(prev => ({ ...prev, [key]: true }));
    try {
      const lyricRes = await axios.get(`${apiBase}/lyrics?url=${encodeURIComponent(songItem.url)}`);
      const stanzas = (lyricRes.data || []).map(s => String(s || '').trim()).filter(Boolean);
      if (!stanzas.length) throw new Error('No stanzas found');
      const saveRes = await axios.post(`${apiBase}/save_song`, { title: songItem.title, stanzas, sourceUrl: songItem.url });
      const newId = saveRes.data.songId;
      if (newId) {
        const entry = { id: newId, title: songItem.title, stanzas, source: 'db' };
        setOfflineCache(prev => ({ ...prev, [newId]: entry }));
        upsertOfflineSongSqlite(entry);
      }
      notify(`Saved "${songItem.title}" to DB.`, 'success');
    } catch (err) {
      notify('Save to DB failed: ' + (err.response?.data?.details || err.message), 'error');
    } finally { setSavingWebSongs(prev => ({ ...prev, [key]: false })); }
  };

  const toggleFavorite = (e, songItem) => {
    e.stopPropagation();
    const isFav = favorites.some(f => sameSong(f, songItem));
    setFavorites(isFav ? favorites.filter(f => !sameSong(f, songItem)) : [...favorites, songItem]);
  };

  // ── Add Song ────────────────────────────────────────────────────────────────

  const openAddModal = () => {
    setAddTitle(''); setAddMode('manual'); setManualStanzas(['']); setAutoText(''); setAddError(''); setShowAddModal(true);
  };
  const addManualStanza = () => setManualStanzas(prev => [...prev, '']);
  const removeManualStanza = (i) => setManualStanzas(prev => prev.filter((_, idx) => idx !== i));
  const updateManualStanza = (i, val) => setManualStanzas(prev => prev.map((s, idx) => idx === i ? val : s));

  const handleSaveSong = async () => {
    if (!addTitle.trim()) { setAddError('Please enter a song title.'); return; }
    const stanzas = addMode === 'manual'
      ? manualStanzas.map(s => s.trim()).filter(Boolean)
      : autoText.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
    if (!stanzas.length) { setAddError('Add at least one stanza.'); return; }
    setAddSaving(true); setAddError('');
    try {
      const res = await axios.post(`${apiBase}/save_song`, { title: addTitle.trim(), stanzas });
      const newId = res.data.songId;
      const entry = { id: newId, title: addTitle.trim(), stanzas, source: 'db' };
      setOfflineCache(prev => ({ ...prev, [newId]: entry }));
      upsertOfflineSongSqlite(entry);
      setShowAddModal(false);
      notify(`"${addTitle.trim()}" saved with ${stanzas.length} stanza(s)!`, 'success');
    } catch {
      const localId = persistLocallyAndQueue({ title: addTitle.trim(), stanzas, sourceUrl: null, songId: null, forceUpdate: false });
      setShowAddModal(false); setAddError('');
      notify(`Saved offline as ${localId}. Will sync when connection is available.`, 'success');
    } finally { setAddSaving(false); }
  };

  const updateQuery = value => {
    cancelSearch();
    setSelectedLetter(null);
    setTabSearch(prev => ({ ...prev, [activeTab]: value }));
  };

  // ── Render ───────────────────────────────────────────────────────────────────

  return (
    <>
      <div className="song-controls">
        <div className="search-container">
          <div className="input-clear-wrap search-wrap">
            <input
              id="song-search-input"
              type="text"
              className="search-input" aria-label="Song title"
              placeholder="பாடல் தேடல் · Tamil / Tanglish"
              value={tabSearch[activeTab] || ''}
              onChange={e => updateQuery(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleSearchOrUrl()}
            />
            {!!(tabSearch[activeTab] || '') && (
              <button className="text-clear-btn" onClick={() => setTabSearch(prev => ({ ...prev, [activeTab]: '' }))}>
                Clear
              </button>
            )}
          </div>
          <TamilVoiceSearch key={activeTab} onResult={updateQuery} />
          <button className="btn" aria-label="Search" onClick={handleSearchOrUrl} disabled={loading}><FaSearch /></button>
          {activeTab === 'db' && (
            <button className="add-btn" aria-label="Add song" onClick={openAddModal} title="Add Song"><FaPlus /></button>
          )}
        </div>

        {activeTab === 'db' && syncProgress?.active && syncProgress.message && (
          <div className="sync-progress-banner">
            <span className="sync-progress-dot" />
            {syncProgress.message}
          </div>
        )}

        {activeTab === 'db' && (
          <div className="az-filter">
            {['ALL', ...'அஆஇஈஉஊஎஏஐஒஓஔகஙசஞடணதநபமயரலவழளறனஜஷஸஹ', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(letter => (
              <button
                key={letter}
                className={`az-btn ${selectedLetter === letter ? 'active' : ''}`}
                onClick={() => {
                  if (letter === 'ALL') { cancelSearch(); setSelectedLetter(null); setResults([]); setTabSearch(prev => ({ ...prev, db: '' })); }
                  else handleLetterFilter(letter);
                }}
              >{letter}</button>
            ))}
          </div>
        )}
      </div>

      <div className="song-results">
        {loading && <div className="loading">Searching...</div>}

        {!loading && results.length > 0 && (
          <>
            <div className="result-count">{results.length} song{results.length !== 1 ? 's' : ''} found</div>
            <div className="song-list">
              {results.map((item, index) => {
                const isFav = favorites.some(f => sameSong(f, item));
                return (
                  <div key={index} className="song-card" onClick={() => handleSongSelect(item, index)}>
                    <span className="song-card-number">{index + 1}</span>
                    <div className="song-card-info">
                      <SongTitle title={item.title} />
                      <div className="song-meta">
                        {item.language && <span className="lang-badge">{item.language}</span>}
                        {item.source === 'web' && (
                          <span className="source-badge source-web">{getWebDomain(item.url)}</span>
                        )}
                      </div>
                    </div>
                    {item.source === 'web' && (
                      <button
                        className="web-save-btn"
                        onClick={e => { e.stopPropagation(); handleSaveWebResultToDb(item); }}
                        disabled={!!savingWebSongs[item.url || item.title]}
                      >
                        <FaSave style={{ marginRight: 6 }} />
                        {savingWebSongs[item.url || item.title] ? 'Saving...' : 'Save'}
                      </button>
                    )}
                    <button className="fav-btn" onClick={e => toggleFavorite(e, item)}>
                      {isFav ? <FaStar color="#f5b041" size={18} /> : <FaRegStar color="#666" size={18} />}
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {!loading && !results.length && !tabSearch[activeTab] && !selectedLetter && (
          <div className="empty-state">
            {activeTab === 'db' && <p>தமிழ் அல்லது Tanglish · இயேசு / yesu</p>}
            {activeTab === 'favorites' && <p>Tap the star on a song to save it here.</p>}
            {activeTab === 'recents' && <p>Songs you open will appear here.</p>}
          </div>
        )}
        {!loading && results.length === 0 && (tabSearch[activeTab] || '') && !selectedLetter && (
          <div className="empty-state">
            <FaSearch size={28} style={{ opacity: 0.3, marginBottom: 10 }} />
            <p>No songs found for "{tabSearch[activeTab]}"</p>
          </div>
        )}
        {!loading && results.length === 0 && selectedLetter && (
          <div className="empty-state">
            <span className="empty-state-letter">{selectedLetter}</span>
            <p>No songs starting with "{selectedLetter}"</p>
          </div>
        )}
      </div>

      {showAddModal && (
        <AddSongModal
          setShowAddModal={setShowAddModal}
          addTitle={addTitle}
          setAddTitle={setAddTitle}
          addMode={addMode}
          setAddMode={setAddMode}
          manualStanzas={manualStanzas}
          updateManualStanza={updateManualStanza}
          removeManualStanza={removeManualStanza}
          addManualStanza={addManualStanza}
          autoText={autoText}
          setAutoText={setAutoText}
          addError={addError}
          handleSaveSong={handleSaveSong}
          addSaving={addSaving}
          onOpenTransliterate={openHomeCard ? () => { setShowAddModal(false); openHomeCard('transliterate'); } : undefined}
        />
      )}
    </>
  );
}
