const { onVoiceUpdate } = require('../modules/voiceRooms');
const music = require('../modules/music');
const log = require('../core/logger');
module.exports = async (oldState, newState) => {
  await music.onVoiceUpdate(oldState, newState).catch((e) => log.warn(`music voice event: ${e.message}`)); // before rooms, so the bot leaves first
  await onVoiceUpdate(oldState, newState).catch((e) => log.error(`voiceStateUpdate: ${e.message}`));
};
