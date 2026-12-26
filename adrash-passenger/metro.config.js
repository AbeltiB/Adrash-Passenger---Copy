const { getSentryExpoConfig } = require("@sentry/react-native/metro");

// Web replay records websites; without this it is bundled into the phone app too.
const config = getSentryExpoConfig(__dirname, { includeWebReplay: false });

module.exports = config;
