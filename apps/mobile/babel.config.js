module.exports = {
  presets: ['module:@react-native/babel-preset'],
  // zod (used by @nine/shared) re-exports namespaces: `export * as core from ...`.
  plugins: ['@babel/plugin-transform-export-namespace-from'],
};
