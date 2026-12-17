// The reference still and written tour work without video, JavaScript or a connection.
const figure = document.querySelector('[data-media]');
const labels = [...document.querySelectorAll('.steps button')];
const caption = document.querySelector('#caption');
function focusStep(index) {
  labels.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
  figure.dataset.zoom = String(index);
  caption.textContent = labels[index].dataset.label;
}
labels.forEach((button, i) => button.addEventListener('click', () => focusStep(i)));

// Only ship a film when the recording, localized WebVTT and transcript are ready.
// The static tour remains available even if a video asset fails to load.
function addFilm({src, poster, captions, transcript, label, transcriptLabel}) {
  if (![src, poster, captions, transcript, label, transcriptLabel].every(Boolean)) return;
  const section = document.createElement('details');
  section.className = 'media-extra';
  const show = document.createElement('summary');
  show.textContent = label;
  section.append(show);
  figure.append(section);
  section.addEventListener('toggle', () => {
    const active = section.querySelector('video');
    if (!section.open) { active?.pause(); return; }
    if (active || section.dataset.ready) return;
    section.dataset.ready = '1';
    const film = document.createElement('video');
    film.controls = true;
    film.playsInline = true;
    film.preload = 'none';
    film.poster = poster;
    film.src = src;
    film.setAttribute('aria-label', label);
    const track = document.createElement('track');
    track.kind = 'captions';
    track.src = captions;
    track.srclang = document.documentElement.lang;
    track.label = track.srclang;
    track.default = true;
    film.append(track);
    const copy = document.createElement('details');
    const heading = document.createElement('summary');
    heading.textContent = transcriptLabel;
    const body = document.createElement('p');
    body.textContent = transcript;
    copy.append(heading, body);
    section.append(film, copy);
    film.addEventListener('error', () => { film.remove(); copy.open = true; }, {once:true});
  });
}
