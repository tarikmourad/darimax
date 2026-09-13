/* MASKAN — API Administration (accès total)
   Gestion des utilisateurs, programmes, vérifications, achats,
   transactions, leads et notifications.
   Réservé au rôle admin.
*/
const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { audit, verifyAuditChain, toCSV, sendEmail } = require('../util');

const router = express.Router();
router.use('/admin', requireAuth, requireRole('admin'));

/* ---------- Tableau de bord ---------- */
router.get('/admin/stats', (req, res) => {
  const c = (sql, ...v) => db.prepare(sql).get(...v).c;
  const s = (sql, ...v) => db.prepare(sql).get(...v).s || 0;
  res.json({
    users: c('SELECT COUNT(*) AS c FROM users'),
    buyers: c("SELECT COUNT(*) AS c FROM users WHERE role = 'buyer'"),
    promoters: c("SELECT COUNT(*) AS c FROM users WHERE role = 'promoter'"),
    admins: c("SELECT COUNT(*) AS c FROM users WHERE role = 'admin'"),
    projects: c('SELECT COUNT(*) AS c FROM projects'),
    projectsVerified: c('SELECT COUNT(*) AS c FROM projects WHERE verified = 1'),
    projectsNew: c('SELECT COUNT(*) AS c FROM projects WHERE verified = 0'),
    purchases: c('SELECT COUNT(*) AS c FROM purchases'),
    purchasesActive: c(`SELECT COUNT(*) AS c FROM purchase_steps WHERE status != 'non_demarre' AND status != 'valide'`),
    purchasesTermine: c(`SELECT COUNT(*) AS c FROM purchases WHERE status = 'termine'`),
    purchasesPending: c(`SELECT COUNT(*) AS c FROM purchase_steps WHERE status = 'en_attente_validation'`),
    transactions: c('SELECT COUNT(*) AS c FROM payments'),
    revenue: s('SELECT SUM(amount) AS s FROM payments'),
    leads: c('SELECT COUNT(*) AS c FROM leads'),
    rdv: c('SELECT COUNT(*) AS c FROM leads WHERE rdv = 1'),
    messages: c('SELECT COUNT(*) AS c FROM messages'),
    conversations: c('SELECT COUNT(*) AS c FROM conversations'),
    favorites: c('SELECT COUNT(*) AS c FROM favorites'),
    visits: c('SELECT COUNT(*) AS c FROM visits'),
  });
});

/* ---------- Utilisateurs ---------- */
const USER_COLS = 'u.id, u.email, u.full_name, u.phone, u.role, u.cin, u.nationality, u.resident_country, u.budget, u.city_pref, u.created_at, u.onboarding_done';

router.get('/admin/users', (req, res) => {
  const rows = db.prepare(`
    SELECT ${USER_COLS}, pr.company_name, pr.verified AS promoter_verified
    FROM users u LEFT JOIN promoters pr ON pr.user_id = u.id
    ORDER BY u.role ASC, u.created_at DESC`).all();
  res.json(rows);
});

router.put('/admin/users/:id', (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'Utilisateur introuvable' });
  if (user.role === 'admin') return res.status(403).json({ error: 'Impossible de modifier un compte administrateur' });

  const { role, promoter_verified } = req.body || {};
  if (role) {
    if (!['buyer', 'promoter'].includes(role)) return res.status(400).json({ error: 'Rôle invalide' });
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, user.id);
    if (role === 'promoter') {
      const existing = db.prepare('SELECT * FROM promoters WHERE user_id = ?').get(user.id);
      if (!existing) {
        db.prepare('INSERT INTO promoters (user_id, company_name, verified) VALUES (?,?,0)').run(user.id, `${user.full_name} Immobilier`);
      }
    }
  }
  if (promoter_verified !== undefined) {
    const pr = db.prepare('SELECT * FROM promoters WHERE user_id = ?').get(user.id);
    if (pr) db.prepare('UPDATE promoters SET verified = ? WHERE id = ?').run(promoter_verified ? 1 : 0, pr.id);
  }
  const updated = db.prepare(`
    SELECT ${USER_COLS}, pr.company_name, pr.verified AS promoter_verified
    FROM users u LEFT JOIN promoters pr ON pr.user_id = u.id WHERE u.id = ?`).get(user.id);
  audit(req, 'admin.user_update', 'user', user.id, { role: role || user.role, promoter_verified });
  res.json(updated);
});

router.post('/admin/users/:id/notify', (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'Utilisateur introuvable' });
  const { content } = req.body || {};
  if (!content) return res.status(400).json({ error: 'content requis' });
  db.prepare('INSERT INTO notifications (user_id,type,content,link) VALUES (?,?,?,?)').run(user.id, 'admin', content, req.body.link || '#/notifications');
  audit(req, 'admin.notify_user', 'user', user.id, { content });
  res.status(201).json({ ok: true });
});

router.post('/admin/notify-all', (req, res) => {
  const { content } = req.body || {};
  if (!content) return res.status(400).json({ error: 'content requis' });
  const users = db.prepare('SELECT id FROM users').all();
  const notif = db.prepare('INSERT INTO notifications (user_id,type,content,link) VALUES (?,?,?,?)');
  for (const u of users) notif.run(u.id, 'admin', content, req.body.link || '#/notifications');
  audit(req, 'admin.notify_all', null, null, { content, count: users.length });
  res.status(201).json({ ok: true, count: users.length });
});

/* ---------- Programmes ---------- */
router.get('/admin/projects', (req, res) => {
  const rows = db.prepare(`
    SELECT p.*, pr.company_name AS promoter_name, pr.verified AS promoter_verified,
      (SELECT COUNT(*) FROM properties x WHERE x.project_id = p.id AND x.available = 1) AS available_units,
      (SELECT COUNT(*) FROM properties x WHERE x.project_id = p.id) AS units_count
    FROM projects p JOIN promoters pr ON pr.id = p.promoter_id
    ORDER BY p.verified ASC, p.id DESC`).all();
  for (const r of rows) {
    try { r.amenities = JSON.parse(r.amenities); } catch (e) { r.amenities = []; }
    try { r.images = JSON.parse(r.images); } catch (e) { r.images = []; }
  }
  res.json(rows);
});

router.get('/admin/projects/:id', (req, res) => {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'Programme introuvable' });
  try { p.amenities = JSON.parse(p.amenities); } catch (e) { p.amenities = []; }
  try { p.images = JSON.parse(p.images); } catch (e) { p.images = []; }
  p.properties = db.prepare('SELECT * FROM properties WHERE project_id = ? ORDER BY id').all(p.id);
  res.json(p);
});

router.post('/admin/projects', (req, res) => {
  const { name, city, district, description, delivery_date, price_from, units_total, progress, amenities, status, promoter_id, latitude, longitude, images } = req.body || {};
  if (!name || !city || !price_from) return res.status(400).json({ error: 'name, city et price_from requis' });
  let pid = promoter_id;
  if (!pid) {
    const anyPromoter = db.prepare('SELECT id FROM promoters ORDER BY id LIMIT 1').get();
    if (!anyPromoter) return res.status(400).json({ error: 'Aucun promoteur disponible' });
    pid = anyPromoter.id;
  }
  const r = db.prepare(`INSERT INTO projects (promoter_id,name,city,district,description,status,delivery_date,price_from,units_total,progress,amenities,verified,images,latitude,longitude)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(pid, name, city, district || null, description || null, status || 'en_construction', delivery_date || null, price_from, units_total || 0, progress || 0, JSON.stringify(amenities || []), 0, JSON.stringify(images || []), latitude || null, longitude || null);
  audit(req, 'admin.project_create', 'project', r.lastInsertRowid, { name, city });
  res.status(201).json({ id: r.lastInsertRowid });
});

router.put('/admin/projects/:id', (req, res) => {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'Programme introuvable' });
  const { name, city, district, description, delivery_date, price_from, units_total, progress, amenities, status, verified, promoter_id, latitude, longitude, images } = req.body || {};

  const wasVerified = p.verified;
  const nowVerified = verified === undefined ? p.verified : (verified ? 1 : 0);
  const verifiedDate = (!wasVerified && nowVerified) ? new Date().toISOString().slice(0, 10) : p.verified_date;
  const newAmenities = amenities !== undefined ? JSON.stringify(amenities) : p.amenities;
  const newImages = images !== undefined ? JSON.stringify(images) : p.images;

  db.prepare(`UPDATE projects SET name=?,city=?,district=?,description=?,status=?,delivery_date=?,price_from=?,units_total=?,progress=?,amenities=?,verified=?,verified_date=?,promoter_id=?,latitude=?,longitude=?,images=? WHERE id=?`)
    .run(name || p.name, city || p.city, district !== undefined ? district : p.district, description !== undefined ? description : p.description,
      status || p.status, delivery_date !== undefined ? delivery_date : p.delivery_date,
      price_from !== undefined ? price_from : p.price_from, units_total !== undefined ? units_total : p.units_total,
      progress !== undefined ? progress : p.progress, newAmenities,
      nowVerified, verifiedDate, promoter_id || p.promoter_id, latitude !== undefined ? latitude : p.latitude, longitude !== undefined ? longitude : p.longitude, newImages, p.id);

  if (!wasVerified && nowVerified) {
    const promoter = db.prepare('SELECT * FROM promoters WHERE id = ?').get(p.promoter_id);
    if (promoter) {
      db.prepare('INSERT INTO notifications (user_id,type,content,link) VALUES (?,?,?,?)').run(promoter.user_id, 'success', '✅ Votre programme « ' + p.name + ' » a été vérifié par DariMax. Il est désormais affiché avec le badge vérifié.', '#/promoter/projects');
    }
  }
  audit(req, 'admin.project_update', 'project', p.id, { verified: wasVerified !== nowVerified ? nowVerified : undefined, fields: ['name','city','district','status','delivery_date','price_from','units_total','progress','promoter_id'].filter((k) => req.body[k] !== undefined) });
  res.json({ ok: true, id: p.id });
});

router.delete('/admin/projects/:id', (req, res) => {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'Programme introuvable' });
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM favorites WHERE project_id = ?').run(p.id);
    db.prepare('DELETE FROM dislikes WHERE project_id = ?').run(p.id);
    db.prepare('DELETE FROM project_views WHERE project_id = ?').run(p.id);
    db.prepare('DELETE FROM visits WHERE project_id = ?').run(p.id);
    db.prepare('DELETE FROM properties WHERE project_id = ?').run(p.id);
    const purchases = db.prepare('SELECT id FROM purchases WHERE project_id = ?').all(p.id);
    for (const pu of purchases) {
      db.prepare('DELETE FROM purchase_steps WHERE purchase_id = ?').run(pu.id);
      db.prepare('DELETE FROM purchase_docs WHERE purchase_id = ?').run(pu.id);
    }
    db.prepare('DELETE FROM purchases WHERE project_id = ?').run(p.id);
    db.prepare('DELETE FROM leads WHERE project_id = ?').run(p.id);
    db.prepare('DELETE FROM projects WHERE id = ?').run(p.id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  audit(req, 'admin.project_delete', 'project', p.id, { name: p.name });
  res.json({ ok: true });
});

router.post('/admin/projects/:id/units', (req, res) => {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'Programme introuvable' });
  const { lot, floor, bedrooms, area, price, available } = req.body || {};
  if (!lot || !price) return res.status(400).json({ error: 'lot et price requis' });
  const r = db.prepare('INSERT INTO properties (project_id,lot,floor,bedrooms,area,price,available) VALUES (?,?,?,?,?,?,?)')
    .run(p.id, lot, floor || 0, bedrooms || 1, area || 0, price, available === false ? 0 : 1);
  audit(req, 'admin.unit_create', 'property', r.lastInsertRowid, { project_id: p.id, lot, price });
  res.status(201).json({ id: r.lastInsertRowid });
});

router.delete('/admin/projects/:id/units/:uid', (req, res) => {
  db.prepare('DELETE FROM properties WHERE id = ? AND project_id = ?').run(req.params.uid, req.params.id);
  audit(req, 'admin.unit_delete', 'property', req.params.uid, { project_id: req.params.id });
  res.json({ ok: true });
});

/* ---------- Achats ---------- */
router.get('/admin/purchases', (req, res) => {
  const rows = db.prepare(`
    SELECT pu.*, u.full_name, u.email, u.resident_country, p.name AS project_name, p.city, p.price_from, pr.company_name AS promoter_name,
      (SELECT COUNT(*) FROM purchase_steps s WHERE s.purchase_id = pu.id AND s.status = 'valide') AS steps_done,
      (SELECT COUNT(*) FROM purchase_steps s WHERE s.purchase_id = pu.id) AS steps_total,
      (SELECT COUNT(*) FROM purchase_steps s WHERE s.purchase_id = pu.id AND s.status = 'en_attente_validation') AS steps_pending,
      (SELECT COUNT(*) FROM purchase_steps s WHERE s.purchase_id = pu.id AND s.status = 'rejete') AS steps_rejected,
      (SELECT s.step FROM purchase_steps s WHERE s.purchase_id = pu.id AND s.status = 'en_attente_validation' LIMIT 1) AS current_step
    FROM purchases pu
    JOIN users u ON u.id = pu.user_id
    JOIN projects p ON p.id = pu.project_id
    JOIN promoters pr ON pr.id = p.promoter_id
    ORDER BY pu.id DESC`).all();
  res.json(rows);
});

const STEP_LABELS = {
  selection: 'Sélection du projet', visite: 'Visite', credit: 'Financement',
  assurance: 'Assurance emprunteur', notaire: 'Notaire & acte', signature: 'Signature & clés',
  installation: 'Installation & services',
};

/* ---------- Détail d'un dossier d'achat (validation admin) ---------- */
router.get('/admin/purchases/:id', (req, res) => {
  const purchase = db.prepare(`
    SELECT pu.id AS id, pu.user_id, pu.project_id, pu.property_id, pu.status AS purchase_status, pu.created_at,
      u.full_name, u.email, u.phone, u.cin, u.nationality, u.resident_country, u.budget,
      p.name AS project_name, p.city, p.district, p.price_from, p.units_total, p.status AS project_status,
      pr.company_name AS promoter_name, pr.address AS promoter_address,
      pp.lot, pp.floor, pp.bedrooms, pp.area, pp.price AS property_price
    FROM purchases pu
    JOIN users u ON u.id = pu.user_id
    JOIN projects p ON p.id = pu.project_id
    LEFT JOIN properties pp ON pp.id = pu.property_id
    JOIN promoters pr ON pr.id = p.promoter_id
    WHERE pu.id = ?`).get(req.params.id);
  if (!purchase) return res.status(404).json({ error: 'Dossier introuvable' });

  const steps = db.prepare('SELECT * FROM purchase_steps WHERE purchase_id = ? ORDER BY id').all(purchase.id);
  const docs = db.prepare('SELECT * FROM purchase_docs WHERE purchase_id = ? ORDER BY id').all(purchase.id);
  const payments = db.prepare('SELECT * FROM payments WHERE user_id = ? ORDER BY id DESC LIMIT 10').all(purchase.user_id);
  res.json({ purchase, steps, docs, payments });
});

/* ---------- Approbation d'une étape par l'admin ---------- */
router.post('/admin/purchases/:id/steps/:step/approve', (req, res) => {
  const purchase = db.prepare('SELECT * FROM purchases WHERE id = ?').get(req.params.id);
  if (!purchase) return res.status(404).json({ error: 'Dossier introuvable' });
  const step = db.prepare('SELECT * FROM purchase_steps WHERE purchase_id = ? AND step = ?').get(purchase.id, req.params.step);
  if (!step) return res.status(400).json({ error: 'Étape inconnue' });
  if (step.status === 'valide') return res.status(400).json({ error: 'Étape déjà validée' });
  /* L'admin a un accès total : il peut valider d'office même une étape non soumise par l'acheteur. */
  const forced = step.status !== 'en_attente_validation' && step.status !== 'rejete';

  db.prepare("UPDATE purchase_steps SET status = 'valide', comment = NULL, updated_at = datetime('now') WHERE id = ?").run(step.id);
  const STEP_DOCS = {
    visite: ['piece_identite'],
    credit: ['justificatif_revenus', 'prelevements', 'avis_imposition'],
    assurance: ['police_assurance'],
    notaire: ['procuration'],
    signature: ['contrat_reservation', 'offre_credit'],
  };
  const docs = STEP_DOCS[step.step] || [];
  for (const dt of docs) {
    db.prepare("UPDATE purchase_docs SET status = 'valide', updated_at = datetime('now') WHERE purchase_id = ? AND doc_type = ? AND status = 'en_attente'").run(purchase.id, dt);
  }

  const buyer = db.prepare('SELECT * FROM users WHERE id = ?').get(purchase.user_id);
  const project = db.prepare('SELECT name, city, price_from FROM projects WHERE id = ?').get(purchase.project_id);
  audit(req, 'admin.purchase_step_approve', 'purchase', purchase.id, { step: step.step, forced });
  db.prepare('INSERT INTO notifications (user_id,type,content,link) VALUES (?,?,?,?)').run(
    purchase.user_id, 'success', `Étape « ${STEP_LABELS[step.step] || step.step} » approuvée ✅ — votre dossier avance !`, '#/purchase'
  );

  /* Toutes les étapes validées → dossier terminé + félicitations */
  const remaining = db.prepare("SELECT COUNT(*) AS c FROM purchase_steps WHERE purchase_id = ? AND status != 'valide'").get(purchase.id).c;
  if (remaining === 0) {
    db.prepare("UPDATE purchases SET status = 'termine' WHERE id = ?").run(purchase.id);
    db.prepare('INSERT INTO notifications (user_id,type,content,link) VALUES (?,?,?,?)').run(
      purchase.user_id, 'achat_termine',
      `Mabrouk ${buyer.full_name} 🎉 Votre propriété « ${project.name} » (${project.city}) est officiellement à vous ! Découvrez vos clés dans « Mon Achat ».`,
      '#/purchase'
    );
    sendEmail({
      to: buyer.email,
      toName: buyer.full_name,
      subject: `Mabrouk ${buyer.full_name} ! 🎉 Votre propriété « ${project.name} » est à vous`,
      text: `Mabrouk ${buyer.full_name} ! 🎉\n\nFélicitations, votre dossier d'achat est désormais complet et approuvé par l'équipe DariMax.\n\n🏠 Propriété : ${project.name} (${project.city})\n💎 Prix de départ : ${Math.round(project.price_from).toLocaleString('fr-FR')} DH\n\nVotre propriété est officiellement à vous. Rendez-vous dans « Mon Achat » pour découvrir vos clés et réserver vos services d'installation.\n\nAvec toute notre fierté,\nL'équipe DariMax`,
    }).catch(() => {});
    audit(req, 'admin.purchase_complete', 'purchase', purchase.id, { project_id: purchase.project_id });
  }

  res.json({ ok: true, done: remaining === 0 });
});

/* ---------- Rejet d'une étape par l'admin ---------- */
router.post('/admin/purchases/:id/steps/:step/reject', (req, res) => {
  const purchase = db.prepare('SELECT * FROM purchases WHERE id = ?').get(req.params.id);
  if (!purchase) return res.status(404).json({ error: 'Dossier introuvable' });
  const step = db.prepare('SELECT * FROM purchase_steps WHERE purchase_id = ? AND step = ?').get(purchase.id, req.params.step);
  if (!step) return res.status(400).json({ error: 'Étape inconnue' });
  if (step.status === 'valide') return res.status(400).json({ error: 'Étape déjà validée' });

  const comment = (req.body && req.body.comment) || 'Document incomplet — merci de le compléter.';
  db.prepare("UPDATE purchase_steps SET status = 'rejete', comment = ?, updated_at = datetime('now') WHERE id = ?").run(comment, step.id);
  audit(req, 'admin.purchase_step_reject', 'purchase', purchase.id, { step: step.step, comment });
  db.prepare('INSERT INTO notifications (user_id,type,content,link) VALUES (?,?,?,?)').run(
    purchase.user_id, 'error', `Étape « ${STEP_LABELS[step.step] || step.step} » refusée : ${comment}`, '#/purchase'
  );
  res.json({ ok: true });
});

/* ---------- Transactions ---------- */
router.get('/admin/transactions', (req, res) => {
  const rows = db.prepare(`
    SELECT py.*, u.full_name, u.email, s.title AS service_title
    FROM payments py
    JOIN users u ON u.id = py.user_id
    LEFT JOIN bookings bk ON bk.id = py.booking_id
    LEFT JOIN services s ON s.id = bk.service_id
    ORDER BY py.id DESC`).all();
  res.json(rows);
});

/* ---------- Leads ---------- */
router.get('/admin/leads', (req, res) => {
  const rows = db.prepare(`
    SELECT l.*, u.full_name, u.email, u.resident_country, u.budget, p.name AS project_name, pr.company_name AS promoter_name
    FROM leads l
    JOIN users u ON u.id = l.user_id
    LEFT JOIN projects p ON p.id = l.project_id
    JOIN promoters pr ON pr.id = l.promoter_id
    ORDER BY l.score DESC, l.created_at DESC`).all();
  res.json(rows);
});

/* ---------- Audit trail (journal immuable) ---------- */
router.get('/admin/audit', (req, res) => {
  const { q, action } = req.query;
  let sql = `SELECT * FROM audit_log`;
  const where = [];
  const vals = [];
  if (q) { where.push('(actor_email LIKE ? OR action LIKE ? OR details LIKE ?)'); const like = `%${q}%`; vals.push(like, like, like); }
  if (action) { where.push('action = ?'); vals.push(action); }
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY id DESC LIMIT 500';
  const rows = db.prepare(sql).all(...vals);
  res.json({ rows, integrity: verifyAuditChain() });
});

router.get('/admin/audit/verify', (req, res) => {
  res.json(verifyAuditChain());
});

router.get('/admin/audit/export', (req, res) => {
  const rows = db.prepare('SELECT * FROM audit_log ORDER BY id ASC').all();
  const csv = toCSV(['id', 'ts', 'actor_email', 'actor_role', 'action', 'entity_type', 'entity_id', 'details', 'hash'], rows);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="audit.csv"');
  res.send(csv);
});

/* ---------- KYC promoteurs ---------- */
router.get('/admin/kyc', (req, res) => {
  const rows = db.prepare(`
    SELECT pr.*, u.email, u.full_name, u.phone,
      (SELECT COUNT(*) FROM promoter_docs d WHERE d.promoter_id = pr.id) AS docs_count
    FROM promoters pr JOIN users u ON u.id = pr.user_id
    ORDER BY CASE pr.kyc_status WHEN 'en_attente' THEN 0 WHEN 'non_soumis' THEN 1 ELSE 2 END, pr.id`).all();
  for (const r of rows) {
    r.docs = db.prepare('SELECT * FROM promoter_docs WHERE promoter_id = ? ORDER BY id').all(r.id);
  }
  res.json(rows);
});

router.put('/admin/kyc/:id', (req, res) => {
  const pr = db.prepare('SELECT * FROM promoters WHERE id = ?').get(req.params.id);
  if (!pr) return res.status(404).json({ error: 'Promoteur introuvable' });
  const { decision, comment } = req.body || {};
  if (!['approve', 'reject'].includes(decision)) return res.status(400).json({ error: 'decision invalide' });
  const kycStatus = decision === 'approve' ? 'approuve' : 'rejete';
  db.prepare(`UPDATE promoters SET kyc_status = ?, kyc_comment = ?, kyc_updated_at = datetime('now'), verified = ? WHERE id = ?`)
    .run(kycStatus, comment || null, decision === 'approve' ? 1 : pr.verified, pr.id);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(pr.user_id);
  const outcome = decision === 'approve'
    ? '✅ Votre dossier KYC a été approuvé. Votre compte promoteur est maintenant vérifié.'
    : '❌ Votre dossier KYC a été rejeté' + (comment ? ' : ' + comment : '') + '. Vous pouvez le corriger et le resoumettre.';
  db.prepare('INSERT INTO notifications (user_id,type,content,link) VALUES (?,?,?,?)').run(pr.user_id, decision === 'approve' ? 'success' : 'error', outcome, '#/promoter/kyc');
  audit(req, 'admin.kyc_' + decision, 'promoter', pr.id, { comment });
  res.json({ ok: true, kyc_status: kycStatus });
});

/* ---------- Exports CSV ---------- */
router.get('/admin/export/:kind', (req, res) => {
  const { kind } = req.params;
  let headers, rows;
  if (kind === 'users') {
    headers = ['id', 'email', 'full_name', 'role', 'phone', 'created_at'];
    rows = db.prepare('SELECT id,email,full_name,role,phone,created_at FROM users ORDER BY id').all();
  } else if (kind === 'projects') {
    headers = ['id', 'name', 'city', 'district', 'status', 'price_from', 'units_total', 'units_sold', 'progress', 'verified'];
    rows = db.prepare('SELECT id,name,city,district,status,price_from,units_total,units_sold,progress,verified FROM projects ORDER BY id').all();
  } else if (kind === 'leads') {
    headers = ['id', 'promoter_id', 'user_id', 'project_id', 'score', 'status', 'budget_confirmed', 'preapproval', 'rdv', 'created_at'];
    rows = db.prepare('SELECT * FROM leads ORDER BY id').all();
  } else if (kind === 'transactions') {
    headers = ['id', 'user_id', 'booking_id', 'amount', 'status', 'provider', 'transaction_id', 'created_at'];
    rows = db.prepare('SELECT id,user_id,booking_id,amount,status,provider,transaction_id,created_at FROM payments ORDER BY id').all();
  } else {
    return res.status(404).json({ error: 'Export inconnu' });
  }
  audit(req, 'admin.export_' + kind, null, null, { rows: rows.length });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${kind}.csv"`);
  res.send(toCSV(headers, rows));
});

/* ---------- Statistiques par programme ---------- */
router.get('/admin/projects/:id/stats', (req, res) => {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'Programme introuvable' });
  const s = (sql, ...v) => db.prepare(sql).get(...v).c;
  const sum = (sql, ...v) => db.prepare(sql).get(...v).s || 0;
  res.json({
    project_id: p.id,
    name: p.name,
    views: s('SELECT COUNT(*) AS c FROM project_views WHERE project_id = ?', p.id),
    unique_viewers: s('SELECT COUNT(DISTINCT COALESCE(user_id, 0)) AS c FROM project_views WHERE project_id = ?', p.id),
    favorites: s('SELECT COUNT(*) AS c FROM favorites WHERE project_id = ?', p.id),
    visits: s('SELECT COUNT(*) AS c FROM visits WHERE project_id = ?', p.id),
    leads: s('SELECT COUNT(*) AS c FROM leads WHERE project_id = ?', p.id),
    purchases: s('SELECT COUNT(*) AS c FROM purchases WHERE project_id = ?', p.id),
    units: s('SELECT COUNT(*) AS c FROM properties WHERE project_id = ?', p.id),
    units_available: s('SELECT COUNT(*) AS c FROM properties WHERE project_id = ? AND available = 1', p.id),
    revenue: sum('SELECT SUM(amount) AS s FROM payments py JOIN purchases pu ON pu.id = py.booking_id WHERE pu.project_id = ?', p.id),
  });
});

/* ---------- Emails transactionnels (outbox) ---------- */
router.get('/admin/emails', (req, res) => {
  const rows = db.prepare('SELECT * FROM emails ORDER BY id DESC LIMIT 200').all();
  res.json(rows);
});

/* ---------- Sauvegardes ---------- */
router.post('/admin/backups', (req, res) => {
  const { createBackup } = require('../util');
  const dest = createBackup();
  audit(req, 'admin.backup_create', null, null, { file: dest.split('/').pop() });
  res.status(201).json({ ok: true, file: dest.split('/').pop() });
});

router.get('/admin/backups', (req, res) => {
  const { listBackups } = require('../util');
  res.json(listBackups());
});

/* ---------- Rappels J-1 : déclenchement manuel (aussi exécuté automatiquement chaque minute) ---------- */
router.post('/admin/reminders/run', (req, res) => {
  const { runReminderCheck } = require('../reminders');
  const sent = runReminderCheck();
  audit(req, 'admin.reminders_run', null, null, { sent });
  res.json({ ok: true, sent });
});

/* ---------- Console IA : escalades, réponses auto, feedback ---------- */
router.get('/admin/ai/escalations', (req, res) => {
  const open = db.prepare(`
    SELECT e.*, u.full_name AS user_name, u.email AS user_email
    FROM ai_escalations e JOIN users u ON u.id = e.user_id
    WHERE e.status = 'open' ORDER BY e.id ASC`).all();
  const recent = db.prepare(`
    SELECT e.*, u.full_name AS user_name, u.email AS user_email
    FROM ai_escalations e JOIN users u ON u.id = e.user_id
    WHERE e.status != 'open' ORDER BY e.answered_at DESC LIMIT 30`).all();
  res.json({ open, recent });
});

router.post('/admin/ai/escalations/:id/reply', (req, res) => {
  const esc = db.prepare('SELECT * FROM ai_escalations WHERE id = ?').get(req.params.id);
  if (!esc) return res.status(404).json({ error: 'Escalade introuvable' });
  const { reply, auto } = req.body || {};
  if (!reply || !String(reply).trim()) return res.status(400).json({ error: 'reply requis' });
  db.prepare(`UPDATE ai_escalations SET status = 'replied', reply = ?, answered_at = datetime('now') WHERE id = ?`)
    .run(String(reply).trim(), esc.id);
  db.prepare('INSERT INTO notifications (user_id,type,content,link) VALUES (?,?,?,?)').run(esc.user_id, 'ai', '✅ Votre question « ' + esc.question + ' » a reçu une réponse de l\'agent DariMax. Retrouvez-la dans l\'assistant.', '#/assistant');
  if (auto) {
    db.prepare('INSERT INTO ai_knowledge (source, title, content, manual) VALUES (?,?,?,1)')
      .run('manuel:agent', esc.question, String(reply).trim());
    aiRefresh();
  }
  audit(req, 'admin.ai_reply', 'escalation', esc.id, { auto: !!auto });
  res.json({ ok: true });
});

router.get('/admin/ai/auto', (req, res) => {
  const rows = db.prepare('SELECT * FROM ai_knowledge WHERE manual = 1 ORDER BY id DESC').all();
  res.json(rows);
});

router.post('/admin/ai/auto', (req, res) => {
  const { title, content } = req.body || {};
  if (!title || !content || !String(title).trim() || !String(content).trim())
    return res.status(400).json({ error: 'title et content requis' });
  const info = db.prepare('INSERT INTO ai_knowledge (source, title, content, manual) VALUES (?,?,?,1)')
    .run('manuel:admin', String(title).trim(), String(content).trim());
  aiRefresh();
  audit(req, 'admin.ai_auto_add', 'knowledge', info.lastInsertRowid, { title: String(title).trim() });
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

router.delete('/admin/ai/auto/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM ai_knowledge WHERE id = ? AND manual = 1').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Réponse automatique introuvable' });
  db.prepare('DELETE FROM ai_knowledge WHERE id = ?').run(row.id);
  aiRefresh();
  audit(req, 'admin.ai_auto_delete', 'knowledge', row.id, { title: row.title });
  res.json({ ok: true });
});

router.get('/admin/ai/feedback', (req, res) => {
  const rows = db.prepare(`
    SELECT f.*, u.full_name AS user_name, u.email AS user_email
    FROM ai_feedback f JOIN users u ON u.id = f.user_id
    ORDER BY f.id DESC LIMIT 50`).all();
  res.json(rows);
});

function aiRefresh() {
  try { require('./ai').refreshKnowledge(); } catch (e) { /* la console répond même si le moteur n'est pas prêt */ }
}

module.exports = router;
