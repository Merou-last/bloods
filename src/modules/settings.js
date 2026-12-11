const { StringSelectMenuBuilder, ActionRowBuilder, AttachmentBuilder } = require('discord.js');
const { GuildConfig } = require('../models');
const { getConfig, setPath, getGroups } = require('../core/config');
const D = require('../config/defaults');
const { isSetupAdmin, assert } = require('../core/permissions');
const { embed, COLORS } = require('../core/embeds');
const { id } = require('../core/ids');
const { btn, row, modal, ButtonStyle } = require('../core/ui');
const { EPH, trunc, slug, isHex, normHex } = require('../core/util');
const { UserError } = require('../core/errors');
const { PANEL_KEYS, ensurePanel } = require('../core/panels');
const setup = require('../core/setup');

const guard = (cfg, member) => assert(isSetupAdmin(member, cfg), 'Only the server owner and Admins can use setup.');

function summarize(rep) {
  const L = [
    `Roles created: **${rep.createdRoles.length}** · Categories: **${rep.createdCategories.length}** · Channels: **${rep.createdChannels.length}**`,
  ];
  if (rep.warnings.length) L.push('', '⚠ **Warnings**', ...[...new Set(rep.warnings)].slice(0, 8).map((w) => `• ${trunc(w, 200)}`));
  if (rep.errors.length) L.push('', '❌ **Errors**', ...rep.errors.slice(0, 8).map((w) => `• ${trunc(w, 200)}`));
  if (!rep.warnings.length && !rep.errors.length) L.push('', '✅ No problems.');
  return trunc(L.join('\n'), 3800);
}

async function refreshAllPanels(guild) {
  for (const k of PANEL_KEYS) await ensurePanel(guild, k).catch(() => {});
}

function settingsMenu(cfg) {
  return {
    flags: EPH,
    embeds: [embed(cfg, { title: '🛠 Settings', description:
      'Role names/colors, texts, limits and extra groups are stored per server.\n' +
      'Channel names can be changed directly in Discord - the bot tracks channels by ID.' })],
    components: [row(
      btn(id('set', 'welcome'), 'Welcome text', ButtonStyle.Secondary, '👋'),
      btn(id('set', 'rules'), 'Rules text', ButtonStyle.Secondary, '📜'),
      btn(id('set', 'roleui'), 'Edit role', ButtonStyle.Secondary, '🎨'),
      btn(id('set', 'addgroup'), 'Add group', ButtonStyle.Secondary, '➕'),
      btn(id('set', 'limits'), 'Limits & color', ButtonStyle.Secondary, '⚙'))],
  };
}

function roleMenus(cfg) {
  const groups = getGroups(cfg).slice(0, 25).map((g) => ({ label: trunc(g.name, 100), value: g.key }));
  const others = [...D.STAFF_ROLES, ...D.BLS_RANKS, ...D.BASE_ROLES].map((r) => ({ label: trunc((cfg.roleOverrides[r.key]?.name) || r.name, 100), value: r.key }));
  return [
    new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(id('set', 'rolepick')).setPlaceholder('Group roles').addOptions(groups)),
    new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(id('set', 'rolepick2')).setPlaceholder('Staff / rank / general roles').addOptions(others)),
  ];
}

async function applyRole(i, cfg, key) {
  const name = i.fields.getTextInputValue('name').trim();
  const colorRaw = i.fields.getTextInputValue('color').trim();
  if (!name) throw new UserError('Name cannot be empty.');
  if (!isHex(colorRaw)) throw new UserError('Color must be a hex code like `#C8102E`.');
  await i.deferReply({ flags: EPH });
  const color = normHex(colorRaw);
  await setPath(i.guildId, 'roleOverrides', { ...cfg.roleOverrides, [key]: { name, color } });
  const role = i.guild.roles.cache.get(cfg.roles[key]);
  let note = '';
  if (role) { try { await role.edit({ name, color }); } catch (e) { note = ` (saved, but the Discord role could not be edited: ${e.message})`; } }
  ensurePanel(i.guild, 'ask_for_role').catch(() => {});
  await i.editReply(`✅ Role **${name}** updated${note}.`);
}

async function addGroup(i, cfg) {
  const name = i.fields.getTextInputValue('name').trim();
  const colorRaw = i.fields.getTextInputValue('color').trim();
  if (!name) throw new UserError('Name cannot be empty.');
  if (!isHex(colorRaw)) throw new UserError('Color must be a hex code like `#C8102E`.');
  const key = slug(name).replace(/-/g, '_');
  if (getGroups(cfg).some((g) => g.key === key)) throw new UserError('A group with that name already exists.');
  if (getGroups(cfg).length >= 25) throw new UserError('Maximum of 25 groups reached.');
  await i.deferReply({ flags: EPH });
  await setPath(i.guildId, 'customGroups', [...cfg.customGroups, { key, name, color: normHex(colorRaw) }]);
  const rep = await setup.runSetup(i.guild);
  await i.editReply({ embeds: [embed(cfg, { title: `✅ Group "${name}" added`, description: summarize(rep) })] });
}

async function doRebuild(i, cfg) {
  await i.deferReply({ flags: EPH });
  const file = new AttachmentBuilder(setup.exportStructure(i.guild), { name: `structure-before-rebuild-${Date.now()}.json` });
  await i.editReply({ content: '📤 Backup of the current structure (keep it). Rebuilding now…', files: [file] });
  const res = await setup.rebuild(i.guild);
  await i.followUp({ flags: EPH, embeds: [embed(cfg, {
    title: '🧨 Rebuild finished', color: res.failed.length ? COLORS.warn : COLORS.ok,
    description: `Deleted **${res.deleted}** channel(s)/categories.${res.failed.length ? `\nCould not delete:\n${res.failed.slice(0, 8).map((f) => `• ${trunc(f, 150)}`).join('\n')}` : ''}\n\n${summarize(res.report)}` })] });
}

exports.handle = async (i, action, args, { cfg, member }) => {
  guard(cfg, member);
  switch (action) {
    case 'run': {
      await i.deferReply({ flags: EPH });
      const rep = await setup.runSetup(i.guild);
      return i.editReply({ embeds: [embed(cfg, { title: '▶ Setup finished', description: summarize(rep), color: rep.errors.length ? COLORS.warn : COLORS.ok })] });
    }
    case 'sync': {
      await i.deferReply({ flags: EPH });
      const r = await setup.syncPermissions(i.guild);
      return i.editReply(`🔁 Permissions re-applied to **${r.synced}** channel(s).${r.errors.length ? `\n${r.errors.slice(0, 5).join('\n')}` : ''}`);
    }
    case 'panels': {
      await i.deferReply({ flags: EPH });
      await refreshAllPanels(i.guild);
      return i.editReply('🖼 Panels refreshed.');
    }
    case 'export': {
      await i.deferReply({ flags: EPH });
      return i.editReply({ content: '📤 Current roles & channels:', files: [new AttachmentBuilder(setup.exportStructure(i.guild), { name: `structure-${Date.now()}.json` })] });
    }
    case 'cfg': return i.reply(settingsMenu(cfg));
    case 'welcome': return i.showModal(modal(id('set', 'welcomem'), 'Welcome message', [
      { id: 'title', label: 'Title', max: 200, value: cfg.texts.welcomeTitle },
      { id: 'desc', label: 'Text ({user} {server} {count} {rules}…)', long: true, max: 1500, value: cfg.texts.welcomeDescription }]));
    case 'welcomem':
      await GuildConfig.updateOne({ guildId: i.guildId }, { $set: { 'texts.welcomeTitle': i.fields.getTextInputValue('title').trim(), 'texts.welcomeDescription': i.fields.getTextInputValue('desc').trim() } });
      return i.reply({ content: '✅ Welcome message saved. Placeholders: `{user}` `{server}` `{count}` `{rules}` `{askRole}` `{tickets}`.', flags: EPH });
    case 'rules': return i.showModal(modal(id('set', 'rulesm'), 'Server rules', [{ id: 'rules', label: 'Rules text', long: true, max: 3500, value: cfg.texts.rules }]));
    case 'rulesm':
      await GuildConfig.updateOne({ guildId: i.guildId }, { $set: { 'texts.rules': i.fields.getTextInputValue('rules').trim() } });
      ensurePanel(i.guild, 'rules').catch(() => {});
      return i.reply({ content: '✅ Rules updated.', flags: EPH });
    case 'roleui': return i.reply({ content: 'Which role do you want to edit?', components: roleMenus(cfg), flags: EPH });
    case 'rolepick': case 'rolepick2': {
      const key = i.values[0];
      const def = getGroups(cfg).find((g) => g.key === key) || [...D.STAFF_ROLES, ...D.BLS_RANKS, ...D.BASE_ROLES].find((r) => r.key === key);
      const cur = { ...def, ...(cfg.roleOverrides[key] || {}) };
      return i.showModal(modal(id('set', 'rolem', key), 'Edit role', [
        { id: 'name', label: 'Role name', max: 100, value: cur.name }, { id: 'color', label: 'Color (hex)', max: 7, value: cur.color }]));
    }
    case 'rolem': return applyRole(i, cfg, args[0]);
    case 'addgroup': return i.showModal(modal(id('set', 'addgroupm'), 'Add a group', [
      { id: 'name', label: 'Group name', max: 60 }, { id: 'color', label: 'Role color (hex)', max: 7, placeholder: '#8E44AD' }]));
    case 'addgroupm': return addGroup(i, cfg);
    case 'limits': return i.showModal(modal(id('set', 'limitsm'), 'Limits & brand color', [
      { id: 'tickets', label: 'Max open tickets per member (1-10)', max: 2, value: String(cfg.settings.maxOpenTickets) },
      { id: 'color', label: 'Brand color (hex)', max: 7, value: cfg.settings.brandColor || D.DEFAULT_BRAND_COLOR }]));
    case 'limitsm': {
      const n = Number(i.fields.getTextInputValue('tickets'));
      const c = i.fields.getTextInputValue('color').trim();
      if (!Number.isInteger(n) || n < 1 || n > 10) throw new UserError('Ticket limit must be 1-10.');
      if (!isHex(c)) throw new UserError('Color must be a hex code.');
      await i.deferReply({ flags: EPH });
      await setPath(i.guildId, 'settings', { ...cfg.settings, maxOpenTickets: n, brandColor: normHex(c) });
      await refreshAllPanels(i.guild);
      return i.editReply('✅ Saved and panels refreshed.');
    }
    case 'rebuild': {
      const plan = await setup.rebuildPlan(i.guild);
      const list = plan.channels.map((c) => `#${c.name}`).concat(plan.categories.map((c) => `[${c.name}]`));
      return i.reply({ flags: EPH, embeds: [embed(cfg, { title: '🧨 Rebuild - review carefully', color: COLORS.bad, description:
        `This will **delete ${list.length} channel(s)/categor(ies)** created by the bot (including ticket channels and temporary rooms inside them):\n` +
        `\`\`\`${trunc(list.join(', ') || 'nothing', 1500)}\`\`\`\n` +
        '• **Deleted channels lose their messages permanently - this cannot be undone.**\n• Roles, members, the server itself, other channels and database records are **not** deleted.\n' +
        '• A JSON backup of the current structure is attached before deleting.\n• Open tickets are marked closed without transcript.\n\nStep 1 of 2.' })],
      components: [row(btn(id('set', 'rb1'), 'I understand - continue (1/2)', ButtonStyle.Danger), btn(id('set', 'rbx'), 'Cancel', ButtonStyle.Secondary))] });
    }
    case 'rbx': return i.update({ content: 'Rebuild cancelled.', embeds: [], components: [] });
    case 'rb1': return i.showModal(modal(id('set', 'rb2'), 'Final confirmation (2/2)', [
      { id: 'confirm', label: 'Type REBUILD to confirm', max: 7, placeholder: 'REBUILD' }]));
    case 'rb2': {
      if (i.fields.getTextInputValue('confirm').trim() !== 'REBUILD') throw new UserError('Confirmation text did not match. Nothing was deleted.');
      return doRebuild(i, cfg);
    }
  }
};
