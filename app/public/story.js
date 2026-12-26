// Story screen: the game's own scenes, one line at a time.
//
// Each line in story.json comes from a script display call in RPG_SCRIPT_J: the script loads a
// portrait id into ax, a message id into bx, and calls the display routine. The text is the
// message with that id from RPG_SCRIPT_MES_TXT, and the portrait is the bust-up with that id,
// rendered from the same ROM. The game does not print speaker names, so neither do we - a line
// whose id has no bust-up (the player, drawn from the avatar parts) simply shows no portrait.

const bg = document.getElementById('bg');
const bust = document.getElementById('bustup');
const textEl = document.getElementById('text');
const titleEl = document.getElementById('chapter');
const stage3d = document.getElementById('stage3d');
const stage3dFrame = document.getElementById('stage3dFrame');
const played3d = new Set();   // chapters whose 3D scene has already been shown

let story = null;
let artMode = '1x';

// The art switch: story.json says "art": "hd" for the 4x WebP set in story/hd, anything else
// for the original 1x PNGs. Both sets ship, so reverting the look is that one value.
function art(src) {
  if (!src) return src;
  if (artMode === 'hd' && src.startsWith('/story/')) {
    return src.replace('/story/', '/story/hd/').replace(/\.png$/, '.webp');
  }
  return src;
}
let chapter = 0;
let index = 0;

function current() {
  return story.chapters[chapter];
}

function render() {
  const ch = current();
  // A chapter may open with a 3D scene (the D-Wheel camera move and the road). It plays once,
  // then the dialogue starts; clicking the scene skips straight to it.
  if (ch.scene3d && !played3d.has(chapter)) {
    played3d.add(chapter);
    stage3dFrame.src = ch.scene3d;
    stage3d.hidden = false;
    return;
  }
  const line = ch.lines[index];
  if (!line) return;

  const bgSrc = art(ch.background);
  if (bg.getAttribute('src') !== bgSrc) bg.src = bgSrc;
  titleEl.textContent = ch.title || '';
  textEl.textContent = line.text;

  const src = art(ch.portraits?.[String(line.speaker)]);
  if (src) {
    if (bust.getAttribute('src') !== src) bust.src = src;
    bust.hidden = false;
  } else {
    bust.hidden = true;
  }
}

function advance() {
  const ch = current();
  if (index < ch.lines.length - 1) {
    index += 1;
    render();
    return;
  }
  if (chapter < story.chapters.length - 1) {
    chapter += 1;
    index = 0;
    render();
  }
}

function back() {
  if (chapter > 0) {
    chapter -= 1;
    index = 0;
    render();
  }
}

stage3d.addEventListener('click', (e) => {
  e.stopPropagation();
  stage3d.hidden = true;
  stage3dFrame.src = 'about:blank';
  render();
});

document.addEventListener('click', (e) => {
  if (!stage3d.hidden) return;   // the 3D scene owns the click while it is up
  advance();
});
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowRight') {
    e.preventDefault();
    advance();
  } else if (e.code === 'ArrowLeft' || e.code === 'Backspace') {
    e.preventDefault();
    back();
  } else if (e.code === 'Escape') {
    window.location.href = '/';
  }
});

fetch('/story.json')
  .then((r) => r.json())
  .then((s) => {
    story = s;
    artMode = s.art === 'hd' ? 'hd' : '1x';
    // ?chapter=N opens the story at a chapter, which is how the 3D scene is checked from outside
    const q = new URLSearchParams(location.search);
    const jump = parseInt(q.get('chapter') ?? '0', 10);
    chapter = Number.isFinite(jump) && jump >= 0 && jump < s.chapters.length ? jump : 0;
    index = 0;
    render();
  })
  .catch(() => {
    textEl.textContent = 'story.json did not load';
  });
