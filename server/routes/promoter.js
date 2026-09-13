/* MASKAN — API Dashboard Promoteur (stats, leads, programmes CRUD, visites) */
const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { audit } = require('../util');

const router = express.Router();

function promoterOf(req) {
  return db.prepare('SELECT * FROM promoters WHERE user_id = ?').get(req.user.id);
}

function notifyBuyers(content) {
  const buyers = db.prepare("SELECT id FROM users WHERE role = 'buyer'").all();
  const notif = db.prepare('INSERT INTO notifications (user_id,type,content) VALUES (?,?,?)');
  for (const b of buyers) notif.run(b.id, 'info', content);
}

router.get('/promoter/me', requireAuth, requireRole('promoter', 'admin'), (req, res) => {
  let promoter = promoterOf(req);
  if (!promoter && req.user.role === 'promoter') {
    const r = db.prepare('INSERT INTO promoters (user_id, company_name, verified) VALUES (?,?,1)').run(req.user.id, `${req.user.full_name} Immobilier`);
    promoter = db.prepare('SELECT * FROM promoters WHERE id = ?').get(r.lastInsertRowid);
  }
  if (!promoter) return res.status(404).json({ error: 'Promoteur introuvable' });
  res.json(promoter);
});

router.get('/promoter/stats', requireAuth, requireRole('promoter', 'admin'), (req, res) => {
  const promoter = promoterOf(req);
  if (!promoter) return res.status(404).json({ error: 'Promoteur introuvable' });

  const leadsCount = db.prepare('SELECT COUNT(*) AS c FROM leads WHERE promoter_id = ?').get(promoter.id).c;
  const rdvCount = db.prepare('SELECT COUNT(*) AS c FROM leads WHERE promoter_id = ? AND rdv = 1').get(promoter.id).c;
  const visits = db.prepare(`
    SELECT COUNT(*) AS c FROM visits v JOIN projects p ON p.id = v.project_id WHERE p.promoter_id = ?`).get(promoter.id).c;
  const sales = db.prepare('SELECT COALESCE(SUM(units_sold),0) AS s FROM projects WHERE promoter_id = ?').get(promoter.id).s;
  const programs = db.prepare('SELECT COUNT(*) AS c FROM projects WHERE promoter_id = ?').get(promoter.id).c;
  const programsVerified = db.prepare('SELECT COUNT(*) AS c FROM projects WHERE promoter_id = ? AND verified = 1').get(promoter.id).c;
  const portfolio = db.prepare('SELECT COALESCE(SUM(units_total),0) AS s FROM projects WHERE promoter_id = ?').get(promoter.id).s;
  const purchases = db.prepare('SELECT COUNT(*) AS c FROM purchases pu JOIN projects p ON p.id = pu.project_id WHERE p.promoter_id = ?').get(promoter.id).c;

  res.json({
    leads: leadsCount, rdv: rdvCount, visits, sales, programs, programsVerified, portfolio, purchases,
    leadGrowth: '+38 % vs mois dernier',
    conversion: leadsCount ? Math.round(rdvCount / leadsCount * 100) : 0,
  });
});

router.get('/promoter/leads', requireAuth, requireRole('promoter', 'admin'), (req, res) => {
  const promoter = promoterOf(req);
  if (!promoter) return res.status(404).json({ error: 'Promoteur introuvable' });
  const rows = db.prepare(`
    SELECT l.*, u.full_name, u.resident_country, u.budget, p.name AS project_name
    FROM leads l
    JOIN users u ON u.id = l.user_id
    LEFT JOIN projects p ON p.id = l.project_id
    WHERE l.promoter_id = ?
    ORDER BY l.score DESC, l.created_at DESC`).all(promoter.id);
  res.json(rows);
});

router.post('/promoter/leads/:id/rdv', requireAuth, requireRole('promoter', 'admin'), (req, res) => {
  const promoter = promoterOf(req);
  if (!promoter) return res.status(404).json({ error: 'Promoteur introuvable' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ? AND promoter_id = ?').get(req.params.id, promoter.id);
  if (!lead) return res.status(404).json({ error: 'Lead introuvable' });
  db.prepare('UPDATE leads SET rdv = 1, status = ? WHERE id = ? AND promoter_id = ?').run(req.body && req.body.status || 'rdv_confirme', req.params.id, promoter.id);
  db.prepare('INSERT INTO notifications (user_id,type,content,link) VALUES (?,?,?,?)').run(lead.user_id, 'info', 'Votre rendez-vous de visite a été confirmé par le promoteur. Retrouvez-le dans vos visites.', '#/visits');
  audit(req, 'promoter.rdv_confirm', 'lead', req.params.id, { status: req.body && req.body.status || 'rdv_confirme' });
  res.json({ ok: true });
});

/* Dossiers d'achat ouverts sur les programmes du promoteur */
router.get('/promoter/purchases', requireAuth, requireRole('promoter', 'admin'), (req, res) => {
  const promoter = promoterOf(req);
  if (!promoter) return res.status(404).json({ error: 'Promoteur introuvable' });
  const rows = db.prepare(`
    SELECT pu.id, pu.status, pu.created_at,
           u.full_name, u.email, u.resident_country,
           p.name AS project_name, p.city, p.price_from,
           (SELECT COUNT(*) FROM purchase_steps ps WHERE ps.purchase_id = pu.id AND ps.status = 'valide') AS steps_done,
           (SELECT COUNT(*) FROM purchase_steps ps WHERE ps.purchase_id = pu.id) AS steps_total
    FROM purchases pu
    JOIN users u ON u.id = pu.user_id
    JOIN projects p ON p.id = pu.project_id
    WHERE p.promoter_id = ?
    ORDER BY pu.created_at DESC`).all(promoter.id);
  res.json(rows);
});

/* Demandes de visite sur les programmes du promoteur */
router.get('/promoter/visits', requireAuth, requireRole('promoter', 'admin'), (req, res) => {
  const promoter = promoterOf(req);
  if (!promoter) return res.status(404).json({ error: 'Promoteur introuvable' });
  const rows = db.prepare(`
    SELECT v.id, v.date, v.slot, v.type, v.status, v.notes, v.created_at,
           u.full_name, u.email, u.resident_country,
           p.name AS project_name, p.city
    FROM visits v
    JOIN projects p ON p.id = v.project_id
    JOIN users u ON u.id = v.user_id
    WHERE p.promoter_id = ?
    ORDER BY v.date DESC, v.slot DESC`).all(promoter.id);
  res.json(rows);
});

/* ------------------------------------------------------------
   GESTION DES PROGRAMMES (CRUD promoteur)
------------------------------------------------------------ */
router.get('/promoter/projects', requireAuth, requireRole('promoter', 'admin'), (req, res) => {
  const promoter = promoterOf(req);
  if (!promoter) return res.status(404).json({ error: 'Promoteur introuvable' });
  const rows = db.prepare(`
    SELECT p.*,
      (SELECT COUNT(*) FROM properties x WHERE x.project_id = p.id AND x.available = 1) AS available_units,
      (SELECT COUNT(*) FROM properties x WHERE x.project_id = p.id) AS units_count
    FROM projects p WHERE p.promoter_id = ? ORDER BY p.id DESC`).all(promoter.id);
  for (const r of rows) {
    try { r.images = JSON.parse(r.images); } catch (e) { r.images = []; }
    try { r.amenities = JSON.parse(r.amenities); } catch (e) { r.amenities = []; }
    r.properties = db.prepare('SELECT * FROM properties WHERE project_id = ? ORDER BY id').all(r.id);
  }
  res.json(rows);
});

router.post('/promoter/projects', requireAuth, requireRole('promoter', 'admin'), (req, res) => {
  const promoter = promoterOf(req);
  if (!promoter) return res.status(404).json({ error: 'Promoteur introuvable' });
  const { name, city, district, description, delivery_date, price_from, units_total, progress, amenities, status, latitude, longitude, images } = req.body || {};
  if (!name || !city || !price_from) return res.status(400).json({ error: 'name, city et price_from requis' });
  const r = db.prepare(`INSERT INTO projects (promoter_id,name,city,district,description,status,delivery_date,price_from,units_total,progress,amenities,verified,images,latitude,longitude)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(promoter.id, name, city, district || null, description || null, status || 'en_construction', delivery_date || null, price_from, units_total || 0, progress || 0, JSON.stringify(amenities || []), 0, JSON.stringify(images || []), latitude || null, longitude || null);
  notifyBuyers('🏢 Nouveau programme : ' + name + ' (' + city + '). Découvrez-le dans la découverte !');
  audit(req, 'promoter.project_create', 'project', r.lastInsertRowid, { name, city });
  res.status(201).json({ id: r.lastInsertRowid });
});

router.get('/promoter/projects/:id', requireAuth, requireRole('promoter', 'admin'), (req, res) => {
  const promoter = promoterOf(req);
  const p = db.prepare('SELECT * FROM projects WHERE id = ? AND promoter_id = ?').get(req.params.id, promoter.id);
  if (!p) return res.status(404).json({ error: 'Programme introuvable' });
  try { p.amenities = JSON.parse(p.amenities); } catch (e) { p.amenities = []; }
  try { p.images = JSON.parse(p.images); } catch (e) { p.images = []; }
  p.properties = db.prepare('SELECT * FROM properties WHERE project_id = ? ORDER BY id').all(p.id);
  res.json(p);
});

router.get('/promoter/projects/:id/stats', requireAuth, requireRole('promoter', 'admin'), (req, res) => {
  const promoter = promoterOf(req);
  const p = db.prepare('SELECT * FROM projects WHERE id = ? AND promoter_id = ?').get(req.params.id, promoter.id);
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

router.put('/promoter/projects/:id', requireAuth, requireRole('promoter', 'admin'), (req, res) => {
  const promoter = promoterOf(req);
  const p = db.prepare('SELECT * FROM projects WHERE id = ? AND promoter_id = ?').get(req.params.id, promoter.id);
  if (!p) return res.status(404).json({ error: 'Programme introuvable' });
  const { name, city, district, description, delivery_date, price_from, units_total, progress, amenities, status, latitude, longitude, images } = req.body || {};
  if (!name || !city || !price_from) return res.status(400).json({ error: 'name, city et price_from requis' });
  db.prepare(`UPDATE projects SET name=?,city=?,district=?,description=?,status=?,delivery_date=?,price_from=?,units_total=?,progress=?,amenities=?,images=?,latitude=?,longitude=? WHERE id=?`)
    .run(name, city, district || null, description || null, status || p.status, delivery_date || null, price_from, units_total || 0, progress || 0, amenities !== undefined ? JSON.stringify(amenities) : p.amenities, images !== undefined ? JSON.stringify(images) : p.images, latitude || null, longitude || null, p.id);
  audit(req, 'promoter.project_update', 'project', p.id, { fields: ['name','city','district','description','status','delivery_date','price_from','units_total','progress','amenities','images'].filter((k) => req.body[k] !== undefined) });
  res.json({ ok: true, id: p.id });
});

router.delete('/promoter/projects/:id', requireAuth, requireRole('promoter', 'admin'), (req, res) => {
  const promoter = promoterOf(req);
  const p = db.prepare('SELECT * FROM projects WHERE id = ? AND promoter_id = ?').get(req.params.id, promoter.id);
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
  audit(req, 'promoter.project_delete', 'project', p.id, { name: p.name });
  res.json({ ok: true });
});

/* --- Unités (logements) --- */
router.post('/promoter/projects/:id/units', requireAuth, requireRole('promoter', 'admin'), (req, res) => {
  const promoter = promoterOf(req);
  const p = db.prepare('SELECT * FROM projects WHERE id = ? AND promoter_id = ?').get(req.params.id, promoter.id);
  if (!p) return res.status(404).json({ error: 'Programme introuvable' });
  const { lot, floor, bedrooms, area, price, available } = req.body || {};
  if (!lot || !price) return res.status(400).json({ error: 'lot et price requis' });
  const r = db.prepare('INSERT INTO properties (project_id,lot,floor,bedrooms,area,price,available) VALUES (?,?,?,?,?,?,?)')
    .run(p.id, lot, floor || 0, bedrooms || 1, area || 0, price, available === false ? 0 : 1);
  audit(req, 'promoter.unit_create', 'property', r.lastInsertRowid, { project_id: p.id, lot, price });
  res.status(201).json({ id: r.lastInsertRowid });
});

router.delete('/promoter/projects/:id/units/:uid', requireAuth, requireRole('promoter', 'admin'), (req, res) => {
  const promoter = promoterOf(req);
  const p = db.prepare('SELECT * FROM projects WHERE id = ? AND promoter_id = ?').get(req.params.id, promoter.id);
  if (!p) return res.status(404).json({ error: 'Programme introuvable' });
  db.prepare('DELETE FROM properties WHERE id = ? AND project_id = ?').run(req.params.uid, p.id);
  audit(req, 'promoter.unit_delete', 'property', req.params.uid, { project_id: p.id });
  res.json({ ok: true });
});

/* --- KYC promoteur : profil entreprise + documents --- */
router.get('/promoter/kyc', requireAuth, requireRole('promoter', 'admin'), (req, res) => {
  const promoter = promoterOf(req);
  if (!promoter) return res.status(404).json({ error: 'Promoteur introuvable' });
  const docs = db.prepare('SELECT * FROM promoter_docs WHERE promoter_id = ? ORDER BY id').all(promoter.id);
  res.json({ promoter, docs });
});

router.put('/promoter/kyc', requireAuth, requireRole('promoter', 'admin'), (req, res) => {
  const promoter = promoterOf(req);
  if (!promoter) return res.status(404).json({ error: 'Promoteur introuvable' });
  const { company_name, ice, rc, address } = req.body || {};
  if (!company_name || !ice || !rc) return res.status(400).json({ error: 'company_name, ice et rc requis' });
  db.prepare('UPDATE promoters SET company_name = ?, ice = ?, rc = ?, address = ?, kyc_status = ?, kyc_updated_at = datetime(\'now\') WHERE id = ?')
    .run(company_name, ice, rc, address || null, 'en_attente', promoter.id);
  audit(req, 'promoter.kyc_submit', 'promoter', promoter.id, { company_name, ice });
  res.json({ ok: true, kyc_status: 'en_attente' });
});

router.post('/promoter/kyc/docs', requireAuth, requireRole('promoter', 'admin'), (req, res) => {
  const promoter = promoterOf(req);
  if (!promoter) return res.status(404).json({ error: 'Promoteur introuvable' });
  const { doc_type, label, file_url } = req.body || {};
  if (!doc_type || !file_url) return res.status(400).json({ error: 'doc_type et file_url requis' });
  db.prepare('UPDATE promoters SET kyc_status = ?, kyc_updated_at = datetime(\'now\') WHERE id = ?').run('en_attente', promoter.id);
  const r = db.prepare('INSERT INTO promoter_docs (promoter_id,doc_type,label,file_url,status) VALUES (?,?,?,?,?)')
    .run(promoter.id, doc_type, label || null, file_url, 'en_attente');
  audit(req, 'promoter.kyc_doc_upload', 'promoter_doc', r.lastInsertRowid, { doc_type });
  res.status(201).json({ id: r.lastInsertRowid });
});

module.exports = router;
