const express = require('express');
const router = express.Router();
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { db } = require('../database/db');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { sendTicketResponse } = require('../utils/email');

router.use(authenticate, requireAdmin);

// Dashboard stats
router.get('/stats', (req, res) => {
  const onlineUsers = req.app.get('onlineUsers');
  let delegatesOnline = 0;
  let adminsOnline = 0;
  if (onlineUsers) {
    onlineUsers.forEach(u => {
      if (u.role === 'admin') adminsOnline++;
      else delegatesOnline++;
    });
  }

  const totalRegistered = db.prepare(
    "SELECT COUNT(*) as count FROM users WHERE role = 'delegate'"
  ).get().count;

  // Delegations that have both business plan and pitch deck
  const totalCompleted = db.prepare(`
    SELECT COUNT(*) as count FROM (
      SELECT bp.delegation_number FROM business_plans bp
      INNER JOIN pitch_decks pd ON bp.delegation_number = pd.delegation_number
    )
  `).get().count;

  res.json({ delegatesOnline, adminsOnline, totalRegistered, totalCompleted });
});

// List all business plans
router.get('/business-plans', (req, res) => {
  const plans = db.prepare('SELECT * FROM business_plans ORDER BY uploaded_at DESC').all();
  res.json(plans);
});

// Download business plan
router.get('/download/business-plan/:id', (req, res) => {
  const plan = db.prepare('SELECT * FROM business_plans WHERE id = ?').get(req.params.id);
  if (!plan) return res.status(404).json({ error: 'File not found' });

  const filePath = path.join(__dirname, '../uploads/business_plans', plan.filename);
  res.download(filePath, plan.original_filename);
});

// List all pitch decks
router.get('/pitch-decks', (req, res) => {
  const decks = db.prepare('SELECT * FROM pitch_decks ORDER BY uploaded_at DESC').all();
  res.json(decks);
});

// Download pitch deck
router.get('/download/pitch-deck/:id', (req, res) => {
  const deck = db.prepare('SELECT * FROM pitch_decks WHERE id = ?').get(req.params.id);
  if (!deck) return res.status(404).json({ error: 'File not found' });

  const filePath = path.join(__dirname, '../uploads/pitch_decks', deck.filename);
  res.download(filePath, deck.original_filename);
});

// Get all delegations with members
router.get('/delegations', (req, res) => {
  const delegations = db.prepare(
    'SELECT DISTINCT delegation_number FROM delegation_members ORDER BY delegation_number'
  ).all();

  const result = delegations.map(d => {
    const members = db.prepare(
      'SELECT * FROM delegation_members WHERE delegation_number = ? ORDER BY delegate_number'
    ).all(d.delegation_number);

    const registeredUsers = db.prepare(
      'SELECT id, full_name, delegate_number, role FROM users WHERE delegation_number = ? AND is_verified = 1'
    ).all(d.delegation_number);

    const onlineUsers = req.app.get('onlineUsers');
    const membersWithStatus = registeredUsers.map(u => ({
      ...u,
      status: onlineUsers?.has(u.id) ? 'online' : 'offline'
    }));

    return {
      delegation_number: d.delegation_number,
      member_slots: members,
      registered_users: membersWithStatus
    };
  });

  res.json(result);
});

// Add delegation member
router.post('/delegations', (req, res) => {
  const { delegation_number, delegate_name, delegate_number } = req.body;
  if (!delegation_number || !delegate_name || !delegate_number) {
    return res.status(400).json({ error: 'All fields required' });
  }

  const existing = db.prepare(
    'SELECT id FROM delegation_members WHERE delegation_number = ? AND delegate_number = ?'
  ).get(delegation_number, delegate_number);

  if (existing) {
    return res.status(400).json({ error: 'Delegate number already exists in this delegation' });
  }

  // Check max 4 members per delegation
  const count = db.prepare(
    'SELECT COUNT(*) as count FROM delegation_members WHERE delegation_number = ?'
  ).get(delegation_number).count;

  if (count >= 4) {
    return res.status(400).json({ error: 'Maximum 4 members per delegation' });
  }

  db.prepare(
    'INSERT INTO delegation_members (id, delegation_number, delegate_name, delegate_number) VALUES (?, ?, ?, ?)'
  ).run(uuidv4(), delegation_number, delegate_name, delegate_number);

  res.json({ message: 'Member added successfully' });
});

// Remove delegation member
router.delete('/delegations/:delegationNumber/member/:memberNumber', (req, res) => {
  db.prepare(
    'DELETE FROM delegation_members WHERE delegation_number = ? AND delegate_number = ?'
  ).run(req.params.delegationNumber, req.params.memberNumber);
  res.json({ message: 'Member removed' });
});

// Make delegate an admin
router.put('/delegate/:userId/make-admin', (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.userId);
  if (!user) return res.status(404).json({ error: 'User not found' });

  db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(req.params.userId);

  // Notify via socket if online
  const onlineUsers = req.app.get('onlineUsers');
  const io = req.app.get('io');
  if (onlineUsers?.has(req.params.userId)) {
    const socketInfo = onlineUsers.get(req.params.userId);
    io?.to(socketInfo.socketId).emit('role-changed', { role: 'admin' });
  }

  res.json({ message: `${user.full_name} is now an admin` });
});

// Get all support tickets
router.get('/tickets', (req, res) => {
  const tickets = db.prepare('SELECT * FROM support_tickets ORDER BY created_at DESC').all();

  const result = tickets.map(t => {
    const responses = db.prepare(
      'SELECT * FROM ticket_responses WHERE ticket_id = ? ORDER BY created_at ASC'
    ).all(t.id);
    return { ...t, responses };
  });

  res.json(result);
});

// Respond to support ticket
router.post('/tickets/:ticketId/respond', async (req, res) => {
  const { response_text } = req.body;
  if (!response_text) return res.status(400).json({ error: 'Response text required' });

  const ticket = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(req.params.ticketId);
  if (!ticket) return res.status(404).json({ error: 'Ticket not found' });

  db.prepare(`
    INSERT INTO ticket_responses (id, ticket_id, admin_id, admin_name, response_text)
    VALUES (?, ?, ?, ?, ?)
  `).run(uuidv4(), ticket.id, req.user.id, req.user.full_name, response_text);

  db.prepare("UPDATE support_tickets SET status = 'responded' WHERE id = ?").run(ticket.id);

  // Notify delegate via socket
  const onlineUsers = req.app.get('onlineUsers');
  const io = req.app.get('io');
  if (onlineUsers?.has(ticket.delegate_id)) {
    const socketInfo = onlineUsers.get(ticket.delegate_id);
    io?.to(socketInfo.socketId).emit('ticket-response', {
      ticketId: ticket.id,
      ticketNumber: ticket.ticket_number
    });
  }

  // Send email notification
  try {
    const delegate = db.prepare('SELECT email FROM users WHERE id = ?').get(ticket.delegate_id);
    if (delegate) {
      await sendTicketResponse(delegate.email, ticket.delegate_name, ticket.ticket_number, response_text);
    }
  } catch (err) {
    console.error('Email notification error:', err);
  }

  res.json({ message: 'Response sent' });
});

module.exports = router;
