const fs = require('fs');
const path = require('path');
const { AttachmentBuilder } = require('discord.js');

const DIR = path.join(__dirname, '..', '..', 'assets');
const FILES = { ar: 'blood-line-ar.jpg', en: 'blood-line-en.jpg' };

/** Returns { file, url } for an image variant ('ar' | 'en'), or null if missing. `url` is attachment://name. */
function asset(variant, name) {
  const f = FILES[variant];
  if (!f) return null;
  const full = path.join(DIR, f);
  if (!fs.existsSync(full)) return null;
  return { file: new AttachmentBuilder(full, { name }), url: `attachment://${name}` };
}
module.exports = { asset };
