/* MASKAN — API Auth & Users */
const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const db = require('../db');
const { sign, requireAuth } = require('../auth');
const { audit, sendEmail } = require('../util');

const router = express.Router();

/* --- Anti brute-force : limite de tentatives échouées de connexion --- */
const LOGIN_MAX = 8; // tentatives échouées
const LOGIN_WINDOW = 15 * 60 * 1000; // 15 minutes
const loginAttempts = new Map(); // clé "ip|email" -> { count, resetAt }

function loginKey(req, email) {
  return (req.ip || '?') + '|' + String(email || '').toLowerCase().trim();
}

function trackLoginAttempt(req, email) {
  const key = loginKey(req, email);
  const now = Date.now();
  const entry = loginAttempts.get(key);
  const cur = entry && now <= entry.resetAt ? entry : { count: 0, resetAt: now + LOGIN_WINDOW };
  cur.count += 1;
  loginAttempts.set(key, cur);
  if (cur.count > LOGIN_MAX) {
    // purge mémoire régulière
    if (loginAttempts.size > 5000) {
      for (const [k, v] of loginAttempts) if (now > v.resetAt) loginAttempts.delete(k);
    }
    return true;
  }
  return false;
}

function clearLoginAttempts(req, email) {
  loginAttempts.delete(loginKey(req, email));
}

const VERIFY_TTL = 48 * 3600 * 1000; // lien valable 48h

function makeVerifyToken() {
  return crypto.randomBytes(32).toString('hex');
}

function sendVerificationEmail(user, verifyToken, host) {
  const link = 'http://' + (host || 'localhost:4000') + '/#/verify?token=' + verifyToken;
  return sendEmail({
    to: user.email,
    toName: user.full_name,
    subject: 'Bienvenue sur DariMax 🎉 — confirmez votre email',
    text: `Bonjour ${user.full_name},\n\nBienvenue sur DariMax, la plateforme de confiance pour acheter un appartement neuf au Maroc.\n\nPour activer votre compte et pouvoir ouvrir un dossier d'achat, confirmez votre adresse email en cliquant sur le lien ci-dessous :\n\n${link}\n\nCe lien est valable 48 heures. Si vous n'êtes pas à l'origine de cette inscription, ignorez simplement cet email.\n\nL'équipe DariMax`,
  });
}

/* Renvoie l'utilisateur sans les champs sensibles (password, hash PIN, token de vérification) */
function safeUser(row) {
  if (!row) return null;
  const u = { ...row };
  delete u.password_hash;
  delete u.pin_hash;
  delete u.verify_token;
  delete u.verify_expires;
  u.pin_set = !!row.pin_hash;
  return u;
}

router.post('/auth/signup', (req, res) => {
  const { email, password, full_name, phone, resident_country, budget, city_pref } = req.body || {};
  if (!email || !password || !full_name) {
    return res.status(400).json({ error: 'email, password et full_name sont requis' });
  }
  const normalizedEmail = String(email).trim().toLowerCase();
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
  if (exists) return res.status(409).json({ error: 'Cet email est déjà utilisé' });

  const hash = bcrypt.hashSync(password, 10);
  const verifyToken = makeVerifyToken();
  const verifyExpires = new Date(Date.now() + VERIFY_TTL).toISOString();
  const r = db.prepare(`INSERT INTO users (email,password_hash,full_name,phone,role,resident_country,budget,city_pref,email_verified,verify_token,verify_expires)
    VALUES (?,?,?,?,?,?,?,?,0,?,?)`)
    .run(normalizedEmail, hash, full_name, phone || null, 'buyer', resident_country || 'Maroc', budget || null, city_pref || null, verifyToken, verifyExpires);

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid);
  sendVerificationEmail(user, verifyToken, req.get('host')).catch(() => {});
  audit({ _actor: user }, 'auth.signup', 'user', user.id, { email: user.email, role: user.role, verification_email: true });
  res.status(201).json({ token: sign(user), user: safeUser(user) });
});

router.post('/auth/verify', (req, res) => {
  const { token } = req.body || {};
  if (!token) return res.status(400).json({ error: 'token requis' });
  const user = db.prepare('SELECT * FROM users WHERE verify_token = ?').get(token);
  if (!user) return res.status(404).json({ error: 'Lien invalide ou expiré. Demandez un nouveau lien.' });
  if (user.verify_expires && new Date(user.verify_expires).getTime() < Date.now()) {
    return res.status(410).json({ error: 'Ce lien a expiré. Demandez un nouveau lien de vérification.' });
  }
  db.prepare("UPDATE users SET email_verified = 1, verify_token = NULL, verify_expires = NULL WHERE id = ?").run(user.id);
  audit({ _actor: user }, 'auth.verify', 'user', user.id, { email: user.email });
  res.json({ ok: true, user: safeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id)) });
});

router.post('/auth/resend-verify', requireAuth, (req, res) => {
  if (req.user.email_verified === 1) return res.status(400).json({ error: 'Votre email est déjà vérifié' });
  const verifyToken = makeVerifyToken();
  const verifyExpires = new Date(Date.now() + VERIFY_TTL).toISOString();
  db.prepare('UPDATE users SET verify_token = ?, verify_expires = ? WHERE id = ?').run(verifyToken, verifyExpires, req.user.id);
  sendVerificationEmail(req.user, verifyToken, req.get('host')).catch(() => {});
  audit(req, 'auth.verify_resend', 'user', req.user.id, {});
  res.json({ ok: true });
});

/* ---------- Code PIN (déverrouillage rapide, sans HTTPS requis) ---------- */
function isValidPin(pin) {
  return typeof pin === 'string' && /^\d{4}$/.test(pin);
}

router.post('/auth/pin', requireAuth, (req, res) => {
  const { pin } = req.body || {};
  if (!isValidPin(pin)) return res.status(400).json({ error: 'Le code PIN doit contenir exactement 4 chiffres' });
  db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(bcrypt.hashSync(pin, 10), req.user.id);
  audit(req, 'auth.pin_set', 'user', req.user.id, {});
  res.json({ ok: true });
});

router.post('/auth/pin/check', requireAuth, (req, res) => {
  const { pin } = req.body || {};
  if (!req.user.pin_set) return res.status(400).json({ error: 'Aucun code PIN configuré' });
  const row = db.prepare('SELECT pin_hash FROM users WHERE id = ?').get(req.user.id);
  const ok = isValidPin(pin) && !!row && bcrypt.compareSync(pin, row.pin_hash);
  if (!ok) audit(req, 'auth.pin_failed', 'user', req.user.id, {});
  res.json({ ok });
});

router.delete('/auth/pin', requireAuth, (req, res) => {
  db.prepare('UPDATE users SET pin_hash = NULL WHERE id = ?').run(req.user.id);
  audit(req, 'auth.pin_remove', 'user', req.user.id, {});
  res.json({ ok: true });
});

router.post('/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail);
  if (!user || !bcrypt.compareSync(password || '', user.password_hash)) {
    if (trackLoginAttempt(req, email)) {
      return res.status(429).json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' });
    }
    return res.status(401).json({ error: 'Email ou mot de passe incorrect' });
  }
  clearLoginAttempts(req, email);
  const safe = { ...user };
  delete safe.password_hash;
  audit({ _actor: safe }, 'auth.login', 'user', safe.id, { email: safe.email });
  res.json({ token: sign(safe), user: safeUser(safe) });
});

router.get('/me', requireAuth, (req, res) => res.json({ user: req.user }));

router.put('/me', requireAuth, (req, res) => {
  const allowed = ['full_name', 'phone', 'budget', 'city_pref', 'resident_country', 'cin', 'nationality', 'onboarding_done'];
  const sets = [];
  const vals = [];
  for (const k of allowed) {
    if (req.body && req.body[k] !== undefined) { sets.push(`${k} = ?`); vals.push(req.body[k]); }
  }
  if (sets.length) {
    vals.push(req.user.id);
    db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
  }
  const u = db.prepare('SELECT id,email,full_name,phone,role,resident_country,budget,city_pref,cin,nationality,onboarding_done,email_verified,CASE WHEN pin_hash IS NOT NULL THEN 1 ELSE 0 END AS pin_set FROM users WHERE id = ?').get(req.user.id);
  audit(req, 'user.profile_update', 'user', req.user.id, { fields: Object.keys(req.body || {}).filter((k) => allowed.includes(k)) });
  res.json({ user: u });
});

module.exports = router;
