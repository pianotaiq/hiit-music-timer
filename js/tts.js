let _current = null;

export function say(text, voice, rate = 1.0) {
  stop();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = rate;
  if (voice) u.voice = voice;
  u.onend = () => { if (_current === u) _current = null; };
  u.onerror = () => { if (_current === u) _current = null; };
  _current = u;
  speechSynthesis.speak(u);
}

export function isBusy() {
  return speechSynthesis.speaking || speechSynthesis.pending;
}

export function stop() {
  speechSynthesis.cancel();
  _current = null;
}

export async function getVoice(preferred) {
  const voices = await new Promise(resolve => {
    const v = speechSynthesis.getVoices();
    if (v.length) return resolve(v);
    speechSynthesis.onvoiceschanged = () => resolve(speechSynthesis.getVoices());
  });
  return (
    voices.find(v => v.name === preferred) ||
    voices.find(v => v.lang.startsWith('en') && v.localService) ||
    voices.find(v => v.lang.startsWith('en')) ||
    voices[0] ||
    null
  );
}
