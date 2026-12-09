const fs = require('fs');
const path = require('path');
const { withDangerousMod, withProjectBuildGradle } = require('expo/config-plugins');

const TARGET_NDK_VERSION = '30.0.16248370';

function resolveWindowsAndroidSdk() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk') : null,
  ].filter(Boolean);

  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return null;
}

module.exports = function withAndroidNdkAndSdk(config) {
  config = withProjectBuildGradle(config, (cfg) => {
    let contents = cfg.modResults.contents;
    if (!contents.includes(`ndkVersion = "${TARGET_NDK_VERSION}"`)) {
      const ndkBlock = `ext {\n  ndkVersion = "${TARGET_NDK_VERSION}"\n}\n\n`;
      if (contents.includes('apply plugin: "expo-root-project"')) {
        contents = contents.replace(
          'apply plugin: "expo-root-project"',
          `${ndkBlock}apply plugin: "expo-root-project"`
        );
      } else {
        contents = `${contents}\n${ndkBlock}`;
      }
      cfg.modResults.contents = contents;
    }
    return cfg;
  });

  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const localPropsPath = path.join(cfg.modRequest.platformProjectRoot, 'local.properties');
      const existing = fs.existsSync(localPropsPath) ? fs.readFileSync(localPropsPath, 'utf8') : '';
      if (!/^sdk\.dir=/m.test(existing)) {
        const sdkDir = resolveWindowsAndroidSdk();
        if (sdkDir) {
          const formatted = sdkDir.replace(/\\/g, '/');
          const prefix = existing && !existing.endsWith('\n') ? '\n' : '';
          fs.writeFileSync(localPropsPath, `${existing}${prefix}sdk.dir=${formatted}\n`, 'utf8');
        }
      }
      return cfg;
    },
  ]);

  return config;
};
