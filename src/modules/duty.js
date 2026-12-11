const { DutySession } = require('../models');
const { embed, COLORS } = require('../core/embeds');
const { can, isGroupMember, assert } = require('../core/permissions');
const { sendLog } = require('../core/logchannel');
const { refreshPanelSoon } = require('../core/panels');
const { EPH, utc, ts, dur } = require('../core/util');

async function on(i, cfg, member) {
  assert(isGroupMember(member, cfg), 'Only group members and staff can use the duty system.');
  await i.deferReply({ flags: EPH });
  const startedAt = new Date();
  try {
    await DutySession.create({ guildId: i.guildId, userId: i.user.id, startedAt, open: true });
  } catch (e) {
    if (e.code === 11000) {
      const s = await DutySession.findOne({ guildId: i.guildId, userId: i.user.id, open: true }).lean();
      return i.editReply(`❌ You are already on duty since ${s ? ts(s.startedAt, 'R') : 'earlier'}.`);
    }
    throw e;
  }
  await i.editReply(`🟢 You are now **On Duty** (started ${utc(startedAt)}).`);
  await sendLog(i.guild, cfg, 'duty_logs', { embeds: [embed(cfg, {
    title: '🟢 On Duty', color: COLORS.ok, description: `<@${i.user.id}>`, footer: `Started ${utc(startedAt)}` })] });
  refreshPanelSoon(i.guild, 'duty');
}

async function off(i, cfg) {
  await i.deferReply({ flags: EPH });
  const endedAt = new Date();
  const s = await DutySession.findOneAndUpdate(
    { guildId: i.guildId, userId: i.user.id, open: true }, { $set: { open: false, endedAt } }, { new: false });
  if (!s) return i.editReply('❌ You are not on duty.');
  const ms = endedAt - s.startedAt;
  await DutySession.updateOne({ _id: s._id }, { $set: { durationMs: ms } });
  await i.editReply(`🔴 You are now **Off Duty**. Session length: **${dur(ms)}**.`);
  await sendLog(i.guild, cfg, 'duty_logs', { embeds: [embed(cfg, {
    title: '🔴 Off Duty', color: COLORS.bad, description: `<@${i.user.id}> - **${dur(ms)}**`,
    footer: `${utc(s.startedAt)} → ${utc(endedAt)}` })] });
  refreshPanelSoon(i.guild, 'duty');
}

async function me(i, cfg) {
  await i.deferReply({ flags: EPH });
  const now = Date.now();
  const sessions = await DutySession.find({ guildId: i.guildId, userId: i.user.id }).sort({ startedAt: -1 }).limit(20000).lean();
  const sum = (since) => sessions.reduce((t, s) => {
    const end = s.open ? now : s.endedAt?.getTime() ?? now;
    const start = Math.max(s.startedAt.getTime(), since);
    return t + Math.max(0, end - start);
  }, 0);
  const startOfDay = new Date(); startOfDay.setUTCHours(0, 0, 0, 0);
  const active = sessions.find((s) => s.open);
  await i.editReply({ embeds: [embed(cfg, {
    title: '📈 Your duty stats',
    description: active ? `🟢 On duty since ${ts(active.startedAt, 'R')}` : '🔴 Not on duty',
    fields: [
      { name: 'Today (UTC)', value: dur(sum(startOfDay.getTime())), inline: true },
      { name: 'Last 7 days', value: dur(sum(now - 7 * 864e5)), inline: true },
      { name: 'Last 30 days', value: dur(sum(now - 30 * 864e5)), inline: true },
      { name: 'All time', value: dur(sum(0)), inline: true },
      { name: 'Sessions', value: String(sessions.length), inline: true },
    ] })] });
}

async function board(i, cfg, member) {
  assert(can(member, cfg, 'dutyStats'), 'The leaderboard is limited to staff.');
  await i.deferReply({ flags: EPH });
  const since = new Date(Date.now() - 7 * 864e5);
  const now = new Date();
  const rows = await DutySession.aggregate([
    { $match: { guildId: i.guildId, startedAt: { $gte: since } } },
    { $group: { _id: '$userId', total: { $sum: { $ifNull: ['$durationMs', { $subtract: [now, '$startedAt'] }] } }, sessions: { $sum: 1 } } },
    { $sort: { total: -1 } }, { $limit: 15 },
  ]);
  const lines = rows.map((r, n) => `**${n + 1}.** <@${r._id}> - ${dur(r.total)} (${r.sessions} sessions)`);
  await i.editReply({ embeds: [embed(cfg, { title: '🏆 Duty leaderboard - last 7 days', description: lines.join('\n') || '*No data yet.*' })] });
}

exports.handle = async (i, action, args, { cfg, member }) => {
  if (action === 'on') return on(i, cfg, member);
  if (action === 'off') return off(i, cfg);
  if (action === 'me') return me(i, cfg);
  if (action === 'board') return board(i, cfg, member);
};
