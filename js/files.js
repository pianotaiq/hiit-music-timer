// Manages sample music (fetched, no-store cache) and user folders (IndexedDB + FSAPI).

const DB_NAME = 'hiit-timer';
const DB_VER = 1;
const AUDIO_EXTS = new Set(['mp3', 'm4a', 'aac', 'wav', 'ogg', 'flac']);

let _db = null;

async function openDB() {
  if (_db) return _db;
  _db = await new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('folders')) {
        db.createObjectStore('folders', { keyPath: 'id', autoIncrement: true });
      }
    };
    req.onsuccess = e => resolve(e.target.result);
    req.onerror = e => reject(e.target.error);
  });
  return _db;
}

function idbGet(store, key) {
  return new Promise((resolve, reject) => {
    const tx = _db.transaction(store, 'readonly');
    const req = tx.objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbGetAll(store) {
  return new Promise((resolve, reject) => {
    const tx = _db.transaction(store, 'readonly');
    const req = tx.objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(store, value) {
  return new Promise((resolve, reject) => {
    const tx = _db.transaction(store, 'readwrite');
    const req = tx.objectStore(store).put(value);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbDelete(store, key) {
  return new Promise((resolve, reject) => {
    const tx = _db.transaction(store, 'readwrite');
    const req = tx.objectStore(store).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

// ── Sample music ───────────────────────────────────────────────────────────

const _sampleBlobUrls = {};   // filename → blobURL (revoked on page unload)
let _sampleIndex = null;      // array of filenames
let _sampleEnabled = null;    // Set of enabled filenames

function _loadSampleEnabled() {
  if (_sampleEnabled) return;
  try {
    const raw = localStorage.getItem('sample-enabled');
    _sampleEnabled = raw ? new Set(JSON.parse(raw)) : null;
  } catch {
    _sampleEnabled = null;
  }
}

function saveSampleEnabled(filenames) {
  _sampleEnabled = new Set(filenames);
  localStorage.setItem('sample-enabled', JSON.stringify(filenames));
}

async function fetchSampleIndex() {
  if (_sampleIndex) return _sampleIndex;
  const resp = await fetch('sample_music/index.json');
  _sampleIndex = await resp.json();
  return _sampleIndex;
}

export async function loadSampleMusic(onProgress) {
  const index = await fetchSampleIndex();
  _loadSampleEnabled();
  if (!_sampleEnabled) _sampleEnabled = new Set(index); // all enabled by default

  let done = 0;
  await Promise.all(index.map(async filename => {
    if (!_sampleBlobUrls[filename]) {
      const resp = await fetch(`sample_music/${encodeURIComponent(filename)}`, { cache: 'no-store' });
      const blob = await resp.blob();
      _sampleBlobUrls[filename] = URL.createObjectURL(blob);
    }
    done++;
    onProgress?.(done, index.length);
  }));

  return index.map(f => ({
    name: f,
    src: _sampleBlobUrls[f],
    enabled: _sampleEnabled.has(f),
    source: 'sample',
  }));
}

export function toggleSampleTrack(name, enabled) {
  _loadSampleEnabled();
  if (!_sampleEnabled) _sampleEnabled = new Set(_sampleIndex || []);
  if (enabled) _sampleEnabled.add(name);
  else _sampleEnabled.delete(name);
  saveSampleEnabled([..._sampleEnabled]);
}

// ── User folders (IndexedDB + File System Access API) ─────────────────────

export async function initFolderDB() {
  await openDB();
  return idbGetAll('folders');
}

export async function addFolder() {
  let dirHandle;
  try {
    dirHandle = await window.showDirectoryPicker({ mode: 'read' });
  } catch (e) {
    return null; // user cancelled
  }
  const files = await _scanDir(dirHandle);
  const entry = { name: dirHandle.name, handle: dirHandle, files, restored: true };
  const id = await idbPut('folders', entry);
  return { ...entry, id };
}

export async function restoreFolder(record) {
  try {
    const perm = await record.handle.queryPermission({ mode: 'read' });
    if (perm !== 'granted') {
      const req = await record.handle.requestPermission({ mode: 'read' });
      if (req !== 'granted') return null;
    }
    const files = await _scanDir(record.handle);
    const updated = { ...record, files, restored: true };
    await idbPut('folders', updated);
    return updated;
  } catch {
    return null;
  }
}

export async function removeFolder(id) {
  await openDB();
  await idbDelete('folders', id);
}

export async function toggleFolderTrack(record, filename, enabled) {
  const files = record.files.map(f =>
    f.name === filename ? { ...f, enabled } : f
  );
  const updated = { ...record, files };
  await idbPut('folders', updated);
  return updated;
}

export async function setAllFolderTracks(record, enabled) {
  const files = record.files.map(f => ({ ...f, enabled }));
  const updated = { ...record, files };
  await idbPut('folders', updated);
  return updated;
}

async function _scanDir(dirHandle) {
  const results = [];
  for await (const [name, handle] of dirHandle.entries()) {
    if (handle.kind === 'directory') {
      const sub = await _scanDir(handle);
      results.push(...sub);
    } else {
      const ext = name.split('.').pop().toLowerCase();
      if (AUDIO_EXTS.has(ext)) {
        results.push({ name, handle, enabled: true });
      }
    }
  }
  return results.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getBlobUrl(fileRecord) {
  if (fileRecord._blobUrl) return fileRecord._blobUrl;
  const file = await fileRecord.handle.getFile();
  fileRecord._blobUrl = URL.createObjectURL(file);
  return fileRecord._blobUrl;
}
