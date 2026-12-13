const {
  joinVoiceChannel, createAudioPlayer, createAudioResource, AudioPlayerStatus, VoiceConnectionStatus,
  entersState, StreamType, NoSubscriberBehavior,
} = require('@discordjs/voice');
const { PermissionFlagsBits: V } = require('discord.js');
const { getConfig } = require('../core/config');
const { embed, COLORS } = require('../core/embeds');
const { id } = require('../core/ids');
const { btn, row, modal, ButtonStyle } = require('../core/ui');
const { EPH, trunc } = require('../core/util');
const { UserError } = require('../core/errors');
const { hasRoleKey, isOwner } = require('../core/permissions');
const yt = require('../core/ytdlp');
const log = require('../core/logger');

try { process.env.FFMPEG_PATH = process.env.FFMPEG_PATH || require('ffmpeg-static'); } catch { /* system ffmpeg */ }

const players = new Map(); // guildId -> player state (in memory only)
const IDLE_MS = 2 * 60 * 1000;
const EMPTY_MS = 60 * 1000;
const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']);
const S = ButtonStyle;

const humans = (ch) => ch.members.filter((m) => !m.user.bot).size;
const fmt = (sec) => {
  if (!sec) return 'LIVE';
  const h = Math.floor(sec / 3600); const m = Math.floor((sec % 3600) / 60); const s = sec % 60;
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s).padStart(2, '0')}`;
};
const bar = (v) => `${'█'.repeat(Math.round(v / 10))}${'░'.repeat(10 - Math.round(v / 10))} ${v}%`;
const isStaff = (member, cfg) => isOwner(member) || hasRoleKey(member, cfg, ['admin', 'manager', 'staff']);

/** "ytsearch1:text" or a validated YouTube URL. */
function toTarget(raw) {
  const q = String(raw || '').trim().slice(0, 200);
  if (!q) throw new UserError('Type a song name or paste a YouTube link.');
  if (/^https?:\/\//i.test(q)) {
    let u;
    try { u = new URL(q); } catch { throw new UserError('Invalid link.'); }
    if (u.protocol !== 'https:' || !YT_HOSTS.has(u.hostname.toLowerCase())) throw new UserError('Only YouTube links are supported (or type the song name).');
    return u.toString();
  }
  return `ytsearch1:${q}`;
}

// ---------- panel ----------

function panelPayload(p, cfg, ended = false) {
  const t = p.current;
  const e = embed(cfg, {
    title: ended ? '🎵 Music session ended' : t ? '🎶 Now playing' : '🎵 Queue finished',
    description: ended ? 'Thanks for listening! Start again from the **🎵 music** channel.'
      : t ? `**[${trunc(t.title, 200)}](${t.url})**` : 'Add another song with **➕ Add**. I leave after 2 minutes of silence.',
    color: ended ? COLORS.warn : COLORS.info,
    fields: ended ? [] : [
      ...(t ? [{ name: '⏱ Length', value: fmt(t.duration), inline: true }, { name: '🙋 Requested by', value: `<@${t.requestedBy}>`, inline: true }] : []),
      { name: '🔊 Volume', value: bar(p.volume), inline: false },
      { name: '🔁 Loop', value: { off: 'Off', track: 'Track', queue: 'Queue' }[p.loop], inline: true },
      { name: '📜 In queue', value: String(p.queue.length), inline: true },
      ...(p.queue.length ? [{ name: 'Up next', value: p.queue.slice(0, 3).map((x, i) => `${i + 1}. ${trunc(x.title, 60)}`).join('\n') }] : []),
    ],
    thumbnail: t?.thumb, footer: 'Bloods • Music',
  });
  const off = ended;
  const paused = p.audio.state.status === AudioPlayerStatus.Paused;
  return {
    embeds: [e],
    components: [
      row(
        btn(id('mu', 'pause'), paused ? 'Resume' : 'Pause', S.Primary, paused ? '▶' : '⏸').setDisabled(off),
        btn(id('mu', 'skip'), 'Skip', S.Secondary, '⏭').setDisabled(off),
        btn(id('mu', 'loop'), `Loop: ${p.loop}`, S.Secondary, '🔁').setDisabled(off),
        btn(id('mu', 'stop'), 'Stop', S.Danger, '⏹').setDisabled(off),
      ),
      row(
        btn(id('mu', 'vdn'), '-10', S.Secondary, '🔉').setDisabled(off),
        btn(id('mu', 'vup'), '+10', S.Secondary, '🔊').setDisabled(off),
        btn(id('mu', 'queue'), 'Queue', S.Secondary, '📜').setDisabled(off),
        btn(id('mu', 'shuffle'), 'Shuffle', S.Secondary, '🔀').setDisabled(off),
        btn(id('mu', 'add'), 'Add', S.Success, '➕').setDisabled(off),
      ),
    ],
  };
}

async function updatePanel(p, ended = false) {
  const guild = p.guild;
  const ch = guild.channels.cache.get(p.voiceChannelId);
  if (!ch) return;
  const cfg = await getConfig(guild.id);
  const payload = panelPayload(p, cfg, ended);
  try {
    if (p.panelMsgId) {
      const msg = await ch.messages.fetch(p.panelMsgId).catch(() => null);
      if (msg) return await msg.edit(payload);
    }
    if (ended) return null;
    const msg = await ch.send(payload);
    p.panelMsgId = msg.id;
  } catch (e) { log.warn(`music panel: ${e.message}`); }
  return null;
}

// ---------- playback ----------

function killProc(p) {
  if (p.proc) { try { p.proc.kill('SIGKILL'); } catch { /* gone */ } p.proc = null; }
}

function destroy(p, reason) {
  if (p.destroyed) return;
  p.destroyed = true;
  clearTimeout(p.idleTimer); clearTimeout(p.emptyTimer);
  killProc(p);
  try { p.audio.stop(true); } catch { /* ignore */ }
  try { p.connection.destroy(); } catch { /* already destroyed */ }
  players.delete(p.guild.id);
  log.info(`music: session ended in ${p.guild.id} (${reason})`);
  updatePanel(p, true).catch(() => {});
}

function startTrack(p) {
  const t = p.current;
  killProc(p);
  const { proc, stderr } = yt.streamAudio(t.url);
  p.proc = proc;
  const started = { ok: false };
  proc.on('close', (code) => {
    if (p.proc !== proc) return; // replaced/killed on purpose
    if (code !== 0 && !started.ok) {
      const msg = yt.friendlyError(stderr());
      log.warn(`music: stream failed (${code}): ${msg}`);
      p.guild.channels.cache.get(p.voiceChannelId)?.send({ content: `⚠ Could not play **${trunc(t.title, 80)}**: ${msg}`, allowedMentions: { parse: [] } }).catch(() => {});
      p.audio.stop(true); // triggers next track
    }
  });
  const resource = createAudioResource(proc.stdout, { inputType: StreamType.Arbitrary, inlineVolume: true });
  resource.volume.setVolume(p.volume / 100);
  resource.playStream.once('readable', () => { started.ok = true; });
  p.resource = resource;
  p.audio.play(resource);
}

function next(p) {
  if (p.destroyed) return;
  const prev = p.current;
  if (prev && p.loop === 'track') { startTrack(p); updatePanel(p); return; }
  if (prev && p.loop === 'queue') p.queue.push(prev);
  p.current = p.queue.shift() || null;
  clearTimeout(p.idleTimer);
  if (p.current) { startTrack(p); }
  else {
    killProc(p);
    p.idleTimer = setTimeout(() => destroy(p, 'idle'), IDLE_MS);
  }
  updatePanel(p);
}

async function ensurePlayer(guild, voiceChannel) {
  let p = players.get(guild.id);
  if (p) return p;
  const connection = joinVoiceChannel({ channelId: voiceChannel.id, guildId: guild.id, adapterCreator: guild.voiceAdapterCreator, selfDeaf: true });
  try { await entersState(connection, VoiceConnectionStatus.Ready, 15000); }
  catch { try { connection.destroy(); } catch { /* ignore */ } throw new UserError('Could not join the voice channel (check the bot\'s Connect and Speak permissions).'); }
  const cfg = await getConfig(guild.id);
  const audio = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
  connection.subscribe(audio);
  p = { guild, connection, audio, voiceChannelId: voiceChannel.id, queue: [], current: null, loop: 'off', volume: Number(cfg.settings.musicVolume) || 40, panelMsgId: null, proc: null, destroyed: false };
  players.set(guild.id, p);
  audio.on(AudioPlayerStatus.Idle, () => next(p));
  audio.on('error', (e) => { log.warn(`music audio error: ${e.message}`); });
  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      await Promise.race([entersState(connection, VoiceConnectionStatus.Signalling, 5000), entersState(connection, VoiceConnectionStatus.Connecting, 5000)]);
    } catch { destroy(p, 'disconnected'); }
  });
  connection.on(VoiceConnectionStatus.Destroyed, () => destroy(p, 'connection destroyed'));
  return p;
}

// ---------- adding songs ----------

async function addSong(i, cfg, member, query) {
  if (cfg.settings.musicEnabled === false) throw new UserError('Music is disabled on this server.');
  if (!yt.isReady()) throw new UserError('The music engine is not ready yet. Try again in a minute, or tell an admin.');
  const vc = member.voice?.channel;
  if (!vc) throw new UserError('Join a voice channel first, then press the button.');
  const me = i.guild.members.me;
  const perms = vc.permissionsFor(me);
  if (!perms?.has([V.ViewChannel, V.Connect, V.Speak])) throw new UserError(`I need **Connect** and **Speak** in <#${vc.id}>.`);
  const existing = players.get(i.guildId);
  if (existing && existing.voiceChannelId !== vc.id) throw new UserError(`I am already playing music in <#${existing.voiceChannelId}>.`);
  const maxQ = Number(cfg.settings.musicMaxQueue) || 25;
  if (existing && existing.queue.length >= maxQ) throw new UserError(`The queue is full (${maxQ}).`);

  const target = toTarget(query);
  await i.deferReply({ flags: EPH });
  let info;
  try { info = await yt.getInfo(target); } catch (e) { throw new UserError(e.message); }
  if (!info || !info.webpage_url && !info.id) throw new UserError('No results found.');
  if (info.is_live || !info.duration) throw new UserError('Live streams are not supported.');
  const maxMin = Number(cfg.settings.musicMaxMinutes) || 60;
  if (info.duration > maxMin * 60) throw new UserError(`That track is longer than ${maxMin} minutes.`);

  const p = await ensurePlayer(i.guild, vc);
  if (p.queue.length >= maxQ) throw new UserError(`The queue is full (${maxQ}).`);
  const track = {
    title: info.title || 'Unknown', url: info.webpage_url || `https://www.youtube.com/watch?v=${info.id}`,
    duration: Math.round(info.duration), thumb: info.thumbnail || null, requestedBy: i.user.id,
  };
  clearTimeout(p.emptyTimer);
  p.queue.push(track);
  const idle = !p.current && p.audio.state.status === AudioPlayerStatus.Idle;
  if (idle) next(p); else await updatePanel(p);
  return i.editReply(`✅ Added **${trunc(track.title, 90)}** (${fmt(track.duration)})${idle ? ' — playing now in the voice channel chat panel.' : ` — position ${p.queue.length}.`}`);
}

// ---------- controls ----------

function playerFor(i, cfg, member) {
  const p = players.get(i.guildId);
  if (!p) throw new UserError('Nothing is playing right now. Press **Add** or use the 🎵 music channel to start.');
  const inside = member.voice?.channelId === p.voiceChannelId;
  if (!inside && !isStaff(member, cfg)) throw new UserError(`Join <#${p.voiceChannelId}> to control the music.`);
  return p;
}

exports.handle = async (i, action, args, { cfg, member }) => {
  if (action === 'add' || action === 'play') {
    if (!member.voice?.channel) throw new UserError('Join a voice channel first, then press the button.');
    return i.showModal(modal(id('mu', 'addm'), 'Play music', [{ id: 'q', label: 'Song name or YouTube link', max: 200, placeholder: 'e.g. lofi hip hop  /  https://youtu.be/…' }]));
  }
  if (action === 'addm') return addSong(i, cfg, member, i.fields.getTextInputValue('q'));

  const p = playerFor(i, cfg, member);
  if (action === 'queue') {
    const lines = [p.current ? `▶ **${trunc(p.current.title, 80)}** (${fmt(p.current.duration)})` : '*Nothing playing*',
      ...p.queue.slice(0, 15).map((t, n) => `${n + 1}. ${trunc(t.title, 80)} — <@${t.requestedBy}>`)];
    if (p.queue.length > 15) lines.push(`…and ${p.queue.length - 15} more`);
    return i.reply({ flags: EPH, embeds: [embed(cfg, { title: '📜 Queue', description: lines.join('\n'), color: COLORS.info })], allowedMentions: { parse: [] } });
  }
  await i.deferUpdate();
  if (action === 'pause') { if (p.audio.state.status === AudioPlayerStatus.Paused) p.audio.unpause(); else p.audio.pause(); }
  else if (action === 'skip') { if (p.current) { if (p.loop === 'track') p.loop = 'off'; p.audio.stop(true); return null; } }
  else if (action === 'loop') p.loop = { off: 'track', track: 'queue', queue: 'off' }[p.loop];
  else if (action === 'stop') return destroy(p, `stopped by ${i.user.tag}`);
  else if (action === 'vdn' || action === 'vup') {
    p.volume = Math.max(0, Math.min(100, p.volume + (action === 'vup' ? 10 : -10)));
    if (p.resource?.volume) p.resource.volume.setVolume(p.volume / 100);
  } else if (action === 'shuffle') {
    for (let n = p.queue.length - 1; n > 0; n--) { const j = Math.floor(Math.random() * (n + 1)); [p.queue[n], p.queue[j]] = [p.queue[j], p.queue[n]]; }
  }
  return updatePanel(p);
};

/** Voice events: stop when the bot is kicked, leave when nobody is left. */
exports.onVoiceUpdate = async (oldState, newState) => {
  const p = players.get(newState.guild.id);
  if (!p) return;
  const botId = newState.guild.client.user.id;
  if (newState.id === botId) {
    if (!newState.channelId) return destroy(p, 'bot disconnected');
    if (newState.channelId !== p.voiceChannelId) { p.voiceChannelId = newState.channelId; p.panelMsgId = null; updatePanel(p); }
    return null;
  }
  const ch = newState.guild.channels.cache.get(p.voiceChannelId);
  if (!ch) return destroy(p, 'channel gone');
  if (humans(ch) === 0) { if (!p.emptyTimer) p.emptyTimer = setTimeout(() => { p.emptyTimer = null; if (humans(ch) === 0) destroy(p, 'empty'); }, EMPTY_MS); }
  else { clearTimeout(p.emptyTimer); p.emptyTimer = null; }
  return null;
};
exports.stopAll = () => { for (const p of [...players.values()]) destroy(p, 'shutdown'); };
