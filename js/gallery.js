// One worklet for the whole gallery. Sound starts with an explicit gesture.
// Once unlocked, pointer and keyboard previews only run between pinned moods.
import { SVNAudioEngine } from './audio/engine.js';
import { moods } from './moods.js';

const grid = document.getElementById('mood-gallery');
const status = document.getElementById('preview-status');
let engine;
let ready;
let current = null;
let pinned = null;

function showSelection () {
  for (const card of grid.children) {
    const playing = card === current;
    card.setAttribute('aria-pressed', String(card === pinned));
    card.classList.toggle('is-playing', playing);
    card.querySelector('.mood-action').textContent = !playing ? 'Play' : card === pinned ? 'Stop' : 'Keep playing';
  }
}

function stop () {
  pinned = current = null;
  engine?.stop();
  showSelection();
}

async function play (card, mood) {
  current = card;
  showSelection();
  if (!engine) {
    engine = new SVNAudioEngine();
    ready = engine.init();
  }
  try {
    await ready;
  } catch {
    if (current !== card) return;
    stop();
    engine = ready = null;
    status.textContent = 'Audio could not start. Try again in a browser with Web Audio support.';
    return;
  }
  // A quick second tap can stop or replace the request while the worklet loads.
  if (current !== card) {
    if (!current) engine.stop();
    return;
  }
  status.textContent = '';
  engine.setCat(mood.purr);
  engine.setNoiseColor(mood.color);
  engine.setNoiseTilt(mood.tilt);
  engine.setNoiseGain(mood.gain);
  engine.setMasterGain(0.6);
  engine.start();
}

for (const mood of moods) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'mood-card';
  card.dataset.slug = mood.slug;
  card.style.setProperty('--card-tone', mood.tone);
  card.setAttribute('aria-pressed', 'false');
  card.setAttribute('aria-label', mood.label + ' noise preview');
  card.innerHTML = `
    <img src="./assets/moods/${mood.image || mood.slug}.png" alt="${mood.label}" loading="lazy" />
    <span class="mood-action">Play</span>
    <span class="mood-card-body">
      <span class="mood-card-label">${mood.label}</span>
      <span class="mood-card-mono">${mood.purr ? 'Purr · soft breathing' : mood.color.toUpperCase() + ' · α=' + mood.tilt.toFixed(2)}</span>
    </span>
  `;

  function preview () {
    if (engine && !pinned) play(card, mood);
  }
  function leave () {
    if (!pinned && current === card) stop();
  }
  card.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') preview();
  });
  card.addEventListener('pointerleave', leave);
  card.addEventListener('focus', () => {
    if (card.matches(':focus-visible')) preview();
  });
  card.addEventListener('blur', leave);
  card.addEventListener('click', () => {
    if (pinned === card) return stop();
    pinned = card;
    play(card, mood);
  });
  grid.appendChild(card);
}

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') stop();
});
window.addEventListener('pagehide', stop);
