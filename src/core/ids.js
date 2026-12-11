/** Stable custom IDs: bl:<module>:<action>[:arg...] - routed in modules/index.js */
const id = (mod, action, ...args) => ['bl', mod, action, ...args].join(':');
module.exports = { id };
