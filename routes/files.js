const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { db } = require('../database/db');
const { authenticate } = require('../middleware/auth');

function makeStorage(subfolder) {
  return multer.diskStorage({
    destination: path.join(__dirname, `../uploads/${subfolder}`),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname);
      cb(null, `${uuidv4()}${ext}`);
    }
  });
}

const businessPlanUpload = multer({
  storage: makeStorage('business_plans'),
  limits: { fileSize: 50 * 1024 * 1024 },
});

const pitchDeckUpload = multer({
  storage: makeStorage('pitch_decks'),
  limits: { fileSize: 100 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const mime = file.mimetype;
    const validPptx =
      ext === '.pptx' ||
      mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    if (validPptx) cb(null, true);
    else cb(new Error('Only .pptx files are allowed for pitch decks'));
  }
});

// Upload business plan
router.post('/business-plan', authenticate, businessPlanUpload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  const { delegation_number } = req.user;

  const existing = db.prepare('SELECT id FROM business_plans WHERE delegation_number = ?').get(delegation_number);
  if (existing) {
    return res.status(400).json({ error: 'Your delegation has already uploaded a business plan. Only one upload is allowed.' });
  }

  const id = uuidv4();
  db.prepare(`
    INSERT INTO business_plans (id, delegation_number, filename, original_filename, uploaded_by, file_size)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, delegation_number, req.file.filename, req.file.originalname, req.user.id, req.file.size);

  res.json({ message: 'Business plan uploaded successfully', filename: req.file.originalname });
});

// Get my delegation's business plan
router.get('/business-plan/my', authenticate, (req, res) => {
  const plan = db.prepare('SELECT * FROM business_plans WHERE delegation_number = ?').get(req.user.delegation_number);
  if (!plan) return res.json(null);
  res.json({
    id: plan.id,
    original_filename: plan.original_filename,
    delegation_number: plan.delegation_number,
    uploaded_at: plan.uploaded_at,
    file_size: plan.file_size
  });
});

// Upload pitch deck
router.post('/pitch-deck', authenticate, pitchDeckUpload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  const { delegation_number } = req.user;

  const existing = db.prepare('SELECT id FROM pitch_decks WHERE delegation_number = ?').get(delegation_number);
  if (existing) {
    return res.status(400).json({ error: 'Your delegation has already uploaded a pitch deck. Only one upload is allowed.' });
  }

  const id = uuidv4();
  db.prepare(`
    INSERT INTO pitch_decks (id, delegation_number, filename, original_filename, uploaded_by, file_size)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, delegation_number, req.file.filename, req.file.originalname, req.user.id, req.file.size);

  res.json({ message: 'Pitch deck uploaded successfully', filename: req.file.originalname });
});

// Get my delegation's pitch deck
router.get('/pitch-deck/my', authenticate, (req, res) => {
  const deck = db.prepare('SELECT * FROM pitch_decks WHERE delegation_number = ?').get(req.user.delegation_number);
  if (!deck) return res.json(null);
  res.json({
    id: deck.id,
    original_filename: deck.original_filename,
    delegation_number: deck.delegation_number,
    uploaded_at: deck.uploaded_at,
    file_size: deck.file_size
  });
});

module.exports = router;
