/* MASKAN — API Visites & Messagerie */
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth');
const { audit, sendEmail } = require('../util');

const router = express.Router();

/* --- Visites --- */
/* Créneaux horaires : toutes les heures de 9h à 17h. */
const VISIT_SLOTS = Array.from({ length: 9 }, (_, i) => String(i + 9).padStart(2, '0') + ':00');

router.get('/visits', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT v.*, p.name AS project_name, p.city, pr.company_name AS promoter_name
    FROM visits v
    JOIN projects p ON p.id = v.project_id
    JOIN promoters pr ON pr.id = p.promoter_id
    WHERE v.user_id = ? ORDER BY v.date DESC`).all(req.user.id);
  res.json(rows);
});

/* Créneaux déjà réservés pour un programme et une date donnés */
router.get('/visits/slots', requireAuth, (req, res) => {
  const { project_id, date } = req.query || {};
  if (!project_id || !date) return res.status(400).json({ error: 'project_id et date requis' });
  const rows = db.prepare("SELECT slot FROM visits WHERE project_id = ? AND date = ? AND status != 'annulee'").all(project_id, date);
  res.json(rows.map(r => r.slot));
});

router.post('/visits', requireAuth, (req, res) => {
  const { project_id, date, slot, type, notes } = req.body || {};
  if (!project_id || !date || !slot) return res.status(400).json({ error: 'project_id, date et slot requis' });
  if (!VISIT_SLOTS.includes(slot)) return res.status(400).json({ error: 'Créneau invalide : visites de 9h à 17h, toutes les heures' });
  if (date < new Date().toISOString().slice(0, 10)) return res.status(400).json({ error: 'Impossible de réserver à une date passée' });
  const clash = db.prepare("SELECT id FROM visits WHERE project_id = ? AND date = ? AND slot = ? AND status != 'annulee'").get(project_id, date, slot);
  if (clash) return res.status(409).json({ error: 'Ce créneau est déjà réservé pour ce programme. Choisissez une autre heure.' });
  const r = db.prepare('INSERT INTO visits (user_id,project_id,date,slot,type,notes,status) VALUES (?,?,?,?,?,?,?)')
    .run(req.user.id, project_id, date, slot, type || 'physique', notes || null, 'confirmee');

  /* Visite confirmée d'office → l'étape « visite » du dossier actif sur ce programme
     part automatiquement en validation admin (pas de validation promoteur). */
  const pur = db.prepare("SELECT * FROM purchases WHERE user_id = ? AND project_id = ? AND status = 'en_cours'").get(req.user.id, project_id);
  if (pur) {
    const st = db.prepare("SELECT * FROM purchase_steps WHERE purchase_id = ? AND step = 'visite'").get(pur.id);
    if (st && ['non_demarre', 'en_cours', 'rejete'].includes(st.status)) {
      db.prepare("UPDATE purchase_steps SET status = 'en_attente_validation', comment = NULL, detail = ?, updated_at = datetime('now') WHERE id = ?")
        .run(`Visite ${type === 'virtuel' ? 'virtuelle' : 'physique'} le ${date} à ${slot} — confirmée automatiquement`, st.id);
      db.prepare('INSERT INTO notifications (user_id,type,content,link) VALUES (?,?,?,?)').run(
        req.user.id, 'info', `Visite confirmée le ${date} à ${slot}. L'étape « Visite » est envoyée pour validation par l'équipe DariMax.`, '#/purchase');
      audit(req, 'buyer.purchase_step_submit', 'purchase', pur.id, { step: 'visite', auto: true, date, slot });
    }
  }

  /* Notification au promoteur : quelqu'un veut visiter son programme. */
  const proj = db.prepare(`
    SELECT p.name AS project_name, pr.user_id AS promoter_user_id,
      u.email AS promoter_email, u.full_name AS promoter_name
    FROM projects p
    JOIN promoters pr ON pr.id = p.promoter_id
    JOIN users u ON u.id = pr.user_id
    WHERE p.id = ?`).get(project_id);
  if (proj && proj.promoter_user_id && proj.promoter_user_id !== req.user.id) {
    db.prepare('INSERT INTO notifications (user_id,type,content,link) VALUES (?,?,?,?)').run(
      proj.promoter_user_id, 'visite',
      `${req.user.full_name || 'Un acheteur'} souhaite visiter « ${proj.project_name} » le ${date} à ${slot}.`,
      '#/promoter');
    audit(req, 'promoter.visit_request', 'project', project_id, { date, slot, buyer: req.user.id });
  }

  /* Emails transactionnels : confirmation à l'acheteur + information au promoteur. */
  const visitType = type === 'virtuel' ? 'virtuelle' : 'physique';
  sendEmail({
    to: req.user.email,
    toName: req.user.full_name,
    subject: `Visite confirmée — « ${proj ? proj.project_name : ''} » le ${date} à ${slot}`,
    text: `Bonjour ${req.user.full_name},\n\nVotre visite est confirmée ✅\n\n🏢 Programme : ${proj ? proj.project_name : ''}\n📅 Date : ${date}\n🕙 Heure : ${slot}\n🏠 Type : ${visitType === 'virtuel' ? 'visite virtuelle' : 'visite physique'}\n\nUn email de rappel vous sera envoyé la veille. Retrouvez le détail dans « Mes visites ».\n\nL'équipe DariMax`,
  }).catch(() => {});
  if (proj && proj.promoter_email && proj.promoter_user_id !== req.user.id) {
    sendEmail({
      to: proj.promoter_email,
      toName: proj.promoter_name,
      subject: `Nouvelle demande de visite — « ${proj.project_name} »`,
      text: `Bonjour ${proj.promoter_name},\n\n${req.user.full_name || 'Un acheteur'} (${req.user.email}) souhaite visiter « ${proj.project_name} » :\n\n📅 ${date} à ${slot} · ${visitType === 'virtuel' ? 'visite virtuelle' : 'visite physique'}\n\nRetrouvez la demande dans votre tableau de bord.\n\nL'équipe DariMax`,
    }).catch(() => {});
  }
  res.status(201).json({ id: r.lastInsertRowid });
});

router.put('/visits/:id', requireAuth, (req, res) => {
  const { status } = req.body || {};
  db.prepare('UPDATE visits SET status = ? WHERE id = ? AND user_id = ?').run(status, req.params.id, req.user.id);
  res.json({ ok: true });
});

/* --- Conversations --- */
function ensureConversation(a, b) {
  const [min, max] = a < b ? [a, b] : [b, a];
  let row = db.prepare('SELECT * FROM conversations WHERE user_a = ? AND user_b = ?').get(min, max);
  if (!row) {
    const r = db.prepare('INSERT INTO conversations (user_a, user_b) VALUES (?,?)').run(min, max);
    row = db.prepare('SELECT * FROM conversations WHERE id = ?').get(r.lastInsertRowid);
  }
  return row;
}

router.get('/conversations', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT c.*,
      (SELECT u.full_name FROM users u WHERE u.id = CASE WHEN c.user_a = ? THEN c.user_b ELSE c.user_a END) AS other_name,
      (SELECT u.role FROM users u WHERE u.id = CASE WHEN c.user_a = ? THEN c.user_b ELSE c.user_a END) AS other_role,
      (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.sender_id != ? AND m.read = 0) AS unread,
      (SELECT content FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_message,
      (SELECT created_at FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_at
    FROM conversations c
    WHERE c.user_a = ? OR c.user_b = ?
    ORDER BY COALESCE(last_at, c.created_at) DESC`).all(req.user.id, req.user.id, req.user.id, req.user.id, req.user.id);
  res.json(rows);
});

router.post('/conversations', requireAuth, (req, res) => {
  const { user_b, topic } = req.body || {};
  const target = Number(user_b);
  if (!target || !Number.isInteger(target) || target <= 0 || target === req.user.id) {
    return res.status(400).json({ error: 'user_b invalide' });
  }
  const conv = ensureConversation(req.user.id, target);
  if (topic) db.prepare('UPDATE conversations SET topic = ? WHERE id = ?').run(topic, conv.id);
  res.json(conv);
});

/* Vérifie que l'utilisateur est participant de la conversation (anti-IDOR) */
function participantConversation(req, id) {
  return db.prepare('SELECT * FROM conversations WHERE id = ? AND (user_a = ? OR user_b = ?)').get(id, req.user.id, req.user.id);
}

router.get('/conversations/:id/messages', requireAuth, (req, res) => {
  if (!participantConversation(req, req.params.id)) {
    return res.status(404).json({ error: 'Conversation introuvable' });
  }
  db.prepare('UPDATE messages SET read = 1 WHERE conversation_id = ? AND sender_id != ?').run(req.params.id, req.user.id);
  const rows = db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id ASC').all(req.params.id);
  res.json(rows);
});

router.post('/conversations/:id/messages', requireAuth, (req, res) => {
  const { content, type } = req.body || {};
  if (!content) return res.status(400).json({ error: 'content requis' });
  if (!participantConversation(req, req.params.id)) {
    return res.status(404).json({ error: 'Conversation introuvable' });
  }
  const r = db.prepare('INSERT INTO messages (conversation_id,sender_id,type,content) VALUES (?,?,?,?)')
    .run(req.params.id, req.user.id, type || 'texte', content);
  res.status(201).json(db.prepare('SELECT * FROM messages WHERE id = ?').get(r.lastInsertRowid));
});

module.exports = router;
