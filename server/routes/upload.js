/* ============================================================
   MASKAN — Upload de fichiers (photos de programmes)
   Route dédiée : POST /api/upload
   ============================================================ */
const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { requireAuth, requireRole } = require('../auth');

const router = express.Router();

const UPLOAD_DIR = path.join(__dirname, '..', '..', 'public', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    cb(null, 'proj_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '.upload');
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 6 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /^image\/(jpeg|png|webp|gif)$/.test(file.mimetype);
    if (ok) cb(null, true);
    else cb(new Error('Format non accepté : JPEG, PNG, WEBP ou GIF uniquement.'));
  },
});

/* Vérification réelle du contenu (magic bytes) — le mimetype seul n'est pas fiable */
const MAGIC = [
  { bytes: [0xff, 0xd8, 0xff], ext: '.jpg' },                      // JPEG
  { bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], ext: '.png' }, // PNG
  { bytes: [0x47, 0x49, 0x46, 0x38], ext: '.gif' },                 // GIF
  { bytes: [0x52, 0x49, 0x46, 0x46], ext: '.webp' },                // RIFF… (WEBP vérifié en dessous)
];

function isRealImage(filePath) {
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(12);
  try { fs.readSync(fd, buf, 0, 12, 0); } finally { fs.closeSync(fd); }
  const starts = (arr) => arr.every((b, i) => buf[i] === b);
  if (starts(MAGIC[0].bytes)) return '.jpg';
  if (starts(MAGIC[1].bytes)) return '.png';
  if (starts(MAGIC[2].bytes)) return '.gif';
  if (starts(MAGIC[3].bytes) && buf.slice(8, 12).toString('ascii') === 'WEBP') return '.webp';
  return null;
}

router.post('/upload', requireAuth, requireRole('promoter', 'admin'), (req, res) => {
  upload.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu.' });
    const detected = isRealImage(req.file.path);
    if (!detected) {
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: 'Le fichier envoyé n\'est pas une image valide (JPEG, PNG, WEBP ou GIF).' });
    }
    const finalPath = req.file.path.replace(/\.upload$/, detected);
    fs.renameSync(req.file.path, finalPath);
    res.status(201).json({ url: '/uploads/' + path.basename(finalPath), size: req.file.size });
  });
});

module.exports = router;
