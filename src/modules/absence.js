const { Absence, nextSeq } = require('../models');
const { can, isOwner, assert } = require('../core/permissions');
const { embed, COLORS } = require('../core/embeds');
const { id } = require('../core/ids');
const { btn, row, modal, ButtonStyle } = require('../core/ui');
const { EPH, trunc, ts, parseYmd, utcDate } = require('../core/util');
const { UserError } = require('../core/errors');
const { isGroupMember } = require('../core/permissions');

const LIMITS = { absence: [1, 3], vacation: [7, 15] };
const LABEL = { absence: 'Absence', vacation: 'Vacation' };

async function open(i, cfg, member, kind) {
  assert(LIMITS[kind], 'Unknown request type.');
  assert(isGroupMember(member, cfg), 'Only group members and staff can request time off.');
  const [min, max] = LIMITS[kind];
  await i.showModal(modal(id('abs', 'submit', kind), `${LABEL[kind]} request (${min}-${max} days)`, [
    { id: 'start', label: 'First day (YYYY-MM-DD, UTC)', placeholder: utcDate(new Date()), max: 10, min: 10 },
    { id: 'end', label: 'Last day (YYYY-MM-DD, UTC)', max: 10, min: 10 },
    { id: 'reason', label: 'Reason', long: true, max: 800 },
  ]));
}

const absEmbed = (cfg, a, color) => embed(cfg, {
  title: `${a.kind === 'vacation' ? '🏖' : '📝'} ${LABEL[a.kind]} request #${a.number}`, color,
  fields: [
    { name: 'Member', value: `<@${a.userId}>`, inline: true },
    { name: 'Dates (UTC)', value: `${utcDate(a.startDate)} → ${utcDate(a.endDate)} (${a.days} day${a.days > 1 ? 's' : ''})`, inline: true },
    { name: 'Reason', value: trunc(a.reason, 1000) },
    ...(a.status !== 'pending' ? [
      { name: a.status === 'approved' ? '✅ Approved by' : '❌ Rejected by', value: `<@${a.reviewerId}> ${ts(a.decidedAt, 'R')}`, inline: true },
      ...(a.decisionNote ? [{ name: 'Note', value: trunc(a.decisionNote, 500) }] : [])] : []),
  ],
});

async function submit(i, cfg, member, kind) {
  assert(LIMITS[kind], 'Unknown request type.');
  const start = parseYmd(i.fields.getTextInputValue('start'));
  const end = parseYmd(i.fields.getTextInputValue('end'));
  if (!start || !end) throw new UserError('Dates must use the format `YYYY-MM-DD`.');
  if (end < start) throw new UserError('The last day cannot be before the first day.');
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  if (start < today) throw new UserError('The first day cannot be in the past (UTC).');
  if (start - today > 90 * 864e5) throw new UserError('The first day cannot be more than 90 days ahead.');
  const days = Math.round((end - start) / 864e5) + 1;
  const [min, max] = LIMITS[kind];
  if (days < min || days > max) throw new UserError(`${LABEL[kind]} must be between ${min} and ${max} days (you asked for ${days}).`);
  const clash = await Absence.findOne({ guildId: i.guildId, userId: i.user.id, status: { $in: ['pending', 'approved'] }, startDate: { $lte: end }, endDate: { $gte: start } }).lean();
  if (clash) throw new UserError(`You already have a request (#${clash.number}) that overlaps these dates.`);
  const pending = await Absence.countDocuments({ guildId: i.guildId, userId: i.user.id, status: 'pending' });
  if (pending >= 2) throw new UserError('You already have 2 pending requests.');
  const channel = i.guild.channels.cache.get(cfg.channels.absence_requests);
  if (!channel) throw new UserError('The approvals channel is missing. Ask an admin to run setup.');
  await i.deferReply({ flags: EPH });
  const number = await nextSeq(i.guildId, 'absence');
  const a = await Absence.create({ guildId: i.guildId, number, userId: i.user.id, kind, reason: i.fields.getTextInputValue('reason').trim(), startDate: start, endDate: end, days });
  const mgr = cfg.roles.manager;
  const msg = await channel.send({
    content: mgr ? `<@&${mgr}>` : undefined, allowedMentions: { roles: mgr ? [mgr] : [] },
    embeds: [absEmbed(cfg, a, COLORS.warn)],
    components: [row(btn(id('abs', 'ok', number), 'Approve', ButtonStyle.Success, '✅'), btn(id('abs', 'no', number), 'Reject', ButtonStyle.Danger, '❌'))],
  });
  await Absence.updateOne({ _id: a._id }, { $set: { messageId: msg.id, channelId: channel.id } });
  await i.editReply(`✅ ${LABEL[kind]} request **#${number}** sent for approval.`);
}

async function dm(i, userId, text) {
  try { const u = await i.client.users.fetch(userId); await u.send(text); } catch { /* DMs closed */ }
}

async function guard(i, cfg, member, num) {
  assert(can(member, cfg, 'absenceReview'), 'Only managers can review these requests.');
  const cur = await Absence.findOne({ guildId: i.guildId, number: Number(num) }).lean();
  if (!cur || cur.status !== 'pending') throw new UserError('This request was already handled.');
  if (cur.userId === i.user.id && !isOwner(member)) throw new UserError('You cannot review your own request.');
}

async function decide(i, cfg, member, num, status, note = '') {
  await i.deferUpdate();
  const a = await Absence.findOneAndUpdate({ guildId: i.guildId, number: Number(num), status: 'pending' },
    { $set: { status, reviewerId: i.user.id, decidedAt: new Date(), decisionNote: note } }, { new: true });
  if (!a) return i.followUp({ content: '❌ This request was already handled.', flags: EPH });
  await i.editReply({ embeds: [absEmbed(cfg, a, status === 'approved' ? COLORS.ok : COLORS.bad)], components: [] });
  await dm(i, a.userId, `${status === 'approved' ? '✅' : '❌'} Your ${LABEL[a.kind].toLowerCase()} request #${a.number} (${utcDate(a.startDate)} → ${utcDate(a.endDate)}) was **${status}** in **${i.guild.name}**.${note ? `\nNote: ${note}` : ''}`);
}

exports.handle = async (i, action, args, { cfg, member }) => {
  if (action === 'new') return open(i, cfg, member, args[0]);
  if (action === 'submit') return submit(i, cfg, member, args[0]);
  if (action === 'ok') { await guard(i, cfg, member, args[0]); return decide(i, cfg, member, args[0], 'approved'); }
  if (action === 'no') {
    await guard(i, cfg, member, args[0]);
    return i.showModal(modal(id('abs', 'nom', args[0]), `Reject request #${args[0]}`, [{ id: 'note', label: 'Reason (sent to the member)', long: true, required: false, max: 500 }]));
  }
  if (action === 'nom') { await guard(i, cfg, member, args[0]); return decide(i, cfg, member, args[0], 'rejected', i.fields.getTextInputValue('note').trim()); }
};
