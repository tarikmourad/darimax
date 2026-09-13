/* ============================================================
   MASKAN — Rappels J-1 des visites
   Chaque minute : repère les visites confirmées prévues le
   lendemain et non encore rappelées → notification + email
   à l'acheteur et au promoteur (idempotent via reminder_sent).
   ============================================================ */
const db = require('./db');
const { audit, sendEmail } = require('./util');

function localDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function dateOffset(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return localDate(d);
}

/* Lance un cycle de rappels ; renvoie le nombre de rappels envoyés. */
function runReminderCheck() {
  const tomorrow = dateOffset(1);
  const rows = db.prepare(`
    SELECT v.id, v.user_id, v.date, v.slot, v.type,
      p.name AS project_name, p.city,
      u.email AS buyer_email, u.full_name AS buyer_name,
      pr.user_id AS promoter_user_id,
      pu.email AS promoter_email, pu.full_name AS promoter_name
    FROM visits v
    JOIN projects p ON p.id = v.project_id
    JOIN users u ON u.id = v.user_id
    JOIN promoters pr ON pr.id = p.promoter_id
    JOIN users pu ON pu.id = pr.user_id
    WHERE v.date = ? AND v.status = 'confirmee' AND v.reminder_sent = 0`).all(tomorrow);

  let sent = 0;
  for (const v of rows) {
    db.prepare('UPDATE visits SET reminder_sent = 1 WHERE id = ?').run(v.id);

    db.prepare('INSERT INTO notifications (user_id,type,content,link) VALUES (?,?,?,?)').run(
      v.user_id, 'rappel',
      `⏰ Rappel : votre visite de « ${v.project_name} » est demain (${v.date}) à ${v.slot}.`, '#/visits');
    sendEmail({
      to: v.buyer_email,
      toName: v.buyer_name,
      subject: `Rappel J-1 — Visite « ${v.project_name} » demain à ${v.slot}`,
      text: `Bonjour ${v.buyer_name},\n\nCeci est un rappel : votre visite de « ${v.project_name} » (${v.city}) est prévue demain ${v.date} à ${v.slot}.\n\nN'oubliez pas votre pièce d'identité. Bonne visite !\n\nL'équipe DariMax`,
    }).catch(() => {});

    if (v.promoter_user_id && v.promoter_user_id !== v.user_id) {
      db.prepare('INSERT INTO notifications (user_id,type,content,link) VALUES (?,?,?,?)').run(
        v.promoter_user_id, 'rappel',
        `⏰ Rappel : ${v.buyer_name} visite « ${v.project_name} » demain à ${v.slot}.`, '#/promoter/visits');
      sendEmail({
        to: v.promoter_email,
        toName: v.promoter_name,
        subject: `Rappel J-1 — Visite « ${v.project_name} » demain à ${v.slot}`,
        text: `Bonjour ${v.promoter_name},\n\nRappel : ${v.buyer_name} (${v.buyer_email}) visitera « ${v.project_name} » demain ${v.date} à ${v.slot}.\n\nL'équipe DariMax`,
      }).catch(() => {});
    }

    audit(null, 'reminder.visit_j1', 'visit', v.id, { date: v.date, slot: v.slot });
    sent++;
  }
  return sent;
}

/* Démarre la boucle de rappels (toutes les minutes, sans bloquer la sortie). */
function startReminders(intervalMs) {
  runReminderCheck();
  const t = setInterval(runReminderCheck, intervalMs || 60 * 1000);
  t.unref();
  return t;
}

module.exports = { runReminderCheck, startReminders };
