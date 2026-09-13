/* MASKAN — API Mon Achat (purchase) : timeline, crédit, assurance, notaire, clés */
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth');
const { audit, sendEmail } = require('../util');

const router = express.Router();

const STEPS = [
  { key: 'selection', label: 'Sélection du projet' },
  { key: 'visite', label: 'Visite' },
  { key: 'credit', label: 'Financement' },
  { key: 'assurance', label: 'Assurance emprunteur' },
  { key: 'notaire', label: 'Notaire & acte' },
  { key: 'signature', label: 'Signature & clés' },
  { key: 'installation', label: 'Installation & services' },
];

const DOCS = [
  { doc_type: 'piece_identite', label: 'Pièce d\'identité (CIN / passeport)', step: 'visite' },
  { doc_type: 'justificatif_revenus', label: 'Justificatif de revenus', step: 'credit' },
  { doc_type: 'prelevements', label: '3 derniers relevés bancaires', step: 'credit' },
  { doc_type: 'avis_imposition', label: 'Avis d\'imposition', step: 'credit' },
  { doc_type: 'contrat_reservation', label: 'Contrat de réservation', step: 'signature' },
  { doc_type: 'offre_credit', label: 'Offre de crédit signée', step: 'signature' },
  { doc_type: 'police_assurance', label: 'Police d\'assurance emprunteur', step: 'signature' },
  { doc_type: 'procuration', label: 'Procuration (MRE)', step: 'notaire' },
];

function getPurchase(userId, purchaseId) {
  if (purchaseId) return db.prepare('SELECT * FROM purchases WHERE id = ? AND user_id = ?').get(purchaseId, userId);
  return db.prepare('SELECT * FROM purchases WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(userId);
}
function getPurchases(userId) {
  return db.prepare('SELECT * FROM purchases WHERE user_id = ? ORDER BY id DESC').all(userId);
}

function ensureSteps(purchaseId) {
  for (const s of STEPS) {
    db.prepare('INSERT OR IGNORE INTO purchase_steps (purchase_id, step, status) VALUES (?,?,?)').run(purchaseId, s.key, 'non_demarre');
  }
  for (const d of DOCS) {
    db.prepare('INSERT OR IGNORE INTO purchase_docs (purchase_id, doc_type, label, status) VALUES (?,?,?,?)').run(purchaseId, d.doc_type, d.label, 'manquant');
  }
}

function projectOf(projectId) {
  return db.prepare('SELECT p.*, pr.company_name AS promoter_name FROM projects p JOIN promoters pr ON pr.id = p.promoter_id WHERE p.id = ?').get(projectId);
}

router.get('/purchase', requireAuth, (req, res) => {
  const purchases = getPurchases(req.user.id);
  if (!purchases.length) return res.json({ purchases: [] });

  const out = purchases.map((p) => {
    ensureSteps(p.id);
    const steps = db.prepare('SELECT * FROM purchase_steps WHERE purchase_id = ? ORDER BY id').all(p.id);
    const docs = db.prepare('SELECT * FROM purchase_docs WHERE purchase_id = ? ORDER BY id').all(p.id);
    return { id: p.id, status: p.status, created_at: p.created_at, project: projectOf(p.project_id), steps, docs };
  });
  res.json({ purchases: out });
});

router.post('/purchase', requireAuth, (req, res) => {
  const { project_id, property_id } = req.body || {};
  if (!project_id) return res.status(400).json({ error: 'project_id requis' });
  if (req.user.email_verified !== 1) {
    return res.status(403).json({ error: 'Vérifiez votre adresse email pour activer votre compte avant d\'ouvrir un dossier. Un lien vous a été envoyé à l\'inscription.' });
  }
  const sameProject = db.prepare('SELECT id FROM purchases WHERE user_id = ? AND project_id = ?').get(req.user.id, project_id);
  if (sameProject) return res.status(409).json({ error: 'Un dossier existe déjà pour ce programme', purchaseId: sameProject.id });

  const r = db.prepare('INSERT INTO purchases (user_id, project_id, property_id) VALUES (?,?,?)').run(req.user.id, project_id, property_id || null);
  ensureSteps(r.lastInsertRowid);
  // La sélection n'est pas validée d'office : chaque étape doit être approuvée par l'admin.
  db.prepare("UPDATE purchase_steps SET status = 'en_attente_validation' WHERE purchase_id = ? AND step = 'selection'").run(r.lastInsertRowid);

  const lead = db.prepare('SELECT id FROM leads WHERE user_id = ? AND project_id = ?').get(req.user.id, project_id);
  if (lead) {
    db.prepare("UPDATE leads SET status = 'chaud', score = 90 WHERE id = ?").run(lead.id);
  } else {
    db.prepare(`
      INSERT INTO leads (promoter_id, user_id, project_id, score, status, budget_confirmed)
      SELECT p.promoter_id, ?, p.id, 70, 'chaud', 1 FROM projects p WHERE p.id = ?`)
      .run(req.user.id, project_id);
  }

  audit(req, 'buyer.purchase_open', 'purchase', r.lastInsertRowid, { project_id });
  const project = db.prepare('SELECT name FROM projects WHERE id = ?').get(project_id);
  sendEmail({
    to: req.user.email,
    toName: req.user.full_name,
    subject: 'Ouverture de votre dossier — DariMax',
    text: `Bonjour ${req.user.full_name},\n\nVotre dossier d'achat pour « ${project ? project.name : ''} » a été ouvert. Chaque étape sera validée par l'équipe DariMax. Suivez-les dans « Mon Achat ».\n\nL'équipe DariMax`,
  }).catch(() => {});

  res.status(201).json({ purchaseId: r.lastInsertRowid });
});

router.post('/purchase/step', requireAuth, (req, res) => {
  const { step, action, purchase_id } = req.body || {};
  const purchase = getPurchase(req.user.id, purchase_id);
  if (!purchase) return res.status(404).json({ error: 'Aucun dossier' });
  ensureSteps(purchase.id);

  const current = db.prepare('SELECT * FROM purchase_steps WHERE purchase_id = ? AND step = ?').get(purchase.id, step);
  if (!current) return res.status(400).json({ error: 'Étape inconnue' });

  if (action === 'complete') {
    db.prepare("UPDATE purchase_steps SET status = 'en_attente_validation', detail = ?, comment = NULL, updated_at = datetime('now') WHERE id = ?").run(req.body.detail || null, current.id);
    // docs associés envoyés pour validation (validés plus tard par l'admin)
    for (const d of DOCS) {
      if (d.step === step) db.prepare("UPDATE purchase_docs SET status = 'en_attente' WHERE purchase_id = ? AND doc_type = ?").run(purchase.id, d.doc_type);
    }
    audit(req, 'buyer.purchase_step_submit', 'purchase', purchase.id, { step });
    db.prepare('INSERT INTO notifications (user_id,type,content,link) VALUES (?,?,?,?)').run(
      req.user.id, 'info', `Étape « ${STEPS.find(s => s.key === step).label} » envoyée pour validation par l'équipe DariMax.`, '#/purchase'
    );
    return res.json({ ok: true });
  }
  if (action === 'start') {
    db.prepare("UPDATE purchase_steps SET status = 'en_cours' WHERE id = ?").run(current.id);
    audit(req, 'buyer.purchase_step_start', 'purchase', purchase.id, { step });
    return res.json({ ok: true });
  }
  res.status(400).json({ error: 'action inconnue' });
});

router.post('/purchase/doc', requireAuth, (req, res) => {
  const { doc_type, purchase_id } = req.body || {};
  const purchase = getPurchase(req.user.id, purchase_id);
  if (!purchase) return res.status(404).json({ error: 'Aucun dossier' });
  db.prepare("UPDATE purchase_docs SET status = 'en_attente', updated_at = datetime('now') WHERE purchase_id = ? AND doc_type = ?").run(purchase.id, doc_type);
  res.json({ ok: true });
});

/* --- Assurance : comparateur + souscription --- */
router.get('/insurance/offers', requireAuth, (req, res) => {
  const offers = db.prepare('SELECT * FROM insurance_offers').all().map(o => { o.highlights = JSON.parse(o.highlights); return o; });
  res.json(offers);
});

router.post('/purchase/insurance', requireAuth, (req, res) => {
  const { company, purchase_id } = req.body || {};
  const purchase = getPurchase(req.user.id, purchase_id);
  if (!purchase) return res.status(404).json({ error: 'Aucun dossier' });
  db.prepare("UPDATE purchase_docs SET label = ?, status = 'en_attente' WHERE purchase_id = ? AND doc_type = 'police_assurance'").run(`Police ${company}`, purchase.id);
  db.prepare("UPDATE purchase_steps SET status = 'en_attente_validation' WHERE purchase_id = ? AND step = 'assurance'").run(purchase.id);
  db.prepare('INSERT INTO notifications (user_id,type,content,link) VALUES (?,?,?,?)').run(req.user.id, 'info', `Police d'assurance ${company} enregistrée — en attente de validation par l'équipe DariMax.`, '#/purchase');
  res.json({ ok: true });
});

module.exports = router;
