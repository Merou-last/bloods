const { StringSelectMenuBuilder, ActionRowBuilder } = require('discord.js');
const { RadioInfo } = require('../models');
const { getGroups } = require('../core/config');
const { can, assert } = require('../core/permissions');
const { embed } = require('../core/embeds');
const { id } = require('../core/ids');
const { modal } = require('../core/ui');
const { EPH, trunc, ts } = require('../core/util');
const { UserError } = require('../core/errors');
const { radioSpec } = require('../core/structure');
const { ensureChannelSpec } = require('../core/setup');

const guard = (cfg, member) => assert(can(member, cfg, 'radio'), 'Radio information is limited to authorized staff.');

async function publish(i, cfg, member, groupKey) {
  guard(cfg, member);
  const group = getGroups(cfg).find((g) => g.key === groupKey);
  if (!group) throw new UserError('Unknown group.');
  await i.deferReply({ flags: EPH });
  const categoryId = cfg.categories.groups;
  if (!categoryId) throw new UserError('Groups category is missing. Run setup first.');
  const channel = await ensureChannelSpec(i.guild, cfg, categoryId, radioSpec(group));
  const info = await RadioInfo.findOneAndUpdate({ guildId: i.guildId, groupKey }, { $set: {
    frequency: i.fields.getTextInputValue('frequency').trim(), details: i.fields.getTextInputValue('details').trim(), updatedBy: i.user.id,
  } }, { upsert: true, new: true });
  const payload = { embeds: [embed(cfg, {
    title: `📻 ${group.name} - Radio`, fields: [
      { name: 'Frequency / Channel', value: trunc(info.frequency, 200) },
      { name: 'Details', value: trunc(info.details || '-', 1000) }],
    footer: 'Internal - do not share outside the group' })] };
  let msg = info.messageId && info.channelId === channel.id ? await channel.messages.fetch(info.messageId).catch(() => null) : null;
  if (msg) await msg.edit(payload); else msg = await channel.send(payload);
  await RadioInfo.updateOne({ _id: info._id }, { $set: { channelId: channel.id, messageId: msg.id } });
  await i.editReply(`✅ Radio info for **${group.name}** published in <#${channel.id}>.`);
}

exports.handle = async (i, action, args, { cfg, member }) => {
  if (action === 'pub') {
    guard(cfg, member);
    const menu = new StringSelectMenuBuilder().setCustomId(id('radio', 'grp')).setPlaceholder('Select a group')
      .addOptions(getGroups(cfg).slice(0, 25).map((g) => ({ label: trunc(g.name, 100), value: g.key })));
    return i.reply({ content: 'Which group?', components: [new ActionRowBuilder().addComponents(menu)], flags: EPH });
  }
  if (action === 'grp') {
    guard(cfg, member);
    const key = i.values[0];
    const cur = await RadioInfo.findOne({ guildId: i.guildId, groupKey: key }).lean();
    return i.showModal(modal(id('radio', 'm', key), 'Radio information', [
      { id: 'frequency', label: 'Frequency / channel', max: 100, value: cur?.frequency },
      { id: 'details', label: 'Details / rules of use', long: true, required: false, max: 900, value: cur?.details }]));
  }
  if (action === 'm') return publish(i, cfg, member, args[0]);
};
