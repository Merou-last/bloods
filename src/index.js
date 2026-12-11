require('dotenv').config();
const http = require('http');
const { Client, GatewayIntentBits, Partials } = require('discord.js');
const mongoose = require('mongoose');
const log = require('./core/logger');
const { connectDb } = require('./db/connect');

const { DISCORD_TOKEN, MONGODB_URI } = process.env;
if (!DISCORD_TOKEN || !MONGODB_URI) {
  log.error('DISCORD_TOKEN and MONGODB_URI must be set (see .env.example).');
  process.exit(1);
}

// Render "Web Service" needs an open port: tiny health endpoint (also usable for uptime pings).
http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('ok'); })
  .listen(process.env.PORT || 3000, () => log.info(`Health endpoint on port ${process.env.PORT || 3000}`));

const client = new Client({
  // GuildMembers is a PRIVILEGED intent - enable "Server Members Intent" in the Developer Portal.
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMessages],
  partials: [Partials.Message, Partials.Channel],
});

process.on('unhandledRejection', (e) => log.error('Unhandled rejection:', e));
process.on('uncaughtException', (e) => log.error('Uncaught exception:', e));
const shutdown = async () => { log.info('Shutting down…'); try { await client.destroy(); await mongoose.disconnect(); } finally { process.exit(0); } };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

(async () => {
  try {
    await connectDb(MONGODB_URI);
    require('./events')(client);
    await client.login(DISCORD_TOKEN);
  } catch (e) {
    log.error('Startup failed:', e);
    process.exit(1);
  }
})();
