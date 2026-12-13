const { ChannelType, PermissionFlagsBits: V, OverwriteType } = require('discord.js');
const { TempVoice } = require('../models');
const D = require('../config/defaults');
const { getConfig } = require('../core/config');
const { embed, COLORS } = require('../core/embeds');
const { id } = require('../core/ids');
const { btn, row, modal, userSelect, strSelect, ButtonStyle } = require('../core/ui');
const { asset } = require('../core/assets');
const { EPH, trunc, ts } = require('../core/util');
const { UserError } = require('../core/errors');
const { hasRoleKey, isGroupMember, isOwner } = require('../core/permissions');
const { sendLog } = require('../core/logchannel');
const log = require('../core/logger');

const humans = (ch) => ch.members.filter((m) => !m.user.bot).size; // the music bot must not keep a room alive
const creating = new Set(); // in-memory guard against double creation while a room is being built
const STAFF_ROOM_KEYS = ['admin', 'manager', 'staff'];

// ---------- room types ----------

/** Resolve a type definition (numbers may point to a key of cfg.settings). */
function typeOf(cfg, kind) {
  const t = D.VOICE_ROOM_TYPES[kind] || D.VOICE_ROOM_TYPES.standard;
  const num = (v) => (typeof v === 'string' ? Number(cfg.settings[v]) || 0 : v);
  return { kind: D.VOICE_ROOM_TYPES[kind] ? kind : 'standard', ...t, limit: num(t.limit), max: num(t.max) };
}
const kindOfCreator = (cfg, channelId) =>
  Object.keys(D.VOICE_ROOM_TYPES).find((k) => cfg.channels[D.VOICE_ROOM_TYPES[k].creator] === channelId) || null;

// ---------- state helpers (derived from the channel itself, so it is always truthful) ----------

function stateOf(ch, doc) {
  const ev = ch.permissionOverwrites.cache.get(ch.guild.id);
  const me = ch.guild.client.user.id;
  const members = ch.permissionOverwrites.cache.filter((o) => o.type === OverwriteType.Member && o.id !== me && o.id !== doc.ownerId);
  return {
    locked: !!ev?.deny.has(V.Connect),
    hidden: !!ev?.deny.has(V.ViewChannel),
    muted: !!ev?.deny.has(V.Speak),
    invited: members.filter((o) => o.allow.has(V.Connect) && !o.deny.has(V.Connect)).map((o) => o.id),
    blocked: members.filter((o) => o.deny.has(V.Connect)).map((o) => o.id),
  };
}

function panelPayload(ch, doc, cfg, withFile) {
  const t = typeOf(cfg, doc.kind);
  const st = stateOf(ch, doc);
  const inRoom = humans(ch);
  const limit = ch.userLimit ? `${inRoom}/${ch.userLimit}` : `${inRoom}/∞`;
  const logo = withFile ? asset('en', 'logo.jpg') : null;
  const e = embed(cfg, {
    title: `${t.emoji} ${t.label} — ${trunc(ch.name, 60)}`,
    description:
      `Owner: <@${doc.ownerId}>\nUse the buttons below to control your room. The room is deleted automatically when it becomes empty.` +
      (t.kind === 'event' ? `\n\n🎪 **Event room** — capacity is capped at **${t.max}** members.`
        : t.kind === 'duo' ? `\n\n💞 **Duo room** — fixed at **${t.limit}** members.` : ''),
    color: st.locked ? COLORS.bad : COLORS.ok,
    fields: [
      { name: '👥 Members', value: `**${limit}**`, inline: true },
      { name: '🔐 Access', value: st.locked ? '🔒 Locked' : '🔓 Open', inline: true },
      { name: '👁 Visibility', value: st.hidden ? '🙈 Hidden' : '👁 Visible', inline: true },
      { name: '🎤 Microphones', value: st.muted ? '🔇 Muted for guests' : '🎙 Everyone can speak', inline: true },
      { name: '🎚 Bitrate', value: `${Math.round(ch.bitrate / 1000)} kbps`, inline: true },
      { name: '📨 Invited / 🚫 Blocked', value: `${st.invited.length} / ${st.blocked.length}`, inline: true },
      { name: '🕒 Created', value: ts(doc.createdAt, 'R'), inline: true },
    ],
    footer: 'Bloods • Room control',
  });
  if (logo) e.setThumbnail(logo.url);
  const B = ButtonStyle;
  const fixed = t.fixed;
  const components = [
    row(
      btn(id('vc', 'rename'), 'Rename', B.Primary, '✏'),
      btn(id('vc', 'limit'), fixed ? `Limit (${t.limit})` : 'Limit', B.Secondary, '👥').setDisabled(fixed),
      btn(id('vc', 'lock'), st.locked ? 'Unlock' : 'Lock', st.locked ? B.Success : B.Danger, st.locked ? '🔓' : '🔒'),
      btn(id('vc', 'hide'), st.hidden ? 'Show' : 'Hide', B.Secondary, st.hidden ? '👁' : '🙈'),
      btn(id('vc', 'info'), 'Info', B.Secondary, 'ℹ️'),
    ),
    row(
      btn(id('vc', 'inv'), 'Invite', B.Success, '📨'),
      btn(id('vc', 'kick'), 'Kick', B.Secondary, '👢'),
      btn(id('vc', 'blk'), 'Block', B.Danger, '🚫'),
      btn(id('vc', 'unblk'), 'Unblock', B.Secondary, '✅'),
      btn(id('vc', 'give'), 'Transfer', B.Primary, '👑'),
    ),
    row(
      btn(id('vc', 'mute'), st.muted ? 'Unmute guests' : 'Mute guests', B.Secondary, st.muted ? '🎙' : '🔇'),
      btn(id('vc', 'bit'), 'Bitrate', B.Secondary, '🎚'),
      btn(id('vc', 'claim'), 'Claim', B.Secondary, '🙋'),
      btn(id('vc', 'del'), 'Delete', B.Danger, '🗑'),
      btn(id('mu', 'add'), 'Music', B.Success, '🎵'),
    ),
  ];
  return { embeds: [e], components, files: logo ? [logo.file] : [] };
}

/** Edit the room's control panel (or post a fresh one if it was deleted / is missing). */
async function refreshPanel(ch, doc, cfg) {
  cfg = cfg || await getConfig(ch.guild.id);
  let msg = null;
  if (doc.panelMessageId) msg = await ch.messages.fetch(doc.panelMessageId).catch(() => null);
  if (msg) {
    const p = panelPayload(ch, doc, cfg, false);
    return msg.edit({ embeds: p.embeds, components: p.components }).catch((e) => log.warn(`panel edit: ${e.message}`));
  }
  const sent = await ch.send({ ...panelPayload(ch, doc, cfg, true), content: `<@${doc.ownerId}>`, allowedMentions: { users: [doc.ownerId] } })
    .catch((e) => { log.warn(`room panel: ${e.message}`); return null; });
  if (sent) await TempVoice.updateOne({ _id: doc._id }, { $set: { panelMessageId: sent.id } });
  return sent;
}

const timers = new Map();
function refreshSoon(guild, channelId, ms = 2500) {
  if (timers.has(channelId)) return;
  timers.set(channelId, setTimeout(async () => {
    timers.delete(channelId);
    try {
      const doc = await TempVoice.findOne({ guildId: guild.id, channelId });
      const ch = guild.channels.cache.get(channelId);
      if (doc && ch) await refreshPanel(ch, doc);
    } catch (e) { log.warn(`panel refresh: ${e.message}`); }
  }, ms));
}

// ---------- lifecycle ----------

async function createRoom(member, creatorChannel, cfg, kind) {
  const guild = member.guild;
  const t = typeOf(cfg, kind);
  if (t.kind === 'event' && !isGroupMember(member, cfg)) { // belt and braces: the creator is also hidden from non-members
    await member.voice.disconnect('Event rooms are for group members').catch(() => {});
    return;
  }
  const key = `${guild.id}:${member.id}:${t.kind}`;
  if (creating.has(key)) return;
  creating.add(key);
  try {
    const existing = await TempVoice.findOne({ guildId: guild.id, ownerId: member.id, kind: t.kind === 'standard' ? { $in: ['standard', null] } : t.kind });
    if (existing) {
      const ch = guild.channels.cache.get(existing.channelId);
      if (ch) { await member.voice.setChannel(ch).catch(() => {}); return; }
      await TempVoice.deleteOne({ _id: existing._id });
    }
    const R = (k) => cfg.roles[k];
    const overwrites = [
      { id: guild.roles.everyone.id, type: OverwriteType.Role, allow: [V.ViewChannel, V.Connect, V.Speak] },
      { id: member.id, type: OverwriteType.Member, allow: [V.ViewChannel, V.Connect, V.Speak, V.Stream] },
      ...STAFF_ROOM_KEYS.filter(R).map((k) => ({ id: R(k), type: OverwriteType.Role, allow: [V.ViewChannel, V.Connect, V.Speak, V.MoveMembers] })),
      { id: guild.client.user.id, type: OverwriteType.Member, allow: [V.ViewChannel, V.Connect, V.ManageChannels, V.MoveMembers, V.Speak, V.SendMessages, V.EmbedLinks, V.AttachFiles, V.ReadMessageHistory] },
    ];
    const ch = await guild.channels.create({
      name: trunc(t.name.replace('{name}', member.displayName), 100), type: ChannelType.GuildVoice, parent: creatorChannel.parentId,
      userLimit: t.limit, permissionOverwrites: overwrites, reason: `Temporary ${t.label} for ${member.user.tag}`,
    });
    let doc;
    try {
      doc = await TempVoice.create({ guildId: guild.id, channelId: ch.id, ownerId: member.id, kind: t.kind });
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
    await refreshPanel(ch, doc, cfg);
  } finally { creating.delete(key); }
}

async function deleteIfEmpty(guild, channelId) {
  const doc = await TempVoice.findOne({ guildId: guild.id, channelId });
  if (!doc) return;
  const ch = guild.channels.cache.get(channelId);
  if (ch && humans(ch) > 0) return;
  await TempVoice.deleteOne({ _id: doc._id });
  if (ch) await ch.delete('Temporary room empty').catch((e) => log.warn(`delete temp room: ${e.message}`));
}

/** Remove DB rows of vanished rooms and delete empty rooms (run on start and periodically). */
async function sweep(guild) {
  const docs = await TempVoice.find({ guildId: guild.id });
  for (const d of docs) {
    const ch = guild.channels.cache.get(d.channelId);
    if (!ch) await TempVoice.deleteOne({ _id: d._id });
    else if (humans(ch) === 0) { await TempVoice.deleteOne({ _id: d._id }); await ch.delete('Orphan temp room').catch(() => {}); }
  }
}

/** Give the room to someone else. Throws UserError if the new owner already owns this kind of room. */
async function transferOwner(ch, doc, newOwnerId, reason) {
  const dup = await TempVoice.findOne({ guildId: doc.guildId, ownerId: newOwnerId, kind: doc.kind, _id: { $ne: doc._id } }).lean();
  if (dup) throw new UserError('That member already owns a room of this type.');
  const oldOwner = doc.ownerId;
  try {
    await TempVoice.updateOne({ _id: doc._id }, { $set: { ownerId: newOwnerId } });
  } catch (e) {
    if (e.code === 11000) throw new UserError('That member already owns a room of this type.');
    throw e;
  }
  doc.ownerId = newOwnerId;
  await ch.permissionOverwrites.edit(newOwnerId, { ViewChannel: true, Connect: true, Speak: true, Stream: true }, { reason });
  if (oldOwner !== newOwnerId) await ch.permissionOverwrites.delete(oldOwner, reason).catch(() => {});
  await refreshPanel(ch, doc);
  await ch.send({ content: `👑 <@${newOwnerId}> is now the owner of this room.`, allowedMentions: { users: [newOwnerId] } }).catch(() => {});
}

/** Owner left but others remain: hand the room to the first member without a room of the same kind. */
async function autoTransfer(guild, channelId, leftUserId) {
  const doc = await TempVoice.findOne({ guildId: guild.id, channelId });
  const ch = guild.channels.cache.get(channelId);
  if (!doc || !ch || doc.ownerId !== leftUserId) return;
  for (const m of ch.members.values()) {
    if (m.user.bot) continue;
    try { await transferOwner(ch, doc, m.id, 'Owner left the room'); return; }
    catch (e) { if (!(e instanceof UserError)) { log.warn(`autoTransfer: ${e.message}`); return; } }
  }
}

async function onVoiceUpdate(oldState, newState) {
  const guild = newState.guild;
  const member = newState.member;
  if (!member || member.user.bot) return;
  if (oldState.channelId === newState.channelId) return;
  const cfg = await getConfig(guild.id);
  if (newState.channelId) {
    const kind = kindOfCreator(cfg, newState.channelId);
    if (kind) {
      await createRoom(member, newState.channel, cfg, kind).catch((e) => log.error(`createRoom(${kind}): ${e.message}`));
    } else if ([cfg.channels.voice_support_1, cfg.channels.voice_support_2].includes(newState.channelId) && cfg.settings.pingStaffOnSupport) {
      const staff = cfg.roles.staff;
      await sendLog(guild, cfg, 'support_alerts', {
        content: `🔔 <@${member.id}> is waiting in <#${newState.channelId}>${staff ? ` <@&${staff}>` : ''}`,
        allowedMentions: { users: [member.id], roles: staff ? [staff] : [] } });
    } else if (await TempVoice.exists({ guildId: guild.id, channelId: newState.channelId })) {
      refreshSoon(guild, newState.channelId);
    }
  }
  if (oldState.channelId) {
    await autoTransfer(guild, oldState.channelId, member.id).catch((e) => log.warn(`transfer: ${e.message}`));
    await deleteIfEmpty(guild, oldState.channelId).catch((e) => log.warn(`cleanup: ${e.message}`));
    if (guild.channels.cache.has(oldState.channelId)) refreshSoon(guild, oldState.channelId);
  }
}

// ---------- interactions ----------

const isStaff = (member, cfg) => isOwner(member) || hasRoleKey(member, cfg, STAFF_ROOM_KEYS);

/** Load the room for this interaction and check the clicker may control it (owner or staff). */
async function control(i, cfg, member, { staffOk = true } = {}) {
  const doc = await TempVoice.findOne({ guildId: i.guildId, channelId: i.channelId });
  const ch = i.guild.channels.cache.get(i.channelId);
  if (!doc || !ch) throw new UserError('This is not an active temporary room.');
  if (doc.ownerId !== i.user.id && !(staffOk && isStaff(member, cfg))) throw new UserError('Only the room owner can do that.');
  return { doc, ch, t: typeOf(cfg, doc.kind) };
}

const nameOf = (guild, uid) => guild.members.cache.get(uid)?.displayName || `User ${uid}`;
const optsFromMembers = (ch, doc) => [...ch.members.values()].filter((m) => !m.user.bot && m.id !== doc.ownerId)
  .map((m) => ({ label: trunc(m.displayName, 100), value: m.id }));

const protectedIds = (cfg, ch, doc) => {
  const ids = new Set([doc.ownerId, ch.guild.client.user.id, ch.guild.ownerId]);
  return ids;
};

exports.onVoiceUpdate = onVoiceUpdate;
exports.sweep = sweep;
exports.handle = async (i, action, args, { cfg, member }) => {
  // Info: anyone inside the room may look.
  if (action === 'info') {
    const doc = await TempVoice.findOne({ guildId: i.guildId, channelId: i.channelId });
    const ch = i.guild.channels.cache.get(i.channelId);
    if (!doc || !ch) throw new UserError('This is not an active temporary room.');
    const st = stateOf(ch, doc);
    const t = typeOf(cfg, doc.kind);
    const list = (a) => (a.length ? a.slice(0, 15).map((u) => `<@${u}>`).join(' ') : '—');
    return i.reply({ flags: EPH, embeds: [embed(cfg, {
      title: `${t.emoji} ${t.label} info`, color: COLORS.info,
      fields: [
        { name: 'Owner', value: `<@${doc.ownerId}>`, inline: true },
        { name: 'In room', value: ch.members.size ? [...ch.members.values()].map((m) => `<@${m.id}>`).join(' ') : '—' },
        { name: `Invited (${st.invited.length})`, value: list(st.invited) },
        { name: `Blocked (${st.blocked.length})`, value: list(st.blocked) },
      ],
    })], allowedMentions: { parse: [] } });
  }

  if (action === 'claim') {
    const doc = await TempVoice.findOne({ guildId: i.guildId, channelId: i.channelId });
    const ch = i.guild.channels.cache.get(i.channelId);
    if (!doc || !ch) throw new UserError('This is not an active temporary room.');
    if (doc.ownerId === i.user.id) throw new UserError('You already own this room.');
    if (!ch.members.has(i.user.id)) throw new UserError('Join the room first, then claim it.');
    if (ch.members.has(doc.ownerId)) throw new UserError('The owner is still in the room.');
    await i.deferReply({ flags: EPH });
    await transferOwner(ch, doc, i.user.id, `Claimed by ${i.user.tag}`);
    return i.editReply('👑 You are now the owner of this room.');
  }

  // ---- everything below: owner (or staff) only ----
  if (['rename', 'limit', 'lock', 'hide', 'mute', 'inv', 'kick', 'blk', 'unblk', 'give', 'bit', 'del'].includes(action)) {
    const { doc, ch, t } = await control(i, cfg, member);

    if (action === 'rename') return i.showModal(modal(id('vc', 'renm'), 'Rename your room', [{ id: 'name', label: 'New name', max: 60, value: trunc(ch.name, 60) }]));
    if (action === 'limit') {
      if (t.fixed) throw new UserError(`${t.label}s are fixed at ${t.limit} members.`);
      return i.showModal(modal(id('vc', 'limm'), 'Member limit', [{
        id: 'limit', label: t.max ? `Limit (1-${t.max})` : 'Limit (0 = unlimited, max 99)', max: 2, placeholder: String(t.max || 5), value: String(ch.userLimit || '') }]));
    }

    if (action === 'lock' || action === 'hide' || action === 'mute') {
      await i.deferUpdate();
      const st = stateOf(ch, doc);
      const flag = { lock: 'Connect', hide: 'ViewChannel', mute: 'Speak' }[action];
      const now = { lock: st.locked, hide: st.hidden, mute: st.muted }[action];
      await ch.permissionOverwrites.edit(ch.guild.id, { [flag]: now ? true : false }, { reason: `${action} by ${i.user.tag}` });
      return refreshPanel(ch, doc, cfg);
    }

    if (action === 'inv') {
      return i.reply({ flags: EPH, content: '📨 Pick the members to invite (they can join even if the room is locked or hidden):',
        components: [row(userSelect(id('vc', 'invs'), 'Choose members…', 5))] });
    }
    if (action === 'blk') {
      return i.reply({ flags: EPH, content: '🚫 Pick the members to block from this room:',
        components: [row(userSelect(id('vc', 'blks'), 'Choose members…', 5))] });
    }
    if (action === 'kick' || action === 'give') {
      const options = optsFromMembers(ch, doc);
      if (!options.length) throw new UserError('There is nobody else in the room.');
      const k = action === 'kick';
      return i.reply({ flags: EPH, content: k ? '👢 Pick the members to remove from the room:' : '👑 Pick the new owner:',
        components: [row(strSelect(id('vc', k ? 'kicks' : 'gives'), 'Choose…', options, k ? 5 : 1))] });
    }
    if (action === 'unblk') {
      const blocked = stateOf(ch, doc).blocked;
      if (!blocked.length) throw new UserError('Nobody is blocked in this room.');
      return i.reply({ flags: EPH, content: '✅ Pick the members to unblock:',
        components: [row(strSelect(id('vc', 'unblks'), 'Choose…', blocked.map((u) => ({ label: trunc(nameOf(i.guild, u), 100), value: u })), 5))] });
    }
    if (action === 'bit') {
      const maxK = Math.floor(i.guild.maximumBitrate / 1000);
      const choices = [32, 64, 96, 128, 256, 384].filter((k) => k <= maxK);
      return i.reply({ flags: EPH, content: `🎚 Choose the audio quality (server max: ${maxK} kbps):`,
        components: [row(strSelect(id('vc', 'bits'), 'Bitrate…', choices.map((k) => ({ label: `${k} kbps`, value: String(k), default: Math.round(ch.bitrate / 1000) === k }))))] });
    }
    if (action === 'del') {
      return i.reply({ flags: EPH, content: '🗑 Delete this room now? Everyone inside will be disconnected.',
        components: [row(btn(id('vc', 'delyes'), 'Yes, delete', ButtonStyle.Danger, '🗑'), btn(id('vc', 'delno'), 'Cancel', ButtonStyle.Secondary, '✖'))] });
    }
  }

  // ---- modal submits and select results (each re-checks ownership) ----
  if (action === 'renm') {
    const { ch } = await control(i, cfg, member);
    const name = i.fields.getTextInputValue('name').replace(/[@#:`]/g, '').trim();
    if (!name) throw new UserError('Invalid name.');
    await i.deferReply({ flags: EPH });
    // Discord allows 2 renames / 10 min per channel; do not leave the member waiting for the queue.
    const done = await Promise.race([ch.setName(trunc(name, 100), `Renamed by ${i.user.tag}`).then(() => true), new Promise((r) => setTimeout(() => r(false), 8000))]);
    return i.editReply(done ? `✅ Renamed to **${trunc(name, 100)}**.` : '⏳ Discord is rate-limiting renames (2 per 10 minutes). The new name will apply shortly.');
  }
  if (action === 'limm') {
    const { doc, ch, t } = await control(i, cfg, member);
    if (t.fixed) throw new UserError(`${t.label}s are fixed at ${t.limit} members.`);
    const n = Number(i.fields.getTextInputValue('limit').trim());
    const lo = t.max ? 1 : 0;
    const hi = t.max || 99;
    if (!Number.isInteger(n) || n < lo || n > hi) throw new UserError(`Limit must be a number from ${lo} to ${hi}.`);
    await i.deferReply({ flags: EPH });
    await ch.setUserLimit(n, `Limit set by ${i.user.tag}`);
    await refreshPanel(ch, doc, cfg);
    return i.editReply(`✅ Limit set to **${n === 0 ? 'unlimited' : n}**.`);
  }

  if (action === 'invs' || action === 'blks' || action === 'kicks' || action === 'gives' || action === 'unblks' || action === 'bits') {
    const { doc, ch } = await control(i, cfg, member);
    const ids = i.values;
    if (action === 'invs') {
      const targets = ids.filter((u) => u !== i.user.id && !i.users.get(u)?.bot);
      for (const u of targets) await ch.permissionOverwrites.edit(u, { ViewChannel: true, Connect: true }, { reason: `Invited by ${i.user.tag}` });
      await refreshPanel(ch, doc, cfg);
      if (targets.length) await ch.send({ content: `📨 ${targets.map((u) => `<@${u}>`).join(' ')} — you were invited to this room by <@${i.user.id}>.`, allowedMentions: { users: targets } }).catch(() => {});
      return i.update({ content: targets.length ? `✅ Invited ${targets.map((u) => `<@${u}>`).join(' ')}.` : 'Nobody to invite.', components: [] });
    }
    if (action === 'blks') {
      const prot = protectedIds(cfg, ch, doc);
      const targets = ids.filter((u) => !prot.has(u) && !i.users.get(u)?.bot && !(i.members.get(u) && isStaff(i.members.get(u), cfg)));
      for (const u of targets) {
        await ch.permissionOverwrites.edit(u, { ViewChannel: false, Connect: false }, { reason: `Blocked by ${i.user.tag}` });
        const m = ch.members.get(u);
        if (m) await m.voice.disconnect(`Blocked by ${i.user.tag}`).catch(() => {});
      }
      await refreshPanel(ch, doc, cfg);
      return i.update({ content: targets.length ? `🚫 Blocked ${targets.map((u) => `<@${u}>`).join(' ')}.` : 'Nobody was blocked (owner, staff and bots cannot be blocked).', components: [] });
    }
    if (action === 'unblks') {
      for (const u of ids) await ch.permissionOverwrites.delete(u, `Unblocked by ${i.user.tag}`).catch(() => {});
      await refreshPanel(ch, doc, cfg);
      return i.update({ content: `✅ Unblocked ${ids.map((u) => `<@${u}>`).join(' ')}.`, components: [] });
    }
    if (action === 'kicks') {
      let n = 0;
      for (const u of ids) {
        const m = ch.members.get(u);
        if (m && u !== doc.ownerId) { await m.voice.disconnect(`Kicked by ${i.user.tag}`).then(() => n++).catch(() => {}); }
      }
      return i.update({ content: `👢 Removed **${n}** member(s) from the room.`, components: [] });
    }
    if (action === 'gives') {
      const target = ids[0];
      if (!ch.members.has(target)) throw new UserError('That member is not in the room anymore.');
      await transferOwner(ch, doc, target, `Transferred by ${i.user.tag}`);
      return i.update({ content: `👑 Ownership transferred to <@${target}>.`, components: [] });
    }
    if (action === 'bits') {
      const kbps = Number(ids[0]);
      if (!Number.isInteger(kbps) || kbps * 1000 > i.guild.maximumBitrate) throw new UserError('Unsupported bitrate for this server.');
      await ch.setBitrate(kbps * 1000, `Bitrate set by ${i.user.tag}`);
      await refreshPanel(ch, doc, cfg);
      return i.update({ content: `🎚 Bitrate set to **${kbps} kbps**.`, components: [] });
    }
  }

  if (action === 'delno') return i.update({ content: 'Cancelled.', components: [] });
  if (action === 'delyes') {
    const { doc, ch } = await control(i, cfg, member);
    await TempVoice.deleteOne({ _id: doc._id });
    await i.update({ content: '🗑 Deleting the room…', components: [] }).catch(() => {});
    await ch.delete(`Deleted by ${i.user.tag}`).catch((e) => log.warn(`delete room: ${e.message}`));
    return null;
  }
  return null;
};
