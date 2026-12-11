const log = require('../core/logger');
const { bootstrapGuild } = require('../core/bootstrap');
module.exports = (guild) => bootstrapGuild(guild).catch((e) => log.error(`guildCreate ${guild.id}: ${e.message}`));
