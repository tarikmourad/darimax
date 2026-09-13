/* MASKAN — API Services, Paiements, Notifications */
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth');
const { audit, sendEmail } = require('../util');

const router = express.Router();

/* --- Services --- */
router.get('/services', (req, res) => {
  const { type, step } = req.query;
  let sql = 'SELECT * FROM services';
  const conds = []; const vals = [];
  if (type) { conds.push('type = ?'); vals.push(type); }
  if (step) { conds.push('step = ?'); vals.push(step); }
  if (conds.length) sql += ' WHERE ' + conds.join(' AND ');
  res.json(db.prepare(sql + ' ORDER BY id').all(...vals));
});

router.get('/services/types', (req, res) => {
  res.json(db.prepare('SELECT DISTINCT type FROM services').all().map(r => r.type));
});

router.post('/services/book', requireAuth, (req, res) => {
  const { service_id, date } = req.body || {};
  const svc = db.prepare('SELECT * FROM services WHERE id = ?').get(service_id);
  if (!svc) return res.status(404).json({ error: 'Service introuvable' });

  const r = db.prepare('INSERT INTO bookings (user_id,service_id,date,status) VALUES (?,?,?,?)').run(req.user.id, service_id, date || null, 'confirmee');

  /* Paiement simulé via passerelle marocaine (CMI sandbox) */
  const tx = 'CMI-' + Date.now().toString(36).toUpperCase();
  db.prepare('INSERT INTO payments (user_id,booking_id,amount,status,provider,transaction_id) VALUES (?,?,?,?,?,?)')
    .run(req.user.id, r.lastInsertRowid, svc.price, 'paye', 'CMI (sandbox)', tx);

  db.prepare('INSERT INTO notifications (user_id,type,content,link) VALUES (?,?,?,?)').run(req.user.id, 'service', `Réservation confirmée : ${svc.title}. Paiement ${svc.price} DH effectué (${tx}).`, '#/payments');
  audit(req, 'payment.book_service', 'booking', r.lastInsertRowid, { service: svc.title, amount: svc.price, transaction_id: tx });
  sendEmail({
    to: req.user.email,
    toName: req.user.full_name,
    subject: 'Confirmation de paiement — DariMax',
    text: `Bonjour ${req.user.full_name},\n\nVotre paiement de ${svc.price} DH pour « ${svc.title} » a bien été reçu.\nRéférence : ${tx}\nPrestataire : ${svc.provider}\n\nMerci de votre confiance,\nL'équipe DariMax`,
  }).catch(() => {});
  res.status(201).json({ bookingId: r.lastInsertRowid, transaction_id: tx, amount: svc.price });
});

router.get('/payments', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT pay.*, s.title, s.provider FROM payments pay
    JOIN bookings b ON b.id = pay.booking_id
    JOIN services s ON s.id = b.service_id
    WHERE pay.user_id = ? ORDER BY pay.id DESC`).all(req.user.id);
  res.json(rows);
});

/* --- Notifications --- */
router.get('/notifications/unread', requireAuth, (req, res) => {
  const c = db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND read = 0').get(req.user.id).c;
  res.json({ unread: c });
});

router.get('/notifications', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  const unread = db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND read = 0').get(req.user.id).c;
  res.json({ rows, unread });
});

router.post('/notifications/:id/read', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});

/* --- Reçu PDF (pdfkit) --- */
router.get('/payments/:id/receipt.pdf', requireAuth, (req, res) => {
  const pay = db.prepare(`
    SELECT pay.*, u.full_name, u.email, s.title AS service_title, s.provider
    FROM payments pay
    JOIN users u ON u.id = pay.user_id
    JOIN bookings b ON b.id = pay.booking_id
    JOIN services s ON s.id = b.service_id
    WHERE pay.id = ? AND pay.user_id = ?`).get(req.params.id, req.user.id);
  if (!pay) return res.status(404).json({ error: 'Paiement introuvable' });

  const PDFDocument = require('pdfkit');
  const doc = new PDFDocument({ margin: 50, size: 'A4' });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));

  doc.rect(0, 0, 612, 90).fill('#0f2742');
  doc.fill('#c9a961').fontSize(24).font('Helvetica-Bold').text('DARIMAX', 50, 30);
  doc.fill('#ffffff').fontSize(10).font('Helvetica').text('Reçu de paiement — Reçu n° ' + pay.transaction_id, 50, 62);

  doc.fill('#0f2742').fontSize(14).font('Helvetica-Bold').text('Reçu officiel', 50, 120);
  doc.moveDown();
  doc.font('Helvetica').fontSize(11).fill('#111');
  doc.text('Émis le : ' + pay.created_at);
  doc.text('Bénéficiaire : ' + pay.full_name + ' (' + pay.email + ')');
  doc.text('Prestation : ' + pay.service_title);
  doc.text('Prestataire : ' + pay.provider);
  doc.moveDown();
  doc.text('Mode de paiement : ' + pay.provider);
  doc.text('Référence transaction : ' + pay.transaction_id);
  doc.text('Statut : Payé');

  doc.moveDown(2);
  doc.rect(50, doc.y, 512, 50).fill('#f4f0e6');
  doc.fill('#0f2742').fontSize(20).font('Helvetica-Bold').text(pay.amount.toLocaleString('fr-FR') + ' DH', 60, doc.y + 14);

  doc.fontSize(8).fill('#666').font('Helvetica');
  doc.moveDown(3);
  doc.text('Document généré par DariMax — Orchestrateur de confiance de l’immobilier au Maroc.', 50, 720);

  doc.end();
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="recu-${pay.transaction_id}.pdf"`);
  doc.on('end', () => res.send(Buffer.concat(chunks)));
});

module.exports = router;
