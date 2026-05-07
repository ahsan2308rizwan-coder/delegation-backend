const express = require('express');
const router = express.Router();
const { db } = require('../database/db');
const { authenticate } = require('../middleware/auth');

// Get chat history for a delegation
router.get('/:delegationNumber', authenticate, (req, res) => {
  const { delegationNumber } = req.params;

  // Delegates can only access their own delegation's chat
  if (req.user.role !== 'admin' && req.user.delegation_number !== delegationNumber) {
    return res.status(403).json({ error: 'Access denied' });
  }

  const messages = db.prepare(
    'SELECT * FROM group_messages WHERE delegation_number = ? ORDER BY created_at ASC'
  ).all(delegationNumber);

  res.json(messages);
});

module.exports = router;
