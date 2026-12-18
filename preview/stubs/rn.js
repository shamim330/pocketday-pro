module.exports = { ...require('react-native-web'), TurboModuleRegistry: { get: () => null, getEnforcing: () => ({}) } };
const W = require('react-native-web'); for (const k of Object.keys(W)) if (!(k in module.exports)) module.exports[k] = W[k];
