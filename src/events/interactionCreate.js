const route = require('../modules');
const { UserError } = require('../core/errors');
const { EPH } = require('../core/util');
const log = require('../core/logger');

async function respond(i, text) {
  const payload = { content: `❌ ${text}`, flags: EPH };
  try {
    if (i.deferred || i.replied) await i.followUp(payload);
    else await i.reply(payload);
  } catch (e) { log.warn(`could not answer interaction: ${e.message}`); }
}

module.exports = async (interaction) => {
  if (!(interaction.isButton() || interaction.isAnySelectMenu() || interaction.isModalSubmit())) return;
  try {
    await route(interaction);
  } catch (e) {
    if (e instanceof UserError) return respond(interaction, e.message);
    log.error(`interaction ${interaction.customId} failed:`, e);
    return respond(interaction, 'Something went wrong. Please try again, or contact staff if it keeps happening.');
  }
};
