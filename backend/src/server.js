const http = require('http');
require('dotenv').config({ path: '../.env', override: true });
require('dotenv').config({ override: true });

const { validateEnv } = require('./config/env');
const { logger } = require('./utils/logger');

try {
  validateEnv(process.env);
} catch (envErr) {
  logger.fatal({ err: envErr.message }, 'Startup environment validation failed');
  process.exit(1);
}

const connectDB = require('./config/db');
const createApp = require('./app');
const { initSocket } = require('./utils/socket');

const app = createApp();
const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    const conn = await connectDB();
    logger.info({ db: conn.connection.name }, 'MongoDB connected');

    const server = http.createServer(app);
    const io = initSocket(server);
    app.set('io', io);

    server.listen(PORT, '0.0.0.0', () => {
      logger.info({ port: PORT }, 'SPY Salon Enterprise REST API & Realtime Server running');
    });
  } catch (err) {
    logger.fatal({ err: err.message }, 'Server failed to start');
    process.exit(1);
  }
};

startServer();
