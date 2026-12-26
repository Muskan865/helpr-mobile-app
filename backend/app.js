const express = require('express');
const cors = require('cors');

const { requireAuth } = require('./middleware/auth');
const { errorHandler } = require('./utils/http');

const authRoutes = require('./routes/authRoutes');
const workerRoutes = require('./routes/workerRoutes');
const chatRoutes = require('./routes/chatRoutes');
const requesterRoutes = require('./routes/requesterRoutes');
const profileRoutes = require('./routes/profileRoutes');
const profileCompletionRoutes = require('./routes/profileCompletionRoutes');

const app = express();

// Render puts one proxy in front of the app; needed for real client IPs.
app.set('trust proxy', 1);

app.get('/', (req, res) => {
  res.status(200).json({
    status: 'ok',
    message: 'Helpr API is running'
  });
});

// Logger middleware
app.use((req, res, next) => {
  console.log(`${req.method} ${req.path}`);
  next();
});

// CORS
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

app.use(express.json());

// Public routes
app.use('/api/auth', authRoutes);

// Everything below needs a valid login token
app.use('/api', requireAuth);
app.use('/api/profile', profileRoutes);
app.use('/api/profile-completion', profileCompletionRoutes);
app.use('/api/worker', workerRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/requester', requesterRoutes);

app.use((req, res) => res.status(404).json({ message: 'Not found' }));
app.use(errorHandler);

module.exports = app;
