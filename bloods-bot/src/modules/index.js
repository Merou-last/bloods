const modules = {
  duty: require('./duty'), req: require('./roleRequests'), tk: require('./tickets'), abs: require('./absence'),
  ops: require('./operations'), pun: require('./punishments'), radio: require('./radio'),
  vc: require('./voiceRooms'), set: require('./settings'), mu: require('./music'),
};
const { getConfig } = require('../core/config');

/** Routes every button / select / modal by its stable custom id: bl:<module>:<action>:<args...> */
module.exports = async function route(interaction) {
  if (!interaction.customId || !interaction.customId.startsWith('bl:')) return;
  if (!interaction.inGuild() || !interaction.guild) return;
  const [, mod, action, ...args] = interaction.customId.split(':');
  const handler = modules[mod];
  if (!handler || !handler.handle) return;
  const cfg = await getConfig(interaction.guildId);
  const member = interaction.member?.roles?.cache ? interaction.member : await interaction.guild.members.fetch(interaction.user.id);
  await handler.handle(interaction, action, args, { cfg, member });
};
