const { ChannelType, PermissionFlagsBits: V, OverwriteType, AttachmentBuilder } = require('discord.js');
const { Ticket, nextSeq } = require('../models');
const { can, isOwner, assert } = require('../core/permissions');
const { embed, COLORS } = require('../core/embeds');
const { id } = require('../core/ids');
const { btn, row, ButtonStyle } = require('../core/ui');
const { EPH, utc, ts, trunc } = require('../core/util');
const { UserError } = require('../core/errors');
const { sendLog } = require('../core/logchannel');
const log = require('../core/logger');

const TYPES = {
  support: { label: 'Support', emoji: '🛠' },
  join: { label: 'Join Request', emoji: '🩸' },
  inquiry: { label: 'Inquiry / Problem', emoji: '❓' },
};

function ticketMessage(cfg, t) {
  const ty = TYPES[t.type];
  return {
    embeds: [embed(cfg, {
      title: `${ty.emoji} ${ty.label} - Ticket #${String(t.number).padStart(4, '0')}`,
      description: 'Describe your request. A staff member will answer soon.',
      fields: [
        { name: 'Owner', value: `<@${t.userId}>`, inline: true },
        { name: 'Opened', value: ts(t.openedAt, 'R'), inline: true },
        { name: 'Claimed by', value: t.claimedBy ? `<@${t.claimedBy}>` : '*Nobody yet*', inline: true },
      ] })],
    components: [row(
      btn(id('tk', 'claim'), 'Claim', ButtonStyle.Primary, '🙋').setDisabled(!!t.claimedBy),
      btn(id('tk', 'close'), 'Close', ButtonStyle.Danger, '🔒'))],
  };
}

async function open(i, cfg, type) {
  const ty = TYPES[type];
  if (!ty) throw new UserError('Unknown ticket type.');
  const parent = cfg.categories.tickets;
  if (!parent || !i.guild.channels.cache.has(parent)) throw new UserError('The ticket system is not set up yet. Ask an admin to run setup.');
  await i.deferReply({ flags: EPH });
  const count = await Ticket.countDocuments({ guildId: i.guildId, userId: i.user.id, status: 'open' });
  if (count >= cfg.settings.maxOpenTickets) {
    const mine = await Ticket.find({ guildId: i.guildId, userId: i.user.id, status: 'open' }).lean();
    throw new UserError(`You already have ${count} open ticket(s): ${mine.map((t) => `<#${t.channelId}>`).join(' ')}`);
  }
  const number = await nextSeq(i.guildId, 'ticket');
  const staff = ['admin', 'manager', 'staff'].map((k) => cfg.roles[k]).filter(Boolean);
  const channel = await i.guild.channels.create({
    name: `${type}-${String(number).padStart(4, '0')}`, type: ChannelType.GuildText, parent,
    topic: `${ty.label} ticket of ${i.user.tag} (${i.user.id})`,
    permissionOverwrites: [
      { id: i.guild.roles.everyone.id, type: OverwriteType.Role, deny: [V.ViewChannel] },
      { id: i.user.id, type: OverwriteType.Member, allow: [V.ViewChannel, V.SendMessages, V.ReadMessageHistory, V.AttachFiles, V.EmbedLinks] },
      ...staff.map((r) => ({ id: r, type: OverwriteType.Role, allow: [V.ViewChannel, V.SendMessages, V.ReadMessageHistory, V.AttachFiles, V.EmbedLinks] })),
      { id: i.client.user.id, type: OverwriteType.Member, allow: [V.ViewChannel, V.SendMessages, V.EmbedLinks, V.ReadMessageHistory, V.ManageChannels, V.ManageMessages, V.AttachFiles] },
    ],
    reason: `Ticket #${number} by ${i.user.tag}`,
  });
  let t;
  try {
    t = await Ticket.create({ guildId: i.guildId, number, userId: i.user.id, type, channelId: channel.id });
  } catch (e) {
    await channel.delete('Ticket DB write failed').catch(() => {});
    throw e;
  }
  const mgr = cfg.roles.manager;
  await channel.send({
    content: `<@${i.user.id}>${mgr ? ` <@&${mgr}>` : ''}`, allowedMentions: { users: [i.user.id], roles: mgr ? [mgr] : [] },
    ...ticketMessage(cfg, t),
  });
  await i.editReply(`✅ Your ticket was created: <#${channel.id}>`);
}

async function claim(i, cfg, member) {
  assert(can(member, cfg, 'ticketStaff'), 'Only staff can claim tickets.');
  const t = await Ticket.findOneAndUpdate({ channelId: i.channelId, status: 'open', claimedBy: null }, { $set: { claimedBy: i.user.id } }, { new: true });
  if (!t) throw new UserError('This ticket is already claimed or closed.');
  await i.update(ticketMessage(cfg, t));
  await i.channel.send({ content: `🙋 <@${i.user.id}> claimed this ticket.`, allowedMentions: { parse: [] } });
}

async function closePrompt(i, cfg, member) {
  const t = await Ticket.findOne({ channelId: i.channelId, status: 'open' }).lean();
  if (!t) throw new UserError('This ticket is already closed.');
  assert(t.userId === i.user.id || can(member, cfg, 'ticketStaff'), 'Only the ticket owner or staff can close it.');
  await i.reply({
    content: '🔒 Close this ticket? A transcript will be saved to the staff log and the channel will be deleted.',
    components: [row(btn(id('tk', 'yes'), 'Confirm close', ButtonStyle.Danger), btn(id('tk', 'no'), 'Cancel', ButtonStyle.Secondary))], flags: EPH });
}

async function transcript(channel) {
  const all = []; let before;
  while (all.length < 2000) {
    const batch = await channel.messages.fetch({ limit: 100, before });
    if (!batch.size) break;
    all.push(...batch.values());
    before = batch.last().id;
    if (batch.size < 100) break;
  }
  all.reverse();
  const text = all.map((m) => `[${m.createdAt.toISOString()}] ${m.author.tag}: ${m.content || ''}` +
    `${m.attachments.size ? ' ' + [...m.attachments.values()].map((a) => a.url).join(' ') : ''}${m.embeds.length ? ' [embed]' : ''}`).join('\n');
  return { count: all.length, text };
}

async function closeConfirm(i, cfg, member) {
  const t0 = await Ticket.findOne({ channelId: i.channelId, status: 'open' }).lean();
  if (!t0) throw new UserError('This ticket is already closed.');
  assert(t0.userId === i.user.id || can(member, cfg, 'ticketStaff'), 'Only the ticket owner or staff can close it.');
  await i.update({ content: '🔒 Closing ticket…', components: [] });
  const t = await Ticket.findOneAndUpdate({ channelId: i.channelId, status: 'open' }, { $set: { status: 'closed', closedAt: new Date(), closedBy: i.user.id } }, { new: true });
  if (!t) return;
  const ch = i.channel;
  let file = null; let count = 0;
  try {
    const tr = await transcript(ch);
    count = tr.count;
    file = new AttachmentBuilder(Buffer.from(tr.text || '(empty)', 'utf8'), { name: `ticket-${String(t.number).padStart(4, '0')}.txt` });
  } catch (e) { log.warn(`transcript failed: ${e.message}`); }
  await sendLog(i.guild, cfg, 'ticket_logs', {
    embeds: [embed(cfg, {
      title: `🧾 Ticket #${String(t.number).padStart(4, '0')} closed`, color: COLORS.info,
      fields: [
        { name: 'Owner', value: `<@${t.userId}>`, inline: true }, { name: 'Type', value: TYPES[t.type].label, inline: true },
        { name: 'Claimed by', value: t.claimedBy ? `<@${t.claimedBy}>` : '-', inline: true },
        { name: 'Opened', value: utc(t.openedAt), inline: true }, { name: 'Closed', value: utc(t.closedAt), inline: true },
        { name: 'Closed by', value: `<@${t.closedBy}>`, inline: true }, { name: 'Messages', value: String(count), inline: true },
      ] })],
    files: file ? [file] : [],
  });
  setTimeout(() => ch.delete(`Ticket #${t.number} closed`).catch((e) => log.warn(`ticket delete: ${e.message}`)), 5000);
}

exports.handle = async (i, action, args, { cfg, member }) => {
  if (action === 'open') return open(i, cfg, args[0]);
  if (action === 'claim') return claim(i, cfg, member);
  if (action === 'close') return closePrompt(i, cfg, member);
  if (action === 'yes') return closeConfirm(i, cfg, member);
  if (action === 'no') return i.update({ content: 'Cancelled.', components: [] });
};
