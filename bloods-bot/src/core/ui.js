const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle,
  UserSelectMenuBuilder, StringSelectMenuBuilder } = require('discord.js');

const btn = (customId, label, style = ButtonStyle.Secondary, emoji) => {
  const b = new ButtonBuilder().setCustomId(customId).setLabel(label).setStyle(style);
  if (emoji) b.setEmoji(emoji);
  return b;
};
const row = (...components) => new ActionRowBuilder().addComponents(...components);

/** fields: [{ id, label, long, required, placeholder, value, min, max }] */
function modal(customId, title, fields) {
  const m = new ModalBuilder().setCustomId(customId).setTitle(title.slice(0, 45));
  for (const f of fields) {
    const t = new TextInputBuilder()
      .setCustomId(f.id)
      .setLabel(f.label.slice(0, 45))
      .setStyle(f.long ? TextInputStyle.Paragraph : TextInputStyle.Short)
      .setRequired(f.required !== false);
    if (f.placeholder) t.setPlaceholder(f.placeholder.slice(0, 100));
    if (f.value) t.setValue(String(f.value).slice(0, f.max || 4000));
    if (f.min) t.setMinLength(f.min);
    if (f.max) t.setMaxLength(f.max);
    m.addComponents(new ActionRowBuilder().addComponents(t));
  }
  return m;
}
const userSelect = (customId, placeholder, max = 1) =>
  new UserSelectMenuBuilder().setCustomId(customId).setPlaceholder(placeholder).setMinValues(1).setMaxValues(max);
/** options: [{ label, value, description?, emoji? }] (max 25) */
const strSelect = (customId, placeholder, options, max = 1) => {
  const o = options.slice(0, 25);
  return new StringSelectMenuBuilder().setCustomId(customId).setPlaceholder(placeholder)
    .setMinValues(1).setMaxValues(Math.min(max, o.length)).addOptions(o);
};
module.exports = { btn, row, modal, userSelect, strSelect, ButtonStyle };
