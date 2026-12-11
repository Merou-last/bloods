const { StringSelectMenuBuilder, UserSelectMenuBuilder, ActionRowBuilder } = require('discord.js');
const { OpsReport, OpsDraft, nextSeq } = require('../models');
const { can, assert } = require('../core/permissions');
const { embed, COLORS } = require('../core/embeds');
const { id } = require('../core/ids');
const { btn, row, modal, ButtonStyle } = require('../core/ui');
const { EPH, trunc, ts, utc, parseYmdHm, slug } = require('../core/util');
const { UserError } = require('../core/errors');
const { setPath } = require('../core/config');
const { siteSpec } = require('../core/structure');
const { ensureChannelSpec } = require('../core/setup');
const { refreshPanelSoon } = require('../core/panels');

const PAGE = 8;
const guardUse = (cfg, member) => assert(can(member, cfg, 'ops'), 'Operation reports are limited to authorized ranks.');
const guardEdit = (cfg, member) => assert(can(member, cfg, 'opsEdit'), 'Only managers/admins can do that.');
const menuRow = (m) => new ActionRowBuilder().addComponents(m);

const getDraft = (guildId, userId, kind) =>
  OpsDraft.findOneAndUpdate({ guildId, userId, kind }, { $set: { updatedAt: new Date() } }, { upsert: true, new: true });
const patchDraft = (guildId, userId, kind, patch) =>
  OpsDraft.findOneAndUpdate({ guildId, userId, kind }, { $set: { ...patch, updatedAt: new Date() } }, { upsert: true, new: true });

const resultLabel = (r) => (r === 'win' ? '✅ Win' : '❌ Loss');

/* ---------- report wizard ---------- */
function draftView(cfg, d) {
  const site = new StringSelectMenuBuilder().setCustomId(id('ops', 'site')).setPlaceholder('1. Operation / site')
    .addOptions(cfg.opsSites.slice(0, 25).map((s) => ({ label: trunc(s.name, 100), value: s.key, default: d.siteKey === s.key })));
  const res = new StringSelectMenuBuilder().setCustomId(id('ops', 'res')).setPlaceholder('2. Result')
    .addOptions([{ label: 'Win', value: 'win', emoji: '✅', default: d.result === 'win' }, { label: 'Loss', value: 'loss', emoji: '❌', default: d.result === 'loss' }]);
  const lead = new UserSelectMenuBuilder().setCustomId(id('ops', 'lead')).setPlaceholder('3. Operation leader').setMinValues(1).setMaxValues(1);
  if (d.leaderId) lead.setDefaultUsers([d.leaderId]);
  const ppl = new UserSelectMenuBuilder().setCustomId(id('ops', 'ppl')).setPlaceholder('4. Participants (up to 25)').setMinValues(1).setMaxValues(25);
  if (d.participants?.length) ppl.setDefaultUsers(d.participants.slice(0, 25));
  const site0 = cfg.opsSites.find((s) => s.key === d.siteKey);
  return {
    content: '', embeds: [embed(cfg, { title: '📝 New operation report', description:
      `**Site:** ${site0?.name || '-'}\n**Result:** ${d.result ? resultLabel(d.result) : '-'}\n**Leader:** ${d.leaderId ? `<@${d.leaderId}>` : '-'}\n` +
      `**Participants:** ${d.participants?.length ? d.participants.map((u) => `<@${u}>`).join(' ') : '-'}\n\nFill all four, then press **Continue**.` })],
    components: [menuRow(site), menuRow(res), menuRow(lead), menuRow(ppl),
      row(btn(id('ops', 'next'), 'Continue', ButtonStyle.Success, '➡'), btn(id('ops', 'cancel'), 'Cancel', ButtonStyle.Secondary))],
  };
}

const reportEmbed = (cfg, r) => embed(cfg, {
  title: `🎯 Operation report #${r.number} - ${r.operationName || r.siteName}`,
  color: r.result === 'win' ? COLORS.ok : COLORS.bad,
  fields: [
    { name: 'Site', value: r.siteName, inline: true }, { name: 'Result', value: resultLabel(r.result), inline: true },
    { name: 'When (UTC)', value: utc(r.occurredAt), inline: true },
    { name: 'Leader', value: `<@${r.leaderId}>`, inline: true },
    { name: `Participants (${r.participants.length})`, value: trunc(r.participants.map((u) => `<@${u}>`).join(' '), 1000) },
    { name: '⭐ Special Grade', value: r.specialGrade || '-', inline: true },
    { name: 'Reported by', value: `<@${r.createdBy}>`, inline: true },
    ...(r.notes ? [{ name: 'Notes', value: trunc(r.notes, 1000) }] : []),
  ],
  footer: r.editedBy ? `Edited ${utc(r.editedAt)}` : undefined,
});
const reportButtons = (r) => [row(btn(id('ops', 'edit', r.number), 'Edit', ButtonStyle.Secondary, '✏'))];

async function startReport(i, cfg, member) {
  guardUse(cfg, member);
  await OpsDraft.deleteOne({ guildId: i.guildId, userId: i.user.id, kind: 'report' });
  const d = await getDraft(i.guildId, i.user.id, 'report');
  await i.reply({ ...draftView(cfg, d), flags: EPH });
}

async function draftSelect(i, cfg, member, field) {
  guardUse(cfg, member);
  let patch;
  if (field === 'site') patch = { siteKey: i.values[0] };
  else if (field === 'res') patch = { result: i.values[0] };
  else if (field === 'lead') patch = { leaderId: i.users.first().id };
  else patch = { participants: [...new Set(i.users.filter((u) => !u.bot).map((u) => u.id))] };
  const d = await patchDraft(i.guildId, i.user.id, 'report', patch);
  await i.update(draftView(cfg, d));
}

async function next(i, cfg, member) {
  guardUse(cfg, member);
  const d = await OpsDraft.findOne({ guildId: i.guildId, userId: i.user.id, kind: 'report' }).lean();
  if (!d || !d.siteKey || !d.result || !d.leaderId || !d.participants?.length) throw new UserError('Fill the site, result, leader and participants first.');
  await i.showModal(modal(id('ops', 'submit'), 'Operation details', [
    { id: 'name', label: 'Operation name (optional)', required: false, max: 80 },
    { id: 'when', label: 'Date & time (UTC) - blank = now', required: false, max: 16, placeholder: 'YYYY-MM-DD HH:mm' },
    { id: 'grade', label: 'Special Grade (optional)', required: false, max: 150, placeholder: 'Player - reason (per server rules)' },
    { id: 'notes', label: 'Notes', long: true, required: false, max: 900 },
  ]));
}

async function submit(i, cfg, member) {
  guardUse(cfg, member);
  const d = await OpsDraft.findOne({ guildId: i.guildId, userId: i.user.id, kind: 'report' }).lean();
  if (!d || !d.siteKey || !d.result || !d.leaderId || !d.participants?.length) throw new UserError('Your draft expired. Start a new report.');
  const whenRaw = i.fields.getTextInputValue('when').trim();
  const occurredAt = whenRaw ? parseYmdHm(whenRaw) : new Date();
  if (!occurredAt) throw new UserError('Date/time must use `YYYY-MM-DD HH:mm` (UTC).');
  const feed = i.guild.channels.cache.get(cfg.channels.ops_feed);
  if (!feed) throw new UserError('The ops feed channel is missing. Ask an admin to run setup.');
  const site = cfg.opsSites.find((s) => s.key === d.siteKey);
  if (!site) throw new UserError('That site no longer exists.');
  await i.deferReply({ flags: EPH });
  const number = await nextSeq(i.guildId, 'ops');
  const r = await OpsReport.create({
    guildId: i.guildId, number, siteKey: site.key, siteName: site.name, operationName: i.fields.getTextInputValue('name').trim(),
    occurredAt, leaderId: d.leaderId, participants: d.participants, result: d.result,
    notes: i.fields.getTextInputValue('notes').trim(), specialGrade: i.fields.getTextInputValue('grade').trim(), createdBy: i.user.id,
  });
  const msg = await feed.send({ embeds: [reportEmbed(cfg, r)], components: reportButtons(r), allowedMentions: { parse: [] } });
  await OpsReport.updateOne({ _id: r._id }, { $set: { messageId: msg.id, channelId: feed.id } });
  await OpsDraft.deleteOne({ guildId: i.guildId, userId: i.user.id, kind: 'report' });
  await i.editReply(`✅ Report **#${number}** published in <#${feed.id}>.`);
}

async function editPrompt(i, cfg, member, num) {
  guardEdit(cfg, member);
  const r = await OpsReport.findOne({ guildId: i.guildId, number: Number(num) }).lean();
  if (!r) throw new UserError('Report not found.');
  await i.showModal(modal(id('ops', 'editm', num), `Edit report #${num}`, [
    { id: 'result', label: 'Result: win or loss', max: 4, value: r.result },
    { id: 'grade', label: 'Special Grade', required: false, max: 150, value: r.specialGrade },
    { id: 'notes', label: 'Notes', long: true, required: false, max: 900, value: r.notes }]));
}

async function editSubmit(i, cfg, member, num) {
  guardEdit(cfg, member);
  const result = i.fields.getTextInputValue('result').trim().toLowerCase();
  if (!['win', 'loss'].includes(result)) throw new UserError('Result must be `win` or `loss`.');
  await i.deferReply({ flags: EPH });
  const r = await OpsReport.findOneAndUpdate({ guildId: i.guildId, number: Number(num) }, { $set: {
    result, specialGrade: i.fields.getTextInputValue('grade').trim(), notes: i.fields.getTextInputValue('notes').trim(),
    editedBy: i.user.id, editedAt: new Date() } }, { new: true });
  if (!r) throw new UserError('Report not found.');
  const ch = i.guild.channels.cache.get(r.channelId);
  const msg = ch ? await ch.messages.fetch(r.messageId).catch(() => null) : null;
  if (msg) await msg.edit({ embeds: [reportEmbed(cfg, r)], components: reportButtons(r) });
  await i.editReply(`✅ Report #${r.number} updated.`);
}

/* ---------- browsing ---------- */
async function browseView(cfg, d) {
  const q = { guildId: d.guildId };
  if (d.siteKey && d.siteKey !== 'any') q.siteKey = d.siteKey;
  if (d.result && d.result !== 'any') q.result = d.result;
  if (d.filterUser) q.$or = [{ leaderId: d.filterUser }, { participants: d.filterUser }, { createdBy: d.filterUser }];
  const total = await OpsReport.countDocuments(q);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const page = Math.min(d.page || 0, pages - 1);
  const rows = await OpsReport.find(q).sort({ number: -1 }).skip(page * PAGE).limit(PAGE).lean();
  const lines = rows.map((r) => `**#${r.number}** ${resultLabel(r.result)} · ${r.siteName} · ${ts(r.occurredAt, 'd')} · lead <@${r.leaderId}> · ${r.participants.length} members${r.specialGrade ? ' · ⭐' : ''}`);
  const site = new StringSelectMenuBuilder().setCustomId(id('ops', 'bsite')).setPlaceholder('Filter: site')
    .addOptions([{ label: 'Any site', value: 'any', default: !d.siteKey || d.siteKey === 'any' }, ...cfg.opsSites.slice(0, 24).map((s) => ({ label: trunc(s.name, 100), value: s.key, default: d.siteKey === s.key }))]);
  const res = new StringSelectMenuBuilder().setCustomId(id('ops', 'bres')).setPlaceholder('Filter: result')
    .addOptions([{ label: 'Any result', value: 'any', default: !d.result || d.result === 'any' }, { label: 'Win', value: 'win', default: d.result === 'win' }, { label: 'Loss', value: 'loss', default: d.result === 'loss' }]);
  const usr = new UserSelectMenuBuilder().setCustomId(id('ops', 'buser')).setPlaceholder('Filter: leader / member (optional)').setMinValues(0).setMaxValues(1);
  if (d.filterUser) usr.setDefaultUsers([d.filterUser]);
  return {
    content: '', embeds: [embed(cfg, { title: '🔎 Operation reports', description: lines.join('\n') || '*No reports match.*', footer: `Page ${page + 1}/${pages} · ${total} report(s)` })],
    components: [menuRow(site), menuRow(res), menuRow(usr),
      row(btn(id('ops', 'prev'), 'Prev', ButtonStyle.Secondary, '◀').setDisabled(page <= 0), btn(id('ops', 'nextp'), 'Next', ButtonStyle.Secondary, '▶').setDisabled(page >= pages - 1),
        btn(id('ops', 'clear'), 'Clear filters', ButtonStyle.Secondary))],
  };
}

async function browse(i, cfg, member, patch, asReply = false) {
  guardUse(cfg, member);
  const d = await patchDraft(i.guildId, i.user.id, 'browse', patch);
  const view = await browseView(cfg, d);
  return asReply ? i.reply({ ...view, flags: EPH }) : i.update(view);
}

async function addSite(i, cfg, member) {
  guardEdit(cfg, member);
  await i.showModal(modal(id('ops', 'sitem'), 'Add operation site', [{ id: 'name', label: 'Site name', max: 40, placeholder: 'e.g. Pacific Standard' }]));
}
async function addSiteSubmit(i, cfg, member) {
  guardEdit(cfg, member);
  const name = i.fields.getTextInputValue('name').trim();
  const key = slug(name).replace(/-/g, '_');
  if (cfg.opsSites.some((s) => s.key === key)) throw new UserError('That site already exists.');
  if (cfg.opsSites.length >= 25) throw new UserError('Maximum of 25 sites reached.');
  await i.deferReply({ flags: EPH });
  const site = { key, name };
  await setPath(i.guildId, 'opsSites', [...cfg.opsSites, site]);
  if (cfg.categories.operations) await ensureChannelSpec(i.guild, cfg, cfg.categories.operations, siteSpec(site));
  refreshPanelSoon(i.guild, 'ops_report');
  await i.editReply(`✅ Site **${name}** added${cfg.channels[`site_${key}`] ? ` (channel <#${cfg.channels[`site_${key}`]}>)` : ''}.`);
}

exports.handle = async (i, action, args, { cfg, member }) => {
  switch (action) {
    case 'new': return startReport(i, cfg, member);
    case 'site': case 'res': case 'lead': case 'ppl': return draftSelect(i, cfg, member, action);
    case 'next': return next(i, cfg, member);
    case 'cancel': await OpsDraft.deleteOne({ guildId: i.guildId, userId: i.user.id, kind: 'report' }); return i.update({ content: 'Cancelled.', embeds: [], components: [] });
    case 'submit': return submit(i, cfg, member);
    case 'edit': return editPrompt(i, cfg, member, args[0]);
    case 'editm': return editSubmit(i, cfg, member, args[0]);
    case 'browse': return browse(i, cfg, member, { siteKey: 'any', result: 'any', filterUser: null, page: 0 }, true);
    case 'bsite': return browse(i, cfg, member, { siteKey: i.values[0], page: 0 });
    case 'bres': return browse(i, cfg, member, { result: i.values[0], page: 0 });
    case 'buser': return browse(i, cfg, member, { filterUser: i.users.first()?.id || null, page: 0 });
    case 'clear': return browse(i, cfg, member, { siteKey: 'any', result: 'any', filterUser: null, page: 0 });
    case 'prev': case 'nextp': {
      const d = await OpsDraft.findOne({ guildId: i.guildId, userId: i.user.id, kind: 'browse' }).lean();
      return browse(i, cfg, member, { page: Math.max(0, (d?.page || 0) + (action === 'nextp' ? 1 : -1)) });
    }
    case 'addsite': return addSite(i, cfg, member);
    case 'sitem': return addSiteSubmit(i, cfg, member);
  }
};
