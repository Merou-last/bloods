const { Panel } = require('../models');
const { ensurePanel } = require('../core/panels');
const log = require('../core/logger');

/** If a panel message is deleted, post it again. */
module.exports = async (message) => {
  if (!message.guildId) return;
  const doc = await Panel.findOne({ guildId: message.guildId, messageId: message.id }).lean();
  if (!doc) return;
  const guild = message.client.guilds.cache.get(message.guildId);
  if (!guild) return;
  await Panel.deleteOne({ _id: doc._id });
  await ensurePanel(guild, doc.key).catch((e) => log.warn(`recreate panel ${doc.key}: ${e.message}`));
  log.info(`Panel "${doc.key}" recreated in guild ${message.guildId}`);
};
