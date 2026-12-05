const DEFAULTS = { enabled: true, sound: true, visual: true, intensity: 2, ambVol: 0.35, sfxVol: 0.55 };

chrome.storage.sync.get(DEFAULTS, (s) => {
  for (const id of ['enabled', 'sound', 'visual']) {
    const el = document.getElementById(id);
    el.checked = !!s[id];
    el.addEventListener('change', () => chrome.storage.sync.set({ [id]: el.checked }));
  }
  for (const id of ['ambVol', 'sfxVol']) {
    const el = document.getElementById(id);
    el.value = s[id];
    el.addEventListener('input', () => chrome.storage.sync.set({ [id]: Number(el.value) }));
  }
  const seg = document.getElementById('intensity');
  const mark = (v) => seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === v));
  mark(s.intensity);
  seg.addEventListener('click', (e) => {
    const v = Number(e.target.dataset && e.target.dataset.v);
    if (!v) return;
    mark(v);
    chrome.storage.sync.set({ intensity: v });
  });
});
