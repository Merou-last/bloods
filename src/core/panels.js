const { ActionRowBuilder, StringSelectMenuBuilder, ButtonStyle } = require('discord.js');
const { getConfig, getGroups } = require('./config');
const { embed } = require('./embeds');
const { id } = require('./ids');
const { btn, row } = require('./ui');
const { ts, trunc } = require('./util');
const { Panel, DutySession } = require('../models');
const log = require('./logger');

const S = ButtonStyle;

/** Panel key == config channel key. Each builder returns a message payload. */
const PANELS = {
  rules: { build: async (g, cfg) => ({
    embeds: [embed(cfg, { title: '📜 Server Rules', description: cfg.texts.rules })], components: [] }) },

  create_ticket: { build: async (g, cfg) => ({
    embeds: [embed(cfg, {
      title: '🎫 Support & Tickets',
      description: 'Press a button to open a **private** ticket. Only you and the staff can see it.\n\n' +
        '🛠 **Support** - help with the server or the bot\n🩸 **Join Request** - join Bloods or another group\n❓ **Inquiry / Problem** - questions and reports',
      footer: `Max ${cfg.settings.maxOpenTickets} open tickets per member` })],
    components: [row(
      btn(id('tk', 'open', 'support'), 'Support', S.Primary, '🛠'),
      btn(id('tk', 'open', 'join'), 'Join Request', S.Success, '🩸'),
      btn(id('tk', 'open', 'inquiry'), 'Inquiry / Problem', S.Secondary, '❓'))] }) },

  ask_for_role: { build: async (g, cfg) => {
    const groups = getGroups(cfg).slice(0, 25);
    const menu = new StringSelectMenuBuilder().setCustomId(id('req', 'pick')).setPlaceholder('Choose a group to apply for…')
      .addOptions(groups.map((x) => ({ label: trunc(x.name, 100), value: x.key, description: trunc(`Request to join ${x.name}`, 100) })));
    return {
      embeds: [embed(cfg, {
        title: '🩸 Ask for a Role',
        description: 'Pick the group you want to join. You will fill in a short form and a manager will review it.\n' +
          'Group roles are **never** given automatically.\n\n' + groups.map((x) => `• **${x.name}**`).join('\n') })],
      components: [new ActionRowBuilder().addComponents(menu)] };
  } },

  music: { build: async (g, cfg) => ({
    embeds: [embed(cfg, {
      title: '🎵 Music Player',
      description: '1️⃣ Join **any** voice channel\n2️⃣ Press **Play music** and type a song name or paste a YouTube link\n3️⃣ The bot joins you and posts a **control panel** (pause, skip, volume, loop, queue…) in that voice channel\'s chat.\n\n' +
        `• Up to **${cfg.settings.musicMaxQueue}** songs in the queue • max **${cfg.settings.musicMaxMinutes} min** per song\n• Everyone inside the voice channel can control the music`,
      footer: 'The bot leaves after 2 minutes of silence' })],
    components: [row(btn(id('mu', 'play'), 'Play music', S.Success, '🎵'))] }) },

  duty: { build: async (g, cfg) => {
    const open = await DutySession.find({ guildId: g.id, open: true }).sort({ startedAt: 1 }).lean();
    const shown = open.slice(0, 25).map((s) => `• <@${s.userId}> - since ${ts(s.startedAt, 'R')}`);
    if (open.length > 25) shown.push(`…and ${open.length - 25} more`);
    return {
      embeds: [embed(cfg, {
        title: '🕑 Duty Board',
        description: 'Press **On Duty** when you start and **Off Duty** when you finish.\nTimes are stored in UTC.',
        fields: [{ name: `On duty now (${open.length})`, value: shown.join('\n') || '*Nobody is on duty.*' }] })],
      components: [row(
        btn(id('duty', 'on'), 'On Duty', S.Success, '🟢'),
        btn(id('duty', 'off'), 'Off Duty', S.Danger, '🔴'),
        btn(id('duty', 'me'), 'My Stats', S.Secondary, '📈'),
        btn(id('duty', 'board'), 'Leaderboard (staff)', S.Secondary, '🏆'))] };
  } },

  absence: { build: async (g, cfg) => ({
    embeds: [embed(cfg, {
      title: '🌴 Absence & Vacation',
      description: '**Absence:** 1 to 3 days\n**Vacation:** 7 to 15 days\n\nA manager will approve or reject your request. Dates use `YYYY-MM-DD` (UTC).' })],
    components: [row(
      btn(id('abs', 'new', 'absence'), 'Request Absence', S.Primary, '📝'),
      btn(id('abs', 'new', 'vacation'), 'Request Vacation', S.Success, '🏖'))] }) },

  ops_report: { build: async (g, cfg) => ({
    embeds: [embed(cfg, {
      title: '🎯 Operations & Fights',
      description: 'Authorized ranks can submit reports and browse past results.\n\n' +
        `**Sites:** ${cfg.opsSites.map((x) => x.name).join(', ')}`,
      footer: 'Reports are published in the ops feed' })],
    components: [row(
      btn(id('ops', 'new'), 'New Report', S.Success, '📝'),
      btn(id('ops', 'browse'), 'Browse Reports', S.Primary, '🔎'),
      btn(id('ops', 'addsite'), 'Add Site', S.Secondary, '➕'))] }) },

  punishments: { build: async (g, cfg) => ({
    embeds: [embed(cfg, {
      title: '🔨 Punishments & RP Records',
      description: '**Warn** - rule violation (server or roleplay)\n**Death** - in-roleplay character death only\n\n' +
        'Records are for server/RP administration only and visible to admins.' })],
    components: [row(
      btn(id('pun', 'warn'), 'Issue Warn', S.Danger, '⚠'),
      btn(id('pun', 'death'), 'Record RP Death', S.Secondary, '💀'),
      btn(id('pun', 'view'), 'View Member Record', S.Primary, '🔎'),
      btn(id('pun', 'edit'), 'Edit / Revoke', S.Secondary, '✏'))] }) },

  radio_admin: { build: async (g, cfg) => ({
    embeds: [embed(cfg, {
      title: '📻 Radio Information',
      description: 'Publish or update the radio information of a group. It is posted in that group\'s private radio channel.' })],
    components: [row(btn(id('radio', 'pub'), 'Publish / Update Radio Info', S.Primary, '📻'))] }) },

  bot_setup: { build: async (g, cfg) => ({
    embeds: [embed(cfg, {
      title: '⚙ Bloods Bot Setup',
      description: 'Only the server owner and Admins can use this panel.\n\n' +
        '▶ **Run Setup** - creates missing roles, channels and panels (safe to repeat, never deletes)\n' +
        '🔁 **Sync Permissions** - re-applies the default permissions to every managed channel\n' +
        '🖼 **Refresh Panels** - re-posts / updates every panel message\n' +
        '🛠 **Settings** - role names/colors, texts, limits, add groups\n' +
        '📤 **Export** - JSON list of current roles and channels\n' +
        '🧨 **Rebuild** - deletes managed channels and rebuilds (double confirmation)' })],
    components: [
      row(btn(id('set', 'run'), 'Run Setup', S.Success, '▶'),
        btn(id('set', 'sync'), 'Sync Permissions', S.Primary, '🔁'),
        btn(id('set', 'panels'), 'Refresh Panels', S.Secondary, '🖼')),
      row(btn(id('set', 'cfg'), 'Settings', S.Secondary, '🛠'),
        btn(id('set', 'export'), 'Export', S.Secondary, '📤'),
        btn(id('set', 'rebuild'), 'Rebuild…', S.Danger, '🧨'))] }) },
};
const PANEL_KEYS = Object.keys(PANELS);

const locks = new Map();
function withLock(key, fn) {
  const prev = locks.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  locks.set(key, next);
  next.finally(() => { if (locks.get(key) === next) locks.delete(key); }).catch(() => {});
  return next;
}

/** Create the panel message if missing, otherwise edit it in place. Persisted in MongoDB. */
function ensurePanel(guild, key) {
  return withLock(`${guild.id}:${key}`, async () => {
    const def = PANELS[key];
    if (!def) return null;
    const cfg = await getConfig(guild.id);
    const channel = guild.channels.cache.get(cfg.channels[key]);
    if (!channel || !channel.isTextBased()) return null;
    const payload = await def.build(guild, cfg);
    const doc = await Panel.findOne({ guildId: guild.id, key });
    if (doc && doc.channelId === channel.id) {
      const msg = await channel.messages.fetch(doc.messageId).catch(() => null);
      if (msg) { await msg.edit(payload); return msg; }
    }
    const msg = await channel.send(payload);
    await Panel.findOneAndUpdate({ guildId: guild.id, key }, { channelId: channel.id, messageId: msg.id }, { upsert: true });
    log.info(`Panel "${key}" posted in guild ${guild.id}`);
    return msg;
  });
}

const timers = new Map();
/** Debounced refresh (used after duty toggles etc.) */
function refreshPanelSoon(guild, key, ms = 1500) {
  const k = `${guild.id}:${key}`;
  clearTimeout(timers.get(k));
  timers.set(k, setTimeout(() => {
    timers.delete(k);
    ensurePanel(guild, key).catch((e) => log.warn(`refresh ${key}: ${e.message}`));
  }, ms));
}

module.exports = { PANELS, PANEL_KEYS, ensurePanel, refreshPanelSoon };
