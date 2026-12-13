const { MessageFlags } = require('discord.js');

const EPH = MessageFlags.Ephemeral;
const pad = (n) => String(n).padStart(2, '0');

const utc = (d) => {
  d = new Date(d);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
};
const utcDate = (d) => new Date(d).toISOString().slice(0, 10);
const ts = (d, style = 'f') => `<t:${Math.floor(new Date(d).getTime() / 1000)}:${style}>`;
const dur = (ms) => {
  const t = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(t / 3600)}h ${pad(Math.floor((t % 3600) / 60))}m ${pad(t % 60)}s`;
};
const trunc = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'item';
const isHex = (s) => /^#?[0-9a-fA-F]{6}$/.test(String(s).trim());
const normHex = (s) => '#' + String(s).trim().replace('#', '').toUpperCase();

/** "YYYY-MM-DD" -> Date at 00:00 UTC, or null */
function parseYmd(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str).trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.toISOString().slice(0, 10) === m[0] ? d : null;
}
/** "YYYY-MM-DD HH:mm" (UTC) -> Date, or null */
function parseYmdHm(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(String(str).trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
  return d.getUTCHours() === +m[4] && d.getUTCDate() === +m[3] ? d : null;
}
module.exports = { EPH, utc, utcDate, ts, dur, trunc, slug, isHex, normHex, parseYmd, parseYmdHm };
