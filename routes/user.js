const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { db } = require('../database/db');
const { authenticate } = require('../middleware/auth');

const storage = multer.diskStorage({
  destination: path.join(__dirname, '../uploads/profiles'),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${uuidv4()}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Only images allowed'));
  }
});

// Get current user profile
router.get('/profile', authenticate, (req, res) => {
  const user = db.prepare(
    'SELECT id, email, full_name, delegation_number, delegate_number, school_id, role, profile_picture, created_at FROM users WHERE id = ?'
  ).get(req.user.id);
  res.json(user);
});

// Upload profile picture
router.post('/avatar', authenticate, upload.single('avatar'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  const picPath = `/uploads/profiles/${req.file.filename}`;
  db.prepare('UPDATE users SET profile_picture = ? WHERE id = ?').run(picPath, req.user.id);

  res.json({ profile_picture: picPath });
});

// Update school ID
router.put('/school-id', authenticate, (req, res) => {
  const { school_id } = req.body;
  if (!school_id) return res.status(400).json({ error: 'School ID required' });

  db.prepare('UPDATE users SET school_id = ? WHERE id = ?').run(school_id, req.user.id);
  res.json({ message: 'School ID updated' });
});

module.exports = router;
