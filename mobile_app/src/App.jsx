import { readPresenterFont } from './presenterFont';
import { createRoomName } from './utils/roomName';
import useKeepAwake from './useKeepAwake';
import { ask, notify, currentMessage, dismissMessage } from './feedback';
import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import axios from 'axios';
import { supabase } from './lib/supabase';
import { App as CapacitorApp } from '@capacitor/app';
import { Filesystem, Directory } from '@capacitor/filesystem';
import SongPresentationPage from './pages/SongPresentationPage';
import SettingsPage from './pages/SettingsPage';
import MainPage from './pages/MainPage';
import BrowserPage from './pages/BrowserPage';
import { FaArrowLeft, FaCog } from 'react-icons/fa';
import { upsertOfflineSong, bulkUpsertOfflineSongs, deleteOfflineSong } from './offlineSqlite';
import { syncSongs } from './utils/syncManager';


import { Capacitor, registerPlugin } from '@capacitor/core';

const OfflinePresenter = registerPlugin('OfflinePresenter');
const DEFAULT_SERVER_PORT = '8901';

// Use Production URLs if provided via .env, otherwise fallback to local dev network
const PROD_URL = import.meta.env.VITE_API_URL; 
const PROD_WS = import.meta.env.VITE_WS_URL;   

// Detect runtime host when available (native app usually has no browser host).
const host = window.location.hostname || '';
const SERVER_IP = (host && host !== 'localhost' && host !== '127.0.0.1') ? host : '';
const API_BASE_NORMALIZED = PROD_URL ? PROD_URL.replace(/\/+$/, '') : null;

const normalizeWsUrl = (url) => {
  if (!url) return url;
  const apiIsHttps = !!API_BASE_NORMALIZED && API_BASE_NORMALIZED.startsWith('https://');
  const securePage = window.location.protocol === 'https:';
  if ((apiIsHttps || securePage) && url.startsWith('ws://')) {
    return `wss://${url.slice(5)}`;
  }
  return url;
};

const normalizeRoomCode = (value, fallback = 'DEFAULT') => {
  const normalized = String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
  return normalized || fallback;
};

const isLanWsHost = (host) => {
  if (!host) return false;
  if (host === 'localhost' || host.startsWith('127.')) return true;
  if (/^10\./.test(host)) return true;
  if (/^192\.168\./.test(host)) return true;
  const m = host.match(/^172\.(\d+)\./);
  if (m) {
    const second = Number(m[1]);
    return second >= 16 && second <= 31;
  }
  return false;
};

const buildRoomScopedWsUrl = (baseWsUrl, room) => {
  const safeRoom = normalizeRoomCode(room);

  try {
    const parsed = new URL(baseWsUrl);
    if (!isLanWsHost(parsed.hostname)) {
      return parsed.toString();
    }
    parsed.pathname = '/ws';
    parsed.searchParams.set('room', safeRoom);
    return parsed.toString();
  } catch {
    const normalizedBase = String(baseWsUrl || '').replace(/\/+$/, '');
    if (!/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(normalizedBase)) {
      return normalizedBase;
    }
    const separator = normalizedBase.includes('?') ? '&' : '?';
    return `${normalizedBase}/ws${separator}room=${encodeURIComponent(safeRoom)}`;
  }
};

export const API_BASE = API_BASE_NORMALIZED || (SERVER_IP ? `http://${SERVER_IP}:${DEFAULT_SERVER_PORT}` : `http://localhost:${DEFAULT_SERVER_PORT}`);
export const ONLINE_API_BASE = API_BASE_NORMALIZED || API_BASE;
export const WS_URL = normalizeWsUrl(
  PROD_WS || (API_BASE_NORMALIZED ? API_BASE_NORMALIZED.replace(/^http/, 'ws') : (SERVER_IP ? `ws://${SERVER_IP}:${DEFAULT_SERVER_PORT}` : `ws://localhost:${DEFAULT_SERVER_PORT}`))
);



const safeUuid = () => {
  const c = globalThis?.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

const createDeviceCode = () => {
  const seed = safeUuid()
    .replace(/-/g, '')
    .toUpperCase();
  return `DEV-${seed.slice(0, 8)}`;
};


const extractFirstIpv4 = (value) => {
  const text = String(value || '');
  const match = text.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/);
  if (!match) return '';
  const ip = match[1];
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4) return '';
  if (parts.some(p => Number.isNaN(p) || p < 0 || p > 255)) return '';
  return ip;
};

const isValidIpv4 = (value) => {
  const parts = String(value || '').split('.');
  if (parts.length !== 4) return false;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return false;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return false;
  }
  return true;
};

const isValidHostname = (value) => {
  const host = String(value || '').trim();
  if (!host || host.length > 253) return false;
  if (host.startsWith('.') || host.endsWith('.') || host.includes('..')) return false;
  if (!/^[a-zA-Z0-9.-]+$/.test(host)) return false;
  const labels = host.split('.');
  if (labels.some(label => !label || label.length > 63)) return false;
  if (labels.some(label => label.startsWith('-') || label.endsWith('-'))) return false;
  return true;
};

const normalizeHostInput = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';

  const stripped = raw
    .replace(/^https?:\/\//i, '')
    .replace(/^wss?:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .trim();

  const ipv4 = extractFirstIpv4(stripped);
  if (ipv4 && isValidIpv4(ipv4)) return ipv4;

  if (isValidIpv4(stripped)) return stripped;
  if (isValidHostname(stripped)) return stripped.toLowerCase();
  return '';
};

const formatOfflineLink = (host, port, roomCode, includeProtocol = true) => {
  if (!host) return '';
  const safePort = String(port || DEFAULT_SERVER_PORT);
  const portPart = safePort === '80' ? '' : `:${safePort}`;
  const safeRoom = encodeURIComponent(roomCode.toLowerCase());
  return `${includeProtocol ? 'http://' : ''}${host}${portPart}/room/${safeRoom}`;
};

const isPrivateIpv4 = (ip) => {
  if (!ip) return false;
  if (/^10\./.test(ip)) return true;
  if (/^192\.168\./.test(ip)) return true;
  const m = ip.match(/^172\.(\d+)\./);
  if (m) {
    const second = Number(m[1]);
    return second >= 16 && second <= 31;
  }
  return false;
};

const isShareableOfflineHost = (host) => {
  const normalized = normalizeHostInput(host);
  if (!normalized) return false;
  if (normalized === 'localhost' || normalized.startsWith('127.')) return false;
  if (isValidIpv4(normalized)) {
    return isPrivateIpv4(normalized);
  }
  return true;
};

const hostFromUrl = (value) => {
  try {
    const parsed = new URL(value);
    return parsed.hostname || '';
  } catch {
    return '';
  }
};

const discoverLocalIps = async () => {
  const RTC = window.RTCPeerConnection || window.webkitRTCPeerConnection;
  if (!RTC) return [];

  return new Promise((resolve) => {
    const ips = new Set();
    let settled = false;
    const pc = new RTC({ iceServers: [] });

    const finish = () => {
      if (settled) return;
      settled = true;
      try { pc.onicecandidate = null; } catch { /* no-op */ }
      try { pc.close(); } catch { /* no-op */ }
      resolve(Array.from(ips));
    };

    const timer = setTimeout(finish, 1800);

    pc.createDataChannel('worshipcast');
    pc.onicecandidate = (event) => {
      if (!event.candidate) {
        clearTimeout(timer);
        finish();
        return;
      }
      const text = String(event.candidate.candidate || '');
      const found = text.match(/(\d{1,3}(?:\.\d{1,3}){3})/);
      if (found && isPrivateIpv4(found[1])) {
        ips.add(found[1]);
      }
    };

    pc.createOffer()
      .then(offer => pc.setLocalDescription(offer))
      .catch(() => {
        clearTimeout(timer);
        finish();
      });
  });
};

const createLocalSongId = () => `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const OFFLINE_STORAGE_FOLDER = 'worship-cast';
const OFFLINE_DATA_FILE_PATH = `${OFFLINE_STORAGE_FOLDER}/offline-data.json`;
const OFFLINE_STORAGE_DIR_FALLBACK = Directory.Data;
const NATIVE_FILE_STORAGE_ENABLED_IN_BUILD = true;
const LOCAL_DATA_SNAPSHOT_KEY = 'worship_local_data_snapshot';
const OFFLINE_CACHE_CHUNK_META = 'worship_offline_cache_chunks';
const OFFLINE_CACHE_CHUNK_PREFIX = 'worship_offline_cache_chunk_';
const OFFLINE_CACHE_CHUNK_SIZE = 400;
const OFFLINE_DOWNLOAD_PROMPT_KEY = 'worship_offline_download_prompted';
const DEFAULT_PRESENT_ROUTING_MODE = 'mirror';
const normalizePresentRoutingMode = (value) => {
  const mode = String(value || '').trim().toLowerCase();
  if (mode === 'offline' || mode === 'online' || mode === 'mirror') return mode;
  return DEFAULT_PRESENT_ROUTING_MODE;
};

const readImageAsDataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || ''));
  reader.onerror = () => reject(new Error('Failed to read image file'));
  reader.readAsDataURL(file);
});

const setLocalStorageSafely = (key, value) => {
  try {
    localStorage.setItem(key, value);
    return null;
  } catch (err) {
    return err;
  }
};

const readJsonLocalStorageSafely = (key, fallbackValue, options = {}) => {
  const { maxChars = 250000 } = options;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallbackValue;

    // Large legacy payloads can cause startup memory pressure on low-end devices.
    // Skip parsing and clean up so app can boot and use device-file storage instead.
    if (raw.length > maxChars) {
      try { localStorage.removeItem(key); } catch { /* no-op */ }
      return fallbackValue;
    }

    const parsed = JSON.parse(raw);
    return parsed ?? fallbackValue;
  } catch {
    return fallbackValue;
  }
};

const readOfflineCacheFromLocalStorage = () => {
  const meta = readJsonLocalStorageSafely(OFFLINE_CACHE_CHUNK_META, null, { maxChars: 2000 });
  if (meta && Number.isInteger(meta.count) && meta.count > 0) {
    const combined = {};
    for (let i = 0; i < meta.count; i += 1) {
      const chunk = readJsonLocalStorageSafely(`${OFFLINE_CACHE_CHUNK_PREFIX}${i}`, {}, { maxChars: 250000 });
      if (chunk && typeof chunk === 'object' && !Array.isArray(chunk)) {
        Object.assign(combined, chunk);
      }
    }
    return combined;
  }

  const legacy = readJsonLocalStorageSafely('worship_offline_cache', {}, { maxChars: 120000 });
  return legacy && typeof legacy === 'object' && !Array.isArray(legacy) ? legacy : {};
};

const estimateUtf8Bytes = (value) => {
  try {
    return new Blob([String(value || '')]).size;
  } catch {
    return String(value || '').length * 2;
  }
};

const formatBytes = (bytes) => {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = n;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  const digits = unit === 0 ? 0 : 1;
  return `${size.toFixed(digits)} ${units[unit]}`;
};

const optimizeImageForPresent = async (file) => {
  const originalDataUrl = await readImageAsDataUrl(file);
  const objectUrl = URL.createObjectURL(file);

  try {
    const imageElement = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Failed to decode image'));
      img.src = objectUrl;
    });

    const width = imageElement.naturalWidth || 0;
    const height = imageElement.naturalHeight || 0;
    if (!width || !height) return originalDataUrl;

    const MAX_DIMENSION = 1600;
    const scale = Math.min(1, MAX_DIMENSION / Math.max(width, height));
    const targetWidth = Math.max(1, Math.round(width * scale));
    const targetHeight = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) return originalDataUrl;

    context.drawImage(imageElement, 0, 0, targetWidth, targetHeight);
    let optimizedDataUrl = canvas.toDataURL('image/jpeg', 0.84);
    const MAX_SAFE_DATA_URL_LEN = 1_200_000;

    if (optimizedDataUrl.length > MAX_SAFE_DATA_URL_LEN) {
      // Keep reducing quality for very large images to improve local/offline delivery reliability.
      for (let quality = 0.76; quality >= 0.48; quality -= 0.08) {
        const candidate = canvas.toDataURL('image/jpeg', quality);
        if (candidate.length < optimizedDataUrl.length) {
          optimizedDataUrl = candidate;
        }
        if (optimizedDataUrl.length <= MAX_SAFE_DATA_URL_LEN) break;
      }
    }

    // Use optimized output on meaningful reduction, or always for oversized originals.
    if (optimizedDataUrl.length < originalDataUrl.length * 0.95 || originalDataUrl.length > MAX_SAFE_DATA_URL_LEN) {
      return optimizedDataUrl;
    }
    return originalDataUrl;
  } catch {
    return originalDataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
};

function App() {
  const [activeTab, setActiveTab] = useState(() => {
    const saved = localStorage.getItem('activeTab');
    return saved && saved !== 'web' ? saved : 'db';
  });
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [searchReset, setSearchReset] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [showBrowser, setShowBrowser] = useState(false);
  const [showHomeCards, setShowHomeCards] = useState(true);
  const tabTrail = useRef([]);
  const settingsBackHandlerRef = useRef(null);
  const pageBackHandlerRef = useRef(null);
  const loadSongRef = useRef(null);

  // Presentation
  const [selectedSong, setSelectedSong] = useState(null);
  const [songQueue, setSongQueue] = useState({ results: [], index: -1 });
  const [ws, setWs] = useState(null);
  const wsRef = useRef(null);
  const websocketManuallyStoppedRef = useRef(false);
  const [presenterConnectionStopped, setPresenterConnectionStopped] = useState(false);
  const roomCodeRef = useRef('');
  const reconnectTimerRef = useRef(null);
  const heartbeatIntervalRef = useRef(null);
  const staleCheckIntervalRef = useRef(null);
  const lastPongAtRef = useRef(Date.now());
  const pendingPresentRef = useRef(null);
  const reconnectDelayRef = useRef(1500);
  const presentAttemptRef = useRef(0);
  const ensureConnectedRef = useRef(() => {});
  const lastBackPressRef = useRef(0);

  const [activeStanza, setActiveStanza] = useState(null);
  const [isEditingSong, setIsEditingSong] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editableStanzas, setEditableStanzas] = useState([]);
  const [savingEdits, setSavingEdits] = useState(false);

  const [presenterStarted, setPresenterStarted] = useState(false);
  const [sharingNotice, setSharingNotice] = useState(null);
  useEffect(() => {
    if (!sharingNotice) return;
    const timeout = setTimeout(() => setSharingNotice(null), 3000);
    return () => clearTimeout(timeout);
  }, [sharingNotice]);

  const [homeOfflineLink, setHomeOfflineLink] = useState('');

  // Identity / Device
  const [deviceCode, setDeviceCode] = useState(() => {
    const saved = localStorage.getItem('deviceCode');
    if (saved) return saved;
    const generated = createDeviceCode();
    localStorage.setItem('deviceCode', generated);
    return generated;
  });

  const [userName, setUserName] = useState(() => localStorage.getItem('presenterUserName') || '');
  const [showProfileSetup, setShowProfileSetup] = useState(() => !localStorage.getItem('presenterUserName'));
  const [profileNameInput, setProfileNameInput] = useState(() => localStorage.getItem('presenterUserName') || '');
  const userNameRef = useRef(userName);
  const deviceCodeRef = useRef(deviceCode);

  // Migrate the old device-generated code, preserving a manually chosen room.
  const [customRoom, setCustomRoom] = useState(() => {
    const oldCode = localStorage.getItem('tvRoomCode');
    const previousDefault = deviceCode.slice(-6).padStart(6, '0');
    const saved = localStorage.getItem('customRoom') ?? (oldCode === previousDefault ? '' : oldCode);
    return saved ? createRoomName(normalizeRoomCode(saved, ''), deviceCode) : '';
  });
  const roomCode = customRoom || createRoomName(userName, deviceCode);
  const [appTextSize, setAppTextSize] = useState(() => {
    const stored = Number(localStorage.getItem('appTextSize'));
    return stored >= 85 && stored <= 130 ? stored : 100;
  });
  const [keepAwake, setKeepAwake] = useState(() => localStorage.getItem('keepAwake') === 'true');
  useKeepAwake(keepAwake, setKeepAwake, OfflinePresenter);

  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedOfflineLink, setCopiedOfflineLink] = useState(false);

  // Font
  const [displayFont, setDisplayFont] = useState(readPresenterFont);
  const [displayFontSize, setDisplayFontSize] = useState(() => {
    const saved = localStorage.getItem('displayFontSize');
    return saved ? (saved === 'auto' ? 'auto' : Number(saved)) : 'auto';
  });
  const [displayImageSize, setDisplayImageSize] = useState(() => {
    const saved = localStorage.getItem('displayImageSize');
    return saved ? (saved === 'auto' ? 'auto' : Number(saved)) : 'auto';
  });
  const [uploadedImages, setUploadedImages] = useState([]);
  const [imageUploadBusy, setImageUploadBusy] = useState(false);
  const [imagePosition, setImagePosition] = useState({ x: 0, y: 0 });
  const [activeImageId, setActiveImageId] = useState(null);
  const [imageRemoveMode, setImageRemoveMode] = useState(false);
  const imageInputRef = useRef(null);

  const bibleRequestRef = useRef(0);
  const bibleVerseListRef = useRef(null);
  const [bibleBooks, setBibleBooks] = useState([]);
  const [selectedBibleBook, setSelectedBibleBook] = useState(null);
  const [selectedBibleChapterIndex, setSelectedBibleChapterIndex] = useState(0);
  const [bibleLoading, setBibleLoading] = useState(false);
  const [bibleError, setBibleError] = useState('');
  const [activeBibleVerseKey, setActiveBibleVerseKey] = useState('');
  const [activeBibleVerseText, setActiveBibleVerseText] = useState('');
  const [activeBibleReference, setActiveBibleReference] = useState('');
  const [bibleRefOnlyMode, setBibleRefOnlyMode] = useState(() => localStorage.getItem('bibleRefOnlyMode') === 'true');
  const lastFontSyncRef = useRef({ initialized: false, font: '', size: '' });
  const lastImageViewRef = useRef(null);
  const lastBibleFontSyncRef = useRef({ initialized: false, font: '', size: '', refOnly: false, verseKey: '' });

  const sqliteEnabled = Capacitor.isNativePlatform();
  const sqliteReadyRef = useRef(false);

  // Offline Cache
  const [offlineCache, setOfflineCache] = useState(() => {
    return readOfflineCacheFromLocalStorage();
  });

  const [pendingSyncQueue, setPendingSyncQueue] = useState(() => {
    const parsed = readJsonLocalStorageSafely('worship_pending_sync_queue', [], { maxChars: 60000 });
    return Array.isArray(parsed) ? parsed : [];
  });
  const [syncState, setSyncState] = useState({ syncing: false, lastRun: null, lastError: '' });
  const [offlineDownloadState, setOfflineDownloadState] = useState({ downloading: false, downloaded: 0, total: null, lastError: '', phase: 'idle' });
  const [syncProgress, setSyncProgress] = useState({ active: false, phase: 'idle', downloaded: 0, total: null, message: '' });
  const [storageState, setStorageState] = useState({ permission: 'unknown', loaded: false, lastSavedAt: null, lastError: '', directory: 'Data' });
  const [localSnapshotSavedAt, setLocalSnapshotSavedAt] = useState(() => {
    const parsed = readJsonLocalStorageSafely(LOCAL_DATA_SNAPSHOT_KEY, {}, { maxChars: 120000 });
    return parsed?.savedAt || null;
  });
  const [nativeFileStorageEnabled, setNativeFileStorageEnabled] = useState(() => {
    // Crash-safe default on native: require explicit user enable from Settings.
    if (Capacitor.isNativePlatform()) return false;
    return localStorage.getItem('nativeFileStorageEnabled') === 'true';
  });
  const [offlineServerStatus, setOfflineServerStatus] = useState({ checking: false, ok: null, message: '' });
  const [autoDetectingLan, setAutoDetectingLan] = useState(false);
  const [startingOfflinePresent, setStartingOfflinePresent] = useState(false);
  const [nativeOfflineServer, setNativeOfflineServer] = useState({ running: false, host: '', port: Number(DEFAULT_SERVER_PORT), url: '' });
  const [useLanApi, setUseLanApi] = useState(() => localStorage.getItem('presenterUseLanApi') === 'true');
  const [presentRoutingMode, setPresentRoutingMode] = useState(() => normalizePresentRoutingMode(localStorage.getItem('presenterRoutingMode')));

  // Connection config for LAN/hotspot use.
  const [serverHost, setServerHost] = useState(() => {
    const storedHost = normalizeHostInput(localStorage.getItem('presenterServerHost'));
    if (storedHost) return storedHost;
    if (SERVER_IP && isShareableOfflineHost(SERVER_IP)) return SERVER_IP;
    return '';
  });
  const [serverPort, setServerPort] = useState(() => {
    const storedPort = localStorage.getItem('presenterServerPort');
    const normalizedHost = normalizeHostInput(localStorage.getItem('presenterServerHost'));

    if (storedPort && storedPort !== '3000') return storedPort;
    if (storedPort === '3000') return DEFAULT_SERVER_PORT;
    if (normalizedHost && isShareableOfflineHost(normalizedHost)) return DEFAULT_SERVER_PORT;
    return storedPort || DEFAULT_SERVER_PORT;
  });

  useEffect(() => {
    const normalizedHost = normalizeHostInput(serverHost);
    if (!normalizedHost || !isShareableOfflineHost(normalizedHost)) return;
    if (!serverPort || serverPort === '3000') {
      setServerPort(DEFAULT_SERVER_PORT);
    }
  }, [serverHost, serverPort]);

  const cleanedServerHost = useMemo(() => normalizeHostInput(serverHost), [serverHost]);
  const cleanedServerPort = useMemo(() => {
    const parsed = Number(serverPort);
    if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65535) return DEFAULT_SERVER_PORT;
    return String(parsed);
  }, [serverPort]);

  const apiBase = useMemo(() => {
    // Keep internet API as default; LAN override is opt-in.
    if (useLanApi && cleanedServerHost) return `http://${cleanedServerHost}:${cleanedServerPort}`;
    if (API_BASE_NORMALIZED) return API_BASE_NORMALIZED;
    return API_BASE;
  }, [useLanApi, cleanedServerHost, cleanedServerPort]);

  const lanWsBase = useMemo(() => {
    if (!cleanedServerHost) return '';
    return normalizeWsUrl(`ws://${cleanedServerHost}:${cleanedServerPort}`);
  }, [cleanedServerHost, cleanedServerPort]);

  const effectiveWsBase = useMemo(() => {
    if (presentRoutingMode === 'offline') return lanWsBase || WS_URL;
    return WS_URL;
  }, [presentRoutingMode, lanWsBase]);

  const detectedLanHost = useMemo(() => {
    if (cleanedServerHost) return cleanedServerHost;
    return '';
  }, [cleanedServerHost]);

  const offlineTvUrl = useMemo(
    () => formatOfflineLink(detectedLanHost, cleanedServerPort, roomCode, true),
    [detectedLanHost, cleanedServerPort, roomCode]
  );
  const offlineTvUrlSimple = useMemo(
    () => formatOfflineLink(detectedLanHost, cleanedServerPort, roomCode, false),
    [detectedLanHost, cleanedServerPort, roomCode]
  );
  const onlineTvUrl = useMemo(
    () => `${ONLINE_API_BASE}/room/${encodeURIComponent(roomCode.toLowerCase())}`,
    [roomCode]
  );

  const pendingQueueRef = useRef(pendingSyncQueue);
  const offlineCacheRef = useRef(offlineCache);
  const storageDirectoryRef = useRef(OFFLINE_STORAGE_DIR_FALLBACK);
  const syncInProgressRef = useRef(false);
  const nativeStorageLoadedRef = useRef(false);
  const autoDetectAttemptedRef = useRef(false);
  const autoDetectPromiseRef = useRef(null);

  useEffect(() => { pendingQueueRef.current = pendingSyncQueue; }, [pendingSyncQueue]);
  useEffect(() => { offlineCacheRef.current = offlineCache; }, [offlineCache]);

  const upsertOfflineSongSqlite = useCallback(async (song) => {
    if (!sqliteEnabled || !sqliteReadyRef.current) return;
    try {
      await upsertOfflineSong(song);
    } catch (err) {
      setStorageState(prev => ({
        ...prev,
        lastError: `SQLite upsert failed: ${err?.message || err}`
      }));
    }
  }, [sqliteEnabled]);

  const bulkUpsertOfflineSongsSqlite = useCallback(async (songs) => {
    if (!sqliteEnabled || !sqliteReadyRef.current) return;
    try {
      await bulkUpsertOfflineSongs(songs);
    } catch (err) {
      setStorageState(prev => ({
        ...prev,
        lastError: `SQLite bulk insert failed: ${err?.message || err}`
      }));
    }
  }, [sqliteEnabled]);

  const deleteOfflineSongSqlite = useCallback(async (songId) => {
    if (!sqliteEnabled || !sqliteReadyRef.current) return;
    try {
      await deleteOfflineSong(songId);
    } catch (err) {
      setStorageState(prev => ({
        ...prev,
        lastError: `SQLite delete failed: ${err?.message || err}`
      }));
    }
  }, [sqliteEnabled]);

  const writeLocalStorage = useCallback((key, value, label = 'local storage') => {
    if (
      sqliteEnabled &&
      (key === 'worship_offline_cache' ||
        key.startsWith(OFFLINE_CACHE_CHUNK_PREFIX) ||
        key === OFFLINE_CACHE_CHUNK_META ||
        key === 'worship_pending_sync_queue' ||
        key === LOCAL_DATA_SNAPSHOT_KEY)
    ) {
      return true;
    }
    const error = setLocalStorageSafely(key, value);
    if (!error) return true;

    const message = error?.message || 'Storage write failed';
    const lower = String(message).toLowerCase();
    const isQuotaError = lower.includes('quota') || lower.includes('exceeded');

    if (isQuotaError) {
      // Recover from legacy large blobs occupying storage quota.
      const keysToTrim = [
        'worship_offline_cache',
        'worship_pending_sync_queue',
        LOCAL_DATA_SNAPSHOT_KEY
      ];

      for (const trimKey of keysToTrim) {
        if (trimKey === key) continue;
        try {
          localStorage.removeItem(trimKey);
        } catch {
          // ignore cleanup failures
        }
      }

      // Retry once after cleanup.
      const retryError = setLocalStorageSafely(key, value);
      if (!retryError) {
        setStorageState(prev => ({ ...prev, lastError: '' }));
        return true;
      }
    }

    setStorageState(prev => ({
      ...prev,
      lastError: `${label}: ${message}`
    }));
    return false;
  }, [effectiveWsBase]);

  const ensureStoragePermission = useCallback(async (askUser = true) => {
    if (!NATIVE_FILE_STORAGE_ENABLED_IN_BUILD) {
      setStorageState(prev => ({ ...prev, permission: 'disabled-in-build', loaded: true }));
      if (askUser) {
        notify('Device file storage is disabled in this build for stability. Offline data will continue using app local storage.');
      }
      return false;
    }

    if (!Capacitor.isNativePlatform()) {
      setStorageState(prev => ({ ...prev, permission: 'not-required', directory: 'BrowserLocalStorage' }));
      return true;
    }

    try {
      if (askUser) {
        const allow = await ask('Create "worship-cast" app storage folder for offline files?', 'Create folder');
        if (!allow) {
          setStorageState(prev => ({ ...prev, permission: 'app-data-only', directory: 'Data' }));
          return true;
        }
      }

      // App-private storage does not require runtime permission and is safest across devices.
      await Filesystem.mkdir({
        path: OFFLINE_STORAGE_FOLDER,
        directory: OFFLINE_STORAGE_DIR_FALLBACK,
        recursive: true
      });

      storageDirectoryRef.current = OFFLINE_STORAGE_DIR_FALLBACK;
      setStorageState(prev => ({ ...prev, permission: 'app-data-only', directory: 'Data', lastError: '' }));
      return true;
    } catch (err) {
      storageDirectoryRef.current = OFFLINE_STORAGE_DIR_FALLBACK;
      setStorageState(prev => ({ ...prev, permission: 'app-data-only', directory: 'Data', lastError: err.message || '' }));
      return false;
    }
  }, []);

  const saveOfflineDataToDevice = useCallback(async () => {
    if (sqliteEnabled) return;
    if (!NATIVE_FILE_STORAGE_ENABLED_IN_BUILD) return;
    if (!Capacitor.isNativePlatform()) return;
    if (!nativeFileStorageEnabled) return;
    if (!nativeStorageLoadedRef.current) return;

    try {
      const payload = {
        updatedAt: Date.now(),
        offlineCache: offlineCacheRef.current,
        pendingSyncQueue: pendingQueueRef.current
      };

      await Filesystem.writeFile({
        path: OFFLINE_DATA_FILE_PATH,
        data: JSON.stringify(payload),
        directory: storageDirectoryRef.current,
        recursive: true
      });

      setStorageState(prev => ({ ...prev, lastSavedAt: Date.now(), lastError: '' }));
    } catch (err) {
      setStorageState(prev => ({ ...prev, lastError: err.message || 'Failed to save app file' }));
    }
  }, [nativeFileStorageEnabled]);

  const loadOfflineDataFromDevice = useCallback(async () => {
    if (sqliteEnabled) {
      nativeStorageLoadedRef.current = true;
      setStorageState(prev => ({ ...prev, loaded: true, directory: 'SQLite' }));
      return;
    }
    if (!NATIVE_FILE_STORAGE_ENABLED_IN_BUILD) {
      nativeStorageLoadedRef.current = true;
      setStorageState(prev => ({ ...prev, loaded: true, permission: 'disabled-in-build' }));
      return;
    }

    if (!Capacitor.isNativePlatform()) {
      nativeStorageLoadedRef.current = true;
      setStorageState(prev => ({ ...prev, loaded: true }));
      return;
    }

    if (!nativeFileStorageEnabled) {
      nativeStorageLoadedRef.current = true;
      setStorageState(prev => ({ ...prev, loaded: true, permission: 'app-data-only' }));
      return;
    }

    try {
      const tried = [storageDirectoryRef.current, OFFLINE_STORAGE_DIR_FALLBACK];
      let file = null;

      for (const directory of tried) {
        try {
          // eslint-disable-next-line no-await-in-loop
          file = await Filesystem.readFile({
            path: OFFLINE_DATA_FILE_PATH,
            directory
          });
          storageDirectoryRef.current = directory;
          setStorageState(prev => ({ ...prev, directory: 'Data' }));
          break;
        } catch {
          // try next location
        }
      }

      if (!file) throw new Error('offline file not found');

      const parsed = JSON.parse(file?.data || '{}');
      if (parsed.offlineCache && typeof parsed.offlineCache === 'object') {
        setOfflineCache(parsed.offlineCache);
      }
      if (Array.isArray(parsed.pendingSyncQueue)) {
        setPendingSyncQueue(parsed.pendingSyncQueue);
      }
    } catch {
      // Missing file is expected on first install.
    } finally {
      nativeStorageLoadedRef.current = true;
      setStorageState(prev => ({ ...prev, loaded: true }));
    }
  }, [nativeFileStorageEnabled]);

  const enqueueSongForSync = useCallback((item) => {
    const syncItem = {
      queueId: `q-${safeUuid().replace(/-/g, '').slice(0, 16)}`,
      title: String(item.title || '').trim(),
      stanzas: (item.stanzas || []).map(s => String(s || '').trim()).filter(Boolean),
      sourceUrl: item.sourceUrl || null,
      songId: item.songId || null,
      forceUpdate: Boolean(item.forceUpdate),
      localId: item.localId || null,
      createdAt: Date.now()
    };

    if (!syncItem.title || syncItem.stanzas.length === 0) return;

    setPendingSyncQueue(prev => {
      // Replace older queue entry for same song/update target when possible.
      const filtered = prev.filter(existing => {
        if (syncItem.songId && existing.songId) return existing.songId !== syncItem.songId;
        if (syncItem.localId && existing.localId) return existing.localId !== syncItem.localId;
        return true;
      });
      return [...filtered, syncItem];
    });
  }, []);

  const persistLocallyAndQueue = useCallback(({ title, stanzas, songId = null, sourceUrl = null, forceUpdate = false }) => {
    const localId = songId || createLocalSongId();
    const cleanTitle = String(title || '').trim();
    const cleanStanzas = (stanzas || []).map(s => String(s || '').trim()).filter(Boolean);

    const localEntry = {
      id: localId,
      title: cleanTitle,
      stanzas: cleanStanzas,
      source: 'db',
      pendingSync: true,
      sourceUrl: sourceUrl || null
    };

    setOfflineCache(prev => ({
      ...prev,
      [localId]: localEntry
    }));

    upsertOfflineSongSqlite(localEntry);

    enqueueSongForSync({
      title: cleanTitle,
      stanzas: cleanStanzas,
      sourceUrl,
      songId: String(localId).startsWith('local-') ? null : localId,
      forceUpdate,
      localId
    });

    return localId;
  }, [enqueueSongForSync, upsertOfflineSongSqlite]);

  const shouldStoreLargeDataInLocalStorage = !sqliteEnabled && (!Capacitor.isNativePlatform() || !nativeFileStorageEnabled);

  useEffect(() => {
    if (sqliteEnabled) {
      try {
        localStorage.removeItem('worship_offline_cache');
        localStorage.removeItem(OFFLINE_CACHE_CHUNK_META);
        for (let i = 0; i < 9999; i += 1) {
          const key = `${OFFLINE_CACHE_CHUNK_PREFIX}${i}`;
          if (!localStorage.getItem(key)) break;
          localStorage.removeItem(key);
        }
      } catch {
        // no-op
      }
      return;
    }
    if (!Capacitor.isNativePlatform() || !nativeFileStorageEnabled) return;

    // Quota-safety migration: remove heavy payloads from localStorage once device-file mode is active.
    const heavyKeys = [
      'worship_offline_cache',
      'worship_pending_sync_queue',
      LOCAL_DATA_SNAPSHOT_KEY
    ];

    for (const key of heavyKeys) {
      const value = localStorage.getItem(key);
      if (!value) continue;

      // Keep tiny marker payloads, remove old large JSON blobs.
      if (value.length > 2048) {
        try {
          localStorage.removeItem(key);
        } catch {
          // Ignore cleanup failures.
        }
      }
    }
  }, [nativeFileStorageEnabled]);
  const storageUsageSummary = useMemo(() => {
    const offlineSongCount = Object.keys(offlineCache || {}).length;
    const pendingCount = Array.isArray(pendingSyncQueue) ? pendingSyncQueue.length : 0;
    const offlineBytes = estimateUtf8Bytes(JSON.stringify(offlineCache || {}));
    const queueBytes = estimateUtf8Bytes(JSON.stringify(pendingSyncQueue || []));
    const totalBytes = offlineBytes + queueBytes;

    return {
      offlineSongCount,
      pendingCount,
      offlineBytes,
      queueBytes,
      totalBytes,
      target: sqliteEnabled
        ? 'SQLite (App Data)'
        : (shouldStoreLargeDataInLocalStorage ? 'LocalStorage' : 'Device Files (Directory.Data)')
    };
  }, [offlineCache, pendingSyncQueue, shouldStoreLargeDataInLocalStorage, sqliteEnabled]);

  // Persist settings
  useEffect(() => { writeLocalStorage('activeTab', activeTab, 'active tab'); }, [activeTab, writeLocalStorage]);
  useEffect(() => { writeLocalStorage('customRoom', customRoom, 'custom room'); }, [customRoom, writeLocalStorage]);
  useEffect(() => { writeLocalStorage('keepAwake', String(keepAwake), 'screen setting'); }, [keepAwake, writeLocalStorage]);
  useEffect(() => { writeLocalStorage('tvRoomCode', roomCode, 'room code'); }, [roomCode, writeLocalStorage]);
  useEffect(() => { writeLocalStorage('deviceCode', deviceCode, 'device code'); }, [deviceCode, writeLocalStorage]);
  useEffect(() => {
    if (userName.trim()) {
      writeLocalStorage('presenterUserName', userName.trim(), 'user profile');
    }
  }, [userName, writeLocalStorage]);
  useEffect(() => {
    if (sqliteEnabled) {
      writeLocalStorage('worship_offline_cache', JSON.stringify({ _storedInSqlite: true, count: Object.keys(offlineCache || {}).length }), 'offline cache marker');
      return;
    }
    if (shouldStoreLargeDataInLocalStorage) {
      const entries = Object.entries(offlineCache || {});
      const chunkCount = Math.max(1, Math.ceil(entries.length / OFFLINE_CACHE_CHUNK_SIZE));
      const existingMeta = readJsonLocalStorageSafely(OFFLINE_CACHE_CHUNK_META, null, { maxChars: 2000 });
      const existingCount = Number(existingMeta?.count || 0);

      for (let i = 0; i < chunkCount; i += 1) {
        const slice = entries.slice(i * OFFLINE_CACHE_CHUNK_SIZE, (i + 1) * OFFLINE_CACHE_CHUNK_SIZE);
        const chunk = Object.fromEntries(slice);
        writeLocalStorage(`${OFFLINE_CACHE_CHUNK_PREFIX}${i}`, JSON.stringify(chunk), 'offline cache chunk');
      }

      for (let i = chunkCount; i < existingCount; i += 1) {
        try { localStorage.removeItem(`${OFFLINE_CACHE_CHUNK_PREFIX}${i}`); } catch { /* no-op */ }
      }

      writeLocalStorage(OFFLINE_CACHE_CHUNK_META, JSON.stringify({ count: chunkCount }), 'offline cache meta');
      writeLocalStorage('worship_offline_cache', JSON.stringify({ _storedInChunks: true, count: entries.length }), 'offline cache marker');
      return;
    }
    // Keep a lightweight marker in localStorage while data lives in device files.
    writeLocalStorage('worship_offline_cache', JSON.stringify({ _storedInDeviceFile: true, count: Object.keys(offlineCache || {}).length }), 'offline cache marker');
  }, [offlineCache, shouldStoreLargeDataInLocalStorage, writeLocalStorage, sqliteEnabled]);
  useEffect(() => {
    if (sqliteEnabled) {
      writeLocalStorage('worship_pending_sync_queue', JSON.stringify({ _storedInSqlite: true, count: pendingSyncQueue.length }), 'pending queue marker');
      return;
    }
    if (shouldStoreLargeDataInLocalStorage) {
      writeLocalStorage('worship_pending_sync_queue', JSON.stringify(pendingSyncQueue), 'pending sync queue');
      return;
    }
    writeLocalStorage('worship_pending_sync_queue', JSON.stringify({ _storedInDeviceFile: true, count: pendingSyncQueue.length }), 'pending queue marker');
  }, [pendingSyncQueue, shouldStoreLargeDataInLocalStorage, writeLocalStorage, sqliteEnabled]);
  useEffect(() => {
    writeLocalStorage('displayFont', displayFont.fontFamily, 'display font');
    writeLocalStorage('displayFontWeight', String(displayFont.fontWeight), 'font weight');
  }, [displayFont, writeLocalStorage]);
  useEffect(() => {
    document.documentElement.style.fontSize = appTextSize + '%';
    document.documentElement.style.setProperty('--app-scale', String(appTextSize / 100));
    writeLocalStorage('appTextSize', String(appTextSize), 'app text size');
  }, [appTextSize, writeLocalStorage]);
  useEffect(() => {
    writeLocalStorage('bibleRefOnlyMode', String(bibleRefOnlyMode), 'reference only');
  }, [bibleRefOnlyMode, writeLocalStorage]);
  useEffect(() => { writeLocalStorage('displayFontSize', String(displayFontSize), 'display font size'); }, [displayFontSize, writeLocalStorage]);
  useEffect(() => { writeLocalStorage('displayImageSize', String(displayImageSize), 'display image size'); }, [displayImageSize, writeLocalStorage]);
  useEffect(() => { writeLocalStorage('presenterServerHost', cleanedServerHost, 'server host'); }, [cleanedServerHost, writeLocalStorage]);
  useEffect(() => { writeLocalStorage('presenterServerPort', cleanedServerPort, 'server port'); }, [cleanedServerPort, writeLocalStorage]);
  useEffect(() => { writeLocalStorage('presenterUseLanApi', useLanApi ? 'true' : 'false', 'LAN API mode'); }, [useLanApi, writeLocalStorage]);
  useEffect(() => { writeLocalStorage('presenterRoutingMode', presentRoutingMode, 'routing mode'); }, [presentRoutingMode, writeLocalStorage]);
  useEffect(() => { writeLocalStorage('nativeFileStorageEnabled', nativeFileStorageEnabled ? 'true' : 'false', 'native file storage toggle'); }, [nativeFileStorageEnabled, writeLocalStorage]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    if (nativeFileStorageEnabled) return;
    // Keep boot path stable across updates that previously enabled native file storage.
    writeLocalStorage('nativeFileStorageEnabled', 'false', 'native file storage boot-safe reset');
  }, [nativeFileStorageEnabled, writeLocalStorage]);

  useEffect(() => {
    const snapshot = {
      savedAt: Date.now(),
      offlineCacheCount: Object.keys(offlineCache || {}).length,
      pendingSyncCount: pendingSyncQueue.length,
      roomCode,
      userName: userName || '',
      serverHost: cleanedServerHost,
      serverPort: cleanedServerPort,
      storageMode: sqliteEnabled ? 'sqlite' : (shouldStoreLargeDataInLocalStorage ? 'local-storage' : 'device-files')
    };

    // In native device-file mode, avoid writing snapshots to localStorage entirely.
    // This prevents quota issues when users migrate from older builds.
    if (!sqliteEnabled && shouldStoreLargeDataInLocalStorage) {
      writeLocalStorage(LOCAL_DATA_SNAPSHOT_KEY, JSON.stringify(snapshot), 'local snapshot');
    }

    setLocalSnapshotSavedAt(snapshot.savedAt);
  }, [offlineCache, pendingSyncQueue, roomCode, userName, cleanedServerHost, cleanedServerPort, shouldStoreLargeDataInLocalStorage, writeLocalStorage, sqliteEnabled]);

  useEffect(() => {
    if (!nativeFileStorageEnabled) return;
    loadOfflineDataFromDevice();
  }, [nativeFileStorageEnabled, loadOfflineDataFromDevice]);

  useEffect(() => {
    if (!nativeFileStorageEnabled) return;
    saveOfflineDataToDevice();
  }, [nativeFileStorageEnabled, offlineCache, pendingSyncQueue, saveOfflineDataToDevice]);

  const runPendingSync = useCallback(async () => {
    if (syncInProgressRef.current) return;
    if (!navigator.onLine) return;

    syncInProgressRef.current = true;
    setSyncState({ syncing: true, lastRun: null, lastError: '' });

    let firstError = '';

    // 1. Push locally-queued songs up to Supabase
    const queue = pendingQueueRef.current;
    if (queue.length > 0) {
      const remaining = [];
      for (const item of queue) {
        try {
          const payload = {
            title: item.title,
            stanzas: item.stanzas,
            sourceUrl: item.sourceUrl || null,
            forceUpdate: item.forceUpdate,
          };
          if (item.songId) payload.songId = item.songId;

          const res = await axios.post(`${apiBase}/save_song`, payload);
          const syncedSongId = res?.data?.songId;

          if (item.localId && syncedSongId && item.localId !== syncedSongId) {
            const existingEntry = offlineCacheRef.current[item.localId];
            setOfflineCache(prev => {
              const localEntry = prev[item.localId];
              if (!localEntry) return prev;
              const next = { ...prev };
              delete next[item.localId];
              next[syncedSongId] = { ...localEntry, id: syncedSongId, pendingSync: false };
              return next;
            });
            if (existingEntry) {
              upsertOfflineSongSqlite({ ...existingEntry, id: syncedSongId, pendingSync: false });
            }
            deleteOfflineSongSqlite(item.localId);
            setSelectedSong(prev => prev?.id === item.localId ? { ...prev, id: syncedSongId, isCached: true } : prev);
          } else if (item.localId) {
            const existingEntry = offlineCacheRef.current[item.localId];
            setOfflineCache(prev => {
              if (!prev[item.localId]) return prev;
              return { ...prev, [item.localId]: { ...prev[item.localId], pendingSync: false } };
            });
            if (existingEntry) upsertOfflineSongSqlite({ ...existingEntry, pendingSync: false });
          }
        } catch (err) {
          if (!firstError) firstError = err.response?.data?.details || err.message || 'Push failed';
          remaining.push(item);
        }
      }
      setPendingSyncQueue(remaining);
    }

    // 2. Pull new/changed songs down from Supabase
    try {
      const { songs, stats } = await syncSongs(supabase, {
        force: false,
        onProgress: ({ phase, downloaded, total }) => {
          let message = '';
          if (phase === 'counting') message = 'Checking for updates...';
          else if (phase === 'downloading') message = total ? `Downloading ${downloaded}/${total}...` : `Downloading ${downloaded}...`;
          else if (phase === 'saving') message = `Saving ${downloaded}/${total ?? '?'}...`;
          else if (phase === 'syncing') message = 'Syncing updates...';
          else if (phase === 'checking') message = 'Checking for updates...';
          setSyncProgress({ active: true, phase, downloaded: downloaded ?? 0, total: total ?? null, message });
        },
      });
      if (songs.length > 0) {
        const map = {};
        for (const song of songs) { map[song.id] = song; }
        setOfflineCache(map);
      }
      console.log(`[Sync] Manual pull: +${stats.added} updated:${stats.updated} deleted:${stats.deleted}`);
    } catch (err) {
      if (!firstError) firstError = err.message || 'Pull failed';
    }

    setSyncProgress({ active: false, phase: 'done', downloaded: 0, total: null, message: '' });
    setSyncState({ syncing: false, lastRun: Date.now(), lastError: firstError });
    syncInProgressRef.current = false;
  }, [apiBase, upsertOfflineSongSqlite, deleteOfflineSongSqlite]);

  const downloadAllSongsForOffline = useCallback(async (options = {}) => {
    const { skipConfirm = false } = options;
    if (!skipConfirm) {
      const confirmed = await ask('Re-download all songs from the server?', 'Download');
      if (!confirmed) return;
    }

    if (!navigator.onLine) {
      notify('Internet/mobile data is required for this download.', 'error');
      return;
    }

    setOfflineDownloadState({ downloading: true, downloaded: 0, total: null, lastError: '', phase: 'starting' });

    try {
      const { songs, stats } = await syncSongs(supabase, {
        force: true,
        onProgress: ({ phase, downloaded, total }) => {
          setOfflineDownloadState(prev => ({
            ...prev,
            downloaded: downloaded ?? prev.downloaded,
            total: total ?? prev.total,
            phase: phase === 'downloading' ? 'fetching' : phase,
          }));
        },
      });

      if (songs.length > 0) {
        const map = {};
        for (const song of songs) { map[song.id] = song; }
        setOfflineCache(map);
      }

      const failNote = stats.failed > 0 ? `\n\n⚠️ ${stats.failed} batch(es) had network errors — some songs may have missing lyrics. Try syncing again when connection is stable.` : '';
      setOfflineDownloadState({ downloading: false, downloaded: stats.added, total: stats.added, lastError: stats.failed > 0 ? `${stats.failed} batch(es) failed` : '', phase: 'done' });
      notify(`Downloaded ${stats.added} songs for offline access.${failNote}`, failNote ? 'info' : 'success');
    } catch (err) {
      setOfflineDownloadState(prev => ({
        ...prev,
        downloading: false,
        lastError: err.message || 'Download failed',
        phase: 'error',
      }));
      notify('Offline download failed: ' + (err.message || 'Unknown error'), 'error');
    }
  }, []);

  useEffect(() => {
    if (showProfileSetup) return;
    if (localStorage.getItem(OFFLINE_DOWNLOAD_PROMPT_KEY) === 'true') return;

    localStorage.setItem(OFFLINE_DOWNLOAD_PROMPT_KEY, 'true');
    ask('Download all songs for offline use now? This may take a few minutes.', 'Download').then(shouldDownload => {
      if (shouldDownload) downloadAllSongsForOffline({ skipConfirm: true });
    });
  }, [showProfileSetup, downloadAllSongsForOffline]);

  const probeHealth = useCallback(async (candidateHost) => {
    try {
      const res = await axios.get(`http://${candidateHost}:${cleanedServerPort}/health`, { timeout: 1600 });
      return !!res?.data?.ok;
    } catch {
      return false;
    }
  }, [cleanedServerPort]);

  const autoDetectLanServer = useCallback(async () => {
    if (autoDetectPromiseRef.current) {
      return autoDetectPromiseRef.current;
    }

    const run = (async () => {
      setAutoDetectingLan(true);

      try {
      const candidates = [];
      const addCandidate = (hostValue) => {
        const normalized = normalizeHostInput(hostValue);
        if (!isShareableOfflineHost(normalized)) return;
        if (!candidates.includes(normalized)) candidates.push(normalized);
      };

      const immediateCandidates = [
        cleanedServerHost,
        hostFromUrl(apiBase),
        hostFromUrl(effectiveWsBase)
      ];

      for (const hostValue of immediateCandidates) {
        addCandidate(hostValue);
      }

      // Fast path: try known hosts first before broader scanning.
      for (const hostValue of candidates) {
        // eslint-disable-next-line no-await-in-loop
        const ok = await probeHealth(hostValue);
        if (ok) {
          setServerHost(hostValue);
          setOfflineServerStatus({ checking: false, ok: true, message: `Auto-detected local server: ${hostValue}` });
          return hostValue;
        }
      }

      const localIps = await discoverLocalIps();
      for (const ip of localIps) addCandidate(ip);

      for (const ip of localIps) {
        const parts = ip.split('.').map(Number);
        if (parts.length !== 4) continue;

        const prefix = `${parts[0]}.${parts[1]}.${parts[2]}`;
        const preferredOctets = [
          parts[3],
          1, 2, 10, 20, 30, 35, 40, 50, 60, 80, 90, 100, 101, 120, 150, 200, 254
        ];

        for (let d = 1; d <= 5; d++) {
          preferredOctets.push(parts[3] + d, parts[3] - d);
        }

        for (const octet of preferredOctets) {
          if (octet < 1 || octet > 254) continue;
          addCandidate(`${prefix}.${octet}`);
        }
      }

      // Keep scanning bounded to avoid long waits on weak networks.
      const boundedCandidates = candidates.slice(0, 80);

      if (!boundedCandidates.length) {
        setOfflineServerStatus({ checking: false, ok: false, message: 'Could not auto-detect LAN IP. Connect to hotspot/Wi-Fi first.' });
        return '';
      }

      // Probe in parallel batches and short-circuit on first success.
      const batchSize = 16;
      for (let i = 0; i < boundedCandidates.length; i += batchSize) {
        const batch = boundedCandidates.slice(i, i + batchSize);
        const found = await Promise.any(
          batch.map(async (hostValue) => {
            const ok = await probeHealth(hostValue);
            if (!ok) throw new Error('unreachable');
            return hostValue;
          })
        ).catch(() => '');

        if (found) {
          const cleanHost = normalizeHostInput(found);
          setServerHost(cleanHost);
          setOfflineServerStatus({ checking: false, ok: true, message: `Auto-detected local server: ${cleanHost}` });
          return cleanHost;
        }
      }

      setOfflineServerStatus({ checking: false, ok: false, message: 'Auto-detect failed. Ensure backend is running on same hotspot/Wi-Fi.' });
      return '';
      } finally {
        setAutoDetectingLan(false);
      }
    })();

    autoDetectPromiseRef.current = run;
    return run.finally(() => {
      if (autoDetectPromiseRef.current === run) {
        autoDetectPromiseRef.current = null;
      }
    });
  }, [cleanedServerHost, apiBase, probeHealth]);

  const checkOfflineServer = useCallback(async () => {
    if (Capacitor.isNativePlatform()) {
      try {
        const status = await OfflinePresenter.getStatus();
        if (status?.running && status.port === Number(cleanedServerPort) && status.host && isShareableOfflineHost(status.host)) {
          const cleanHost = normalizeHostInput(status.host);
          setServerHost(cleanHost);
          setOfflineServerStatus({ checking: false, ok: true, message: `Offline server running at ${cleanHost}` });
          setNativeOfflineServer(prev => ({ ...prev, running: true, host: cleanHost }));
          return;
        }
      } catch {
        // fallback to LAN check below
      }
    }

    let hostToCheck = detectedLanHost;
    if (!hostToCheck) {
      hostToCheck = await autoDetectLanServer();
    }

    if (!hostToCheck) return;

    setOfflineServerStatus({ checking: true, ok: null, message: 'Checking local server...' });
    try {
      const res = await axios.get(`http://${hostToCheck}:${cleanedServerPort}/health`, { timeout: 2500 });
      if (res?.data?.ok) {
        setOfflineServerStatus({ checking: false, ok: true, message: 'Local offline server reachable.' });
      } else {
        setOfflineServerStatus({ checking: false, ok: false, message: 'Server responded unexpectedly.' });
      }
    } catch {
      setOfflineServerStatus({
        checking: false,
        ok: false,
        message: 'Cannot reach local server. Start backend and keep both devices on same hotspot/Wi-Fi.'
      });
    }
  }, [detectedLanHost, cleanedServerPort, autoDetectLanServer]);

  const ensureOfflineServerReady = useCallback(async (nativeOnly = false) => {
    if (Capacitor.isNativePlatform()) {
      try {
        const status = await OfflinePresenter.getStatus();
        if (status?.running && status.port === Number(cleanedServerPort) && status.host && isShareableOfflineHost(status.host)) {
          const cleanHost = normalizeHostInput(status.host);
          setServerHost(cleanHost);
          setNativeOfflineServer(prev => ({ ...prev, running: true, host: cleanHost, port: Number(cleanedServerPort) }));
          setOfflineServerStatus({ checking: false, ok: true, message: `Offline server running at ${cleanHost}` });
          return cleanHost;
        }
      } catch {
        // continue to startServer fallback
      }

      try {
        const started = await OfflinePresenter.startServer({
          port: Number(cleanedServerPort),
          room: normalizeRoomCode(roomCode)
        });
        const host = String(started?.host || '');
        const url = String(started?.url || '');
        const cleanHost = normalizeHostInput(host) || normalizeHostInput(hostFromUrl(url));
        if (cleanHost && isShareableOfflineHost(cleanHost)) {
          setServerHost(cleanHost);
          setNativeOfflineServer({
            running: true,
            host: cleanHost,
            port: Number(cleanedServerPort),
            url
          });
          setOfflineServerStatus({ checking: false, ok: true, message: `Offline server started in app: ${cleanHost}` });
          return cleanHost;
        }
      } catch (err) {
        setOfflineServerStatus({ checking: false, ok: false, message: err?.message || 'Failed to start in-app offline server.' });
      }
    }

    if (nativeOnly) return '';
    let hostToUse = detectedLanHost;
    if (!hostToUse) {
      hostToUse = await autoDetectLanServer();
    }
    if (!hostToUse) return '';

    const ok = await probeHealth(hostToUse);
    if (!ok) return '';
    return hostToUse;
  }, [detectedLanHost, autoDetectLanServer, probeHealth, cleanedServerPort, roomCode]);

  useEffect(() => {
    if (!showSettings) return;
    if (cleanedServerHost) return;
    if (autoDetectAttemptedRef.current) return;

    autoDetectAttemptedRef.current = true;
    autoDetectLanServer();
  }, [showSettings, cleanedServerHost, autoDetectLanServer]);

  useEffect(() => {
    if (!isOnline) return;
    if (!pendingSyncQueue.length) return;
    runPendingSync();
  }, [isOnline, pendingSyncQueue.length, runPendingSync]);

  useEffect(() => {
    const id = setInterval(() => {
      if (navigator.onLine && pendingQueueRef.current.length > 0) {
        runPendingSync();
      }
    }, 30000);
    return () => clearInterval(id);
  }, [runPendingSync]);

  // Online/offline detection
  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => { window.removeEventListener('online', goOnline); window.removeEventListener('offline', goOffline); };
  }, []);

  // Keep the latest room code available to WebSocket callbacks.
  useEffect(() => {
    roomCodeRef.current = roomCode;
    userNameRef.current = userName;
    deviceCodeRef.current = deviceCode;
    const socket = wsRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({
        type: 'join',
        room: roomCode,
        name: userNameRef.current || 'Anonymous',
        deviceCode: deviceCodeRef.current
      }));

      // Native offline socket routing is room-bound from URL query.
      // Reconnect when room changes so image messages go to the selected room.
      try {
        const connectedRoom = new URL(socket.url).searchParams.get('room') || '';
        if (connectedRoom && connectedRoom.toUpperCase() !== String(roomCode || '').toUpperCase()) {
          socket.close();
        }
      } catch {
        // no-op
      }
    }
  }, [roomCode, userName, deviceCode]);

  // WebSocket
  useEffect(() => {
    if (!presenterStarted || presentRoutingMode === 'offline') return;
    let isDisposed = false;

    const clearHeartbeat = () => {
      if (heartbeatIntervalRef.current) {
        clearInterval(heartbeatIntervalRef.current);
        heartbeatIntervalRef.current = null;
      }
      if (staleCheckIntervalRef.current) {
        clearInterval(staleCheckIntervalRef.current);
        staleCheckIntervalRef.current = null;
      }
    };

    const clearReconnectTimer = () => {
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    const scheduleReconnect = () => {
      if (isDisposed) return;
      if (websocketManuallyStoppedRef.current) return;
      clearReconnectTimer();
      const delay = reconnectDelayRef.current;
      reconnectTimerRef.current = setTimeout(connect, delay);
      reconnectDelayRef.current = Math.min(delay * 1.6, 10000);
    };

    const connect = () => {
      if (isDisposed) return;
      if (websocketManuallyStoppedRef.current) return;

      const existing = wsRef.current;
      if (existing && (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)) {
        return;
      }

      if (existing && existing.readyState !== WebSocket.CLOSED) {
        try { existing.close(); } catch { /* no-op */ }
      }

      let socket;
      try {
        const scopedWsUrl = buildRoomScopedWsUrl(effectiveWsBase, roomCodeRef.current);
        socket = new WebSocket(scopedWsUrl);
      } catch (err) {
        setOfflineServerStatus(prev => ({
          ...prev,
          message: `WebSocket init failed: ${err?.message || 'invalid URL'}`
        }));
        scheduleReconnect();
        return;
      }

      wsRef.current = socket;
      setWs(socket);

      socket.onopen = () => {
        if (isDisposed || socket !== wsRef.current) return;
        clearReconnectTimer();
        clearHeartbeat();
        reconnectDelayRef.current = 1500;
        lastPongAtRef.current = Date.now();

        socket.send(JSON.stringify({
          type: 'join',
          room: roomCodeRef.current,
          name: userNameRef.current || 'Anonymous',
          deviceCode: deviceCodeRef.current
        }));

        // Flush queued present action if user tapped while socket was down.
        const pending = pendingPresentRef.current;
        if (pending) {
          socket.send(JSON.stringify(pending));
          pendingPresentRef.current = null;
        }

        // App-level heartbeat for mobile/webview reliability.
        heartbeatIntervalRef.current = setInterval(() => {
          const active = wsRef.current;
          if (!active || active.readyState !== WebSocket.OPEN) return;
          active.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
        }, 20000);

        staleCheckIntervalRef.current = setInterval(() => {
          const active = wsRef.current;
          if (!active || active.readyState !== WebSocket.OPEN) return;
          // If we don't receive any pong for too long, force reconnect.
          if (Date.now() - lastPongAtRef.current > 45000) {
            try { active.close(); } catch { /* no-op */ }
          }
        }, 10000);
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'pong' || msg.type === 'status') {
            lastPongAtRef.current = Date.now();
          }
        } catch {
          // ignore non-JSON control messages
        }
      };

      socket.onclose = () => {
        clearHeartbeat();
        if (isDisposed) return;
        scheduleReconnect();
      };

      socket.onerror = () => {
        // Close and trigger reconnect via onclose.
        try { socket.close(); } catch { /* no-op */ }
      };
    };

    const ensureConnected = () => {
      if (isDisposed) return;
      if (websocketManuallyStoppedRef.current) return;
      clearReconnectTimer();
      connect();
    };
    ensureConnectedRef.current = ensureConnected;

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        ensureConnected();
      }
    };

    connect();

    // Mobile browsers/webviews may suspend timers when screen is off.
    // Re-check socket immediately when app/page becomes active again.
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', ensureConnected);
    window.addEventListener('pageshow', ensureConnected);
    window.addEventListener('online', ensureConnected);

    return () => {
      isDisposed = true;
      ensureConnectedRef.current = () => {};
      clearHeartbeat();
      clearReconnectTimer();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', ensureConnected);
      window.removeEventListener('pageshow', ensureConnected);
      window.removeEventListener('online', ensureConnected);
      if (wsRef.current) {
        try { wsRef.current.close(); } catch { /* no-op */ }
      }
      wsRef.current = null;
      setWs(null);
    };
  }, [effectiveWsBase, presenterStarted, presentRoutingMode]);

  const handleInternalBack = useCallback(() => {
    if (currentMessage()?.kind === 'success') dismissMessage();
    else if (dismissMessage()) return true;
    if (showSettings) {
      if (!settingsBackHandlerRef.current?.()) setShowSettings(false);
      return true;
    }
    if (pageBackHandlerRef.current?.()) return true;
    if (selectedSong) {
      setSelectedSong(null);
      setActiveStanza(null);
      return true;
    }
    if (showBrowser) {
      setShowBrowser(false);
      setShowHomeCards(true);
      return true;
    }
    if (showHomeCards) return false;
    if (imageRemoveMode) {
      setImageRemoveMode(false);
      return true;
    }
    if (tabTrail.current.length) setActiveTab(tabTrail.current.pop());
    else setShowHomeCards(true);
    return true;
  }, [selectedSong, showSettings, showBrowser, showHomeCards, imageRemoveMode]);

  // Keep one browser history entry while inside the controller. All back
  // inputs use the same handler, including nested pickers and editors.
  const insideApp = showSettings || !showHomeCards || !!selectedSong;
  const [backCount, setBackCount] = useState(0);
  useEffect(() => {
    if (insideApp && !history.state?.controller) history.pushState({ controller: true }, '');
    if (!insideApp && history.state?.controller) history.back();
  }, [insideApp, backCount]);

  useEffect(() => {
    const onPopState = () => {
      if (history.state?.controller || !insideApp) return;
      handleInternalBack();
      setBackCount(count => count + 1);
    };
    const onKey = event => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) {
        if (handleInternalBack()) event.preventDefault();
      }
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('keydown', onKey);
    };
  }, [handleInternalBack, insideApp]);

  useEffect(() => {
    const onCordovaBack = (event) => {
      if (handleInternalBack()) {
        event.preventDefault();
      }
    };

    document.addEventListener('backbutton', onCordovaBack, false);

    let removeBackButtonListener;
    let removeAppStateListener;

    CapacitorApp.addListener('backButton', () => {
        if (handleInternalBack()) return;

        const now = Date.now();
        if (now - lastBackPressRef.current < 2000) {
          CapacitorApp.exitApp();
          return;
        }

        lastBackPressRef.current = now;
        notify('Press back again to exit.', 'success');
    }).then(h => { removeBackButtonListener = h; }).catch(() => {});

    CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) {
        ensureConnectedRef.current();
      }
    }).then(h => { removeAppStateListener = h; }).catch(() => {});

    return () => {
      document.removeEventListener('backbutton', onCordovaBack, false);
      if (removeBackButtonListener) removeBackButtonListener.remove();
      if (removeAppStateListener) removeAppStateListener.remove();
    };
  }, [handleInternalBack]);

  const openSettingsPage = () => setShowSettings(true);
  const registerPageBack = useCallback(handler => { pageBackHandlerRef.current = handler; }, []);
  const registerSettingsBack = useCallback(handler => { settingsBackHandlerRef.current = handler; }, []);

  useEffect(() => {
    if (!selectedSong) {
      setIsEditingSong(false);
      setEditTitle('');
      setEditableStanzas([]);
      return;
    }
    setIsEditingSong(false);
    setEditTitle(selectedSong.title || '');
    setEditableStanzas(Array.isArray(selectedSong.stanzas) ? [...selectedSong.stanzas] : []);
  }, [selectedSong]);

  const updateEditableStanza = (index, value) => {
    setEditableStanzas(prev => prev.map((item, i) => (i === index ? value : item)));
  };

  const addEditableStanza = () => setEditableStanzas(prev => [...prev, '']);
  const removeEditableStanza = (index) => setEditableStanzas(prev => prev.filter((_, i) => i !== index));

  const saveEditedSongToDb = async () => {
    if (!selectedSong) return;

    const cleanTitle = editTitle.trim();
    const cleanStanzas = editableStanzas.map(s => s.trim()).filter(Boolean);

    if (!cleanTitle) {
      notify('Title is required.', 'error');
      return;
    }
    if (cleanStanzas.length === 0) {
      notify('At least one stanza is required.', 'error');
      return;
    }

    setSavingEdits(true);
    try {
      const payload = {
        title: cleanTitle,
        stanzas: cleanStanzas,
        forceUpdate: true,
        sourceUrl: selectedSong.url || null
      };
      if (selectedSong.id) payload.songId = selectedSong.id;

      const res = await axios.post(`${apiBase}/save_song`, payload);
      const persistedId = res.data.songId || selectedSong.id;

      setSelectedSong(prev => ({
        ...(prev || {}),
        id: persistedId,
        title: cleanTitle,
        stanzas: cleanStanzas,
        isCached: true
      }));

      if (persistedId) {
        const cacheEntry = { id: persistedId, title: cleanTitle, stanzas: cleanStanzas, source: 'db' };
        setOfflineCache(prev => ({
          ...prev,
          [persistedId]: cacheEntry
        }));
        upsertOfflineSongSqlite(cacheEntry);
      }

      setIsEditingSong(false);
      notify('Song saved to database.', 'success');
    } catch {
      const localId = persistLocallyAndQueue({
        title: cleanTitle,
        stanzas: cleanStanzas,
        songId: selectedSong.id || null,
        sourceUrl: selectedSong.url || null,
        forceUpdate: Boolean(selectedSong.id && !String(selectedSong.id).startsWith('local-'))
      });

      setSelectedSong(prev => ({
        ...(prev || {}),
        id: localId,
        title: cleanTitle,
        stanzas: cleanStanzas,
        isCached: true
      }));
      setIsEditingSong(false);
      notify('Saved offline. It will sync automatically when data connection is available.', 'success');
    } finally {
      setSavingEdits(false);
    }
  };

  // ---- Present / Clear ----
  const sharingReady = presenterStarted && (presentRoutingMode !== 'offline' || nativeOfflineServer.running);
  const requireSharing = useCallback(() => {
    if (sharingReady) {
      setSharingNotice(null);
      return true;
    }
    setSharingNotice({ message: startingOfflinePresent
      ? 'Presenter is starting…'
      : 'Presenter is off. Nothing is being shared.' });
    return false;
  }, [sharingReady, startingOfflinePresent]);

  const sendPresentationPayload = useCallback((payload, options = {}) => {
    if (!sharingReady) return false;
    const { allowNative = true, allowWebSocket = true } = options;

    const routeNative = allowNative && presentRoutingMode !== 'online';
    const routeWebSocket = allowWebSocket && presentRoutingMode !== 'offline';

    let sentAny = false;

    // Keep local/offline and online presentation in sync: do not make them mutually exclusive.
    if (routeNative && Capacitor.isNativePlatform() && nativeOfflineServer.running) {
      sentAny = true;
      OfflinePresenter.present({
        room: payload.room,
        // The Android offline display accepts a single text field.
        text: [payload.text, payload.reference].filter(Boolean).join('\n'),
        font: payload.font,
        fontWeight: payload.fontWeight,
        fontSize: payload.fontSize,
        imageData: payload.imageData,
        imageName: payload.imageName,
        imageSize: payload.imageSize,
        imageX: payload.imageX,
        imageY: payload.imageY,
        name: payload.name,
        deviceCode: payload.deviceCode
      }).catch(() => {
        // Keep websocket path active as fallback for reliability.
      });
    }

    if (!routeWebSocket) {
      return sentAny;
    }

    const socket = wsRef.current || ws;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(payload));
      return true;
    }

    pendingPresentRef.current = payload;
    ensureConnectedRef.current();
    return sentAny;
  }, [sharingReady, nativeOfflineServer.running, presentRoutingMode, ws]);

  const presentLyrics = async (stanzaText, stanzaIndex, options = {}) => {
    if (!requireSharing()) return;
    const payload = {
      type: 'present',
      text: stanzaText,
      room: roomCode,
      font: displayFont.fontFamily,
      fontWeight: displayFont.fontWeight,
      fontSize: displayFontSize,
      name: userNameRef.current || 'Anonymous',
      deviceCode: deviceCodeRef.current
    };

    setActiveBibleVerseKey('');
    lastFontSyncRef.current = { initialized: true, font: displayFont, size: String(displayFontSize) };
    setActiveStanza(stanzaIndex);
    setActiveImageId(null);

    // One-tap reliability: send immediately, then retry once shortly after.
    // If user taps another stanza, stale retry is ignored.
    const attemptId = ++presentAttemptRef.current;
    const sentImmediately = sendPresentationPayload(payload);
    if (!sentImmediately) {
      setTimeout(() => {
        if (presentAttemptRef.current !== attemptId) return;
        sendPresentationPayload(payload);
      }, 220);
    }

    // Auto-save web songs to DB
    if (!options.skipAutoSave && selectedSong && !selectedSong.isCached) {
      try {
        const res = await axios.post(`${apiBase}/save_song`, { title: selectedSong.title, stanzas: selectedSong.stanzas });
        const newId = res.data.songId;
        setSelectedSong(prev => ({ ...prev, isCached: true, id: newId }));
        const cacheEntry = { id: newId, title: selectedSong.title, stanzas: selectedSong.stanzas, source: 'db' };
        setOfflineCache(prev => ({ ...prev, [newId]: cacheEntry }));
        upsertOfflineSongSqlite(cacheEntry);
      } catch { /* silent */ }
    }
  };

  const sendImage = useCallback((imageItem, position) => {
    if (!imageItem?.dataUrl) return;

    lastImageViewRef.current = { size: displayImageSize, position };
    const payload = {
      type: 'present',
      imageData: imageItem.dataUrl,
      imageName: imageItem.name,
      imageSize: displayImageSize,
      imageX: position.x,
      imageY: position.y,
      room: roomCode,
      text: '',
      name: userNameRef.current || 'Anonymous',
      deviceCode: deviceCodeRef.current
    };

    const attemptId = ++presentAttemptRef.current;
    const sentImmediately = sendPresentationPayload(payload);
    if (!sentImmediately) {
      setTimeout(() => {
        if (presentAttemptRef.current !== attemptId) return;
        sendPresentationPayload(payload);
      }, 220);
    }
  }, [roomCode, displayImageSize, sendPresentationPayload]);

  const presentImage = imageItem => {
    if (!imageItem?.dataUrl || !requireSharing()) return;
    const position = activeImageId === imageItem.id ? imagePosition : { x: 0, y: 0 };
    setImagePosition(position);
    setActiveBibleVerseKey('');
    setActiveImageId(imageItem.id);
    setActiveStanza(null);

    sendImage(imageItem, position);
  };

  const removeUploadedImage = (imageId) => {
    setUploadedImages(prev => prev.filter(item => item.id !== imageId));
    if (activeImageId === imageId) clearScreen();
    if (uploadedImages.length === 1) setImageRemoveMode(false);
  };

  const handleImageUpload = async (event) => {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;

    const imageFiles = files.filter(file => String(file.type || '').startsWith('image/'));
    if (imageFiles.length === 0) {
      notify('Please select valid image files.', 'error');
      event.target.value = '';
      return;
    }

    const availableSlots = Math.max(0, 20 - uploadedImages.length);
    if (availableSlots <= 0) {
      notify('Maximum 20 images reached. Remove some images to add new ones.', 'error');
      event.target.value = '';
      return;
    }

    if (imageFiles.length > availableSlots) {
      notify(`Only ${availableSlots} more image(s) can be added (max 20 total).`, 'error');
    }

    const selected = imageFiles.slice(0, availableSlots);
    const mapped = [];
    const skipped = [];
    setImageUploadBusy(true);
    try {
      // Decode one image at a time to limit memory use on phones. A picker
      // URI may briefly be unreadable immediately after Android returns it.
      for (const file of selected) {
        let dataUrl;
        try {
          dataUrl = await optimizeImageForPresent(file);
        } catch {
          await new Promise(resolve => setTimeout(resolve, 300));
          try {
            dataUrl = await optimizeImageForPresent(file);
          } catch {
            skipped.push(file.name);
            continue;
          }
        }
        mapped.push({ id: safeUuid(), name: file.name, dataUrl });
      }
      if (mapped.length) {
        setImageRemoveMode(false);
        setUploadedImages(prev => [...prev, ...mapped].slice(0, 20));
      }
      if (skipped.length) {
        notify(`Could not read ${skipped.join(', ')}. Try selecting these files again.`, 'error');
      }
    } finally {
      event.target.value = '';
      setImageUploadBusy(false);
    }
  };

  const resetBibleSelection = useCallback(() => {
    setActiveBibleVerseKey('');
    setActiveBibleVerseText('');
    setActiveBibleReference('');
  }, []);

  const presentBibleVerse = useCallback((verseText, verseNumber, book = selectedBibleBook, chapterNumber = selectedBibleChapterIndex + 1) => {
    const cleanText = String(verseText || '').trim();
    if (!cleanText || !requireSharing()) return;

    const reference = `${book.tamil || book.english} ${chapterNumber}:${verseNumber}`;
    const payload = {
      type: 'present',
      text: bibleRefOnlyMode ? '' : cleanText,
      reference,
      refOnly: bibleRefOnlyMode,
      room: roomCode,
      font: displayFont.fontFamily,
      fontWeight: displayFont.fontWeight,
      fontSize: displayFontSize,
      name: userNameRef.current || 'Anonymous',
      deviceCode: deviceCodeRef.current
    };

    setActiveStanza(null);
    setActiveImageId(null);
    setActiveBibleVerseKey(`${book.english}-${chapterNumber}-${verseNumber}`);
    setActiveBibleVerseText(cleanText);
    setActiveBibleReference(reference);

    const attemptId = ++presentAttemptRef.current;
    const sentImmediately = sendPresentationPayload(payload);
    if (!sentImmediately) {
      setTimeout(() => {
        if (presentAttemptRef.current !== attemptId) return;
        sendPresentationPayload(payload);
      }, 220);
    }
  }, [requireSharing, selectedBibleBook, selectedBibleChapterIndex, bibleRefOnlyMode, roomCode, displayFont, displayFontSize, sendPresentationPayload]);

  const openBibleBook = useCallback(async (book, { chapterNumber = 1, verseNumber } = {}) => {
    if (!book?.english) return null;
    const request = ++bibleRequestRef.current;
    setBibleLoading(true);
    setBibleError('');
    try {
      const response = await fetch(`/bible/${encodeURIComponent(book.english)}.json`);
      if (!response.ok) throw new Error();
      const { chapters } = await response.json();
      if (request !== bibleRequestRef.current) return null;
      if (!chapters?.length) throw new Error();

      const target = chapterNumber === 'last' ? chapters.length : Number(chapterNumber);
      const index = Number.isInteger(target) && target > 0 ? Math.min(target, chapters.length) - 1 : 0;
      const chapter = chapters[index];
      if (!chapter?.verses?.length) {
        notify(`Choose a chapter from 1 to ${chapters.length} in ${book.english}.`, 'error');
        return null;
      }
      const verse = verseNumber != null
        ? chapter.verses.find((item, i) => String(item.verse || i + 1) === String(verseNumber))
        : null;
      const loaded = { ...book, chapters };
      setSelectedBibleBook(loaded);
      setSelectedBibleChapterIndex(index);
      resetBibleSelection();
      if (verse) presentBibleVerse(verse.text, verseNumber, loaded, index + 1);
      return loaded;
    } catch {
      if (request === bibleRequestRef.current) setBibleError(`Could not load ${book.english}. Try again.`);
      return null;
    } finally {
      if (request === bibleRequestRef.current) setBibleLoading(false);
    }
  }, [presentBibleVerse, resetBibleSelection]);

  const goToBibleChapter = useCallback((nextIndex) => {
    if (!selectedBibleBook) return;
    const total = Array.isArray(selectedBibleBook.chapters) ? selectedBibleBook.chapters.length : 0;
    if (!total) return;
    const bounded = Math.max(0, Math.min(total - 1, nextIndex));
    setSelectedBibleChapterIndex(bounded);
    resetBibleSelection();
  }, [selectedBibleBook, resetBibleSelection]);

  const handleBibleVerseSelect = verseNumber => {
    const chapter = selectedBibleBook?.chapters[selectedBibleChapterIndex];
    const verse = chapter?.verses.find((item, i) => String(item.verse || i + 1) === String(verseNumber));
    if (verse) presentBibleVerse(verse.text, verseNumber);
  };

  const loadBibleBooks = useCallback(() => {
    setBibleLoading(true);
    setBibleError('');

    fetch('/bible/Books.json')
      .then(response => {
        if (!response.ok) throw new Error('Failed to load book list');
        return response.json();
      })
      .then(data => {
        const mapped = Array.isArray(data)
          ? data.map((entry, index) => ({
            id: String(index + 1),
            english: String(entry?.book?.english || '').trim(),
            tamil: String(entry?.book?.tamil || '').trim()
          })).filter(item => item.english)
          : [];

        if (!mapped.length) throw new Error('No books found');
        setBibleBooks(mapped);
      })
      .catch(() => {
        setBibleError('Failed to load Bible list.');
      })
      .finally(() => {
        setBibleLoading(false);
      });
  }, []);

  useEffect(() => {
    if (showHomeCards || activeTab !== 'bible') return;
    if (!bibleBooks.length) loadBibleBooks();
    else if (!selectedBibleBook) openBibleBook(bibleBooks[0]);
  }, [showHomeCards, activeTab, bibleBooks, selectedBibleBook, loadBibleBooks, openBibleBook]);

  useEffect(() => {
    if (activeStanza === null || !selectedSong) return;

    const previous = lastFontSyncRef.current;
    const changed = !previous.initialized || previous.font !== displayFont || previous.size !== String(displayFontSize);
    lastFontSyncRef.current = { initialized: true, font: displayFont, size: String(displayFontSize) };
    if (!changed) return;

    const stanzas = isEditingSong ? editableStanzas : (selectedSong.stanzas || []);
    const activeText = stanzas[activeStanza];
    if (typeof activeText !== 'string') return;

    const payload = {
      type: 'present',
      text: activeText,
      room: roomCode,
      font: displayFont.fontFamily,
      fontWeight: displayFont.fontWeight,
      fontSize: displayFontSize,
      name: userNameRef.current || 'Anonymous',
      deviceCode: deviceCodeRef.current
    };

    sendPresentationPayload(payload);
  }, [displayFont, displayFontSize, activeStanza, selectedSong, isEditingSong, editableStanzas, roomCode, sendPresentationPayload]);

  useEffect(() => {
    if (!activeImageId) return;

    const last = lastImageViewRef.current;
    if (last?.size === displayImageSize && last.position === imagePosition) return;
    const image = uploadedImages.find(item => item.id === activeImageId);
    if (image) sendImage(image, imagePosition);
  }, [displayImageSize, imagePosition, activeImageId, uploadedImages, sendImage]);

  useEffect(() => {
    if (!activeBibleVerseKey || !activeBibleVerseText) return;

    const previous = lastBibleFontSyncRef.current;
    const settingsChanged = previous.initialized && (
      previous.font !== displayFont ||
      previous.size !== String(displayFontSize) ||
      previous.refOnly !== bibleRefOnlyMode
    );
    lastBibleFontSyncRef.current = {
      initialized: true,
      font: displayFont,
      size: String(displayFontSize),
      refOnly: bibleRefOnlyMode,
      verseKey: activeBibleVerseKey
    };
    if (!settingsChanged) return;

    const payload = {
      type: 'present',
      text: bibleRefOnlyMode ? '' : activeBibleVerseText,
      reference: activeBibleReference,
      refOnly: bibleRefOnlyMode,
      room: roomCode,
      font: displayFont.fontFamily,
      fontWeight: displayFont.fontWeight,
      fontSize: displayFontSize,
      name: userNameRef.current || 'Anonymous',
      deviceCode: deviceCodeRef.current
    };

    sendPresentationPayload(payload);
  }, [activeBibleVerseKey, activeBibleVerseText, activeBibleReference, bibleRefOnlyMode, displayFont, displayFontSize, roomCode, sendPresentationPayload]);

  const clearScreen = () => {
    ++presentAttemptRef.current;
    ++bibleRequestRef.current;
    setBibleLoading(false);
    setActiveStanza(null);
    setActiveImageId(null);
    setActiveBibleVerseKey('');
    setActiveBibleVerseText('');
    setActiveBibleReference('');

    pendingPresentRef.current = null;
    if (!sharingReady) return;
    const routeNative = presentRoutingMode !== 'online';
    const routeWebSocket = presentRoutingMode !== 'offline';

    if (routeNative && Capacitor.isNativePlatform() && nativeOfflineServer.running) {
      OfflinePresenter.clear({
        room: roomCode,
        name: userNameRef.current || 'Anonymous',
        deviceCode: deviceCodeRef.current
      }).catch(() => {});
    }

    if (!routeWebSocket) {
      return;
    }

    const socket = wsRef.current || ws;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({
        type: 'clear',
        room: roomCode,
        name: userNameRef.current || 'Anonymous',
        deviceCode: deviceCodeRef.current
      }));
    } else {
      pendingPresentRef.current = {
        type: 'clear',
        room: roomCode,
        name: userNameRef.current || 'Anonymous',
        deviceCode: deviceCodeRef.current
      };
      ensureConnectedRef.current();
    }
  };

  const handleOfflinePresentLink = async () => {
    const hostToUse = await ensureOfflineServerReady();

    if (!hostToUse) {
      notify('Could not start offline present server. Ensure hotspot/Wi-Fi is active and try again.', 'error');
      return;
    }

    const resolvedUrl = formatOfflineLink(hostToUse, cleanedServerPort, roomCode, true);
    const shortLink = formatOfflineLink(hostToUse, cleanedServerPort, roomCode, false);

    (navigator.clipboard?.writeText(resolvedUrl) ?? Promise.reject()).then(() => {
      setCopiedOfflineLink(true);
      setTimeout(() => setCopiedOfflineLink(false), 2200);
      notify([
        'Offline Present Link Ready',
        `Type this in browser: ${shortLink}`,
        `Full URL copied: ${resolvedUrl}`
      ].join('\n'));
    }).catch(() => {
      notify([
        'Offline Present Link',
        `Type this in browser: ${shortLink}`,
        `Full URL: ${resolvedUrl}`
      ].join('\n'));
    });
  };

  const handleStartOfflinePresent = async () => {
    if (startingOfflinePresent) return;
    setStartingOfflinePresent(true);
    try {
      const hostToUse = await ensureOfflineServerReady();
      if (!hostToUse) {
        setOfflineServerStatus({
          checking: false,
          ok: false,
          message: 'Cannot start offline presenter.'
        });
        notify('Offline present could not start.', 'error');
        return;
      }

      const resolvedUrl = formatOfflineLink(hostToUse, cleanedServerPort, roomCode, true);
      const shortLink = formatOfflineLink(hostToUse, cleanedServerPort, roomCode, false);
      setOfflineServerStatus({ checking: false, ok: true, message: `Offline presenting ready at ${hostToUse}` });

      const copied = await navigator.clipboard?.writeText(resolvedUrl).then(() => true).catch(() => false);
      notify([
        'Offline Present Started',
        `Open in browser: ${shortLink}`,
        `${copied ? 'Copied URL' : 'URL'}: ${resolvedUrl}`
      ].join('\n'));
    } finally {
      setStartingOfflinePresent(false);
    }
  };

  const handleStopOfflinePresent = async () => {
    if (!Capacitor.isNativePlatform()) {
      setOfflineServerStatus({ checking: false, ok: false, message: 'Stop is available on native app only.' });
      return;
    }

    try {
      await OfflinePresenter.stopServer();
      setNativeOfflineServer({ running: false, host: '', port: Number(cleanedServerPort), url: '' });
      setOfflineServerStatus({ checking: false, ok: false, message: 'Offline presenter stopped.' });
    } catch (err) {
      setOfflineServerStatus({ checking: false, ok: false, message: err?.message || 'Failed to stop offline presenter.' });
    }
  };

  const handleStopPresenterConnection = () => {
    websocketManuallyStoppedRef.current = true;
    setPresenterConnectionStopped(true);
    pendingPresentRef.current = null;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (heartbeatIntervalRef.current) {
      clearInterval(heartbeatIntervalRef.current);
      heartbeatIntervalRef.current = null;
    }
    if (staleCheckIntervalRef.current) {
      clearInterval(staleCheckIntervalRef.current);
      staleCheckIntervalRef.current = null;
    }
    const socket = wsRef.current;
    if (socket && socket.readyState !== WebSocket.CLOSED) {
      try { socket.close(); } catch { /* no-op */ }
    }
    setOfflineServerStatus(prev => ({ ...prev, message: 'Presenter connection stopped. Tap Reconnect Presenter when needed.' }));
  };

  const handleReconnectPresenterConnection = () => {
    websocketManuallyStoppedRef.current = false;
    setPresenterConnectionStopped(false);
    ensureConnectedRef.current();
    setOfflineServerStatus(prev => ({ ...prev, message: 'Presenter reconnect requested.' }));
  };

  const completeProfileSetup = () => {
    const normalized = profileNameInput.trim();
    if (!normalized) {
      notify('Please enter your name to continue.', 'error');
      return;
    }
    setUserName(normalized);
    setShowProfileSetup(false);
  };

  const openHomeCard = (tabKey) => {
    if (tabKey === 'settings') {
      openSettingsPage();
      return;
    }
    if (tabKey === 'browser') {
      openBrowserPage();
      return;
    }
    if (!showHomeCards && activeTab !== tabKey) tabTrail.current.push(activeTab);
    setActiveTab(tabKey);
    setShowHomeCards(false);
  };

  const startPresenterFromHome = async () => {
    if (startingOfflinePresent) return;
    const fromNotice = !!sharingNotice;
    setSharingNotice(null);
    setPresenterStarted(true);
    setStartingOfflinePresent(true);

    try {
      const hostToUse = await ensureOfflineServerReady(presentRoutingMode === 'offline');
      if (presentRoutingMode === 'offline' && !hostToUse) {
        setPresenterStarted(false);
        setSharingNotice({ message: 'Could not start offline. Check Wi-Fi or hotspot.' });
        return;
      }
      if (fromNotice) {
        setSharingNotice({ message: hostToUse ? 'Presenter started. Tap again to share.' : 'Online only. Tap again to share.' });
      }
      if (!hostToUse) {
        setHomeOfflineLink('');
        setOfflineServerStatus(prev => ({
          ...prev,
          ok: false,
          message: 'Offline presenter not available. Online link is still active.'
        }));
        return;
      }

      setHomeOfflineLink(formatOfflineLink(hostToUse, cleanedServerPort, roomCode, true));
    } finally {
      setStartingOfflinePresent(false);
    }
  };

  const stopPresenterFromHome = async () => {
    setPresenterStarted(false);
    setSharingNotice(null);
    pendingPresentRef.current = null;
    ++presentAttemptRef.current;
    setActiveStanza(null);
    setActiveImageId(null);
    resetBibleSelection();
    try {
      await handleStopOfflinePresent();
    } catch {
      // no-op
    }
    setHomeOfflineLink('');
  };

  // ---- Share Link ----
  const handleShareLink = () => {
    const tvUrl = onlineTvUrl;
    (navigator.clipboard?.writeText(tvUrl) ?? Promise.reject()).then(() => {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }).catch(() => notify(`Copy the TV link manually:\n${tvUrl}`, 'error'));
  };

  // ---- Browser Import ----
  const handleBrowserImportSong = async (title, stanzas, sourceUrl) => {
    let savedId = null;
    let isOffline = false;

    try {
      const res = await axios.post(`${apiBase}/save_song`, {
        title,
        stanzas,
        sourceUrl
      });
      savedId = res.data.songId;
      if (savedId) {
        const cacheEntry = { id: savedId, title, stanzas, source: 'db' };
        setOfflineCache(prev => ({ ...prev, [savedId]: cacheEntry }));
        upsertOfflineSongSqlite(cacheEntry);
      }
    } catch {
      savedId = persistLocallyAndQueue({
        title,
        stanzas,
        sourceUrl,
        songId: null,
        forceUpdate: false
      });
      isOffline = true;
    }

    setShowBrowser(false);
    setActiveStanza(null);
    setSongQueue({ results: [], index: -1 });
    setSelectedSong({
      id: savedId,
      url: sourceUrl,
      title,
      stanzas,
      isCached: true
    });
    setShowHomeCards(true);

    return { id: savedId, offline: isOffline };
  };

  const openBrowserPage = () => {
    setShowBrowser(true);
    setShowHomeCards(false);
  };

  // ---- Page Rendering ----
  const clearLocalSearchCache = async () => {
    if (!(await ask('Clear your saved song searches?', 'Clear'))) return;
    try {
      localStorage.removeItem('tabSearchState');
      setSearchReset(n => n + 1);
      notify('Saved searches cleared.', 'success');
    } catch {
      notify('Could not clear saved searches on this device.', 'error');
    }
  };

  const settingsPage = showSettings && (
    <SettingsPage
      appTextSize={appTextSize} setAppTextSize={setAppTextSize}
      displayFont={displayFont} setDisplayFont={setDisplayFont}
      displayFontSize={displayFontSize} setDisplayFontSize={setDisplayFontSize}
      displayImageSize={displayImageSize} setDisplayImageSize={setDisplayImageSize}
      centerImage={() => setImagePosition({ x: 0, y: 0 })}
      bibleRefOnlyMode={bibleRefOnlyMode} setBibleRefOnlyMode={setBibleRefOnlyMode}
      resetNetwork={() => {
        setServerHost(nativeOfflineServer.running ? nativeOfflineServer.host : '');
        setServerPort(DEFAULT_SERVER_PORT);
        setUseLanApi(false);
        setOfflineServerStatus({ checking: false, ok: null, message: '' });
      }}
      clearLocalSearchCache={clearLocalSearchCache}
      closeSettingsPage={handleInternalBack}
      registerSettingsBackHandler={registerSettingsBack}
      userName={userName}
      setUserName={value => {
        setUserName(value);
        setCustomRoom('');
      }}
      deviceCode={deviceCode}
      roomCode={roomCode}
      setRoomCode={setCustomRoom}
      keepAwake={keepAwake}
      setKeepAwake={setKeepAwake}
      copiedLink={copiedLink}
      handleShareLink={handleShareLink}
      presentRoutingMode={presentRoutingMode}
      setPresentRoutingMode={setPresentRoutingMode}
      nativeOfflineServer={nativeOfflineServer}
      offlineTvUrlSimple={offlineTvUrlSimple}
      autoDetectingLan={autoDetectingLan}
      serverHost={serverHost}
      setServerHost={setServerHost}
      serverPort={serverPort}
      setServerPort={setServerPort}
      useLanApi={useLanApi}
      setUseLanApi={setUseLanApi}
      apiBase={apiBase}
      WS_URL={effectiveWsBase}
      detectedLanHost={detectedLanHost}
      offlineTvUrl={offlineTvUrl}
      checkOfflineServer={checkOfflineServer}
      offlineServerStatus={offlineServerStatus}
      pendingSyncQueue={pendingSyncQueue}
      syncState={syncState}
      runPendingSync={runPendingSync}
      downloadAllSongsForOffline={downloadAllSongsForOffline}
      offlineDownloadState={offlineDownloadState}
      storageState={storageState}
      nativeFileStorageEnabled={nativeFileStorageEnabled}
      OFFLINE_STORAGE_FOLDER={OFFLINE_STORAGE_FOLDER}
      storageUsageSummary={storageUsageSummary}
      formatBytes={formatBytes}
      localSnapshotSavedAt={localSnapshotSavedAt}
      NATIVE_FILE_STORAGE_ENABLED_IN_BUILD={NATIVE_FILE_STORAGE_ENABLED_IN_BUILD}
      syncProgress={syncProgress}
    />
  );

  // Keep the originating screen mounted so Settings preserves its state.
  const renderPage = page => (
    <>
      <div hidden={showSettings}>{page}</div>
      {sharingNotice && !showSettings && (
        <div className="sharing-notice" role="status">
          <span>{sharingNotice.message}</span>
          {!sharingReady && !startingOfflinePresent && (
            <button className="primary-action" onClick={startPresenterFromHome}>Start sharing</button>
          )}
        </div>
      )}
      {settingsPage}
    </>
  );

  if (showBrowser) {
    return renderPage(
      <div className="app-container no-header">
        <div className="content-area browser-content-area">
          <div className="section-topbar">
            <button className="back-btn" aria-label="Back" onClick={handleInternalBack}>
              <FaArrowLeft />
            </button>
            <div className="section-title">Browser</div>
            <div className="section-actions">
              <button
                className="settings-icon-btn top-settings-btn"
                onClick={openSettingsPage}
                title="Settings"
                type="button"
              >
                <FaCog />
              </button>
            </div>
          </div>
          <BrowserPage
            registerPageBack={registerPageBack}
            apiBase={apiBase}
            onImportSong={handleBrowserImportSong}
          />
        </div>
      </div>
    );
  }

  if (selectedSong) {
    return renderPage(
      <SongPresentationPage
        displayFont={displayFont}
        selectedSong={selectedSong}
        activeStanza={activeStanza}
        isEditingSong={isEditingSong}
        editableStanzas={editableStanzas}
        setIsEditingSong={setIsEditingSong}
        setEditTitle={setEditTitle}
        setEditableStanzas={setEditableStanzas}
        editTitle={editTitle}
        addEditableStanza={addEditableStanza}
        saveEditedSongToDb={saveEditedSongToDb}
        savingEdits={savingEdits}
        setDisplayFont={setDisplayFont}
        displayFontSize={displayFontSize}
        setDisplayFontSize={setDisplayFontSize}
        presentLyrics={presentLyrics}
        updateEditableStanza={updateEditableStanza}
        removeEditableStanza={removeEditableStanza}
        clearScreen={clearScreen}
        onBack={handleInternalBack}
        registerPageBack={registerPageBack}
        songQueue={songQueue}
        onQueueNavigate={(songMetadata, newIndex) => {
          setSongQueue(q => ({ ...q, index: newIndex }));
          if (loadSongRef.current) loadSongRef.current(songMetadata, newIndex);
        }}
      />
    );
  }

  const selectedBibleChapter = selectedBibleBook?.chapters?.[selectedBibleChapterIndex] || null;
  const bibleVerses = Array.isArray(selectedBibleChapter?.verses) ? selectedBibleChapter.verses : [];
  const bibleChapterNumber = Number(selectedBibleChapter?.chapter || (selectedBibleChapterIndex + 1));

  return renderPage(
    <MainPage
      userName={userName}
      deviceCode={deviceCode}
      isOnline={isOnline}
      showHomeCards={showHomeCards}
      startingOfflinePresent={startingOfflinePresent}
      startPresenterFromHome={startPresenterFromHome}
      presenterStarted={presenterStarted}
      stopPresenterFromHome={stopPresenterFromHome}
      onlineTvUrl={onlineTvUrl}
      homeOfflineLink={homeOfflineLink.replace(/\/room\/[^/]+$/, '/room/' + roomCode)}
      openHomeCard={openHomeCard}
      openSettingsPage={openSettingsPage}
      searchReset={searchReset}
      activeTab={activeTab}
      onBack={handleInternalBack}
      imageInputRef={imageInputRef}
      imageUploadBusy={imageUploadBusy}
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
      bibleRefOnlyMode={bibleRefOnlyMode}
      setBibleRefOnlyMode={setBibleRefOnlyMode}
      displayFont={displayFont}
      setDisplayFont={setDisplayFont}
      displayFontSize={displayFontSize}
      setDisplayFontSize={setDisplayFontSize}
      apiBase={apiBase}
      sqliteEnabled={sqliteEnabled}
      offlineCache={offlineCache}
      setOfflineCache={setOfflineCache}
      upsertOfflineSongSqlite={upsertOfflineSongSqlite}
      persistLocallyAndQueue={persistLocallyAndQueue}
      setStorageState={setStorageState}
      writeLocalStorage={writeLocalStorage}
      onSongSelect={(song, results, index) => {
        if (results && index !== undefined) setSongQueue({ results, index });
        setSelectedSong(song);
      }}
      showProfileSetup={showProfileSetup}
      profileNameInput={profileNameInput}
      setProfileNameInput={setProfileNameInput}
      completeProfileSetup={completeProfileSetup}
      registerPageBack={registerPageBack}
      registerLoadSong={(fn) => { loadSongRef.current = fn; }}
    />
  );
}

export default App;
