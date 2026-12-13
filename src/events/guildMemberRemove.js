const { DutySession } = require('../models');
const log = require('../core/logger');

/** A member who leaves while on duty must not keep a ghost session. */
module.exports = async (member) => {
  const now = new Date();
  const s = await DutySession.findOneAndUpdate({ guildId: member.guild.id, userId: member.id, open: true }, { $set: { open: false, endedAt: now } }, { new: false });
  if (s) { await DutySession.updateOne({ _id: s._id }, { $set: { durationMs: now - s.startedAt } }); log.info(`Closed duty session of departed member ${member.id}`); }
};
