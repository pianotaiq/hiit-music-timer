// Loads exercises.json; user overrides stored in localStorage.

const LS_KEY = 'hiit-config';

let _base = null;   // from exercises.json
let _user = null;   // from localStorage or file drop

export async function loadConfig() {
  const resp = await fetch('exercises.json');
  _base = await resp.json();
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) _user = JSON.parse(raw);
  } catch {
    _user = null;
  }
  return getConfig();
}

function getConfig() {
  if (!_base) throw new Error('Config not loaded');
  if (!_user) return _base;
  return {
    settings: { ..._base.settings, ...(_user.settings || {}) },
    exercise_sets: _user.exercise_sets || _base.exercise_sets,
  };
}

export function saveUserConfig(cfg) {
  _user = cfg;
  localStorage.setItem(LS_KEY, JSON.stringify(cfg));
}

export function loadUserConfigFromFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const parsed = JSON.parse(e.target.result);
        saveUserConfig(parsed);
        resolve(getConfig());
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

export function getSelectedSet(cfg, idx) {
  const set = cfg.exercise_sets[idx];
  return {
    ...set,
    exercise_duration: set.exercise_duration ?? cfg.settings.exercise_duration,
    rest_duration: set.rest_duration ?? cfg.settings.rest_duration,
  };
}

export function loadSelectionState() {
  try {
    return JSON.parse(localStorage.getItem('hiit-selection') || '{}');
  } catch { return {}; }
}

export function saveSelectionState(state) {
  localStorage.setItem('hiit-selection', JSON.stringify(state));
}
