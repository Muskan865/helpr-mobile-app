require('dotenv').config({ quiet: true });

const { secret } = require('./middleware/auth');
const { pool } = require('./config/db');
const app = require('./app');

secret(); // refuse to start without a usable JWT_SECRET

pool.query('SELECT 1')
  .then(() => console.log('Connected to DB ✅'))
  .catch((err) => console.log('DB Connection Failed ❌', err.message));

const PORT = process.env.PORT || 3000;

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on port ${PORT}`);
});
