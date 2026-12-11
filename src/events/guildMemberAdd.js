const { getConfig } = require('../core/config');
const { embed } = require('../core/embeds');
const log = require('../core/logger');

module.exports = async (member) => {
  if (member.user.bot) return;
  const { guild } = member;
  const cfg = await getConfig(guild.id);
  if (cfg.roles.new_member) {
    await member.roles.add(cfg.roles.new_member, 'Bloods: newcomer role').catch((e) => log.warn(`newcomer role: ${e.message}`));
  } // group roles are NEVER given automatically
  const ch = guild.channels.cache.get(cfg.channels.welcome);
  if (!ch) return;
  const mention = (k) => (cfg.channels[k] ? `<#${cfg.channels[k]}>` : `#${k.replace(/_/g, '-')}`);
  const fill = (s) => s.replace(/\{user\}/g, `<@${member.id}>`).replace(/\{server\}/g, guild.name).replace(/\{count\}/g, String(guild.memberCount))
    .replace(/\{rules\}/g, mention('rules')).replace(/\{askRole\}/g, mention('ask_for_role')).replace(/\{tickets\}/g, mention('create_ticket'));
  await ch.send({
    embeds: [embed(cfg, { title: fill(cfg.texts.welcomeTitle), description: fill(cfg.texts.welcomeDescription),
      thumbnail: member.displayAvatarURL(), footer: member.user.tag, timestamp: true })],
    allowedMentions: { users: [member.id] },
  }).catch((e) => log.warn(`welcome message: ${e.message}`));
};
