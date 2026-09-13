/* MASKAN — API Projets, Recherche, Favoris */
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth');
const { audit } = require('../util');

const router = express.Router();
const { CANONICAL, COUNTRIES } = require('../cities');

const PROJECT_SELECT = `
  SELECT p.*, pr.company_name AS promoter_name, pr.verified AS promoter_verified,
    (SELECT COUNT(*) FROM properties x WHERE x.project_id = p.id AND x.available = 1) AS available_units
  FROM projects p
  JOIN promoters pr ON pr.id = p.promoter_id`;

function serialize(row) {
  try { row.images = JSON.parse(row.images); } catch (e) { row.images = []; }
  try { row.amenities = JSON.parse(row.amenities); } catch (e) { row.amenities = []; }
  return row;
}

router.get('/meta', (req, res) => {
  const dbCities = new Set(db.prepare('SELECT DISTINCT city FROM projects').all().map((r) => r.city));
  const cities = CANONICAL.filter((c) => dbCities.has(c)).concat([...dbCities].filter((c) => !CANONICAL.includes(c)));
  res.json({
    cities,
    countries: COUNTRIES,
    max_bedrooms: 4,
    service: 'maskan',
  });
});

router.get('/projects', (req, res) => {
  const { q, city, min, max, status, bedrooms, sort } = req.query;
  const where = [];
  const vals = [];
  if (q) { where.push('(p.name LIKE ? OR p.city LIKE ? OR p.district LIKE ? OR pr.company_name LIKE ?)'); const s = `%${q}%`; vals.push(s, s, s, s); }
  if (city) { where.push('p.city = ?'); vals.push(city); }
  if (min) { where.push('p.price_from >= ?'); vals.push(Number(min)); }
  if (max) { where.push('p.price_from <= ?'); vals.push(Number(max)); }
  if (status) { where.push('p.status = ?'); vals.push(status); }
  if (bedrooms) {
    where.push('p.id IN (SELECT project_id FROM properties WHERE available = 1 AND bedrooms >= ?)');
    vals.push(Number(bedrooms));
  }
  const order = {
    price_asc: 'p.price_from ASC',
    price_desc: 'p.price_from DESC',
    progress: 'p.progress DESC',
    delivery: 'p.delivery_date ASC',
    new: 'p.id DESC',
  }[sort] || 'p.verified DESC, p.id DESC';
  const sql = PROJECT_SELECT + (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY ' + order;
  const rows = db.prepare(sql).all(...vals).map(serialize);
  res.json(rows);
});

router.get('/projects/cities', (req, res) => {
  const rows = db.prepare('SELECT DISTINCT city FROM projects').all();
  res.json(rows.map(r => r.city));
});

router.get('/projects/:id', (req, res) => {
  const row = db.prepare(PROJECT_SELECT + ' WHERE p.id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Projet introuvable' });
  const props = db.prepare('SELECT * FROM properties WHERE project_id = ?').all(row.id);
  serialize(row);
  row.properties = props;
  db.prepare('INSERT INTO project_views (project_id, user_id) VALUES (?,?)').run(row.id, req.user ? req.user.id : null);
  res.json(row);
});

/* --- Comparateur de programmes --- */
router.post('/projects/compare', (req, res) => {
  const { ids } = req.body || {};
  if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: 'ids requis' });
  const list = ids.map(Number).filter(Boolean);
  if (!list.length) return res.status(400).json({ error: 'ids requis' });
  const rows = db.prepare(PROJECT_SELECT + ' WHERE p.id IN (' + list.map(() => '?').join(',') + ')').all(...list).map(serialize);
  const metrics = rows.map((r) => {
    const available = db.prepare('SELECT COUNT(*) AS c FROM properties WHERE project_id = ? AND available = 1').get(r.id).c;
    const bedrooms = db.prepare('SELECT MIN(bedrooms) AS m FROM properties WHERE project_id = ?').get(r.id).m || 1;
    const pricePerM2 = r.price_from && r.available_units ? r.price_from : r.price_from;
    return {
      id: r.id, name: r.name, city: r.city, district: r.district, status: r.status,
      price_from: r.price_from, available_units: available, units_total: r.units_total,
      units_sold: r.units_sold, progress: r.progress, min_bedrooms: bedrooms,
      price_per_m2: Math.round((r.price_from || 0) / (r.properties && r.properties[0] && r.properties[0].area || 80)),
      amenities: r.amenities, verified: r.verified, promoter_name: r.promoter_name, images: r.images,
    };
  });
  res.json(metrics);
});

/* --- Favoris --- */
router.get('/favorites', requireAuth, (req, res) => {
  const rows = db.prepare(PROJECT_SELECT + ' JOIN favorites f ON f.project_id = p.id WHERE f.user_id = ? ORDER BY f.created_at DESC').all(req.user.id).map(serialize);
  res.json(rows);
});

router.post('/favorites/:projectId', requireAuth, (req, res) => {
  db.prepare('INSERT OR IGNORE INTO favorites (user_id, project_id) VALUES (?,?)').run(req.user.id, req.params.projectId);
  audit(req, 'buyer.favorite_add', 'project', req.params.projectId);
  res.json({ ok: true });
});

router.delete('/favorites/:projectId', requireAuth, (req, res) => {
  db.prepare('DELETE FROM favorites WHERE user_id = ? AND project_id = ?').run(req.user.id, req.params.projectId);
  audit(req, 'buyer.favorite_remove', 'project', req.params.projectId);
  res.json({ ok: true });
});

/* --- Dislikes (swipe gauche) --- */
router.get('/dislikes', requireAuth, (req, res) => {
  const rows = db.prepare(PROJECT_SELECT + ' JOIN dislikes d ON d.project_id = p.id WHERE d.user_id = ? ORDER BY d.created_at DESC').all(req.user.id).map(serialize);
  res.json(rows);
});

router.post('/dislikes/:projectId', requireAuth, (req, res) => {
  db.prepare('INSERT OR IGNORE INTO dislikes (user_id, project_id) VALUES (?,?)').run(req.user.id, req.params.projectId);
  db.prepare('DELETE FROM favorites WHERE user_id = ? AND project_id = ?').run(req.user.id, req.params.projectId);
  audit(req, 'buyer.dislike', 'project', req.params.projectId);
  res.json({ ok: true });
});

router.delete('/dislikes/:projectId', requireAuth, (req, res) => {
  db.prepare('DELETE FROM dislikes WHERE user_id = ? AND project_id = ?').run(req.user.id, req.params.projectId);
  audit(req, 'buyer.dislike_remove', 'project', req.params.projectId);
  res.json({ ok: true });
});

module.exports = router;
