const { onVoiceUpdate } = require('../modules/voiceRooms');
const log = require('../core/logger');
module.exports = (oldState, newState) => onVoiceUpdate(oldState, newState).catch((e) => log.error(`voiceStateUpdate: ${e.message}`));
