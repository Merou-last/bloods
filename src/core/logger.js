const { inspect } = require('util');
const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };
const min = LEVELS[(process.env.LOG_LEVEL || 'info').toLowerCase()] ?? 1;

function redact(text) {
  let out = String(text);
  for (const secret of [process.env.DISCORD_TOKEN, process.env.MONGODB_URI]) {
    if (secret) out = out.split(secret).join('[redacted]');
  }
  return out;
}
const fmt = (args) => args.map((a) => (a instanceof Error ? a.stack || a.message : typeof a === 'string' ? a : inspect(a, { depth: 3 }))).join(' ');
const make = (level) => (...args) => {
  if (LEVELS[level] < min) return;
  const line = `${new Date().toISOString()} [${level.toUpperCase()}] ${redact(fmt(args))}`;
  (level === 'error' ? console.error : level === 'warn' ? console.warn : console.log)(line);
};
module.exports = { debug: make('debug'), info: make('info'), warn: make('warn'), error: make('error') };
