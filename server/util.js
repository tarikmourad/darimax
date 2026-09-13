/* ============================================================
   MASKAN — Utilitaires partagés
   audit trail (chaîne de hash), emails transactionnels,
   export CSV, sauvegardes SQLite.
   ============================================================ */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const db = require('./db');

/* ------------------------------------------------------------
   AUDIT TRAIL — journal immuable (append-only, chaîne de hash)
   Chaque entrée référence le hash de la précédente, ce qui rend
   toute altération intermédiaire détectable.
------------------------------------------------------------ */
function getPrevHash() {
  const row = db.prepare('SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1').get();
  return row ? row.hash : '0'.repeat(64);
}

/* Normalise `details` (objet ou chaîne déjà sérialisée) pour un hash stable */
function normDetails(details) {
  if (details == null) return null;
  return typeof details === 'string' ? details : JSON.stringify(details);
}

function computeHash(prev, entry) {
  return crypto
    .createHash('sha256')
    .update(prev + JSON.stringify({ action: entry.action, entity_type: entry.entity_type, entity_id: entry.entity_id, details: normDetails(entry.details), ts: entry.ts }))
    .digest('hex');
}

/**
 * audit({req}, action, entityType, entityId, details)
 * `req` optionnel — sinon passer actorId/actorEmail/actorRole.
 */
function audit(req, action, entityType, entityId, details) {
  let actorId = null;
  let actorEmail = null;
  let actorRole = null;
  if (req && req.user) {
    actorId = req.user.id;
    actorEmail = req.user.email;
    actorRole = req.user.role;
  } else if (req && req.body && req.body._actor) {
    actorId = req.body._actor.id;
    actorEmail = req.body._actor.email;
    actorRole = req.body._actor.role;
  } else if (req && req._actor) {
    actorId = req._actor.id;
    actorEmail = req._actor.email;
    actorRole = req._actor.role;
  }
  const entry = {
    ts: new Date().toISOString(),
    actor_id: actorId,
    actor_email: actorEmail,
    actor_role: actorRole,
    action,
    entity_type: entityType || null,
    entity_id: entityId == null ? null : Number(entityId),
    details: normDetails(details),
  };
  const prevHash = getPrevHash();
  const hash = computeHash(prevHash, entry);
  db.prepare(
    'INSERT INTO audit_log (ts,actor_id,actor_email,actor_role,action,entity_type,entity_id,details,prev_hash,hash) VALUES (?,?,?,?,?,?,?,?,?,?)'
  ).run(entry.ts, actorId, actorEmail, actorRole, entry.action, entry.entity_type, entry.entity_id, entry.details, prevHash, hash);
  return hash;
}

/* Vérifie l'intégrité de la chaîne de hash (tamper-proof check) */
function verifyAuditChain() {
  const rows = db.prepare('SELECT id,ts,actor_id,actor_email,actor_role,action,entity_type,entity_id,details,prev_hash,hash FROM audit_log ORDER BY id ASC').all();
  let prev = '0'.repeat(64);
  for (const r of rows) {
    const recomputed = computeHash(r.prev_hash === '0'.repeat(64) ? prev : r.prev_hash, {
      action: r.action,
      entity_type: r.entity_type,
      entity_id: r.entity_id,
      details: r.details,
      ts: r.ts,
    });
    if (r.prev_hash !== prev) return { ok: false, brokenAt: r.id, reason: 'prev_hash_rupture' };
    if (recomputed !== r.hash) return { ok: false, brokenAt: r.id, reason: 'hash_mismatch' };
    prev = r.hash;
  }
  return { ok: true, count: rows.length };
}

/* ------------------------------------------------------------
   EMAILS TRANSACTIONNELS — transport JSON (mock, aucune
   connexion SMTP requise) + archivage en base.
------------------------------------------------------------ */
const mailer = nodemailer.createTransport({
  jsonTransport: true,
});

function sendEmail({ to, toName, subject, text }) {
  return new Promise((resolve, reject) => {
    mailer.sendMail({ from: 'DariMax <no-reply@maskan.ma>', to, subject, text }, (err, info) => {
      if (err) return reject(err);
      db.prepare('INSERT INTO emails (to_email,to_name,subject,body,status) VALUES (?,?,?,?,?)').run(
        to, toName || null, subject, text, 'envoye'
      );
      resolve(info);
    });
  });
}

/* ------------------------------------------------------------
   EXPORT CSV
------------------------------------------------------------ */
function toCSV(headers, rows) {
  const esc = (v) => {
    if (v == null) return '';
    const s = String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lines = [headers.map(esc).join(',')];
  for (const r of rows) lines.push(headers.map((h) => esc(r[h])).join(','));
  return '\uFEFF' + lines.join('\n');
}

/* ------------------------------------------------------------
   SAUVEGARDES SQLITE — snapshot WAL-safe + nettoyage rétention
------------------------------------------------------------ */
function createBackup() {
  const dir = path.join(__dirname, '..', 'data', 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const dest = path.join(dir, `maskan-${stamp}.db`);
  const src = path.join(__dirname, '..', 'data', 'maskan.db');
  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  fs.copyFileSync(src, dest);
  pruneBackups(dir, 10);
  return dest;
}

function pruneBackups(dir, keep) {
  const files = fs.readdirSync(dir).filter((f) => f.startsWith('maskan-') && f.endsWith('.db'));
  files.sort().reverse();
  for (const f of files.slice(keep)) fs.unlinkSync(path.join(dir, f));
}

function listBackups() {
  const dir = path.join(__dirname, '..', 'data', 'backups');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.startsWith('maskan-') && f.endsWith('.db'))
    .map((f) => {
      const st = fs.statSync(path.join(dir, f));
      return { file: f, size: st.size, mtime: st.mtime.toISOString() };
    })
    .sort((a, b) => b.file.localeCompare(a.file));
}

module.exports = { audit, verifyAuditChain, sendEmail, toCSV, createBackup, listBackups };
