/* ============================================================
   MASKAN — Ingestion des documents du projet dans la base de
   connaissance de l'agent IA (table ai_knowledge).
   Sources : PDF (PRD exécutif), guide d'entretiens experts (.md),
   deck de cadrage (slides PPTX + notes), workflows (mermaid),
   prototype HTML.
   Usage : node server/ingest-docs.js  (idempotent)
   ============================================================ */

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const db = require('./db');

const PROJECT_DIR = path.join(__dirname, '..', '..'); // …/projet-rayan
const SWIFT = path.join(__dirname, 'pdftext.swift');

function extractTextFile(p) { return fs.readFileSync(p, 'utf8'); }

function stripHtml(h) {
  return h
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pptxSlideTexts(extractedDir) {
  const out = [];
  const slidesDir = path.join(extractedDir, 'ppt', 'slides');
  const notesDir = path.join(extractedDir, 'ppt', 'notesSlides');
  const grab = (dir, tag) => {
    if (!fs.existsSync(dir)) return;
    fs.readdirSync(dir)
      .filter((f) => f.endsWith('.xml'))
      .sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10))
      .forEach((f) => {
        const xml = fs.readFileSync(path.join(dir, f), 'utf8');
        const texts = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => m[1].trim()).filter(Boolean);
        if (texts.length) out.push({ slide: (tag ? tag + ' ' : '') + f.replace(/\.xml$/, ''), text: texts.join('\n') });
      });
  };
  grab(slidesDir, 'Slide');
  grab(notesDir, 'Notes');
  return out;
}

function pdfText(p) {
  return execFileSync('swift', [SWIFT, p], { maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' });
}

function readZipTextFiles(zipPath, filterRe) {
  const script = `
import zipfile, sys, re
z = zipfile.ZipFile(sys.argv[1])
pat = re.compile(sys.argv[2])
for n in z.namelist():
    if pat.search(n) and not n.endswith('/'):
        print('=====' + n + '=====')
        try:
            print(z.read(n).decode('utf-8', 'replace'))
        except Exception as e:
            print('[illisible]', e)
`;
  const py = path.join(os.tmpdir(), 'maskan-unzip-' + Date.now() + '.py');
  fs.writeFileSync(py, script);
  try {
    return execFileSync('python3', [py, zipPath, filterRe], { maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' });
  } finally {
    fs.rmSync(py, { force: true });
  }
}

function chunkParagraphs(text, target = 650) {
  const lines = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const chunks = [];
  let cur = '';
  for (const line of lines) {
    if (!cur) { cur = line; continue; }
    if (cur.length + line.length > target) { chunks.push(cur); cur = line; }
    else cur += ' ' + line;
  }
  if (cur) chunks.push(cur);
  const out = [];
  for (const c of chunks) {
    if (c.length <= target * 1.4) { out.push(c); continue; }
    let i = 0;
    while (i < c.length) {
      let end = i + target;
      if (end < c.length) { const cut = c.lastIndexOf('. ', end); if (cut > i + target * 0.6) end = cut + 1; }
      out.push(c.slice(i, end).trim()); i = end;
    }
  }
  return out.filter(Boolean);
}

function ingest() {
  db.prepare("DELETE FROM ai_knowledge WHERE source LIKE 'fichier:%'").run();
  const ins = db.prepare('INSERT INTO ai_knowledge (source, title, content) VALUES (?,?,?)');
  let total = 0;

  const add = (source, title, content) => {
    for (const chunk of chunkParagraphs(content)) {
      ins.run('fichier:' + source, title, chunk);
      total++;
    }
  };

  /* 1) Résumé exécutif / PRD (PDF) */
  const prd = path.join(PROJECT_DIR, 'Resume_executif.pdf');
  if (fs.existsSync(prd)) {
    console.log('Extraction PDF :', prd);
    add('Resume_executif.pdf', 'Résumé exécutif DariMax (PRD)', pdfText(prd));
  }

  /* 2) Guide d'entretiens experts (.md) */
  const md = path.join(PROJECT_DIR, 'maskan-questionnaire-experts (1).md');
  if (fs.existsSync(md)) {
    console.log('Extraction MD :', md);
    add('maskan-questionnaire-experts.md', "Guide d'entretiens experts — cartographie workflows & points de friction", extractTextFile(md));
  }

  /* 3) Deck de cadrage (slides + notes déjà extraits) */
  const ext = path.join(PROJECT_DIR, 'extracted', 'pptx');
  if (fs.existsSync(path.join(ext, 'ppt'))) {
    console.log('Extraction PPTX (slides + notes)');
    for (const s of pptxSlideTexts(ext)) {
      add('maskan-cadrage-atelier.pptx', 'Cadrage atelier — ' + s.slide, s.text);
    }
  }

  /* 4) Workflows (mermaid) depuis les archives */
  const zips = ['files (2).zip', 'files (5).zip', 'files (6).zip'];
  const seen = new Set();
  for (const z of zips) {
    const zp = path.join(PROJECT_DIR, z);
    if (!fs.existsSync(zp)) continue;
    const out = readZipTextFiles(zp, '\.mermaid$');
    const blocks = out.split(/=====([^=]+)=====/);
    for (let i = 1; i < blocks.length; i += 2) {
      const name = blocks[i].trim();
      if (seen.has(name)) continue;
      seen.add(name);
      console.log('Extraction mermaid :', name);
      add('workflows/' + name, 'Workflow Maskan — ' + name, blocks[i + 1]);
    }
  }

  /* 5) Prototype HTML (parcours acheteur / vendeur) */
  const proto = path.join(PROJECT_DIR, 'prototype');
  if (fs.existsSync(proto)) {
    const walk = (dir) => {
      for (const f of fs.readdirSync(dir)) {
        const p = path.join(dir, f);
        if (fs.statSync(p).isDirectory()) walk(p);
        else if (f.endsWith('.html')) {
          console.log('Extraction HTML :', path.relative(PROJECT_DIR, p));
          add(path.relative(PROJECT_DIR, p), 'Prototype — ' + f.replace(/\.html$/, ''), stripHtml(extractTextFile(p)));
        }
      }
    };
    walk(proto);
  }

  const manual = db.prepare('SELECT COUNT(*) AS c FROM ai_knowledge WHERE manual = 1').get().c;
  console.log(`\nTerminé : ${total} extrait(s) de documents + ${manual} réponse(s) automatique(s) manuelle(s).`);
}

ingest();
