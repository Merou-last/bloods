const { PermissionFlagsBits } = require('discord.js');
const D = require('../config/defaults');
const { getGroups } = require('./config');
const { UserError } = require('./errors');

const isOwner = (member) => member.guild.ownerId === member.id;
const hasRoleKey = (member, cfg, keys) =>
  keys.some((k) => cfg.roles[k] && member.roles.cache.has(cfg.roles[k]));

/** Permission by AUTH key (see config/defaults.js). The server owner always passes. */
const can = (member, cfg, authKey) => isOwner(member) || hasRoleKey(member, cfg, D.AUTH[authKey] || []);

/** May run setup/rebuild/settings: owner, Admin role, or anyone who already has Administrator. */
const isSetupAdmin = (member, cfg) =>
  isOwner(member) || hasRoleKey(member, cfg, ['admin']) || member.permissions.has(PermissionFlagsBits.Administrator);

const STAFF_KEYS = ['admin', 'manager', 'staff', 'ops_officer'];
const BLS_KEYS = D.BLS_RANKS.map((r) => r.key);
/** Group members (any group or BLS rank) or staff. */
const isGroupMember = (member, cfg) =>
  isOwner(member) || hasRoleKey(member, cfg, [...getGroups(cfg).map((g) => g.key), ...BLS_KEYS, ...STAFF_KEYS]);

function assert(ok, message = 'You do not have permission to do that.') {
  if (!ok) throw new UserError(message);
}
module.exports = { isOwner, hasRoleKey, can, isSetupAdmin, isGroupMember, assert, STAFF_KEYS, BLS_KEYS };
