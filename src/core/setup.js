const { ChannelType, PermissionFlagsBits: P, OverwriteType } = require('discord.js');
const log = require('./logger');
const { getConfig, getRoleDefs } = require('./config');
const { buildStructure, overwritesFor } = require('./structure');
const { ensurePanel, PANEL_KEYS } = require('./panels');
const { GuildConfig, Panel, Ticket, TempVoice } = require('../models');
const { UserError } = require('./errors');

const REQUIRED = [P.ManageRoles, P.ManageChannels, P.ViewChannel, P.SendMessages, P.EmbedLinks, P.AttachFiles,
  P.ReadMessageHistory, P.ManageMessages, P.MoveMembers, P.MuteMembers];

function missingPerms(guild) {
  const me = guild.members.me;
  return Object.entries(P).filter(([, v]) => REQUIRED.includes(v) && !me.permissions.has(v)).map(([k]) => k);
}
const nm = (spec) => (spec.type === 'voice' ? spec.name : spec.name.toLowerCase().replace(/\s+/g, '-'));
const newReport = () => ({ createdRoles: [], createdCategories: [], createdChannels: [], warnings: [], errors: [] });

async function ensureRoles(guild, cfg, report) {
  await guild.roles.fetch();
  const me = guild.members.me;
  const roles = { ...cfg.roles };
  for (const def of getRoleDefs(cfg)) {
    let role = roles[def.key] && guild.roles.cache.get(roles[def.key]);
    if (!role) role = guild.roles.cache.find((r) => r.name === def.name && !r.managed && r.id !== guild.id);
    if (!role) {
      try {
        role = await guild.roles.create({
          name: def.name, color: def.color, hoist: !!def.hoist, mentionable: false,
          permissions: (def.perms || []).filter((p) => me.permissions.has(p)), reason: 'Bloods setup',
        });
        report.createdRoles.push(def.name);
      } catch (e) {
        report.errors.push(`Role "${def.name}": ${e.message}`);
        continue;
      }
    }
    if (role.position >= me.roles.highest.position) {
      report.warnings.push(`Role "${role.name}" is above the bot's role - the bot cannot assign it. Move the bot role higher.`);
    }
    roles[def.key] = role.id;
  }
  await GuildConfig.updateOne({ guildId: guild.id }, { $set: { roles } });
}

/** Find or create one channel (by saved id, then by name inside the category). */
async function ensureChannelSpec(guild, cfg, categoryId, spec, report) {
  let ch = guild.channels.cache.get(cfg.channels[spec.key]);
  if (!ch) ch = guild.channels.cache.find((c) => c.parentId === categoryId && c.name === nm(spec) &&
    (spec.type === 'voice' ? c.type === ChannelType.GuildVoice : c.type === ChannelType.GuildText));
  if (!ch) {
    ch = await guild.channels.create({
      name: spec.name,
      type: spec.type === 'voice' ? ChannelType.GuildVoice : ChannelType.GuildText,
      parent: categoryId,
      topic: spec.type === 'voice' ? undefined : spec.topic,
      permissionOverwrites: overwritesFor(guild, cfg, spec, guild.client.user.id),
      reason: 'Bloods setup',
    });
    await GuildConfig.updateOne({ guildId: guild.id }, { $addToSet: { 'managed.channels': ch.id } });
    report?.createdChannels.push(spec.name);
  }
  if (cfg.channels[spec.key] !== ch.id) {
    await GuildConfig.updateOne({ guildId: guild.id }, { $set: { [`channels.${spec.key}`]: ch.id } });
    cfg.channels[spec.key] = ch.id;
  }
  return ch;
}

async function ensureStructure(guild, cfg, report) {
  await guild.channels.fetch();
  for (const cat of buildStructure(cfg)) {
    let category = guild.channels.cache.get(cfg.categories[cat.key]);
    if (!category) category = guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name === cat.name);
    try {
      if (!category) {
        category = await guild.channels.create({
          name: cat.name, type: ChannelType.GuildCategory,
          permissionOverwrites: overwritesFor(guild, cfg, { ...cat, kind: 'category' }, guild.client.user.id),
          reason: 'Bloods setup',
        });
        await GuildConfig.updateOne({ guildId: guild.id }, { $addToSet: { 'managed.categories': category.id } });
        report.createdCategories.push(cat.name);
      }
      if (cfg.categories[cat.key] !== category.id) {
        await GuildConfig.updateOne({ guildId: guild.id }, { $set: { [`categories.${cat.key}`]: category.id } });
        cfg.categories[cat.key] = category.id;
      }
    } catch (e) {
      report.errors.push(`Category "${cat.name}": ${e.message}`);
      continue;
    }
    for (const spec of cat.channels) {
      try { await ensureChannelSpec(guild, cfg, category.id, spec, report); }
      catch (e) { report.errors.push(`Channel "${spec.name}": ${e.message}`); log.warn(`create ${spec.name}: ${e.message}`); }
    }
  }
}

/** Private #bloods-setup channel (owner + Admin role + bot only). Created on bot start; no commands needed. */
async function ensureSetupChannel(guild) {
  let cfg = await getConfig(guild.id);
  let ch = guild.channels.cache.get(cfg.channels.bot_setup);
  const botId = guild.client.user.id;
  const ow = [
    { id: guild.roles.everyone.id, type: OverwriteType.Role, deny: [P.ViewChannel] },
    { id: botId, type: OverwriteType.Member, allow: [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory, P.ManageMessages] },
    { id: guild.ownerId, type: OverwriteType.Member, allow: [P.ViewChannel, P.ReadMessageHistory] },
  ];
  if (cfg.roles.admin) ow.push({ id: cfg.roles.admin, type: OverwriteType.Role, allow: [P.ViewChannel, P.ReadMessageHistory] });
  if (!ch) {
    await guild.channels.fetch();
    let cat = guild.channels.cache.get(cfg.categories.setup);
    if (!cat) {
      cat = await guild.channels.create({ name: '━━━ ⚙ BOT SETUP ━━━', type: ChannelType.GuildCategory, permissionOverwrites: ow, reason: 'Bloods bot' });
      await GuildConfig.updateOne({ guildId: guild.id }, { $set: { 'categories.setup': cat.id } });
    }
    ch = await guild.channels.create({ name: '⚙┃bloods-setup', type: ChannelType.GuildText, parent: cat.id, permissionOverwrites: ow, topic: 'Owner/Admin only.', reason: 'Bloods bot' });
    await GuildConfig.updateOne({ guildId: guild.id }, { $set: { 'channels.bot_setup': ch.id } });
    log.info(`Created setup channel in guild ${guild.id}`);
  } else if (cfg.roles.admin && !ch.permissionOverwrites.cache.has(cfg.roles.admin)) {
    await ch.permissionOverwrites.edit(cfg.roles.admin, { ViewChannel: true, ReadMessageHistory: true }).catch(() => {});
  }
  await ensurePanel(guild, 'bot_setup');
  return ch;
}

/** Idempotent: creates only what is missing. Never deletes. */
async function runSetup(guild) {
  const missing = missingPerms(guild);
  if (missing.length) throw new UserError(`The bot is missing permissions: ${missing.join(', ')}.`);
  const report = newReport();
  let cfg = await getConfig(guild.id);
  await ensureRoles(guild, cfg, report);
  cfg = await getConfig(guild.id);
  await ensureStructure(guild, cfg, report);
  cfg = await getConfig(guild.id);
  await ensureSetupChannel(guild).catch((e) => report.errors.push(`Setup channel: ${e.message}`));
  for (const key of PANEL_KEYS) {
    try { await ensurePanel(guild, key); } catch (e) { report.errors.push(`Panel "${key}": ${e.message}`); }
  }
  await GuildConfig.updateOne({ guildId: guild.id }, { $set: { setupDone: true, setupAt: new Date() } });
  return report;
}

/** Re-apply default overwrites to every managed category/channel (explicit admin action). */
async function syncPermissions(guild) {
  const cfg = await getConfig(guild.id);
  await guild.channels.fetch();
  const botId = guild.client.user.id;
  let n = 0; const errors = [];
  for (const cat of buildStructure(cfg)) {
    const targets = [[cfg.categories[cat.key], { ...cat, kind: 'category' }], ...cat.channels.map((c) => [cfg.channels[c.key], c])];
    for (const [chId, spec] of targets) {
      const ch = guild.channels.cache.get(chId);
      if (!ch) continue;
      try { await ch.permissionOverwrites.set(overwritesFor(guild, cfg, spec, botId), 'Bloods permission sync'); n++; }
      catch (e) { errors.push(`${ch.name}: ${e.message}`); }
    }
  }
  return { synced: n, errors };
}

function exportStructure(guild) {
  const roles = guild.roles.cache.filter((r) => r.id !== guild.id).map((r) => ({
    id: r.id, name: r.name, color: r.hexColor, position: r.position, managed: r.managed, permissions: r.permissions.bitfield.toString(),
  }));
  const channels = guild.channels.cache.map((c) => ({
    id: c.id, name: c.name, type: ChannelType[c.type], parentId: c.parentId, position: c.rawPosition,
    overwrites: (c.permissionOverwrites?.cache || []).map((o) => ({ id: o.id, type: o.type, allow: o.allow.bitfield.toString(), deny: o.deny.bitfield.toString() })),
  }));
  return Buffer.from(JSON.stringify({ guild: { id: guild.id, name: guild.name }, exportedAt: new Date().toISOString(), roles, channels }, null, 2));
}

/** What a rebuild would delete: bot-created channels + everything inside bot-created categories (except the setup channel). */
async function rebuildPlan(guild) {
  const cfg = await getConfig(guild.id);
  const doc = await GuildConfig.findOne({ guildId: guild.id }).lean();
  await guild.channels.fetch();
  const managedCh = new Set(doc?.managed?.channels || []);
  const managedCat = new Set(doc?.managed?.categories || []);
  const keepCh = cfg.channels.bot_setup;
  const keepCat = cfg.categories.setup;
  const channels = guild.channels.cache.filter((c) => c.type !== ChannelType.GuildCategory && c.id !== keepCh &&
    (managedCh.has(c.id) || managedCat.has(c.parentId)));
  const categories = guild.channels.cache.filter((c) => c.type === ChannelType.GuildCategory && c.id !== keepCat && managedCat.has(c.id));
  return { channels: [...channels.values()], categories: [...categories.values()] };
}

async function rebuild(guild) {
  const missing = missingPerms(guild);
  if (missing.length) throw new UserError(`The bot is missing permissions: ${missing.join(', ')}. Nothing was deleted.`);
  const plan = await rebuildPlan(guild);
  const failed = [];
  for (const ch of [...plan.channels, ...plan.categories]) {
    try { if (!ch.deletable) throw new Error('not deletable'); await ch.delete('Bloods rebuild'); }
    catch (e) { failed.push(`${ch.name}: ${e.message}`); }
  }
  const cfg = await getConfig(guild.id);
  const keep = { channels: {}, categories: {} };
  if (cfg.channels.bot_setup) keep.channels.bot_setup = cfg.channels.bot_setup;
  if (cfg.categories.setup) keep.categories.setup = cfg.categories.setup;
  await GuildConfig.updateOne({ guildId: guild.id }, { $set: {
    channels: keep.channels, categories: keep.categories, 'managed.channels': [], 'managed.categories': [], setupDone: false } });
  await Panel.deleteMany({ guildId: guild.id, key: { $ne: 'bot_setup' } });
  await TempVoice.deleteMany({ guildId: guild.id });
  await Ticket.updateMany({ guildId: guild.id, status: 'open' }, { $set: { status: 'closed', closedAt: new Date() } });
  const report = await runSetup(guild);
  return { deleted: plan.channels.length + plan.categories.length - failed.length, failed, report };
}

module.exports = {
  missingPerms, ensureRoles, ensureChannelSpec, ensureStructure, ensureSetupChannel,
  runSetup, syncPermissions, exportStructure, rebuildPlan, rebuild,
};
