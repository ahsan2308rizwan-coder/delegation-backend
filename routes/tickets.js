const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const { db } = require('../database/db');
const { authenticate } = require('../middleware/auth');

function generateTicketNumber() {
  const count = db.prepare('SELECT COUNT(*) as count FROM support_tickets').get().count;
  return `TKT-${String(count + 1).padStart(4, '0')}`;
}

// Create support ticket (delegate)
router.post('/', authenticate, (req, res) => {
  const { full_name, delegation_number, query_text } = req.body;
  if (!full_name || !delegation_number || !query_text) {
    return res.status(400).json({ error: 'All fields required' });
  }

  const wordCount = query_text.trim().split(/\s+/).filter(w => w).length;
  if (wordCount > 250) {
    return res.status(400).json({ error: 'Query must be 250 words or less' });
  }

  const id = uuidv4();
  const ticketNumber = generateTicketNumber();

  db.prepare(`
    INSERT INTO support_tickets (id, ticket_number, delegation_number, delegate_name, delegate_id, query_text)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, ticketNumber, delegation_number, full_name, req.user.id, query_text);

  res.json({ message: 'Support ticket created', ticket_number: ticketNumber });
});

// Get my tickets (delegate)
router.get('/my', authenticate, (req, res) => {
  const tickets = db.prepare(
    'SELECT * FROM support_tickets WHERE delegate_id = ? ORDER BY created_at DESC'
  ).all(req.user.id);

  const result = tickets.map(t => {
    const responses = db.prepare(
      'SELECT * FROM ticket_responses WHERE ticket_id = ? ORDER BY created_at ASC'
    ).all(t.id);
    return { ...t, responses };
  });

  res.json(result);
});

module.exports = router;
