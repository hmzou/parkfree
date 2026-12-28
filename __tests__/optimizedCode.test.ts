import { readFileSync } from 'fs';
import { join } from 'path';

const { useOptimizingRules } = require('../plugins/withOptimizedCode') as { useOptimizingRules: (gradle: string) => string };

const release = (rules: string) => `minifyEnabled enableMinifyInReleaseBuilds\n            proguardFiles getDefaultProguardFile("${rules}"), "proguard-rules.pro"`;

describe('Android code for the store', () => {
  it('starts from the rules that let R8 optimize', () => {
    expect(useOptimizingRules(release('proguard-android.txt'))).toBe(release('proguard-android-optimize.txt'));
    expect(useOptimizingRules(release('proguard-android-optimize.txt'))).toBe(release('proguard-android-optimize.txt'));
  });

  it('stops the build rather than leaving it out silently', () => {
    expect(() => useOptimizingRules('minifyEnabled false')).toThrow('build.gradle');
  });

  it('is switched on for release builds', () => {
    const settings = readFileSync(join(__dirname, '..', 'app.config.ts'), 'utf8');
    expect(settings).toContain('enableMinifyInReleaseBuilds: true');
    expect(settings).toContain("'./plugins/withOptimizedCode'");
  });
});
