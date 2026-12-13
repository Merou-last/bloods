const mongoose = require('mongoose');
const log = require('../core/logger');

async function connectDb(uri) {
  mongoose.set('strictQuery', true);
  mongoose.connection.on('error', (e) => log.error('MongoDB error:', e.message));
  mongoose.connection.on('disconnected', () => log.warn('MongoDB disconnected (driver will retry).'));
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  const models = require('../models');
  // Build indexes up front: the unique partial index on DutySession is what prevents double sessions.
  await Promise.all(Object.values(models).filter((m) => typeof m.init === 'function').map((m) => m.init()));
  // TempVoice's unique index changed (one room per owner PER KIND): drop the old one safely.
  await models.TempVoice.syncIndexes().catch((e) => log.warn(`TempVoice.syncIndexes: ${e.message}`));
  log.info('MongoDB connected, indexes ready.');
}
module.exports = { connectDb };
