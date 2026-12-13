const mongoose = require('mongoose');
const { Schema, model } = mongoose;
const { Mixed } = Schema.Types;

const GuildConfig = model('GuildConfig', new Schema({
  guildId: { type: String, required: true, unique: true },
  setupDone: { type: Boolean, default: false },
  setupAt: Date,
  roles: Mixed,          // key -> role id
  channels: Mixed,       // key -> channel id
  categories: Mixed,     // key -> category id
  roleOverrides: Mixed,  // key -> { name, color }
  customGroups: Mixed,   // [{ key, name, color }]
  opsSites: Mixed,       // [{ key, name }]
  texts: Mixed,          // overrides of defaults.TEXTS
  settings: Mixed,       // overrides of defaults.SETTINGS (+ brandColor)
  managed: { channels: [String], categories: [String] }, // objects created by the bot
}, { timestamps: true, minimize: false }));

const Panel = model('Panel', new Schema({
  guildId: String, key: String, channelId: String, messageId: String,
}).index({ guildId: 1, key: 1 }, { unique: true }).index({ guildId: 1, messageId: 1 }));

const DutySession = model('DutySession', new Schema({
  guildId: { type: String, required: true }, userId: { type: String, required: true },
  startedAt: { type: Date, required: true }, endedAt: Date, durationMs: Number,
  open: { type: Boolean, default: true },
}).index({ guildId: 1, userId: 1 }, { unique: true, partialFilterExpression: { open: true } })
  .index({ guildId: 1, startedAt: -1 }));

const RoleRequest = model('RoleRequest', new Schema({
  guildId: String, number: Number, userId: String, groupKey: String, groupName: String,
  character: String, reason: String, info: String,
  status: { type: String, enum: ['pending', 'accepted', 'rejected'], default: 'pending' },
  reviewerId: String, decisionNote: String, decidedAt: Date, messageId: String, channelId: String,
}, { timestamps: true }).index({ guildId: 1, number: 1 }, { unique: true }).index({ guildId: 1, userId: 1, status: 1 }));

const Ticket = model('Ticket', new Schema({
  guildId: String, number: Number, userId: String, type: String, channelId: String,
  status: { type: String, enum: ['open', 'closed'], default: 'open' },
  claimedBy: String, openedAt: { type: Date, default: Date.now }, closedAt: Date, closedBy: String,
}).index({ guildId: 1, number: 1 }, { unique: true }).index({ channelId: 1 }).index({ guildId: 1, userId: 1, status: 1 }));

const Absence = model('Absence', new Schema({
  guildId: String, number: Number, userId: String, kind: { type: String, enum: ['absence', 'vacation'] },
  reason: String, startDate: Date, endDate: Date, days: Number,
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
  reviewerId: String, decisionNote: String, decidedAt: Date, messageId: String, channelId: String,
}, { timestamps: true }).index({ guildId: 1, number: 1 }, { unique: true }).index({ guildId: 1, userId: 1, status: 1 }));

const OpsReport = model('OpsReport', new Schema({
  guildId: String, number: Number, siteKey: String, siteName: String, operationName: String,
  occurredAt: Date, leaderId: String, participants: [String], result: { type: String, enum: ['win', 'loss'] },
  notes: String, specialGrade: String, createdBy: String, messageId: String, channelId: String,
  editedBy: String, editedAt: Date,
}, { timestamps: true }).index({ guildId: 1, number: 1 }, { unique: true }).index({ guildId: 1, siteKey: 1, result: 1 }));

// Wizard state for report creation / browsing (survives restarts, auto-expires after 1h)
const OpsDraft = model('OpsDraft', new Schema({
  guildId: String, userId: String, kind: { type: String, enum: ['report', 'browse'] },
  siteKey: String, result: String, leaderId: String, participants: [String],
  filterUser: String, page: { type: Number, default: 0 },
  updatedAt: { type: Date, default: Date.now, expires: 3600 },
}).index({ guildId: 1, userId: 1, kind: 1 }, { unique: true }));

const Punishment = model('Punishment', new Schema({
  guildId: String, number: Number, type: { type: String, enum: ['warn', 'death'] }, targetId: String,
  characterName: String, reason: String, notes: String, issuerId: String,
  status: { type: String, enum: ['active', 'revoked'], default: 'active' },
  history: [{ at: Date, by: String, action: String, from: String, to: String }],
}, { timestamps: true }).index({ guildId: 1, number: 1 }, { unique: true }).index({ guildId: 1, targetId: 1 }));

const TempVoice = model('TempVoice', new Schema({
  guildId: String, channelId: String, ownerId: String, kind: { type: String, default: 'standard' },
  panelMessageId: String, createdAt: { type: Date, default: Date.now },
}).index({ guildId: 1, ownerId: 1, kind: 1 }, { unique: true }).index({ channelId: 1 }, { unique: true }));

const RadioInfo = model('RadioInfo', new Schema({
  guildId: String, groupKey: String, frequency: String, details: String, updatedBy: String,
  channelId: String, messageId: String,
}, { timestamps: true }).index({ guildId: 1, groupKey: 1 }, { unique: true }));

const Counter = model('Counter', new Schema({
  guildId: String, key: String, seq: { type: Number, default: 0 },
}).index({ guildId: 1, key: 1 }, { unique: true }));

/** Per-server auto-increment number (tickets, requests, reports...) */
async function nextSeq(guildId, key) {
  const d = await Counter.findOneAndUpdate({ guildId, key }, { $inc: { seq: 1 } }, { upsert: true, new: true });
  return d.seq;
}

module.exports = {
  GuildConfig, Panel, DutySession, RoleRequest, Ticket, Absence, OpsReport, OpsDraft,
  Punishment, TempVoice, RadioInfo, Counter, nextSeq,
};
