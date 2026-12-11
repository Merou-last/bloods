const { UserSelectMenuBuilder, ActionRowBuilder } = require('discord.js');
const { Punishment, nextSeq } = require('../models');
const { can, assert } = require('../core/permissions');
const { embed, COLORS } = require('../core/embeds');
const { id } = require('../core/ids');
const { modal } = require('../core/ui');
const { EPH, trunc, ts } = require('../core/util');
const { UserError } = require('../core/errors');
const { sendLog } = require('../core/logchannel');

const guard = (cfg, member) => assert(can(member, cfg, 'punish'), 'Punishment tools are limited to admins.');

const userPicker = (action, text) => ({
  content: text, flags: EPH,
  components: [new ActionRowBuilder().addComponents(new UserSelectMenuBuilder().setCustomId(id('pun', 'us', action)).setPlaceholder('Select a member').setMinValues(1).setMaxValues(1))],
});

const recEmbed = (cfg, r, extra = {}) => embed(cfg, {
  title: `${r.type === 'warn' ? '⚠ Warn' : '💀 RP Death'} #${r.number}${r.status === 'revoked' ? ' (revoked)' : ''}`,
  color: r.status === 'revoked' ? '#7F8C8D' : r.type === 'warn' ? COLORS.warn : COLORS.bad,
  fields: [
    { name: 'Member', value: `<@${r.targetId}>`, inline: true },
    ...(r.characterName ? [{ name: 'Character', value: trunc(r.characterName, 200), inline: true }] : []),
    { name: 'By', value: `<@${r.issuerId}>`, inline: true },
    { name: r.type === 'death' ? 'Cause (in RP)' : 'Reason', value: trunc(r.reason, 1000) },
    ...(r.notes ? [{ name: 'Notes', value: trunc(r.notes, 1000) }] : []),
    { name: 'Date', value: ts(r.createdAt, 'f'), inline: true },
  ], ...extra,
});

async function userSelected(i, cfg, member, type) {
  guard(cfg, member);
  const target = i.users.first();
  if (!target || target.bot) throw new UserError('Select a real member.');
  if (type === 'view') {
    await i.deferUpdate();
    const recs = await Punishment.find({ guildId: i.guildId, targetId: target.id }).sort({ number: -1 }).limit(20).lean();
    const warns = recs.filter((r) => r.type === 'warn' && r.status === 'active').length;
    const lines = recs.map((r) => `**#${r.number}** ${r.type === 'warn' ? '⚠' : '💀'} ${ts(r.createdAt, 'd')} - ${trunc(r.reason, 80)}${r.status === 'revoked' ? ' *(revoked)*' : ''}`);
    return i.editReply({ content: '', components: [], embeds: [embed(cfg, { title: `Record of ${target.tag}`, description: lines.join('\n') || '*No records.*', footer: `Active warns: ${warns}` })] });
  }
  const fields = type === 'warn'
    ? [{ id: 'reason', label: 'Reason (rule broken)', long: true, max: 800 }, { id: 'notes', label: 'Notes (optional)', long: true, required: false, max: 500 }]
    : [{ id: 'character', label: 'Character name', max: 80 }, { id: 'reason', label: 'Cause of death (inside the RP)', long: true, max: 800 }, { id: 'notes', label: 'Notes (optional)', long: true, required: false, max: 500 }];
  await i.showModal(modal(id('pun', 'm', type, target.id), type === 'warn' ? `Warn ${target.username}` : `RP death - ${target.username}`, fields));
}

async function create(i, cfg, member, type, targetId) {
  guard(cfg, member);
  await i.deferReply({ flags: EPH });
  const number = await nextSeq(i.guildId, 'punishment');
  const r = await Punishment.create({
    guildId: i.guildId, number, type, targetId, issuerId: i.user.id,
    characterName: type === 'death' ? i.fields.getTextInputValue('character').trim() : undefined,
    reason: i.fields.getTextInputValue('reason').trim(), notes: i.fields.getTextInputValue('notes').trim(),
    history: [{ at: new Date(), by: i.user.id, action: 'created' }],
  });
  await sendLog(i.guild, cfg, 'punishment_log', { embeds: [recEmbed(cfg, r)] });
  if (type === 'warn') {
    try { const u = await i.client.users.fetch(targetId); await u.send(`⚠ You received a warning in **${i.guild.name}**.\nReason: ${r.reason}`); } catch { /* DMs closed */ }
  }
  await i.editReply({ content: `✅ Record **#${number}** saved.`, embeds: [recEmbed(cfg, r)] });
}

async function applyEdit(i, cfg, member) {
  guard(cfg, member);
  const number = Number(i.fields.getTextInputValue('number').trim());
  const action = i.fields.getTextInputValue('action').trim().toLowerCase();
  const text = i.fields.getTextInputValue('text').trim();
  if (!Number.isInteger(number)) throw new UserError('Record number must be a number.');
  if (!['edit', 'revoke'].includes(action)) throw new UserError('Action must be `edit` or `revoke`.');
  const r = await Punishment.findOne({ guildId: i.guildId, number });
  if (!r) throw new UserError(`Record #${number} was not found.`);
  if (action === 'edit' && !text) throw new UserError('Provide the new reason text.');
  await i.deferReply({ flags: EPH });
  if (action === 'edit') { r.history.push({ at: new Date(), by: i.user.id, action: 'edit', from: r.reason, to: text }); r.reason = text; }
  else { r.history.push({ at: new Date(), by: i.user.id, action: 'revoke', from: r.status, to: 'revoked' }); r.status = 'revoked'; }
  await r.save();
  await sendLog(i.guild, cfg, 'punishment_log', { embeds: [recEmbed(cfg, r, { footer: { text: `${action} by ${i.user.tag}` } })] });
  await i.editReply(`✅ Record #${number} ${action === 'edit' ? 'updated' : 'revoked'}.`);
}

exports.handle = async (i, action, args, { cfg, member }) => {
  if (action === 'warn' || action === 'death' || action === 'view') {
    guard(cfg, member);
    return i.reply(userPicker(action, action === 'view' ? 'Whose record do you want to view?' : action === 'warn' ? 'Who do you want to warn?' : 'Whose character died?'));
  }
  if (action === 'edit') {
    guard(cfg, member);
    return i.showModal(modal(id('pun', 'editm'), 'Edit / revoke a record', [
      { id: 'number', label: 'Record number', max: 8 },
      { id: 'action', label: 'Action: edit or revoke', max: 6, placeholder: 'edit' },
      { id: 'text', label: 'New reason (only for edit)', long: true, required: false, max: 800 }]));
  }
  if (action === 'us') return userSelected(i, cfg, member, args[0]);
  if (action === 'm') return create(i, cfg, member, args[0], args[1]);
  if (action === 'editm') return applyEdit(i, cfg, member);
};
