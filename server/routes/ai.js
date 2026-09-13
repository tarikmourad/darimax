/* ============================================================
   MASKAN — Agent IA intégré
   Répond à tout type de question sur la plateforme et l'immobilier
   neuf au Maroc, avec un contexte par rôle (acheteur, promoteur,
   admin) basé sur les données réelles de l'utilisateur.
   - Moteur hors-ligne : base de connaissance étendue + commandes.
   - LLM optionnel : activé dès qu'une clé est présente dans
     l'environnement (MASKAN_AI_KEY). Compatible OpenAI, ou tout
     serveur compatible (Ollama, LM Studio…) via MASKAN_AI_BASE.
   - Retour de feedback (👍/👎) pour améliorer les réponses.
   ============================================================ */

const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth');

const router = express.Router();

/* ---------- Configuration LLM (optionnelle) ---------- */
const AI_KEY = process.env.MASKAN_AI_KEY;
const AI_MODEL = process.env.MASKAN_AI_MODEL || 'gpt-4o-mini';
const AI_BASE = process.env.MASKAN_AI_BASE || 'https://api.openai.com/v1/chat/completions';

async function callLLM(system, message) {
  if (!AI_KEY) return null;
  try {
    const r = await fetch(AI_BASE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + AI_KEY },
      body: JSON.stringify({
        model: AI_MODEL,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: message },
        ],
        max_tokens: 600,
      }),
    });
    if (!r.ok) return null;
    const d = await r.json();
    return (d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content) || null;
  } catch (e) {
    return null;
  }
}

/* ---------- Utilitaires texte ---------- */
function normalize(s) {
  return String(s || '').toLowerCase()
    .replace(/[àâäáã]/g, 'a').replace(/[éèêë]/g, 'e').replace(/[îïí]/g, 'i')
    .replace(/[ôöó]/g, 'o').replace(/[ùûüú]/g, 'u').replace(/ç/g, 'c')
    .replace(/œ/g, 'oe').replace(/[\s,.;:!?()\[\]{}"«»-]/g, ' ');
}

/* ---------- Base de connaissance ---------- */
const KNOWLEDGE = [
  /* --- Conversation générale --- */
  { kws: ['bonjour', 'salut', 'hello', 'coucou', 'bonsoir', 'salam', 'bonsoir', 'yo', 'hi'], a: "Bonjour ! Je suis l'agent IA de DariMax. Je peux vous aider sur tout le parcours d'achat d'un bien neuf au Maroc (VEFA, financement, notaire, MRE…), sur le fonctionnement de la plateforme selon votre profil, ou vous faire des recommandations. Posez-moi votre question !" },
  { kws: ['qui es tu', 'tu es qui', 'c quoi toi', 'presente toi', 'présente-toi'], a: "Je suis l'agent IA de DariMax, la plateforme de confiance qui accompagne l'achat d'un appartement neuf au Maroc, du premier clic à la remise des clés. Je connais le fonctionnement de la plateforme, le cadre légal immobilier marocain et je m'adapte à votre rôle (acheteur, promoteur ou admin)." },
  { kws: ['merci', 'merci beaucoup', 'thanks', 'genial', 'parfait', 'bien recu'], a: "Avec plaisir ! N'hésitez pas si vous avez d'autres questions. Et si une réponse vous a aidé, un petit 👍 m'aide à m'améliorer." },
  { kws: ['au revoir', 'a plus', 'bonne journee', 'a bientot', 'bye'], a: "Au revoir ! Bonne continuation dans votre projet immobilier avec DariMax. À bientôt 👋" },

  /* --- Plateforme DariMax (tous rôles) --- */
  { kws: ['maskan', 'cest quoi', 'c quoi', 'plateforme', 'quest ce que', "qu'est-ce que", 'a quoi sert'], a: "DariMax est la plateforme de confiance pour acheter un appartement neuf au Maroc, du premier clic à la remise des clés : découvrez les programmes vérifiés, testez votre financement, souscrivez l'assurance, préparez l'acte notarié et gérez les services après-achat. Chaque étape est sécurisée et tracée." },
  { kws: ['inscription', 'creer un compte', 'compte', 'register', 'inscrire', 'nouveau compte'], a: "La création de compte est rapide : nom, email et mot de passe. Vous arrivez sur DariMax avec un profil acheteur. Les promoteurs sont invités par DariMax et validés via le dossier KYC (ICE, RC…). L'admin pilote toute la plateforme." },
  { kws: ['securite', 'rgpd', 'cndp', 'confid', 'donnees', 'mes donnees', 'privé'], a: "DariMax protège vos données : chiffrement AES-256 au repos, TLS en transit, hébergement au Maroc ou en UE, consentement explicite et droit à l'oubli (loi 09-08 / CNDP). Vos documents sensibles ne sont visibles que par les parties de votre dossier." },
  { kws: ['support', 'contacter un humain', 'vraie personne', 'agent humain', 'joindre', 'reclamation', 'reclamation'], a: "Pour être mis en relation avec un humain, utilisez l'onglet Messages 💬 : vous pouvez contacter un promoteur depuis une fiche projet. Pour tout litige ou question DariMax, contactez le support administrateur depuis votre profil. Votre demande est prise en charge rapidement." },
  { kws: ['installer', 'application', 'pwa', 'sur le telephone', 'sur le portable', 'install'], a: "DariMax s'installe comme une application sur votre téléphone : ouvrez le site, puis dans le menu du navigateur choisissez « Ajouter à l'écran d'accueil » (ou l'invitation d'installation qui apparaît en haut). L'application fonctionne ensuite en plein écran, même hors-ligne." },
  { kws: ['qui peut', 'qui utilise', 'quels roles', 'acheteur', 'promoteur', 'admin', 'roles'], a: "DariMax réunit trois profils : l'acheteur découvre, compare, visite, finance et signe ; le promoteur publie ses programmes, reçoit des leads qualifiés et suit ses ventes ; l'admin pilote la plateforme : vérifications KYC, audit immuable, données, finances." },

  /* --- Acheteur --- */
  { kws: ['verif', 'badge', 'confiance', 'fiable', 'verifie'], a: "Le badge « Vérifié DariMax » signifie que le programme a passé une liste opposable de contrôles : titre foncier et autorisation de lotir (ANCFCC), permis de construire, existence juridique du promoteur (registre du commerce), antécédents de livraison, visite physique datée et encadrement des appels de fonds. Le badge expire après 30 jours et se renouvelle." },
  { kws: ['financ', 'credit', 'pret', 'banque', 'apport', 'hypotheque', 'endettement', 'mensualite', 'mensualité'], a: "Le financement au Maroc couvre en général 70 à 90 % du prix pour le neuf (jusqu'à 80 % pour l'ancien). DariMax évalue votre apport, vérifie votre taux d'endettement (plafond 40 %) et transmet votre dossier aux banques partenaires avec votre consentement. DariMax ne délivre jamais de conseil en crédit : la banque décide, vous choisissez." },
  { kws: ['vefa', 'vafa', 'vente futur', 'sur plan', 'echeancier', 'echéancier', 'appel de fonds', 'etapes'], a: "La VEFA (vente en l'état futur d'achèvement) se paie par appels de fonds liés aux phases du chantier : réservation, gros œuvre, étanchéité, second œuvre, livraison. Chaque phase est vérifiée par photo datée et rapport technique avant déblocage. Aucune avance sans jalon vérifié : c'est la protection contractuelle appliquée par DariMax." },
  { kws: ['reservation', 'acompte', 'avance', 'versement'], a: "La réservation se confirme par un contrat de réservation (acompte typiquement 5 %). Les versements suivants ne sont débloqués que par phase de chantier vérifiée. Le bien lui-même n'est jamais payé sur DariMax : les fonds passent par le compte séquestre du notaire." },
  { kws: ['notaire', 'acte', 'signature', 'authentique', 'acte notarie'], a: "Au Maroc, l'intervention du notaire est indispensable pour sécuriser une vente immobilière. La signature finale de l'acte reste physique chez le notaire. Les documents préparatoires (réservation, procurations) peuvent être signés en ligne avec une signature électronique qualifiée (loi 43-20), de même valeur qu'une signature manuscrite légalisée." },
  { kws: ['procuration', 'mandat', 'mre', 'etranger', 'distance', 'rapatr', 'diaspora', 'a letranger', "à l'étranger"], a: "En tant que MRE, vous pouvez acheter sans vous déplacer : DariMax coordonne la visite à distance, la procuration consulaire, l'ouverture d'un compte en dirhams convertibles (indispensable pour rapatrier le prix en cas de revente) et la signature électronique des documents. Seul l'acte notarié définitif exige votre présence (ou celle de votre mandataire)." },
  { kws: ['assurance', 'emprunteur', 'dommage', 'police'], a: "Une fois le crédit accordé, l'assurance emprunteur est obligatoire. DariMax compare les offres des compagnies partenaires (taux, garanties : décès, invalidité, perte d'emploi) et vous laissez souscrire celle de votre choix dans l'application. Pour le neuf, l'assurance dommages-ouvrage peut aussi être exigée." },
  { kws: ['document', 'piece', 'fichier', 'papier', 'telecharg', 'télécharg'], a: "Votre dossier d'achat rassemble les pièces : pièce d'identité, justificatifs de revenus, relevés bancaires, avis d'imposition, contrat de réservation, offre de crédit et police d'assurance. Chaque document a un statut (manquant / en attente / validé) et vous est demandé au bon moment, pas tout en même temps." },
  { kws: ['tva', 'frais', 'cout', 'enregistrement', 'droits', 'taxe', 'budget total'], a: "Sur le neuf, il faut ajouter au prix : la TVA (20 %), les droits d'enregistrement et la conservation foncière. Notre calculateur de budget total affiche le coût réel complet (prix + frais + mensualité estimée), ce que les portails ne montrent jamais. Tous les taux sont dans le moteur de règles versionné de DariMax." },
  { kws: ['visite', '3d', 'virtuel', 'matterport', 'physique', 'rdv'], a: "Vous pouvez réserver une visite physique sur les créneaux du promoteur, ou lancer une visite virtuelle 3D (type Matterport) pour vous projeter dans le logement sans vous déplacer. La visite virtuelle alimente aussi les recommandations IA." },
  { kws: ['service', 'demenagement', 'internet', 'electricite', 'installation', 'ameublement', 'nettoyage', 'apres achat'], a: "Après la remise des clés, DariMax débloque les services contextuels : déménagement, internet, électricité, ameublement, nettoyage. Vous réservez et payez directement dans l'application (passerelle marocaine CMI), avec une commission prélevée sur le prestataire." },
  { kws: ['livraison', 'retard', 'chantier', 'avancement', 'cles', 'permis habiter', 'jalon'], a: "Chaque programme publie son avancement de chantier avec photos datées hebdomadaires. Plus de 3 semaines de retard sur un jalon déclenche une alerte et une escalade. À la livraison, le permis d'habiter est vérifié avant la remise des clés." },
  { kws: ['ancien', 'occasion', 'revente', 'melkia', 'indivision'], a: "La version actuelle (V2) de DariMax couvre le neuf / VEFA. L'ancien (melkia, indivision, doublons d'annonces) est prévu en version 3 : c'est le segment le plus difficile à industrialiser." },
  { kws: ['favoris', 'sauvegarde', 'like', 'dislike', 'jai aime', "j'aime", 'swipe'], a: "Dans la découverte, vous passez les programmes en mode Swipe : swipe à droite pour aimer (le programme rejoint vos favoris ❤), swipe à gauche pour ne pas aimer (il ne sera plus proposé). Vos favoris sont visibles dans « Mes favoris » et le comparateur accepte jusqu'à 3 programmes côte à côte." },
  { kws: ['comparateur', 'comparer', 'comparaison', 'comparer les'], a: "Le comparateur DariMax accepte jusqu'à 3 programmes : prix, surface, chambres, avancement du chantier, prestations et promoteur s'affichent côte à côte pour décider sereinement. Ajoutez des programmes depuis la liste ou une fiche projet." },
  { kws: ['paiement', 'payer', 'cmi', 'transaction', 'reglement', 'reglement', 'recu', 'facture', 'facture opposable'], a: "Les paiements sur DariMax passent par la passerelle marocaine CMI en sandbox (démo). Chaque paiement génère un reçu PDF opposable (montant, date, référence de transaction) téléchargeable depuis « Mes paiements ». Dans la version réelle, les fonds importants transitent par le compte séquestre du notaire." },
  { kws: ['commencer', 'comment faire', 'par ou', 'premiere etape', 'premiere étape', 'par ou commencer', 'onboarding'], a: "Pour commencer : renseignez votre budget et votre ville préférée dans votre profil, puis explorez la découverte. Utilisez le Swipe pour filtrer rapidement, comparez 3 programmes, ouvrez un dossier pour la visite, puis lancez votre achat : financement → assurance → notaire → signature." },
  { kws: ['dossier', 'mon achat', 'avancement achat', 'etapes achat', 'ou en est mon achat'], a: "Votre dossier d'achat suit 6 étapes : Sélection, Visite, Financement, Assurance, Notaire & acte, Signature & clés. Chacune a un statut (non démarré / en cours / validé) et déclenche les bonnes actions au bon moment. Suivez-le dans l'onglet « Mon achat »." },
  { kws: ['budget', 'mon budget', 'combien je peux', 'capacite', 'ville preferee'], a: "Votre profil enregistre votre budget et votre ville préférée : ils servent aux recommandations IA et au classement des programmes. Mettez-les à jour dans votre profil pour affiner les propositions. Le test de financement estime aussi votre capacité avant même la recherche." },

  /* --- Promoteur --- */
  { kws: ['kyc', 'badge verifie', 'verifier mon entreprise', 'identite', 'ice', 'rc', 'patente'], a: "Le KYC est le dossier d'identité de votre entreprise : raison sociale, ICE, RC, adresse du siège et pièces justificatives. Une fois soumis, DariMax le vérifie (approbation ou rejet motivé). Compte vérifié = badge « Vérifié DariMax » sur vos programmes, et une meilleure visibilité et confiance des acheteurs." },
  { kws: ['ajouter', 'publier', 'nouveau programme', 'nouveau projet', 'creer un programme'], a: "Pour publier un programme : depuis votre tableau de bord, cliquez « Ajouter un programme » : nom, ville, quartier, prix, nombre de logements, photos, équipements et description. Le programme apparaît instantanément dans la découverte avec le badge « en cours de vérification » tant que DariMax ne l'a pas validé." },
  { kws: ['leads', 'prospect', 'pipeline', 'conversion', 'clients'], a: "Les leads sont les acheteurs intéressés par vos programmes, qualifiés par DariMax (budget confirmé, pré-approbation, RDV). Vous les consultez dans votre tableau de bord : score, budget, ville d'origine. Confirmez les RDV pour transformer un lead en visite puis en vente." },
  { kws: ['stats', 'statistiques', 'tableau de bord', 'mes ventes', 'portfolio'], a: "Votre tableau de bord regroupe vos indicateurs : programmes publiés et vérifiés, leads qualifiés et leur croissance, RDV confirmés, taux de conversion, logements vendus et au catalogue, visites réservées. Il vous aide à piloter votre activité en temps réel." },
  { kws: ['visibilite', 'referencement', 'position', 'top', 'apparaitre'], a: "La visibilité de vos programmes dépend de la vérification : un programme « Vérifié DariMax » est prioritaire dans la découverte, comparateur et recommandations IA. Les programmes en cours de vérification restent visibles mais sont classés après les vérifiés. Complétez votre KYC pour maximiser votre visibilité." },

  /* --- Admin --- */
  { kws: ['audit', 'journal', 'traçabilité', 'trace', 'immuable', 'integrite', 'hash'], a: "Le journal d'audit est une chaîne de blocs immuable (hash SHA-256 en cascade) : chaque action sensible (paiement, KYC, suppression…) est enregistrée avec acteur, horodatage et empreinte. Toute modification est détectable. Consultez-le dans l'onglet Audit : filtrez par acteur ou type d'action et vérifiez l'intégrité de la chaîne." },
  { kws: ['sauvegarde', 'backup', 'exporter', 'export', 'csv', 'restaurer'], a: "DariMax sauvegarde automatiquement la base SQLite (rétention : 10 dernières) et permet des exports CSV : utilisateurs, programmes, leads et transactions. Tout est accessible dans « Données & sauvegardes » du menu Plus." },
  { kws: ['emails', 'courrier', 'email transactionnel', 'notification mail', 'outbox'], a: "Tous les emails transactionnels (bienvenue, paiement, KYC, RDV…) sont visibles dans « Données & sauvegardes » : destinataire, objet, statut et date. En démo, les emails sont émis par un transport JSON ; en production ils partent via SMTP." },
  { kws: ['approver', 'rejeter', 'revue kyc', 'verifier un promoteur', 'promoteur en attente'], a: "Le menu KYC promoteurs liste les dossiers soumis : approuvez (→ badge vérifié) ou rejetez avec un motif. Un promoteur vérifié gagne la confiance des acheteurs ; un rejet est motivé et le promoteur peut resoumettre." },
  { kws: ['utilisateurs', 'comptes', 'roles', 'bannir', 'gerer les'], a: "La section Comptes liste tous les utilisateurs avec leur rôle (acheteur, promoteur, admin) et leur statut. Vous y gérez les accès de la plateforme." },
  { kws: ['chiffre', 'revenue', 'recette', 'finances', 'transactions', 'paiements admin', 'ca'], a: "Les finances sont pilotées depuis le tableau de bord : chiffre d'affaires encaissé via CMI, nombre de transactions, dossiers d'achat actifs. La section Transactions liste chaque paiement avec son montant, son statut et son fournisseur." },
  { kws: ['leads admin', 'entonnoir', 'funnel', 'pipeline admin', 'conversion plateforme'], a: "La section Leads donne la vue plateforme de l'entonnoir : leads créés, budget confirmé, pré-approbation, RDV. Elle mesure la conversion de bout en bout et identifie les promoteurs les plus performants." },
  { kws: ['programme en attente', 'verifier un programme', 'validation programme', 'moderer'], a: "Les programmes des promoteurs passent par une validation DariMax. Depuis « Programmes & vérifications », consultez les candidatures et validez-les pour qu'elles deviennent « Vérifié DariMax »." },
];

/* ---------- Moteur hors-ligne : recherche par mots-clés ---------- */
function findAnswer(q) {
  const text = normalize(q);
  let best = null; let bestScore = 0;
  for (const entry of KNOWLEDGE) {
    let score = 0;
    for (const k of entry.kws) {
      const nk = normalize(k);
      if (nk.length >= 3 && text.includes(nk)) score += nk.length;
      else if (nk.length < 3 && text.split(' ').includes(nk)) score += 2;
    }
    if (score > bestScore) { bestScore = score; best = entry.a; }
  }
  return best;
}

/* ---------- Base documentaire (documents du projet ingérés) ---------- */
const STOPWORDS = new Set('le,la,les,un,une,des,de,du,et,ou,mais,que,qui,quoi,comment,pourquoi,est,sont,avec,pour,dans,sur,a,au,aux,en,mon,ma,mes,ton,ta,tes,ses,sa,ce,cet,cette,je,tu,il,elle,nous,vous,ils,elles,par,moi,toi,ne,pas,plus,peu,tres,apres,avant,entre,chez,vers,contre,sans,sous,tre,cette,leur,leurs,comme,fait,faire,être,avoir'.split(','));

function tokenize(s) {
  return normalize(s).split(' ').filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

let KNOWLEDGE_ROWS = [];
let KNOWLEDGE_INDEX = new Map(); // mot -> [{id, f}]

function refreshKnowledge() {
  KNOWLEDGE_ROWS = db.prepare('SELECT id, source, title, content, manual FROM ai_knowledge').all();
  KNOWLEDGE_INDEX = new Map();
  for (const c of KNOWLEDGE_ROWS) {
    const seen = new Map();
    for (const w of tokenize((c.title || '') + ' ' + c.content)) seen.set(w, (seen.get(w) || 0) + 1);
    for (const [w, f] of seen) {
      if (!KNOWLEDGE_INDEX.has(w)) KNOWLEDGE_INDEX.set(w, []);
      KNOWLEDGE_INDEX.get(w).push({ id: c.id, f });
    }
  }
}

function searchDocs(q, limit = 3) {
  const words = tokenize(q);
  if (!words.length) return [];
  const scores = new Map(); // id -> { sum, matched }
  for (const w of words) {
    for (const { id, f } of (KNOWLEDGE_INDEX.get(w) || [])) {
      const e = scores.get(id) || { sum: 0, matched: 0 };
      e.sum += f + (KNOWLEDGE_ROWS.find((r) => r.id === id).manual ? 2 : 0);
      e.matched++;
      scores.set(id, e);
    }
  }
  const need = words.length >= 3 ? Math.max(2, Math.ceil(words.length * 0.4)) : 1;
  return [...scores.entries()]
    .map(([id, e]) => ({ row: KNOWLEDGE_ROWS.find((r) => r.id === id), matched: e.matched, sum: e.sum }))
    .filter((e) => e.matched >= need)
    .sort((a, b) => (b.matched / words.length) - (a.matched / words.length) || b.sum - a.sum)
    .slice(0, limit)
    .map((e) => e.row);
}

function excerpt(text, max = 650) {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.lastIndexOf('. ', max);
  return t.slice(0, (cut > max * 0.6 ? cut + 1 : max)) + '…';
}

/* Réponses automatiques saisies par l'admin (FAQ) */
function findManual(q) {
  const t = normalize(q);
  const tq = tokenize(q);
  for (const r of KNOWLEDGE_ROWS) {
    if (!r.manual) continue;
    const nt = normalize(r.title || '');
    if (!nt) continue;
    if (nt === t) return r;
    if (t.includes(nt) || (nt.includes(t) && nt.length >= 8)) return r;
    const ntTokens = tokenize(r.title);
    if (ntTokens.length >= 3) {
      const hit = ntTokens.filter((w) => tq.includes(w)).length;
      if (hit / ntTokens.length >= 0.6) return r;
    }
  }
  return null;
}

/* ---------- Escalade : question sans réponse → agent admin ---------- */
function escalate(user, question) {
  db.prepare('INSERT INTO ai_escalations (user_id, question) VALUES (?,?)').run(user.id, question);
  const admins = db.prepare("SELECT id FROM users WHERE role = 'admin'").all();
  for (const a of admins) {
    db.prepare('INSERT INTO notifications (user_id,type,content,link) VALUES (?,?,?,?)').run(a.id, 'ai', '🕵️ Nouvelle question sans réponse pour l\'agent DariMax. Répondez depuis la console IA.', '#/admin/ai');
  }
}

function pendingAgentReply(userId) {
  const row = db.prepare('SELECT id, question, reply FROM ai_escalations WHERE user_id = ? AND reply IS NOT NULL AND delivered = 0 ORDER BY answered_at DESC LIMIT 1').get(userId);
  if (!row) return null;
  db.prepare('UPDATE ai_escalations SET delivered = 1 WHERE id = ?').run(row.id);
  return row;
}

refreshKnowledge();

/* ---------- Contexte réel de l'utilisateur ---------- */
function buildContext(user) {
  const parts = ['Profil : ' + (user.role === 'admin' ? 'administrateur' : user.role === 'promoter' ? 'promoteur' : 'acheteur'), 'Nom : ' + user.full_name];
  if (user.role === 'buyer') {
    parts.push('Budget : ' + (user.budget ? Math.round(user.budget).toLocaleString('fr-FR') + ' DH' : 'non renseigné'));
    parts.push('Ville préférée : ' + (user.city_pref || 'non renseignée'));
    const favs = db.prepare('SELECT COUNT(*) AS c FROM favorites WHERE user_id = ?').get(user.id);
    parts.push('Favoris : ' + favs.c);
    const pur = db.prepare('SELECT p.name FROM purchases b JOIN projects p ON p.id = b.project_id WHERE b.user_id = ? ORDER BY b.created_at DESC LIMIT 1').get(user.id);
    if (pur) parts.push('Dossier d\'achat en cours : ' + pur.name);
  } else if (user.role === 'promoter') {
    const pr = db.prepare('SELECT id, company_name, verified FROM promoters WHERE user_id = ?').get(user.id);
    if (pr) {
      parts.push('Entreprise : ' + pr.company_name + (pr.verified ? ' (vérifiée)' : ' (non vérifiée)'));
      const c = db.prepare('SELECT COUNT(*) AS c FROM projects WHERE promoter_id = ?').get(pr.id);
      parts.push('Programmes publiés : ' + c.c);
    }
  } else if (user.role === 'admin') {
    const s = db.prepare('SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM projects) AS projects, (SELECT COUNT(*) FROM purchases) AS purchases, (SELECT COUNT(*) FROM audit_log) AS audit').get();
    parts.push('Utilisateurs : ' + s.users);
    parts.push('Programmes : ' + s.projects);
    parts.push('Dossiers d\'achat : ' + s.purchases);
    parts.push('Entrées d\'audit : ' + s.audit);
  }
  return parts.join(' · ');
}

/* ---------- Boutons d'action selon le rôle ---------- */
function roleActions(user) {
  if (user.role === 'admin') return [
    { label: '📊 Dashboard', href: '#/admin' },
    { label: '🧾 Audit', href: '#/admin/audit' },
    { label: '💾 Données', href: '#/admin/data' },
    { label: '🪪 KYC', href: '#/admin/kyc' },
  ];
  if (user.role === 'promoter') return [
    { label: '📊 Mon tableau', href: '#/promoter' },
    { label: '🏗 Mes programmes', href: '#/promoter/projects' },
    { label: '🪪 KYC', href: '#/promoter/kyc' },
    { label: '➕ Nouveau programme', href: '#/promoter/project/new' },
  ];
  return [
    { label: '🏠 Découvrir', href: '#/discover' },
    { label: '❤ Mes favoris', href: '#/favorites' },
    { label: '📁 Mon achat', href: '#/purchase' },
  ];
}

/* ---------- Commandes & intents structurés ---------- */
function handleCommand(text, user) {
  const t = normalize(text);
  const has = (...ws) => ws.some((w) => t.includes(normalize(w)));

  if (user.role === 'buyer' && has('recommande', 'recommandation', 'suggere', 'suggère', 'que me conseilles', 'que me conseille', 'propose moi', 'propose-moi', 'idee de', 'idée de', 'correspond', 'quel bien', 'quels biens')) {
    finishInterview(user.id);
    const recs = recommendForUser(user.id);
    return {
      answer: recs
        ? recAnswer(recs)
        : "Je manque encore de repères pour vous proposer le bon programme. Laissez-moi vous guider : je vais vous poser quelques questions, et je vous trouverai les biens qui vous correspondent.",
      actions: recs ? recActions(recs) : [{ label: '🎯 Aide-moi à choisir', send: 'Aide-moi à choisir' }, { label: '🏠 Voir la découverte', href: '#/discover' }],
    };
  }
  if (user.role === 'buyer' && /je cherche|recherche un|recherche des|recherche d|cherche un|cherche des|veux acheter|souhaite acheter|a la recherche|a l achat/.test(t)) {
    const pNow = getPrefs(user.id);
    const infoAsk = /infos|information|comment|fonctionne|que veut dire|signifie|explication|procedure|processus|c quoi|c est quoi|qu est ce|docs|documents|prix des|frais de/.test(t);
    if ((pNow.city || pNow.budget || pNow.bedrooms || pNow.min_area) && !infoAsk) {
      const recs = recommendForUser(user.id);
      if (recs) return { answer: recAnswer(recs), actions: recActions(recs) };
    }
  }
  if (user.role === 'buyer' && has('mon projet', 'ou en suis je', 'ou en est mon projet', 'accompagne moi', 'accompagne-moi', 'accompagnez moi', 'prochaine etape', 'aider moi a avancer', 'aide moi a avancer', 'mon avancement', 'etape suivante', 'ma progression')) {
    return { answer: accompaniment(user), actions: [{ label: '📁 Mon achat', href: '#/purchase' }, { label: '🎯 Recommande-moi', send: 'Que me recommandes-tu ?' }] };
  }
  if (has('mes favoris', 'combien de favoris', 'mes sauvegardes', 'combien j ai aime', 'combien jai aime', 'programmes aimés', 'programmes aimes')) {
    const c = db.prepare('SELECT COUNT(*) AS c FROM favorites WHERE user_id = ?').get(user.id).c;
    return {
      answer: c > 0 ? "Vous avez " + c + " programme" + (c > 1 ? 's' : '') + " en favoris ❤. Retrouvez-les dans « Mes favoris » et comparez-en jusqu'à 3 côte à côte." : "Vous n'avez pas encore de favoris. Dans la découverte, faites un swipe à droite sur un programme que vous aimez pour le garder.",
      actions: [{ label: '❤ Mes favoris', href: '#/favorites' }],
    };
  }
  if (has('mon achat', 'mon dossier', 'ou en suis je', 'ou en est mon achat', 'dossier achat', 'etapes achat')) {
    const pur = db.prepare('SELECT b.id, p.name FROM purchases b JOIN projects p ON p.id = b.project_id WHERE b.user_id = ? ORDER BY b.created_at DESC LIMIT 1').get(user.id);
    return {
      answer: pur ? "Votre dossier d'achat pour « " + pur.name + " » est actif. Suivez ses 7 étapes (Sélection, Visite, Financement, Assurance, Notaire & acte, Signature & clés, Installation & services) dans « Mon achat »." : "Vous n'avez pas encore de dossier d'achat. Ouvrez une fiche programme et cliquez « Commencer mon achat » pour lancer le parcours sécurisé.",
      actions: [{ label: '📁 Mon achat', href: '#/purchase' }],
    };
  }
  if (has('mon profil', 'mon budget', 'qui suis je', 'mon compte', 'mes infos')) {
    return {
      answer: 'Votre profil : ' + user.full_name + ' (' + user.email + '), rôle ' + (user.role === 'admin' ? 'administrateur' : user.role === 'promoter' ? 'promoteur' : 'acheteur') +
        (user.role === 'buyer' ? ', budget ' + (user.budget ? Math.round(user.budget).toLocaleString('fr-FR') + ' DH' : 'non renseigné') + ', ville ' + (user.city_pref || 'non renseignée') : '') + '.',
      actions: [{ label: '👤 Mon profil', href: '#/profile' }],
    };
  }

  if (user.role === 'promoter') {
    if (has('mes programmes', 'mes projets', 'combien de programmes')) {
      const pr = db.prepare('SELECT id FROM promoters WHERE user_id = ?').get(user.id);
      const stats = db.prepare('SELECT COUNT(*) AS c FROM projects WHERE promoter_id = ?').get(pr ? pr.id : -1);
      return {
        answer: 'Vous avez publié ' + stats.c + ' programme' + (stats.c > 1 ? 's' : '') + '. Chacun apparaît dans la découverte, classé avant/après selon sa vérification.',
        actions: [{ label: '🏗 Mes programmes', href: '#/promoter/projects' }, { label: '➕ Ajouter un programme', href: '#/promoter/project/new' }],
      };
    }
    if (has('vendre plus', 'vendre mieux', 'augmenter mes ventes', 'plus de ventes', 'vendre davantage', 'plus de leads', 'mieux vendre', 'boost')) {
      return {
        answer: "Pour vendre plus sur DariMax : 1) complétez votre KYC pour obtenir le badge « Vérifié DariMax » (les vérifiés sont prioritaires dans la découverte), 2) publiez des programmes complets : photos, équipements, description, 3) répondez vite aux leads et confirmez les RDV, 4) suivez vos statistiques pour ajuster. Chaque étape augmente votre visibilité et la confiance des acheteurs.",
        actions: [{ label: '🪪 KYC', href: '#/promoter/kyc' }, { label: '➕ Nouveau programme', href: '#/promoter/project/new' }, { label: '📊 Mon tableau', href: '#/promoter' }],
      };
    }
    if (has('mes leads', 'mes prospects', 'combien de leads', 'conversion')) {
      const stats = db.prepare('SELECT COUNT(*) AS c, SUM(CASE WHEN rdv = 1 THEN 1 ELSE 0 END) AS rdv FROM leads WHERE promoter_id = (SELECT id FROM promoters WHERE user_id = ?)').get(user.id);
      return {
        answer: 'Vous avez ' + (stats.c || 0) + ' lead' + ((stats.c || 0) > 1 ? 's' : '') + ' qualifié' + ((stats.c || 0) > 1 ? 's' : '') + ', dont ' + (stats.rdv || 0) + ' RDV confirmé' + ((stats.rdv || 0) > 1 ? 's' : '') + '. Consultez et confirmez-les depuis votre tableau de bord.',
        actions: [{ label: '📊 Mon tableau', href: '#/promoter' }],
      };
    }
    if (has('mes stats', 'mes statistiques', 'mon chiffre', 'mes ventes')) {
      return {
        answer: 'Tous vos indicateurs sont dans le tableau de bord promoteur : programmes, vérifications, leads, RDV, conversion, logements vendus et au catalogue. Jetez-y un œil régulièrement.',
        actions: [{ label: '📊 Mon tableau', href: '#/promoter' }],
      };
    }
    if (has('mon kyc', 'mon dossier kyc', 'suis je verifie', 'etre verifie', 'etre vérifié', 'statut kyc', 'est ce que je suis verifie', 'verification de mon compte')) {
      const pr = db.prepare('SELECT verified, kyc_status FROM promoters WHERE user_id = ?').get(user.id);
      const st = pr ? (pr.verified ? 'votre compte est déjà vérifié ✅' : pr.kyc_status === 'en_attente' ? 'votre dossier KYC est en cours de revue par DariMax ⏳' : pr.kyc_status === 'rejete' ? 'votre dossier KYC a été rejeté — resoumettez-le avec les pièces corrigées' : 'vous n\'avez pas encore soumis votre dossier KYC') : 'dossier KYC introuvable';
      return { answer: st + '.', actions: [{ label: '🪪 Mon dossier KYC', href: '#/promoter/kyc' }] };
    }
  }

  if (user.role === 'admin') {
    if (has('stats', 'chiffre', 'combien de', 'utilisateurs', 'revenue', 'recette', 'ca de la', 'plateforme')) {
      const s = db.prepare('SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM projects) AS projects, (SELECT COUNT(*) FROM purchases) AS purchases, (SELECT COALESCE(SUM(amount),0) FROM payments) AS revenue, (SELECT COUNT(*) FROM audit_log) AS audit').get();
      return {
        answer: 'Vue plateforme : ' + s.users + ' utilisateur' + (s.users > 1 ? 's' : '') + ' · ' + s.projects + ' programme' + (s.projects > 1 ? 's' : '') + ' · ' + s.purchases + ' dossier' + (s.purchases > 1 ? 's' : '') + " d'achat · chiffre d'affaires " + Math.round(s.revenue).toLocaleString('fr-FR') + ' DH · ' + s.audit + " entrées d'audit. Le détail est dans le tableau de bord.",
        actions: [{ label: '📊 Dashboard', href: '#/admin' }],
      };
    }
    if (has('audit', 'integrite', 'journal')) {
      const c = db.prepare('SELECT COUNT(*) AS c FROM audit_log').get().c;
      return {
        answer: 'Le journal d\'audit contient ' + c + ' entrée' + (c > 1 ? 's' : '') + ', enchaînées par hash SHA-256 : toute altération serait détectée. Filtrez par acteur ou action et vérifiez l\'intégrité depuis l\'onglet Audit.',
        actions: [{ label: '🧾 Audit', href: '#/admin/audit' }],
      };
    }
    if (has('sauvegarde', 'backup', 'export', 'exporter')) {
      return {
        answer: 'DariMax crée des sauvegardes SQLite (rétention : 10) et des exports CSV (utilisateurs, programmes, leads, transactions). Tout est dans « Données & sauvegardes ».',
        actions: [{ label: '💾 Données & sauvegardes', href: '#/admin/data' }],
      };
    }
    if (has('emails', 'courrier')) {
      return {
        answer: 'Tous les emails transactionnels émis sont listés dans « Données & sauvegardes » : destinataire, objet, statut et date. En production, le transport SMTP est activé.',
        actions: [{ label: '✉️ Emails', href: '#/admin/data' }],
      };
    }
    if (has('kyc', 'promoteur en attente', 'approuver', 'rejeter')) {
      const w = db.prepare('SELECT COUNT(*) AS c FROM promoters WHERE kyc_status = "en_attente"').get().c;
      return {
        answer: (w > 0 ? w + ' dossier' + (w > 1 ? 's' : '') + ' KYC en attente de revue' : 'Aucun dossier KYC en attente') + '. Approuvez ou rejetez avec motif depuis la section KYC.',
        actions: [{ label: '🪪 KYC promoteurs', href: '#/admin/kyc' }],
      };
    }
  }

  if (has('aide', 'help', 'que peux tu faire', 'que sais tu', 'quoi demander', 'aide moi', 'aide-moi', 'sujets', 'proposer', 'travaille')) {
    const tps = user.role === 'admin'
      ? 'stats, audit, sauvegardes, exports, emails, KYC, comptes, finances, leads'
      : user.role === 'promoter'
        ? 'KYC, publication de programmes, leads, stats, badge vérifié, visibilité'
        : 'VEFA, financement, notaire, MRE, assurance, frais, visite, services, favoris, recommandations';
    return {
      answer: "Voici les sujets que je maîtrise pour vous (" + tps + "). Posez-moi une question précise, ou utilisez les commandes : « recommandation », « mes favoris », « mon achat », « mes stats ». Je peux aussi répondre à vos questions générales sur l'immobilier au Maroc.",
      actions: roleActions(user),
    };
  }

  return null;
}

/* ============================================================
   MOTEUR ACCOMPAGNEMENT ACHETEUR
   L'IA apprend des préférences (conversation + usage de l'app)
   et recommande des biens personnalisés.
   ============================================================ */

const { CANONICAL } = require('../cities');
const CITIES = CANONICAL;

function getPrefs(userId) {
  const rows = db.prepare('SELECT key, value FROM ai_user_prefs WHERE user_id = ?').all(userId);
  const p = {};
  for (const r of rows) p[r.key] = r.value;
  return p;
}

function setPref(userId, key, value) {
  db.prepare(`INSERT INTO ai_user_prefs (user_id, key, value, updated_at) VALUES (?,?,?,datetime('now'))
              ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`)
    .run(userId, key, String(value));
}

function parseBudget(t) {
  const m = t.match(/(\d[\d\s]*[.,]\d+|\d[\d\s]*)\s*(millions?|mdh|kdh|k|m|dh)?/);
  if (!m) return null;
  let num = parseFloat(m[1].replace(/\s/g, '').replace(',', '.'));
  if (!isFinite(num)) return null;
  const u = (m[2] || '').toLowerCase();
  if (u.startsWith('million') || u === 'm') num *= 1e6;
  else if (u === 'k' || u === 'kdh') num *= 1e3;
  return num >= 200000 ? Math.round(num) : null; // prix en DH
}

function parseBedrooms(t) {
  const n = normalize(t);
  let m = n.match(/(\d+)\s*(chambres?|pieces?|pièces?)/);
  if (m) return parseInt(m[1], 10);
  m = n.match(/\b([tf])([12345])\b/); // T2, T3, F4…
  if (m) return parseInt(m[2], 10);
  return null;
}

function parseArea(t) {
  const m = t.match(/(\d+)\s*(m2|m²|m sq|metres? carres?|mètres? carrés?|mq)/);
  return m ? parseInt(m[1], 10) : null;
}

/* Préférences extraites de la conversation (apprises par l'IA) */
function extractPrefs(message, userId) {
  const t = normalize(message);
  for (const c of CITIES) {
    const nc = normalize(c);
    if (t.includes(' ' + nc) || t.startsWith(nc + ' ')) { setPref(userId, 'city', c); break; }
  }
  const b = parseBudget(t);
  if (b) setPref(userId, 'budget', String(b));
  const br = parseBedrooms(t);
  if (br) setPref(userId, 'bedrooms', String(br));
  const a = parseArea(t);
  if (a) setPref(userId, 'min_area', String(a));
  if (/(livre|livré|termine|terminé)/.test(t)) setPref(userId, 'status', 'livre');
  if (/(neuf|en construction|vefa|vafa|sur plan)/.test(t)) setPref(userId, 'status', 'neuf');
  if (/(invest|rentab|louer|location|plus value)/.test(t)) setPref(userId, 'usage', 'investisseur');
  if (/(residence|habiter|famille|habitation|primaire)/.test(t)) setPref(userId, 'usage', 'residence');
}

/* Scoring personnalisé à partir du profil + usage réel de l'application */
function recommendForUser(userId, limit = 3) {
  const u = db.prepare('SELECT budget, city_pref FROM users WHERE id = ?').get(userId);
  const prefs = getPrefs(userId);
  const budget = (u && u.budget) || (prefs.budget ? parseFloat(prefs.budget) : null);
  const city = prefs.city || (u && u.city_pref) || null;
  const bedrooms = prefs.bedrooms ? parseInt(prefs.bedrooms, 10) : null;
  const area = prefs.min_area ? parseFloat(prefs.min_area) : null;
  const statusPref = prefs.status || 'neuf';

  const favs = new Set(db.prepare('SELECT project_id FROM favorites WHERE user_id = ?').all(userId).map((r) => r.project_id));
  const dislikes = new Set(db.prepare('SELECT project_id FROM dislikes WHERE user_id = ?').all(userId).map((r) => r.project_id));
  const owned = new Set(db.prepare('SELECT project_id FROM purchases WHERE user_id = ?').all(userId).map((r) => r.project_id));
  const views = db.prepare('SELECT project_id, COUNT(*) AS c FROM project_views WHERE user_id = ? GROUP BY project_id').all(userId);
  const viewMap = new Map(views.map((v) => [v.project_id, v.c]));
  const visited = new Set(db.prepare('SELECT project_id FROM visits WHERE user_id = ?').all(userId).map((r) => r.project_id));
  const leads = new Set(db.prepare('SELECT project_id FROM leads WHERE user_id = ? AND project_id IS NOT NULL').all(userId).map((r) => r.project_id));
  const compared = new Set(db.prepare("SELECT value FROM ai_signals WHERE user_id = ? AND type = 'compare'").all(userId).map((r) => r.value));

  const projects = db.prepare('SELECT p.*, pr.company_name AS promoter_name FROM projects p JOIN promoters pr ON pr.id = p.promoter_id').all();
  const props = db.prepare('SELECT project_id, MIN(bedrooms) AS b, MIN(area) AS a FROM properties GROUP BY project_id').all();
  const propMap = new Map(props.map((r) => [r.project_id, r]));

  const scored = [];
  for (const p of projects) {
    if (dislikes.has(p.id) || owned.has(p.id)) continue;
    let score = 0;
    const reasons = [];
    if (city && p.city === city) { score += 40; reasons.push('dans votre ville ' + city); }
    if (budget && p.price_from <= budget) {
      score += 25;
      if (p.price_from >= budget * 0.8) { score += 10; reasons.push('dans votre budget (' + Math.round(p.price_from).toLocaleString('fr-FR') + ' DH)'); }
    }
    const pp = propMap.get(p.id);
    if (bedrooms && pp && pp.b !== null) {
      if (pp.b <= bedrooms) { score += 15; if (!reasons.length) reasons.push(pp.b + ' chambre' + (pp.b > 1 ? 's' : '') + ' min'); }
    }
    if (area && pp && pp.a !== null && pp.a >= area) { score += 10; }
    if (statusPref === 'neuf' && p.status !== 'livre') score += 12;
    else if (statusPref === 'livre' && p.status === 'livre') score += 12;
    if (p.verified) score += 10;
    if (favs.has(p.id)) { score += 50; reasons.push('dans vos favoris ❤'); }
    if (visited.has(p.id)) { score += 35; reasons.push('visite ' + (visited.has(p.id) ? 'demandée' : 'réservée')); }
    if (compared.has(String(p.id))) { score += 18; reasons.push('que vous avez comparé'); }
    if (leads.has(p.id)) { score += 25; }
    if (viewMap.has(p.id)) { const c = viewMap.get(p.id); score += Math.min(15, c * 4); if (c >= 2) reasons.push('consultée ' + c + ' fois'); }
    scored.push({ p, score, reasons });
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, limit);
  return top.length ? top : null;
}

function recAnswer(recs) {
  const best = recs[0];
  return "D'après ce que je connais de vous et de votre usage de l'application (favoris, visites, consultations, recherche), voici les programmes qui vous correspondent le mieux :\n" +
    recs.map((r) => '• ' + r.p.name + ' — ' + r.p.city + ', dès ' + Math.round(r.p.price_from).toLocaleString('fr-FR') + ' DH' + (r.reasons.length ? ' (' + r.reasons[0] + ')' : '')).join('\n') +
    '\n\nMon coup de cœur : ' + best.p.name + '. Ouvrez-le pour voir son dossier vérifié.';
}

function recActions(recs) {
  const acts = recs.map((r) => ({ label: '🏠 ' + r.p.name, href: '#/project/' + r.p.id }));
  acts.push({ label: '❤ Mes favoris', href: '#/favorites' });
  return acts;
}

/* Récapitulatif personnalisé du projet + prochaine étape conseillée */
function accompaniment(user) {
  const favs = db.prepare('SELECT COUNT(*) AS c FROM favorites WHERE user_id = ?').get(user.id).c;
  const views = db.prepare('SELECT COUNT(DISTINCT project_id) AS c FROM project_views WHERE user_id = ?').get(user.id).c;
  const visits = db.prepare('SELECT COUNT(*) AS c FROM visits WHERE user_id = ?').get(user.id).c;
  const prefs = getPrefs(user.id);
  const profile = user.budget ? 'budget ' + Math.round(user.budget).toLocaleString('fr-FR') + ' DH' : null;
  const city = prefs.city || user.city_pref || null;
  const pur = db.prepare('SELECT b.id, p.name FROM purchases b JOIN projects p ON p.id = b.project_id WHERE b.user_id = ? ORDER BY b.created_at DESC LIMIT 1').get(user.id);
  const lines = [];

  if (pur) {
    const steps = db.prepare("SELECT step, status FROM purchase_steps WHERE purchase_id = ? ORDER BY id").all(pur.id);
    const done = steps.filter((s) => s.status !== 'non_demarre').length;
    const labels = { selection: 'Sélection du projet', visite: 'Visite', credit: 'Financement', assurance: 'Assurance emprunteur', notaire: 'Notaire & acte', signature: 'Signature & clés', installation: 'Installation & services' };
    lines.push('Votre dossier d\'achat pour « ' + pur.name + ' » est actif (' + done + '/7 étapes franchies).');
    const cur = steps.find((s) => s.status === 'en_cours');
    const next = steps.find((s) => s.status === 'non_demarre');
    if (cur) lines.push('Vous êtes sur l\'étape « ' + labels[cur.step] + ' » — elle demande votre action. Complétez-la depuis « Mon achat ».');
    else if (next) lines.push('Votre prochaine étape : « ' + labels[next.step] + ' ». Lancez-la depuis « Mon achat » quand vous êtes prêt.');
    else lines.push('Bravo, toutes les étapes sont validées — vous approchez de la remise des clés. 🎉');
  } else {
    lines.push('Votre projet en chiffres : ' + favs + ' favori' + (favs > 1 ? 's' : '') + ' ❤, ' + views + ' programme' + (views > 1 ? 's' : '') + ' consulté' + (views > 1 ? 's' : '') + ', ' + visits + ' visite' + (visits > 1 ? 's' : '') + ' réservée' + (visits > 1 ? 's' : '') + (profile ? ', ' + profile : '') + (city ? ', ' + city : '') + '.');
    if (views === 0 && favs === 0) {
      lines.push("Vous n'avez pas encore exploré la plateforme. Commencez par la découverte : les programmes vérifiés de votre ville vous y attendent.");
      lines.push('Je peux aussi vous poser 2-3 questions et vous trouver des biens sur mesure. Tapez « Aide-moi à choisir ».');
    } else if (favs > 0) {
      lines.push('Conseil : comparez 2-3 de vos favoris côte à côte, puis réservez une visite physique — c\'est la prochaine étape vers la décision.');
    } else {
      lines.push('Conseil : ajoutez des programmes à vos favoris (swipe à droite) ou demandez-moi une recommandation adaptée à votre usage.');
    }
  }
  return lines.join('\n\n');
}

/* ---------- Entretien guidé « Aide-moi à choisir » ---------- */
const INTERVIEW_STEPS = [
  { key: 'city', q: 'Pour affiner, dans quelle ville cherchez-vous ?', opts: () => CITIES.slice(0, 5) },
  { key: 'budget', q: 'Quel est votre budget total (en DH ou en millions, ex : 1,2 million) ?', opts: ['1 million DH', '1,5 million DH', '2 millions DH'] },
  { key: 'bedrooms', q: 'Combien de chambres vous faut-il ?', opts: ['2 chambres', '3 chambres', '4 chambres'] },
];

function interviewStep(userId) {
  const s = parseInt(getPrefs(userId).interview, 10);
  return isNaN(s) ? -1 : s;
}

function finishInterview(userId) {
  db.prepare('DELETE FROM ai_user_prefs WHERE user_id = ? AND key = ?').run(userId, 'interview');
}

function nextInterviewQuestion(userId) {
  const u = db.prepare('SELECT budget, city_pref FROM users WHERE id = ?').get(userId) || {};
  const prefs = getPrefs(userId);
  for (let i = 0; i < INTERVIEW_STEPS.length; i++) {
    const st = INTERVIEW_STEPS[i];
    if (st.key === 'city' && (prefs.city || u.city_pref)) continue;
    if (st.key === 'budget' && (prefs.budget || u.budget)) continue;
    if (st.key === 'bedrooms' && prefs.bedrooms) continue;
    setPref(userId, 'interview', String(i));
    const opts = typeof st.opts === 'function' ? st.opts() : st.opts;
    return { question: st.q, actions: opts.map((o) => ({ label: o, send: o })) };
  }
  finishInterview(userId);
  return null;
}

function captureInterviewAnswer(message, userId) {
  const step = interviewStep(userId);
  if (step < 0) return false;
  const st = INTERVIEW_STEPS[step];
  const t = normalize(message);
  if (st.key === 'city') {
    const c = CITIES.find((x) => t.includes(normalize(x)));
    if (!c) return false;
    setPref(userId, 'city', c);
  } else if (st.key === 'budget') {
    const b = parseBudget(t);
    if (!b) return false;
    setPref(userId, 'budget', String(b));
  } else if (st.key === 'bedrooms') {
    const b = parseBedrooms(t);
    if (!b) return false;
    setPref(userId, 'bedrooms', String(b));
  }
  return true;
}

function isInterviewStart(message) {
  const t = normalize(message);
  return /aide-moi a choisir|aide moi a choisir|aider moi a choisir|m aide a choisir|choisir pour moi|trouve moi un bien|trouve-moi un bien|guide moi/.test(t);
}

function startInterview(userId) {
  setPref(userId, 'interview', '0');
}

function isCommandLike(message) {
  const t = normalize(message);
  return ['recommand', 'conseille', 'suggere', 'propose moi', 'propose-moi', 'mes favoris', 'mon achat', 'mon dossier',
    'ou en suis', 'mon projet', 'accompagne', 'prochaine etape', 'mes infos', 'mon profil', 'mon compte', 'qui suis',
    'combien de favoris', 'aide', 'help', 'que peux tu', 'merci', 'au revoir', 'bonjour', 'salut'].some((w) => t.includes(w));
}

/* ---------- Prompt système pour le LLM (si activé) ---------- */
function buildSystemPrompt(user) {
  const kb = KNOWLEDGE.map((k) => '- ' + k.kws.slice(0, 3).join(', ') + ' → ' + k.a).join('\n');
  return 'Tu es l\'agent IA officiel de DariMax, plateforme marocaine d\'achat de biens immobiliers neufs (VEFA). ' +
    'Réponds en français, de façon concise (max ~150 mots), claire et chaleureuse. ' +
    'Contexte utilisateur : ' + buildContext(user) + '. ' +
    'Règles : n\'invente jamais de chiffres réglementaires ; si tu hésites, oriente vers le support humain. ' +
    'Voici la base de connaissance interne DariMax à utiliser en priorité :\n' + kb;
}

/* ---------- Routes ---------- */
router.post('/ai/chat', requireAuth, async (req, res) => {
  const { message } = req.body || {};
  if (!message) return res.status(400).json({ error: 'message requis' });

  const agentReply = pendingAgentReply(req.user.id);
  let answer = null;
  let actions = [];

  /* --- Acheteur : entretien guidé « aide-moi à choisir » --- */
  if (req.user.role === 'buyer') {
    if (isInterviewStart(message)) {
      startInterview(req.user.id);
      const q = nextInterviewQuestion(req.user.id);
      if (q) { answer = q.question; actions = q.actions; }
    } else if (interviewStep(req.user.id) >= 0 && !isCommandLike(message)) {
      const captured = captureInterviewAnswer(message, req.user.id);
      const q = nextInterviewQuestion(req.user.id);
      if (q) {
        answer = (captured ? 'Parfait ✅ ' : 'Je n\'ai pas bien compris 🙈 ') + q.question;
        actions = q.actions;
      } else {
        const recs = recommendForUser(req.user.id);
        answer = recs
          ? recAnswer(recs)
          : "Merci ! À partir de ce que vous m'avez dit, j'ai affiné votre profil. Dites-moi « recommande-moi » pour voir les biens qui vous correspondent.";
        actions = recs ? recActions(recs) : [{ label: '🎯 Recommande-moi', send: 'Que me recommandes-tu ?' }];
      }
    }
  }

  if (!answer) {
    extractPrefs(message, req.user.id);
    const cmd = handleCommand(message, req.user);
    if (cmd) {
      answer = cmd.answer;
      actions = cmd.actions;
    } else {
    const system = buildSystemPrompt(req.user);
    const llm = await callLLM(system, message);
    if (llm) {
      answer = llm;
      const hint = handleCommand(message, req.user);
      if (hint) actions = hint.actions;
    } else {
      const kb = findAnswer(message);
      if (kb) {
        answer = kb;
        const hint = handleCommand(message, req.user);
        if (hint) actions = hint.actions;
      } else {
        const manual = findManual(message);
        if (manual) {
          answer = manual.content;
          actions = roleActions(req.user);
        } else {
          const docs = searchDocs(message);
          if (docs.length) {
            answer = 'D\'après les documents du projet DariMax :\n\n« ' + excerpt(docs[0].content) + ' »\n\n📄 Source : ' + docs[0].title;
            if (docs.length > 1) answer += '\nVoir aussi : ' + docs[1].title;
            if (docs[0].manual) answer += '\n(Réponse automatique validée par l\'équipe DariMax)';
            actions = roleActions(req.user);
          } else if (req.user.role === 'admin') {
            answer = "Je n'ai pas de réponse documentée sur ce point. En tant qu'administrateur, vous pouvez l'ajouter vous-même aux réponses automatiques de la console IA (#/admin/ai) : elle sera ensuite fournie à tous les utilisateurs qui posent cette question.";
            actions = [{ label: '🕵️ Console IA', href: '#/admin/ai' }, ...roleActions(req.user)];
          } else {
            escalate(req.user, message);
            answer = "Je n'ai pas de réponse fiable sur ce point précis. 🕵️ Attendez, je connecte un agent DariMax qui vous répondra : votre question vient d'être transmise à notre équipe, et vous serez notifié ici dès que la réponse sera prête.";
            actions = [{ label: '💬 Mes messages', href: '#/messages' }];
          }
        }
      }
    }
  }
  }

  if (agentReply) {
    answer = '✅ Réponse de l\'agent DariMax à votre question « ' + agentReply.question + ' » :\n' + agentReply.reply + (answer ? '\n\n' + answer : '');
  }

  res.json({
    answer,
    actions,
    agentReply: !!agentReply,
    engine: AI_KEY ? 'llm' : 'offline',
    disclaimer: 'Réponse générée par l\'assistant DariMax à titre informatif. Elle ne constitue ni conseil juridique ni conseil financier.',
  });
});

/* Top 3 recommandations personnalisées pour la page Découvrir */
router.post('/ai/recommend', requireAuth, (req, res) => {
  if (req.user.role !== 'buyer') return res.status(403).json({ error: 'Recommandations réservées aux acheteurs' });
  const recs = recommendForUser(req.user.id, 3);
  res.json({
    recommendations: recs ? recs.map((r) => ({
      id: r.p.id,
      name: r.p.name,
      city: r.p.city,
      district: r.p.district,
      price_from: r.p.price_from,
      verified: !!r.p.verified,
      status: r.p.status,
      progress: r.p.progress,
      reason: (r.reasons[0] || 'correspond à votre profil'),
    })) : [],
  });
});

router.post('/ai/feedback', requireAuth, (req, res) => {
  const { question, answer, vote } = req.body || {};
  if (vote !== 'up' && vote !== 'down') return res.status(400).json({ error: 'vote requis (up|down)' });
  db.prepare('INSERT INTO ai_feedback (user_id, question, answer, vote) VALUES (?,?,?,?)')
    .run(req.user.id, String(question || ''), String(answer || ''), vote);
  res.json({ ok: true });
});

router.post('/ai/signals', requireAuth, (req, res) => {
  const { type, value } = req.body || {};
  if (!type || !value) return res.status(400).json({ error: 'type et value requis' });
  db.prepare('INSERT INTO ai_signals (user_id, type, value) VALUES (?,?,?)')
    .run(req.user.id, String(type).slice(0, 50), String(value).slice(0, 200));
  res.json({ ok: true });
});

module.exports = router;
module.exports.refreshKnowledge = refreshKnowledge;
