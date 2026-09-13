/* ============================================================
   MASKAN — Référentiel centralisé des villes et pays
   Source unique utilisée par : /api/meta, IA, formulaires front
   ============================================================ */
const CANONICAL = [
  'Rabat', 'Casablanca', 'Marrakech', 'Tanger', 'Agadir',
  'Fès', 'Kénitra', 'Oujda', 'Tétouan', 'El Jadida',
  'Mohammedia', 'Temara',
];

const COUNTRIES = [
  'Maroc', 'France', 'Espagne', 'Belgique', 'Italie',
  'Canada', 'États-Unis', 'Allemagne', 'Royaume-Uni', 'Pays-Bas',
];

module.exports = { CANONICAL, COUNTRIES };
