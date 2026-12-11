const log = require('./logger');

/** Send a message to a configured log channel (by config channel key). Never throws. */
async function sendLog(guild, cfg, key, payload) {
  const ch = guild.channels.cache.get(cfg.channels?.[key]);
  if (!ch) return null;
  try {
    return await ch.send({ allowedMentions: { parse: [] }, ...payload });
  } catch (e) {
    log.warn(`sendLog(${key}) failed in guild ${guild.id}: ${e.message}`);
    return null;
  }
}
module.exports = { sendLog };
