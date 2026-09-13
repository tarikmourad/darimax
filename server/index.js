/* ============================================================
   MASKAN — Serveur principal
   API REST (Express 5) + serveur statique PWA front
   ============================================================ */
const express = require('express');
const path = require('path');
const { startReminders } = require('./reminders');

const app = express();
const PORT = process.env.PORT || 4000;

app.disable('x-powered-by');

/* CORS restreint : même origine (PWA servie par ce serveur) + liste explicite via CORS_ORIGINS */
const EXTRA_ORIGINS = (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  let allowed = false;
  if (origin) {
    try { allowed = new URL(origin).host === req.headers.host; } catch (e) { /* origine invalide */ }
    if (EXTRA_ORIGINS.includes(origin)) allowed = true;
    if (allowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
  }
  if (req.method === 'OPTIONS') return res.sendStatus(allowed ? 204 : 403);
  next();
});

/* En-têtes de sécurité (équivalent d'un middleware helmet minimal, sans dépendance) */
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; " +
    "script-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self' data:; " +
    "frame-ancestors 'none'; object-src 'none'; base-uri 'self'"
  );
  next();
});

function reqHostFrom(origin) {
  try { return new URL(origin).host; } catch (e) { return null; }
}

app.use(express.json({ limit: '2mb' }));

/* Santé */
app.get('/api/health', (req, res) => res.json({ ok: true, service: 'maskan', time: new Date().toISOString() }));

/* Routes API */
app.use('/api', require('./routes/auth'));
app.use('/api', require('./routes/projects'));
app.use('/api', require('./routes/visits-chat'));
app.use('/api', require('./routes/purchase'));
app.use('/api', require('./routes/services'));
app.use('/api', require('./routes/ai'));
app.use('/api', require('./routes/promoter'));
app.use('/api', require('./routes/admin'));
app.use('/api', require('./routes/upload'));

/* API inconnue → 404 JSON (jamais le fallback SPA) */
app.use('/api', (req, res) => res.status(404).json({ error: 'Route API introuvable' }));

/* Page d'accueil — vitrine publique (l'app SPA reste sur /app et /index.html) */
app.get('/', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'site', 'index.html')));
app.get('/site', (req, res) => res.redirect('/site/index.html'));

/* Documents institutionnels PDF (générés à la volée) */
const documents = require('./document');
const PDF_NAMES = {
  'darimax-livre-blanc': 'Livre-Blanc-DariMax.pdf',
  'darimax-plaquette': 'Plaquette-DariMax.pdf',
  'darimax-guide-verification': 'Guide-Verification-DariMax.pdf',
  'darimax-modele-economique': 'Modele-Economique-DariMax.pdf'
};
app.get('/site/resources/:doc.pdf', (req, res) => {
  const name = PDF_NAMES[req.params.doc];
  if (!name) return res.status(404).json({ error: 'Document introuvable' });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${name}"`);
  const renders = {
    'darimax-livre-blanc': documents.livreBlanc,
    'darimax-plaquette': documents.plaquette,
    'darimax-guide-verification': documents.guideVerification,
    'darimax-modele-economique': documents.modeleEconomique
  };
  try {
    renders[req.params.doc](res);
  } catch (e) {
    console.error(e);
    if (res.headersSent) return res.end();
    return res.status(500).json({ error: 'Erreur de génération du document' });
  }
});

/* Front PWA statique */
app.use(express.static(path.join(__dirname, '..', 'public')));

/* SPA fallback */
app.get(/^(?!\/api).*/, (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

/* Gestion d'erreurs JSON */
app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.expose ? err.message : 'Erreur interne du serveur' });
});

app.listen(PORT, () => {
  console.log(`\n  MASKAN est en ligne`);
  console.log(`  → Application : http://localhost:${PORT}`);
  console.log(`  → API :        http://localhost:${PORT}/api/health`);
  console.log(`  Comptes démo : salima@example.com / promoteur@atlas.ma / admin@maskan.ma (mot de passe : demo1234)\n`);
  startReminders();
});
