/* ============================================================
   MASKAN — Application front (SPA, hash routing)
   ============================================================ */
const State = {
  user: JSON.parse(localStorage.getItem('maskan_user') || 'null'),
  projects: [],
  route: '',
};

function setUser(u) {
  State.user = u;
  if (u) localStorage.setItem('maskan_user', JSON.stringify(u));
  else localStorage.removeItem('maskan_user');
}

/* ---------- Verrouillage par code PIN (rapide, sans HTTPS) ---------- */
let appUnlocked = false;   // session déverrouillée (mot de passe ou PIN valide)
let hiddenAt = null;
const PIN_IDLE_MS = 30000; // verrouillage auto après 30 s en arrière-plan

function pinEnabled() {
  try {
    return localStorage.getItem('maskan_pin_on') === '1' && State.user && !!State.user.pin_set;
  } catch (e) { return false; }
}
function setPinOn(v) {
  try { localStorage.setItem('maskan_pin_on', v ? '1' : '0'); } catch (e) { /* silencieux */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    hiddenAt = Date.now();
  } else if (document.visibilityState === 'visible' && hiddenAt) {
    if (pinEnabled() && !appUnlocked && Date.now() - hiddenAt > PIN_IDLE_MS) location.hash = '#/lock';
    hiddenAt = null;
  }
});

/* ---------- Métadonnées centralisées (villes / pays) ---------- */
let META = null;
async function getMeta() {
  if (META) return META;
  try {
    META = await API.get('/meta');
  } catch (e) {
    META = { cities: ['Rabat', 'Casablanca'], countries: ['Maroc', 'France', 'Espagne', 'Belgique', 'Italie', 'Canada', 'États-Unis'] };
  }
  return META;
}
function cityOptions(selected) {
  const list = (META && META.cities) || ['Rabat', 'Casablanca'];
  return list.map(c => `<option value="${esc(c)}" ${c === selected ? 'selected' : ''}>${esc(c)}</option>`).join('');
}
function countryOptions(selected) {
  const list = (META && META.countries) || ['Maroc', 'France', 'Espagne', 'Belgique', 'Italie', 'Canada', 'États-Unis'];
  return list.map(c => `<option value="${esc(c)}" ${c === selected ? 'selected' : ''}>${esc(c)}</option>`).join('');
}

/* ---------- Squelette de chargement ---------- */
function skeletonHtml() {
  return `<div class="screen"><div class="skeleton skeleton-hero"></div>
    <div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>`;
}

/* ---------- Router ---------- */
const routes = [
  { re: /^#\/login$/, fn: viewLogin },
  { re: /^#\/signup$/, fn: viewSignup },
  { re: /^#\/lock$/, fn: viewLock },
  { re: /^#\/verify$/, fn: viewVerify },
  { re: /^#\/onboarding$/, fn: viewOnboarding },
  { re: /^#\/discover$/, fn: viewDiscover },
  { re: /^#\/project\/(\d+)$/, fn: (m) => viewProject(m[1]) },
  { re: /^#\/favorites$/, fn: viewFavorites },
  { re: /^#\/visits$/, fn: viewVisits },
  { re: /^#\/chat$/, fn: viewChatList },
  { re: /^#\/chat\/(\d+)$/, fn: (m) => viewChat(m[1]) },
  { re: /^#\/purchase$/, fn: viewPurchase },
  { re: /^#\/calcul(?:\?[^#]*)?$/, fn: viewCalculator },
  { re: /^#\/insurance$/, fn: viewInsurance },
  { re: /^#\/services$/, fn: viewServices },
  { re: /^#\/payments$/, fn: viewPayments },
  { re: /^#\/notifications$/, fn: viewNotifications },
  { re: /^#\/assistant$/, fn: viewAssistant },
  { re: /^#\/profile$/, fn: viewProfile },
  { re: /^#\/promoter$/, fn: viewPromoter },
  { re: /^#\/promoter\/visits$/, fn: viewPromoterVisits },
  { re: /^#\/promoter\/projects$/, fn: viewPromoterProjects },
  { re: /^#\/promoter\/project\/new$/, fn: () => viewProjectForm(null, false) },
  { re: /^#\/promoter\/project\/(\d+)\/edit$/, fn: (m) => viewProjectForm(m[1], false) },
  { re: /^#\/promoter\/project\/(\d+)\/stats$/, fn: (m) => viewProjectStats(m[1], false) },
  { re: /^#\/promoter\/kyc$/, fn: viewPromoterKyc },
  { re: /^#\/compare$/, fn: viewCompare },
  { re: /^#\/admin$/, fn: viewAdmin },
  { re: /^#\/admin\/users$/, fn: viewAdminUsers },
  { re: /^#\/admin\/projects$/, fn: viewAdminProjects },
  { re: /^#\/admin\/project\/new$/, fn: () => viewProjectForm(null, true) },
  { re: /^#\/admin\/project\/(\d+)\/edit$/, fn: (m) => viewProjectForm(m[1], true) },
  { re: /^#\/admin\/project\/(\d+)\/stats$/, fn: (m) => viewProjectStats(m[1], true) },
  { re: /^#\/admin\/purchases$/, fn: viewAdminPurchases },
  { re: /^#\/admin\/purchase\/(\d+)$/, fn: (m) => viewAdminPurchase(m[1]) },
  { re: /^#\/admin\/transactions$/, fn: viewAdminTransactions },
  { re: /^#\/admin\/leads$/, fn: viewAdminLeads },
  { re: /^#\/admin\/audit$/, fn: viewAdminAudit },
  { re: /^#\/admin\/kyc$/, fn: viewAdminKyc },
  { re: /^#\/admin\/data$/, fn: viewAdminData },
  { re: /^#\/admin\/ai$/, fn: viewAdminAi },
  { re: /^#\/admin\/menu$/, fn: viewAdminMenu },
];

function homeFor(u) { return u.role === 'admin' ? '#/admin' : u.role === 'promoter' ? '#/promoter' : '#/discover'; }

async function router() {
  const hash = location.hash || '#/discover';
  State.route = hash;
  const app = document.getElementById('app');
  app.innerHTML = skeletonHtml();

  // Page de vérification d'email : accessible même sans session
  if (hash.startsWith('#/verify')) return viewVerify();

  if (!API.token) {
    if (hash === '#/signup') return viewSignup();
    return viewLogin();
  }

  // Refresh user — ne coupe la session que sur une vraie expiration (401/403),
  // jamais sur une panne réseau : on conserve l'utilisateur en cache (hors-ligne).
  try {
    const me = await API.get('/me');
    setUser(me.user);
  } catch (e) {
    if (e.status === 401 || e.status === 403) {
      API.setToken(null); setUser(null); appUnlocked = false;
      return viewLogin();
    }
    if (!State.user) return viewLogin();
  }

  // Écran de déverrouillage PIN (si activé, session non déverrouillée)
  if (pinEnabled() && !appUnlocked) return viewLock();

  if (!State.user.onboarding_done && hash !== '#/onboarding' && hash !== '#/profile') {
    location.hash = '#/onboarding';
    return;
  }

  for (const r of routes) {
    const m = hash.match(r.re);
    if (m) {
      try { await r.fn(m); } catch (e) { console.error(e); app.innerHTML = '<div class="screen"><div class="alert alert-red">Une erreur est survenue.</div></div>'; }
      updateBell();
      return;
    }
  }
  location.hash = '#/discover';
}

window.addEventListener('hashchange', router);
window.addEventListener('DOMContentLoaded', () => {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  router();
  const splash = document.getElementById('boot-splash');
  if (splash) setTimeout(() => splash.classList.add('hide'), 450);
});

/* ---------- Invite d'installation (Android / Chrome) ---------- */
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  if (!document.getElementById('install-banner')) {
    const b = document.createElement('div');
    b.id = 'install-banner';
    b.innerHTML = `
      <div class="install-box">
        <img src="/icons/icon-192.png" alt="DariMax" width="44" height="44">
        <div class="install-txt"><b>Installer DariMax</b><span class="smaller muted">Accès rapide comme une app</span></div>
        <button id="install-go" class="btn btn-gold btn-sm">Installer</button>
        <button id="install-no" class="install-close">✕</button>
      </div>`;
    document.body.appendChild(b);
    document.getElementById('install-go').addEventListener('click', async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      deferredPrompt = null;
      b.remove();
    });
    document.getElementById('install-no').addEventListener('click', () => b.remove());
  }
});
window.addEventListener('appinstalled', () => {
  const b = document.getElementById('install-banner');
  if (b) b.remove();
});

/* ---------- Indicateur en ligne / hors-ligne ---------- */
function netBanner(offline) {
  const b = document.getElementById('net-banner');
  if (!b) return;
  if (offline) {
    b.hidden = false;
  } else {
    b.hidden = true;
  }
}
window.addEventListener('online', () => { netBanner(false); toast('Connexion rétablie ✅'); });
window.addEventListener('offline', () => { netBanner(true); toast('📡 Hors-ligne — affichage en cache'); });
window.addEventListener('DOMContentLoaded', () => { if (!navigator.onLine) netBanner(true); });

/* ---------- Badge notifications non lues ---------- */
async function updateBell() {
  if (!API.token) return;
  const bell = document.querySelector('[data-nav="#/notifications"]');
  if (!bell) return;
  try {
    const r = await API.get('/notifications/unread');
    const old = bell.querySelector('.dot-badge');
    if (old) old.remove();
    if (r.unread > 0) {
      const d = document.createElement('span');
      d.className = 'dot-badge';
      d.textContent = r.unread > 9 ? '9+' : String(r.unread);
      bell.appendChild(d);
    }
  } catch (e) { /* silencieux */ }
}

function nav(hash) { location.hash = hash; }

/* ---------- Coquille commune ---------- */
function shell(title, content, activeTab, opts = {}) {
  const isPromoter = State.user && State.user.role === 'promoter';
  const isAdmin = State.user && State.user.role === 'admin';
  let navTabs;
  if (isAdmin) {
    navTabs = `
      <button data-nav="#/admin" class="${activeTab === 'dashboard' ? 'active' : ''}"><span class="ti">📊</span>Dashboard</button>
      <button data-nav="#/admin/projects" class="${activeTab === 'projects' ? 'active' : ''}"><span class="ti">🏗</span>Programmes</button>
      <button data-nav="#/admin/audit" class="${activeTab === 'audit' ? 'active' : ''}"><span class="ti">🧾</span>Audit</button>
      <button data-nav="#/admin/menu" class="${activeTab === 'plus' ? 'active' : ''}"><span class="ti">⋮</span>Plus</button>
      <button data-nav="#/profile" class="${activeTab === 'profile' ? 'active' : ''}"><span class="ti">👤</span>Profil</button>`;
  } else if (isPromoter) {
    navTabs = `
      <button data-nav="#/promoter" class="${activeTab === 'promoter' ? 'active' : ''}"><span class="ti">📊</span>Tableau</button>
      <button data-nav="#/promoter/projects" class="${activeTab === 'projects' ? 'active' : ''}"><span class="ti">🏗</span>Programmes</button>
      <button data-nav="#/promoter/kyc" class="${activeTab === 'kyc' ? 'active' : ''}"><span class="ti">🪪</span>KYC</button>
      <button data-nav="#/assistant" class="${activeTab === 'assistant' ? 'active' : ''}"><span class="ti">🤖</span>Assistant</button>
      <button data-nav="#/profile" class="${activeTab === 'profile' ? 'active' : ''}"><span class="ti">👤</span>Profil</button>`;
  } else {
    navTabs = `
      <button data-nav="#/discover" class="${activeTab === 'discover' ? 'active' : ''}"><span class="ti">🏠</span>Découvrir</button>
      <button data-nav="#/purchase" class="${activeTab === 'purchase' ? 'active' : ''}"><span class="ti">📁</span>Mon achat</button>
      <button data-nav="#/assistant" class="${activeTab === 'assistant' ? 'active' : ''}"><span class="ti">🤖</span>Assistant</button>
      <button data-nav="#/chat" class="${activeTab === 'chat' ? 'active' : ''}"><span class="ti">💬</span>Messages</button>
      <button data-nav="#/profile" class="${activeTab === 'profile' ? 'active' : ''}"><span class="ti">👤</span>Profil</button>`;
  }
  const back = opts.back ? `<button class="back" data-nav="${opts.back}">←</button>` : '';
  const right = opts.right || '';
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  const themeBtn = `<button class="icon-btn" data-action="theme" title="${dark ? 'Passer en mode clair' : 'Passer en mode sombre'}">${dark ? '☀️' : '🌙'}</button>`;
  const notifications = !isPromoter
    ? `<button class="icon-btn" data-nav="#/notifications" title="Notifications">🔔</button>`
    : '';
  return `
    <header class="topbar">
      ${back}
      <h1>${esc(title)}</h1>
      <button class="icon-btn" data-action="refresh" title="Actualiser">↻</button>
      ${themeBtn}
      ${notifications}
      ${right}
    </header>
    <main class="screen">${content}</main>
    <nav class="tabbar">${navTabs}</nav>`;
}

document.addEventListener('click', (e) => {
  const navBtn = e.target.closest('[data-nav]');
  if (navBtn) { e.preventDefault(); nav(navBtn.getAttribute('data-nav')); return; }
  const action = e.target.closest('[data-action]');
  if (action) {
    const fn = Actions[action.getAttribute('data-action')];
    if (fn) fn(action);
  }
});

/* Téléchargement authentifié : les fichiers (reçus PDF, exports CSV) exigent
   un en-tête Bearer, inutilisable via un simple <a href> → téléchargement via Blob. */
async function downloadFile(url, filename) {
  try {
    const headers = {};
    if (API.token) headers['Authorization'] = 'Bearer ' + API.token;
    const res = await fetch('/api' + url, { headers });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.error || 'Échec du téléchargement (' + res.status + ')');
    }
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename || 'export.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 300);
  } catch (e) { toast(e.message); }
}

document.addEventListener('click', (e) => {
  const dl = e.target.closest('[data-download]');
  if (dl) { e.preventDefault(); downloadFile(dl.getAttribute('data-download'), dl.getAttribute('data-filename')); }
});

/* ---------- Actions partagées ---------- */
const Actions = {
  async favorite(btn) {
    const id = btn.getAttribute('data-id');
    const fav = btn.getAttribute('data-fav') === '1';
    try {
      if (fav) await API.del('/favorites/' + id); else await API.post('/favorites/' + id);
      toast(fav ? 'Retiré des favoris' : 'Ajouté aux favoris ❤');
      router();
    } catch (e) { toast(e.message); }
  },
  async startPurchase(btn) {
    const id = btn.getAttribute('data-id');
    try {
      await API.post('/purchase', { project_id: id });
      toast('Dossier d\'achat créé 🎉');
      location.hash = '#/purchase';
    } catch (e) { toast(e.message); }
  },
  cmp(btn) {
    const id = Number(btn.getAttribute('data-id'));
    let sel = JSON.parse(sessionStorage.getItem('maskan_cmp') || '[]');
    if (sel.includes(id)) sel = sel.filter(x => x !== id);
    else {
      if (sel.length >= 3) return toast('Maximum 3 programmes à comparer');
      sel.push(id);
      API.post('/ai/signals', { type: 'compare', value: String(id) }).catch(() => {});
    }
    sessionStorage.setItem('maskan_cmp', JSON.stringify(sel));
    router();
  },
  theme() {
    const dark = document.documentElement.getAttribute('data-theme') === 'dark';
    const mode = dark ? 'light' : 'dark';
    if (mode === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
    try { localStorage.setItem('maskan_theme', mode); } catch (e) {}
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', mode === 'dark' ? '#0e1117' : '#4f46e5');
    router();
  },
  logout() {
    API.setToken(null); setUser(null); appUnlocked = false;
    location.hash = '#/login';
  },
  refresh() {
    router();
  },
  async resendVerify() {
    try {
      await API.post('/auth/resend-verify');
      toast('Lien de vérification renvoyé 📧');
    } catch (e) { toast(e.message); }
  },
  async pinSetup() {
    const pin = await openPinDialog({
      title: 'Activer le code PIN', subtitle: 'Choisissez un code à 4 chiffres pour déverrouiller DariMax.', confirmLabel: 'Activer', requireConfirm: true,
    });
    if (!pin) return;
    try {
      await API.post('/auth/pin', { pin });
      setPinOn(true); appUnlocked = true;
      setUser({ ...State.user, pin_set: 1 });
      toast('Code PIN activé 🔒');
      router();
    } catch (e) { toast(e.message); }
  },
  async pinChange() {
    const pin = await openPinDialog({
      title: 'Changer le code PIN', subtitle: 'Saisissez votre nouveau code à 4 chiffres.', confirmLabel: 'Enregistrer', requireConfirm: true,
    });
    if (!pin) return;
    try { await API.post('/auth/pin', { pin }); toast('Code PIN mis à jour'); } catch (e) { toast(e.message); }
  },
  async pinDisable() {
    try {
      await API.del('/auth/pin');
      setPinOn(false);
      setUser({ ...State.user, pin_set: 0 });
      toast('Code PIN désactivé');
      router();
    } catch (e) { toast(e.message); }
  },
};

/* Dialogue de saisie de code PIN (overlay) */
function openPinDialog({ title, subtitle, confirmLabel, requireConfirm }) {
  return new Promise((resolve) => {
    const ov = document.createElement('div');
    ov.className = 'modal-overlay';
    ov.innerHTML = `
      <div class="modal card">
        <h3 style="margin-bottom:4px">${esc(title)}</h3>
        <p class="small muted" style="margin-bottom:12px">${esc(subtitle || '')}</p>
        <div class="field"><label>Code PIN (4 chiffres)</label><input class="pin-a" type="password" inputmode="numeric" maxlength="4" pattern="[0-9]*" autocomplete="new-password" placeholder="••••" style="text-align:center;font-size:1.5rem;letter-spacing:12px;font-weight:800"></div>
        ${requireConfirm ? '<div class="field"><label>Confirmer le PIN</label><input class="pin-b" type="password" inputmode="numeric" maxlength="4" pattern="[0-9]*" autocomplete="new-password" placeholder="••••" style="text-align:center;font-size:1.5rem;letter-spacing:12px;font-weight:800"></div>' : ''}
        <div class="row mt" style="gap:8px">
          <button class="btn btn-outline" style="flex:1" data-pin-cancel>Annuler</button>
          <button class="btn btn-primary" style="flex:1" data-pin-ok>${esc(confirmLabel || 'Valider')}</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    ov.querySelector('.pin-a').focus();
    const close = (val) => { ov.remove(); resolve(val); };
    ov.querySelector('[data-pin-cancel]').addEventListener('click', () => close(null));
    ov.querySelector('[data-pin-ok]').addEventListener('click', () => {
      const a = ov.querySelector('.pin-a').value;
      if (!/^\d{4}$/.test(a)) return toast('Le code PIN doit contenir exactement 4 chiffres');
      if (requireConfirm && ov.querySelector('.pin-b').value !== a) return toast('Les deux codes PIN ne correspondent pas');
      close(a);
    });
    ov.addEventListener('click', (e) => { if (e.target === ov) close(null); });
  });
}

/* ============================================================
   AUTH
   ============================================================ */
function authShell(inner, title) {
  return `
  <div class="auth-wrap">
    <div class="auth-skyline">${skylineSVG()}</div>
    <div class="auth-hero">
      <span class="hero-chip">🇲🇦 Plateforme de confiance immobilière</span>
      <img class="logo-mark" src="/icons/icon-192.png" alt="DariMax" width="64" height="64">
      <h1>DariMax</h1>
      <p>Du premier clic à la remise des clés — l'achat d'un appartement neuf au Maroc, simplifié.</p>
      <div class="auth-feats">
        <span>Vérifié</span><span>Financement</span><span>Assurance</span><span>Notaire</span><span>Clés</span>
      </div>
    </div>
    <div class="auth-card">${inner}</div>
    <div class="auth-trust">
      <span>🛡 Journal d'événements immuable</span>
      <span>·</span>
      <span>📜 Facture opposable</span>
      <span>·</span>
      <span>🇲🇦 100% Maroc</span>
    </div>
  </div>`;
}

function viewLock() {
  document.getElementById('app').innerHTML = authShell(`
    <div class="text-center" style="margin-bottom:14px"><span style="font-size:2.6rem">🔒</span></div>
    <h2 class="text-center" style="font-size:1.15rem;margin-bottom:6px">Déverrouiller DariMax</h2>
    <p class="text-center small muted" style="margin-bottom:16px">Saisissez votre code PIN à 4 chiffres</p>
    <form id="pin-form">
      <div class="field"><input type="password" name="pin" inputmode="numeric" maxlength="4" pattern="[0-9]*" autocomplete="off"
        placeholder="••••" style="text-align:center;font-size:1.7rem;letter-spacing:14px;font-weight:800" required></div>
      <button class="btn btn-primary btn-block" type="submit">Déverrouiller</button>
    </form>
    <p class="text-center small mt"><a href="#" id="pin-logout">Se déconnecter</a></p>
  `);
  const form = document.getElementById('pin-form');
  form.querySelector('input[name=pin]').focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pin = form.elements.pin.value;
    try {
      const r = await API.post('/auth/pin/check', { pin });
      if (r.ok) {
        appUnlocked = true;
        toast('Bienvenue !');
        location.hash = homeFor(State.user);
      } else {
        toast('Code PIN incorrect');
        form.reset();
        form.querySelector('input[name=pin]').focus();
      }
    } catch (err) { toast(err.message); }
  });
  document.getElementById('pin-logout').addEventListener('click', (e) => {
    e.preventDefault();
    API.setToken(null); setUser(null); appUnlocked = false;
    location.hash = '#/login';
  });
}

async function viewVerify() {
  const app = document.getElementById('app');
  const token = new URLSearchParams((location.hash.split('?')[1] || '')).get('token');
  if (!token) {
    app.innerHTML = authShell(`<div class="text-center"><div style="font-size:3rem">⚠️</div><h2>Lien invalide</h2><p class="small muted">Ce lien de vérification est incomplet.</p><a class="btn btn-outline btn-block mt" href="#/login">Se connecter</a></div>`);
    return;
  }
  app.innerHTML = authShell(`<div class="text-center"><span class="spinner"></span><p class="small muted mt">Vérification de votre adresse email…</p></div>`);
  try {
    const r = await API.post('/auth/verify', { token });
    if (API.token && State.user) setUser(r.user);
    app.innerHTML = authShell(`
      <div class="text-center">
        <div style="font-size:3rem">✅</div>
        <h2>Email vérifié !</h2>
        <p class="small muted">Votre compte <b>${esc(r.user.email)}</b> est maintenant actif. Vous pouvez ouvrir un dossier d'achat.</p>
        <button class="btn btn-gold btn-block mt" data-nav="${API.token ? homeFor(r.user) : '#/login'}">${API.token ? 'Continuer' : 'Se connecter'}</button>
      </div>`);
  } catch (e) {
    app.innerHTML = authShell(`
      <div class="text-center">
        <div style="font-size:3rem">⚠️</div>
        <h2>Lien invalide ou expiré</h2>
        <p class="small muted">${esc(e.message)}</p>
        <a class="btn btn-outline btn-block mt" href="#/login">Se connecter</a>
      </div>`);
  }
}

function viewLogin() {
  document.getElementById('app').innerHTML = authShell(`
    <h2 class="text-center" style="font-size:1.15rem;margin-bottom:16px">Connexion</h2>
    <div class="demo-accounts"><b>Accès rapide (démo)</b>
      <button class="btn btn-outline btn-sm btn-block mt" data-demo="salima@example.com">👤 Démo Acheteur (MRE)</button>
      <button class="btn btn-primary btn-sm btn-block mt" data-demo="promoteur@atlas.ma">🏢 Portail Promoteur (B2B)</button>
      <button class="btn btn-outline btn-sm btn-block mt" data-demo="admin@maskan.ma">🛡 Admin DariMax</button>
      <div class="smaller muted mt">Mot de passe commun : <code>demo1234</code></div>
    </div>
    <form id="login-form">
      <div class="field"><label>Email</label><input type="email" name="email" value="salima@example.com" required></div>
      <div class="field"><label>Mot de passe</label><input type="password" name="password" value="demo1234" required></div>
      <button class="btn btn-primary btn-block" type="submit">Se connecter</button>
    </form>
    <p class="text-center small mt">Pas de compte ? <a href="#/signup">Créer un compte</a></p>
  `);
  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const res = await API.post('/auth/login', { email: fd.get('email'), password: fd.get('password') });
      API.setToken(res.token); setUser(res.user);
      appUnlocked = true;
      toast('Bienvenue, ' + res.user.full_name.split(' ')[0] + ' !');
      location.hash = homeFor(res.user);
    } catch (err) { toast(err.message); }
  });
  document.querySelectorAll('[data-demo]').forEach(b => b.addEventListener('click', async () => {
    try {
      const res = await API.post('/auth/login', { email: b.getAttribute('data-demo'), password: 'demo1234' });
      API.setToken(res.token); setUser(res.user);
      appUnlocked = true;
      toast('Connexion démo : ' + res.user.full_name.split(' ')[0]);
      location.hash = homeFor(res.user);
    } catch (err) { toast(err.message); }
  }));
}

async function viewSignup() {
  await getMeta();
  document.getElementById('app').innerHTML = authShell(`
    <h2 class="text-center" style="font-size:1.15rem;margin-bottom:16px">Créer un compte</h2>
    <form id="signup-form">
      <div class="field"><label>Nom complet</label><input name="full_name" required></div>
      <div class="field"><label>Email</label><input type="email" name="email" required></div>
      <div class="field"><label>Téléphone</label><input name="phone" placeholder="+33…"></div>
      <div class="field"><label>Pays de résidence</label>
        <select name="resident_country">${countryOptions()}</select></div>
      <div class="field"><label>Budget (DH)</label><input type="number" name="budget" placeholder="1200000"></div>
      <div class="field"><label>Ville préférée</label>
        <select name="city_pref">${cityOptions()}</select></div>
      <div class="field"><label>Mot de passe</label><input type="password" name="password" minlength="6" required></div>
      <button class="btn btn-primary btn-block" type="submit">Créer mon compte</button>
    </form>
    <p class="text-center small mt">Déjà inscrit ? <a href="#/login">Se connecter</a></p>
  `);
  document.getElementById('signup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const res = await API.post('/auth/signup', {
        full_name: fd.get('full_name'), email: fd.get('email'), phone: fd.get('phone'),
        resident_country: fd.get('resident_country'), budget: Number(fd.get('budget')) || null,
        city_pref: fd.get('city_pref'), password: fd.get('password'),
      });
      API.setToken(res.token); setUser(res.user);
      appUnlocked = true;
      toast('Compte créé !');
      location.hash = '#/onboarding';
    } catch (err) { toast(err.message); }
  });
}

async function viewOnboarding() {
  await getMeta();
  document.getElementById('app').innerHTML = authShell(`
    <h2 class="text-center" style="font-size:1.1rem;margin-bottom:6px">Presque fini ✨</h2>
    <p class="text-center small muted" style="margin-bottom:16px">Affinons votre profil pour des recommandations personnalisées.</p>
    <form id="onb-form">
      <div class="field"><label>Budget total (DH)</label><input type="number" name="budget" value="${esc(State.user.budget || 1200000)}"></div>
      <div class="field"><label>Ville préférée</label>
        <select name="city_pref">${cityOptions(State.user.city_pref)}</select></div>
      <div class="field"><label>Type de projet</label>
        <select name="type"><option value="neuf">Neuf / VEFA</option><option value="ancien">Ancien</option></select></div>
      <button class="btn btn-primary btn-block" type="submit">Commencer la découverte</button>
    </form>
  `);
  document.getElementById('onb-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const res = await API.put('/me', { budget: Number(fd.get('budget')), city_pref: fd.get('city_pref'), onboarding_done: 1 });
      setUser(res.user);
      location.hash = '#/discover';
    } catch (err) { toast(err.message); }
  });
}

/* ============================================================
   DÉCOUVERTE
   ============================================================ */
async function viewDiscover() {
  const qs = ['q', 'min', 'max', 'status', 'city', 'beds', 'sort'].map(k => { const v = sessionStorage.getItem('maskan_s_' + k); return v ? `${k}=${encodeURIComponent(v)}` : ''; }).filter(Boolean).join('&');
  const [projects, favorites, dislikes] = await Promise.all([API.get('/projects' + (qs ? '?' + qs : '')), API.get('/favorites'), API.get('/dislikes')]);
  const favIds = new Set(favorites.map(f => f.id));
  const disIds = new Set(dislikes.map(d => d.id));
  State.projects = projects;

  await getMeta();
  let recs = [];
  if (State.user.role === 'buyer') {
    try { recs = (await API.post('/ai/recommend')).recommendations || []; } catch (e) { /* silencieux */ }
  }

  const modes = ['swipe', 'liste', 'carte'];
  const mode = sessionStorage.getItem('maskan_mode') || 'swipe';
  const card = State.user.city_pref ? State.user.city_pref : 'Rabat';

  let body = '';
  if (mode === 'swipe') {
    const deck = projects.filter(p => p.status !== 'livre' && !disIds.has(p.id));
    body = swipeHtml(deck, favIds);
  } else if (mode === 'liste') {
    body = listHtml(projects, favIds);
  } else {
    body = mapHtml(projects, favIds);
  }

  const activeFilters = ['q', 'min', 'max', 'status', 'city', 'beds', 'sort'].filter(k => sessionStorage.getItem('maskan_s_' + k));
  const badge = activeFilters.length ? `<span class="badge badge-gold ds">${activeFilters.length} filtre${activeFilters.length > 1 ? 's' : ''}</span>` : '';

  document.getElementById('app').innerHTML = shell('Découvrir', `
    ${State.user.email_verified !== 1 ? `
    <div class="alert alert-gold"><b>Activez votre compte</b> — confirmez votre adresse email pour pouvoir ouvrir un dossier d'achat.
      <div class="row mt" style="gap:8px"><button class="btn btn-outline btn-sm" data-action="resendVerify">Renvoyer le lien</button></div>
    </div>` : ''}
    <div class="alert alert-info"><b>Bonjour ${esc(State.user.full_name.split(' ')[0])}</b> 👋 — ${fmt(State.user.budget || 0)} DH, ${esc(card)}. <a href="#/profile">Ajuster</a></div>
    <a class="btn btn-gold btn-block" href="#/calcul">🧮 Calculer ma mensualité</a>
    ${recs.length ? `
    <div class="rec-wrap">
      <div class="rec-head"><span>✨ Recommandé pour toi</span><a class="smaller" href="#/assistant">Parler à l'assistant</a></div>
      <div class="rec-scroll">
        ${recs.map(r => `<a class="rec-card" href="#/project/${r.id}">
          ${projectArt({ ...r, images: [] })}
          <div class="rec-body"><b>${esc(r.name)}</b>
          <div class="smaller muted">${money(r.price_from)} · ${esc(r.city)}${r.district ? ' · ' + esc(r.district) : ''}</div>
          <div class="rec-reason">${esc(r.reason)}</div></div>
        </a>`).join('')}
      </div>
    </div>` : ''}
    <div class="seg">
      ${modes.map(m => `<button class="${mode === m ? 'active' : ''}" data-mode="${m}">${m === 'swipe' ? 'Swipe' : m === 'liste' ? 'Liste' : 'Carte'}</button>`).join('')}
    </div>
    <details class="card search-panel" style="margin-top:2px">
      <summary style="cursor:pointer;font-weight:700;font-size:.85rem">🔎 Recherche &amp; filtres <span class="muted normal">(${projects.length} résultat${projects.length > 1 ? 's' : ''})</span>${badge}</summary>
      <form id="search-form" class="mt">
        <div class="field"><label>Mot-clé (nom, ville, quartier, promoteur)</label><input name="q" placeholder="Ex : Yasmine, Bouskoura…" value="${esc(sessionStorage.getItem('maskan_s_q') || '')}"></div>
        <div class="row" style="gap:10px">
          <div class="field" style="flex:1"><label>Prix min (DH)</label><input type="number" name="min" placeholder="900000" value="${esc(sessionStorage.getItem('maskan_s_min') || '')}"></div>
          <div class="field" style="flex:1"><label>Prix max (DH)</label><input type="number" name="max" placeholder="1600000" value="${esc(sessionStorage.getItem('maskan_s_max') || '')}"></div>
        </div>
        <div class="row" style="gap:10px">
          <div class="field" style="flex:1"><label>Ville</label>
            <select name="city"><option value="">Toutes</option>${cityOptions(sessionStorage.getItem('maskan_s_city'))}</select></div>
          <div class="field" style="flex:1"><label>Chambres</label>
            <select name="beds"><option value="">Peu importe</option><option ${sessionStorage.getItem('maskan_s_beds') === '1' ? 'selected' : ''} value="1">1 ch. et +</option><option ${sessionStorage.getItem('maskan_s_beds') === '2' ? 'selected' : ''} value="2">2 ch. et +</option><option ${sessionStorage.getItem('maskan_s_beds') === '3' ? 'selected' : ''} value="3">3 ch. et +</option></select></div>
        </div>
        <div class="row" style="gap:10px">
          <div class="field" style="flex:1"><label>Statut</label>
            <select name="status"><option value="">Tous</option><option ${sessionStorage.getItem('maskan_s_status') === 'livre' ? 'selected' : ''} value="livre">Livré</option><option ${sessionStorage.getItem('maskan_s_status') === 'en_construction' ? 'selected' : ''} value="en_construction">Neuf / VEFA</option></select></div>
          <div class="field" style="flex:1"><label>Trier</label>
            <select name="sort"><option value="">Pertinence</option><option ${sessionStorage.getItem('maskan_s_sort') === 'price_asc' ? 'selected' : ''} value="price_asc">Prix croissant</option><option ${sessionStorage.getItem('maskan_s_sort') === 'price_desc' ? 'selected' : ''} value="price_desc">Prix décroissant</option><option ${sessionStorage.getItem('maskan_s_sort') === 'progress' ? 'selected' : ''} value="progress">Avancement</option><option ${sessionStorage.getItem('maskan_s_sort') === 'new' ? 'selected' : ''} value="new">Plus récents</option></select></div>
        </div>
        <button class="btn btn-primary btn-block" type="submit">Filtrer</button>
        <button class="btn btn-outline btn-block" type="button" id="search-clear">Réinitialiser</button>
      </form>
    </details>
    ${body}
    <div id="cmp-bar" hidden style="position:fixed;bottom:64px;left:12px;right:12px;z-index:60;background:var(--indigo);color:#fff;border-radius:14px;padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;box-shadow:0 10px 30px rgba(0,0,0,.35)">
      <div class="small"><b id="cmp-count">0</b> programme(s) à comparer</div>
      <button class="btn btn-gold btn-sm" id="cmp-go" disabled>Comparer →</button>
    </div>
  `, 'discover');

  document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
    sessionStorage.setItem('maskan_mode', b.getAttribute('data-mode'));
    router();
  }));

  const sf = document.getElementById('search-form');
  if (sf) sf.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(sf);
    for (const k of ['q', 'min', 'max', 'status', 'city', 'beds', 'sort']) sessionStorage.setItem('maskan_s_' + k, fd.get(k) || '');
    router();
  });
  const sc = document.getElementById('search-clear');
  if (sc) sc.addEventListener('click', () => {
    for (const k of ['q', 'min', 'max', 'status', 'city', 'beds', 'sort']) sessionStorage.removeItem('maskan_s_' + k);
    router();
  });

  const cmpBar = document.getElementById('cmp-bar');
  if (cmpBar) {
    const sel = JSON.parse(sessionStorage.getItem('maskan_cmp') || '[]');
    const c = document.getElementById('cmp-count');
    const go = document.getElementById('cmp-go');
    if (c) c.textContent = sel.length;
    if (go) go.disabled = sel.length < 2;
    cmpBar.hidden = !sel.length;
    if (go) go.addEventListener('click', () => location.hash = '#/compare');
  }
}

async function viewCompare() {
  const sel = JSON.parse(sessionStorage.getItem('maskan_cmp') || '[]');
  if (sel.length < 2) { toast('Sélectionnez au moins 2 programmes (bouton ⇄ Comparer)'); return location.hash = '#/discover'; }
  const rows = await API.post('/projects/compare', { ids: sel });
  const rowsHtml = (k, f) => rows.map(r => `<td>${f ? f(r) : esc(r[k])}</td>`).join('');
  document.getElementById('app').innerHTML = shell('Comparateur', `
    <div class="alert alert-info mb">Comparaison de ${rows.length} programmes — décidez en confiance.</div>
    <div class="table-wrap" style="overflow-x:auto">
      <table class="cmp-table" style="width:100%;border-collapse:collapse;font-size:.82rem">
        <tr><th class="row-head" style="text-align:left;padding:8px">Critère</th>${rows.map(r => `<th style="padding:8px;text-align:left"><a href="#/project/${r.id}">${esc(r.name)}</a><div class="smaller muted">${esc(r.city)} · ${esc(r.promoter_name)}</div></th>`).join('')}</tr>
        <tr><td class="row-head">Prix</td>${rowsHtml('price_from', money)}</tr>
        <tr><td class="row-head">Prix / m²</td>${rowsHtml('price_per_m2', (r) => money(r.price_per_m2))}</tr>
        <tr><td class="row-head">Statut</td>${rowsHtml('status', (r) => r.status === 'livre' ? 'Livré' : 'Neuf / VEFA')}</tr>
        <tr><td class="row-head">Avancement chantier</td>${rowsHtml('progress', (r) => r.progress + '%')}</tr>
        <tr><td class="row-head">Unités dispo.</td>${rowsHtml('available_units')}</tr>
        <tr><td class="row-head">Vendues</td>${rowsHtml('units_sold')}</tr>
        <tr><td class="row-head">Chambres min.</td>${rowsHtml('min_bedrooms')}</tr>
        <tr><td class="row-head">Vérifié DariMax</td>${rowsHtml('verified', (r) => r.verified ? '✅' : '⏳')}</tr>
        <tr><td class="row-head">Équipements</td>${rows.map(r => `<td class="small muted">${esc((r.amenities || []).slice(0, 4).join(' · '))}</td>`).join('')}</tr>
      </table>
    </div>
    <button class="btn btn-outline btn-block mt" data-cmp="clear">🗑 Vider la sélection</button>
  `, 'discover', { back: '#/discover' });

  document.querySelector('[data-cmp="clear"]').addEventListener('click', () => {
    sessionStorage.removeItem('maskan_cmp');
    location.hash = '#/discover';
  });
}

function swipeHtml(projects, favIds) {
  if (!projects.length) return `<div class="empty"><span class="em">🏙</span>Aucun programme pour l'instant.</div>`;
  return `
    <div class="swipe-stack">
      ${projects.map((p, i) => `
        <div class="swipe-card" data-swipe-id="${p.id}" style="z-index:${100 - i};${i === 0 ? '' : 'transform:scale(0.95) translateY(10px)'}">
          ${projectArt(p)}
          <div class="stamp"><span class="s-like">Like</span><span class="s-dislike">Dislike</span></div>
          <div style="padding:14px 16px 8px">
            <div class="row between"><b>${money(p.price_from)}</b><span class="small muted">${esc(p.city)} · ${esc(p.district || '')}</span></div>
            <div class="small muted mt">${esc(p.description || '').slice(0, 110)}…</div>
            <div class="progress mt"><div class="bar" style="width:${p.progress}%"></div></div>
            <div class="small muted mt">Chantier ${p.progress}% · livraison ${p.delivery_date || '—'}</div>
          </div>
          <div class="row" style="padding:0 16px 12px;gap:8px">
            <button class="btn btn-outline btn-sm" style="flex:1" data-action="cmp" data-id="${p.id}" data-name="${esc(p.name)}">⇄ Comparer</button>
            <button class="btn btn-primary btn-sm" style="flex:1" data-swipe="like" title="Ouvrir le dossier">Voir le dossier</button>
          </div>
        </div>`).join('')}
    </div>
    <div class="swipe-actions">
      <button class="swipe-pass" data-swipe="dislike" title="Je n'aime pas">✕</button>
      <button class="swipe-save" data-swipe="save" title="J'aime (favoris)">❤</button>
      <button class="swipe-like" data-swipe="like" title="Ouvrir le dossier">✓</button>
    </div>
    <p class="swipe-hint">Glissez la carte : ➡ j'aime · ⬅ je n'aime pas · un simple tap ouvre le dossier · boutons : ✕ n'aime pas · ❤ j'aime · ✓ dossier</p>
  `;
}

function listHtml(projects, favIds) {
  if (!projects.length) return `<div class="empty"><span class="em">🏙</span>Aucun programme trouvé.</div>`;
  const sel = JSON.parse(sessionStorage.getItem('maskan_cmp') || '[]');
  const cmp = new Set(sel);
  return `<div class="stack">` + projects.map(p => `
    <div class="proj-card">
      ${projectArt(p)}
      <div class="proj-body">
        <div class="row between"><h3>${esc(p.name)}</h3><span class="proj-price">${money(p.price_from)}</span></div>
        <div class="proj-meta"><span>📍 ${esc(p.city)} ${p.district ? '· ' + esc(p.district) : ''}</span><span>🏗 ${p.progress}%</span><span>📅 ${esc(p.delivery_date || '—')}</span></div>
        <div class="row mt wrap">
          <a class="btn btn-primary btn-sm" href="#/project/${p.id}">Voir le dossier</a>
          <button class="btn btn-outline btn-sm" data-action="favorite" data-id="${p.id}" data-fav="${favIds.has(p.id) ? 1 : 0}">${favIds.has(p.id) ? '❤ Retiré des favoris' : '♡ Favoris'}</button>
          <button class="btn btn-sm ${cmp.has(p.id) ? 'btn-gold' : 'btn-outline'}" data-action="cmp" data-id="${p.id}" data-name="${esc(p.name)}">${cmp.has(p.id) ? '✓ Comparé' : '⇄ Comparer'}</button>
        </div>
      </div>
    </div>`).join('') + `</div>`;
}

function mapHtml(projects, favIds) {
  return `
    <div class="card text-center">
      <div class="muted small">Carte interactive des programmes</div>
      <div style="height:300px;border-radius:12px;background:linear-gradient(135deg,#e8eef5,#d4dde8);margin-top:10px;display:grid;place-items:center;position:relative">
        ${projects.map(p => `
          <a href="#/project/${p.id}" style="position:absolute;left:${25 + (p.longitude ? (p.longitude + 7.7) * 60 % 60 : 10)}%;top:${20 + (p.latitude ? (33.6 - p.latitude) * 40 % 60 : 10)}%;transform:translate(-50%,-50%);background:var(--indigo);color:#fff;font-size:.72rem;font-weight:700;border-radius:999px;padding:5px 10px;box-shadow:0 4px 10px rgba(0,0,0,.25);z-index:2">📍 ${esc(p.city.split('').slice(0, 8).join(''))}</a>
        `).join('')}
        <span class="small muted">(vue illustrative — intégration Google Maps en production)</span>
      </div>
    </div>
    <div class="stack">${listHtml(projects, favIds)}</div>`;
}

/* Swipe : gestion tactile + boutons */
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-swipe]');
  if (!btn) return;
  const cards = [...document.querySelectorAll('.swipe-card')];
  const top = cards[0];
  if (!top) return;
  const act = btn.getAttribute('data-swipe');
  if (act === 'dislike') { const id = top.getAttribute('data-swipe-id'); API.post('/dislikes/' + id).then(() => { toast('Dislike ✕'); nextSwipe(); }); }
  else if (act === 'save') { const id = top.getAttribute('data-swipe-id'); API.post('/favorites/' + id).then(() => { toast('Ajouté aux favoris ❤'); nextSwipe(); }); }
  else if (act === 'like') { location.hash = '#/project/' + top.getAttribute('data-swipe-id'); }
});
/* Swipe : pointer events (souris + tactile) */
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (e.target.closest('[data-swipe]')) return;
  if (e.target.closest('button, a, input, select')) return;
  const card = e.target.closest('.swipe-card');
  if (!card) return;
  card._drag = { x: e.clientX, y: e.clientY, active: false };
  card._pid = e.pointerId;
  try { card.setPointerCapture(e.pointerId); } catch (_) { }
});
document.addEventListener('pointermove', (e) => {
  const card = e.target.closest ? e.target.closest('.swipe-card') : null;
  if (!card || !card._drag || card._pid !== e.pointerId) return;
  const dx = e.clientX - card._drag.x;
  const dy = e.clientY - card._drag.y;
  if (!card._drag.active && Math.hypot(dx, dy) < 8) return;
  if (!card._drag.active) { card._drag.active = true; card.classList.add('dragging'); }
  e.preventDefault();
  card.classList.toggle('liking', dx > 40);
  card.classList.toggle('passing', dx < -40);
  card.style.transform = `translateX(${dx}px) rotate(${dx / 25}deg)`;
}, { passive: false });
document.addEventListener('pointerup', (e) => {
  const card = e.target.closest ? e.target.closest('.swipe-card') : null;
  if (!card || !card._drag || card._pid !== e.pointerId) return;
  const dx = e.clientX - card._drag.x;
  const wasDrag = card._drag.active;
  card._drag = null; card._pid = null;
  card.classList.remove('dragging', 'liking', 'passing');
  if (wasDrag) {
    if (dx > 90) { card.style.transform = 'translateX(120%) rotate(12deg)'; setTimeout(() => { API.post('/favorites/' + card.getAttribute('data-swipe-id')).then(() => { toast('J\'aime ❤'); nextSwipe(); }); }, 200); }
    else if (dx < -90) { card.style.transform = 'translateX(-120%) rotate(-12deg)'; setTimeout(() => { API.post('/dislikes/' + card.getAttribute('data-swipe-id')).then(() => { toast('Dislike ✕'); nextSwipe(); }); }, 200); }
    else card.style.transform = '';
  } else {
    location.hash = '#/project/' + card.getAttribute('data-swipe-id');
  }
});
document.addEventListener('pointercancel', (e) => {
  const card = e.target.closest ? e.target.closest('.swipe-card') : null;
  if (card && card._drag && card._pid === e.pointerId) {
    card._drag = null; card._pid = null;
    card.classList.remove('dragging', 'liking', 'passing');
    card.style.transform = '';
  }
});
function nextSwipe() {
  const stack = document.querySelector('.swipe-stack');
  if (!stack) return;
  stack.querySelector('.swipe-card')?.remove();
  if (!stack.querySelector('.swipe-card')) {
    document.querySelector('.swipe-actions')?.remove();
    document.querySelector('.swipe-hint')?.remove();
    stack.innerHTML = `<div class="empty" style="padding:80px 0"><span class="em">🎉</span>Vous avez tout vu.<br><a href="#/favorites">Voir mes favoris</a></div>`;
  }
}

/* ============================================================
   FICHE PROJET
   ============================================================ */
async function viewProject(id) {
  const [p, favorites, purchase] = await Promise.all([
    API.get('/projects/' + id),
    API.get('/favorites'),
    API.get('/purchase'),
  ]);
  const isFav = favorites.some(f => f.id === p.id);
  const hasPurchase = (purchase.purchases || []).some(x => x.project_id === p.id);

  const imgs = (Array.isArray(p.images) ? p.images : []).filter(i => typeof i === 'string' && i.startsWith('/'));

  const tabs = ['details', 'plans', 'visite', 'promoteur'];
  const content = `
    ${projectArt(p)}
    ${imgs.length ? `<div class="card">
      <div class="row between"><h3 class="sub">Photos du programme</h3><span class="badge badge-neutral">${imgs.length}</span></div>
      <div class="photo-strip">${imgs.map((u, i) => `<img class="photo-thumb" src="${esc(u)}" alt="Photo ${i + 1}" data-full="${esc(u)}" loading="lazy">`).join('')}</div>
    </div>` : ''}
    <div class="card">
      <div class="row between" style="align-items:flex-start">
        <div><h1 style="font-size:1.25rem">${esc(p.name)}</h1>
        <div class="small muted">${esc(p.promoter_name)} · ${esc(p.city)} ${p.district ? '· ' + esc(p.district) : ''}</div></div>
        <div class="text-center"><div class="proj-price">${money(p.price_from)}</div><div class="smaller muted">à partir de</div></div>
      </div>
      <div class="row wrap mt" style="gap:6px">
        <span class="badge badge-verified">● Vérifié DariMax</span>
        <span class="badge badge-gold">${p.units_total} logements · ${p.available_units} dispo.</span>
        <span class="badge badge-violet">Neuf / VEFA</span>
      </div>
      <a class="btn btn-outline btn-block mt" href="#/calcul?p=${p.price_from}&project=${p.id}">🧮 Simuler le financement
</a>
      <div class="mt"><div class="progress"><div class="bar" style="width:${p.progress}%"></div></div>
      <div class="small muted mt">Avancement ${p.progress}% · livraison prévue ${esc(p.delivery_date || '—')}</div></div>
    </div>

    <div class="seg">${tabs.map(t => `<button data-ptab="${t}" class="${t === 'details' ? 'active' : ''}">${t === 'details' ? 'Détails' : t === 'plans' ? 'Plans & prix' : t === 'visite' ? 'Visites' : 'Promoteur'}</button>`).join('')}</div>

    <div data-ptab-panel="details">
      <div class="card">
        <h3 class="sub">Description</h3>
        <p class="small">${esc(p.description || '')}</p>
        <h3 class="sub mt">Équipements</h3>
        <div class="row wrap">${(p.amenities || []).map(a => `<span class="badge badge-neutral">${esc(a)}</span>`).join('') || '<span class="small muted">—</span>'}</div>
        <h3 class="sub mt">Vérification DariMax</h3>
        <div class="stack">
          <div class="doc"><div class="di">TF</div><div><b class="small">Titre foncier & lotir</b><div class="smaller muted">ANCFCC · conforme</div></div><span class="badge badge-verified ds">OK</span></div>
          <div class="doc"><div class="di">PC</div><div><b class="small">Permis de construire</b><div class="smaller muted">Agence urbaine · vérifiable</div></div><span class="badge badge-verified ds">OK</span></div>
          <div class="doc"><div class="di">RC</div><div><b class="small">Promoteur vérifié</b><div class="smaller muted">Registre du commerce · ${esc(p.promoter_name)}</div></div><span class="badge badge-verified ds">OK</span></div>
          <div class="doc"><div class="di">VP</div><div><b class="small">Visite physique datée</b><div class="smaller muted">${esc(p.verified_date || 'récente')} · valide 30 jours</div></div><span class="badge badge-verified ds">OK</span></div>
        </div>
        <div class="quote mt">Ce badge repose sur une liste opposable de contrôles. DariMax ne garantit pas la livraison et ne détient aucun fonds : il prouve les contrôles exécutés, par quelle source et quand.</div>
      </div>
    </div>

    <div data-ptab-panel="plans" hidden>
      <div class="card">
        <h3 class="sub">Logements disponibles</h3>
        ${(p.properties || []).filter(x => x.available).map(x => `
          <div class="doc"><div class="di">${x.bedrooms}P</div>
            <div><b class="small">Lot ${esc(x.lot)} · étage ${x.floor}</b><div class="smaller muted">${x.bedrooms} ch. · ${x.area} m²</div></div>
            <div class="text-right ds"><b>${money(x.price)}</b></div></div>`).join('') || '<div class="small muted">Plus de logements disponibles.</div>'}
        <h3 class="sub mt">Appels de fonds par phase</h3>
        <div class="small">
          <div class="row between"><span>Réservation</span><b>5 %</b></div>
          <div class="row between"><span>Gros œuvre</span><b>25 %</b></div>
          <div class="row between"><span>Étanchéité</span><b>20 %</b></div>
          <div class="row between"><span>Second œuvre</span><b>20 %</b></div>
          <div class="row between"><span>Livraison</span><b>30 %</b></div>
        </div>
        <p class="smaller muted mt">Aucune avance sans jalon de chantier vérifié par DariMax.</p>
      </div>
    </div>

    <div data-ptab-panel="visite" hidden>
      <div class="card">
        <h3 class="sub">Réserver une visite</h3>
        <form id="visit-form">
          <div class="grid-2">
            <div class="field"><label>Date</label><input type="date" name="date" id="visit-date" value="${new Date(Date.now() + 86400000).toISOString().slice(0, 10)}" min="${new Date().toISOString().slice(0, 10)}"></div>
            <div class="field"><label>Heure (9h–17h)</label>
              <select name="slot" id="visit-slot">${visitSlotOptions()}</select></div>
          </div>
          <div class="field"><label>Type</label>
            <select name="type"><option value="physique">Visite physique</option><option value="virtuel">Visite virtuelle 3D</option></select></div>
          <div class="field"><label>Notes (optionnel)</label><textarea name="notes" rows="2" placeholder="Disponibilités, questions…"></textarea></div>
          <button class="btn btn-primary btn-block" type="submit">Réserver la visite</button>
        </form>
      </div>
    </div>

    <div data-ptab-panel="promoteur" hidden>
      <div class="card">
        <h3 class="sub">${esc(p.promoter_name)}</h3>
        <div class="row wrap" style="gap:6px">
          <span class="badge badge-verified">● Vérifié · registre à jour</span>
          <span class="badge badge-verified">● 3 programmes livrés à l'heure</span>
        </div>
        <div class="divider"></div>
        <div class="small muted">Limite de transparence : il n'existe pas encore de source publique centralisant les chantiers abandonnés au Maroc. DariMax rend cette donnée visible programme par programme.</div>
      </div>
    </div>

    <div class="card">
      ${hasPurchase
        ? `<a class="btn btn-primary btn-block" href="#/purchase">Voir mon dossier d'achat →</a>`
        : `<button class="btn btn-primary btn-block" data-action="startPurchase" data-id="${p.id}">Commencer mon achat</button>`}
      <button class="btn btn-outline btn-block mt" data-action="favorite" data-id="${p.id}" data-fav="${isFav ? 1 : 0}">${isFav ? '❤ Retiré des favoris' : '♡ Ajouter aux favoris'}</button>
    </div>`;

  document.getElementById('app').innerHTML = shell(p.name, content, 'discover', { back: '#/discover' });

  document.querySelectorAll('[data-ptab]').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('[data-ptab]').forEach(x => x.classList.remove('active'));
    b.classList.add('active');
    const t = b.getAttribute('data-ptab');
    document.querySelectorAll('[data-ptab-panel]').forEach(panel => panel.hidden = panel.getAttribute('data-ptab-panel') !== t);
  }));

  document.querySelectorAll('.photo-thumb').forEach(t => t.addEventListener('click', () => {
    const lb = document.createElement('div');
    lb.className = 'lightbox';
    const img = document.createElement('img');
    img.alt = '';
    img.src = t.getAttribute('data-full');
    lb.appendChild(img);
    lb.addEventListener('click', () => lb.remove());
    document.body.appendChild(lb);
  }));

  const form = document.getElementById('visit-form');
  if (form) {
    const vDate = document.getElementById('visit-date');
    const vSlot = document.getElementById('visit-slot');
    refreshVisitSlots(p.id, vDate.value, vSlot);
    vDate.addEventListener('change', () => refreshVisitSlots(p.id, vDate.value, vSlot));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      try {
        await API.post('/visits', {
          project_id: p.id, date: fd.get('date'), slot: fd.get('slot'),
          type: fd.get('type'), notes: fd.get('notes'),
        });
        toast('Visite réservée et confirmée ✅');
        location.hash = '#/visits';
      } catch (err) { toast(err.message); }
    });
  }
}

/* ============================================================
   FAVORIS / VISITES
   ============================================================ */
async function viewFavorites() {
  const favs = await API.get('/favorites');
  document.getElementById('app').innerHTML = shell('Mes favoris', favs.length
    ? `<div class="stack">${favs.map(p => `
        <div class="proj-card">
          ${projectArt(p)}
          <div class="proj-body">
            <div class="row between"><h3>${esc(p.name)}</h3><span class="proj-price">${money(p.price_from)}</span></div>
            <div class="row mt wrap">
              <a class="btn btn-primary btn-sm" href="#/project/${p.id}">Voir</a>
              <button class="btn btn-outline btn-sm" data-action="favorite" data-id="${p.id}" data-fav="1">Retirer</button>
            </div>
          </div>
        </div>`).join('')}</div>`
    : `<div class="empty"><span class="em">❤</span>Aucun favori pour l'instant.<br>Sauvegardez des programmes dans Découvrir.</div>`, 'profile');
}

async function viewVisits() {
  const visits = await API.get('/visits');
  document.getElementById('app').innerHTML = shell('Mes visites', visits.length
    ? `<div class="stack">${visits.map(v => `
        <div class="list-row"><div class="av">${v.type === 'virtuel' ? '🎥' : '🏠'}</div>
          <div class="lr"><h4>${esc(v.project_name)}</h4>
            <div class="ls">${esc(v.date)} · ${esc(v.slot)} · ${v.type === 'virtuel' ? 'Visite virtuelle' : 'Visite physique'} · ${esc(v.promoter_name)}</div></div>
          <span class="badge badge-gold">${esc(v.status)}</span></div>`).join('')}</div>
        <a class="btn btn-outline btn-block" href="#/discover">Réserver une autre visite</a>`
    : `<div class="empty"><span class="em">📅</span>Aucune visite planifiée.<br><a href="#/discover">Découvrir des programmes</a></div>`, 'profile');
}

/* ============================================================
   MON ACHAT
   ============================================================ */
async function viewPurchase() {
  const data = await API.get('/purchase');
  const purchases = data.purchases || [];
  if (!purchases.length) {
    document.getElementById('app').innerHTML = shell('Mon achat', `
      <div class="empty"><span class="em">📁</span>Aucun dossier d'achat.<br>
      <a class="btn btn-primary mt" href="#/discover">Découvrir un programme</a></div>`, 'purchase');
    return;
  }

  document.getElementById('app').innerHTML = shell('Mon achat', `
    <div class="row between mb">
      <b>${purchases.length} dossier${purchases.length > 1 ? 's' : ''} d'achat</b>
      <a class="btn btn-gold btn-sm" href="#/discover">+ Nouveau dossier</a>
    </div>
    ${purchases.map(pu => purchaseCard(pu)).join('')}
  `, 'purchase');

  document.querySelectorAll('[data-action="advance"]').forEach(b => b.addEventListener('click', async () => {
    const step = b.getAttribute('data-step');
    const pid = b.getAttribute('data-pid');
    try {
      await API.post('/purchase/step', { step, action: 'complete', purchase_id: Number(pid) });
      toast('Étape envoyée pour validation ✅');
      router();
    } catch (e) { toast(e.message); }
  }));
  document.querySelectorAll('[data-action="uploadDoc"]').forEach(b => b.addEventListener('click', async () => {
    try {
      await API.post('/purchase/doc', { doc_type: b.getAttribute('data-type'), purchase_id: Number(b.getAttribute('data-pid')) });
      toast('Document envoyé pour validation');
      router();
    } catch (e) { toast(e.message); }
  }));
  document.querySelectorAll('.visit-step-form').forEach(f => {
    const projId = f.getAttribute('data-project');
    const pid = f.getAttribute('data-pid');
    const dateEl = f.querySelector('[name=date]');
    const slotEl = f.querySelector('[name=slot]');
    refreshVisitSlots(projId, dateEl.value, slotEl);
    dateEl.addEventListener('change', () => refreshVisitSlots(projId, dateEl.value, slotEl));
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await API.post('/visits', { project_id: Number(projId), date: dateEl.value, slot: slotEl.value });
        toast('Visite confirmée automatiquement ✅ En attente de validation admin');
        router();
      } catch (err) { toast(err.message); }
    });
  });
}

const STEP_ORDER = ['selection', 'visite', 'credit', 'assurance', 'notaire', 'signature', 'installation'];
const VISIT_SLOTS = Array.from({ length: 9 }, (_, i) => String(i + 9).padStart(2, '0') + ':00');
const MONTHS_FR = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
const DAYS_FR = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const visitSlotOptions = () => VISIT_SLOTS.map(s => `<option value="${s}">${s}</option>`).join('');
function promoterVisitCard(v) {
  return `
    <div class="card visit-req">
      <div class="row">
        <div class="av av-gold">${initials(v.full_name)}</div>
        <div class="lr">
          <h4>${esc(v.full_name)} <span class="badge badge-neutral">${esc(v.resident_country || '')}</span></h4>
          <div class="ls">🚪 souhaite visiter <b>« ${esc(v.project_name)} »</b> · ${esc(v.city)}</div>
          <div class="ls small mt">${esc(v.email)}${v.notes ? ' · « ' + esc(v.notes) + ' »' : ''}</div>
        </div>
      </div>
      <div class="row wrap mt" style="gap:8px">
        <span class="badge badge-navy">📅 ${esc(v.date)}</span>
        <span class="badge badge-gold">🕙 ${esc(v.slot)}</span>
        <span class="badge ${v.type === 'virtuel' ? 'badge-neutral' : 'badge-verified'}">${v.type === 'virtuel' ? '💻 Visite virtuelle' : '🏠 Visite physique'}</span>
        ${v.status === 'confirmee' ? '<span class="badge badge-verified">✓ Confirmée</span>' : ''}
      </div>
    </div>`;
}
async function refreshVisitSlots(projectId, date, selectEl) {
  if (!selectEl || !date) return;
  try {
    const taken = await API.get(`/visits/slots?project_id=${projectId}&date=${date}`);
    const was = selectEl.value;
    selectEl.querySelectorAll('option').forEach(o => {
      const t = taken.includes(o.value);
      o.disabled = t;
      o.textContent = o.value + (t ? ' · réservé' : '');
    });
    if (taken.includes(was)) {
      const free = [...selectEl.querySelectorAll('option')].find(o => !o.disabled);
      if (free) selectEl.value = free.value;
    }
  } catch (e) { /* silencieux */ }
}

function purchaseCard(pu) {
  const { project, steps, docs } = pu;
  const ordered = [...steps].sort((a, b) => STEP_ORDER.indexOf(a.step) - STEP_ORDER.indexOf(b.step));
  const doneCount = ordered.filter(s => s.status === 'valide').length;
  const currentIdx = ordered.findIndex(s => s.status !== 'valide');
  const isDone = pu.status === 'termine';
  const hasPending = ordered.some(s => s.status === 'en_attente_validation' || s.status === 'rejete');

  const stepper = `<div class="stepper">${ordered.map((s, i) => `
    <div class="step ${s.status === 'valide' ? 'done' : s.status === 'en_attente_validation' ? 'pending' : s.status === 'rejete' ? 'rejected' : i === currentIdx ? 'current' : ''}"><span class="sd"></span><span class="sl">${STEP_LABELS[s.step]}</span></div>`).join('')}</div>`;

  const current = ordered[currentIdx] || ordered[ordered.length - 1];
  const currentCard = isDone ? '' : stepCard(current, project, pu.id);
  const mabrouk = isDone ? mabroukCard(project, pu) : '';
  const badge = isDone ? '<span class="badge badge-verified">Propriété acquise 🎉</span>'
    : hasPending ? '<span class="badge badge-gold">En attente admin</span>'
    : '<span class="badge badge-navy">Dossier actif</span>';

  return `
    ${mabrouk}
    <div class="card">
      <div class="row between mb"><b>${esc(project.name)}</b>${badge}</div>
      <div class="small muted mb">${esc(project.city)} · ${money(project.price_from)}${doneCount === ordered.length ? ' · 7/7 étapes approuvées' : ` · ${doneCount}/7 approuvées`}</div>
      ${stepper}
    </div>
    <div id="purchase-current-${pu.id}">${currentCard}</div>
    <h2 class="sec">Documents du dossier</h2>
    <div class="stack">${docs.map(d => `
      <div class="doc"><div class="di">DOC</div>
        <div><b class="small">${esc(d.label)}</b><div class="smaller muted">${docStatusLabel(d.status)}</div></div>
        ${d.status === 'manquant' ? `<button class="btn btn-outline btn-sm ds" data-action="uploadDoc" data-type="${d.doc_type}" data-pid="${pu.id}">Téléverser</button>` : `<span class="badge ${d.status === 'valide' ? 'badge-verified' : d.status === 'en_attente' ? 'badge-gold' : 'badge-red'} ds">${d.status === 'valide' ? 'Validé' : d.status === 'en_attente' ? 'En attente' : 'Refusé'}</span>`}</div>`).join('')}</div>
    ${isDone ? '' : `
    <h2 class="sec">Actions</h2>
    <div class="stack">
      <a class="btn btn-outline btn-block" href="#/insurance">🏥 Comparer les assurances</a>
      <a class="btn btn-outline btn-block" href="#/services">🛠 Services après achat</a>
      <a class="btn btn-outline btn-block" href="#/chat">💬 Contacter ${esc(project.promoter_name)}</a>
    </div>`}
  `;
}

function stepCard(step, project, pid) {
  const map = {
    selection: ['✅', 'Votre projet est sélectionné.', ''],
    visite: ['📅', 'Choisissez votre créneau (9h–17h, chaque heure) — confirmation automatique, un créneau ne peut être pris qu\'une fois par programme.', `
      <form class="visit-step-form mt" data-project="${project.id}" data-pid="${pid}">
        <div class="grid-2">
          <div class="field"><label>Date</label><input type="date" name="date" value="${new Date(Date.now() + 86400000).toISOString().slice(0, 10)}" min="${new Date().toISOString().slice(0, 10)}" required></div>
          <div class="field"><label>Heure</label><select name="slot">${visitSlotOptions()}</select></div>
        </div>
        <button class="btn btn-primary btn-block btn-sm" type="submit">📅 Réserver ma visite (confirmée d'office)</button>
      </form>
      <a class="btn btn-outline btn-sm mt" href="#/visits">Mes visites</a>`],
    credit: ['🏦', 'Complétez votre dossier de financement. Test de capacité et transmission aux banques partenaires.', `<button class="btn btn-primary btn-sm" data-action="advance" data-step="credit" data-pid="${pid}">Déclarer le crédit accordé</button>`],
    assurance: ['🏥', 'Choisissez votre assurance emprunteur parmi les offres comparées.', `<a class="btn btn-primary btn-sm" href="#/insurance">Comparer les assurances</a>`],
    notaire: ['📜', 'Préparez l\'acte. Procuration et documents partagés avec l\'étude notariale.', `<a class="btn btn-outline btn-sm" href="#/chat">Contacter le notaire</a>`],
    signature: ['✍️', 'Signature de l\'acte chez le notaire puis remise des clés.', ''],
    installation: ['🛠', 'Débloquez les services d\'installation (internet, déménagement, meubles).', `<a class="btn btn-primary btn-sm" href="#/services">Voir les services</a>`],
  };
  if (step.status === 'en_attente_validation') {
    return `
      <div class="card" style="border-left:4px solid var(--coral)">
        <div class="row"><span style="font-size:1.6rem">⏳</span>
          <div><b class="small" style="color:#9a3412">Étape : ${STEP_LABELS[step.step]}</b>
          <div class="small muted">En attente d'approbation par l'équipe DariMax. Vous serez notifié dès qu'elle sera validée.</div></div></div>
        <div class="mt"><span class="badge badge-gold">⏳ En attente de validation</span></div>
      </div>`;
  }
  if (step.status === 'rejete') {
    return `
      <div class="card" style="border-left:4px solid var(--red)">
        <div class="row"><span style="font-size:1.6rem">⚠️</span>
          <div><b class="small" style="color:var(--red)">Étape : ${STEP_LABELS[step.step]}</b>
          <div class="small muted">${esc(step.comment || 'Votre demande nécessite des corrections.')}</div></div></div>
        <div class="mt"><button class="btn btn-primary btn-sm" data-action="advance" data-step="${step.step}" data-pid="${pid}">Soumettre à nouveau</button></div>
      </div>`;
  }
  const [ic, txt, act] = map[step.step] || ['•', '', ''];
  return `
    <div class="card" style="border-left:4px solid var(--indigo)">
      <div class="row"><span style="font-size:1.6rem">${ic}</span>
        <div><b class="small" style="color:var(--indigo)">Étape : ${STEP_LABELS[step.step]}</b>
        <div class="small muted">${txt}</div></div></div>
      ${act ? `<div class="mt">${act}</div>` : ''}
    </div>`;
}
function mabroukCard(project, purchase) {
  const conf = Array.from({ length: 16 }, (_, i) =>
    `<i style="left:${(i * 6.3 + 4) % 96}%;animation-duration:${(2.6 + (i % 5) * 0.4)}s;animation-delay:${(i % 7) * 0.35}s;background:${['#fb923c', '#f97316', '#818cf8', '#ffffff'][i % 4]}"></i>`).join('');
  const property = project;
  const purchased = purchase.created_at;
  return `
    <div class="mabrouk">
      <div class="confetti">${conf}</div>
      <span class="mk">🔑</span>
      <h2>Mabrouk <b>${esc((State.user && State.user.full_name) || '')}</b> ! 🎉</h2>
      <p>Votre dossier est complet et approuvé. Votre propriété est officiellement à vous.</p>
      <div class="mp-prop">
        <div class="mp-name">🏢 ${esc(property.name)}</div>
        <div class="mp-sub">📍 ${esc(property.city)}${property.district ? ' · ' + esc(property.district) : ''} · ${esc(property.promoter_name || 'Promoteur partenaire')}</div>
        <div class="mp-row"><span>Prix de départ</span><b>${money(property.price_from)}</b></div>
        <div class="mp-row"><span>Dossier ouvert</span><b>${esc((purchased || '').slice(0, 10))}</b></div>
        <div class="mp-row"><span>Statut</span><b>Propriété acquise 🎉</b></div>
      </div>
      <div class="mabrouk-done">
        <span class="badge badge-verified">✅ Approuvé par DariMax</span>
        <a class="btn btn-gold btn-sm" href="#/services">🛠 Réserver vos services</a>
      </div>
    </div>`;
}
function docStatusLabel(s) {
  return s === 'manquant' ? 'Manquant' : s === 'en_attente' ? 'En cours de validation' : 'Validé';
}

/* ============================================================
   ASSURANCE / SERVICES / PAIEMENTS
   ============================================================ */
async function viewInsurance() {
  const [offers, purchase] = await Promise.all([API.get('/insurance/offers'), API.get('/purchase')]);
  const dossiers = purchase.purchases || [];
  const hasPurchase = dossiers.length > 0;
  const pid = dossiers.length ? dossiers[0].id : null;
  document.getElementById('app').innerHTML = shell('Assurance emprunteur', `
    ${!hasPurchase ? '<div class="alert alert-gold">💡 Activez d\'abord un dossier d\'achat pour comparer les assurances.</div>' : ''}
    <div class="alert alert-info">Après accord de crédit, l'assurance emprunteur est obligatoire. Comparez les offres des compagnies partenaires et souscrivez celle de votre choix.</div>
    ${offers.map(o => `
      <div class="card">
        <div class="row between"><b>${esc(o.company)}</b>
          <div class="text-center"><b style="color:var(--indigo)">${(o.monthly_rate * 100).toFixed(1)} %</b><div class="smaller muted">/mois</div></div></div>
        <div class="small muted mt">${esc(o.coverage)}</div>
        <div class="row wrap mt" style="gap:6px">${(o.highlights || []).map(h => `<span class="badge badge-neutral">${esc(h)}</span>`).join('')}</div>
        <button class="btn btn-primary btn-block mt" data-action="chooseInsurance" data-company="${esc(o.company)}">Souscrire cette offre</button>
      </div>`).join('')}
  `, 'purchase', { back: '#/purchase' });

  document.querySelectorAll('[data-action="chooseInsurance"]').forEach(b => b.addEventListener('click', async () => {
    try {
      await API.post('/purchase/insurance', { company: b.getAttribute('data-company'), purchase_id: pid });
      toast('Assurance souscrite 🏥');
      location.hash = '#/purchase';
    } catch (e) { toast(e.message); }
  }));
}

async function viewServices() {
  const services = await API.get('/services');
  const types = [...new Set(services.map(s => s.type))];
  document.getElementById('app').innerHTML = shell('Services après achat', `
    <div class="alert alert-info">Ces services se débloquent après la signature / remise des clés. Réservez et payez directement sur DariMax.</div>
    ${types.map(t => `
      <h2 class="sec">${t.charAt(0).toUpperCase() + t.slice(1)}</h2>
      ${services.filter(s => s.type === t).map(s => `
        <div class="card">
          <div class="row between"><b>${esc(s.title)}</b><div class="text-center"><b style="color:var(--indigo)">${money(s.price)}</b><div class="smaller muted">${esc(s.price_unit)}</div></div></div>
          <div class="small muted mt">${esc(s.description)}</div>
          <div class="smaller muted">Fournisseur : ${esc(s.provider)}</div>
          <button class="btn btn-outline btn-sm btn-block mt" data-action="bookService" data-id="${s.id}">Réserver et payer</button>
        </div>`).join('')}`).join('')}
  `, 'purchase', { back: '#/purchase' });

  document.querySelectorAll('[data-action="bookService"]').forEach(b => b.addEventListener('click', async () => {
    try {
      const res = await API.post('/services/book', { service_id: b.getAttribute('data-id'), date: new Date().toISOString().slice(0, 10) });
      toast(`Réservé · paiement ${money(res.amount)} (${res.transaction_id})`);
    } catch (e) { toast(e.message); }
  }));
}

async function viewPayments() {
  const pays = await API.get('/payments');
  document.getElementById('app').innerHTML = shell('Paiements', pays.length
    ? `<div class="stack">${pays.map(p => `
        <div class="card"><div class="row between"><b class="small">${esc(p.title)}</b><b>${money(p.amount)}</b></div>
        <div class="small muted mt">${esc(p.provider)} · ${esc(p.transaction_id)} · ${esc(p.status)}</div>
        <button class="btn btn-outline btn-sm mt" type="button" data-download="/payments/${p.id}/receipt.pdf" data-filename="recu-darimax-${p.id}.pdf">📄 Reçu PDF</button></div>`).join('')}</div>`
    : `<div class="empty"><span class="em">💳</span>Aucun paiement pour l'instant.</div>`, 'profile');
}

/* ============================================================
   CALCULATEUR DE FINANCEMENT (mensualités / crédit immobilier)
   ============================================================ */
function clause(price) {
  const t = [
    ['Réservation', 0.05], ['Gros œuvre', 0.25], ['Étanchéité', 0.20], ['Second œuvre', 0.20], ['Livraison', 0.30],
  ];
  return t.map(([name, pct]) => `<div class="row between"><span class="small">${name}</span><b>${money(price * pct)}</b></div>`).join('');
}

function amortTable(borrowed, r, n, years) {
  const monthly = borrowed * r / (1 - Math.pow(1 + r, -n));
  let bal = borrowed;
  const rows = [];
  for (let y = 1; y <= years; y++) {
    for (let m = 0; m < 12; m++) bal = bal * (1 + r) - monthly;
    rows.push(`<div class="row between"><span class="small">Fin année ${y}</span><b>${money(Math.max(0, Math.round(bal)))}</b></div>`);
  }
  return rows.join('');
}

async function viewCalculator() {
  const q = new URLSearchParams((location.hash.split('?')[1] || ''));
  const prefillPrice = Number(q.get('p')) || null;
  const preselect = Number(q.get('project')) || null;
  let projects = [];
  try { projects = await API.get('/projects'); } catch (e) { /* silencieux */ }
  const dossiers = (State.user ? (await API.get('/purchase').catch(() => ({ purchases: [] }))).purchases : []) || [];
  const defaultPrice = prefillPrice || (projects.length ? projects[0].price_from : 1200000);
  const defaultApportPct = 20;
  const defPrice = Math.max(0, defaultPrice);
  const defBorrowed = defPrice * (1 - defaultApportPct / 100);
  const defR = 4.8 / 100 / 12;
  const defMonthly = defBorrowed > 0 ? defBorrowed * defR / (1 - Math.pow(1 + defR, -360)) : 0;
  const defaultIncome = Math.round((defMonthly / 0.35) / 1000) * 1000;
  document.getElementById('app').innerHTML = shell('Simulateur de financement', `
    <div class="alert alert-info"><b>Calculez votre capacité d'achat.</b> Mensualité, endettement et coût total du crédit, calculés en temps réel à partir du prix d'un vrai programme DariMax.</div>
    <div class="card">
      <div class="field"><label>Programme (pré-remplit le prix)</label>
        <select id="calc-project">
          <option value="">— Choisir un programme DariMax —</option>
          ${projects.map(p => `<option value="${p.id}|${p.price_from}" ${String(p.id) === String(preselect) ? 'selected' : ''}>${esc(p.name)} (${esc(p.city)}) · ${money(p.price_from)}</option>`).join('')}
        </select></div>
      <div class="field"><label>Prix du bien (DH)</label>
        <input type="number" id="calc-price" step="10000" min="100000" value="${defaultPrice}"></div>
      <div class="field"><label>Apport initial — <span id="calcapportlbl">${defaultApportPct} %</span></label>
        <input type="range" id="calc-apport" min="0" max="50" step="5" value="${defaultApportPct}">
        <div class="row small muted" style="justify-content:space-between"><span>0 %</span><span>50 %</span></div></div>
      <div class="grid-2">
        <div class="field"><label>Taux annuel (%)</label><input type="number" id="calc-rate" step="0.1" min="0" max="20" value="4.8"></div>
        <div class="field"><label>Durée (années)</label><select id="calc-years"><option>10</option><option>15</option><option>20</option><option>25</option><option selected>30</option></select></div>
      </div>
      <div class="field"><label>Revenu net mensuel (DH) — pour le taux d'endettement</label>
        <input type="number" id="calc-income" step="1000" min="0" value="${defaultIncome}"></div>
      <button class="btn btn-outline btn-block" type="button" data-action="clearCalc">Réinitialiser</button>
    </div>
    <div class="card calc-result" id="calc-result"></div>
    ${dossiers.length ? '' : `<div class="alert alert-gold">💡 Le résultat vous convient ? Ouvrez un dossier d'achat sur le programme correspondant depuis la découverte.</div>`}
  `, 'purchase', { back: '#/purchase' });

  const el = (id) => document.getElementById(id);
  function monthlyPct() {
    const price = Math.max(0, Number(el('calc-price').value) || 0);
    const apportPct = Number(el('calc-apport').value) || 0;
    const r = (Number(el('calc-rate').value) || 0) / 100 / 12;
    const n = (Number(el('calc-years').value) || 30) * 12;
    const income = Number(el('calc-income').value) || 0;
    const borrowed = Math.max(0, price * (1 - apportPct / 100));
    const monthly = (r > 0 && n > 0 && borrowed > 0) ? borrowed * r / (1 - Math.pow(1 + r, -n)) : (n > 0 ? borrowed / n : 0);
    return { price, apportPct, r, n, income, borrowed, monthly };
  }
  function render() {
    const { price, apportPct, r, n, income, borrowed, monthly } = monthlyPct();
    const apport = price * apportPct / 100;
    const endet = income > 0 ? (monthly / income) * 100 : 0;
    const interest = n * monthly - borrowed;
    el('calcapportlbl').textContent = apportPct + ' %';
    el('calc-result').innerHTML = `
      <div class="row between" style="align-items:center">
        <div><b class="small">Mensualité estimée</b><div class="smaller muted">sur ${Math.round(n)} mois · taux ${((r * 12) * 100).toFixed(1)} %</div></div>
        <div class="proj-price">${money(Math.round(monthly))}</div>
      </div>
      <div class="divider"></div>
      <div class="row between"><span class="small">Prix du bien</span><b>${money(price)}</b></div>
      <div class="row between"><span class="small">Apport initial (${apportPct} %)</span><b>${money(Math.round(apport))}</b></div>
      <div class="row between"><span class="small">Capital emprunté</span><b>${money(Math.round(borrowed))}</b></div>
      <div class="row between"><span class="small">Intérêts totaux</span><b>${money(Math.round(interest))}</b></div>
      <div class="row between"><span class="small">Coût total du crédit</span><b>${money(Math.round(n * monthly))}</b></div>
      <div class="row between"><span class="small">Coût global (apport inclus)</span><b>${money(Math.round(n * monthly + apport))}</b></div>
      <div class="divider"></div>
      <div class="row between" style="align-items:center">
        <span class="small">Taux d'endettement <span class="muted">(${ money(income) }/mois)</span></span>
        <b style="color:var(--${endet <= 35 ? 'green' : endet <= 45 ? 'gold' : 'red'})">${endet.toFixed(1)} %</b>
      </div>
      <div class="progress" style="margin-top:8px"><div class="bar" style="width:${Math.min(100, endet)}%"></div></div>
      <div class="smaller muted mt">Règle prudente : l'endettement ne devrait pas dépasser 35 % des revenus nets.</div>
      <div class="divider"></div>
      <div class="small muted"><b>Appels de fonds en VEFA</b>&nbsp;— les mensualités ci-dessus financent la phase crédit ; en neuf, le prix se paie par jalons :</div>
      <div class="mt">${clause(price)}</div>
      <div class="divider"></div>
      <details class="mt"><summary class="small strong" style="cursor:pointer">📉 Capital restant par année</summary>
        <div class="small mt">${amortTable(borrowed, r, n, Math.min(Math.ceil(n / 12), 6))}</div>
      </details>
      <div class="quote mt">Simulation indicative, hors assurance et frais de dossier. Contactez votre banque pour une offre ferme.</div>`;
  }

  el('calc-project').addEventListener('change', (e) => {
    const v = e.target.value;
    if (!v) return;
    const [pid, price] = v.split('|');
    el('calc-price').value = Number(price);
    render();
  });
  ['calc-price', 'calc-apport', 'calc-rate', 'calc-years', 'calc-income'].forEach(id => {
    el(id).addEventListener('input', render);
  });
  render();

  API.post('/ai/signals', { type: 'calcul', value: String(Math.round(defaultPrice)) }).catch(() => {});
}

/* ============================================================
   MESSAGERIE
   ============================================================ */
async function viewChatList() {
  const convs = await API.get('/conversations');
  document.getElementById('app').innerHTML = shell('Messages', `
    <a class="btn btn-outline btn-block mb" href="#/assistant">🤖 Parler à l'assistant DariMax</a>
    ${convs.length ? `<div class="stack">${convs.map(c => `
      <div class="list-row" data-nav="#/chat/${c.id}">
        <div class="av">${initials(c.other_name)}</div>
        <div class="lr"><h4>${esc(c.other_name)} <span class="badge badge-neutral" style="margin-left:4px">${esc(c.other_role)}</span></h4>
          <div class="ls">${esc(c.last_message || 'Démarrez la conversation')} · ${timeAgo(c.last_at)}</div></div>
        ${c.unread ? `<span class="badge badge-red">${c.unread}</span>` : '<span class="chev">›</span>'}
      </div>`).join('')}</div>`
    : `<div class="empty"><span class="em">💬</span>Aucune conversation.<br>Contactez un promoteur depuis une fiche projet.</div>`}`, 'chat');
}

async function viewChat(id) {
  const [messages, convs] = await Promise.all([API.get(`/conversations/${id}/messages`), API.get('/conversations')]);
  const conv = convs.find(c => String(c.id) === String(id));
  const other = conv ? conv.other_name : 'Contact';

  const quick = ['Je souhaite réserver une visite', 'Quels sont les documents nécessaires ?', 'Quel est l\'échéancier des paiements ?', 'Peut-on négocier le prix ?'];

  const content = `
    <div class="chat-box" id="chat-box">
      ${messages.map(m => `
        <div class="msg ${m.sender_id === State.user.id ? 'out' : 'in'}">${esc(m.content)}<span class="mt2">${timeAgo(m.created_at)}</span></div>`).join('')}
    </div>`;
  document.getElementById('app').innerHTML = shell(other, content, 'chat', { back: '#/chat' });

  const box = document.getElementById('chat-box');
  box.scrollTop = box.scrollHeight;

  const inputRow = document.createElement('div');
  inputRow.className = 'chat-input';
  inputRow.innerHTML = `<input id="msg-input" placeholder="Écrivez à ${esc(other)}…"><button id="msg-send">Envoyer</button>`;
  document.querySelector('.screen').appendChild(inputRow);

  const quickRow = document.createElement('div');
  quickRow.className = 'chat-quick';
  quickRow.innerHTML = quick.map(q => `<button data-quick="${esc(q)}">${esc(q)}</button>`).join('');
  document.querySelector('.screen').insertBefore(quickRow, inputRow);

  async function send(text) {
    if (!text.trim()) return;
    try {
      await API.post(`/conversations/${id}/messages`, { content: text });
      router();
    } catch (e) { toast(e.message); }
  }
  document.getElementById('msg-send').addEventListener('click', () => send(document.getElementById('msg-input').value));
  document.getElementById('msg-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') send(e.target.value); });
  document.querySelectorAll('[data-quick]').forEach(b => b.addEventListener('click', () => send(b.getAttribute('data-quick'))));
}

/* ============================================================
   ASSISTANT IA
   ============================================================ */
async function viewAssistant() {
  const role = State.user.role;
  const welcome = role === 'admin'
    ? 'Bonjour Admin ! Je suis l\'agent IA de DariMax. Interrogez-moi sur la plateforme : stats, audit, sauvegardes, KYC, finances, comptes… ou posez-moi toute autre question.'
    : role === 'promoter'
      ? 'Bonjour ! Je suis l\'agent IA DariMax. Interrogez-moi sur la publication de vos programmes, le KYC, vos leads, vos statistiques — ou sur le fonctionnement de la plateforme.'
      : 'Bonjour ! Je suis l\'agent IA DariMax. Posez-moi une question : VEFA, financement, notaire, MRE, assurance, frais… ou demandez-moi une recommandation.';
  const suggestions = role === 'admin'
    ? ['Quelles sont les stats de la plateforme ?', 'Combien y a-t-il d\'utilisateurs ?', 'Comment fonctionne le journal d\'audit ?', 'Comment créer une sauvegarde ?', 'Que vérifier au KYC ?']
    : role === 'promoter'
      ? ['Comment obtenir le badge vérifié ?', 'Comment ajouter un programme ?', 'Mes leads et conversions', 'Qu\'est-ce que le KYC ?', 'Quels sont les frais pour les acheteurs ?']
      : ['🎯 Aide-moi à choisir', 'Où en suis-je dans mon projet ?', 'Que me recommandes-tu ?', 'Comment fonctionne la VEFA ?', 'Comment ça marche pour un MRE ?', 'Quels sont les frais ?', 'Comment financer mon achat ?'];  
  const content = `
    <div class="chat-box" id="ai-box">
      <div class="msg in">${esc(welcome)}</div>
    </div>`;
  document.getElementById('app').innerHTML = shell('Assistant IA', content, 'assistant');

  const quickRow = document.createElement('div');
  quickRow.className = 'chat-quick';
  quickRow.innerHTML = suggestions.map(q => `<button data-aiq="${esc(q)}">${esc(q)}</button>`).join('');
  document.querySelector('.screen').appendChild(quickRow);

  const inputRow = document.createElement('div');
  inputRow.className = 'chat-input';
  inputRow.innerHTML = `<input id="ai-input" placeholder="Posez votre question…"><button type="button" id="ai-mic" class="chat-mic" title="Dicter votre question">🎤</button><button id="ai-send">Envoyer</button>`;
  document.querySelector('.screen').appendChild(inputRow);

  const box = document.getElementById('ai-box');
  function addMsg(cls, text, actions = [], extra = '') {
    const div = document.createElement('div');
    div.className = 'msg ' + cls + (extra ? ' ' + extra : '');
    div.innerHTML = esc(text)
      + (actions.length ? '<div class="chat-act">' + actions.map(a => `<a class="chat-act-btn" href="${esc(a.href)}">${esc(a.label)}</a>`).join('') + '</div>' : '')
      + '<span class="mt2">maintenant</span>';
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  }
  function addTyping() {
    const div = document.createElement('div');
    div.className = 'msg in';
    div.innerHTML = '<span class="spinner"></span>';
    div.id = 'ai-typing';
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  }
  function addFeedback(question, answer) {
    const row = document.createElement('div');
    row.className = 'msg-fb';
    row.innerHTML = '<span class="smaller muted">Cette réponse vous a-t-elle aidé ?</span>'
      + '<button type="button" class="fb" data-fb="up" title="Utile">👍</button>'
      + '<button type="button" class="fb" data-fb="down" title="Pas utile">👎</button>';
    box.appendChild(row);
    box.scrollTop = box.scrollHeight;
    row.querySelectorAll('.fb').forEach(b => b.addEventListener('click', async () => {
      row.querySelectorAll('.fb').forEach(x => x.classList.add('off'));
      b.classList.add('sel');
      try { await API.post('/ai/feedback', { question, answer, vote: b.getAttribute('data-fb') }); } catch (e) { /* silencieux */ }
    }));
  }
  async function ask(text) {
    if (!text.trim()) return;
    addMsg('out', text);
    addTyping();
    const input = document.getElementById('ai-input');
    try {
      const res = await API.post('/ai/chat', { message: text });
      document.getElementById('ai-typing')?.remove();
      addMsg('in', res.answer, res.actions, res.agentReply ? 'msg-agent' : '');
      addFeedback(text, res.answer);
      if (res.disclaimer) {
        const d = document.createElement('div');
        d.className = 'msg in';
        d.style.cssText = 'font-size:.68rem;opacity:.75';
        d.textContent = res.disclaimer;
        box.appendChild(d);
      }
    } catch (e) {
      document.getElementById('ai-typing')?.remove();
      addMsg('in', 'Je rencontre une difficulté technique. Contactez le support humain.');
    } finally {
      if (input) input.value = '';
    }
  }
  document.getElementById('ai-send').addEventListener('click', () => ask(document.getElementById('ai-input').value));
  document.getElementById('ai-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') ask(e.target.value); });
  document.querySelectorAll('[data-aiq]').forEach(b => b.addEventListener('click', () => ask(b.getAttribute('data-aiq'))));

  const mic = document.getElementById('ai-mic');
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SR) {
    const rec = new SR();
    rec.lang = 'fr-FR';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      const t = e.results[0][0].transcript;
      mic.classList.remove('rec');
      document.getElementById('ai-input').value = t;
      ask(t);
    };
    rec.onend = () => mic.classList.remove('rec');
    rec.onerror = () => { mic.classList.remove('rec'); toast('Micro indisponible'); };
    mic.addEventListener('click', () => {
      if (mic.classList.contains('rec')) { rec.stop(); mic.classList.remove('rec'); }
      else { mic.classList.add('rec'); try { rec.start(); } catch (e) { toast('Micro indisponible'); } }
    });
  } else {
    mic.style.display = 'none';
  }
}

/* ============================================================
   NOTIFICATIONS / PROFIL
   ============================================================ */
async function viewNotifications() {
  const { rows, unread } = await API.get('/notifications');
  document.getElementById('app').innerHTML = shell('Notifications', rows.length
    ? `<div class="stack">${rows.map(n => `
        <div class="card notif ${n.read ? '' : 'unread'}" ${n.link ? `data-notif="${esc(n.link)}" data-notif-id="${n.id}"` : ''} role="link" tabindex="${n.link ? 0 : -1}">
          <div class="row"><span style="font-size:1.2rem">${n.type === 'service' ? '🛠' : n.type === 'ai' ? '🤖' : n.type === 'achat_termine' ? '🎉' : n.type === 'visite' ? '📅' : n.type === 'rappel' ? '⏰' : n.type === 'success' ? '✅' : n.type === 'error' ? '⚠️' : n.type === 'admin' ? '🛡️' : '🔔'}</span>
          <div class="small">${esc(n.content)}<div class="smaller muted">${timeAgo(n.created_at)}</div></div>
          ${n.link ? '<span class="chev" style="margin-left:auto;color:var(--muted)">›</span>' : ''}</div></div>`).join('')}</div>`
    : `<div class="empty"><span class="em">🔔</span>Aucune notification.</div>`, 'profile');

  document.querySelectorAll('[data-notif]').forEach(el => el.addEventListener('click', async () => {
    const id = el.getAttribute('data-notif-id');
    if (id) { try { await API.post('/notifications/' + id + '/read'); } catch (e) { /* silencieux */ } }
    location.hash = el.getAttribute('data-notif');
  }));
}

async function viewProfile() {
  const u = State.user;
  const isPromoter = u.role === 'promoter';
  await getMeta();
  document.getElementById('app').innerHTML = shell('Profil', `
    <div class="card text-center">
      <div style="width:64px;height:64px;border-radius:50%;background:var(--indigo);color:#fff;display:grid;place-items:center;font-weight:800;font-size:1.3rem;margin:0 auto 10px">${initials(u.full_name)}</div>
      <h3>${esc(u.full_name)}</h3>
      <div class="muted small">${esc(u.email)}</div>
      <div class="mt"><span class="badge ${u.role === 'promoter' ? 'badge-gold' : 'badge-navy'}">${u.role === 'promoter' ? 'Promoteur' : u.role === 'admin' ? 'Admin' : 'Acheteur'}</span></div>
      ${!isPromoter ? `<div class="small muted mt">${fmt(u.budget || 0)} DH · ${esc(u.city_pref || '—')} · ${esc(u.resident_country)}</div>` : ''}
    </div>
    ${!isPromoter ? `
      <h2 class="sec">Préférences</h2>
      <form id="profile-form" class="card">
        <div class="field"><label>Nom</label><input name="full_name" value="${esc(u.full_name)}"></div>
        <div class="field"><label>Téléphone</label><input name="phone" value="${esc(u.phone || '')}"></div>
        <div class="field"><label>Budget (DH)</label><input type="number" name="budget" value="${esc(u.budget || '')}"></div>
        <div class="field"><label>Ville préférée</label>
          <select name="city_pref">${cityOptions(u.city_pref)}</select></div>
        <button class="btn btn-primary btn-block" type="submit">Enregistrer</button>
      </form>` : ''}
    <h2 class="sec">Compte</h2>
    <div class="card stack">
      ${!isPromoter ? '<a class="btn btn-outline btn-block" href="#/favorites">❤ Mes favoris</a>' : ''}
      ${!isPromoter ? '<a class="btn btn-outline btn-block" href="#/visits">📅 Mes visites</a>' : ''}
      ${!isPromoter ? '<a class="btn btn-outline btn-block" href="#/payments">💳 Mes paiements</a>' : ''}
      ${!isPromoter ? '<a class="btn btn-outline btn-block" href="#/calcul">🧮 Simulateur de financement</a>' : ''}
      <a class="btn btn-outline btn-block" href="#/notifications">🔔 Notifications</a>
      ${u.role === 'promoter' ? '<a class="btn btn-gold btn-block" href="#/promoter">📊 Tableau de bord promoteur</a>' : ''}
      ${u.role === 'admin' ? '<a class="btn btn-gold btn-block" href="#/admin">🛡 Panneau d\'administration</a>' : ''}
      <button class="btn btn-danger btn-block" data-action="logout">Se déconnecter</button>
    </div>
    <h2 class="sec">Sécurité</h2>
    <div class="card stack">
      <div class="row between" style="align-items:center">
        <div>
          <b>${u.email_verified ? 'Adresse email vérifiée ✓' : 'Adresse email non vérifiée'}</b>
          <div class="smaller muted">${u.email_verified ? 'Votre compte est actif : vous pouvez ouvrir un dossier d\'achat.' : 'Confirmez votre email pour pouvoir acheter sur DariMax.'}</div>
        </div>
        ${u.email_verified ? '<span class="badge badge-verified">✓ Vérifié</span>' : '<button class="btn btn-outline btn-sm" data-action="resendVerify">Renvoyer le lien</button>'}
      </div>
      <div class="divider"></div>
      <div class="row between" style="align-items:center">
        <div>
          <b>${u.pin_set ? 'Code PIN activé' : 'Code PIN de déverrouillage'}</b>
          <div class="smaller muted">${u.pin_set ? 'L\'app se verrouille après 30 s en arrière-plan. Déverrouillez avec votre code PIN.' : 'Déverrouillez DariMax avec un code à 4 chiffres, sans retaper le mot de passe.'}</div>
        </div>
        ${u.pin_set
          ? '<div class="row" style="gap:6px"><button class="btn btn-outline btn-sm" data-action="pinChange">Changer</button><button class="btn btn-danger btn-sm" data-action="pinDisable">Désactiver</button></div>'
          : '<button class="btn btn-primary btn-sm" data-action="pinSetup">Activer</button>'}
      </div>
    </div>
  `, 'profile');

  const form = document.getElementById('profile-form');
  if (form) form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    try {
      const res = await API.put('/me', { full_name: fd.get('full_name'), phone: fd.get('phone'), budget: Number(fd.get('budget')), city_pref: fd.get('city_pref') });
      setUser(res.user);
      toast('Profil mis à jour');
      router();
    } catch (err) { toast(err.message); }
  });
}

/* ============================================================
   DASHBOARD PROMOTEUR
   ============================================================ */
async function viewPromoter() {
  try {
    const [stats, leads, promoter, purchases, visits] = await Promise.all([
      API.get('/promoter/stats'), API.get('/promoter/leads'), API.get('/promoter/me'),
      API.get('/promoter/purchases'), API.get('/promoter/visits'),
    ]);
    document.getElementById('app').innerHTML = shell('Espace promoteur', `
      <div class="alert alert-info mb"><b>${esc(promoter.company_name)}</b> · ${promoter.verified ? '<span class="badge badge-verified">compte vérifié</span>' : '<span class="badge badge-gold">en cours de vérification</span>'}
        ${promoter.ice ? '<span class="smaller muted">ICE ' + esc(promoter.ice) + '</span>' : ''}
        ${!promoter.verified ? `<div class="smaller mt"><a href="#/promoter/kyc">→ Compléter votre dossier KYC pour être vérifié</a></div>` : ''}</div>
      <div class="row wrap" style="gap:8px;margin-bottom:14px">
        <a class="btn btn-gold btn-block" href="#/promoter/project/new">➕ Ajouter un programme</a>
        <a class="btn btn-outline btn-block" href="#/promoter/projects">🏗 Mes programmes (${stats.programs})</a>
        <a class="btn btn-outline btn-block" href="#/promoter/kyc">🪪 Mon dossier KYC</a>
      </div>
      <div class="kpi-grid" style="display:grid;grid-template-columns:repeat(2,1fr);gap:12px;margin-bottom:14px">
        <div class="kpi"><b>${stats.programs}</b><span>Programmes</span><div class="trend up">${stats.programsVerified} vérifiés</div></div>
        <div class="kpi"><b>${stats.leads}</b><span>Leads qualifiés</span><div class="trend up">${esc(stats.leadGrowth)}</div></div>
        <div class="kpi"><b>${stats.rdv}</b><span>RDV confirmés</span><div class="trend">conversion ${stats.conversion}%</div></div>
        <div class="kpi"><b>${stats.visits}</b><span>Visites réservées</span></div>
      </div>
      <div class="card" style="display:flex;gap:16px;flex-wrap:wrap;align-items:center;justify-content:space-between">
        <div><b class="proj-price">${stats.sales}</b><div class="small muted">logements vendus</div></div>
        <div><b class="proj-price">${stats.portfolio}</b><div class="small muted">logements au catalogue</div></div>
        <div><b class="proj-price">${stats.purchases || 0}</b><div class="small muted">dossiers d'achat</div></div>
      </div>
      <div class="row between" style="align-items:center">
        <h2 class="sec" style="margin:0">📅 Demandes de visite ${visits.length ? `<span class="badge badge-gold" style="margin-left:4px">${visits.length}</span>` : ''}</h2>
        <a class="btn btn-outline btn-sm" href="#/promoter/visits">🗓 Calendrier</a>
      </div>
      ${visits.length ? `<div class="stack">${visits.slice(0, 4).map(promoterVisitCard).join('')}${visits.length > 4 ? `<a class="btn btn-outline btn-block" href="#/promoter/visits">Voir les ${visits.length} visites →</a>` : ''}</div>`
      : '<div class="empty"><span class="em">📅</span>Aucune demande de visite pour l\'instant.</div>'}
      <h2 class="sec">Dossiers d'achat (${purchases.length})</h2>
      ${purchases.length ? purchases.map(pu => `
        <div class="card">
          <div class="row between"><b>${esc(pu.full_name)}</b>
            ${pu.status === 'termine' ? '<span class="badge badge-verified">Propriété acquise 🎉</span>' : '<span class="badge badge-navy">Dossier en cours</span>'}</div>
          <div class="small muted mt">🏢 ${esc(pu.project_name)} · ${esc(pu.city)} · ${money(pu.price_from)}</div>
          <div class="small muted">${esc(pu.email)} · ${esc(pu.resident_country || '')}</div>
          <div class="progress mt"><div class="bar" style="width:${pu.steps_total ? Math.round(pu.steps_done / pu.steps_total * 100) : 0}%"></div></div>
          <div class="row between mt"><span class="small muted">${pu.steps_done}/${pu.steps_total} étapes approuvées</span><span class="smaller muted">Ouvert le ${esc(pu.created_at)}</span></div>
        </div>`).join('')
      : '<div class="empty"><span class="em">🗂</span>Aucun dossier d\'achat pour l\'instant.</div>'}
      <h2 class="sec">Leads entrants</h2>
      ${leads.length ? leads.map(l => `
        <div class="list-row">
          <div class="av">${initials(l.full_name)}</div>
          <div class="lr"><h4>${esc(l.full_name)} <span class="badge badge-neutral">${esc(l.resident_country)}</span></h4>
            <div class="ls">${esc(l.project_name || 'Général')} · budget ${money(l.budget)} · score ${l.score}</div></div>
          ${l.rdv ? '<span class="badge badge-verified">RDV confirmé</span>'
            : `<button class="btn btn-sm btn-primary" data-action="confirmRdv" data-lead="${l.id}">Confirmer RDV</button>`}
        </div>`).join('')
      : '<div class="empty"><span class="em">📥</span>Aucun lead pour l\'instant.</div>'}
    `, 'promoter');

    document.querySelectorAll('[data-action="confirmRdv"]').forEach(b => b.addEventListener('click', async () => {
      try {
        await API.post('/promoter/leads/' + b.getAttribute('data-lead') + '/rdv', {});
        toast('RDV confirmé — l\'acheteur est notifié');
        router();
      } catch (e) { toast(e.message); }
    }));
  } catch (e) {
    toast(e.message);
    location.hash = '#/profile';
  }
}

/* ============================================================
   CALENDRIER DES VISITES (promoteur)
   ============================================================ */
let promCal = null;
async function viewPromoterVisits() {
  const visits = await API.get('/promoter/visits');
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const nowSlot = `${pad(now.getHours())}:00`;
  const isFuture = v => v.date > today || (v.date === today && v.slot >= nowSlot);
  const upcoming = visits.filter(isFuture).sort((a, b) => (a.date + a.slot).localeCompare(b.date + b.slot));
  const past = visits.filter(v => !isFuture(v)).sort((a, b) => (b.date + b.slot).localeCompare(a.date + a.slot));

  const y = (promCal && promCal.y) || now.getFullYear();
  const m = (promCal && promCal.m) || now.getMonth();
  const byDate = {};
  visits.forEach(v => { (byDate[v.date] = byDate[v.date] || []).push(v); });

  const first = new Date(y, m, 1);
  const lead = (first.getDay() + 6) % 7;
  const dim = new Date(y, m + 1, 0).getDate();
  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<div class="cal-empty"></div>';
  for (let d = 1; d <= dim; d++) {
    const ds = `${y}-${pad(m + 1)}-${pad(d)}`;
    const dayVis = byDate[ds] || [];
    const isToday = ds === today;
    const slots = dayVis.slice(0, 2).map(v => `<span class="cal-slot ${v.type === 'virtuel' ? 'virtual' : ''}">${v.slot}</span>`).join('');
    const more = dayVis.length > 2 ? `<span class="cal-more">+${dayVis.length - 2}</span>` : '';
    cells += `<div class="cal-day ${isToday ? 'today' : ''} ${dayVis.length ? 'has-visits' : ''}"><span class="cal-num">${d}</span>${slots}${more}</div>`;
  }

  document.getElementById('app').innerHTML = shell('Visites', `
    <div class="row wrap mb" style="gap:8px">
      <span class="badge badge-navy">📅 ${upcoming.length} à venir</span>
      <span class="badge badge-neutral">${past.length} passée(s)</span>
      <span class="badge badge-gold">${visits.length} au total</span>
    </div>
    <div class="card cal">
      <div class="row between cal-head">
        <button class="btn btn-outline btn-sm" data-calm="prev">‹</button>
        <b class="cal-title">${MONTHS_FR[m]} ${y}</b>
        <button class="btn btn-outline btn-sm" data-calm="next">›</button>
      </div>
      <div class="cal-grid">
        ${DAYS_FR.map(d => `<div class="cal-dow">${d}</div>`).join('')}
        ${cells}
      </div>
    </div>
    <h2 class="sec">🗓 Prochaines visites (${upcoming.length})</h2>
    ${upcoming.length ? `<div class="stack">${upcoming.map(promoterVisitCard).join('')}</div>`
      : '<div class="empty"><span class="em">🎉</span>Aucune visite à venir.</div>'}
    ${past.length ? `<h2 class="sec">🕘 Visites passées (${past.length})</h2><div class="stack">${past.map(promoterVisitCard).join('')}</div>` : ''}
  `, 'promoter', { back: '#/promoter' });

  document.querySelectorAll('[data-calm]').forEach(b => b.addEventListener('click', () => {
    let ny = y, nm = m;
    if (b.getAttribute('data-calm') === 'prev') { nm -= 1; if (nm < 0) { nm = 11; ny -= 1; } }
    else { nm += 1; if (nm > 11) { nm = 0; ny += 1; } }
    promCal = { y: ny, m: nm };
    router();
  }));
}

/* ============================================================
   GESTION DES PROGRAMMES (promoteur)
   ============================================================ */
async function viewPromoterProjects() {
  const projects = await API.get('/promoter/projects');
  const promoter = await API.get('/promoter/me');
  document.getElementById('app').innerHTML = shell('Mes programmes', `
    <div class="alert alert-info mb">Vous publiez ici vos programmes : ils apparaissent <b>instantanément</b> dans la découverte des acheteurs, avec le badge « en cours de vérification » tant que DariMax ne les a pas validés.</div>
    <a class="btn btn-gold btn-block mb" href="#/promoter/project/new">➕ Ajouter un programme</a>
    ${projects.length ? projects.map(p => `
      <div class="proj-card">
        ${projectArt(p)}
        <div class="proj-body">
          <div class="row between"><h3>${esc(p.name)}</h3><span class="proj-price">${money(p.price_from)}</span></div>
          <div class="proj-meta"><span>📍 ${esc(p.city)} ${p.district ? '· ' + esc(p.district) : ''}</span><span>🏗 ${p.progress}%</span><span>🏠 ${p.units_count || 0} unités · ${p.available_units || 0} dispo.</span></div>
          <div class="mt">
            ${p.verified ? '<span class="badge badge-verified">● Vérifié DariMax</span>' : '<span class="badge badge-gold">En attente de vérification</span>'}
            <span class="badge badge-neutral">${esc(p.status === 'livre' ? 'Livré' : 'Neuf / VEFA')}</span>
          </div>
          <div class="row wrap mt" style="gap:8px">
            <a class="btn btn-primary btn-sm" href="#/promoter/project/${p.id}/edit">✏️ Modifier</a>
            <a class="btn btn-outline btn-sm" href="#/promoter/project/${p.id}/stats">📈 Stats</a>
            <button class="btn btn-danger btn-sm" data-paction="del" data-id="${p.id}" data-name="${esc(p.name)}">🗑 Supprimer</button>
            <a class="btn btn-outline btn-sm" href="#/project/${p.id}">👁 Voir côté acheteur</a>
          </div>
        </div>
      </div>`).join('')
    : `<div class="empty"><span class="em">🏗</span>Aucun programme pour l'instant.<br>Ajoutez votre premier programme.</div>`}
  `, 'projects');

  document.querySelectorAll('[data-paction="del"]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Supprimer le programme « ' + b.getAttribute('data-name') + ' » ?\nCette action est irréversible.')) return;
    try {
      await API.del('/promoter/projects/' + b.getAttribute('data-id'));
      toast('Programme supprimé');
      router();
    } catch (e) { toast(e.message); }
  }));
}

/* Formulaire programme (création / édition) — promoteur ou admin */
async function viewProjectForm(id, isAdmin) {
  const base = isAdmin ? '/admin/projects' : '/promoter/projects';
  let p = null, promoters = [];
  if (id) p = await API.get(base + '/' + id);
  if (isAdmin) promoters = (await API.get('/admin/users')).filter(u => u.role === 'promoter');
  await getMeta();

  const edit = !!id;
  const title = edit ? 'Modifier le programme' : 'Nouveau programme';
  const back = isAdmin ? '#/admin/projects' : '#/promoter/projects';

  const unitsHtml = p && p.properties
    ? `<div class="stack">
        ${p.properties.map(u => `
          <div class="doc">
            <div class="di">${u.bedrooms}P</div>
            <div class="lr"><b class="small">Lot ${esc(u.lot)} · étage ${u.floor || 0}</b>
              <div class="smaller muted">${u.bedrooms} ch. · ${u.area || 0} m² · ${money(u.price)} · ${u.available ? 'disponible' : 'réservé'}</div></div>
            <button class="btn btn-sm btn-danger" data-uaction="delUnit" data-uid="${u.id}">✕</button>
          </div>`).join('')}
      </div>`
    : '<div class="small muted">Enregistrez d\'abord le programme, puis ajoutez ses logements.</div>';

  document.getElementById('app').innerHTML = shell(title, `
    <a class="btn btn-outline btn-sm mb" href="${back}">← Retour</a>
    <form id="proj-form" class="card">
      <div class="field"><label>Nom du programme *</label><input name="name" value="${p ? esc(p.name) : ''}" required></div>
      <div class="row wrap" style="gap:10px">
        <div class="field" style="flex:1;min-width:140px"><label>Ville *</label>
          <select name="city">${cityOptions(p ? p.city : null)}</select></div>
        <div class="field" style="flex:1;min-width:140px"><label>Quartier</label><input name="district" value="${p ? esc(p.district || '') : ''}"></div>
      </div>
      <div class="field"><label>Description</label><textarea name="description" rows="3">${p ? esc(p.description || '') : ''}</textarea></div>
      <div class="row wrap" style="gap:10px">
        <div class="field" style="flex:1;min-width:140px"><label>Prix à partir (DH) *</label><input type="number" name="price_from" value="${p ? p.price_from : ''}" required></div>
        <div class="field" style="flex:1;min-width:140px"><label>Livraison</label><input type="date" name="delivery_date" value="${p ? esc(p.delivery_date || '') : ''}"></div>
      </div>
      <div class="row wrap" style="gap:10px">
        <div class="field" style="flex:1;min-width:130px"><label>Statut</label>
          <select name="status"><option value="en_construction" ${p && p.status === 'en_construction' ? 'selected' : ''}>Neuf / VEFA</option><option value="livre" ${p && p.status === 'livre' ? 'selected' : ''}>Livré</option></select></div>
        <div class="field" style="flex:1;min-width:120px"><label>Unités totales</label><input type="number" name="units_total" value="${p ? p.units_total : ''}"></div>
        <div class="field" style="flex:1;min-width:120px"><label>Avancement %</label><input type="number" name="progress" min="0" max="100" value="${p ? p.progress : ''}"></div>
      </div>
      <div class="field"><label>Équipements (séparés par des virgules)</label>
        <input name="amenities" value="${p && p.amenities && p.amenities.length ? esc(p.amenities.join(', ')) : ''}" placeholder="Piscine, Parking, Sécurité 24/7"></div>
      <div class="field">
        <label>Photos du programme</label>
        <div id="imgs-grid" class="upload-grid"></div>
        <label class="btn btn-outline btn-block mt" style="text-align:center;cursor:pointer">
          <input type="file" id="img-file" accept="image/*" multiple style="display:none">📷 Ajouter des photos
        </label>
        <div class="smaller muted mt">JPG, PNG, WEBP ou GIF · 6 Mo max par photo. La 1ʳᵉ photo sert de couverture.</div>
      </div>
      ${isAdmin && !edit ? `
      <div class="field"><label>Promoteur propriétaire</label>
        <select name="promoter_id">
          ${promoters.map(pr => `<option value="${pr.id}">${esc(pr.company_name || pr.full_name)}</option>`).join('')}
        </select></div>` : ''}
      <button class="btn btn-primary btn-block" type="submit">${edit ? 'Enregistrer les modifications' : 'Publier le programme'}</button>
      ${edit ? '<p class="smaller muted text-center mt">Le programme apparaît immédiatement côté acheteur.</p>' : ''}
    </form>

    ${edit ? `
      <h2 class="sec">Logements du programme</h2>
      <div class="card">${unitsHtml}</div>
      <form id="unit-form" class="card">
        <h3 class="sub">Ajouter un logement</h3>
        <div class="row wrap" style="gap:10px">
          <div class="field" style="flex:1;min-width:90px"><label>Lot *</label><input name="lot" required></div>
          <div class="field" style="flex:1;min-width:90px"><label>Étage</label><input type="number" name="floor" value="0"></div>
          <div class="field" style="flex:1;min-width:90px"><label>Chambres</label><input type="number" name="bedrooms" value="2"></div>
          <div class="field" style="flex:1;min-width:110px"><label>Surface m²</label><input type="number" name="area" value="90"></div>
          <div class="field" style="flex:1;min-width:130px"><label>Prix (DH) *</label><input type="number" name="price" required></div>
        </div>
        <label class="row mt" style="gap:8px"><input type="checkbox" name="available" checked> Disponible à la vente</label>
        <button class="btn btn-outline btn-block mt" type="submit">➕ Ajouter ce logement</button>
      </form>` : ''}
  `, isAdmin ? 'projects' : 'projects');

  document.getElementById('proj-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      name: fd.get('name'), city: fd.get('city'), district: fd.get('district'), description: fd.get('description'),
      price_from: Number(fd.get('price_from')), delivery_date: fd.get('delivery_date') || null,
      status: fd.get('status'), units_total: Number(fd.get('units_total')) || 0, progress: Number(fd.get('progress')) || 0,
      amenities: String(fd.get('amenities') || '').split(',').map(s => s.trim()).filter(Boolean),
      images: imgs,
    };
    if (isAdmin && !edit) payload.promoter_id = Number(fd.get('promoter_id'));
    try {
      const res = edit ? await API.put(base + '/' + p.id, payload) : await API.post(base, payload);
      toast(edit ? 'Programme mis à jour' : 'Programme publié — les acheteurs sont notifiés 🎉');
      location.hash = edit ? '#/promoter/project/' + res.id + '/edit' : (isAdmin ? '#/admin/projects' : '#/promoter/projects');
      if (edit) { router(); }
    } catch (err) { toast(err.message); }
  });

  const unitForm = document.getElementById('unit-form');
  if (unitForm) unitForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(unitForm);
    try {
      await API.post(base + '/' + p.id + '/units', {
        lot: fd.get('lot'), floor: Number(fd.get('floor')) || 0, bedrooms: Number(fd.get('bedrooms')) || 1,
        area: Number(fd.get('area')) || 0, price: Number(fd.get('price')), available: fd.get('available') !== null,
      });
      toast('Logement ajouté');
      router();
    } catch (err) { toast(err.message); }
  });

  /* ---- Photos du programme ---- */
  let imgs = (p && Array.isArray(p.images) ? p.images : []).filter(i => typeof i === 'string' && i.startsWith('/'));
  const grid = document.getElementById('imgs-grid');
  const renderImgs = () => {
    grid.innerHTML = imgs.length ? imgs.map((u, i) => `
      <div class="upload-thumb${i === 0 ? ' is-cover' : ''}">
        <img src="${esc(u)}" alt="Photo ${i + 1}" loading="lazy">
        ${i === 0 ? '<span class="upload-cover">Couverture</span>' : ''}
        <button type="button" class="upload-del" data-i="${i}" title="Retirer">✕</button>
      </div>`).join('') : '<div class="small muted" style="grid-column:1/-1">Aucune photo pour l\'instant.</div>';
  };
  renderImgs();
  const fileInput = document.getElementById('img-file');
  fileInput.addEventListener('change', async () => {
    const files = Array.from(fileInput.files || []);
    if (!files.length) return;
    fileInput.value = '';
    const btn = fileInput.closest('label');
    const orig = btn.textContent;
    btn.textContent = '⏳ Upload en cours…';
    try {
      for (const f of files) {
        const r = await API.upload(f);
        imgs.push(r.url);
      }
      renderImgs();
      toast(files.length > 1 ? 'Photos ajoutées ✅' : 'Photo ajoutée ✅');
    } catch (err) { toast(err.message); }
    btn.textContent = orig;
  });
  grid.addEventListener('click', (e) => {
    const del = e.target.closest('.upload-del');
    if (del) {
      const i = Number(del.getAttribute('data-i'));
      imgs.splice(i, 1);
      renderImgs();
    }
  });

  document.querySelectorAll('[data-uaction="delUnit"]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Supprimer ce logement ?')) return;
    try {
      await API.del(base + '/' + p.id + '/units/' + b.getAttribute('data-uid'));
      toast('Logement supprimé');
      router();
    } catch (e) { toast(e.message); }
  }));
}

/* ============================================================
   PANNEAU ADMINISTRATION (accès total)
   ============================================================ */
async function viewAdmin() {
  const s = await API.get('/admin/stats');
  document.getElementById('app').innerHTML = shell('Administration', `
    <div class="alert alert-info mb"><b>Pilotage DariMax</b> · vue d'ensemble de la plateforme · accès total</div>
    ${s.projectsNew ? `<div class="alert alert-gold mb"><b>${s.projectsNew} programme(s) en attente de vérification</b> — passez-les en revue.<br><a href="#/admin/projects">→ Traiter maintenant</a></div>` : ''}
    ${s.purchasesPending ? `<div class="alert alert-gold mb"><b>${s.purchasesPending} étape(s) d'achat à approuver</b> — validez les étapes pour faire avancer vos acheteurs.<br><a href="#/admin/purchases">→ Ouvrir les dossiers</a></div>` : ''}
    <div class="kpi-grid" style="display:grid;grid-template-columns:repeat(2,1fr);gap:12px;margin-bottom:16px">
      <div class="kpi"><b>${s.users}</b><span>Utilisateurs</span><div class="smaller muted">${s.buyers} acheteurs · ${s.promoters} promoteurs</div></div>
      <div class="kpi"><b>${s.projects}</b><span>Programmes</span><div class="smaller muted">${s.projectsVerified} vérifiés</div></div>
      <div class="kpi"><b>${s.purchases}</b><span>Dossiers d'achat</span><div class="smaller muted">${s.purchasesPending} à approuver · ${s.purchasesTermine} terminés</div></div>
      <div class="kpi"><b>${money(s.revenue)}</b><span>Chiffre d'affaires (CMI)</span><div class="smaller muted">${s.transactions} transactions</div></div>
    </div>
    <h2 class="sec">Accès rapide</h2>
    <div class="stack">
      <a class="btn btn-primary btn-block" href="#/admin/users">👥 Utilisateurs &amp; comptes</a>
      <a class="btn btn-primary btn-block" href="#/admin/projects">🏗 Programmes &amp; vérifications</a>
      <a class="btn btn-primary btn-block" href="#/admin/purchases">🗂 Dossiers d'achat</a>
      <a class="btn btn-primary btn-block" href="#/admin/transactions">💳 Transactions &amp; paiements</a>
      <a class="btn btn-primary btn-block" href="#/admin/leads">📥 Leads &amp; conversions</a>
      <a class="btn btn-gold btn-block" href="#/assistant">🤖 Assistant IA</a>
    </div>
    <h2 class="sec">Activité plateforme</h2>
    <div class="card" style="display:flex;flex-wrap:wrap;gap:14px;justify-content:space-between">
      <div class="text-center" style="flex:1;min-width:70px"><b class="proj-price">${s.leads}</b><div class="small muted">leads</div></div>
      <div class="text-center" style="flex:1;min-width:70px"><b class="proj-price">${s.rdv}</b><div class="small muted">RDV</div></div>
      <div class="text-center" style="flex:1;min-width:70px"><b class="proj-price">${s.favorites}</b><div class="small muted">favoris</div></div>
      <div class="text-center" style="flex:1;min-width:70px"><b class="proj-price">${s.messages}</b><div class="small muted">messages</div></div>
      <div class="text-center" style="flex:1;min-width:70px"><b class="proj-price">${s.visits}</b><div class="small muted">visites</div></div>
    </div>
  `, 'dashboard');
}

async function viewAdminUsers() {
  const users = await API.get('/admin/users');
  document.getElementById('app').innerHTML = shell('Utilisateurs', `
    <div class="alert alert-info mb">${users.length} comptes · gérez les rôles et la vérification des promoteurs.</div>
    ${users.map(u => `
      <div class="card">
        <div class="row between">
          <div class="row"><div class="av" style="width:42px;height:42px;border-radius:50%;background:var(--grad-primary);color:#fff;display:grid;place-items:center;font-weight:800">${initials(u.full_name)}</div>
            <div><b>${esc(u.full_name)}</b><div class="small muted">${esc(u.email)}</div></div></div>
          <span class="badge ${u.role === 'admin' ? 'badge-violet' : u.role === 'promoter' ? 'badge-gold' : 'badge-navy'}">${u.role === 'admin' ? 'Admin' : u.role === 'promoter' ? 'Promoteur' : 'Acheteur'}</span>
        </div>
        <div class="small muted mt">${u.role !== 'admin' ? `${fmt(u.budget || 0)} DH · ${esc(u.city_pref || '—')} · ${esc(u.resident_country)}` : 'Compte racine DariMax'}</div>
        ${u.role === 'promoter' ? `<div class="small mt"><span class="badge ${u.promoter_verified ? 'badge-verified' : 'badge-gold'}">${u.promoter_verified ? '● Promoteur vérifié' : 'Promoteur en attente'}</span> ${esc(u.company_name || '')}</div>` : ''}
        ${u.role !== 'admin' ? `
        <div class="row wrap mt" style="gap:8px">
          ${u.role === 'buyer'
            ? `<button class="btn btn-outline btn-sm" data-uaction="role" data-id="${u.id}" data-role="promoter">Promouvoir promoteur</button>`
            : `<button class="btn btn-outline btn-sm" data-uaction="role" data-id="${u.id}" data-role="buyer">Rendre acheteur</button>`}
          ${u.role === 'promoter'
            ? `<button class="btn btn-sm ${u.promoter_verified ? 'btn-danger' : 'btn-primary'}" data-uaction="verify" data-id="${u.id}" data-v="${u.promoter_verified ? 0 : 1}">${u.promoter_verified ? 'Retirer la vérification' : 'Vérifier le promoteur'}</button>`
            : ''}
        </div>` : ''}
      </div>`).join('')}
  `, 'plus');

  document.querySelectorAll('[data-uaction="role"]').forEach(b => b.addEventListener('click', async () => {
    try {
      await API.put('/admin/users/' + b.getAttribute('data-id'), { role: b.getAttribute('data-role') });
      toast('Rôle mis à jour');
      router();
    } catch (e) { toast(e.message); }
  }));
  document.querySelectorAll('[data-uaction="verify"]').forEach(b => b.addEventListener('click', async () => {
    try {
      await API.put('/admin/users/' + b.getAttribute('data-id'), { promoter_verified: b.getAttribute('data-v') === '1' });
      toast(b.getAttribute('data-v') === '1' ? 'Promoteur vérifié ✅' : 'Vérification retirée');
      router();
    } catch (e) { toast(e.message); }
  }));
}

async function viewAdminProjects() {
  const projects = await API.get('/admin/projects');
  document.getElementById('app').innerHTML = shell('Programmes', `
    <div class="alert alert-info mb">${projects.length} programmes · vérifiez, modifiez ou retirez tout programme de la plateforme.</div>
    <a class="btn btn-gold btn-block mb" href="#/admin/project/new">➕ Nouveau programme</a>
    ${projects.map(p => `
      <div class="proj-card">
        ${projectArt(p)}
        <div class="proj-body">
          <div class="row between"><h3>${esc(p.name)}</h3><span class="proj-price">${money(p.price_from)}</span></div>
          <div class="proj-meta"><span>📍 ${esc(p.city)}</span><span>🏢 ${esc(p.promoter_name)}</span><span>🏠 ${p.available_units || 0} dispo.</span></div>
          <div class="mt">
            ${p.verified ? '<span class="badge badge-verified">● Vérifié DariMax</span>' : '<span class="badge badge-gold">En attente de vérification</span>'}
          </div>
          <div class="row wrap mt" style="gap:8px">
            ${!p.verified ? `<button class="btn btn-primary btn-sm" data-paction="verify" data-id="${p.id}">✅ Vérifier</button>`
              : `<button class="btn btn-outline btn-sm" data-paction="verify" data-id="${p.id}">Retirer vérif.</button>`}
            <a class="btn btn-outline btn-sm" href="#/admin/project/${p.id}/edit">✏️ Modifier</a>
            <a class="btn btn-outline btn-sm" href="#/admin/project/${p.id}/stats">📈 Stats</a>
            <a class="btn btn-outline btn-sm" href="#/project/${p.id}">👁 Voir</a>
            <button class="btn btn-danger btn-sm" data-paction="adel" data-id="${p.id}" data-name="${esc(p.name)}">🗑</button>
          </div>
        </div>
      </div>`).join('')}
  `, 'projects');

  document.querySelectorAll('[data-paction="verify"]').forEach(b => b.addEventListener('click', async () => {
    const now = b.getAttribute('data-id');
    const target = projects.find(x => String(x.id) === now);
    try {
      await API.put('/admin/projects/' + now, { verified: !target.verified });
      toast(target.verified ? 'Vérification retirée' : 'Programme vérifié ✅ — le promoteur est notifié');
      router();
    } catch (e) { toast(e.message); }
  }));
  document.querySelectorAll('[data-paction="adel"]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Supprimer définitivement « ' + b.getAttribute('data-name') + ' » ?\nFavoris, achats, leads et unités liés seront supprimés.')) return;
    try {
      await API.del('/admin/projects/' + b.getAttribute('data-id'));
      toast('Programme supprimé');
      router();
    } catch (e) { toast(e.message); }
  }));
}

async function viewAdminPurchases() {
  const rows = await API.get('/admin/purchases');
  const pending = rows.filter(r => r.steps_pending > 0).length;
  document.getElementById('app').innerHTML = shell('Dossiers d\'achat', `
    <div class="alert alert-info mb">${rows.length} dossiers · ${pending} en attente de validation admin.</div>
    ${rows.length ? rows.map(r => `
      <div class="card">
        <div class="row between">
          <b>${esc(r.full_name)}</b>
          ${r.status === 'termine' ? '<span class="badge badge-verified">Propriété acquise 🎉</span>'
            : r.steps_rejected > 0 ? '<span class="badge badge-red">Étape(s) refusée(s)</span>'
            : r.steps_pending > 0 ? `<span class="badge badge-gold">${r.steps_pending} à approuver</span>`
            : '<span class="badge badge-navy">En cours</span>'}
        </div>
        <div class="small muted mt">🏢 ${esc(r.project_name)} · ${esc(r.city)} · ${esc(r.promoter_name)}</div>
        <div class="progress mt"><div class="bar" style="width:${r.steps_total ? Math.round(r.steps_done / r.steps_total * 100) : 0}%"></div></div>
        <div class="row between mt">
          <span class="small muted">Étape ${r.steps_done}/${r.steps_total} approuvée(s) · ${r.steps_pending} en attente</span>
          <a class="btn btn-outline btn-sm" href="#/admin/purchase/${r.id}">Examiner →</a>
        </div>
        <div class="smaller muted mt">Ouvert le ${esc(r.created_at)} · ${esc(r.resident_country)}</div>
      </div>`).join('')
    : '<div class="empty"><span class="em">🗂</span>Aucun dossier d\'achat pour l\'instant.</div>'}
  `, 'plus');
}

async function viewAdminPurchase(id) {
  const { purchase, steps, docs, payments } = await API.get('/admin/purchases/' + id);
  const STEP_ORDER = ['selection', 'visite', 'credit', 'assurance', 'notaire', 'signature', 'installation'];
  const ordered = [...steps].sort((a, b) => STEP_ORDER.indexOf(a.step) - STEP_ORDER.indexOf(b.step));
  const done = ordered.filter(s => s.status === 'valide').length;
  const pendingN = ordered.filter(s => s.status === 'en_attente_validation').length;

  const stepsHtml = ordered.map(s => {
    const icon = s.status === 'valide' ? '✅' : s.status === 'en_attente_validation' ? '⏳' : s.status === 'rejete' ? '⚠️' : '·';
    const cls = s.status === 'valide' ? 'as-done' : s.status === 'en_attente_validation' ? 'as-wait' : s.status === 'rejete' ? 'as-rej' : 'as-idle';
    const statusTxt = s.status === 'valide' ? 'Approuvée' : s.status === 'en_attente_validation' ? 'En attente d\'approbation' : s.status === 'rejete' ? 'Refusée' : 'Non démarrée';
    return `
      <div class="admin-step">
        <span class="as-dot ${cls}">${icon}</span>
        <div class="as-body">
          <b>${STEP_LABELS[s.step]}</b>
          <span class="small ${s.status === 'en_attente_validation' ? '' : 'muted'}">${statusTxt}${s.status === 'rejete' && s.comment ? ' — ' + esc(s.comment) : ''}</span>
          ${s.detail ? `<div class="smaller muted mt">${esc(s.detail)}</div>` : ''}
        </div>
        ${s.status !== 'valide' ? `
          <button class="btn-ok" data-action="approveStep" data-step="${s.step}" title="${s.status === 'non_demarre' ? 'Valider d\'office (accès admin total)' : 'Approuver'}">✓ Approuver</button>
          ${s.status !== 'non_demarre' ? `<button class="btn-danger" data-action="rejectStep" data-step="${s.step}">✕</button>` : ''}` : ''}
      </div>`;
  }).join('');

  document.getElementById('app').innerHTML = shell('Dossier #' + purchase.id, `
    <a class="btn btn-outline btn-sm mb" href="#/admin/purchases">← Tous les dossiers</a>
    <div class="card">
      <div class="row between">
        <b>${esc(purchase.full_name)}</b>
        ${purchase.purchase_status === 'termine' ? '<span class="badge badge-verified">Propriété acquise 🎉</span>'
          : pendingN > 0 ? `<span class="badge badge-gold">${pendingN} étape(s) à approuver</span>`
          : '<span class="badge badge-navy">En cours</span>'}
      </div>
      <div class="small muted mt">${esc(purchase.email)} · ${esc(purchase.phone || '')} · ${esc(purchase.resident_country)}${purchase.budget ? ' · Budget ' + money(purchase.budget) : ''}</div>
      <div class="row wrap mt" style="gap:6px">
        <span class="badge badge-neutral">🏢 ${esc(purchase.project_name)}</span>
        <span class="badge badge-neutral">📍 ${esc(purchase.city)}</span>
        <span class="badge badge-neutral">💰 ${money(purchase.property_price || purchase.price_from)}</span>
        <span class="badge badge-neutral">${purchase.bedrooms ? purchase.bedrooms + ' ch.' : ''} ${purchase.area ? purchase.area + ' m²' : ''} ${purchase.lot ? '· Lot ' + esc(purchase.lot) : ''}</span>
      </div>
      <div class="smaller muted mt">Ouvert le ${esc(purchase.created_at)} · Promoteur : ${esc(purchase.promoter_name)}</div>
    </div>
    <h2 class="sec">Étapes (${done}/${ordered.length} approuvées)</h2>
    ${stepsHtml}
    <h2 class="sec">Documents (${docs.filter(d => d.status === 'valide').length}/${docs.length})</h2>
    ${docs.map(d => `
      <div class="doc"><div class="di">DOC</div>
        <div><b class="small">${esc(d.label)}</b><div class="smaller muted">${docStatusLabel(d.status)}</div></div>
        <span class="badge ds ${d.status === 'valide' ? 'badge-verified' : d.status === 'en_attente' ? 'badge-gold' : 'badge-neutral'}">${d.status === 'valide' ? 'Validé' : d.status === 'en_attente' ? 'En attente' : 'Manquant'}</span></div>`).join('')}
    ${payments.length ? `<h2 class="sec">Paiements</h2>
      <div class="stack">${payments.map(p => `
        <div class="list-row"><div class="lr"><h4>${esc(p.label || 'Paiement')}</h4>
          <div class="ls">${esc(p.transaction_id || '')} · ${esc(p.status)} · ${esc(p.created_at)}</div></div>
        <b class="proj-price">${money(p.amount)}</b></div>`).join('')}</div>` : ''}
  `, 'plus', { back: '#/admin/purchases' });

  document.querySelectorAll('[data-action="approveStep"]').forEach(b => b.addEventListener('click', async () => {
    try {
      const r = await API.post(`/admin/purchases/${id}/steps/${b.getAttribute('data-step')}/approve`);
      toast(r.done ? 'Étape approuvée — dossier terminé, Mabrouk envoyé 🎉' : 'Étape approuvée ✅');
      viewAdminPurchase(id);
    } catch (e) { toast(e.message); }
  }));
  document.querySelectorAll('[data-action="rejectStep"]').forEach(b => b.addEventListener('click', async () => {
    const comment = prompt('Motif du refus (visible par l\'acheteur) :');
    if (comment === null) return;
    try {
      await API.post(`/admin/purchases/${id}/steps/${b.getAttribute('data-step')}/reject`, { comment: comment || undefined });
      toast('Étape refusée');
      viewAdminPurchase(id);
    } catch (e) { toast(e.message); }
  }));
}

async function viewAdminTransactions() {
  const rows = await API.get('/admin/transactions');
  document.getElementById('app').innerHTML = shell('Finances', `
    <div class="alert alert-info mb">${rows.length} transactions · paiements réalisés via la passerelle CMI (sandbox).</div>
    ${rows.length ? rows.map(t => `
      <div class="list-row">
        <div class="av" style="background:var(--grad-accent);color:#fff">${initials(t.full_name)}</div>
        <div class="lr"><h4>${esc(t.service_title || t.provider || 'Paiement')}</h4>
          <div class="ls">${esc(t.full_name)} · ${esc(t.transaction_id || '—')} · ${esc(t.status)} · ${esc(t.created_at)}</div></div>
        <b class="proj-price">${money(t.amount)}</b>
      </div>`).join('')
    : '<div class="empty"><span class="em">💳</span>Aucune transaction pour l\'instant.</div>'}
  `, 'plus');
}

async function viewAdminLeads() {
  const rows = await API.get('/admin/leads');
  document.getElementById('app').innerHTML = shell('Leads & conversion', `
    <div class="alert alert-info mb">${rows.length} leads · pipeline commercial généré automatiquement par les intentions d'achat.</div>
    ${rows.length ? rows.map(l => `
      <div class="list-row">
        <div class="av">${initials(l.full_name)}</div>
        <div class="lr"><h4>${esc(l.full_name)} <span class="badge badge-neutral">${esc(l.resident_country)}</span></h4>
          <div class="ls">${esc(l.project_name || 'Général')} · ${esc(l.promoter_name)} · budget ${money(l.budget)} · score ${l.score}</div></div>
        ${l.rdv ? '<span class="badge badge-verified">RDV</span>' : '<span class="badge badge-gold">nouveau</span>'}
      </div>`).join('')
    : '<div class="empty"><span class="em">📥</span>Aucun lead pour l\'instant.</div>'}
  `, 'plus');
}

/* ============================================================
   STATISTIQUES PAR PROGRAMME (admin + promoteur)
   ============================================================ */
async function viewProjectStats(id, isAdmin) {
  const base = isAdmin ? '/admin' : '/promoter';
  const s = await API.get(base + '/projects/' + id + '/stats');
  const p = s.project_id ? s : await API.get('/projects/' + id);
  const rows = [
    ['👁 Vues totales', s.views, 'consultations du dossier'],
    ['👤 Visiteurs uniques', s.unique_viewers, 'acheteurs distincts'],
    ['❤ Favoris', s.favorites, 'sauvegardes'],
    ['📅 Visites réservées', s.visits, 'sur site'],
    ['📥 Leads générés', s.leads, 'pipeline'],
    ['📁 Dossiers d\'achat', s.purchases, 'ouverts'],
    ['🏠 Unités / dispo.', s.units + ' / ' + s.units_available, 'inventaire'],
    ['💰 CA paiements', money(s.revenue), 'via CMI'],
  ];
  document.getElementById('app').innerHTML = shell('Statistiques', `
    <div class="alert alert-info mb"><b>${esc(s.name || p.name || 'Programme')}</b> · indicateurs de performance.</div>
    <div class="kpi-grid" style="display:grid;grid-template-columns:repeat(2,1fr);gap:12px">
      ${rows.map(r => `<div class="kpi"><b>${r[1]}</b><span>${r[0]}</span><div class="smaller muted">${r[2]}</div></div>`).join('')}
    </div>
    <a class="btn btn-outline btn-block mt" href="${isAdmin ? '#/admin/projects' : '#/promoter/projects'}">← Retour aux programmes</a>
  `, isAdmin ? 'projects' : 'projects');
}

/* ============================================================
   ADMIN — AUDIT TRAIL (journal immuable)
   ============================================================ */
async function viewAdminAudit() {
  const { rows, integrity } = await API.get('/admin/audit');
  const badge = integrity.ok
    ? '<span class="badge badge-verified">🛡 Chaîne intègre · ' + integrity.count + ' entrées</span>'
    : '<span class="badge badge-red">⚠ Intégrité compromise (entrée #' + integrity.brokenAt + ')</span>';
  document.getElementById('app').innerHTML = shell('Journal d\'audit', `
    <div class="alert alert-info mb">Chaque action sensible est enregistrée dans un journal <b>append-only</b> et reliée par une <b>chaîne de hash</b> (SHA-256). Toute altération est détectable → <b>facture opposable</b>.</div>
    <div class="card mb">${badge}
      <div class="row wrap mt" style="gap:8px">
        <button class="btn btn-outline btn-sm" type="button" data-download="/admin/audit/export" data-filename="audit-darimax.csv">⬇ Exporter CSV</button>
        <button class="btn btn-outline btn-sm" data-audit="verify">🔎 Revérifier l'intégrité</button>
      </div>
    </div>
    <div class="stack">
      ${rows.length ? rows.map(a => `
        <div class="card" style="padding:10px 12px">
          <div class="row between"><b class="small">${esc(a.action)}</b><span class="smaller muted">${esc(a.ts)}</span></div>
          <div class="smaller muted mt">par ${esc(a.actor_email || 'système')}${a.actor_role ? ' · ' + esc(a.actor_role) : ''}${a.entity_type ? ' · ' + esc(a.entity_type) + ' #' + a.entity_id : ''}</div>
          ${a.details ? `<div class="smaller muted mt">${esc(a.details).slice(0, 160)}</div>` : ''}
          <div class="smaller mt" style="font-family:monospace;color:#8a7b56">${esc(a.hash).slice(0, 24)}…</div>
        </div>`).join('')
      : '<div class="empty"><span class="em">🧾</span>Aucun événement pour l\'instant.</div>'}
    </div>
  `, 'audit');

  document.querySelectorAll('[data-audit="verify"]').forEach(b => b.addEventListener('click', async () => {
    const r = await API.get('/admin/audit/verify');
    toast(r.ok ? 'Chaîne d\'intégrité valide ✅' : '⚠ Altération détectée à l\'entrée #' + r.brokenAt);
  }));
}

/* ============================================================
   ADMIN — CONSOLE IA (agent DariMax)
   Questions sans réponse → répondre / transformer en FAQ
   ============================================================ */
async function viewAdminAi() {
  const [escs, auto, fb] = await Promise.all([
    API.get('/admin/ai/escalations'),
    API.get('/admin/ai/auto'),
    API.get('/admin/ai/feedback'),
  ]);
  document.getElementById('app').innerHTML = shell('Console IA — Agent', `
    <div class="alert alert-info mb">L'agent DariMax répond grâce aux documents du projet (PRD, cadrage, entretiens experts) et à vos réponses automatiques. Les questions qu'il ne sait pas traiter arrivent ici : répondez directement à l'utilisateur, ou cochez « réponse automatique » pour qu'il réponde seul à tous.</div>
    <h2 class="sec">🕵️ Questions sans réponse
      <span class="badge ${escs.open.length ? 'badge-gold' : 'badge-neutral'}">${escs.open.length} en attente</span></h2>
    ${escs.open.length ? escs.open.map(e => `
      <div class="card mb" data-esc="${e.id}">
        <div class="row between"><b>${esc(e.question)}</b><span class="smaller muted">${esc(e.user_name || e.user_email)}</span></div>
        <div class="smaller muted mt">Posée le ${esc(e.created_at)}</div>
        <textarea class="esc-reply" rows="2" placeholder="Votre réponse à cet utilisateur…"></textarea>
        <div class="row mt" style="gap:8px;align-items:center">
          <label class="smaller" style="flex:1"><input type="checkbox" class="esc-auto"> Ajouter en réponse automatique (l'agent répondra seul à tous)</label>
          <button class="btn btn-gold btn-sm" data-esc-send>Répondre</button>
        </div>
      </div>`).join('')
    : '<div class="empty"><span class="em">✅</span>Aucune question en attente.</div>'}
    <h2 class="sec">📚 Réponses automatiques</h2>
    <div class="card mb">
      <div class="field"><label>Question</label><input id="auto-title" placeholder="Ex : C'est quoi la TVA sur un appartement neuf ?"></div>
      <div class="field"><label>Réponse que l'agent donnera</label><textarea id="auto-content" rows="3" placeholder="Réponse complète…"></textarea></div>
      <button class="btn btn-primary btn-block" id="auto-add">➕ Ajouter cette réponse</button>
    </div>
    ${auto.length ? `<div class="stack">${auto.map(a => `
      <div class="card" style="padding:10px 12px">
        <div class="row between"><b class="small">${esc(a.title)}</b><button class="btn btn-outline btn-sm" data-del-auto="${a.id}">Supprimer</button></div>
        <div class="smaller muted mt">${esc(a.content).slice(0, 220)}</div>
      </div>`).join('')}</div>` : '<div class="empty"><span class="em">📚</span>Aucune réponse automatique. Ajoutez-en une ou transformez une question en attente en réponse automatique.</div>'}
    <h2 class="sec">✅ Réponses envoyées</h2>
    <div class="stack">
      ${escs.recent.length ? escs.recent.map(e => `
        <div class="card" style="padding:10px 12px">
          <div class="row between"><b class="small">« ${esc(e.question)} »</b><span class="smaller muted">→ ${esc(e.user_name || e.user_email)} · ${esc(e.answered_at)}</span></div>
          <div class="smaller mt muted">${esc(e.reply)}</div>
        </div>`).join('')
      : '<div class="empty"><span class="em">💬</span>Aucune réponse envoyée pour le moment.</div>'}
    </div>
    <h2 class="sec">📊 Feedback des utilisateurs</h2>
    <div class="stack">
      ${fb.length ? fb.map(f => `
        <div class="card" style="padding:10px 12px">
          <div class="row between"><span style="font-size:1.1rem">${f.vote === 'up' ? '👍' : '👎'}</span><span class="smaller muted">${esc(f.user_name || f.user_email)} · ${esc(f.created_at)}</span></div>
          ${f.question ? `<div class="smaller muted mt">Q : ${esc(f.question).slice(0, 160)}</div>` : ''}
          ${f.answer ? `<div class="smaller muted mt">${esc(f.answer).slice(0, 200)}</div>` : ''}
        </div>`).join('')
      : '<div class="empty"><span class="em">📊</span>Aucun feedback pour l\'instant.</div>'}
    </div>
  `, 'plus');

  document.querySelectorAll('[data-esc-send]').forEach(b => b.addEventListener('click', async () => {
    const card = b.closest('[data-esc]');
    const id = card.getAttribute('data-esc');
    const reply = card.querySelector('.esc-reply').value.trim();
    const auto = card.querySelector('.esc-auto').checked;
    if (!reply) return toast('Écrivez une réponse avant d\'envoyer');
    b.disabled = true;
    try {
      await API.post('/admin/ai/escalations/' + id + '/reply', { reply, auto });
      toast(auto ? 'Réponse envoyée et ajoutée à la FAQ ✅' : 'Réponse envoyée à l\'utilisateur ✅');
      card.remove();
    } catch (e) { toast('Erreur lors de l\'envoi'); b.disabled = false; }
  }));

  document.getElementById('auto-add').addEventListener('click', async () => {
    const title = document.getElementById('auto-title').value.trim();
    const content = document.getElementById('auto-content').value.trim();
    if (!title || !content) return toast('Renseignez la question et la réponse');
    try {
      await API.post('/admin/ai/auto', { title, content });
      toast('Réponse automatique ajoutée ✅');
      location.reload();
    } catch (e) { toast('Erreur lors de l\'ajout'); }
  });

  document.querySelectorAll('[data-del-auto]').forEach(b => b.addEventListener('click', async () => {
    try {
      await API.del('/admin/ai/auto/' + b.getAttribute('data-del-auto'));
      toast('Réponse supprimée');
      location.reload();
    } catch (e) { toast('Erreur lors de la suppression'); }
  }));
}

/* ============================================================
   ADMIN — REVUE KYC PROMOTEURS
   ============================================================ */
async function viewAdminKyc() {
  const rows = await API.get('/admin/kyc');
  const pending = rows.filter(r => r.kyc_status === 'en_attente').length;
  document.getElementById('app').innerHTML = shell('KYC promoteurs', `
    <div class="alert alert-info mb">${pending} dossier(s) en attente de revue · vérification de l'identité des promoteurs (ICE, RC, patente).</div>
    ${rows.map(p => `
      <div class="card">
        <div class="row between"><b>${esc(p.company_name)}</b>
          <span class="badge ${p.kyc_status === 'approuve' ? 'badge-verified' : p.kyc_status === 'en_attente' ? 'badge-gold' : p.kyc_status === 'rejete' ? 'badge-red' : 'badge-neutral'}">
            ${p.kyc_status === 'approuve' ? '● Approuvé' : p.kyc_status === 'en_attente' ? '⏳ En attente' : p.kyc_status === 'rejete' ? '✕ Rejeté' : 'Non soumis'}</span></div>
        <div class="small muted mt">${esc(p.full_name)} · ${esc(p.email)} · ICE ${esc(p.ice || '—')} · RC ${esc(p.rc || '—')}${p.address ? ' · ' + esc(p.address) : ''}</div>
        ${p.docs && p.docs.length ? `<div class="small mt">📎 ${p.docs.map(d => `${esc(d.label || d.doc_type)} <span class="muted">(${esc(d.status)})</span>`).join(' · ')}</div>` : ''}
        ${p.kyc_comment ? `<div class="smaller muted mt">Note : ${esc(p.kyc_comment)}</div>` : ''}
        ${p.kyc_status === 'en_attente' ? `
        <div class="row wrap mt" style="gap:8px">
          <button class="btn btn-primary btn-sm" data-kyc="approve" data-id="${p.id}">✅ Approuver</button>
          <button class="btn btn-danger btn-sm" data-kyc="reject" data-id="${p.id}">✕ Rejeter</button>
        </div>` : ''}
      </div>`).join('')}
  `, 'plus');

  document.querySelectorAll('[data-kyc]').forEach(b => b.addEventListener('click', async () => {
    const decision = b.getAttribute('data-kyc');
    const comment = decision === 'reject' ? (prompt('Motif du rejet :') || 'Pièces incomplètes') : null;
    try {
      await API.put('/admin/kyc/' + b.getAttribute('data-id'), { decision, comment });
      toast(decision === 'approve' ? 'Dossier approuvé — promoteur vérifié ✅' : 'Dossier rejeté');
      router();
    } catch (e) { toast(e.message); }
  }));
}

/* ============================================================
   ADMIN — DONNÉES : exports CSV, sauvegardes, emails
   ============================================================ */
async function viewAdminData() {
  const [backups, emails] = await Promise.all([API.get('/admin/backups'), API.get('/admin/emails')]);
  document.getElementById('app').innerHTML = shell('Données & sauvegardes', `
    <div class="alert alert-info mb">Exports CSV, sauvegardes automatiques SQLite et courrier transactionnel émis.</div>
    <h2 class="sec">Exports CSV</h2>
    <div class="stack">
      <button class="btn btn-outline btn-block" type="button" data-download="/admin/export/users" data-filename="utilisateurs.csv">👥 Utilisateurs</button>
      <button class="btn btn-outline btn-block" type="button" data-download="/admin/export/projects" data-filename="programmes.csv">🏗 Programmes</button>
      <button class="btn btn-outline btn-block" type="button" data-download="/admin/export/leads" data-filename="leads.csv">📥 Leads</button>
      <button class="btn btn-outline btn-block" type="button" data-download="/admin/export/transactions" data-filename="transactions.csv">💳 Transactions</button>
    </div>
    <h2 class="sec">Sauvegardes SQLite</h2>
    <div class="card">
      <button class="btn btn-primary btn-block" data-backup="now">💾 Sauvegarder maintenant</button>
      <div class="smaller muted mt">Rétention : 10 dernières · déclenchées par l'admin</div>
      ${backups.length ? `<div class="stack mt">${backups.map(b => `
        <div class="row between"><span class="small">🗄 ${esc(b.file)}</span><span class="smaller muted">${(b.size / 1024).toFixed(0)} Ko</span></div>`).join('')}</div>` : ''}
    </div>
    <h2 class="sec">Emails transactionnels</h2>
    <div class="stack">
      ${emails.length ? emails.map(e => `
        <div class="card" style="padding:10px 12px"><div class="row between"><b class="small">${esc(e.subject)}</b><span class="smaller muted">${esc(e.created_at)}</span></div>
        <div class="smaller muted mt">→ ${esc(e.to_email)} · ${esc(e.status)}</div></div>`).join('')
      : '<div class="empty"><span class="em">✉️</span>Aucun email envoyé pour l\'instant.</div>'}
    </div>
  `, 'plus');

  document.querySelectorAll('[data-backup="now"]').forEach(b => b.addEventListener('click', async () => {
    try {
      const r = await API.post('/admin/backups');
      toast('Sauvegarde créée : ' + r.file);
      router();
    } catch (e) { toast(e.message); }
  }));
}

/* ============================================================
   ADMIN — MENU « PLUS » (accès regroupé)
   ============================================================ */
async function viewAdminMenu() {
  const s = await API.get('/admin/stats');
  const ai = await API.get('/admin/ai/escalations').catch(() => ({ open: [] }));
  const items = [
    { href: '#/admin/kyc', icon: '🪪', title: 'KYC promoteurs', desc: 'Revue d\'identité & vérification' },
    { href: '#/admin/users', icon: '👥', title: 'Comptes', desc: s.users + ' utilisateurs · rôles' },
    { href: '#/admin/transactions', icon: '💳', title: 'Finances', desc: money(s.revenue) + ' · CMI' },
    { href: '#/admin/data', icon: '💾', title: 'Données & sauvegardes', desc: 'Exports CSV · backups SQLite' },
    { href: '#/admin/purchases', icon: '🗂', title: 'Dossiers d\'achat', desc: s.purchases + ' dossiers en suivi' },
    { href: '#/admin/leads', icon: '📥', title: 'Leads & conversion', desc: s.leads + ' leads · pipeline' },
    { href: '#/admin/ai', icon: '🕵️', title: 'Console IA', desc: (ai.open && ai.open.length) ? ai.open.length + ' question(s) sans réponse' : 'Agent DariMax · réponses auto' },
    { href: '#/assistant', icon: '🤖', title: 'Assistant IA', desc: 'Agent DariMax · répond à vos questions' },
  ];
  document.getElementById('app').innerHTML = shell('Plus', `
    <div class="alert alert-info mb">Toutes les sections d'administration, regroupées.</div>
    <div class="plus-grid">
      ${items.map(i => `<a class="plus-card" href="${i.href}"><span class="plus-ic">${i.icon}</span><span><b>${i.title}</b><span class="smaller muted">${i.desc}</span></span><span class="chev">›</span></a>`).join('')}
    </div>
  `, 'plus');
}

/* ============================================================
   PROMOTEUR — KYC (profil entreprise + documents)
   ============================================================ */
async function viewPromoterKyc() {
  const { promoter, docs } = await API.get('/promoter/kyc');
  const statusBadge = promoter.kyc_status === 'approuve'
    ? '<span class="badge badge-verified">● KYC approuvé — compte vérifié</span>'
    : promoter.kyc_status === 'rejete'
      ? `<span class="badge badge-red">✕ KYC rejeté${promoter.kyc_comment ? ' : ' + esc(promoter.kyc_comment) : ''}</span>`
      : promoter.kyc_status === 'en_attente'
        ? '<span class="badge badge-gold">⏳ KYC en attente de revue DariMax</span>'
        : '<span class="badge badge-neutral">KYC non soumis</span>';
  document.getElementById('app').innerHTML = shell('KYC promoteur', `
    <div class="alert alert-info mb">Vérifiez votre identité d'entreprise (ICE · RC · patente) pour obtenir le badge « Vérifié DariMax » et renforcer la confiance des acheteurs.</div>
    <div class="card mb">${statusBadge}</div>
    <form id="kyc-form">
      <div class="field"><label>Raison sociale</label><input name="company_name" value="${esc(promoter.company_name || '')}" required></div>
      <div class="field"><label>ICE</label><input name="ice" value="${esc(promoter.ice || '')}" placeholder="Identifiant Commun de l'Entreprise" required></div>
      <div class="field"><label>RC (Registre de Commerce)</label><input name="rc" value="${esc(promoter.rc || '')}" required></div>
      <div class="field"><label>Adresse du siège</label><input name="address" value="${esc(promoter.address || '')}"></div>
      <button class="btn btn-primary btn-block" type="submit">${promoter.kyc_status === 'non_soumis' ? 'Soumettre mon dossier KYC' : 'Resoumettre mon dossier KYC'}</button>
    </form>
    <h2 class="sec">Documents</h2>
    ${docs.length ? docs.map(d => `
      <div class="card" style="padding:10px 12px"><div class="row between"><b class="small">${esc(d.label || d.doc_type)}</b><span class="badge badge-neutral">${esc(d.status)}</span></div>
      <div class="smaller muted mt">${esc(d.file_url)} · ${esc(d.uploaded_at)}</div></div>`).join('')
      : '<div class="empty"><span class="em">📎</span>Aucun document. Ajoutez votre patente, ICE ou attestation.</div>'}
    <form id="kyc-doc-form" class="mt">
      <div class="field"><label>Type de document</label>
        <select name="doc_type"><option value="patente">Patente</option><option value="ice">Attestation ICE</option><option value="rc">Registre de Commerce</option><option value="autre">Autre justificatif</option></select></div>
      <div class="field"><label>Libellé</label><input name="label" placeholder="Ex : Patente 2026"></div>
      <div class="field"><label>Lien du document (upload à venir)</label><input name="file_url" placeholder="/uploads/patente.pdf"></div>
      <button class="btn btn-outline btn-block" type="submit">📎 Ajouter le document</button>
    </form>
  `, 'kyc');

  document.getElementById('kyc-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await API.put('/promoter/kyc', { company_name: fd.get('company_name'), ice: fd.get('ice'), rc: fd.get('rc'), address: fd.get('address') });
      toast('Dossier soumis — en attente de revue DariMax');
      router();
    } catch (err) { toast(err.message); }
  });
  document.getElementById('kyc-doc-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await API.post('/promoter/kyc/docs', { doc_type: fd.get('doc_type'), label: fd.get('label'), file_url: fd.get('file_url') });
      toast('Document ajouté');
      router();
    } catch (err) { toast(err.message); }
  });
}
