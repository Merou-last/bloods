const fs = require('fs');
const path = require('path');
const os = require('os');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');
const { spawn } = require('child_process');
const log = require('./logger');

const BIN_DIR = path.join(__dirname, '..', '..', 'bin');
const BIN = process.env.YTDLP_PATH || path.join(BIN_DIR, 'yt-dlp');
const URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux';
let cookiesFile = null;
let ready = false;

/** Optional: YT_COOKIES_B64 = base64 of a Netscape cookies.txt (helps when YouTube blocks datacenter IPs). */
function setupCookies() {
  const b64 = (process.env.YT_COOKIES_B64 || '').trim();
  if (!b64) return;
  try {
    cookiesFile = path.join(os.tmpdir(), 'bloods-yt-cookies.txt');
    fs.writeFileSync(cookiesFile, Buffer.from(b64, 'base64'), { mode: 0o600 });
    log.info('YouTube cookies file loaded (contents never logged).');
  } catch (e) { cookiesFile = null; log.warn(`cookies setup failed: ${e.message}`); }
}

/** Download the latest yt-dlp binary at boot (YouTube changes often, so we always refresh). Never throws. */
async function ensureYtDlp() {
  setupCookies();
  if (process.env.YTDLP_PATH) { ready = fs.existsSync(BIN); return ready; }
  try {
    fs.mkdirSync(BIN_DIR, { recursive: true });
    const res = await fetch(URL, { redirect: 'follow' });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const tmp = `${BIN}.download`;
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp, { mode: 0o755 }));
    fs.renameSync(tmp, BIN);
    fs.chmodSync(BIN, 0o755);
    ready = true;
    log.info('yt-dlp downloaded and ready.');
  } catch (e) {
    ready = fs.existsSync(BIN);
    log.warn(`yt-dlp download failed (${e.message}); ${ready ? 'using the existing binary' : 'music is unavailable'}.`);
  }
  return ready;
}

const isReady = () => ready;
const baseArgs = () => ['--no-playlist', '--no-warnings', ...(cookiesFile ? ['--cookies', cookiesFile] : [])];

/** Run yt-dlp for metadata. `target` is a YouTube URL or "ytsearch1:<text>". */
function getInfo(target, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const p = spawn(BIN, [...baseArgs(), '-J', '--skip-download', '--', target], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; let err = '';
    const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('Timed out while contacting YouTube.')); }, timeoutMs);
    p.stdout.on('data', (d) => { out += d; if (out.length > 20e6) p.kill('SIGKILL'); });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => { clearTimeout(timer); reject(new Error(friendlyError(e.code === 'ENOENT' ? 'ENOENT' : e.message))); });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(friendlyError(err)));
      try { const j = JSON.parse(out); resolve(j.entries ? j.entries[0] : j); } catch { reject(new Error('Could not read the YouTube response.')); }
    });
  });
}

/** Spawn the audio stream for a video URL. Returns { proc, stderr() }. */
function streamAudio(url) {
  const proc = spawn(BIN, [...baseArgs(), '-f', 'bestaudio/best', '-o', '-', '-q', '--no-part', '--', url], { stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  proc.stderr.on('data', (d) => { err += d; if (err.length > 5000) err = err.slice(-5000); });
  return { proc, stderr: () => err };
}

function friendlyError(stderr) {
  const s = String(stderr || '');
  if (/confirm you.?re not a bot|sign in to confirm/i.test(s)) return 'YouTube blocked this server (bot check). The admin must add cookies (YT_COOKIES_B64).';
  if (/private video|video unavailable|not available|removed/i.test(s)) return 'That video is unavailable.';
  if (/age[- ]restricted|confirm your age/i.test(s)) return 'That video is age-restricted.';
  if (/unable to download|timed out|connection|resolve|HTTP Error 403|proxy/i.test(s)) return 'Could not reach YouTube from this server right now.';
  if (/ENOENT/.test(s)) return 'The music engine is not installed on this server.';
  return `YouTube error: ${s.split('\n').filter(Boolean).pop()?.slice(0, 180) || 'unknown'}`;
}

module.exports = { ensureYtDlp, isReady, getInfo, streamAudio, friendlyError };
