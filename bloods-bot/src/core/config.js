const { GuildConfig } = require('../models');
const D = require('../config/defaults');

function hydrate(doc) {
  return {
    ...doc,
    roles: doc.roles || {},
    channels: doc.channels || {},
    categories: doc.categories || {},
    roleOverrides: doc.roleOverrides || {},
    customGroups: doc.customGroups || [],
    texts: { ...D.TEXTS, ...(doc.texts || {}) },
    settings: { ...D.SETTINGS, ...(doc.settings || {}) },
    opsSites: doc.opsSites && doc.opsSites.length ? doc.opsSites : D.DEFAULT_OPS_SITES,
  };
}

async function getConfig(guildId) {
  const doc = await GuildConfig.findOneAndUpdate(
    { guildId }, { $setOnInsert: { guildId } }, { upsert: true, new: true, lean: true });
  return hydrate(doc);
}

/** $set a (dot) path in the guild config */
const setPath = (guildId, path, value) =>
  GuildConfig.updateOne({ guildId }, { $set: { [path]: value } }, { upsert: true });

const withOverride = (cfg, def) => ({ ...def, ...(cfg.roleOverrides[def.key] || {}) });

/** Membership groups (defaults + custom), with name/color overrides applied */
const getGroups = (cfg) => [...D.GROUPS, ...cfg.customGroups].map((g) => withOverride(cfg, g));

/** All roles the bot manages, in creation order (highest first). */
function getRoleDefs(cfg) {
  return [
    ...D.STAFF_ROLES.map((r) => withOverride(cfg, r)),
    ...D.BLS_RANKS.map((r) => withOverride(cfg, { perms: [], ...r })),
    ...getGroups(cfg).map((g) => ({ perms: [], hoist: false, ...g })),
    ...D.BASE_ROLES.map((r) => withOverride(cfg, r)),
  ];
}

module.exports = { getConfig, setPath, getGroups, getRoleDefs };
