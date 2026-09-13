/* =========================================================================
   MASKAN (DariMax) — Génération des documents institutionnels PDF
   PDF construits de zéro avec pdfkit : livre blanc, plaquette,
   guide de vérification, modèle économique.
   ========================================================================= */
'use strict';

const PDFDocument = require('pdfkit');

const NAVY = '#081c33';
const NAVY2 = '#0f2a47';
const GOLD = '#c9a961';
const GOLD2 = '#e9d7a8';
const INK = '#22303f';
const MUT = '#5c6b7a';
const LINE = '#dde2e8';

/* Petites classes de mise en page */
class Doc {
  constructor(res, file) {
    this.res = res;
    this.doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: 'DariMax', Author: 'DariMax' } });
    this.doc.pipe(res);
    this.x = 56;
    this.y = 0;
  }
}

function header(doc, title) {
  doc.rect(0, 0, 595.28, 64).fill(NAVY);
  doc.fillColor(GOLD2).font('Helvetica-Bold').fontSize(15).text('Dari', 56, 24);
  doc.fillColor(GOLD).font('Helvetica-Bold').text('Max', 56 + doc.widthOfString('Dari'), 24);
  doc.fillColor('#b9c9da').font('Helvetica').fontSize(9).text('Immobilier de confiance au Maroc — document institutionnel', 130, 28);
  doc.fillColor(GOLD).font('Helvetica-Bold').fontSize(9).text(title.toUpperCase(), 0, 26, { width: 595.28, align: 'right' });
  doc.rect(0, 0, 595.28, 3).fill(GOLD);
  doc.moveDown(6.5);
}

function footer(doc) {
  doc.save();
  doc.rect(0, 780, 595.28, 62).fill(NAVY2);
  doc.fillColor('#9fb4c8').font('Helvetica').fontSize(8).text('© DariusMax — Plateforme de confiance · Paiements via CMI · Journal d\'audit immuable · Conforme Loi 09-08', 56, 798, { align: 'center', width: 483 });
  doc.restore();
}

function h1(doc, text) {
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(17).text(text, 56, doc.y, { width: 483 });
  doc.moveDown(0.6);
}

function h2(doc, text) {
  doc.fillColor(NAVY2).font('Helvetica-Bold').fontSize(12.5).text(text, 56, doc.y, { width: 483 });
  doc.moveDown(0.35);
}

function p(doc, text) {
  doc.fillColor(INK).font('Helvetica').fontSize(9.8).text(text, 56, doc.y, {
    width: 483, lineGap: 3, align: 'justify'
  });
  doc.moveDown(0.55);
}

function bullet(doc, text, mark) {
  doc.fillColor(GOLD).fontSize(9.8).text(mark || '•', 56, doc.y);
  doc.fillColor(INK).font('Helvetica').fontSize(9.8).text(text, 66, doc.y - 10, { width: 473, lineGap: 3 });
  doc.moveDown(0.4);
}

function pageBreak(doc) {
  doc.addPage({ size: 'A4', margin: 0 });
}

function cover(doc, opts) {
  doc.rect(0, 0, 595.28, 841.89).fill(NAVY);
  doc.rect(0, 0, 595.28, 6).fill(GOLD);
  doc.rect(0, 835.89, 595.28, 6).fill(GOLD);
  doc.moveDown(8.5);
  doc.fillColor(GOLD2).font('Helvetica-Bold').fontSize(40).text('Dari', 56, 270, { align: 'center', width: 483 });
  doc.fillColor(GOLD).font('Helvetica-Bold').fontSize(40).text('Max', 56 + 0, 316, { align: 'center', width: 483 });
  doc.moveDown(1.2);
  doc.fillColor('#fff').font('Helvetica-Bold').fontSize(21).text(opts.title, 60, 386, { align: 'center', width: 475 });
  doc.fillColor('#b9c9da').font('Helvetica').fontSize(11).text(opts.subtitle || '', 60, 430, { align: 'center', width: 475 });
  doc.fillColor(GOLD).font('Helvetica-Bold').fontSize(9).text(opts.tag || 'Plateforme marocaine de confiance · Immobilier neuf', 60, 700, { align: 'center', width: 475 });
  doc.fillColor('#9fb4c8').font('Helvetica').fontSize(9).text('Casablanca, Maroc · ' + opts.date, 60, 716, { align: 'center', width: 475 });
  pageBreak(doc);
  return doc;
}

/* ------------------------------------------------------------------ */
/* 1. LIVRE BLANC                                                      */
/* ------------------------------------------------------------------ */
function livreBlanc(res) {
  const d = new Doc(res).doc;
  d.rect(0, 0, 595.28, 841.89).fill(NAVY);
  d.rect(0, 0, 595.28, 6).fill(GOLD);
  d.rect(0, 835.89, 595.28, 6).fill(GOLD);

  d.moveDown(9);
  d.fillColor(GOLD2).font('Helvetica-Bold').fontSize(46).text('DariMax', 56, 268, { align: 'center', width: 483 });
  d.fillColor('#fff').font('Helvetica-Bold').fontSize(22).text('Livre Blanc', 60, 378, { align: 'center', width: 475 });
  d.fillColor('#b9c9da').font('Helvetica').fontSize(11).text('L\'immobilier neuf au Maroc, enfin sous contrôle', 60, 414, { align: 'center', width: 475 });
  d.moveDown(3);
  d.fillColor('#7f97ab').font('Helvetica').fontSize(9).text('Du premier clic à la remise des clés : programmes vérifiés, VEFA contrôlée, audit immuable, modèle souverain.', 60, 452, { align: 'center', width: 475, lineGap: 4 });
  d.fillColor(GOLD).font('Helvetica-Bold').fontSize(9).text('Casablanca, Maroc · ' + new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }), 60, 720, { align: 'center', width: 475 });
  pageBreak(d);

  header(d, 'Livre Blanc — Résumé exécutif');
  h1(d, 'Résumé exécutif');
  p(d, 'Acheter un appartement neuf au Maroc signifie aujourd\'hui signer dans le flou. Les acomptes sont versés sur de simples promesses, la VEFA est déconnectée de la réalité des chantiers, et les acheteurs ne disposent d\'aucune preuve opposable. DariMax répond à cette crise structurante par un système, pas un slogan : la plateforme vérifie les programmes, conditionne les versements à des jalons de chantier datés et photographiés, archive chaque décision dans un journal d\'audit immuable et rend le marché lisible pour les institutions.');
  p(d, 'Ce document décrit l\'architecture fonctionnelle, le socle de vérification, le parcours d\'achat, le dispositif de sécurité, le cadre juridique et le modèle économique de la plateforme. Il s\'adresse aux décideurs publics, aux partenaires bancaires, aux promoteurs et aux acheteurs professionnels.');
  pageBreak(d);

  header(d, 'Livre Blanc — 1. Le constat');
  h1(d, '1. Un marché qui laisse l\'acheteur sans défense');
  h2(d, '1.1 Une filière marquée par l\'informel');
  bullet(d, 'Melkia, ventes multiples, indivisions : la propriété est souvent incertaine, le titre foncier rarement opposable.');
  bullet(d, 'Promoteurs sans registre actif, programmes fantômes, aucune vérification préalable à la mise en vente.');
  bullet(d, 'Des milliers de familles engagées sur plusieurs années — et des centaines de milliers de dirhams sans aucune protection.');
  h2(d, '1.2 Une VEFA opa');
  bullet(d, 'Les appels de fonds sont réclamés sans lien avec l\'état réel du chantier.');
  bullet(d, 'Aucune photo datée, aucun rapport technique : la preuve d\'avancement n\'existe pas.');
  bullet(d, 'Le promoteur encaisse, l\'acheteur suit un calendrier souvent fictif.');
  h2(d, '1.3 Une autorité sans données');
  bullet(d, 'L\'État ne dispose pas de données fiables : prix réels, volumes, santé des promoteurs.');
  bullet(d, 'La politique du logement navigue sans instrument de mesure, en réaction plutôt qu\'en anticipation.');
  pageBreak(d);

  header(d, 'Livre Blanc — 2. La solution');
  h1(d, '2. Une chaîne de contrôle continue');
  h2(d, '2.1 Cinq piliers de la plateforme');
  bullet(d, 'Vérification : un socle de dix contrôles documentés, renouvelé tous les 30 jours, matérialisé par un badge public.');
  bullet(d, 'VEFA contrôlée : aucun versement sans jalon de chantier validé par photo datée et rapport d\'avancement.');
  bullet(d, 'Paiements tracés : passerelle CMI, reçu PDF opposable, structuration en compte séquestre du notaire.');
  bullet(d, 'Audit immuable : journal chaîné SHA-256 ; chaque évènement engage l\'intégrité de toute la chaîne.');
  bullet(d, 'Intelligence artificielle : un agent natif accompagne acheteurs, promoteurs et administration.');
  h2(d, '2.2 Un parcours d\'achat cadré en sept jalons');
  p(d, 'Découvrir → Vérifier → Visiter → Réserver → Financer → Assurer → Recevoir les clés. Chacun de ces jalons est verrouillé par une validation, et chaque action produit une écriture dans le journal d\'audit. L\'acheteur n\'avance jamais sans la preuve de l\'étape précédente.');
  pageBreak(d);

  header(d, 'Livre Blanc — 3. Vérification');
  h1(d, '3. Le socle de vérification');
  p(d, 'Le badge « Vérifié DariMax » n\'est pas décoratif : il découle de l\'exécution de dix contrôles, chacun horodaté, documenté et relié à la chaîne d\'audit. Passé un délai de 30 jours, il expire et le programme rejoint la file « à revérifier ».');
  const controles = [
    ['Titre foncier', 'Numéro, superficie, propriétaire. Mis à jour à chaque opération de morcellement.'],
    ['Permis de construire', 'Référence, superficie autorisée, justificatifs. Pas de promesse sans permis valide.'],
    ['Registre du commerce', 'RC actif au tribunal de commerce, extrait récent.'],
    ['Patente', 'Enterprise en règle au rôle de la patente.'],
    ['Antécédents', 'Recherche de litiges, contentieux, antécédents de promoteur.'],
    ['Activité réelle', 'État effectif de l\'entreprise, contre les coquilles.'],
    ['Visite physique datée', 'Photos du terrain et du chantier, datées et géolocalisées.'],
    ['Notaire de l\'opération', 'Notaire assigné : acte et CMD dans un cadre officiel.'],
    ['Approbation obsolète', 'Toute modification du programme invalide les contrôles concernés.'],
    ['Horodatage', 'Chaque étape de l\'instruction produit une empreinte SHA-256 dans l\'audit.']
  ];
  controles.forEach((c, i) => bullet(d, c[1], `[${i + 1}] ${c[0]} —`));
  pageBreak(d);

  header(d, 'Livre Blanc — 4. VEFA contrôlée');
  h1(d, '4. La VEFA, jalon par jalon');
  p(d, 'La pratique standard réclame des appels de fonds sans preuve. DariMax inverse la charge de la preuve : l\'appel de fonds n\'est autorisé qu\'après la validation technique d\'un jalon de chantier, réalisée à partir de photos datées et d\'un rapport d\'avancement. Le flux de fonds suit donc l\'état réel de la construction, jamais un calendrier théorique.');
  h2(d, '4.1 Exemple de phasage');
  bullet(d, 'Jalon 1 — Gros œuvre : validation photo + rapport. Déblocage d\'une fraction définie au contrat.');
  bullet(d, 'Jalon 2 — Clos/couvert : contrôle avant déblocage suivant.');
  bullet(d, 'Jalon 3 — Second œuvre : poursuite sous la même condition.');
  bullet(d, 'Final — Réception : solde après remise et vérifications finales.');
  p(d, 'Chaque déblocage produit un reçu opposable. La somme engagée ne dépasse jamais le stade réellement atteint du chantier.');
  pageBreak(d);

  header(d, 'Livre Blanc — 5. Sécurité');
  h1(d, '5. Sécurité technique et conformité');
  h2(d, '5.1 Dispositif technique');
  bullet(d, 'Mots de passe hachés (bcrypt, sel unique), sessions chiffrées avec expiration.');
  bullet(d, 'Autorisations par rôle : acheteur, promoteur, administrateur, équipe DariMax.');
  bullet(d, 'Données hébergées au Maroc, aucun cloud étranger, aucun tracker publicitaire.');
  bullet(d, 'Journal d\'audit châiné : la modification d\'un évènement rompt la chaîne et devient détectable.');
  h2(d, '5.2 Conformité juridique');
  bullet(d, 'Loi 09-08 : droits d\'accès, de rectification, d\'effacement et export CSV personnels.');
  bullet(d, 'Article 19 et articles afférents : enregistrement des programmes, rétractation encadrée.');
  bullet(d, 'Paiements par la passerelle nationale CMI ; structuration des fonds en séquestre notarial.');
  pageBreak(d);

  header(d, 'Livre Blanc — 6. Données & institutions');
  h1(d, '6. L\'État, bénéficiaire direct');
  bullet(d, 'Données de marché fiables : prix réels, volumes, taux d\'absorption par zone.');
  bullet(d, 'Fin de l\'informel : un programme non vérifié n\'est pas visible dans la plateforme.');
  bullet(d, 'Traçabilité opposable : l\'audit SHA-256 est vérifiable sans que la plateforme puisse le modifier.');
  bullet(d, 'Modèle souverain : réplicable, documenté, hébergé au Maroc.');
  bullet(d, 'Canal de contrôle : dashboards par wilaya, promoteur et phase de chantier.');
  p(d, 'La plateforme ne remplace pas les autorités : elle leur donne l\'instrument qui leur manquait. Elle est conçue pour être auditée, cadrée et éventuellement étatisée au moment opportun.');

  h1(d, '7. Modèle économique');
  bullet(d, 'Commissions promoteur sur réservation et ventes conclues.');
  bullet(d, 'Commissions de financement et d\'assurance emprunteur, plafonnées et transparentes.');
  bullet(d, 'Marge sur services après-achat (déménagement, internet, électricité, ameublement).');
  p(d, 'Les frais payés par l\'acheteur sont affichés avant tout engagement. Aucune commission occulte.');

  h1(d, '8. Bilan et perspectives');
  p(d, 'DariMax est opérationnelle : les modules sont construits, les parcours complets validés, le journal d\'audit culmine à plusieurs milliers d\'écritures sans altération. La prochaine étape est institutionnelle : démonstration aux autorités, jeu de données pilote, intégration avec les registres et mise en production nationale.');

  footer(d);
  d.end();
}

/* ------------------------------------------------------------------ */
/* 2. PLAQUETTE                                                        */
/* ------------------------------------------------------------------ */
function plaquette(res) {
  const d = new Doc(res).doc;
  cover(d, { title: 'DariMax', subtitle: 'Immobilier de confiance', tag: 'Plaquette institutionnelle', date: new Date().toLocaleDateString('fr-FR') });

  header(d, 'Plaquette — Le problème');
  h1(d, 'Le problème');
  bullet(d, 'Acomptes versés sans protection, ni droit de rétractation, ni traçabilité.');
  bullet(d, 'VEFA sans preuve : appels de fonds déconnectés de l\'état réel du chantier.');
  bullet(d, 'Informel dominant : melkia, ventes multiples, promoteurs sans registre.');
  bullet(d, 'Aucune donnée fiable pour l\'État.');
  pageBreak(d);

  header(d, 'Plaquette — La solution');
  h1(d, 'La solution');
  bullet(d, 'Programmes vérifiés : 10 contrôles documentés, badge renouvelé tous les 30 jours.');
  bullet(d, 'VEFA contrôlée : aucun dirham sans jalon photographié et rapporté.');
  bullet(d, 'Paiements CMI + reçus opposables + séquestre notarial.');
  bullet(d, 'Journal d\'audit immuable (SHA-256).');
  bullet(d, 'Agent IA pour acheteurs, promoteurs et administration.');
  h2(d, 'Le parcours');
  p(d, 'Découvrir → Vérifier → Visiter → Réserver → Financer → Assurer → Clés. Sept jalons, chaque étape verrouillée par une preuve.');
  pageBreak(d);

  header(d, 'Plaquette — Pour l\'État');
  h1(d, 'Pour l\'État');
  bullet(d, 'Fin de l\'arnaque VEFA, traçabilité opposable.');
  bullet(d, 'Données de marché fiables pour la politique du logement.');
  bullet(d, 'Modèle souverain, hébergé au Maroc, réplicable.');
  bullet(d, 'Conforme Loi 09-08, canal de contrôle institutionnel.');
  h1(d, 'Déjà en place');
  bullet(d, 'Plateforme opérationnelle, parcours validés, audit à 0 altération.');
  bullet(d, 'Comptes démo : acheteur, promoteur, administrateur.');
  p(d, 'Demandez une démonstration : contact@darimax.ma');
  footer(d);
  d.end();
}

/* ------------------------------------------------------------------ */
/* 3. GUIDE DE VÉRIFICATION                                            */
/* ------------------------------------------------------------------ */
function guideVerification(res) {
  const d = new Doc(res).doc;
  cover(d, { title: 'Guide de vérification', subtitle: 'Le socle Vérifié DariMax, contrôle par contrôle', date: new Date().toLocaleDateString('fr-FR') });
  header(d, 'Guide de vérification');
  h1(d, 'Cycles du badge');
  p(d, 'Le badge « Vérifié DariMax » est émis après l\'exécution complète du socle. Il expire après 30 jours et déclenche un re-contrôle. Toute modification du programme invalide les contrôles concernés.');
  const list = [
    ['1. Titre foncier', 'Vérification du numéro, de la superficie et du propriétaire. Mise à jour à chaque morcellement.'],
    ['2. Permis de construire', 'Référence, superficie autorisée, pièces jointes. Une promesse ne remplace pas un permis valide.'],
    ['3. Registre du commerce', 'RC actif auprès du tribunal de commerce, extrait récent.'],
    ['4. Patente', 'Enterprise en règle au rôle de la patente.'],
    ['5. Antécédents', 'Recherche de litiges et de contentieux.'],
    ['6. Activité réelle', 'L\'entreprise est actuellement active.'],
    ['7. Visite physique datée', 'Photos datées du terrain et du chantier.'],
    ['8. Notaire de l\'opération', 'Notaire assigné pour l\'acte et la CMD.'],
    ['9. Approbations', 'Toute évolution invalide les contrôles obsolètes.'],
    ['10. Horodatage', 'Chaque instruction produit une écriture dans l\'audit immuable.']
  ];
  list.forEach(([t, x]) => { h2(d, t); p(d, x); });
  footer(d);
  d.end();
}

/* ------------------------------------------------------------------ */
/* 4. MODÈLE ÉCONOMIQUE                                                */
/* ------------------------------------------------------------------ */
function modeleEconomique(res) {
  const d = new Doc(res).doc;
  cover(d, { title: 'Modèle économique et plan', subtitle: 'Une plateforme rentable au service du logement', date: new Date().toLocaleDateString('fr-FR') });
  header(d, 'Modèle économique');
  h1(d, 'Flux de revenus');
  bullet(d, 'Commissions promoteur sur réservations et ventes conclues.');
  bullet(d, 'Commissions de financement et d\'assurance emprunteur, plafonnées.');
  bullet(d, 'Marge sur les services après-achat (déménagement, internet, électricité, ameublement).');
  h1(d, 'Principes');
  bullet(d, 'Tout frais est affiché avant engagement de l\'acheteur.');
  bullet(d, 'Aucune commission occulte, aucun modèle publicitaire.');
  bullet(d, 'Le promoteur ne paie qu\'à la performance : lead qualifié et vente.');
  h1(d, 'Plan de déploiement');
  bullet(d, 'Phase 1 — Casablanca : programmes vérifiés, parcours 2026.');
  bullet(d, 'Phase 2 — Régions : Rabat, Tanger, Marrakech, partenariats publics.');
  bullet(d, 'Phase 3 — Échelle nationale et intégration institutionnelle.');
  footer(d);
  d.end();
}

module.exports = {
  livreBlanc,
  plaquette,
  guideVerification,
  modeleEconomique
};