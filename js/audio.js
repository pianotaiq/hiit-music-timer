// Two-channel AudioManager: one channel active, one for crossfade.
// masterGain controls overall volume (exercise/rest/countdown).
// gainA / gainB are used only for blending during crossfade (0→1 or 1→0).

class AudioManager {
  constructor() {
    this.ctx = null;
    this.audioA = null;
    this.audioB = null;
    this.gainA = null;
    this.gainB = null;
    this.masterGain = null;
    this.current = 'A';
    this.xfadeActive = false;
    this._xfadeTimers = [];
  }

  init() {
    if (this.ctx) return;
    this.ctx = new AudioContext();
    this.audioA = new Audio();
    this.audioB = new Audio();
    this.gainA = this.ctx.createGain();
    this.gainB = this.ctx.createGain();
    this.masterGain = this.ctx.createGain();

    this.ctx.createMediaElementSource(this.audioA).connect(this.gainA);
    this.ctx.createMediaElementSource(this.audioB).connect(this.gainB);
    this.gainA.connect(this.masterGain);
    this.gainB.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    this.gainA.gain.value = 1;
    this.gainB.gain.value = 0;
    this.masterGain.gain.value = 0;
  }

  get nowTime() { return this.ctx?.currentTime ?? 0; }

  get _curr() {
    return this.current === 'A'
      ? { audio: this.audioA, gain: this.gainA }
      : { audio: this.audioB, gain: this.gainB };
  }

  get _other() {
    return this.current === 'A'
      ? { audio: this.audioB, gain: this.gainB }
      : { audio: this.audioA, gain: this.gainA };
  }

  get position() { return this._curr.audio.currentTime; }
  get duration() { return this._curr.audio.duration || Infinity; }
  get remaining() { return Math.max(0, this.duration - this.position); }

  // getOffset: null = play from 0, or function(duration) => seconds
  async play(src, volume, getOffset = null) {
    this.init();
    this._cancelXfade();

    const { audio, gain } = this._curr;
    const { audio: otherAudio, gain: otherGain } = this._other;

    otherGain.gain.setValueAtTime(0, this.nowTime);
    otherAudio.pause();
    otherAudio.src = '';

    gain.gain.setValueAtTime(1, this.nowTime);
    this.masterGain.gain.setValueAtTime(volume, this.nowTime);

    audio.src = src;

    if (getOffset) {
      // Seek BEFORE play so Chrome doesn't start from a cached/previous position.
      // If duration is already known (blob URL reuse), seek immediately.
      // Otherwise wait for loadedmetadata, then seek and play.
      const knownDur = audio.duration;
      if (knownDur && isFinite(knownDur)) {
        audio.currentTime = Math.max(0, Math.min(getOffset(knownDur), knownDur - 1));
        try { await audio.play(); } catch (e) { console.warn('[audio] play failed:', e); return; }
      } else {
        await new Promise(resolve => {
          audio.addEventListener('loadedmetadata', () => {
            const dur = audio.duration;
            if (dur && isFinite(dur))
              audio.currentTime = Math.max(0, Math.min(getOffset(dur), dur - 1));
            resolve();
          }, { once: true });
        });
        try { await audio.play(); } catch (e) { console.warn('[audio] play failed:', e); return; }
      }
    } else {
      audio.currentTime = 0;
      try { await audio.play(); } catch (e) { console.warn('[audio] play failed:', e); return; }
    }
  }

  setVolume(vol, rampSecs = 0) {
    if (!this.masterGain) return;
    const g = this.masterGain.gain;
    const now = this.nowTime;
    if (rampSecs > 0) {
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(vol, now + rampSecs);
    } else {
      g.cancelScheduledValues(now);
      g.setValueAtTime(vol, now);
    }
  }

  // getOffset: null = play from 0, or function(duration) => seconds
  beginXfade(nextSrc, cfDur, targetVol, getOffset = null) {
    if (this.xfadeActive || !this.ctx) return;
    this.xfadeActive = true;

    const { gain: currGain } = this._curr;
    const { audio: nextAudio, gain: nextGain } = this._other;

    const now = this.nowTime;
    const rem = this.remaining;
    const cfStart = now + Math.max(0, rem - cfDur);
    const cfEnd = cfStart + cfDur;

    currGain.gain.cancelScheduledValues(cfStart);
    currGain.gain.setValueAtTime(1, cfStart);
    currGain.gain.linearRampToValueAtTime(0, cfEnd);

    nextGain.gain.cancelScheduledValues(cfStart);
    nextGain.gain.setValueAtTime(0, cfStart);
    nextGain.gain.linearRampToValueAtTime(1, cfEnd);

    nextAudio.src = nextSrc;

    // Pre-seek before crossfade starts — same rationale as play(): seek before play()
    if (getOffset) {
      const knownDur = nextAudio.duration;
      if (knownDur && isFinite(knownDur)) {
        nextAudio.currentTime = Math.max(0, Math.min(getOffset(knownDur), knownDur - 1));
      } else {
        nextAudio.addEventListener('loadedmetadata', () => {
          const dur = nextAudio.duration;
          if (dur && isFinite(dur))
            nextAudio.currentTime = Math.max(0, Math.min(getOffset(dur), dur - 1));
        }, { once: true });
      }
    }

    const startDelay = Math.max(0, (cfStart - now) * 1000);
    const t1 = setTimeout(async () => {
      try { await nextAudio.play(); } catch (e) {}

      const t2 = setTimeout(() => {
        const old = this._curr;
        old.audio.pause();
        old.gain.gain.cancelScheduledValues(this.nowTime);
        old.gain.gain.setValueAtTime(1, this.nowTime);
        this.current = this.current === 'A' ? 'B' : 'A';
        this.xfadeActive = false;
        this._xfadeTimers = [];
      }, cfDur * 1000);
      this._xfadeTimers.push(t2);
    }, startDelay);
    this._xfadeTimers.push(t1);
  }

  _cancelXfade() {
    this._xfadeTimers.forEach(clearTimeout);
    this._xfadeTimers = [];
    this.xfadeActive = false;
    if (!this.ctx) return;
    const now = this.nowTime;
    // Cancel other channel (was fading in)
    const { audio: otherAudio, gain: otherGain } = this._other;
    otherGain.gain.cancelScheduledValues(now);
    otherGain.gain.setValueAtTime(0, now);
    otherAudio.pause();
    // Cancel current channel too — may have a scheduled fade-out still pending
    const { gain: currGain } = this._curr;
    currGain.gain.cancelScheduledValues(now);
    currGain.gain.setValueAtTime(1, now);
  }

  async suspend() {
    this._curr.audio.pause();
    if (this.ctx?.state === 'running') await this.ctx.suspend();
  }

  async resume() {
    if (this.ctx?.state === 'suspended') await this.ctx.resume();
    try { await this._curr.audio.play(); } catch (e) {}
  }

  stop() {
    this._cancelXfade();
    if (this.audioA) { this.audioA.pause(); this.audioA.src = ''; }
    if (this.audioB) { this.audioB.pause(); this.audioB.src = ''; }
    if (this.masterGain) this.masterGain.gain.setValueAtTime(0, this.nowTime);
    if (this.gainA) { this.gainA.gain.cancelScheduledValues(this.nowTime); this.gainA.gain.setValueAtTime(1, this.nowTime); }
    if (this.gainB) { this.gainB.gain.cancelScheduledValues(this.nowTime); this.gainB.gain.setValueAtTime(0, this.nowTime); }
    this.current = 'A';
  }
}

export const audio = new AudioManager();
