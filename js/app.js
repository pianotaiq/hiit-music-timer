import * as tts from './tts.js';
import { audio } from './audio.js';
import {
  loadSampleMusic, initFolderDB, addFolder, restoreFolder,
  removeFolder, toggleSampleTrack, toggleFolderTrack, setAllFolderTracks,
  getBlobUrl,
} from './files.js';
import {
  loadConfig, getSelectedSet, loadSelectionState, saveSelectionState,
  loadUserConfigFromFile, saveUserConfig,
} from './config.js';

// ── DOM refs ──────────────────────────────────────────────────────────────
const elApp       = document.getElementById('app');
const elIdle      = document.getElementById('screen-idle');
const elWorkout   = document.getElementById('screen-workout');
const elComplete  = document.getElementById('screen-complete');
const elCounter   = document.getElementById('workout-counter');
const elName      = document.getElementById('workout-name');
const elLabel     = document.getElementById('workout-label');
const elTime      = document.getElementById('workout-time');
const elFill      = document.getElementById('progress-fill');
const elProgWrap  = document.getElementById('progress-container');
const elSetSelect = document.getElementById('select-set');
const elSetDetail = document.getElementById('set-detail');
const elMusicSrc  = document.getElementById('music-sources');
const elBtnStart  = document.getElementById('btn-start');
const elBtnPause  = document.getElementById('btn-pause');
const elBtnStop   = document.getElementById('btn-stop');
const elBtnAgain  = document.getElementById('btn-again');
const elBtnAddFolder   = document.getElementById('btn-add-folder');
const elBtnSettings      = document.getElementById('btn-settings');
const elModalSettings    = document.getElementById('modal-settings');
const elBtnCloseSettings = document.getElementById('btn-close-settings');
const elOrbs             = document.getElementById('orbs');

// ── State ─────────────────────────────────────────────────────────────────
let state = 'LOADING';
let stateStart = 0;       // audioCtx.currentTime when state entered
let exIdx = 0;
let cdFired = new Set();
let pausedFrom = 'IDLE';
let restPhase = 'done';   // 'said_rest' | 'waiting' | 'said_next' | 'done'
let restNextT = 0;        // wall-clock ms for next rest action
let xfadeStarted = false;

let cfg = null;
let eset = null;          // current exercise set (with merged durations)
let exercises = [];
let voice = null;

let sampleTracks = [];    // { name, src, enabled, source:'sample' }
let folderRecords = [];   // from IndexedDB
let pool = [];            // { src, name } — filtered enabled tracks
let shuffleQueue = [];    // shuffled copy of pool, consumed in order
let shufflePos = 0;
let playerPos  = 0;       // sequential index for player mode
const sectionCollapsed = new Map(); // section key → boolean

// ── Helpers ───────────────────────────────────────────────────────────────
function enter(s) {
  state = s;
  stateStart = audio.nowTime;
  cdFired = new Set();
  xfadeStarted = false;
}

function say(text) {
  tts.say(text, voice, cfg.settings.tts_rate);
}

function _buildShuffleQueue(excludeSrc = '') {
  // Fisher-Yates shuffle
  const arr = [...pool];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  // Avoid starting the new queue with the track just played
  if (arr.length > 1 && arr[0].src === excludeSrc) {
    arr.push(arr.shift());
  }
  shuffleQueue = arr;
  shufflePos = 0;
}

function pickTrack(excludeSrc = '') {
  if (pool.length === 0) return null;
  // Rebuild queue when exhausted or pool changed
  if (shufflePos >= shuffleQueue.length) {
    _buildShuffleQueue(excludeSrc);
  }
  // Skip the currently playing track if it's next in queue
  if (shuffleQueue[shufflePos]?.src === excludeSrc && shuffleQueue.length > 1) {
    shufflePos++;
    if (shufflePos >= shuffleQueue.length) _buildShuffleQueue(excludeSrc);
  }
  return shuffleQueue[shufflePos++] ?? null;
}

function buildPool() {
  pool = [];
  sampleTracks.filter(t => t.enabled).forEach(t => pool.push({ src: t.src, name: t.name }));
  folderRecords.forEach(rec => {
    if (rec.restored !== false) {
      rec.files.filter(f => f.enabled !== false).forEach(f => {
        if (f._blobUrl) pool.push({ src: f._blobUrl, name: f.name });
      });
    }
  });
  shuffleQueue = [];
  shufflePos   = 0;
  playerPos    = 0;
}

function elapsed() { return audio.nowTime - stateStart; }
function musicMode() { return cfg.settings.music_mode ?? 'random'; }

// ── Music helpers ──────────────────────────────────────────────────────────

// Start-position function for random mode: 5s to (duration - ex - rest)
function randomOffset() {
  return dur => {
    const lo = 5;
    const hi = dur - (eset.exercise_duration + eset.rest_duration);
    if (hi <= lo) return 0;
    return Math.random() * (hi - lo) + lo;
  };
}

// Pick next track for player mode (sequential, wraps)
function pickPlayerTrack() {
  if (pool.length === 0) return null;
  const track = pool[playerPos % pool.length];
  playerPos = (playerPos + 1) % pool.length;
  return track;
}

function playNext(volume) {
  const track = musicMode() === 'player' ? pickPlayerTrack() : pickTrack();
  if (!track) return;
  audio.play(track.src, volume, musicMode() === 'random' ? randomOffset() : null);
}

function startXfade() {
  const cfDur = cfg.settings.crossfade_duration;
  const vol   = cfg.settings.volume_exercise;
  const track = musicMode() === 'player'
    ? pickPlayerTrack()
    : pickTrack(audio._curr.audio.src);
  if (!track) return;
  audio.beginXfade(track.src, cfDur, vol,
    musicMode() === 'random' ? randomOffset() : null);
}

// Hard-switch to a new random track at EXERCISE start (immediate, not scheduled)
function switchExerciseTrack() {
  const track = pickTrack(audio._curr.audio.src);
  if (!track) return;
  audio.play(track.src, cfg.settings.volume_exercise, randomOffset());
  // xfadeStarted stays false so the update loop can still trigger crossfade at track-end
}

// ── State transitions ─────────────────────────────────────────────────────
function goAnnounce() {
  enter('ANNOUNCING');
  const ex = exercises[exIdx];
  say(`Number ${ex.number}. ${ex.name}`);
}

function goCountdownEx() {
  enter('COUNTDOWN_EX');
  if (!audio._curr.audio.src) playNext(cfg.settings.volume_countdown);
  else audio.setVolume(cfg.settings.volume_countdown);
}

function goExercise() {
  enter('EXERCISE');  // resets xfadeStarted = false
  audio.setVolume(cfg.settings.volume_exercise);
  say('Exercise!');
  if (musicMode() === 'random') switchExerciseTrack();
}

function goRest() {
  const nextIdx = exIdx + 1;
  if (nextIdx >= exercises.length) {
    enter('COMPLETE');
    audio.stop();
    say('Workout complete! Great job!');
    showScreen('complete');
    return;
  }
  enter('REST');
  restPhase = 'said_rest';
  restNextT = 0;
  audio.setVolume(cfg.settings.volume_countdown);
  say('REST!!');
}

function goNext() {
  exIdx++;
  if (exIdx >= exercises.length) {
    enter('COMPLETE');
    audio.stop();
    say('Workout complete! Great job!');
    showScreen('complete');
    return;
  }
  audio._cancelXfade?.();
  audio.setVolume(cfg.settings.volume_exercise);
  goExercise();
}

// ── Update loop ───────────────────────────────────────────────────────────
function cdWords(words, onDone) {
  const el = elapsed();
  words.forEach((w, i) => {
    if (!cdFired.has(i) && el >= i) { say(w); cdFired.add(i); }
  });
  if (!cdFired.has(words.length) && el >= words.length) {
    cdFired.add(words.length);
    onDone();
  }
}

function phaseCountdown(dur, onDone) {
  const el = elapsed();
  const cdStart = dur - cfg.settings.countdown_duration;
  const offset = el - cdStart;

  if (offset >= 0) {
    if (!cdFired.has(99)) {
      audio.setVolume(cfg.settings.volume_countdown);
      cdFired.add(99);
    }
    ['Three', 'Two', 'One'].forEach((w, i) => {
      if (!cdFired.has(i) && offset >= i) { say(w); cdFired.add(i); }
    });
  }

  if (el >= dur) onDone();
}

function updateRest() {
  const el = elapsed();
  const cdStart = eset.rest_duration - cfg.settings.countdown_duration;

  if (restPhase === 'said_rest' && !tts.isBusy()) {
    restNextT = Date.now() + 500;
    restPhase = 'waiting';
  } else if (restPhase === 'waiting' && Date.now() >= restNextT) {
    audio.setVolume(cfg.settings.volume_countdown);
    const ex = exercises[exIdx + 1];
    say(`Next, Number ${ex.number}. ${ex.name}`);
    restPhase = 'said_next';
  } else if (restPhase === 'said_next' && !tts.isBusy()) {
    restPhase = 'done';
    if (el < cdStart) audio.setVolume(cfg.settings.volume_rest);
  }

  phaseCountdown(eset.rest_duration, goNext);
}

function update() {
  if (['IDLE', 'PAUSED', 'COMPLETE', 'LOADING'].includes(state)) return;

  if (state === 'ANNOUNCING') {
    if (!tts.isBusy()) goCountdownEx();
  } else if (state === 'COUNTDOWN_EX') {
    cdWords(['Three', 'Two', 'One'], goExercise);
  } else if (state === 'EXERCISE') {
    if (!xfadeStarted) {
      const rem = audio.remaining;
      if (audio._curr.audio.ended) {
        // Track ended before crossfade could start — play next immediately
        xfadeStarted = true;
        playNext(cfg.settings.volume_exercise);
      } else if (isFinite(rem) && rem <= cfg.settings.crossfade_duration + 0.5) {
        xfadeStarted = true;
        startXfade();
      }
    }
    phaseCountdown(eset.exercise_duration, goRest);
  } else if (state === 'REST') {
    // Restart music if track ended during REST (short track + short exercise)
    if (audio._curr.audio.ended && !audio.xfadeActive) {
      playNext(cfg.settings.volume_rest);
    }
    updateRest();
  }
}

// ── Render ────────────────────────────────────────────────────────────────
let lastDisplaySec = -1;

function render() {
  const s = state;

  // App-level state class + countdown flash
  const el = elapsed();
  const dur = s === 'EXERCISE' ? eset?.exercise_duration : s === 'REST' ? eset?.rest_duration : 0;
  const inCountdown = (s === 'EXERCISE' || s === 'REST') &&
    dur > 0 && el >= dur - cfg?.settings.countdown_duration;

  elApp.className = `state-${s.toLowerCase()}${inCountdown ? ' countdown' : ''}`;

  if (s === 'EXERCISE' || s === 'REST') {
    const progress = Math.min(1, el / dur);
    elFill.style.width = `${progress * 100}%`;

    const rem = Math.max(0, Math.ceil(dur - el));
    if (rem !== lastDisplaySec) {
      lastDisplaySec = rem;
      elTime.textContent = rem;
    }

    const ex = exercises[exIdx];
    const total = exercises.length;

    if (s === 'EXERCISE') {
      elCounter.textContent = `#${ex.number} / ${total}`;
      elName.textContent = ex.name;
      elLabel.textContent = 'EXERCISE';
    } else {
      const next = exercises[exIdx + 1];
      elCounter.textContent = `#${next.number} / ${total}`;
      elName.textContent = next.name;
      elLabel.textContent = 'REST';
    }
  } else if (s === 'ANNOUNCING') {
    const ex = exercises[exIdx];
    elCounter.textContent = `#${ex.number} / ${exercises.length}`;
    elName.textContent = ex.name;
    elLabel.textContent = 'GET READY';
    elTime.textContent = '...';
    elFill.style.width = '0%';
  } else if (s === 'COUNTDOWN_EX') {
    const ex = exercises[exIdx];
    elCounter.textContent = `#${ex.number} / ${exercises.length}`;
    elName.textContent = ex.name;
    elLabel.textContent = 'STARTING';
    const rem = Math.max(0, Math.ceil(cfg.settings.countdown_duration - el));
    elTime.textContent = rem > 0 ? rem : 'GO!';
    elFill.style.width = `${Math.min(1, el / cfg.settings.countdown_duration) * 100}%`;
  }
}

// ── RAF loop ──────────────────────────────────────────────────────────────
function tick() {
  update();
  render();
  requestAnimationFrame(tick);
}

// ── Screens ───────────────────────────────────────────────────────────────
function showScreen(name) {
  elIdle.classList.toggle('hidden', name !== 'idle');
  elWorkout.classList.toggle('hidden', name !== 'workout');
  elComplete.classList.toggle('hidden', name !== 'complete');
}

// ── Music card UI ─────────────────────────────────────────────────────────

function makeCollapseToggle(key, section) {
  const btn = document.createElement('button');
  btn.className = 'btn-collapse';
  const update = () => {
    const collapsed = sectionCollapsed.get(key) ?? true;  // collapsed by default
    btn.textContent = collapsed ? '▶' : '▼';
    section.classList.toggle('collapsed', collapsed);
  };
  update();
  btn.addEventListener('click', () => {
    sectionCollapsed.set(key, !(sectionCollapsed.get(key) ?? false));
    update();
  });
  return btn;
}

function makeAlbumCb(trackCbsRef, onBatchChange) {
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.className = 'album-cb';

  const refresh = () => {
    const cbs = trackCbsRef();
    const n = cbs.filter(c => c.checked).length;
    const total = cbs.length;
    cb.indeterminate = n > 0 && n < total;
    cb.checked = total > 0 && n === total;
  };

  cb.addEventListener('change', async () => {
    cb.indeterminate = false;
    const enabled = cb.checked;
    trackCbsRef().forEach(c => { c.checked = enabled; });
    await onBatchChange(enabled);
    refresh();
  });

  return { cb, refresh };
}

function makeTrackRow(name, isEnabled, onChange) {
  const row = document.createElement('label');
  row.className = 'track-row';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = isEnabled;
  cb.addEventListener('change', () => onChange(cb.checked));
  const span = document.createElement('span');
  span.textContent = name.replace(/\.\w+$/, '');
  row.append(cb, span);
  return row;
}

function renderMusicSources() {
  elMusicSrc.innerHTML = '';

  // ── Sample Music ────────────────────────────────────────────────────────
  const sampleSection = document.createElement('div');
  sampleSection.className = 'music-section';

  const trackCbs = [];
  sampleTracks.forEach(t => {
    const row = makeTrackRow(t.name, t.enabled, checked => {
      t.enabled = checked;
      toggleSampleTrack(t.name, checked);
      buildPool();
      refreshSampleAlbumCb();
    });
    trackCbs.push(row.querySelector('input'));
    sampleSection.appendChild(row);
  });

  const { cb: sampleAlbumCb, refresh: refreshSampleAlbumCb } = makeAlbumCb(
    () => trackCbs,
    async enabled => {
      sampleTracks.forEach(t => { t.enabled = enabled; toggleSampleTrack(t.name, enabled); });
      buildPool();
    }
  );
  refreshSampleAlbumCb();

  const sampleHeader = document.createElement('div');
  sampleHeader.className = 'music-section-header';
  const sampleLeft = document.createElement('div');
  sampleLeft.className = 'album-left';
  const sampleLabel = document.createElement('label');
  sampleLabel.className = 'album-label';
  sampleLabel.append(sampleAlbumCb, document.createTextNode('🎵 Sample Music'));
  sampleLeft.append(makeCollapseToggle('sample', sampleSection), sampleLabel);
  sampleHeader.appendChild(sampleLeft);
  sampleSection.insertBefore(sampleHeader, sampleSection.firstChild);

  elMusicSrc.appendChild(sampleSection);

  // ── User folders ────────────────────────────────────────────────────────
  folderRecords.forEach(rec => {
    const section = document.createElement('div');
    section.className = 'music-section';

    const header = document.createElement('div');
    header.className = 'music-section-header';

    const removeBtn = document.createElement('button');
    removeBtn.className = 'btn-folder-remove';
    removeBtn.title = 'Remove folder';
    removeBtn.textContent = '✕';
    removeBtn.addEventListener('click', async () => {
      if (!confirm(`Remove "${rec.name}" from the music list?`)) return;
      await removeFolder(rec.id);
      folderRecords = folderRecords.filter(r => r.id !== rec.id);
      buildPool();
      renderMusicSources();
    });

    if (rec.restored) {
      const folderTrackCbs = [];
      rec.files.forEach(f => {
        const row = makeTrackRow(f.name, f.enabled !== false, async checked => {
          const updated = await toggleFolderTrack(rec, f.name, checked);
          const idx = folderRecords.findIndex(r => r.id === rec.id);
          if (idx >= 0) { folderRecords[idx] = updated; rec = updated; }
          buildPool();
          refreshFolderAlbumCb();
        });
        folderTrackCbs.push(row.querySelector('input'));
        section.appendChild(row);
      });

      const { cb: folderAlbumCb, refresh: refreshFolderAlbumCb } = makeAlbumCb(
        () => folderTrackCbs,
        async enabled => {
          const updated = await setAllFolderTracks(rec, enabled);
          const idx = folderRecords.findIndex(r => r.id === rec.id);
          if (idx >= 0) { folderRecords[idx] = updated; rec = updated; }
          buildPool();
        }
      );
      refreshFolderAlbumCb();

      const folderLeft = document.createElement('div');
      folderLeft.className = 'album-left';
      const folderLabel = document.createElement('label');
      folderLabel.className = 'album-label';
      folderLabel.append(folderAlbumCb, document.createTextNode(`📁 ${rec.name}`));
      folderLeft.append(makeCollapseToggle(`folder-${rec.id}`, section), folderLabel);
      header.append(folderLeft, removeBtn);
    } else {
      const restoreBtn = document.createElement('button');
      restoreBtn.className = 'btn-restore';
      restoreBtn.textContent = `↺ Restore "${rec.name}"`;
      restoreBtn.addEventListener('click', async () => {
        const updated = await restoreFolder(rec);
        if (updated) {
          const idx = folderRecords.findIndex(r => r.id === rec.id);
          if (idx >= 0) {
            folderRecords[idx] = updated;
            await Promise.all(updated.files.filter(f => f.enabled !== false).map(f => getBlobUrl(f)));
            buildPool();
            renderMusicSources();
          }
        }
      });
      header.append(restoreBtn, removeBtn);
    }

    section.insertBefore(header, section.firstChild);
    elMusicSrc.appendChild(section);
  });

  // Scroll indicator — absolute overlay fixed to card, listens on #music-sources
  const hint = document.getElementById('music-scroll-hint');
  hint.textContent = '↓ more';

  const updateHint = () => {
    const el = elMusicSrc;
    const scrollable = el.scrollHeight > el.clientHeight + 4;
    const atBottom   = el.scrollTop + el.clientHeight >= el.scrollHeight - 4;
    hint.style.opacity = (scrollable && !atBottom) ? '1' : '0';
  };
  if (elMusicSrc._scrollHandler) elMusicSrc.removeEventListener('scroll', elMusicSrc._scrollHandler);
  elMusicSrc._scrollHandler = updateHint;
  elMusicSrc.addEventListener('scroll', updateHint);
  requestAnimationFrame(updateHint);
}

function renderSetSelector() {
  elSetSelect.innerHTML = '';
  cfg.exercise_sets.forEach((s, i) => {
    const opt = document.createElement('option');
    opt.value = i;
    opt.textContent = s.name;
    elSetSelect.appendChild(opt);
  });
  const saved = loadSelectionState();
  const idx = Math.min(saved.setIdx ?? 0, cfg.exercise_sets.length - 1);
  elSetSelect.value = idx;
  applySetSelection(idx);
}

function applySetSelection(idx) {
  eset = getSelectedSet(cfg, idx);
  exercises = eset.exercises.map((name, i) => ({ number: i + 1, name }));
  elSetDetail.textContent = `${exercises.length} exercises · ${eset.exercise_duration}s / ${eset.rest_duration}s`;
  saveSelectionState({ setIdx: idx });
}

// ── Init ──────────────────────────────────────────────────────────────────
async function init() {
  // Create orbs for REST animation
  for (let i = 0; i < 8; i++) {
    const orb = document.createElement('div');
    orb.className = 'orb';
    elOrbs.appendChild(orb);
  }

  // Load config
  cfg = await loadConfig();
  voice = await tts.getVoice(cfg.settings.tts_voice);

  renderSetSelector();

  // Load sample music (with no-store fetch)
  elBtnStart.disabled = true;
  elBtnStart.textContent = 'Loading...';
  try {
    sampleTracks = await loadSampleMusic((done, total) => {
      elBtnStart.textContent = `Loading ${done}/${total}...`;
    });
  } catch (e) {
    console.warn('[init] sample load failed:', e);
    sampleTracks = [];
  }

  // Load saved user folders
  try {
    // restored is session-only — reset on each load so Restore button always appears
    folderRecords = (await initFolderDB()).map(r => ({ ...r, restored: false }));
  } catch (e) {
    folderRecords = [];
  }

  buildPool();
  renderMusicSources();

  elBtnStart.disabled = false;
  elBtnStart.textContent = 'START';
  state = 'IDLE';
  showScreen('idle');

  requestAnimationFrame(tick);
}

// ── Event listeners ───────────────────────────────────────────────────────
elBtnStart.addEventListener('click', () => {
  if (state !== 'IDLE') return;
  audio.init();
  exIdx = 0;
  shuffleQueue = [];
  shufflePos   = 0;
  playerPos    = 0;
  enter('ANNOUNCING');
  goAnnounce();
  showScreen('workout');
});

elBtnPause.addEventListener('click', () => {
  if (state === 'PAUSED') {
    // AudioContext was suspended — currentTime hasn't advanced, so stateStart is still valid.
    state = pausedFrom;
    audio.resume();
    elBtnPause.textContent = 'Pause';
  } else if (!['IDLE', 'COMPLETE', 'LOADING'].includes(state)) {
    pausedFrom = state;
    state = 'PAUSED';
    tts.stop();
    audio.suspend();
    elBtnPause.textContent = 'Resume';
  }
});

elBtnStop.addEventListener('click', () => {
  tts.stop();
  audio.stop();
  state = 'IDLE';
  exIdx = 0;
  elBtnPause.textContent = 'Pause';
  showScreen('idle');
});

elBtnAgain.addEventListener('click', () => {
  tts.stop();
  audio.stop();
  state = 'IDLE';
  exIdx = 0;
  showScreen('idle');
});

elSetSelect.addEventListener('change', e => applySetSelection(+e.target.value));

elBtnAddFolder.addEventListener('click', async () => {
  const rec = await addFolder();
  if (!rec) return;
  // Pre-generate blob URLs for enabled files
  await Promise.all(rec.files.filter(f => f.enabled !== false).map(f => getBlobUrl(f)));
  folderRecords.push(rec);
  buildPool();
  renderMusicSources();
});

// Progress bar seek
elProgWrap.addEventListener('click', e => {
  if (!['EXERCISE', 'REST'].includes(state)) return;
  const rect = elProgWrap.getBoundingClientRect();
  const progress = (e.clientX - rect.left) / rect.width;
  const dur = state === 'EXERCISE' ? eset.exercise_duration : eset.rest_duration;
  stateStart = audio.nowTime - progress * dur;
  cdFired = new Set();
  if (state === 'REST') { restPhase = 'done'; }
});

// Settings modal
elBtnSettings.addEventListener('click', () => {
  renderExerciseEditor();
  elModalSettings.classList.remove('hidden');
});
elBtnCloseSettings.addEventListener('click', () => elModalSettings.classList.add('hidden'));
elModalSettings.addEventListener('click', e => {
  if (e.target === elModalSettings) elModalSettings.classList.add('hidden');
});

// (exercises.json file loading is handled inside renderExerciseEditor)

// ── Exercise editor ───────────────────────────────────────────────────────

function _saveEditorConfig() {
  saveUserConfig({ settings: cfg.settings, exercise_sets: cfg.exercise_sets });
}

function _saveAndRefresh() {
  _saveEditorConfig();
  renderExerciseEditor();
  renderSetSelector();   // rebuilds dropdown and calls applySetSelection internally
}

function _renderExRow(set, si, ex, ei) {
  const row = document.createElement('div');
  row.className = 'ex-row';

  const num = document.createElement('span');
  num.className = 'ex-num';
  num.textContent = `${ei + 1}.`;

  const input = document.createElement('input');
  input.type = 'text';
  input.value = ex;
  input.className = 'editor-input ex-name-input';
  input.addEventListener('change', () => {
    cfg.exercise_sets[si].exercises[ei] = input.value.trim() || ex;
    _saveEditorConfig();
    renderSetSelector();
  });

  const upBtn = document.createElement('button');
  upBtn.className = 'btn-move';
  upBtn.textContent = '▲';
  upBtn.disabled = ei === 0;
  upBtn.addEventListener('click', () => {
    const exs = cfg.exercise_sets[si].exercises;
    const tmp = exs[ei - 1]; exs[ei - 1] = exs[ei]; exs[ei] = tmp;
    _saveAndRefresh();
  });

  const downBtn = document.createElement('button');
  downBtn.className = 'btn-move';
  downBtn.textContent = '▼';
  downBtn.disabled = ei === set.exercises.length - 1;
  downBtn.addEventListener('click', () => {
    const exs = cfg.exercise_sets[si].exercises;
    const tmp = exs[ei + 1]; exs[ei + 1] = exs[ei]; exs[ei] = tmp;
    _saveAndRefresh();
  });

  const delBtn = document.createElement('button');
  delBtn.className = 'btn-folder-remove';
  delBtn.title = 'Remove exercise';
  delBtn.textContent = '✕';
  delBtn.addEventListener('click', () => {
    if (set.exercises.length <= 1) { alert('At least one exercise is required.'); return; }
    cfg.exercise_sets[si].exercises.splice(ei, 1);
    _saveAndRefresh();
  });

  row.append(num, input, upBtn, downBtn, delBtn);
  return row;
}

function _renderSetEditor(set, si) {
  const div = document.createElement('div');
  div.className = 'set-editor';

  // Name + delete
  const hdr = document.createElement('div');
  hdr.className = 'set-editor-header';

  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.value = set.name;
  nameInput.className = 'editor-input set-name-input';
  nameInput.placeholder = 'Set name';
  nameInput.addEventListener('change', () => {
    cfg.exercise_sets[si].name = nameInput.value.trim() || 'Set';
    _saveEditorConfig();
    renderSetSelector();
  });

  const delSetBtn = document.createElement('button');
  delSetBtn.className = 'btn-text btn-danger';
  delSetBtn.textContent = 'Delete Set';
  delSetBtn.style.fontSize = '0.8rem';
  delSetBtn.addEventListener('click', () => {
    if (cfg.exercise_sets.length <= 1) { alert('At least one set is required.'); return; }
    if (!confirm(`Delete "${set.name}"?`)) return;
    cfg.exercise_sets.splice(si, 1);
    _saveAndRefresh();
    renderSetSelector();
  });

  hdr.append(nameInput, delSetBtn);

  // Durations
  const durRow = document.createElement('div');
  durRow.className = 'set-dur-row';

  function durField(label, key, min, max, defaultVal) {
    const lbl = document.createElement('span');
    lbl.textContent = label;
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.min = min; inp.max = max;
    inp.value = set[key] ?? defaultVal;
    inp.className = 'editor-input dur-input';
    inp.addEventListener('change', () => {
      const v = Math.max(+min, Math.min(+max, +inp.value || +min));
      inp.value = v;
      cfg.exercise_sets[si][key] = v;
      _saveEditorConfig();
      renderSetSelector();
    });
    const sfx = document.createElement('span');
    sfx.textContent = 's';
    return [lbl, inp, sfx];
  }

  durRow.append(
    ...durField('Exercise:', 'exercise_duration', 5, 300, cfg.settings.exercise_duration),
    ...durField('  Rest:', 'rest_duration', 0, 300, cfg.settings.rest_duration),
  );

  // Exercise list
  const exList = document.createElement('div');
  exList.className = 'ex-list';
  set.exercises.forEach((ex, ei) => exList.appendChild(_renderExRow(set, si, ex, ei)));

  const addExBtn = document.createElement('button');
  addExBtn.className = 'btn-text';
  addExBtn.textContent = '+ Add Exercise';
  addExBtn.addEventListener('click', () => {
    cfg.exercise_sets[si].exercises.push('New Exercise');
    _saveAndRefresh();
  });

  div.append(hdr, durRow, exList, addExBtn);
  return div;
}

function renderExerciseEditor() {
  const container = document.getElementById('tab-exercises');
  const modalContent = document.querySelector('.modal-content');
  const savedScroll = modalContent?.scrollTop ?? 0;

  container.innerHTML = '';

  // Add Set
  const topBar = document.createElement('div');
  topBar.className = 'editor-topbar';
  const addSetBtn = document.createElement('button');
  addSetBtn.className = 'btn-secondary';
  addSetBtn.textContent = '+ New Set';
  addSetBtn.addEventListener('click', () => {
    cfg.exercise_sets.push({
      name: 'New Set',
      exercise_duration: cfg.settings.exercise_duration,
      rest_duration: cfg.settings.rest_duration,
      exercises: ['New Exercise'],
    });
    _saveAndRefresh();
    renderSetSelector();
  });
  topBar.appendChild(addSetBtn);
  container.appendChild(topBar);

  cfg.exercise_sets.forEach((set, si) => container.appendChild(_renderSetEditor(set, si)));

  // File import
  const sep = document.createElement('div');
  sep.className = 'editor-sep';
  const fileBtn = document.createElement('button');
  fileBtn.className = 'btn-secondary';
  fileBtn.textContent = 'Load exercises.json';
  const fileInput = document.createElement('input');
  fileInput.type = 'file'; fileInput.accept = '.json'; fileInput.style.display = 'none';
  fileInput.addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      cfg = await loadUserConfigFromFile(file);
      renderSetSelector();
      renderExerciseEditor();
    } catch { alert('Invalid JSON file.'); }
    e.target.value = '';
  });
  fileBtn.addEventListener('click', () => fileInput.click());
  sep.append(fileBtn, fileInput);
  container.appendChild(sep);

  // Restore scroll position after re-render
  requestAnimationFrame(() => {
    if (modalContent) modalContent.scrollTop = savedScroll;
  });
}


// ── Boot ──────────────────────────────────────────────────────────────────
init().catch(console.error);
