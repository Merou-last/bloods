const { RoleRequest, nextSeq } = require('../models');
const { getGroups } = require('../core/config');
const { can, isOwner, assert } = require('../core/permissions');
const { embed, COLORS } = require('../core/embeds');
const { id } = require('../core/ids');
const { btn, row, modal, ButtonStyle } = require('../core/ui');
const { EPH, trunc, ts } = require('../core/util');
const { UserError } = require('../core/errors');
const { refreshPanelSoon } = require('../core/panels');
const log = require('../core/logger');

const MAX_PENDING = 3;

async function precheck(i, cfg, member, group) {
  if (cfg.roles[group.key] && member.roles.cache.has(cfg.roles[group.key])) {
    throw new UserError(`You already have the **${group.name}** role.`);
  }
  const pending = await RoleRequest.find({ guildId: i.guildId, userId: i.user.id, status: 'pending' }).lean();
  if (pending.some((p) => p.groupKey === group.key)) throw new UserError(`You already have a pending request for **${group.name}**.`);
  if (pending.length >= MAX_PENDING) throw new UserError(`You can have at most ${MAX_PENDING} pending requests.`);
}

async function pick(i, cfg, member) {
  const group = getGroups(cfg).find((g) => g.key === i.values[0]);
  if (!group) throw new UserError('Unknown group.');
  await precheck(i, cfg, member, group);
  await i.showModal(modal(id('req', 'submit', group.key), trunc(`Join ${group.name}`, 45), [
    { id: 'character', label: 'Character name', max: 80, placeholder: 'e.g. John Doe' },
    { id: 'reason', label: 'Why do you want to join?', long: true, max: 800 },
    { id: 'info', label: 'Extra info (experience, availability)', long: true, required: false, max: 800 },
  ]));
  refreshPanelSoon(i.guild, 'ask_for_role', 800); // resets the select menu so the same group can be picked again
}

const reqEmbed = (cfg, r, color) => embed(cfg, {
  title: `📥 Join request #${r.number} - ${r.groupName}`, color,
  fields: [
    { name: 'Applicant', value: `<@${r.userId}> (${r.userId})`, inline: true },
    { name: 'Character', value: trunc(r.character, 200), inline: true },
    { name: 'Group', value: r.groupName, inline: true },
    { name: 'Reason', value: trunc(r.reason, 1000) },
    ...(r.info ? [{ name: 'Extra info', value: trunc(r.info, 1000) }] : []),
    ...(r.status !== 'pending' ? [
      { name: r.status === 'accepted' ? '✅ Accepted by' : '❌ Rejected by', value: `<@${r.reviewerId}> ${ts(r.decidedAt, 'R')}`, inline: true },
      ...(r.decisionNote ? [{ name: 'Note', value: trunc(r.decisionNote, 500) }] : [])] : []),
  ],
});

async function submit(i, cfg, member, groupKey) {
  const group = getGroups(cfg).find((g) => g.key === groupKey);
  if (!group) throw new UserError('Unknown group.');
  await precheck(i, cfg, member, group);
  const channel = i.guild.channels.cache.get(cfg.channels.role_requests);
  if (!channel) throw new UserError('The requests channel is missing. Ask an admin to run setup.');
  await i.deferReply({ flags: EPH });
  const number = await nextSeq(i.guildId, 'request');
  const r = await RoleRequest.create({
    guildId: i.guildId, number, userId: i.user.id, groupKey, groupName: group.name,
    character: i.fields.getTextInputValue('character').trim(), reason: i.fields.getTextInputValue('reason').trim(),
    info: i.fields.getTextInputValue('info').trim(),
  });
  const mgr = cfg.roles.manager;
  const msg = await channel.send({
    content: mgr ? `<@&${mgr}> new join request` : undefined, allowedMentions: { roles: mgr ? [mgr] : [] },
    embeds: [reqEmbed(cfg, r, COLORS.warn)],
    components: [row(btn(id('req', 'acc', number), 'Accept', ButtonStyle.Success, '✅'), btn(id('req', 'rej', number), 'Reject', ButtonStyle.Danger, '❌'))],
  });
  await RoleRequest.updateOne({ _id: r._id }, { $set: { messageId: msg.id, channelId: channel.id } });
  await i.editReply(`✅ Request **#${number}** for **${group.name}** was sent to the managers. You will be notified of the decision.`);
}

async function dm(i, userId, text) {
  try { const u = await i.client.users.fetch(userId); await u.send(text); } catch { /* DMs closed */ }
}

async function accept(i, cfg, member, num) {
  assert(can(member, cfg, 'roleReview'), 'Only managers can review requests.');
  const current = await RoleRequest.findOne({ guildId: i.guildId, number: Number(num) }).lean();
  if (!current || current.status !== 'pending') throw new UserError('This request was already handled.');
  if (current.userId === i.user.id && !isOwner(member)) throw new UserError('You cannot review your own request.');
  await i.deferUpdate();
  const r = await RoleRequest.findOneAndUpdate({ guildId: i.guildId, number: Number(num), status: 'pending' },
    { $set: { status: 'accepted', reviewerId: i.user.id, decidedAt: new Date() } }, { new: true });
  if (!r) return i.followUp({ content: '❌ This request was already handled.', flags: EPH });
  let note = '';
  try {
    const roleId = cfg.roles[r.groupKey];
    if (!roleId) throw new Error('group role is not configured');
    const target = await i.guild.members.fetch(r.userId);
    await target.roles.add(roleId, `Join request #${r.number} accepted by ${i.user.tag}`);
  } catch (e) {
    note = `⚠ Request accepted but the role could not be assigned automatically (${e.message}). Assign it manually.`;
    log.warn(`role assign failed for request ${r.number}: ${e.message}`);
  }
  await i.editReply({ embeds: [reqEmbed(cfg, r, COLORS.ok)], components: [] });
  if (note) await i.followUp({ content: note, flags: EPH });
  await dm(i, r.userId, `✅ Your request to join **${r.groupName}** in **${i.guild.name}** was accepted.`);
}

async function rejectPrompt(i, cfg, member, num) {
  assert(can(member, cfg, 'roleReview'), 'Only managers can review requests.');
  await i.showModal(modal(id('req', 'rejm', num), `Reject request #${num}`, [
    { id: 'note', label: 'Reason (sent to the applicant)', long: true, required: false, max: 500 }]));
}

async function reject(i, cfg, member, num) {
  assert(can(member, cfg, 'roleReview'), 'Only managers can review requests.');
  const current = await RoleRequest.findOne({ guildId: i.guildId, number: Number(num) }).lean();
  if (!current || current.status !== 'pending') throw new UserError('This request was already handled.');
  if (current.userId === i.user.id && !isOwner(member)) throw new UserError('You cannot review your own request.');
  await i.deferUpdate();
  const r = await RoleRequest.findOneAndUpdate({ guildId: i.guildId, number: Number(num), status: 'pending' },
    { $set: { status: 'rejected', reviewerId: i.user.id, decidedAt: new Date(), decisionNote: i.fields.getTextInputValue('note').trim() } }, { new: true });
  if (!r) return i.followUp({ content: '❌ This request was already handled.', flags: EPH });
  await i.editReply({ embeds: [reqEmbed(cfg, r, COLORS.bad)], components: [] });
  await dm(i, r.userId, `❌ Your request to join **${r.groupName}** in **${i.guild.name}** was rejected.${r.decisionNote ? `\nReason: ${r.decisionNote}` : ''}`);
}

exports.handle = async (i, action, args, { cfg, member }) => {
  if (action === 'pick') return pick(i, cfg, member);
  if (action === 'submit') return submit(i, cfg, member, args[0]);
  if (action === 'acc') return accept(i, cfg, member, args[0]);
  if (action === 'rej') return rejectPrompt(i, cfg, member, args[0]);
  if (action === 'rejm') return reject(i, cfg, member, args[0]);
};
