const { withAppBuildGradle } = require('expo/config-plugins');

const PLAIN = 'getDefaultProguardFile("proguard-android.txt")';
const OPTIMIZING = 'getDefaultProguardFile("proguard-android-optimize.txt")';

/**
 * React Native's Android project starts from the rules file that forbids R8 to
 * optimize. Google Play measures shrinking, obfuscation and optimization one by
 * one (from February 2027 on), so the app has to start from the other one.
 */
function useOptimizingRules(gradle) {
  if (gradle.includes(OPTIMIZING)) return gradle;
  if (!gradle.includes(PLAIN)) {
    throw new Error('withOptimizedCode: the rules file is not where it used to be in app/build.gradle');
  }
  return gradle.replace(PLAIN, OPTIMIZING);
}

module.exports = (config) =>
  withAppBuildGradle(config, (project) => {
    project.modResults.contents = useOptimizingRules(project.modResults.contents);
    return project;
  });
module.exports.useOptimizingRules = useOptimizingRules;
