const { Events } = require('discord.js');
const log = require('../core/logger');

const wrap = (name, fn) => (...a) => Promise.resolve(fn(...a)).catch((e) => log.error(`event ${name}:`, e));

module.exports = (client) => {
  client.once(Events.ClientReady, wrap('ready', require('./ready')));
  client.on(Events.GuildCreate, wrap('guildCreate', require('./guildCreate')));
  client.on(Events.InteractionCreate, wrap('interactionCreate', require('./interactionCreate')));
  client.on(Events.GuildMemberAdd, wrap('guildMemberAdd', require('./guildMemberAdd')));
  client.on(Events.GuildMemberRemove, wrap('guildMemberRemove', require('./guildMemberRemove')));
  client.on(Events.VoiceStateUpdate, require('./voiceStateUpdate'));
  client.on(Events.MessageDelete, wrap('messageDelete', require('./messageDelete')));
  client.on(Events.ChannelDelete, wrap('channelDelete', require('./channelDelete')));
  client.on(Events.Error, (e) => log.error('Discord client error:', e));
  client.on(Events.Warn, (m) => log.warn(m));
};
