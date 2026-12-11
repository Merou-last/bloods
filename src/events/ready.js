const log = require('../core/logger');
const { bootstrapGuild } = require('../core/bootstrap');
const voice = require('../modules/voiceRooms');

module.exports = async (client) => {
  log.info(`Logged in as ${client.user.tag} - ${client.guilds.cache.size} server(s).`);
  client.user.setPresence({ activities: [{ name: 'Bloods' }], status: 'online' });
  for (const guild of client.guilds.cache.values()) {
    await bootstrapGuild(guild).catch((e) => log.error(`bootstrap ${guild.id}: ${e.message}`));
  }
  setInterval(() => {
    client.guilds.cache.forEach((g) => voice.sweep(g).catch((e) => log.warn(`sweep ${g.id}: ${e.message}`)));
  }, 5 * 60 * 1000).unref();
};
