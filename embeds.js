const { EmbedBuilder } = require('discord.js');
const D = require('../config/defaults');

/** Branded embed. o: { title, description, fields, footer, color, thumbnail, timestamp } */
function embed(cfg, o = {}) {
  const e = new EmbedBuilder().setColor(o.color || cfg?.settings?.brandColor || D.DEFAULT_BRAND_COLOR);
  if (o.title) e.setTitle(o.title);
  if (o.description) e.setDescription(o.description);
  if (o.fields?.length) e.addFields(o.fields);
  if (o.footer) e.setFooter({ text: o.footer });
  if (o.thumbnail) e.setThumbnail(o.thumbnail);
  if (o.timestamp) e.setTimestamp(o.timestamp === true ? new Date() : o.timestamp);
  return e;
}
module.exports = { embed, COLORS: { ok: '#2ECC71', bad: '#E74C3C', warn: '#F39C12', info: '#3498DB' } };
