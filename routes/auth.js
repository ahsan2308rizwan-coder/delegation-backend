const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { db } = require('../database/db');
const { sendVerificationCode } = require('../utils/email');
const { authenticate } = require('../middleware/auth');

function generateCode() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

// Send verification code for registration
router.post('/send-verification', async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: 'Email required' });

  const existing = db.prepare('SELECT id FROM users WHERE email = ? AND is_verified = 1').get(email);
  if (existing) return res.status(400).json({ error: 'Email already registered' });

  const code = generateCode();
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  db.prepare('DELETE FROM verification_codes WHERE email = ? AND purpose = ?').run(email, 'registration');
  db.prepare('INSERT INTO verification_codes (id, email, code, purpose, expires_at) VALUES (?, ?, ?, ?, ?)')
    .run(uuidv4(), email, code, 'registration', expiresAt);

  try {
    await sendVerificationCode(email, code, 'registration');
    res.json({ message: 'Verification code sent' });
  } catch (err) {
    console.error('Email error:', err);
    res.status(500).json({ error: 'Failed to send email. Check email configuration.' });
  }
});

// Register
router.post('/register', async (req, res) => {
  const { email, full_name, delegation_number, delegate_number, school_id, password, code } = req.body;

  if (!email || !full_name || !delegation_number || !delegate_number || !school_id || !password || !code) {
    return res.status(400).json({ error: 'All fields required' });
  }

  // Verify code
  const vc = db.prepare(
    'SELECT * FROM verification_codes WHERE email = ? AND code = ? AND purpose = ? AND expires_at > ?'
  ).get(email, code, 'registration', new Date().toISOString());

  if (!vc) return res.status(400).json({ error: 'Invalid or expired verification code' });

  // Check if this is the very first user (becomes admin)
  const userCount = db.prepare('SELECT COUNT(*) as count FROM users').get().count;
  const isFirstUser = userCount === 0;

  if (!isFirstUser) {
    // Verify delegation and delegate number against admin-added members
    const member = db.prepare(
      'SELECT * FROM delegation_members WHERE delegation_number = ? AND delegate_number = ?'
    ).get(delegation_number, delegate_number);

    if (!member) {
      return res.status(400).json({
        error: 'Delegation number and delegate number not found. Please contact admin.'
      });
    }

    // Check max 4 delegates per delegation
    const memberCount = db.prepare(
      'SELECT COUNT(*) as count FROM users WHERE delegation_number = ? AND is_verified = 1'
    ).get(delegation_number).count;

    if (memberCount >= 4) {
      return res.status(400).json({ error: 'Delegation is full (maximum 4 delegates)' });
    }

    // Check delegate number not already registered
    const delegateExists = db.prepare(
      'SELECT id FROM users WHERE delegation_number = ? AND delegate_number = ? AND is_verified = 1'
    ).get(delegation_number, delegate_number);

    if (delegateExists) {
      return res.status(400).json({ error: 'This delegate number is already registered' });
    }
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const userId = uuidv4();
  const role = isFirstUser ? 'admin' : 'delegate';

  db.prepare(`
    INSERT INTO users (id, email, full_name, delegation_number, delegate_number, school_id, password_hash, role, is_verified)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  `).run(userId, email, full_name, delegation_number, delegate_number, school_id, passwordHash, role);

  db.prepare('DELETE FROM verification_codes WHERE email = ?').run(email);

  const token = jwt.sign({ id: userId, role }, process.env.JWT_SECRET, { expiresIn: '24h' });

  res.json({
    token,
    user: { id: userId, email, full_name, delegation_number, delegate_number, school_id, role }
  });
});

// Login
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });

  const user = db.prepare('SELECT * FROM users WHERE email = ? AND is_verified = 1').get(email);
  if (!user) return res.status(400).json({ error: 'Invalid email or password' });

  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) return res.status(400).json({ error: 'Invalid email or password' });

  const token = jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '24h' });

  res.json({
    token,
    user: {
      id: user.id, email: user.email, full_name: user.full_name,
      delegation_number: user.delegation_number, delegate_number: user.delegate_number,
      school_id: user.school_id, role: user.role, profile_picture: user.profile_picture
    }
  });
});

// Send password change code
router.post('/send-password-change-code', authenticate, async (req, res) => {
  const { email } = req.user;
  const code = generateCode();
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  db.prepare('DELETE FROM verification_codes WHERE email = ? AND purpose = ?').run(email, 'password_change');
  db.prepare('INSERT INTO verification_codes (id, email, code, purpose, expires_at) VALUES (?, ?, ?, ?, ?)')
    .run(uuidv4(), email, code, 'password_change', expiresAt);

  try {
    await sendVerificationCode(email, code, 'password_change');
    res.json({ message: 'Verification code sent' });
  } catch (err) {
    console.error('Email error:', err);
    res.status(500).json({ error: 'Failed to send email' });
  }
});

// Change password
router.post('/change-password', authenticate, async (req, res) => {
  const { new_password, code } = req.body;
  if (!new_password || !code) return res.status(400).json({ error: 'All fields required' });

  const vc = db.prepare(
    'SELECT * FROM verification_codes WHERE email = ? AND code = ? AND purpose = ? AND expires_at > ?'
  ).get(req.user.email, code, 'password_change', new Date().toISOString());

  if (!vc) return res.status(400).json({ error: 'Invalid or expired verification code' });

  const passwordHash = await bcrypt.hash(new_password, 12);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, req.user.id);
  db.prepare('DELETE FROM verification_codes WHERE email = ?').run(req.user.email);

  res.json({ message: 'Password changed successfully' });
});

module.exports = router;
