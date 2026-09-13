/* ============================================================
   MASKAN — Base de données SQLite (node:sqlite natif)
   Schéma conforme au PRD : users, promoteurs, projets, logements,
   favoris, visites, conversations, messages, mon-achat, services,
   paiements, notifications.
   ============================================================ */

const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const EXTRA_PROJECTS = require('./extra-projects');

const DB_PATH = path.join(__dirname, '..', 'data', 'maskan.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

/* ------------------------------------------------------------
   SCHÉMA
------------------------------------------------------------ */
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT,
  role TEXT NOT NULL DEFAULT 'buyer',
  cin TEXT,
  nationality TEXT DEFAULT 'Marocaine',
  resident_country TEXT DEFAULT 'Maroc',
  budget REAL,
  city_pref TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  onboarding_done INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS promoters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  company_name TEXT NOT NULL,
  ice TEXT,
  rc TEXT,
  verified INTEGER DEFAULT 0,
  programs_delivered INTEGER DEFAULT 0,
  on_time_rate INTEGER DEFAULT 100,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  promoter_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  district TEXT,
  description TEXT,
  status TEXT DEFAULT 'en_construction',
  delivery_date TEXT,
  price_from REAL NOT NULL,
  units_total INTEGER,
  units_sold INTEGER DEFAULT 0,
  progress INTEGER DEFAULT 0,
  images TEXT DEFAULT '[]',
  amenities TEXT DEFAULT '[]',
  verified INTEGER DEFAULT 0,
  verified_date TEXT,
  latitude REAL,
  longitude REAL,
  FOREIGN KEY (promoter_id) REFERENCES promoters(id)
);

CREATE TABLE IF NOT EXISTS properties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL,
  lot TEXT NOT NULL,
  floor INTEGER,
  bedrooms INTEGER,
  area REAL,
  price REAL NOT NULL,
  available INTEGER DEFAULT 1,
  FOREIGN KEY (project_id) REFERENCES projects(id)
);

CREATE TABLE IF NOT EXISTS favorites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  project_id INTEGER NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (user_id, project_id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (project_id) REFERENCES projects(id)
);

CREATE TABLE IF NOT EXISTS dislikes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  project_id INTEGER NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (user_id, project_id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (project_id) REFERENCES projects(id)
);

CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  project_id INTEGER NOT NULL,
  date TEXT,
  slot TEXT,
  type TEXT DEFAULT 'physique',
  status TEXT DEFAULT 'demandee',
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (project_id) REFERENCES projects(id)
);

CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_a INTEGER NOT NULL,
  user_b INTEGER NOT NULL,
  topic TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (user_a, user_b)
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  sender_id INTEGER NOT NULL,
  type TEXT DEFAULT 'texte',
  content TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  read INTEGER DEFAULT 0,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id)
);

CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  project_id INTEGER NOT NULL,
  property_id INTEGER,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (project_id) REFERENCES projects(id)
);

CREATE TABLE IF NOT EXISTS purchase_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER NOT NULL,
  step TEXT NOT NULL,
  status TEXT DEFAULT 'non_demarre',
  detail TEXT,
  updated_at TEXT DEFAULT (datetime('now')),
  UNIQUE (purchase_id, step),
  FOREIGN KEY (purchase_id) REFERENCES purchases(id)
);

CREATE TABLE IF NOT EXISTS purchase_docs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER NOT NULL,
  doc_type TEXT NOT NULL,
  label TEXT,
  status TEXT DEFAULT 'manquant',
  file_url TEXT,
  updated_at TEXT DEFAULT (datetime('now')),
  UNIQUE (purchase_id, doc_type),
  FOREIGN KEY (purchase_id) REFERENCES purchases(id)
);

CREATE TABLE IF NOT EXISTS insurance_offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company TEXT NOT NULL,
  monthly_rate REAL NOT NULL,
  coverage TEXT,
  highlights TEXT DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  provider TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  price REAL,
  price_unit TEXT DEFAULT 'unitaire',
  step TEXT DEFAULT 'apres_signature'
);

CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  service_id INTEGER NOT NULL,
  date TEXT,
  status TEXT DEFAULT 'confirmee',
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (service_id) REFERENCES services(id)
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  booking_id INTEGER,
  amount REAL NOT NULL,
  status TEXT DEFAULT 'paye',
  provider TEXT DEFAULT 'CMI (sandbox)',
  transaction_id TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  type TEXT,
  content TEXT NOT NULL,
  read INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  promoter_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  project_id INTEGER,
  score INTEGER,
  status TEXT DEFAULT 'nouveau',
  budget_confirmed INTEGER DEFAULT 0,
  preapproval INTEGER DEFAULT 0,
  rdv INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (promoter_id) REFERENCES promoters(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT DEFAULT (datetime('now')),
  actor_id INTEGER,
  actor_email TEXT,
  actor_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id INTEGER,
  details TEXT,
  prev_hash TEXT,
  hash TEXT
);

CREATE TABLE IF NOT EXISTS emails (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  to_email TEXT NOT NULL,
  to_name TEXT,
  subject TEXT NOT NULL,
  body TEXT,
  status TEXT DEFAULT 'envoye',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS promoter_docs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  promoter_id INTEGER NOT NULL,
  doc_type TEXT NOT NULL,
  label TEXT,
  file_url TEXT NOT NULL,
  status TEXT DEFAULT 'en_attente',
  comment TEXT,
  uploaded_at TEXT DEFAULT (datetime('now')),
  reviewed_at TEXT,
  FOREIGN KEY (promoter_id) REFERENCES promoters(id)
);

CREATE TABLE IF NOT EXISTS project_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL,
  user_id INTEGER,
  viewed_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (project_id) REFERENCES projects(id)
);

CREATE TABLE IF NOT EXISTS ai_feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  question TEXT,
  answer TEXT,
  vote TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS ai_knowledge (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  title TEXT,
  content TEXT NOT NULL,
  manual INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ai_escalations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  question TEXT NOT NULL,
  status TEXT DEFAULT 'open',
  reply TEXT,
  delivered INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  answered_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS ai_user_prefs (
  user_id INTEGER NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, key),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS ai_signals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  value TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id)
);
`);

/* Migration : colonnes additionnelles sur les tables existantes */
function migrate() {
  const add = (table, column, ddl) => {
    const cols = db.prepare('PRAGMA table_info(' + table + ')').all().map((c) => c.name);
    if (!cols.includes(column)) db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + column + ' ' + ddl);
  };
  add('promoters', 'address', 'TEXT');
  add('promoters', 'kyc_status', "TEXT DEFAULT 'non_soumis'");
  add('promoters', 'kyc_comment', 'TEXT');
  add('promoters', 'kyc_updated_at', 'TEXT');
  add('notifications', 'link', 'TEXT');
  add('purchases', 'status', "TEXT DEFAULT 'en_cours'");
  add('purchase_steps', 'comment', 'TEXT');
  add('users', 'email_verified', 'INTEGER DEFAULT 0');
  add('users', 'verify_token', 'TEXT');
  add('users', 'verify_expires', 'TEXT');
  add('users', 'pin_hash', 'TEXT');
  add('visits', 'reminder_sent', 'INTEGER DEFAULT 0');
  /* Comptes existants (démo) : déjà vérifiés — seuls les nouveaux inscrits partent non vérifiés */
  db.exec("UPDATE users SET email_verified = 1 WHERE email_verified IS NULL OR email_verified = 0");
  db.exec(`
    UPDATE purchases SET status = 'termine' WHERE status = 'en_cours' AND
      (SELECT COUNT(*) FROM purchase_steps s WHERE s.purchase_id = purchases.id AND s.status = 'valide') =
      (SELECT COUNT(*) FROM purchase_steps s WHERE s.purchase_id = purchases.id)
      AND (SELECT COUNT(*) FROM purchase_steps s WHERE s.purchase_id = purchases.id) > 0`);
}
migrate();

/* ------------------------------------------------------------
   SEED — données réalistes Casablanca / Rabat
------------------------------------------------------------ */
function seed() {
  const count = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (count > 0) return;
  const hash = (pw) => bcrypt.hashSync(pw, 10);

  db.exec('BEGIN');

  const insUser = db.prepare(`INSERT INTO users (email,password_hash,full_name,phone,role,cin,nationality,resident_country,budget,city_pref,onboarding_done,email_verified) VALUES (?,?,?,?,?,?,?,?,?,?,1,1)`);
  insUser.run('salima@example.com', hash('demo1234'), 'Salima Benali', '+33612345678', 'buyer', 'BK123456', 'Marocaine', 'France', 1200000, 'Rabat');
  insUser.run('promoteur@atlas.ma', hash('demo1234'), 'Karim El Fassi', '+212661234567', 'promoter', 'AB987654', 'Marocaine', 'Maroc', null, null);
  insUser.run('admin@maskan.ma', hash('demo1234'), 'Admin DariMax', '+212600000000', 'admin', null, 'Marocaine', 'Maroc', null, null);

  db.prepare('INSERT INTO promoters (user_id,company_name,ice,rc,verified,programs_delivered,on_time_rate) VALUES (?,?,?,?,?,?,?)')
    .run(2, 'Groupe Atlas Développement', '002345678901234', 'RC 45678 Casablanca', 1, 3, 100);

  const insProject = db.prepare(`INSERT INTO projects (promoter_id,name,city,district,description,status,delivery_date,price_from,units_total,units_sold,progress,images,amenities,verified,verified_date,latitude,longitude) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const p1 = insProject.run(1, 'Résidence Al Manar', 'Rabat', 'Hay Riad',
    'Résidence de 92 logements avec espaces verts, piscine et sécurité 24h/24. Appartements du T2 au T4 avec parking et balcon.',
    'en_construction', '2027-06-01', 1150000, 92, 34, 62,
    '["almanar.jpg","almanar2.jpg","almanar3.jpg"]', '["Piscine","Parking","Sécurité 24/7","Espaces verts","Salle de sport","Borne EV"]',
    1, '2026-08-04', 34.0209, -6.8416).lastInsertRowid;
  const p2 = insProject.run(1, 'Résidence Atlas Résidence', 'Rabat', 'Souissi',
    'Tour résidentielle haut standing. Vues panoramiques, duplex et rooftop. Livraison T4 2027.',
    'en_construction', '2027-12-15', 1280000, 64, 18, 34,
    '["atlas.jpg","atlas2.jpg"]', '["Piscine","Spa","Conciergerie","Rooftop","Ascenseurs"]',
    1, '2026-08-04', 33.9839, -6.8496).lastInsertRowid;
  const p3 = insProject.run(1, 'Résidence Yasmine', 'Casablanca', 'Bouskoura',
    'Programme familial de 180 unités. Maisons de ville et appartements. Livraison 2026.',
    'en_construction', '2026-12-01', 980000, 180, 121, 78,
    '["yasmine.jpg","yasmine2.jpg"]', '["Jardin","Aire de jeux","Parking","Mosquée de quartier"]',
    1, '2026-08-03', 33.4489, -7.6562).lastInsertRowid;
  const p4 = insProject.run(1, 'Résidence Amal', 'Casablanca', 'Ain Diab',
    'Appartements en bord de mer. Proximité corniche et restaurants. Programme haut standing.',
    'livre', '2025-03-01', 1450000, 40, 40, 100,
    '["amal.jpg"]', '["Vue mer","Piscine","Parking"]',
    1, '2026-08-02', 33.5990, -7.6896).lastInsertRowid;

  for (const ex of EXTRA_PROJECTS) {
    insProject.run(1, ex.name, ex.city, ex.district, ex.description, ex.status, ex.delivery_date,
      ex.price_from, ex.units_total, ex.units_sold, ex.progress, '[]',
      JSON.stringify(ex.amenities), ex.verified, '2026-08-04', ex.lat, ex.lng);
  }

  const insProp = db.prepare('INSERT INTO properties (project_id,lot,floor,bedrooms,area,price,available) VALUES (?,?,?,?,?,?,?)');
  insProp.run(p1, '12', 4, 2, 92, 1150000, 1);
  insProp.run(p1, '15', 5, 3, 110, 1380000, 1);
  insProp.run(p1, '08', 2, 2, 88, 1090000, 1);
  insProp.run(p1, '21', 6, 3, 125, 1520000, 0);
  insProp.run(p2, '03', 8, 3, 118, 1520000, 1);
  insProp.run(p2, '07', 10, 4, 140, 1890000, 1);
  insProp.run(p3, '45', 1, 2, 78, 980000, 1);
  insProp.run(p3, '52', 2, 3, 96, 1150000, 1);
  insProp.run(p4, '02', 3, 3, 120, 1680000, 0);

  const extraIds = db.prepare("SELECT id FROM projects WHERE name NOT IN ('Résidence Al Manar','Résidence Atlas Résidence','Résidence Yasmine','Résidence Amal') ORDER BY id").all().map((r) => r.id);
  extraIds.forEach((pid, k) => {
    const ex = EXTRA_PROJECTS[k];
    if (!ex) return;
    ex.props.forEach((pr, i) => insProp.run(pid, 'A' + (i + 1), (i % 6) + 2, pr[0], pr[1], pr[2], pr[3]));
  });

  db.prepare('INSERT INTO insurance_offers (company,monthly_rate,coverage,highlights) VALUES (?,?,?,?)')
    .run('Assurances Al Baraka', 0.05, 'Couverture emprunteur standard', '["Décès","Invalidité","ITT"]');
  db.prepare('INSERT INTO insurance_offers (company,monthly_rate,coverage,highlights) VALUES (?,?,?,?)')
    .run('Maroc Assistance', 0.042, 'Couverture emprunteur étendue', '["Décès","Invalidité","Perte emploi","ITT"]');
  db.prepare('INSERT INTO insurance_offers (company,monthly_rate,coverage,highlights) VALUES (?,?,?,?)')
    .run('Sanad Assurance', 0.06, 'Couverture premium + dommages', '["Décès","Invalidité","Perte emploi","Chômage","Vice caché"]');

  const insSvc = db.prepare('INSERT INTO services (type,provider,title,description,price,price_unit,step) VALUES (?,?,?,?,?,?,?)');
  insSvc.run('deménagement', 'Transports Atlas', 'Déménagement standard', 'Camion + 2 déménageurs pour appartement T2/T3, Rabat-Casablanca', 3500, 'prestation', 'apres_signature');
  insSvc.run('internet', 'Maroc Telecom', 'Fibre 100 Mb/s', 'Installation fibre + box, engagement 12 mois', 299, 'mois', 'apres_signature');
  insSvc.run('internet', 'Inwi', 'Fibre 200 Mb/s', 'Offre fibre + télévision, engagement 12 mois', 349, 'mois', 'apres_signature');
  insSvc.run('électricité', 'REDAL', 'Raccordement électricité', 'Mise en service du compteur', 450, 'prestation', 'apres_signature');
  insSvc.run('ameublement', 'Kitea', 'Pack salon + chambre', 'Pack meubles complet livré et monté', 24000, 'pack', 'apres_signature');
  insSvc.run('nettoyage', 'CleanPro', 'Nettoyage après travaux', 'Intervention 2 personnes 4h', 1200, 'prestation', 'apres_signature');

  db.prepare('INSERT INTO notifications (user_id,type,content,link) VALUES (?,?,?,?)').run(1, 'info', 'Bienvenue sur DariMax ! Commencez par découvrir les programmes vérifiés.', '#/discover');

  db.exec('COMMIT');
}

seed();

module.exports = db;
