const { ChannelType, PermissionFlagsBits: V, OverwriteType } = require('discord.js');
const { TempVoice } = require('../models');
const { getConfig } = require('../core/config');
const { embed } = require('../core/embeds');
const { id } = require('../core/ids');
const { btn, row, modal, ButtonStyle } = require('../core/ui');
const { EPH, trunc } = require('../core/util');
const { UserError } = require('../core/errors');
const { sendLog } = require('../core/logchannel');
const log = require('../core/logger');

const creating = new Set(); // in-memory guard against double creation while a room is being built

async function createRoom(member, creatorChannel, cfg) {
  const guild = member.guild;
  const key = `${guild.id}:${member.id}`;
  if (creating.has(key)) return;
  creating.add(key);
  try {
    const existing = await TempVoice.findOne({ guildId: guild.id, ownerId: member.id });
    if (existing) {
      const ch = guild.channels.cache.get(existing.channelId);
      if (ch) { await member.voice.setChannel(ch).catch(() => {}); return; }
      await TempVoice.deleteOne({ _id: existing._id });
    }
    const ch = await guild.channels.create({
      name: trunc(`${member.displayName}'s Room`, 100), type: ChannelType.GuildVoice, parent: creatorChannel.parentId,
      permissionOverwrites: [
        { id: guild.roles.everyone.id, type: OverwriteType.Role, allow: [V.ViewChannel, V.Connect, V.Speak] },
        { id: member.id, type: OverwriteType.Member, allow: [V.ViewChannel, V.Connect, V.Speak, V.Stream] },
        { id: guild.client.user.id, type: OverwriteType.Member, allow: [V.ViewChannel, V.Connect, V.ManageChannels, V.MoveMembers, V.SendMessages, V.EmbedLinks] },
      ],
      reason: `Temporary room for ${member.user.tag}`,
    });
    try {
      await TempVoice.create({ guildId: guild.id, channelId: ch.id, ownerId: member.id });
    } catch (e) {
      await ch.delete('Duplicate temp room').catch(() => {});
      if (e.code === 11000) return;
      throw e;
    }
    try {
      await member.voice.setChannel(ch);
    } catch (e) { // the member left before the move - do not leave an orphan
      log.info(`temp room move failed (${e.message}); removing ${ch.id}`);
      await TempVoice.deleteOne({ channelId: ch.id });
      await ch.delete('Owner left before move').catch(() => {});
      return;
    }
    await ch.send({
      content: `<@${member.id}>`, allowedMentions: { users: [member.id] },
      embeds: [embed(cfg, { title: '🎙 Your room', description: 'You can rename the room and set a member limit. The room is deleted automatically when it becomes empty.' })],
      components: [row(btn(id('vc', 'rename'), 'Rename', ButtonStyle.Primary, '✏'), btn(id('vc', 'limit'), 'Set limit', ButtonStyle.Secondary, '👥'))],
    }).catch((e) => log.warn(`room panel: ${e.message}`));
  } finally { creating.delete(key); }
}

async function deleteIfEmpty(guild, channelId) {
  const doc = await TempVoice.findOne({ guildId: guild.id, channelId });
  if (!doc) return;
  const ch = guild.channels.cache.get(channelId);
  if (ch && ch.members.size > 0) return;
  await TempVoice.deleteOne({ _id: doc._id });
  if (ch) await ch.delete('Temporary room empty').catch((e) => log.warn(`delete temp room: ${e.message}`));
}

/** Remove DB rows of vanished rooms and delete empty rooms (run on start and periodically). */
async function sweep(guild) {
  const docs = await TempVoice.find({ guildId: guild.id });
  for (const d of docs) {
    const ch = guild.channels.cache.get(d.channelId);
    if (!ch) await TempVoice.deleteOne({ _id: d._id });
    else if (ch.members.size === 0) { await TempVoice.deleteOne({ _id: d._id }); await ch.delete('Orphan temp room').catch(() => {}); }
  }
}

async function onVoiceUpdate(oldState, newState) {
  const guild = newState.guild;
  const member = newState.member;
  if (!member || member.user.bot) return;
  if (oldState.channelId === newState.channelId) return;
  const cfg = await getConfig(guild.id);
  if (newState.channelId) {
    if (newState.channelId === cfg.channels.voice_creator) {
      await createRoom(member, newState.channel, cfg).catch((e) => log.error(`createRoom: ${e.message}`));
    } else if ([cfg.channels.voice_support_1, cfg.channels.voice_support_2].includes(newState.channelId) && cfg.settings.pingStaffOnSupport) {
      const staff = cfg.roles.staff;
      await sendLog(guild, cfg, 'support_alerts', {
        content: `🔔 <@${member.id}> is waiting in <#${newState.channelId}>${staff ? ` <@&${staff}>` : ''}`,
        allowedMentions: { users: [member.id], roles: staff ? [staff] : [] } });
    }
  }
  if (oldState.channelId) await deleteIfEmpty(guild, oldState.channelId).catch((e) => log.warn(`cleanup: ${e.message}`));
}

async function ownerOnly(i) {
  const doc = await TempVoice.findOne({ guildId: i.guildId, channelId: i.channelId }).lean();
  if (!doc) throw new UserError('This is not an active temporary room.');
  if (doc.ownerId !== i.user.id) throw new UserError('Only the room owner can do that.');
}

exports.onVoiceUpdate = onVoiceUpdate;
exports.sweep = sweep;
exports.handle = async (i, action) => {
  if (action === 'rename') {
    await ownerOnly(i);
    return i.showModal(modal(id('vc', 'renm'), 'Rename your room', [{ id: 'name', label: 'New name', max: 60 }]));
  }
  if (action === 'limit') {
    await ownerOnly(i);
    return i.showModal(modal(id('vc', 'limm'), 'Member limit', [{ id: 'limit', label: 'Limit (0 = unlimited, max 99)', max: 2, placeholder: '5' }]));
  }
  if (action === 'renm') {
    await ownerOnly(i);
    const name = i.fields.getTextInputValue('name').replace(/[@#:`]/g, '').trim();
    if (!name) throw new UserError('Invalid name.');
    await i.deferReply({ flags: EPH });
    await i.channel.setName(trunc(name, 100), `Renamed by owner ${i.user.tag}`);
    return i.editReply(`✅ Renamed to **${trunc(name, 100)}** (Discord limits renames to 2 per 10 minutes).`);
  }
  if (action === 'limm') {
    await ownerOnly(i);
    const n = Number(i.fields.getTextInputValue('limit').trim());
    if (!Number.isInteger(n) || n < 0 || n > 99) throw new UserError('Limit must be a number from 0 to 99.');
    await i.deferReply({ flags: EPH });
    await i.channel.setUserLimit(n, `Limit set by owner ${i.user.tag}`);
    return i.editReply(`✅ Limit set to **${n === 0 ? 'unlimited' : n}**.`);
  }
};
