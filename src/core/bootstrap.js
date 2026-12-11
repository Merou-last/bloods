const log = require('./logger');
const { getConfig } = require('./config');
const { PANEL_KEYS, ensurePanel } = require('./panels');
const { ensureSetupChannel, missingPerms } = require('./setup');
const voice = require('../modules/voiceRooms');

/** Runs on start / when the bot joins a server. Safe to repeat. */
async function bootstrapGuild(guild) {
  const missing = missingPerms(guild);
  if (missing.length) log.warn(`Guild ${guild.id}: bot is missing permissions: ${missing.join(', ')}`);
  try { await guild.channels.fetch(); await guild.roles.fetch(); } catch (e) { log.warn(`fetch failed in ${guild.id}: ${e.message}`); }
  try { await ensureSetupChannel(guild); } catch (e) { log.error(`Guild ${guild.id}: setup channel failed: ${e.message}`); }
  const cfg = await getConfig(guild.id);
  if (cfg.setupDone) {
    for (const key of PANEL_KEYS) {
      await ensurePanel(guild, key).catch((e) => log.warn(`Guild ${guild.id}: panel ${key}: ${e.message}`));
    }
  }
  await voice.sweep(guild).catch((e) => log.warn(`voice sweep: ${e.message}`));
}
module.exports = { bootstrapGuild };
