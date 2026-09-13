/* MASKAN — Ajoute les programmes démo supplémentaires dans une base existante.
   Idempotent : ignore les programmes déjà présents (par nom).
   Usage : node server/seed-extra.js */
const db = require('./db');
const EXTRA = require('./extra-projects');

const insProject = db.prepare(`INSERT INTO projects (promoter_id,name,city,district,description,status,delivery_date,price_from,units_total,units_sold,progress,images,amenities,verified,verified_date,latitude,longitude) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
const insProp = db.prepare('INSERT INTO properties (project_id,lot,floor,bedrooms,area,price,available) VALUES (?,?,?,?,?,?,?)');
const existing = new Set(db.prepare('SELECT name FROM projects').all().map((r) => r.name));

let added = 0, propsAdded = 0;
db.exec('BEGIN');
for (const ex of EXTRA) {
  if (existing.has(ex.name)) continue;
  const pid = insProject.run(1, ex.name, ex.city, ex.district, ex.description, ex.status, ex.delivery_date,
    ex.price_from, ex.units_total, ex.units_sold, ex.progress, '[]',
    JSON.stringify(ex.amenities), ex.verified, '2026-08-04', ex.lat, ex.lng).lastInsertRowid;
  ex.props.forEach((pr, i) => insProp.run(pid, 'A' + (i + 1), (i % 6) + 2, pr[0], pr[1], pr[2], pr[3]));
  added++;
  propsAdded += ex.props.length;
}
db.exec('COMMIT');
console.log('programmes ajoutés : ' + added + ' · logements : ' + propsAdded);
console.log('total programmes en base : ' + db.prepare('SELECT COUNT(*) AS c FROM projects').get().c);
