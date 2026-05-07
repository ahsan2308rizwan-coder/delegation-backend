require('dotenv').config();
const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');
const path = require('path');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { db } = require('./database/db');

const app = express();
const server = http.createServer(app);

const io = socketIo(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/user', require('./routes/user'));
app.use('/api/files', require('./routes/files'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/tickets', require('./routes/tickets'));
app.use('/api/chat', require('./routes/chat'));

// Track online users: userId -> { socketId, role, name, delegationNumber }
const onlineUsers = new Map();
app.set('io', io);
app.set('onlineUsers', onlineUsers);

// Socket.io auth middleware
io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) return next(new Error('Authentication required'));
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    socket.userId = decoded.id;
    socket.userRole = decoded.role;
    next();
  } catch {
    next(new Error('Invalid token'));
  }
});

io.on('connection', (socket) => {
  const user = db.prepare('SELECT id, full_name, role, delegation_number FROM users WHERE id = ?').get(socket.userId);
  if (!user) { socket.disconnect(); return; }

  onlineUsers.set(user.id, {
    socketId: socket.id,
    role: user.role,
    name: user.full_name,
    delegationNumber: user.delegation_number
  });

  io.emit('online-count-update', getOnlineStats());

  // Auto-join delegation chat room
  socket.join(`delegation-${user.delegation_number}`);

  socket.on('send-message', (data) => {
    if (!data.message?.trim()) return;
    if (user.delegation_number !== data.delegationNumber) return;

    const msgId = uuidv4();
    const now = new Date().toISOString();

    db.prepare(
      'INSERT INTO group_messages (id, delegation_number, sender_id, sender_name, message, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(msgId, data.delegationNumber, user.id, user.full_name, data.message.trim(), now);

    io.to(`delegation-${data.delegationNumber}`).emit('new-message', {
      id: msgId,
      delegation_number: data.delegationNumber,
      sender_id: user.id,
      sender_name: user.full_name,
      message: data.message.trim(),
      created_at: now
    });
  });

  socket.on('disconnect', () => {
    onlineUsers.delete(user.id);
    io.emit('online-count-update', getOnlineStats());
  });
});

function getOnlineStats() {
  let delegates = 0, admins = 0;
  onlineUsers.forEach(u => { if (u.role === 'admin') admins++; else delegates++; });
  return { delegates, admins };
}

const PORT = process.env.PORT || 5000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  Delegation App Backend running on port ${PORT}`);
  console.log(`  Local:   http://localhost:${PORT}`);
  console.log(`  Network: http://<your-ip>:${PORT}\n`);
});
