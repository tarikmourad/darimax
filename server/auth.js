/* MASKAN — Auth middleware (JWT) */
const jwt = require('jsonwebtoken');
const db = require('./db');

const SECRET = process.env.JWT_SECRET || 'maskan-demo-secret-change-in-prod';
if (!process.env.JWT_SECRET) {
  if (process.env.NODE_ENV === 'production') {
    console.error('✋ JWT_SECRET est obligatoire en production. Arrêt du serveur.');
    process.exit(1);
  }
  console.warn('⚠ JWT_SECRET non défini (mode démo) — définissez JWT_SECRET en production.');
}

function sign(user) {
  return jwt.sign(
    { id: user.id, role: user.role },
    SECRET,
    { expiresIn: '24h' }
  );
}

function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Authentification requise' });
  try {
    const payload = jwt.verify(token, SECRET);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.id);
    if (!user) return res.status(401).json({ error: 'Utilisateur introuvable' });
    delete user.password_hash;
    delete user.verify_token;
    delete user.verify_expires;
    user.pin_set = !!user.pin_hash;
    delete user.pin_hash;
    req.user = user;
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Session invalide ou expirée' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Accès refusé' });
    }
    next();
  };
}

module.exports = { sign, requireAuth, requireRole, SECRET };
