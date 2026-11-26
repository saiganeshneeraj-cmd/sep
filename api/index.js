// Vercel serverless entry point. vercel.json sends every request here; the Express app handles
// the pages (frontend/) and the API (backend/routes/).
module.exports = require('../backend/server');
