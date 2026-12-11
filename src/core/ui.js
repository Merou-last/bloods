const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');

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
module.exports = { btn, row, modal, ButtonStyle };
