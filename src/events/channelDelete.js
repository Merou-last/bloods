const { Panel, Ticket, TempVoice } = require('../models');

module.exports = async (channel) => {
  if (!channel.guildId) return;
  await Panel.deleteMany({ guildId: channel.guildId, channelId: channel.id });
  await TempVoice.deleteMany({ guildId: channel.guildId, channelId: channel.id });
  await Ticket.updateMany({ channelId: channel.id, status: 'open' }, { $set: { status: 'closed', closedAt: new Date() } });
};
