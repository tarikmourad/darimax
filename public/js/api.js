/* MASKAN — Client API */
const API = {
  token: localStorage.getItem('maskan_token') || null,

  setToken(t) {
    this.token = t;
    if (t) localStorage.setItem('maskan_token', t);
    else localStorage.removeItem('maskan_token');
  },

  async request(method, path, body) {
    const opts = { method, headers: { 'Content-Type': 'application/json' } };
    if (this.token) opts.headers['Authorization'] = 'Bearer ' + this.token;
    if (body !== undefined) opts.body = JSON.stringify(body);
    const res = await fetch('/api' + path, opts);
    let data = null;
    try { data = await res.json(); } catch (e) { /* pas de JSON */ }
    if (!res.ok) {
      const err = new Error((data && data.error) || 'Erreur réseau (' + res.status + ')');
      err.status = res.status;
      throw err;
    }
    return data;
  },

  get(p) { return this.request('GET', p); },
  post(p, b) { return this.request('POST', p, b); },
  put(p, b) { return this.request('PUT', p, b); },
  del(p) { return this.request('DELETE', p); },

  async upload(file) {
    const fd = new FormData();
    fd.append('file', file);
    const opts = { method: 'POST', body: fd };
    if (this.token) opts.headers = { Authorization: 'Bearer ' + this.token };
    const res = await fetch('/api/upload', opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Échec de l'upload (" + res.status + ')');
    return data;
  },
};

/* ---------- Utilitaires ---------- */
function fmt(n) {
  if (n == null) return '—';
  return Math.round(n).toLocaleString('fr-FR');
}
function money(n) { return fmt(n) + ' DH'; }
function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function initials(name) {
  return (name || '?').split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
}
function timeAgo(dt) {
  if (!dt) return '';
  const s = (Date.now() - new Date(dt.replace(' ', 'T') + 'Z').getTime()) / 1000;
  if (s < 60) return 'à l\'instant';
  if (s < 3600) return Math.floor(s / 60) + ' min';
  if (s < 86400) return Math.floor(s / 3600) + ' h';
  return Math.floor(s / 86400) + ' j';
}
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(t._h);
  t._h = setTimeout(() => { t.hidden = true; }, 2600);
}
function skylineSVG() {
  const b = [[0,52],[26,70],[52,44],[78,84],[106,58],[132,76],[158,48],[186,66],[212,40],[238,74],[266,56],[292,88],[320,50],[348,68],[374,46]];
  const rects = b.map(([x, w]) => { const h = 38 + ((x + w) % 48); return `<rect x="${x}" y="${120 - h}" width="${w}" height="${h}" fill="rgba(255,255,255,0.07)"/>`; }).join('');
  let wins = '';
  for (const [x, w] of b) {
    const h = 38 + ((x + w) % 48); const top = 120 - h;
    for (let r = 0; r < Math.floor(h / 24); r++) for (let c = 0; c < Math.floor(w / 13); c++) {
      wins += `<rect x="${x + 4 + c * 13}" y="${top + 7 + r * 21}" width="5" height="8" rx="1.5" fill="rgba(226,204,146,0.4)"/>`;
    }
  }
  return `<svg class="skyline-svg" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true">${rects}${wins}</svg>`;
}
function projectArt(p) {
  const hue = (p.id || 0) % 4;
  const status = p.status === 'livre' ? 'Livré' : 'Neuf / VEFA';
  const cover = (Array.isArray(p.images) ? p.images : []).find(i => typeof i === 'string' && i.startsWith('/'));
  return `<div class="proj-media" data-hue="${hue}">
    ${skylineSVG()}
    ${cover ? `<img class="proj-cover" src="${esc(cover)}" alt="${esc(p.name)}" loading="lazy" onerror="this.remove()">` : ''}
    <div class="media-top">
      <div class="media-badges">${p.verified ? '<span class="badge badge-verified">● Vérifié DariMax</span>' : '<span class="badge badge-neutral">En cours de vérification</span>'}
        <span class="badge badge-gold">${status}</span></div>
      <span class="media-price">${money(p.price_from)}</span>
    </div>
    <div class="media-name">${esc(p.name)}<span class="media-sub">📍 ${esc(p.city)}${p.district ? ' · ' + esc(p.district) : ''} · ${p.units_total || ''} logements</span></div>
  </div>`;
}
const STEP_LABELS = {
  selection: 'Sélection', visite: 'Visite', credit: 'Financement',
  assurance: 'Assurance', notaire: 'Notaire & acte', signature: 'Signature & clés',
  installation: 'Installation'
};
