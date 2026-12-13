// Layered synthesized engine. Four oscillators plus exhaust noise feed a
// low-pass and a compressor, so the car is loud without clipping.

const VOICES = {
  v12: { base: 70, span: 252, harm: 2.01, sub: 0.5, exhaust: 0.95, bright: 3400 },
  v10: { base: 64, span: 232, harm: 2.01, sub: 0.5, exhaust: 0.9, bright: 3200 },
  v8: { base: 52, span: 190, harm: 1.5, sub: 0.5, exhaust: 1.15, bright: 2450 },
  flat6: { base: 61, span: 214, harm: 1.5, sub: 0.5, exhaust: 0.85, bright: 2900 },
  kei: { base: 86, span: 225, harm: 1.5, sub: 0.5, exhaust: 0.5, bright: 2100 },
  ev: { base: 185, span: 760, harm: 1.5, sub: 0.25, exhaust: 0, bright: 5600 },
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function createEngineAudio() {
  let ctx = null;
  let master = null;
  let compressor = null;
  let engineFilter = null;
  let engineMix = null;
  let oscA = null;
  let oscB = null;
  let oscHarm = null;
  let oscSub = null;
  let exhaustGain = null;
  let exhaustFilter = null;
  let windGain = null;
  let windFilter = null;
  let tyreGain = null;
  let tyreFilter = null;
  let tyreOsc = null;
  let collisionBuffer = null;
  let shiftBuffer = null;
  let voiceId = "v8";
  let volume = 0.8;
  let muted = false;

  function init() {
    return Boolean(ctx);
  }

  function start() {
    if (ctx) {
      if (ctx.state === "suspended") ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    ctx = new AudioCtx();

    compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 24;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.22;
    compressor.connect(ctx.destination);

    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(compressor);

    engineMix = ctx.createGain();
    engineMix.gain.value = 0.7;
    engineMix.connect(master);

    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = "lowpass";
    engineFilter.frequency.value = 900;
    engineFilter.Q.value = 0.8;
    engineFilter.connect(engineMix);

    oscA = ctx.createOscillator();
    oscA.type = "sawtooth";
    oscA.frequency.value = 60;
    const gainA = ctx.createGain();
    gainA.gain.value = 0.22;

    oscB = ctx.createOscillator();
    oscB.type = "sawtooth";
    oscB.frequency.value = 90;
    oscB.detune.value = 9;
    const gainB = ctx.createGain();
    gainB.gain.value = 0.13;

    oscHarm = ctx.createOscillator();
    oscHarm.type = "sawtooth";
    oscHarm.frequency.value = 120;
    const gainHarm = ctx.createGain();
    gainHarm.gain.value = 0.05;

    oscSub = ctx.createOscillator();
    oscSub.type = "sine";
    oscSub.frequency.value = 30;
    const gainSub = ctx.createGain();
    gainSub.gain.value = 0.3;

    oscA.connect(gainA);
    oscB.connect(gainB);
    oscHarm.connect(gainHarm);
    gainA.connect(engineFilter);
    gainB.connect(engineFilter);
    gainHarm.connect(engineFilter);
    oscSub.connect(gainSub);
    gainSub.connect(engineMix);
    oscA.start();
    oscB.start();
    oscHarm.start();
    oscSub.start();

    // Shared white noise for exhaust, wind and impacts.
    const noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;

    const exhaust = ctx.createBufferSource();
    exhaust.buffer = noiseBuffer;
    exhaust.loop = true;
    exhaustFilter = ctx.createBiquadFilter();
    exhaustFilter.type = "lowpass";
    exhaustFilter.frequency.value = 900;
    exhaustFilter.Q.value = 0.6;
    exhaustGain = ctx.createGain();
    exhaustGain.gain.value = 0.02;
    exhaust.connect(exhaustFilter);
    exhaustFilter.connect(exhaustGain);
    exhaustGain.connect(master);
    exhaust.start();

    const wind = ctx.createBufferSource();
    wind.buffer = noiseBuffer;
    wind.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 900;
    windFilter.Q.value = 0.55;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    wind.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    wind.start();

    tyreOsc = ctx.createOscillator();
    tyreOsc.type = "triangle";
    tyreOsc.frequency.value = 1150;
    tyreFilter = ctx.createBiquadFilter();
    tyreFilter.type = "bandpass";
    tyreFilter.frequency.value = 1300;
    tyreFilter.Q.value = 7;
    tyreGain = ctx.createGain();
    tyreGain.gain.value = 0;
    tyreOsc.connect(tyreFilter);
    tyreFilter.connect(tyreGain);
    tyreGain.connect(master);
    tyreOsc.start();

    collisionBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.32), ctx.sampleRate);
    const impactData = collisionBuffer.getChannelData(0);
    for (let i = 0; i < impactData.length; i += 1) {
      const fade = 1 - i / impactData.length;
      impactData[i] = (Math.random() * 2 - 1) * fade * fade;
    }

    shiftBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.11), ctx.sampleRate);
    const shiftData = shiftBuffer.getChannelData(0);
    for (let i = 0; i < shiftData.length; i += 1) {
      const fade = 1 - i / shiftData.length;
      shiftData[i] = (Math.random() * 2 - 1) * fade;
    }

    applyVoiceType();
    master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.05);
  }

  function applyVoiceType() {
    if (!oscA) return;
    const ev = voiceId === "ev";
    oscA.type = ev ? "sine" : "sawtooth";
    oscB.type = ev ? "triangle" : "sawtooth";
    oscHarm.type = ev ? "sine" : "sawtooth";
  }

  function update({ rpm = 0, throttle = 0, speed = 0, slip = 0 } = {}) {
    if (!ctx || !master) return;
    const t = ctx.currentTime;
    const rev = clamp(rpm, 0, 1.15);
    const voice = VOICES[voiceId] ?? VOICES.v8;
    const ev = voiceId === "ev";

    master.gain.setTargetAtTime(muted ? 0 : volume, t, 0.04);

    const freq = voice.base + rev * voice.span;
    oscA.frequency.setTargetAtTime(freq, t, 0.035);
    oscB.frequency.setTargetAtTime(freq * (ev ? 1.5 : 1.006), t, 0.035);
    oscHarm.frequency.setTargetAtTime(freq * voice.harm, t, 0.035);
    oscSub.frequency.setTargetAtTime(freq * voice.sub, t, 0.045);

    const cutoff = ev
      ? 1200 + rev * voice.bright + throttle * 900
      : 420 + rev * voice.bright + throttle * 520;
    engineFilter.frequency.setTargetAtTime(cutoff, t, 0.045);
    engineMix.gain.setTargetAtTime(
      ev ? 0.34 + rev * 0.14 + throttle * 0.08 : 0.55 + rev * 0.34 + throttle * 0.12,
      t,
      0.05
    );

    exhaustGain.gain.setTargetAtTime(
      ev ? 0 : (0.012 + rev * 0.07 + throttle * 0.055) * voice.exhaust,
      t,
      0.06
    );
    exhaustFilter.frequency.setTargetAtTime(700 + rev * 2400, t, 0.08);

    const wind = speed * speed;
    windGain.gain.setTargetAtTime(wind * 0.14, t, 0.15);
    windFilter.frequency.setTargetAtTime(650 + speed * 1400, t, 0.15);

    tyreGain.gain.setTargetAtTime(Math.min(slip, 1) * 0.055, t, 0.06);
    tyreOsc.frequency.setTargetAtTime(1080 + slip * 380, t, 0.08);
  }

  function setVoice(id) {
    if (!VOICES[id] || id === voiceId) return;
    voiceId = id;
    applyVoiceType();
  }

  function setVolume(value) {
    volume = clamp(Number(value) || 0, 0, 1);
    if (ctx) master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.04);
    return volume;
  }

  function getVolume() {
    return volume;
  }

  function toggleMute() {
    muted = !muted;
    if (ctx) master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.04);
    return muted;
  }

  function isMuted() {
    return muted;
  }

  function shift() {
    if (!ctx || !master || muted || !shiftBuffer) return;
    const now = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = shiftBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 900 + Math.random() * 600;
    filter.Q.value = 1.2;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start(now);
    source.stop(now + 0.12);
  }

  function collide(intensity = 1) {
    if (!ctx || !master || muted || !collisionBuffer) return;
    const now = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = collisionBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 520 + intensity * 900;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.22 + intensity * 0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start(now);
    source.stop(now + 0.32);
  }

  return {
    start,
    update,
    setVoice,
    setVolume,
    getVolume,
    toggleMute,
    isMuted,
    shift,
    collide,
    get ready() {
      return init();
    },
  };
}
