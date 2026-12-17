// Brasa: synthesized sound effects (no audio files).
let AC = null, NB = null, master = null, muted = localStorage.getItem('brasa.mute') === '1';
const last = {};

export function unlock() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    master = AC.createGain(); master.gain.value = 0.5; master.connect(AC.destination);
    NB = AC.createBuffer(1, AC.sampleRate, AC.sampleRate);
    const d = NB.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch (e) { AC = null; }
}
export const isMuted = () => muted;
export function setMuted(m) { muted = m; localStorage.setItem('brasa.mute', m ? '1' : '0'); }

function ok(key, gap) {
  if (!AC || muted) return false;
  const now = AC.currentTime;
  if (key && last[key] && now - last[key] < gap) return false;
  if (key) last[key] = now;
  return true;
}
function tone(f1, f2, dur, type, vol, delay = 0) {
  const t = AC.currentTime + delay, o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.03);
}
function noise(dur, vol, freq, type = 'lowpass', delay = 0) {
  const t = AC.currentTime + delay, s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
  s.buffer = NB; f.type = type; f.frequency.value = freq;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f).connect(g).connect(master); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.03);
}

export const sfx = {
  hit(crit) { if (!ok('hit', 0.05)) return; noise(0.08, crit ? 0.35 : 0.2, crit ? 2600 : 1600, 'bandpass'); if (crit) tone(900, 300, 0.12, 'square', 0.06); },
  hurt() { if (!ok('hurt', 0.12)) return; tone(220, 110, 0.12, 'sawtooth', 0.08); },
  cast(i) { if (!ok('cast', 0.05)) return; const f = [520, 660, 440, 300][i] || 500; tone(f, f * 1.8, 0.18, 'triangle', 0.12); noise(0.15, 0.08, 3000, 'highpass'); },
  ult() { if (!ok('ult', 0.2)) return; tone(160, 640, 0.5, 'sawtooth', 0.12); tone(320, 1280, 0.5, 'triangle', 0.08, 0.05); noise(0.5, 0.12, 900); },
  boom() { if (!ok('boom', 0.1)) return; noise(0.5, 0.35, 500); tone(120, 40, 0.5, 'sine', 0.3); },
  gold() { if (!ok('gold', 0.06)) return; tone(1320, 1760, 0.08, 'square', 0.05); tone(1760, 2200, 0.1, 'square', 0.04, 0.06); },
  level() { if (!ok('lvl', 0.3)) return; [523, 659, 784, 1046].forEach((f, i) => tone(f, f, 0.16, 'triangle', 0.12, i * 0.07)); },
  kill() { if (!ok('kill', 0.3)) return; tone(392, 784, 0.25, 'square', 0.1); tone(587, 1175, 0.3, 'triangle', 0.1, 0.1); },
  death() { if (!ok('death', 0.5)) return; tone(400, 80, 0.9, 'sawtooth', 0.12); },
  buy() { if (!ok('buy', 0.1)) return; tone(880, 1320, 0.1, 'triangle', 0.1); tone(1320, 1760, 0.12, 'triangle', 0.08, 0.08); },
  error() { if (!ok('err', 0.25)) return; tone(200, 160, 0.12, 'square', 0.07); },
  recall() { if (!ok('rec', 0.5)) return; tone(300, 900, 1.2, 'sine', 0.08); },
  click() { if (!ok('click', 0.05)) return; tone(700, 500, 0.05, 'triangle', 0.06); },
  win() { if (!ok('win', 1)) return; [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, f, 0.4, 'triangle', 0.14, i * 0.12)); },
  lose() { if (!ok('lose', 1)) return; [392, 330, 262, 196].forEach((f, i) => tone(f, f * 0.98, 0.45, 'sawtooth', 0.08, i * 0.18)); },
  alert() { if (!ok('alert', 0.4)) return; tone(880, 880, 0.12, 'square', 0.08); tone(660, 660, 0.12, 'square', 0.08, 0.14); },
};
