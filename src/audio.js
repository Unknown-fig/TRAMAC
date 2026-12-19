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
  let clapBuffer = null;
  let crowdGain = null;
  let cheerGain = null;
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

    // Crowd bed: a separate noise stream keeps the murmur decorrelated from
    // the exhaust and wind layers. Two gain stages let the ambient bed and a
    // cheer swell move independently.
    const crowdBuffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const crowdData = crowdBuffer.getChannelData(0);
    for (let i = 0; i < crowdData.length; i += 1) crowdData[i] = Math.random() * 2 - 1;
    const crowd = ctx.createBufferSource();
    crowd.buffer = crowdBuffer;
    crowd.loop = true;
    const crowdFilter = ctx.createBiquadFilter();
    crowdFilter.type = "bandpass";
    crowdFilter.frequency.value = 640;
    crowdFilter.Q.value = 0.55;
    crowdGain = ctx.createGain();
    crowdGain.gain.value = 0;
    cheerGain = ctx.createGain();
    cheerGain.gain.value = 0;
    crowd.connect(crowdFilter);
    crowdFilter.connect(crowdGain);
    crowdFilter.connect(cheerGain);
    crowdGain.connect(master);
    cheerGain.connect(master);
    crowd.start();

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

    // A synthetic hand clap: three tight noise bursts followed by a short tail.
    clapBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.24), ctx.sampleRate);
    const clapData = clapBuffer.getChannelData(0);
    const clapRate = ctx.sampleRate;
    for (let i = 0; i < clapData.length; i += 1) {
      const at = i / clapRate;
      let env = 0;
      for (const [start, amp, decay] of [
        [0, 1, 110],
        [0.013, 0.75, 95],
        [0.027, 0.55, 30],
      ]) {
        if (at >= start) env = Math.max(env, amp * Math.exp(-(at - start) * decay));
      }
      clapData[i] = (Math.random() * 2 - 1) * env;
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

  function update({ rpm = 0, throttle = 0, speed = 0, slip = 0, corner = 0 } = {}) {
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

    // The crowd murmur rises slightly with speed and cornering load, so
    // grandstands feel connected to the car rather than a static loop.
    if (crowdGain) {
      crowdGain.gain.setTargetAtTime(
        0.004 + clamp(speed, 0, 1) * 0.006 + clamp(corner, 0, 1) * 0.012,
        t,
        0.5
      );
    }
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

  // Car-to-car contact: sheet-metal clang from a resonant bandpass layered
  // with a low thud for the body of the hit. Pitch rises with impact speed.
  function clash(intensity = 0.7) {
    if (!ctx || !master || muted || !collisionBuffer) return;
    const amount = clamp(intensity, 0, 1);
    const now = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = collisionBuffer;
    source.playbackRate.value = 0.9 + Math.random() * 0.25;
    const metal = ctx.createBiquadFilter();
    metal.type = "bandpass";
    metal.frequency.value = 1450 + amount * 2300 + Math.random() * 320;
    metal.Q.value = 3.2;
    const metalGain = ctx.createGain();
    metalGain.gain.setValueAtTime(0.16 + amount * 0.24, now);
    metalGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.24);
    source.connect(metal);
    metal.connect(metalGain);

    const thud = ctx.createBiquadFilter();
    thud.type = "lowpass";
    thud.frequency.value = 320 + amount * 260;
    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime(0.18 + amount * 0.26, now);
    thudGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.3);
    source.connect(thud);
    thud.connect(thudGain);

    metalGain.connect(master);
    thudGain.connect(master);
    source.start(now);
    source.stop(now + 0.32);
  }

  function clap(intensity = 0.6, delay = 0) {
    if (!ctx || !master || muted || !clapBuffer) return;
    const amount = clamp(intensity, 0, 1);
    const now = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = clapBuffer;
    source.playbackRate.value = 0.88 + Math.random() * 0.36;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 900 + Math.random() * 1700;
    filter.Q.value = 0.9 + Math.random() * 1.3;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.03 + amount * 0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.22);
    source.connect(filter);
    filter.connect(gain);
    if (typeof ctx.createStereoPanner === "function") {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.random() * 1.6 - 0.8;
      gain.connect(panner);
      panner.connect(master);
    } else {
      gain.connect(master);
    }
    source.start(now);
    source.stop(now + 0.26);
  }

  // Crowd roar for the start lights: a swell of the filtered noise bed plus a
  // scattered burst of individual claps.
  function cheer(intensity = 1) {
    if (!ctx || !master || muted) return;
    const amount = clamp(intensity, 0, 1.2);
    const now = ctx.currentTime;
    if (cheerGain) {
      cheerGain.gain.cancelScheduledValues(now);
      cheerGain.gain.setTargetAtTime(0.015 + amount * 0.115, now, 0.1);
      cheerGain.gain.setTargetAtTime(0.0001, now + 0.85, 0.75);
    }
    const claps = 16 + Math.round(amount * 14);
    for (let i = 0; i < claps; i += 1) {
      clap(0.3 + Math.random() * 0.6, 0.04 + Math.random() * 2.2);
    }
  }

  // Pit-wall radio chirp: a short two-tone squelch before a message lands.
  function radio() {
    if (!ctx || !master || muted) return;
    const now = ctx.currentTime;
    for (const [freq, at, dur] of [
      [1480, 0, 0.055],
      [1860, 0.06, 0.075],
    ]) {
      const osc = ctx.createOscillator();
      osc.type = "square";
      osc.frequency.value = freq;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now + at);
      gain.gain.exponentialRampToValueAtTime(0.04, now + at + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + at + dur);
      osc.connect(gain);
      gain.connect(master);
      osc.start(now + at);
      osc.stop(now + at + dur + 0.02);
    }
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
    clash,
    clap,
    cheer,
    radio,
    get ready() {
      return init();
    },
  };
}
