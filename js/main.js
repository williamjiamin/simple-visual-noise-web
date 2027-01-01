// main.js — wires the homepage demo.
//
// Lifecycle: the AudioContext can only be created on a user gesture, so
// nothing audible happens until the user clicks "Play". The visualizer
// starts cheap (no engine reads) and upgrades to live data once playback
// begins.

import { SVNAudioEngine } from './audio/engine.js';
import { GenerativeComposer } from './audio/generative-composer.js';
import { PatternList } from './audio/patterns.js';
import { cats } from './audio/purr.js';
import { moods } from './moods.js';
import { NoiseFieldVisualizer } from './ui/visualizer.js';

const state = {
  mood: moods[0],
  engine: null,
  composer: null,
  visualizer: null,
  playing: false,
  composerOn: false
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

document.addEventListener('DOMContentLoaded', () => {
  for (const cat of cats) $('#cat').add(new Option(cat.name, $('#cat').length));
  const slug = new URLSearchParams(location.search).get('mood');
  state.mood = moods.find(mood => mood.slug === 'mood-' + slug) || state.mood;
  buildMoodPicker();
  selectMood(state.mood);
  setupVisualizer();
  bindControls();
});

function buildMoodPicker () {
  const host = $('#mood-picker');
  if (!host) return;
  for (const m of moods) {
    const btn = document.createElement('button');
    btn.className = 'mood-pill';
    btn.dataset.slug = m.slug;
    btn.innerHTML = `<span class="mood-pill-dot" style="background:${m.tone}"></span><span>${m.label}</span>`;
    btn.addEventListener('click', () => {
      selectMood(m);
      if (state.composerOn && state.composer) {
        const pattern = PatternList.find(p => p.mode === m.mode);
        state.composer.start(pattern);
        const composerBtn = $('#composer-btn');
        if (composerBtn) composerBtn.textContent = pattern.displayName + ' · live';
      }
    });
    host.appendChild(btn);
  }
}

function selectMood (mood) {
  state.mood = mood;
  $('#player .eyebrow').textContent = mood.purr ? 'Sleeping Cat' : 'Live in your browser';
  $('#player').toggleAttribute('data-cat', !!mood.purr);
  $('#cat-controls').hidden = $('#cat-hint').hidden = !mood.purr;
  for (const pill of $$('.mood-pill')) {
    const selected = pill.dataset.slug === mood.slug;
    pill.classList.toggle('is-active', selected);
    pill.setAttribute('aria-pressed', String(selected));
  }
  $('#color-select').value = mood.color;
  $('#tilt-slider').value = mood.tilt;
  $('#tilt-readout').textContent = mood.tilt.toFixed(2);
  if (state.engine) applyRecipe(state.engine);
  if (state.visualizer) {
    state.visualizer.opts.tone = mood.tone;
    state.visualizer.opts.flow = mood.purr ? 0.24 : 0.65;
  }

  const el = $('#hero-backdrop');
  if (!el) return;
  el.style.backgroundImage = `url(./assets/moods/${mood.image || mood.slug}.png)`;
  document.documentElement.style.setProperty('--accent', mood.tone);
}

function setupVisualizer () {
  const canvas = $('#noise-canvas');
  if (!canvas) return;
  state.visualizer = new NoiseFieldVisualizer(canvas, /* engine pre-init */ null, {
    tone: state.mood.tone, flow: state.mood.purr ? 0.24 : 0.65
  });
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  function syncMotion () {
    if (reduced.matches) state.visualizer.stop();
    else state.visualizer.start();
  }
  reduced.addEventListener('change', syncMotion);
  syncMotion();
}

function bindControls () {
  let busy = false;
  const status = $('#demo-status');
  for (const [button, toggle] of [[$('#play-btn'), togglePlayback], [$('#composer-btn'), toggleComposer]]) {
    button.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      try {
        await toggle();
        status.textContent = '';
      } catch {
        status.textContent = 'Audio could not start. Try again in a browser with Web Audio support.';
      } finally {
        busy = false;
      }
    });
  }
  for (const el of [$('#cat'), $('#room')]) {
    el.addEventListener('change', () => { if (state.engine) applyRecipe(state.engine); });
  }
  $('#sleep').addEventListener('change', scheduleSleep);
  $('#stroke').addEventListener('click', () => {
    if (!state.playing && !busy) $('#play-btn').click();
    if (state.playing) state.engine.stroke();
    else pendingStroke = true;
  });
  let last = 0;
  $('.hero').addEventListener('pointermove', event => {
    if (!state.mood.purr || !state.playing || !event.isPrimary ||
        (event.pointerType === 'mouse' && !(event.buttons & 1)) ||
        event.target.closest('input, select, a, button:not(#stroke)') ||
        event.timeStamp - last < 85) return;
    last = event.timeStamp;
    state.engine.stroke();
    state.visualizer?.onPointerMove(event);
  });
  for (const ev of ['pointerup', 'pointercancel']) {
    window.addEventListener(ev, () => { if (state.visualizer) state.visualizer.mouse.active = false; });
  }
  $('#color-select')?.addEventListener('change', (e) => {
    state.engine?.setNoiseColor(e.target.value);
  });
  $('#tilt-slider')?.addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    $('#color-select').value = 'custom';
    state.engine?.setNoiseColor('custom');
    $('#tilt-readout').textContent = v.toFixed(2);
    state.engine?.setNoiseTilt(v);
  });
  $('#gain-slider')?.addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    $('#gain-readout').textContent = Math.round(v * 100) + '%';
    state.engine?.setMasterGain(v);
  });
}

let pendingStroke = false;

function scheduleSleep () {
  if (state.playing) state.engine.setSleep(Number($('#sleep').value) * 60, () => {
    if (state.playing) togglePlayback();
    $('#sleep').value = '0';
    $('#demo-status').textContent = 'Sleep timer finished.';
  });
}

function applyRecipe (engine) {
  engine.setCat(state.mood.purr, Number($('#cat').value), $('#room').value);
  engine.setNoiseColor($('#color-select').value);
  engine.setNoiseTilt(Number($('#tilt-slider').value));
  engine.setNoiseGain(state.mood.gain);
}

async function ensureEngine () {
  if (state.engine) return state.engine;
  const engine = new SVNAudioEngine();
  await engine.init();
  state.engine = engine;
  applyRecipe(engine);
  engine.setMasterGain(parseFloat($('#gain-slider')?.value ?? 0.7));
  // Rebind visualizer to engine for live RMS
  if (state.visualizer) state.visualizer.engine = engine;
  state.composer = new GenerativeComposer(engine);
  return engine;
}

async function togglePlayback () {
  const btn = $('#play-btn');
  const engine = await ensureEngine();
  if (state.playing) {
    engine.stop();
    state.composer?.stop();
    engine.setNoiseGain(state.mood.gain);
    state.composerOn = false;
    const composerBtn = $('#composer-btn');
    composerBtn?.classList.remove('is-active');
    if (composerBtn) composerBtn.textContent = 'Generative';
    state.playing = false;
    btn.textContent = 'Play';
    btn.classList.remove('is-playing');
  } else {
    engine.start();
    state.playing = true;
    if (pendingStroke && state.mood.purr) engine.stroke();
    pendingStroke = false;
    scheduleSleep();
    btn.textContent = 'Pause';
    btn.classList.add('is-playing');
  }
}

async function toggleComposer () {
  await ensureEngine();
  const btn = $('#composer-btn');
  if (!state.playing) await togglePlayback();
  if (state.composerOn) {
    state.composer.stop();
    state.engine.setNoiseGain(state.mood.gain);
    state.composerOn = false;
    btn.classList.remove('is-active');
    btn.textContent = 'Generative';
  } else {
    const pattern = PatternList.find(p => p.mode === state.mood.mode);
    state.composer.start(pattern);
    state.composerOn = true;
    btn.classList.add('is-active');
    btn.textContent = pattern.displayName + ' · live';
  }
}
