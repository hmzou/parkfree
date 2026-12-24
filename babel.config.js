module.exports = function (api) {
  api.cache(true);
  // babel-preset-expo adds the worklets plugin Reanimated needs
  return { presets: ['babel-preset-expo'] };
};
