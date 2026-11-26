require('dotenv').config();
const express = require('express');
const path = require('path');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;

app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, '../frontend')));

// Health check
app.get('/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString(), version: '9.1' }));
app.get('/ping', (req, res) => res.send('pong'));

// API routes
app.use('/api/predict',    require('./routes/predict'));
app.use('/api/topics',     require('./routes/topics'));
app.use('/api/auth',       require('./routes/auth'));
app.use('/api/notify',     require('./routes/notify'));
app.use('/api/chat',       require('./routes/chat'));
app.use('/api/email',      require('./routes/email'));
app.use('/api/studygroup', require('./routes/studygroup'));

// Unknown API paths get JSON, not the HTML page (otherwise res.json() calls in the UI fail)
app.use('/api', (req, res) => res.status(404).json({ error: 'API route not found.' }));

// Serve the frontend for every other path (single-page fallback)
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

module.exports = app;

// Run a local server only when started directly (`npm start`). On Vercel, api/index.js uses the app.
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`\n🚀 NeuralPrep running at http://localhost:${PORT}`);
    console.log(`❤️  Health: http://localhost:${PORT}/health\n`);
  });
}
