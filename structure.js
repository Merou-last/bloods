const { PermissionFlagsBits: V, OverwriteType } = require('discord.js');
const D = require('../config/defaults');
const { getGroups } = require('./config');
const { slug } = require('./util');

const STAFF = ['admin', 'manager', 'staff'];

/** Role keys allowed to see a channel for a given access mode */
function accessRoles(cfg, access) {
  if (access === 'staff') return STAFF;
  if (access === 'manager') return ['admin', 'manager'];
  if (access === 'admin') return ['admin'];
  if (access === 'members') {
    return [...getGroups(cfg).map((g) => g.key), ...D.BLS_RANKS.map((r) => r.key), 'ops_officer', ...STAFF];
  }
  if (access.startsWith('group:')) {
    const key = access.slice(6);
    const ranks = key === 'blue_line_street' ? D.BLS_RANKS.map((r) => r.key) : [];
    return [key, ...ranks, 'admin', 'manager'];
  }
  return [];
}

/** Full server layout including per-group lounges and operation-site channels */
function buildStructure(cfg) {
  const S = structuredClone(D.STRUCTURE);
  const ops = S.find((c) => c.key === 'operations');
  for (const site of cfg.opsSites) ops.channels.push(siteSpec(site));
  const groups = S.find((c) => c.key === 'groups');
  for (const g of getGroups(cfg)) {
    groups.channels.push({
      key: `group_${g.key}`, name: `🏴┃${slug(g.name)}`, type: 'text', access: `group:${g.key}`, write: true,
      topic: `Private lounge of ${g.name}.`,
    });
  }
  groups.channels.push(radioSpec({ key: 'bloods', name: 'Bloods' }));
  return S;
}
const siteSpec = (site) => ({
  key: `site_${site.key}`, name: `🎯┃${slug(site.name)}`, type: 'text', access: 'members', write: true,
  topic: `Operation site: ${site.name}`,
});
const radioSpec = (group) => ({
  key: `radio_${group.key}`, name: `📻┃${slug(group.name)}-radio`, type: 'text', access: `group:${group.key}`,
  write: false, writers: ['admin', 'manager'], topic: `Radio information for ${group.name}.`,
});

/** Permission overwrites for a category/channel spec. Never grants Administrator. */
function overwritesFor(guild, cfg, spec, botId) {
  const everyone = guild.roles.everyone.id;
  const kind = spec.kind || spec.type;
  const access = spec.access || 'public';
  const map = new Map();
  const add = (id, type, perms, otype = OverwriteType.Role) => {
    if (!id) return;
    const e = map.get(id) || { id, type: otype, allow: new Set(), deny: new Set() };
    perms.forEach((p) => e[type].add(p));
    map.set(id, e);
  };
  const rid = (k) => cfg.roles[k];
  const isPrivate = !['public', 'support-wait', 'creator'].includes(access);
  const keys = accessRoles(cfg, access);
  const SEND = [V.SendMessages, V.SendMessagesInThreads, V.CreatePublicThreads, V.CreatePrivateThreads];

  if (isPrivate) {
    add(everyone, 'deny', [V.ViewChannel]);
    add(rid('new_member'), 'deny', [V.ViewChannel]); // explicit: general roles never see internal areas
    add(rid('friends'), 'deny', [V.ViewChannel]);
    keys.forEach((k) => add(rid(k), 'allow', [V.ViewChannel, V.ReadMessageHistory]));
  }
  if (kind === 'text') {
    if (spec.write === false) {
      add(everyone, 'deny', SEND);
      (spec.writers || ['admin']).forEach((k) => add(rid(k), 'allow', [V.SendMessages]));
    } else if (isPrivate) {
      keys.forEach((k) => add(rid(k), 'allow', [V.SendMessages, V.EmbedLinks, V.AttachFiles]));
    }
  }
  if (kind === 'voice') {
    if (isPrivate) {
      keys.forEach((k) => add(rid(k), 'allow', [V.Connect, V.Speak])); // e.g. members-only event creator
    } else {
      add(everyone, 'allow', [V.ViewChannel, V.Connect]);
      if (access === 'public') add(everyone, 'allow', [V.Speak]);
      else {
        add(everyone, 'deny', [V.Speak]);
        if (access === 'support-wait') STAFF.forEach((k) => add(rid(k), 'allow', [V.Speak, V.MoveMembers]));
      }
    }
  }
  add(botId, 'allow', [
    V.ViewChannel, V.SendMessages, V.EmbedLinks, V.AttachFiles, V.ReadMessageHistory,
    V.ManageMessages, V.Connect, V.MoveMembers, V.ManageChannels,
  ], OverwriteType.Member);

  return [...map.values()].map((e) => ({ id: e.id, type: e.type, allow: [...e.allow], deny: [...e.deny] }));
}

module.exports = { buildStructure, overwritesFor, siteSpec, radioSpec, accessRoles };
